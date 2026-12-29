import { accents, catalog, mice } from './catalog.js'

export type ReturnSound = keyof typeof accents
export const returnSounds: readonly ReturnSound[] = Object.freeze(Object.keys(accents) as ReturnSound[])
export type SwitchName = keyof typeof catalog
export const switches: readonly SwitchName[] = Object.freeze(Object.keys(catalog) as SwitchName[])
export type Phase = 'down' | 'up'
type Samples<T> = { down: readonly T[]; up?: readonly T[] }
/** A default sound and optional KeyboardEvent.code overrides. Samples are URLs. */
export type SoundPack = { default: Samples<string> } & Record<string, Samples<string>>
type Assignment = { voice?: SwitchName | 'imported'; volume?: number; tone?: number; muted?: boolean; audio?: string }
type Imported = {
  name?: string
  files: string[]
  keys: Record<string, { file: number; upFile?: number; timing?: [number, number][] }>
}
export type Layout = {
  name?: string
  base: SwitchName | 'imported'
  overrides: Record<string, Assignment>
  imported?: Imported
}
export type Switch = SwitchName | SoundPack | Layout
type Range = [start: number, length: number]
export type Sprite = { sampleRate: number; keys: Record<string, Samples<Range>> } & ({ data: string } | { url: string })
type Clip = { buffer: AudioBuffer; offset: number; duration?: number; volume?: number; rate?: number }
export type Decoded = Map<string, Samples<Clip>>

function decodeBase64(data: string): ArrayBuffer {
  const bytes = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> }
  if (bytes.fromBase64) return bytes.fromBase64(data).buffer
  const raw = atob(data)
  const result = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) result[i] = raw.charCodeAt(i)
  return result.buffer
}

// A/B switching should need neither a fetch nor a decode. Keep separate
// two-entry caches so previewing clicks never evicts the current keyboard.
function recentPacks<Name extends string>(load: (context: AudioContext, name: Name) => Promise<Decoded>) {
  const recent = new WeakMap<AudioContext, Map<Name, Promise<Decoded>>>()
  return async (context: AudioContext, name: Name) => {
    let packs = recent.get(context)
    if (!packs) recent.set(context, packs = new Map())
    const request = packs.get(name) ?? load(context, name)
    packs.delete(name)
    packs.set(name, request)
    if (packs.size > 2) packs.delete(packs.keys().next().value!)
    try {
      return await request
    } catch (error) {
      if (packs.get(name) === request) packs.delete(name)
      throw error
    }
  }
}

const loadBuiltin = recentPacks<SwitchName>(async (context, name) => {
  if (!Object.hasOwn(catalog, name)) throw new RangeError('Unknown keyboard switch: ' + name)
  return decodeSprite(context, (await catalog[name]()).default)
})

const loadBuiltinMouse = recentPacks<keyof typeof mice>(async (context, name) => {
  return decodeSprite(context, (await mice[name]()).default)
})

export async function loadMouse(context: AudioContext, source: Mix['mouseSound']) {
  if (typeof source === 'string') return loadBuiltinMouse(context, source)
  const pack = await source()
  if (!pack?.keys?.Left || !pack.keys.Right) throw new Error('Missing left or right click')
  return importedPack(context, pack)
}

export const loadReturn = recentPacks<ReturnSound>(async (context, name) => {
  return decodeSprite(context, (await accents[name]()).default)
})

async function decodeSprite(context: AudioContext, sprite: Sprite) {
  const { sampleRate, keys } = sprite
  const buffer = 'data' in sprite
    ? await context.decodeAudioData(decodeBase64(sprite.data))
    : (await decode(context, sprite.url)).buffer

  // Ranges are source frames. Web Audio resamples them to the output device.
  function clip([start, length]: Range): Clip {
    return { buffer, offset: start / sampleRate, duration: length / sampleRate }
  }
  const pack: Decoded = new Map()
  for (const [key, samples] of Object.entries(keys)) {
    pack.set(key, { down: samples.down.map(clip), up: samples.up?.map(clip) })
  }
  return pack
}

async function decode(context: AudioContext, url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Cannot load sample (HTTP ' + response.status + ')')
  return { buffer: await context.decodeAudioData(await response.arrayBuffer()), offset: 0 }
}

