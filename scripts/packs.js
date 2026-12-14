import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

const rate = 44100
const guard = Buffer.alloc(2 * 441)
const loaders = []
const codes = { default: 'default', space: 'Space', enter: 'Enter', backspace: 'Backspace' }

// Keep a little headroom before the attack and fade the cut edges.
function trim(pcm) {
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2)
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
  if (!peak) throw new Error('Silent sample')
  const attack = samples.findIndex(value => Math.abs(value) >= peak * 0.08)
  const clip = samples.subarray(Math.max(0, attack - 28))
  for (let i = 0; i < 24; i++) {
    clip[i] *= i / 24
    clip[clip.length - 1 - i] *= i / 24
  }
  return Buffer.from(clip.buffer, clip.byteOffset, clip.byteLength)
}

mkdirSync('src/generated', { recursive: true })
for (const file of readdirSync('packs').filter(name => name.endsWith('.zip')).sort()) {
  const id = file.slice(0, -4)
  const files = unzipSync(readFileSync('packs/' + file))
  const { sounds, license, metadata } = JSON.parse(new TextDecoder().decode(files['config.json']))
  if (license.type !== 'MIT' || metadata.author !== 'tplai') {
    throw new Error('Review license and update NOTICE.md for ' + id)
  }

  const chunks = []
  let frames = 0
  function append(path) {
    const wav = Buffer.from(files[path])
    const data = wav.indexOf('data', 36)
    if (data < 0 || wav.readUInt16LE(20) !== 1 || wav.readUInt16LE(22) !== 1 ||
        wav.readUInt32LE(24) !== rate || wav.readUInt16LE(34) !== 16) {
      throw new Error('Expected mono PCM16 at 44100 Hz in ' + id + '/' + path)
    }
    const clip = trim(wav.subarray(data + 8, data + 8 + wav.readUInt32LE(data + 4)))
    const range = [frames, clip.length / 2]
    chunks.push(clip, guard)
    frames += (clip.length + guard.length) / 2
    return range
  }

  const keys = {}
  for (const [key, code] of Object.entries(codes)) {
    const { down, up } = sounds[key]
    if (!down.length || !up.length) throw new Error('Missing samples in ' + id)
    keys[code] = { down: down.map(append), up: up.map(append) }
  }

  // Raw MP3 frames without gapless tags give a fixed encoder + decoder delay.
  const bytes = execFileSync('ffmpeg', [
    '-loglevel', 'error', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', '-',
    '-c:a', 'libmp3lame', '-b:a', '96k', '-write_xing', '0', '-id3v2_version', '0',
    '-f', 'mp3', '-',
  ], { input: Buffer.concat(chunks) })
  const sprite = { data: bytes.toString('base64'), keys }
  writeFileSync('src/generated/' + id + '.ts',
    "import type { Sprite } from '../audio.js'\nconst pack: Sprite = " +
    JSON.stringify(sprite) + "\nexport default pack\n")
  loaders.push("  '" + id + "': () => import('./generated/" + id + ".js'),")
}
writeFileSync('src/catalog.ts', 'export const catalog = {\n' + loaders.join('\n') + '\n}\n')
