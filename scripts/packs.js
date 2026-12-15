import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { rmSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))

const rate = 44100
const loaders = []
const aliases = {
  default: 'default',
  del: 'Backspace',
  esc: 'Escape',
  ctrlLeft: 'ControlLeft',
  optionLeft: 'AltLeft',
  optionRight: 'AltRight',
  command: 'MetaLeft',
  arrLeft: 'ArrowLeft',
  arrRight: 'ArrowRight',
  arrDown: 'ArrowDown',
  arrUp: 'ArrowUp',
  pgUp: 'PageUp',
  pgDn: 'PageDown',
  '*': 'NumpadMultiply',
  '+': 'NumpadAdd',
  '/': 'Slash',
  '-': 'Minus',
  '=': 'Equal',
  '[': 'BracketLeft',
  ']': 'BracketRight',
  ';': 'Semicolon',
  "'": 'Quote',
  ',': 'Comma',
  '.': 'Period',
  '\\': 'Backslash',
  '`': 'Backquote',
}

function keyCode(key) {
  if (/^[a-z]$/.test(key)) return 'Key' + key.toUpperCase()
  if (/^\d$/.test(key)) return 'Digit' + key
  return aliases[key] ?? key[0].toUpperCase() + key.slice(1)
}

function mono(wav, sampleRate) {
  const channels = wav.readUInt16LE(22)
  const data = wav.indexOf('data', 36)
  if (
    data < 0 ||
    wav.readUInt16LE(20) !== 1 ||
    ![1, 2].includes(channels) ||
    wav.readUInt32LE(24) !== sampleRate ||
    wav.readUInt16LE(34) !== 16
  ) {
    throw new Error('Expected PCM16 and a consistent sample rate within a pack')
  }
  const samples = new Int16Array(
    wav.buffer,
    wav.byteOffset + data + 8,
    wav.readUInt32LE(data + 4) / 2,
  )
  if (channels === 1) return samples
  const left = samples.subarray(0, samples.length / 2)
  for (let i = 0; i < left.length; i++) left[i] = (samples[i * 2] + samples[i * 2 + 1]) / 2
  return left
}

// Mechvibes files contain both impacts. Locate the return strike after
// the initial click, then cut in the quietest 8 ms preceding it.
function splitStroke(samples, sampleRate) {
  const ms = sampleRate / 1000
  const peak = samples.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
  const onset = samples.findIndex(x => Math.abs(x) >= peak * 0.08)
  let strike = onset + Math.round(55 * ms)
  for (let i = strike; i < samples.length; i++) {
    if (Math.abs(samples[i]) > Math.abs(samples[strike])) strike = i
  }

  const width = Math.round(8 * ms)
  let energy = 0
  let minimum = Infinity
  let cut = 0
  const start = onset + Math.round(36 * ms)
  for (let i = start; i < strike; i++) {
    energy += samples[i] ** 2
    if (i >= start + width) energy -= samples[i - width] ** 2
    if (i >= start + width - 1 && energy <= minimum) {
      minimum = energy
      cut = i - Math.floor(width / 2)
    }
  }
  if (!cut || strike >= samples.length) throw new Error('Missing return strike')
  const down = samples.subarray(0, cut)
  // Keep the lead-in to the return short, even on noisy recordings.
  const up = samples.subarray(Math.max(cut, strike - Math.round(10 * ms)))
  // Taper the room tone at the cut before trimming each attack.
  const fade = Math.round(4 * ms)
  for (let i = 0; i < fade; i++) {
    down[down.length - 1 - i] *= i / fade
    up[i] *= i / fade
  }
  return { down, up }
}

