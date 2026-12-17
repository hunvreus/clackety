import { createPlayer, load } from './audio.js'
import type { Decoded, Phase, Switch } from './audio.js'

export { switches } from './audio.js'
export type { Phase, SoundPack, Switch, SwitchName } from './audio.js'

export interface Options {
  target?: HTMLElement | Document | Window
  /** Try to resume unexpected device interruptions while active. Default false. */
  autoResume?: boolean
  switch?: Switch
  /** Master volume, 0–2. Values above 1 boost with soft clipping. Default 0.5. */
  volume?: number
  /** Maximum fractional pitch variation, 0–1. Default 0.01. */
  pitch?: number
  /** Stereo width, 0–1. Default 0 (centered). */
  stereo?: number
}

export interface Keyboard {
  readonly enabled: boolean
  enable(): Promise<void>
  disable(): void
  preload(): Promise<void>
  /** Pause existing audio and retain decoded samples until resume(). */
  suspend(): void
  /** Best-effort wake of an existing audio context. Does not play or attach listeners. */
  resume(): void
  setSwitch(selection: Switch): Promise<void>
  setVolume(volume: number): void
  setStereo(width: number): void
  /** Play one sample without attaching listeners. Call from a user gesture. */
  play(code?: string, phase?: Phase): Promise<void>
  destroy(): Promise<void>
}

function level(name: string, value: number, max = 1) {
  if (!Number.isFinite(value) || value < 0 || value > max) {
    throw new RangeError(name + ' must be between 0 and ' + max)
  }
  return value
}