// A layout stores each imported file once. Reuse it while adjusting individual keys.
const decodedFiles = new WeakMap<AudioContext, WeakMap<Imported, Promise<Decoded>>>()

async function importedPack(context: AudioContext, pack: Imported) {
  let cache = decodedFiles.get(context)
  if (!cache) decodedFiles.set(context, cache = new WeakMap())
  const cached = cache.get(pack)
  if (cached) return cached
  const request = (async () => {
    const buffers = await Promise.all(pack.files.map(data => context.decodeAudioData(decodeBase64(data))))
    const result: Decoded = new Map()
    for (const [code, { file, timing, upFile }] of Object.entries(pack.keys)) {
      const buffer = buffers[file]!
      function slice([start, end]: [number, number]) {
        if (!(start >= 0 && end > start && start < buffer.duration * 1000 && end <= buffer.duration * 1000 + 100))
          throw new Error('Invalid audio timing for ' + code)
        return { buffer, offset: start / 1000, duration: (end - start) / 1000 }
      }
      result.set(code, {
        down: [timing ? slice(timing[0]!) : { buffer, offset: 0, duration: buffer.duration }],
        up: upFile !== undefined ? [{ buffer: buffers[upFile]!, offset: 0, duration: buffers[upFile]!.duration }]
          : timing?.[1] ? [slice(timing[1])] : [],
      })
    }
    return result
  })()
  cache.set(pack, request)
  try {
    return await request
  } catch (error) {
    cache.delete(pack)
    throw error
  }
}

// A single keyboard can use more voices than the two-entry A/B cache.
// Reuse only the current layout's assets when its levels or keys change.
type Assets = {
  clips: Map<string, Promise<AudioBuffer>>
  voices: Map<SwitchName, Promise<Decoded>>
}
const lastLayout = new WeakMap<AudioContext, Assets>()

async function layout(context: AudioContext, selection: Layout) {
  const previous = lastLayout.get(context)
  const clips = new Map<string, Promise<AudioBuffer>>()
  const voices = new Map<SwitchName, Promise<Decoded>>()
  lastLayout.set(context, { clips, voices })
  function resolve(name: Layout['base']) {
    if (name === 'imported') return selection.imported
      ? importedPack(context, selection.imported) : Promise.reject(new Error('Missing imported keyboard'))
    let request = voices.get(name)
    if (!request) {
      request = previous?.voices.get(name) ?? loadBuiltin(context, name)
      voices.set(name, request)
      request.catch(() => voices.delete(name))
    }
    return request
  }
  // Start all independent decodes before awaiting any of them. The next
  // request can then borrow in-flight clips as well as completed ones.
  const result: Decoded = new Map()
  const base = resolve(selection.base)
  const overrides = Object.entries(selection.overrides ?? {}).map(async ([code, edit]) => {
    if (edit.muted) {
      result.set(code, { down: [] })
      return
    }
    function adjust(clip: Clip) {
      return { ...clip, volume: edit.volume, rate: 2 ** ((edit.tone ?? 0) / 12) }
    }
    if (edit.audio) {
      const data = edit.audio
      const request = clips.get(data) ?? previous?.clips.get(data) ?? context.decodeAudioData(decodeBase64(data))
      clips.set(data, request)
      let buffer
      try { buffer = await request }
      catch (error) { clips.delete(data); throw error }
      result.set(code, { down: [adjust({ buffer, offset: 0, duration: buffer.duration })] })
    } else {
      const source = await resolve(edit.voice ?? selection.base)
      const find = (bank: Decoded) => bank.get(code) ?? (code === 'NumpadEnter' ? bank.get('Enter') : undefined) ?? bank.get('default')
      // Older layouts can reference a key missing from a partial pack.
      // Keep the original strike and release unless explicitly muted.
      const samples = find(source) ?? find(await base)
      if (samples) result.set(code, { down: samples.down.map(adjust), up: samples.up?.map(adjust) })
    }
  })
  const [fallback] = await Promise.all([base, ...overrides])
  return new Map([...fallback, ...result])
}

