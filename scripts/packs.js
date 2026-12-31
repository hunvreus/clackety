import { mousePacks } from '../assets/mouse-packs.js'
import { keyCode } from '../assets/key-code.js'
import { recordedClick } from './clicks.js'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { rmSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))

const loaders = []
function pcm(wav, sampleRate, channels) {
  let data = 12
  while (data + 8 <= wav.length && wav.toString('ascii', data, data + 4) !== 'data') {
    const size = wav.readUInt32LE(data + 4)
    data += 8 + size + (size & 1)
  }
  if (
    data + 8 > wav.length ||
    data + 8 + wav.readUInt32LE(data + 4) > wav.length ||
    wav.readUInt16LE(22) !== channels ||
    wav.readUInt16LE(20) !== 1 ||
    ![1, 2].includes(channels) ||
    wav.readUInt32LE(24) !== sampleRate ||
    wav.readUInt16LE(34) !== 16
  ) {
    throw new Error('Expected PCM16 and a consistent sample rate within a pack')
  }
  return new Int16Array(
    wav.buffer,
    wav.byteOffset + data + 8,
    wav.readUInt32LE(data + 4) / 2,
  )
}

// Use a mono guide only to find cuts. Keep every original channel in the pack.
function guide(samples, channels) {
  if (channels === 1) return samples
  const mix = new Int16Array(samples.length / 2)
  for (let i = 0; i < mix.length; i++) mix[i] = (samples[i * 2] + samples[i * 2 + 1]) / 2
  return mix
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
  return { cut, release: Math.max(cut, strike - Math.round(10 * ms)) }
}

function trim(raw, channels, sampleRate, split) {
  const samples = guide(raw, channels)
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  if (!peak) throw new Error('Silent sample')
  const attack = samples.findIndex(value => Math.abs(value) >= peak * 0.08)
  const start = Math.max(0, attack - Math.round(sampleRate * 0.00065))
  // Preserve the recorded decay. Only taper the edges, never the main impact.
  const clip = raw.subarray(start * channels)
  const frames = clip.length / channels
  const fadeIn = Math.min(attack - start, Math.round(sampleRate * 0.0005))
  const fadeOut = Math.min(frames - (attack - start) - 1, Math.round(sampleRate * (split ? 0.008 : 0.002)))
  for (let i = 0; i < Math.max(fadeIn, fadeOut); i++) {
    for (let c = 0; c < channels; c++) {
      if (i < fadeIn) clip[i * channels + c] *= i / fadeIn
      if (i < fadeOut) clip[(frames - i - 1) * channels + c] *= (1 - Math.cos(Math.PI * i / fadeOut)) / 2
    }
  }
  return Buffer.from(clip.buffer, clip.byteOffset, clip.byteLength)
}

