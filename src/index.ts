import { accents, mice } from './catalog.js'
import { createPlayer, load, loadMouse, loadReturn } from './audio.js'
import type { Decoded, Mix, Phase, PlaybackMix, Switch } from './audio.js'

export { switches, returnSounds } from './audio.js'
export type { Layout, Mix, Phase, ReturnSound, SoundPack, Switch, SwitchName } from './audio.js'

export interface Options extends Partial<Mix> {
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

type Modifiers = Partial<Pick<KeyboardEvent, 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey' | 'isComposing'>>

function shiftOnly(keys?: Modifiers) {
  return !!keys?.shiftKey && !keys.ctrlKey && !keys.altKey && !keys.metaKey
}

export interface Keyboard {
  readonly enabled: boolean
  enable(): Promise<void>
  disable(): void
  preload(): Promise<void>
  /** Warm the click pack without loading any keyboard recordings. */
  preloadMouse(): Promise<void>
  /** Pause existing audio and retain decoded samples until resume(). */
  suspend(): void
  /** Best-effort wake of an existing audio context. Does not play or attach listeners. */
  resume(): void
  setSwitch(selection: Switch): Promise<void>
  setVolume(volume: number): void
  setStereo(width: number): void
  setMix(settings: Partial<Mix>): void
  /** Suppress new sounds for this many milliseconds. Pass zero to wake. */
  sleep(milliseconds: number): void
  /** Route this context to a browser-authorized output. Empty string selects the default. */
  setOutputDevice(id: string): Promise<void>
  playMouse(button?: number, phase?: Phase, pan?: number): Promise<void>
  /** Play one sample. Optional maxDelay drops stale real-time input during device wake. */
  play(code?: string, phase?: Phase, maxDelay?: number, modifiers?: Modifiers): Promise<void>
  destroy(): Promise<void>
}

function level(name: string, value: number, max = 1) {
  if (!Number.isFinite(value) || value < 0 || value > max) {
    throw new RangeError(name + ' must be between 0 and ' + max)
  }
  return value
}

const defaults: PlaybackMix = {
  pitch: 0.01, tone: 0, keyboardVolume: 1, releaseVolume: 0.75,
  mouseSound: 'orochi', mouse: false, mouseVolume: 1, muteModifiers: false, soften: false, muteMedia: false,
  returnSound: 'off', returnVolume: 0.75, shiftReturnOnly: false,
}

function resolveMix(previous: PlaybackMix, changes: Partial<Mix>): PlaybackMix {
  const next = { ...previous }
  if (changes.mouseReleaseVolume !== undefined) next.mouseReleaseVolume = level('mouseReleaseVolume', changes.mouseReleaseVolume, 2)
  if (changes.ding !== undefined && changes.returnSound === undefined) {
    if (typeof changes.ding !== 'boolean') throw new TypeError('Invalid ding')
    next.returnSound = changes.ding ? 'typewriter' : 'off'
  }
  for (const key of Object.keys(defaults) as (keyof PlaybackMix)[]) {
    const value = changes[key]
    if (value === undefined) continue
    if (key === 'mouseSound' && typeof value === 'function') {
      next.mouseSound = value
      continue
    }
    if (typeof value !== typeof defaults[key]) throw new TypeError('Invalid ' + key)
    if (key === 'returnSound' && value !== 'off' && !Object.hasOwn(accents, String(value))) throw new RangeError('Unknown Return sound')
    if (key === 'mouseSound' && !Object.hasOwn(mice, String(value))) throw new RangeError('Unknown mouse sound')
    if (typeof value === 'number') {
      if (key === 'tone') level(key, Math.abs(value), 12)
      else level(key, value, key === 'pitch' ? 1 : 2)
    }
    Object.assign(next, { [key]: value })
  }
  return next
}

export function clackety(options: Options = {}): Keyboard {
  let mix = resolveMix(defaults, options)
  let accent: AudioBuffer | undefined
  let accentRequest: Promise<void> | undefined
  let mousePack: Decoded | undefined
  let mouseRequest: Promise<void> | undefined
  const buttons = new Set<number>()
  const media = new Set<HTMLMediaElement>()
  function trackMedia(event: Event) {
    const el = event.target as HTMLMediaElement | null
    if (!el || !['audio', 'video'].includes(el.localName) && !(el instanceof HTMLMediaElement)) return
    if (el.paused || el.ended || el.muted || !el.volume || event.type === 'emptied') media.delete(el)
    else media.add(el)
  }
  let sleepUntil = 0
  function muted() {
    if (sleepUntil && Date.now() < sleepUntil) return true
    if (!mix.muteMedia) return false
    for (const el of media) {
      if (el.isConnected && !el.paused && !el.ended && !el.muted && el.volume) return true
      media.delete(el)
    }
    return false
  }

  let mediaEvents: AbortController | undefined
  function watchMedia() {
    if (mix.muteMedia && !mediaEvents && typeof document !== 'undefined') {
      mediaEvents = new AbortController()
      const documents = [document]
      // An editor can live in a same-origin iframe below a playing video.
      // Never inspect media on a cross-origin page.
      if (typeof window !== 'undefined' && window.top && window !== window.top) {
        try { documents.push(window.top.document) } catch { /* cross-origin */ }
      }
      for (const scope of documents) {
        for (const type of ['playing', 'pause', 'ended', 'volumechange', 'emptied']) {
          scope.addEventListener(type, trackMedia, { capture: true, signal: mediaEvents.signal })
        }
        scope.querySelectorAll<HTMLMediaElement>('audio,video').forEach(el => {
          if (!el.paused && !el.ended && !el.muted && el.volume) media.add(el)
        })
      }
    } else if (!mix.muteMedia && mediaEvents) {
      mediaEvents.abort()
      mediaEvents = undefined
      media.clear()
    }
  }
  let stereo = level('stereo', options.stereo ?? 0)
  let volume = level('volume', options.volume ?? 0.5, 2)
  let selection = options.switch ?? 'novelkeys-cream'
  let context: AudioContext | undefined
  let output: GainNode | undefined
  let shaper: WaveShaperNode | undefined
  let player: ReturnType<typeof createPlayer> | undefined
  let pack: Decoded | undefined
  let activeSelection: Switch | undefined
  let active: Promise<void> | undefined
  let pending: Promise<void> | undefined
  let listeners: AbortController | undefined
  let destroyed = false
  const pressed = new Map<string, Decoded>()
  const resuming = new Map<string, { started: number; released: boolean }>()

  function applyVolume() {
    if (!output || !context) return
    if ((volume > 1 || mix.soften) && !shaper) {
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
    } else if (volume <= 1 && !mix.soften && shaper) {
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
    player = createPlayer(output, mix, stereo)
  }

  function audio() {
    if (destroyed) throw new Error('Keyboard has been destroyed')
    if (!context) {
      context = new AudioContext({ latencyHint: 'interactive' })
      watchMedia()
      connect(context)
      if (options.autoResume) context.onstatechange = unlock
    }
    return context
  }

  function prepareReturn(ctx: AudioContext) {
    if (mix.returnSound === 'off' || !mix.returnVolume || accent) return
    if (accentRequest) return accentRequest
    const request = loadReturn(ctx, mix.returnSound).then(pack => {
      if (accentRequest === request) accent = pack.get('Enter')!.down[0]!.buffer
    }).catch(() => {
      // An unavailable extra must never silence typing. Allow retry on preload.
    }).finally(() => {
      if (accentRequest === request) accentRequest = undefined
    })
    return accentRequest = request
  }

  function includeReturn(code: string, keys?: Modifiers) {
    // Enter can confirm an input method's text without starting a new line.
    return (code === 'Enter' || code === 'NumpadEnter') && !keys?.isComposing && (!mix.shiftReturnOnly || shiftOnly(keys))
  }

  function prepareMouse(ctx: AudioContext) {
    if (mouseRequest) return mouseRequest
    const request = loadMouse(ctx, mix.mouseSound).then(result => {
      if (!destroyed && request === mouseRequest) mousePack = result
    }).catch(error => {
      if (request === mouseRequest) mouseRequest = undefined
      throw error
    })
    return mouseRequest = request
  }

  async function playMouse(button = 0, phase: Phase = 'down', pan = 0) {
    if (!mix.mouse || muted() || !Number.isFinite(pan)) return
    const ctx = audio()
    const current = player
    if (!current) return
    if (!mousePack || ctx.state !== 'running') {
      const chosen = mix.mouseSound
      const started = performance.now()
      await Promise.all([prepareMouse(ctx), ctx.state !== 'running' && ctx.state !== 'closed' && ctx.resume()])
      if (mix.mouseSound !== chosen || performance.now() - started > 150) return
    }
    if (mousePack && current === player && mix.mouse && ctx.state === 'running' && !muted()) {
      current.play(mousePack, button === 2 ? 'Right' : 'Left', phase, Math.max(-1, Math.min(1, pan)))
    }
  }

  function onMouse(event: Event) {
    const { button, clientX } = event as MouseEvent
    if (!mix.mouse || !player) return
    const down = event.type === 'mousedown'
    if (down) {
      if (muted()) return
      buttons.add(button)
    } else if (!buttons.delete(button)) return
    void playMouse(button, down ? 'down' : 'up', 2 * clientX / window.innerWidth - 1).catch(() => {})
  }

  async function preload(waitForExtras = true) {
    const ctx = audio()
    if (!pending) {
      const chosen = selection
      const request = load(ctx, chosen).then(result => {
        if (pending === request) {
          pack = result
          active = request
          activeSelection = chosen
        }
      }).catch(error => {
        if (pending === request) {
          // A bad file must not poison subsequent manual previews.
          pending = active
          if (activeSelection) selection = activeSelection
          else disable()
        }
        throw error
      })
      pending = request
    }
    const request = pending
    // An unavailable optional recording must never silence typing.
    const extra = prepareReturn(ctx)
    const clicks = mix.mouse && !mousePack ? prepareMouse(ctx).catch(() => {}) : undefined
    if (waitForExtras) await Promise.all([request, clicks, extra])
    return request
  }

  function unlock() {
    if (player && context && context.state !== 'running' && context.state !== 'closed') {
      void context.resume().catch(() => {})
    }
  }

  function clear() {
    buttons.clear()
    pressed.clear()
    resuming.clear()
  }

  function press(code: string, keys: Modifiers) {
    if (muted() || !pack) return
    if (player?.play(pack, code, 'down', undefined, includeReturn(code, keys) ? accent : undefined))
      pressed.set(code, pack)
  }

  function release(code: string) {
    const original = pressed.get(code)
    pressed.delete(code)
    if (original && !muted() && context?.state === 'running') player?.play(original, code, 'up')
  }

  function onKey(event: Event) {
    const keys = event as KeyboardEvent
    const { code, repeat } = keys
    if (!player) return
    const waiting = resuming.get(code)
    if (event.type === 'keydown') {
      if (!code || repeat || pressed.has(code) || (waiting && !waiting.released)) return
      if (waiting) resuming.delete(code)
      if (context?.state === 'running') {
        press(code, keys)
      } else if (context && context.state !== 'closed') {
        const tap = { started: performance.now(), released: false }
        resuming.set(code, tap)
        void context.resume().then(() => {
          if (resuming.get(code) !== tap) return
          resuming.delete(code)
          // Keep a quick tap across device wake, discard stale queued input.
          if (performance.now() - tap.started > 150 || context?.state !== 'running') return
          press(code, keys)
          if (tap.released) release(code)
        }, () => {
          if (resuming.get(code) === tap) resuming.delete(code)
        })
      }
    } else {
      if (waiting) waiting.released = true
      release(code)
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
    preload: () => preload(),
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
      const resume = player && ctx.state !== 'running' && ctx.state !== 'closed' ? ctx.resume() : undefined
      const ready = globalThis.navigator?.userActivation?.isActive ? resume : undefined
      if (!ready) void resume?.catch(() => {})
      if (!listeners) {
        const target = options.target ?? document
        listeners = new AbortController()
        const settings = { capture: true, signal: listeners.signal }
        target.addEventListener('keydown', onKey, settings)
        target.addEventListener('keyup', onKey, settings)
        target.addEventListener('mousedown', onMouse, settings)
        target.addEventListener('mouseup', onMouse, settings)
        for (const type of ['dragstart', 'contextmenu', 'pointercancel'])
          target.addEventListener(type, () => buttons.clear(), settings)
        target.addEventListener('pointerdown', unlock, settings)
        // Descendant blur is normal when Tab or a mouse click moves focus.
        const direct = { signal: listeners.signal }
        if ('contains' in target && target !== document) {
          target.addEventListener('focusout', event => {
            const next = (event as FocusEvent).relatedTarget
            if (!next || !('nodeType' in next) || !target.contains(next as Node)) clear()
          }, direct)
        } else target.addEventListener('blur', clear, direct)
        if (target !== document.defaultView) document.defaultView?.addEventListener('blur', clear, direct)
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
      return preload(false)
    },
    playMouse,
    async preloadMouse() {
      if (mix.mouse) await prepareMouse(audio())
    },
    sleep(milliseconds) {
      if (!Number.isFinite(milliseconds) || milliseconds < 0) throw new RangeError('Invalid sleep duration')
      sleepUntil = milliseconds ? Date.now() + milliseconds : 0
      clear()
    },
    async setOutputDevice(id) {
      const ctx = audio() as AudioContext & { setSinkId?: (id: string) => Promise<void> }
      if (!ctx.setSinkId) throw new DOMException('Output selection unavailable', 'NotSupportedError')
      await ctx.setSinkId(id)
    },
    setMix(changes) {
      const next = resolveMix(mix, changes)
      if (mix.returnSound !== next.returnSound) accent = accentRequest = undefined
      if (mix.mouseSound !== next.mouseSound) {
        mousePack = undefined
        mouseRequest = undefined
        buttons.clear()
      }
      mix = next
      if (!mix.mouse) buttons.clear()
      if (context && !destroyed) {
        watchMedia()
        void prepareReturn(context)
        if (mix.mouse) void prepareMouse(context).catch(() => {})
      }
      player?.setMix(mix)
      applyVolume()
    },
    setStereo(width) {
      stereo = level('stereo', width)
      player?.setStereo(stereo)
    },
    setVolume(value) {
      volume = level('volume', value, 2)
      applyVolume()
    },
    async play(code = 'Space', phase = 'down', maxDelay = Infinity, modifiers) {
      const ctx = audio()
      const current = player
      if (!current || muted()) return
      // Intentional previews can wait for a cold recording. Never delay live typing.
      const enter = phase === 'down' && includeReturn(code, modifiers)
      const extra = enter && maxDelay === Infinity ? prepareReturn(ctx) : undefined
      if (!extra && pack && pending && ctx.state === 'running' && active === pending) {
        current.play(pack, code, phase, undefined, enter ? accent : undefined)
        return
      }
      const start = performance.now()
      const ready = preload(false)
      const request = pending
      await Promise.all([ready, extra, ctx.state !== 'running' && ctx.state !== 'closed' && ctx.resume()])
      if (performance.now() - start <= maxDelay && !muted() && current === player && request === pending && pack && ctx.state === 'running') {
        current.play(pack, code, phase, undefined, enter ? accent : undefined)
      }
    },
    async destroy() {
      if (destroyed) return
      destroyed = true
      mediaEvents?.abort()
      media.clear()
      accent = accentRequest = undefined
      mousePack = undefined
      disable()
      pending = undefined
      active = undefined
      activeSelection = undefined
      pack = undefined
      disconnect()
      if (context) context.onstatechange = null
      await context?.close()
      context = undefined
    },
  }
}