export async function load(context: AudioContext, selection: Switch): Promise<Decoded> {
  if (typeof selection === 'object' && selection && typeof selection.base === 'string')
    return layout(context, selection as Layout)
  lastLayout.delete(context)
  if (typeof selection === 'string') return loadBuiltin(context, selection)
  const pack = selection as SoundPack
  if (!pack?.default?.down?.length) throw new TypeError('Expected default.down samples')
  const cache = new Map<string, Promise<Clip>>()
  function sample(url: string) {
    let buffer = cache.get(url)
    if (!buffer) {
      buffer = decode(context, url)
      cache.set(url, buffer)
    }
    return buffer
  }

  const entries = await Promise.all(Object.entries(pack).map(async ([code, sounds]) => {
    const [down, up] = await Promise.all([
      Promise.all(sounds.down.map(sample)),
      Promise.all((sounds.up ?? []).map(sample)),
    ])
    return [code, { down, up }] as const
  }))
  return new Map(entries)
}

const rows = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM']
const positions = new Map<string, number>([['Enter', 1], ['Backspace', 1], ['Tab', -1], ['ShiftLeft', -1], ['ShiftRight', 1]])
for (const row of rows) {
  Array.from(row).forEach((key, i) => {
    positions.set((row === rows[0] ? 'Digit' : 'Key') + key, (2 * i - row.length + 1) / 10)
  })
}

// Balance stereo recordings without mixing one side into the other.
// StereoPannerNode crossfeeds stereo inputs, boosting correlated channels.
function balance(destination: GainNode) {
  const ctx = destination.context
  const input = ctx.createChannelSplitter(2)
  const left = ctx.createGain()
  const right = ctx.createGain()
  const merge = ctx.createChannelMerger(2)
  const mix = ctx.createGain()
  mix.channelCountMode = 'explicit'
  input.connect(left, 0)
  input.connect(right, 1)
  left.connect(merge, 0, 0)
  right.connect(merge, 0, 1)
  merge.connect(mix)
  mix.connect(destination)
  return {
    input,
    set(pan: number, stereo: number) {
      mix.channelCount = stereo ? 2 : 1
      const angle = (pan + 1) * Math.PI / 4
      left.gain.value = Math.cos(angle)
      right.gain.value = Math.sin(angle)
    },
  }
}

function panRoute(destination: GainNode, stereoRecording: boolean) {
  if (stereoRecording) return balance(destination)
  const input = destination.context.createStereoPanner()
  input.connect(destination)
  return { input, set(pan: number) { input.pan.value = pan } }
}

export interface Mix {
  pitch: number
  tone: number
  keyboardVolume: number
  releaseVolume: number
  /** A built-in ID or a lazy loader for an imported Left/Right click pack. */
  mouseSound: keyof typeof mice | (() => Promise<Imported>)
  mouse: boolean
  mouseVolume: number
  /** Defaults to releaseVolume for existing keyboard and mouse mixes. */
  mouseReleaseVolume?: number
  muteModifiers: boolean
  soften: boolean
  /** @deprecated Use returnSound. True selects Typewriter. */
  ding: boolean
  returnSound?: ReturnSound | 'off'
  /** Relative to the keyboard volume, 0–2. Default 0.75. */
  returnVolume?: number
  shiftReturnOnly?: boolean
  muteMedia: boolean
}

export type PlaybackMix = Required<Omit<Mix, 'ding' | 'mouseReleaseVolume'>> & Pick<Mix, 'mouseReleaseVolume'>