function trim(samples) {
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  if (!peak) throw new Error('Silent sample')
  const attack = samples.findIndex((value) => Math.abs(value) >= peak * 0.08)
  // Keep 5 ms of room after the last audible tail before fading.
  const tail = samples.findLastIndex((value) => Math.abs(value) >= peak * 0.004)
  const clip = samples.subarray(Math.max(0, attack - 28), tail + 240)
  for (let i = 0; i < 24; i++) {
    clip[i] *= i / 24
    clip[clip.length - 1 - i] *= i / 24
  }
  return Buffer.from(clip.buffer, clip.byteOffset, clip.byteLength)
}

rmSync('src/generated', { recursive: true, force: true })
if (!process.argv.includes('--check')) rmSync('dist', { recursive: true, force: true })
mkdirSync('src/generated', { recursive: true })
for (const file of readdirSync('packs')
  .filter((name) => name.endsWith('.zip'))
  .sort()) {
  const id = file.slice(0, -4)
  const files = unzipSync(readFileSync('packs/' + file))
  const { sounds, license, metadata } = JSON.parse(new TextDecoder().decode(files['config.json']))
  const approved =
    id === 'quirky-quack'
      ? license.type === 'Pixabay Content License' && metadata.author === 'Clackety'
      : license.type === 'MIT' && ['tplai', 'mechvibes', 'webdevcody'].includes(metadata.author)
  if (!approved) throw new Error('Review license and update NOTICE.md for ' + id)

  const sampleRate = Buffer.from(files[sounds.default.down[0]]).readUInt32LE(24)
  const guard = Buffer.alloc(2 * Math.round(sampleRate * 0.006))
  const chunks = []
  let frames = 0
  // Resample the entire sprite once. Round absolute boundaries to avoid cumulative drift.
  const position = () => Math.round((frames * rate) / sampleRate)
  // Fallback keys frequently reference recordings already assigned to a letter.
  const ranges = new Map()
  function append(samples) {
    if (ranges.has(samples)) return ranges.get(samples)
    const clip = trim(samples)
    const start = position()
    frames += clip.length / 2
    const range = [start, position() - start]
    chunks.push(clip, guard)
    frames += guard.length / 2
    ranges.set(samples, range)
    return range
  }

  const combined = metadata.author === 'mechvibes' && metadata.supportsKeyUp === false
  const recordings = new Map()
  function recording(path) {
    if (!recordings.has(path)) {
      let samples = mono(Buffer.from(files[path]), sampleRate)
      // Red PBT F6 has three strokes. The first ends before 300 ms.
      if (id === 'cherry-mx-red-pbt' && path === '64.wav') {
        samples = samples.subarray(0, Math.round(sampleRate * 0.3))
      }
      recordings.set(path, combined ? splitStroke(samples, sampleRate) : { down: samples, up: samples })
    }
    return recordings.get(path)
  }

  const keys = {}
  for (const [key, { down, up }] of Object.entries(sounds)) {
    const releases = combined ? down : up
    if (!down.length || !releases.length) throw new Error('Missing samples in ' + id)
    keys[keyCode(key)] = {
      down: down.map(path => append(recording(path).down)),
      up: releases.map(path => append(recording(path).up)),
    }
  }

  const bytes = execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-f',
      's16le',
      '-ar',
      String(sampleRate),
      '-ac',
      '1',
      '-i',
      '-',
      '-ar',
      String(rate),
      '-c:a',
      'libmp3lame',
      '-b:a',
      '96k',
      '-write_xing',
      '0',
      '-id3v2_version',
      '0',
      '-f',
      'mp3',
      '-',
    ],
    { input: Buffer.concat(chunks) },
  )
  const sprite = { data: bytes.toString('base64'), keys }
  writeFileSync(
    'src/generated/' + id + '.ts',
    "import type { Sprite } from '../audio.js'\nconst pack: Sprite = " +
      JSON.stringify(sprite) +
      '\nexport default pack\n',
  )
  loaders.push("  '" + id + "': () => import('./generated/" + id + ".js'),")
}
writeFileSync('src/catalog.ts', 'export const catalog = {\n' + loaders.join('\n') + '\n}\n')
