import { catalog } from './catalog.js'

export type SwitchName = keyof typeof catalog
export const switches: readonly SwitchName[] = Object.freeze(Object.keys(catalog) as SwitchName[])
export type Phase = 'down' | 'up'
type Samples<T> = { down: readonly T[]; up?: readonly T[] }
/** A default sound and optional KeyboardEvent.code overrides. Samples are URLs. */
export type SoundPack = { default: Samples<string> } & Record<string, Samples<string>>
export type Switch = SwitchName | SoundPack
export type Decoded = Map<string, Samples<AudioBuffer>>

async function decode(context: AudioContext, url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Cannot load sample (HTTP ' + response.status + ')')
  return context.decodeAudioData(await response.arrayBuffer())
}

export async function load(context: AudioContext, selection: Switch): Promise<Decoded> {
  if (typeof selection === 'string' && !Object.hasOwn(catalog, selection)) {
    throw new RangeError('Unknown keyboard switch: ' + selection)
  }
  const pack = typeof selection === 'string' ? (await catalog[selection]()).default : selection
  if (!pack?.default?.down?.length) throw new TypeError('Expected default.down samples')
  const cache = new Map<string, Promise<AudioBuffer>>()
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

export function play(output: GainNode, pack: Decoded, code: string, phase: Phase, pitch: number, stereo: number) {
  const key = code === 'NumpadEnter' ? 'Enter' : code
  const sounds = (pack.get(code) ?? pack.get(key) ?? pack.get('default'))?.[phase]
  if (!sounds?.length) return

  const context = output.context
  const source = context.createBufferSource()
  source.buffer = sounds[Math.floor(Math.random() * sounds.length)]!
  source.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitch
  const gain = context.createGain()
  gain.gain.value = phase === 'down' ? 1 : 0.75
  source.connect(gain)
  const pan = (positions.get(key) ?? 0) * stereo
  if (pan) {
    const panner = context.createStereoPanner()
    panner.pan.value = pan
    gain.connect(panner).connect(output)
  } else {
    gain.connect(output)
  }
  source.start()
}
