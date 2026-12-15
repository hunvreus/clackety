import { createPlayer, load } from './audio.js'
import type { Decoded, Phase, Switch } from './audio.js'

export { switches } from './audio.js'
export type { Phase, SoundPack, Switch, SwitchName } from './audio.js'

export interface Options {
  target?: HTMLElement | Document | Window
  switch?: Switch
  /** Master volume, 0–1. Default 0.5. */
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
  /** Best-effort wake of an existing audio context. Does not play or attach listeners. */
  resume(): void
  setSwitch(selection: Switch): Promise<void>
  setVolume(volume: number): void
  setStereo(width: number): void
  /** Play one sample without attaching listeners. Call from a user gesture. */
  play(code?: string, phase?: Phase): Promise<void>
  destroy(): Promise<void>
}

function level(name: string, value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(name + ' must be between 0 and 1')
  }
  return value
}

export function clackety(options: Options = {}): Keyboard {
  const pitch = level('pitch', options.pitch ?? 0.01)
  let stereo = level('stereo', options.stereo ?? 0)
  let volume = level('volume', options.volume ?? 0.5)
  let selection = options.switch ?? 'novelkeys-cream'
  let context: AudioContext | undefined
  let output: GainNode | undefined
  let player: ReturnType<typeof createPlayer> | undefined
  let pack: Decoded | undefined
  let active: Promise<void> | undefined
  let pending: Promise<void> | undefined
  let listeners: AbortController | undefined
  let destroyed = false
  const pressed = new Map<string, Decoded>()
  const resuming = new Map<string, Promise<void>>()

  function audio() {
    if (destroyed) throw new Error('Keyboard has been destroyed')
    if (!context) {
      context = new AudioContext({ latencyHint: 'interactive' })
      output = context.createGain()
      output.gain.value = volume
      output.connect(context.destination)
      player = createPlayer(output, pitch, stereo)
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
    if (context && context.state !== 'running' && context.state !== 'closed') {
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
    if (event.type === 'keydown') {
      if (!code || repeat || isComposing || pressed.has(code) || resuming.has(code)) return
      if (context?.state === 'running') {
        press(code)
      } else if (context?.state === 'suspended') {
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
    resume: unlock,
    async enable() {
      const ctx = audio()
      // Outside a gesture, resume() can stay pending until the first user input.
      const resume = ctx.state === 'suspended' ? ctx.resume() : undefined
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
      volume = level('volume', value)
      if (output) output.gain.value = volume
    },
    async play(code = 'Space', phase = 'down') {
      const ctx = audio()
      if (pack && pending && ctx.state === 'running' && active === pending) {
        player?.play(pack, code, phase)
        return
      }
      const ready = preload()
      const request = pending
      await Promise.all([ready, ctx.state === 'suspended' && ctx.resume()])
      if (request === pending && pack && ctx.state === 'running') player?.play(pack, code, phase)
    },
    async destroy() {
      if (destroyed) return
      destroyed = true
      disable()
      pending = undefined
      active = undefined
      pack = undefined
      player = undefined
      output?.disconnect()
      await context?.close()
      context = undefined
      output = undefined
    },
  }
}
