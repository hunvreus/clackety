import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { catalog } from '../dist/catalog.js'
import { load } from '../dist/audio.js'

test('every bundled clip has a prompt attack and ends before its neighbor', async () => {
  const context = {
    decodeAudioData(bytes) {
      const pcm = execFileSync('ffmpeg', [
        '-loglevel', 'error', '-f', 'flac', '-i', '-', '-ac', '1', '-f', 'f32le', '-',
      ], { input: Buffer.from(bytes), maxBuffer: 8 * 1024 * 1024 })
      return new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4)
    },
  }
  const attacks = []
  for (const name of Object.keys(catalog)) {
    const { sampleRate } = (await catalog[name]()).default
    const pack = await load(context, name)
    const ordered = new Map()
    if (/^(cherry-mx-|everglide-|topre-purple)/.test(name)) {
      assert.ok(pack.size >= 80)
      assert.equal(pack.get('KeyT').down[0].offset, pack.get('default').down[0].offset)
      assert.ok(pack.has('Backspace'))
    }
    let end = -1
    for (const [code, { down, up }] of pack) {
      assert.ok(down.length)
      assert.ok(up?.length, name + ' ' + code)
      if (name === 'cherry-mx-red-pbt' && code === 'F6') {
        assert.ok(down[0].duration + up[0].duration < 0.3)
      }
      if (name === 'cherry-mx-black-abs' && code === 'ShiftLeft') {
        // The original recording contains a second impact at 140 ms.
        assert.ok(down[0].duration < 0.14)
        assert.ok(up[0].duration > 0.04)
      }
      for (const { buffer, offset, duration } of [...down, ...(up ?? [])]) {
        const start = Math.round(offset * sampleRate)
        if (ordered.has(start)) {
          assert.equal(ordered.get(start), duration)
          continue
        }
        ordered.set(start, duration)
        assert.ok(start > end)
        end = start + Math.round(duration * sampleRate)
        assert.ok(end <= buffer.length)
        const clip = buffer.subarray(start, end)
        const peak = clip.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
        assert.ok(peak > 0.001, name + ' ' + code)
        const attack = clip.findIndex(x => Math.abs(x) >= 0.05 * peak) * 1000 / sampleRate
        assert.ok(attack < 5, name + ' ' + code + ' onset ' + attack + ' ms')
        attacks.push(attack)
      }
    }
  }
  attacks.sort((a, b) => a - b)
  assert.ok(attacks[Math.floor(attacks.length * 0.95)] < 1)
})

test('split presses and releases retain the original stereo PCM between fades', async () => {
  for (const [name, rate] of [['cherry-mx-black-abs', 44100], ['everglide-oreo', 48000]]) {
    const files = unzipSync(readFileSync('packs/' + name + '.zip'))
    const { sounds } = JSON.parse(new TextDecoder().decode(files['config.json']))
    const { data, sampleRate, keys } = (await catalog[name]()).default
    assert.equal(sampleRate, rate)
    const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', '-', '-f', 's16le', '-'], {
      input: Buffer.from(data, 'base64'), maxBuffer: 8 * 1024 * 1024,
    })
    for (const [key, code] of [['shiftLeft', 'ShiftLeft'], ['a', 'KeyA'], ['space', 'Space']]) {
      const wav = Buffer.from(files[sounds[key].down[0]])
      let previousEnd = wav.indexOf('data', 36) + 8
      for (const phase of ['down', 'up']) {
        const [start, frames] = keys[code][phase][0]
        const middle = pcm.subarray((start + 32) * 4, (start + frames - Math.ceil(rate * 0.008)) * 4)
        assert.ok(middle.length > 0)
        const index = wav.indexOf(middle, previousEnd)
        assert.ok(index >= previousEnd, name + ' ' + code + ' ' + phase)
        previousEnd = index + middle.length
      }
    }
  }
})

test('recorded mouse packs start promptly and have distinct, level-matched presses and releases', async () => {
  for (const id of ['soft', 'crisp', 'classic', 'tactile']) {
    const { default: { data, sampleRate, keys } } = await import('../dist/generated/' + id + '.js')
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 's16le', '-'],
      { input: Buffer.from(data, 'base64') })
    for (const button of ['Left', 'Right']) {
      const { down, up } = keys[button]
      assert.equal(down.length, id === 'crisp' ? 2 : 1)
      assert.equal(up.length, down.length)
      const seen = new Set()
      for (const [offset, length] of [...down, ...up]) {
        const bytes = raw.subarray(offset * 2, (offset + length) * 2)
        assert.equal(bytes.length, length * 2)
        seen.add(bytes.toString('base64'))
        const samples = new Int16Array(bytes.buffer, bytes.byteOffset, length)
        const peak = samples.reduce((a, b) => Math.max(a, Math.abs(b)), 0)
        const energy = Math.sqrt(samples.reduce((a, b) => a + b * b, 0) / sampleRate)
        assert.ok(peak > 0 && peak < 25000, id)
        assert.ok(energy > 240 && energy < 350, id + ' energy ' + energy)
        assert.ok(samples.findIndex(x => Math.abs(x) > peak * 0.08) < sampleRate * 0.002, id)
      }
      assert.equal(seen.size, down.length + up.length)
    }
  }
})

test('all seven Enter recordings match the full Mac PCM samples', async () => {
  const { accents } = await import('../dist/catalog.js')
  assert.equal(Object.keys(accents).length, 7)
  for (const [name, load] of Object.entries(accents)) {
    const { default: { data, sampleRate, keys } } = await load()
    const pcm = input => execFileSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 's16le', '-'], { input })
    const original = pcm(readFileSync('assets/return/return-' + name + '.wav'))
    assert.equal(sampleRate, 48000)
    assert.deepEqual(keys.Enter.down, [[0, original.length / 2]])
    assert.ok(pcm(Buffer.from(data, 'base64')).equals(original), name)
  }
})