rmSync('src/generated', { recursive: true, force: true })
mkdirSync('src/generated', { recursive: true })
for (const file of readdirSync('packs')
  .filter((name) => name.endsWith('.zip'))
  .sort().concat('orochi.zip')) {
  const id = file.slice(0, -4)
  const mouse = id === 'orochi'
  const files = unzipSync(readFileSync((mouse ? 'assets/' : 'packs/') + file))
  const { sounds, license, metadata } = JSON.parse(new TextDecoder().decode(files['config.json']))
  const approved = mouse
    ? license.type === 'CC0' && metadata.author === 'Sadiquecat'
    : id === 'quirky-quack'
      ? license.type === 'Pixabay Content License' && metadata.author === 'Clackety'
      : license.type === 'MIT' && ['tplai', 'mechvibes', 'webdevcody', 'joshwcomeau'].includes(metadata.author)
  if (!approved) throw new Error('Review license and update NOTICE.md for ' + id)

  const header = Buffer.from(files[(mouse ? sounds.left : sounds.default).down[0]])
  const sampleRate = header.readUInt32LE(24)
  const channels = header.readUInt16LE(22)
  const frameSize = channels * 2
  const guard = Buffer.alloc(frameSize * Math.round(sampleRate * 0.002))
  const chunks = []
  let frames = 0
  // Fallback keys frequently reference recordings already assigned to a letter.
  const ranges = new Map()
  function append(samples, split = false) {
    if (ranges.has(samples)) return ranges.get(samples)
    const clip = trim(samples, channels, sampleRate, split)
    const range = [frames, clip.length / frameSize]
    chunks.push(clip, guard)
    frames += (clip.length + guard.length) / frameSize
    ranges.set(samples, range)
    return range
  }

  const combined = metadata.author === 'mechvibes' && metadata.supportsKeyUp === false
  const recordings = new Map()
  function recording(path) {
    if (!recordings.has(path)) {
      let samples = pcm(Buffer.from(files[path]), sampleRate, channels)
      // Red PBT F6 has three strokes. The first ends before 300 ms.
      if (id === 'cherry-mx-red-pbt' && path === '64.wav') {
        samples = samples.subarray(0, Math.round(sampleRate * 0.3) * channels)
      }
      if (combined) {
        const { cut, release } = splitStroke(guide(samples, channels), sampleRate)
        recordings.set(path, {
          down: samples.subarray(0, cut * channels),
          up: samples.subarray(release * channels),
        })
      } else {
        recordings.set(path, { down: samples, up: samples })
      }
    }
    return recordings.get(path)
  }

  const keys = {}
  for (const [key, { down, up }] of Object.entries(sounds)) {
    const releases = combined ? down : up
    if (!down.length || !releases.length) throw new Error('Missing samples in ' + id)
    keys[keyCode(key)] = {
      down: down.map(path => append(recording(path).down, combined)),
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
      '-ac', String(channels),
      '-i', '-',
      '-bitexact',
      '-metadata_header_padding', '0',
      '-f', 'flac',
      '-',
    ],
    { input: Buffer.concat(chunks), maxBuffer: 16 * 1024 * 1024 },
  )
  const sprite = { sampleRate, data: bytes.toString('base64'), keys }
  writeFileSync(
    mouse ? 'src/orochi.ts' : 'src/generated/' + id + '.ts',
    "import type { Sprite } from '" + (mouse ? './' : '../') + "audio.js'\nconst pack: Sprite = " +
      JSON.stringify(sprite) +
      '\nexport default pack\n',
  )
  if (!mouse) loaders.push("  '" + id + "': () => import('./generated/" + id + ".js'),")
}
const mice = mousePacks.map(({ id }) => {
  const path = id === 'orochi' ? id : 'generated/' + id
  return `  '${id}': () => import('./${path}.js'),`
})
const accents = readdirSync('assets/return').filter(file => /^return-[a-z-]+\.wav$/.test(file)).sort().map(file => {
  const id = file.slice(7, -4)
  const samples = pcm(readFileSync('assets/return/' + file), 48000, 1)
  writeMono('return-' + id, samples, { Enter: { down: [[0, samples.length]] } }, 48000)
  return `  '${id}': () => import('./generated/return-${id}.js'),`
})
writeFileSync('src/catalog.ts', 'export const catalog = {\n' + loaders.join('\n') + '\n}\n' +
  'export const mice = {\n' + mice.join('\n') + '\n}\n' +
  'export const accents = {\n' + accents.join('\n') + '\n}\n')

for (const { id: name } of mousePacks) {
  if (name === 'orochi') continue
  const { pcm, keys, sampleRate } = recordedClick(name, file => execFileSync('ffmpeg', ['-v', 'error', '-i', file,
      '-ar', '48000', '-ac', '1', '-f', 's16le', '-']))
  writeMono(name, pcm, keys, sampleRate)
}

function writeMono(name, pcm, keys, sampleRate) {
  const data = execFileSync('ffmpeg', ['-v', 'error', '-f', 's16le', '-ar', String(sampleRate),
    '-ac', '1', '-i', '-', '-bitexact', '-metadata_header_padding', '0', '-f', 'flac', '-'],
    { input: pcm }).toString('base64')
  writeFileSync('src/generated/' + name + '.ts', "import type { Sprite } from '../audio.js'\nexport default " +
    JSON.stringify({ sampleRate, keys, data }) + ' satisfies Sprite\n')
}
