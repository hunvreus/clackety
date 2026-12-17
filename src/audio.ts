import { catalog } from './catalog.js'

export type SwitchName = keyof typeof catalog
export const switches: readonly SwitchName[] = Object.freeze(Object.keys(catalog) as SwitchName[])
export type Phase = 'down' | 'up'
type Samples<T> = { down: readonly T[]; up?: readonly T[] }
/** A default sound and optional KeyboardEvent.code overrides. Samples are URLs. */
export type SoundPack = { default: Samples<string> } & Record<string, Samples<string>>
export type Switch = SwitchName | SoundPack
type Range = [start: number, length: number]
export type Sprite = { sampleRate: number; data: string; keys: Record<string, Samples<Range>> }
type Clip = { buffer: AudioBuffer; offset: number; duration?: number }
export type Decoded = Map<string, Samples<Clip>>

function decodeBase64(data: string): ArrayBuffer {
  const bytes = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> }
  if (bytes.fromBase64) return bytes.fromBase64(data).buffer
  const raw = atob(data)
  const result = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) result[i] = raw.charCodeAt(i)
  return result.buffer
}

async function builtin(context: AudioContext, name: SwitchName): Promise<Decoded> {
  if (!Object.hasOwn(catalog, name)) throw new RangeError('Unknown keyboard switch: ' + name)
  const { sampleRate, data, keys } = (await catalog[name]()).default
  const buffer = await context.decodeAudioData(decodeBase64(data))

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

// Keep only the two most recently selected built-ins for fast A/B switching.
const recent = new WeakMap<AudioContext, Map<SwitchName, Promise<Decoded>>>()

export async function load(context: AudioContext, selection: Switch): Promise<Decoded> {
  if (typeof selection === 'string') {
    let packs = recent.get(context)
    if (!packs) recent.set(context, packs = new Map())
    const request = packs.get(selection) ?? builtin(context, selection)
    packs.delete(selection)
    packs.set(selection, request)
    if (packs.size > 2) packs.delete(packs.keys().next().value!)
    try {
      return await request
    } catch (error) {
      if (packs.get(selection) === request) packs.delete(selection)
      throw error
    }
  }
  const pack = selection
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
const positions = new Map<string, number>([['Enter', 1], ['Backspace', 1], ['Tab', -1]])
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

export function createPlayer(output: GainNode, pitch: number, stereo: number) {
  const context = output.context
  const release = context.createGain()
  release.gain.value = 0.75
  release.connect(output)

  // The keyboard has a small fixed set of pan positions. Reuse the routing
  // across overlapping notes, keeping the quieter releases on their own bus.
  type Route = ReturnType<typeof panRoute>
  const buses = () => ({ down: new Map<number, Route>(), up: new Map<number, Route>() })
  const mono = buses()
  const stereoClips = buses()
  function setStereo(width: number) {
    if (width === stereo) return
    stereo = width
    // Update ringing notes too, even if there are no more keystrokes.
    for (const bus of [mono.down, mono.up, stereoClips.down, stereoClips.up]) {
      for (const [position, route] of bus) route.set(stereo ? position * stereo : 0, stereo)
    }
  }

  function play(pack: Decoded, code: string, phase: Phase) {
    const key = code === 'NumpadEnter' ? 'Enter' : code
    const sounds = (pack.get(code) ?? pack.get(key) ?? pack.get('default'))?.[phase]
    if (!sounds?.length) return false

    const clip = sounds[Math.floor(Math.random() * sounds.length)]!
    const source = context.createBufferSource()
    source.buffer = clip.buffer
    source.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitch
    const destination = phase === 'down' ? output : release
    // Route bundled clips through the same equal-power pan law even in mono.
    const bundled = clip.duration !== undefined
    const position = positions.get(key) ?? 0
    if (bundled || (stereo && position)) {
      const stereoRecording = bundled && clip.buffer.numberOfChannels === 2
      const bus = (stereoRecording ? stereoClips : mono)[phase]
      let route = bus.get(position)
      if (!route) {
        route = panRoute(destination, stereoRecording)
        route.set(position * stereo, stereo)
        bus.set(position, route)
      }
      source.connect(route.input)
    } else {
      source.connect(destination)
    }
    source.start(0, clip.offset, clip.duration)
    return true
  }
  return { play, setStereo }
}