export function clackety(options: Options = {}): Keyboard {
  const pitch = level('pitch', options.pitch ?? 0.01)
  let stereo = level('stereo', options.stereo ?? 0)
  let volume = level('volume', options.volume ?? 0.5, 2)
  let selection = options.switch ?? 'novelkeys-cream'
  let context: AudioContext | undefined
  let output: GainNode | undefined
  let shaper: WaveShaperNode | undefined
  let player: ReturnType<typeof createPlayer> | undefined
  let pack: Decoded | undefined
  let active: Promise<void> | undefined
  let pending: Promise<void> | undefined
  let listeners: AbortController | undefined
  let destroyed = false
  const pressed = new Map<string, Decoded>()
  const resuming = new Map<string, Promise<void>>()

  function applyVolume() {
    if (!output || !context) return
    if (volume > 1 && !shaper) {
      // WaveShaper inputs clamp at ±1. Halve the input and restore gain in the curve.
      const curve = new Float32Array(2049)
      for (let i = 0; i < curve.length; i++) {
        const x = (i - 1024) / 512
        const magnitude = Math.abs(x)
        curve[i] = magnitude <= 0.9 ? x
          : Math.sign(x) * (0.9 + 0.1 * Math.tanh((magnitude - 0.9) * 10))
      }
      shaper = context.createWaveShaper()
      shaper.curve = curve
      output.disconnect()
      output.connect(shaper)
      shaper.connect(context.destination)
    } else if (volume <= 1 && shaper) {
      output.disconnect()
      shaper.disconnect()
      shaper = undefined
      output.connect(context.destination)
    }
    output.gain.value = shaper ? volume / 2 : volume
  }

  function disconnect() {
    output?.disconnect()
    shaper?.disconnect()
    output = undefined
    shaper = undefined
    player = undefined
  }

  function connect(ctx: AudioContext) {
    output = ctx.createGain()
    output.connect(ctx.destination)
    applyVolume()
    player = createPlayer(output, pitch, stereo)
  }

  function audio() {
    if (destroyed) throw new Error('Keyboard has been destroyed')
    if (!context) {
      context = new AudioContext({ latencyHint: 'interactive' })
      connect(context)
      if (options.autoResume) context.onstatechange = unlock
    }
    return context
  }

  async function preload() {
    const ctx = audio()
    if (!pending) {
      const request = load(ctx, selection).then(result => {
        if (pending === request) {
          pack = result
          active = request
        }
      }).catch(error => {
        if (pending === request) {
          pending = undefined
          if (!pack) disable()
        }
        throw error
      })
      pending = request
    }
    return pending
  }

  function unlock() {
    if (player && context && context.state !== 'running' && context.state !== 'closed') {
      void context.resume().catch(() => {})
    }
  }

  function clear() {
    pressed.clear()
    resuming.clear()
  }

  function press(code: string) {
    if (pack && player?.play(pack, code, 'down')) pressed.set(code, pack)
  }

  function onKey(event: Event) {
    const { code, repeat, isComposing } = event as KeyboardEvent
    if (!player) return
    if (event.type === 'keydown') {
      if (!code || repeat || isComposing || pressed.has(code) || resuming.has(code)) return
      if (context?.state === 'running') {
        press(code)
      } else if (context && context.state !== 'closed') {
        const request = context.resume()
        resuming.set(code, request)
        void request.then(() => {
          if (resuming.get(code) !== request) return
          resuming.delete(code)
          press(code)
        }, () => {
          if (resuming.get(code) === request) resuming.delete(code)
        })
      }
    } else {
      resuming.delete(code)
      const original = pressed.get(code)
      pressed.delete(code)
      if (original && !isComposing && context?.state === 'running') player?.play(original, code, 'up')
      // macOS can omit keyup events for shortcuts held with Command.
      if (code === 'MetaLeft' || code === 'MetaRight') clear()
    }
  }

  function disable() {
    listeners?.abort()
    listeners = undefined
    clear()
  }

  return {
    get enabled() { return !!listeners },
    preload,
    suspend() {
      if (!context || !player || destroyed) return
      clear()
      // Disconnect ringing notes so their frozen tails cannot replay on wake.
      disconnect()
      const ctx = context
      void ctx.suspend().then(() => {
        // A quick return can precede completion of the suspend request.
        if (player && context === ctx) unlock()
      }).catch(() => {})
    },
    resume() {
      if (!context || destroyed) return
      if (!player) connect(context)
      unlock()
    },
    async enable() {
      const ctx = audio()
      // Outside a gesture, resume() can stay pending until the first user input.
      const resume = player && ctx.state === 'suspended' ? ctx.resume() : undefined
      const ready = globalThis.navigator?.userActivation?.isActive ? resume : undefined
      if (!ready) void resume?.catch(() => {})
      if (!listeners) {
        const target = options.target ?? document
        listeners = new AbortController()
        const settings = { capture: true, signal: listeners.signal }
        target.addEventListener('keydown', onKey, settings)
        target.addEventListener('keyup', onKey, settings)
        target.addEventListener('pointerdown', unlock, settings)
        target.addEventListener('blur', clear, settings)
        document.defaultView?.addEventListener('blur', clear, settings)
        document.addEventListener('visibilitychange', clear, settings)
      }
      const session = listeners
      await Promise.all([preload(), ready?.catch(error => {
        if (listeners === session) disable()
        throw error
      })])
    },
    disable,
    async setSwitch(next) {
      if (selection !== next) {
        selection = next
        pending = undefined
      }
      return preload()
    },
    setStereo(width) {
      stereo = level('stereo', width)
      player?.setStereo(stereo)
    },
    setVolume(value) {
      volume = level('volume', value, 2)
      applyVolume()
    },
    async play(code = 'Space', phase = 'down') {
      const ctx = audio()
      const current = player
      if (!current) return
      if (pack && pending && ctx.state === 'running' && active === pending) {
        current.play(pack, code, phase)
        return
      }
      const ready = preload()
      const request = pending
      await Promise.all([ready, ctx.state !== 'running' && ctx.state !== 'closed' && ctx.resume()])
      if (current === player && request === pending && pack && ctx.state === 'running') {
        current.play(pack, code, phase)
      }
    },
    async destroy() {
      if (destroyed) return
      destroyed = true
      disable()
      pending = undefined
      active = undefined
      pack = undefined
      disconnect()
      if (context) context.onstatechange = null
      await context?.close()
      context = undefined
    },
  }
}
