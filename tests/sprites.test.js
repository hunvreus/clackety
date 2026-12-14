import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog } from '../dist/catalog.js'
import { load } from '../dist/audio.js'

test('every bundled clip has a prompt attack and ends before its neighbor', async () => {
  const context = {
    decodeAudioData(bytes) {
      const pcm = execFileSync('ffmpeg', [
        '-loglevel', 'error', '-f', 'mp3', '-i', '-', '-f', 'f32le', '-',
      ], { input: Buffer.from(bytes) })
      return new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
    },
  }
  const attacks = []
  for (const name of Object.keys(catalog)) {
    const pack = await load(context, name)
    let end = 0
    for (const [code, { down, up }] of pack) {
      assert.ok(down.length && up.length)
      for (const { buffer, offset, duration } of [...down, ...up]) {
        const start = Math.round(offset * 44100)
        assert.ok(start > end)
        end = start + Math.round(duration * 44100)
        assert.ok(end <= buffer.length)
        const clip = buffer.subarray(start, end)
        const peak = clip.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
        assert.ok(peak > 0.001, name + ' ' + code)
        const attack = clip.findIndex(x => Math.abs(x) >= 0.05 * peak) / 44.1
        assert.ok(attack < 5, name + ' ' + code + ' onset ' + attack + ' ms')
        attacks.push(attack)
      }
    }
  }
  attacks.sort((a, b) => a - b)
  assert.ok(attacks[Math.floor(attacks.length * 0.95)] < 1)
})