export function createPlayer(output: GainNode, mix: PlaybackMix, stereo: number) {
  const context = output.context
  const keyboard = context.createGain()
  keyboard.connect(output)
  const release = context.createGain()
  let clicks: GainNode | undefined
  let clickRelease: GainNode | undefined
  let rate = 1
  let accentBus: GainNode | undefined
  let accentPan: StereoPannerNode | undefined
  let ringing: { source: AudioBufferSourceNode; envelope: GainNode } | undefined

  function fadeReturn() {
    if (!ringing) return
    const now = context.currentTime
    ringing.envelope.gain.setValueAtTime(1, now)
    ringing.envelope.gain.linearRampToValueAtTime(0, now + 0.03)
    ringing.source.stop(now + 0.03)
    ringing = undefined
  }

  function playReturn(buffer: AudioBuffer) {
    if (!accentBus) {
      accentBus = context.createGain()
      accentBus.gain.value = mix.returnVolume
      accentPan = context.createStereoPanner()
      accentPan.pan.value = stereo * 0.3
      accentBus.connect(accentPan)
      accentPan.connect(keyboard)
    }
    fadeReturn()
    const source = context.createBufferSource()
    const envelope = context.createGain()
    source.buffer = buffer
    source.connect(envelope)
    envelope.connect(accentBus)
    ringing = { source, envelope }
    source.onended = () => {
      if (ringing?.source === source) ringing = undefined
    }
    source.start(context.currentTime + 0.015)
  }

  function setMix(next: PlaybackMix) {
    if (mix.returnSound !== next.returnSound) fadeReturn()
    if (accentBus) accentBus.gain.value = next.returnVolume
    mix = next
    rate = 2 ** (mix.tone / 12)
    keyboard.gain.value = mix.keyboardVolume
    release.gain.value = mix.releaseVolume
    if (clicks && clickRelease) {
      clicks.gain.value = mix.mouseVolume
      clickRelease.gain.value = mix.mouseReleaseVolume ?? mix.releaseVolume
    }
  }
  setMix(mix)
  release.connect(keyboard)

  // The keyboard has a small fixed set of pan positions. Reuse the routing
  // across overlapping notes, keeping the quieter releases on their own bus.
  type Route = ReturnType<typeof panRoute>
  const buses = () => ({ down: new Map<number, Route>(), up: new Map<number, Route>() })
  const mono = buses()
  const stereoClips = buses()
  const cursorMono = buses()
  const cursorStereo = buses()
  function setStereo(width: number) {
    if (width === stereo) return
    stereo = width
    if (accentPan) accentPan.pan.value = width * 0.3
    // Update ringing notes too, even if there are no more keystrokes.
    for (const bus of [mono.down, mono.up, stereoClips.down, stereoClips.up, cursorMono.down, cursorMono.up, cursorStereo.down, cursorStereo.up]) {
      for (const [position, route] of bus) route.set(stereo ? position * stereo : 0, stereo)
    }
  }

  function play(pack: Decoded, code: string, phase: Phase, cursor?: number, accent?: AudioBuffer) {
    const mouse = cursor !== undefined
    if (!mouse && mix.muteModifiers && /^(Shift|Control|Alt|Meta)(Left|Right)$|^CapsLock$/.test(code)) return false
    const key = code === 'NumpadEnter' ? 'Enter' : code
    const sounds = (pack.get(code) ?? pack.get(key) ?? pack.get('default'))?.[phase]
    if (!sounds?.length) return false

    const clip = sounds[Math.floor(Math.random() * sounds.length)]!
    const source = context.createBufferSource()
    source.buffer = clip.buffer
    const speed = (clip.rate ?? 1) * (1 + (Math.random() * 2 - 1) * mix.pitch) * (mouse ? 1 : rate)
    source.playbackRate.value = Math.max(0.01, speed)
    let signal: AudioNode = source
    const volume = clip.volume ?? 1
    if (volume !== 1) {
      const gain = context.createGain()
      gain.gain.value = volume
      source.connect(gain)
      signal = gain
    }
    let destination = phase === 'down' ? keyboard : release
    if (mouse) {
      if (!clicks || !clickRelease) {
        clicks = context.createGain()
        clicks.connect(output)
        clickRelease = context.createGain()
        clickRelease.connect(clicks)
        setMix(mix)
      }
      destination = phase === 'down' ? clicks : clickRelease
    }
    // Route bundled clips through the same equal-power pan law even in mono.
    const bundled = clip.duration !== undefined
    // Quantize cursor locations so the route cache stays bounded.
    const position = !stereo ? 0 : mouse ? Math.round(cursor * 10) / 10 : positions.get(key) ?? 0
    if (bundled || (stereo && position)) {
      const stereoRecording = bundled && clip.buffer.numberOfChannels === 2
      const routes = mouse ? (stereoRecording ? cursorStereo : cursorMono) : (stereoRecording ? stereoClips : mono)
      const bus = routes[phase]
      let route = bus.get(position)
      if (!route) {
        route = panRoute(destination, stereoRecording)
        route.set(position * stereo, stereo)
        bus.set(position, route)
      }
      signal.connect(route.input)
    } else {
      signal.connect(destination)
    }
    // Web Audio measures duration in source-buffer seconds, independent
    // of playbackRate. Scaling it again would play the neighboring key.
    source.start(0, clip.offset, clip.duration)
    if (accent && volume && output.gain.value && mix.keyboardVolume && mix.returnVolume) playReturn(accent)
    return true
  }
  return { play, setStereo, setMix }
}
