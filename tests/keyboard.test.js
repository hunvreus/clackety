import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { clackety, switches } from 'clackety'

let played, closed, decodes, pans, gains
const target = new EventTarget()
function key(code, type = 'keydown', props = {}) {
  target.dispatchEvent(Object.assign(new Event(type), { code, ...props }))
}
const node = { connect: next => next, disconnect() {} }

beforeEach(() => {
  played = []
  pans = []
  gains = []
  closed = decodes = 0
  globalThis.document = new EventTarget()
  globalThis.AudioContext = class {
    state = 'suspended'
    resume() { this.state = 'running'; return Promise.resolve() }
    close() { closed++ }
    createGain() {
      const gain = { value: 0 }
      gains.push(gain)
      return { ...node, gain, context: this }
    }
    createStereoPanner() {
      const pan = {}
      pans.push(pan)
      return { ...node, pan }
    }
    createBufferSource() {
      return { ...node, playbackRate: {}, start() { played.push(this.buffer) } }
    }
    decodeAudioData(bytes) {
      decodes++
      return new TextDecoder().decode(bytes.slice(0, 4))
    }
  }
})

const custom = {
  default: { down: ['data:,tick'], up: ['data:,tock'] },
  Space: { down: ['data:,tick'] },
}

test('all bundled switches decode WAVs and include releases', async () => {
  const keyboard = clackety()
  for (const name of switches) {
    await keyboard.setSwitch(name)
    await keyboard.play('KeyA')
    await keyboard.play('Space', 'up')
  }
  assert.equal(switches.length, 10)
  assert.deepEqual(played, Array(20).fill('RIFF'))
  assert.equal(keyboard.enabled, false)
  await keyboard.destroy()
})

test('deduplicates loading and events, handles missing keyups and detaches', async () => {
  const keyboard = clackety({ target, switch: custom, stereo: 1 })
  await Promise.all([keyboard.enable(), keyboard.enable(), keyboard.preload()])
  assert.equal(decodes, 2)
  key('KeyA', 'keydown', { isComposing: true })
  key('KeyA', 'keyup')
  key('KeyA', 'keydown', { repeat: true })
  key('KeyA')
  key('KeyA')
  key('KeyA', 'keyup')
  key('Space')
  key('Space', 'keyup')
  target.dispatchEvent(new Event('blur'))
  key('KeyA')
  key('MetaLeft', 'keyup')
  key('KeyA')
  keyboard.disable()
  key('Space')
  assert.deepEqual(played, ['tick', 'tock', 'tick', 'tick', 'tick'])
  assert.ok(pans[0].value < 0)
  keyboard.setVolume(0.2)
  assert.equal(gains[0].value, 0.2)
  await keyboard.enable()
  key('KeyA')
  assert.equal(played.length, 6)
  await keyboard.destroy()
  await keyboard.destroy()
  key('Space')
  assert.equal(played.length, 6)
  assert.equal(closed, 1)
  await assert.rejects(keyboard.enable(), /destroyed/)
})

test('last switch wins and failed replacements preserve playback', async () => {
  const keyboard = clackety({ target, switch: 'topre' })
  await Promise.all([keyboard.enable(), keyboard.setSwitch(custom)])
  await assert.rejects(keyboard.setSwitch('missing'), /Unknown/)
  key('Space')
  assert.deepEqual(played, ['tick'])
  await keyboard.destroy()
})

test('rejects invalid levels and recovers after failed initial load', async () => {
  assert.throws(() => clackety({ volume: NaN }), RangeError)
  const keyboard = clackety({ target, switch: {} })
  await assert.rejects(keyboard.enable(), /default.down/)
  assert.equal(keyboard.enabled, false)
  await keyboard.setSwitch(custom)
  await keyboard.enable()
  key('Space')
  assert.deepEqual(played, ['tick'])
  await keyboard.destroy()
})

test('enable waits for device startup when called during a gesture', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { userActivation: { isActive: true } },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'navigator', original)
    else delete globalThis.navigator
  })
  const device = Promise.withResolvers()
  AudioContext.prototype.resume = async function () {
    await device.promise
    this.state = 'running'
  }
  const keyboard = clackety({ target, switch: custom })
  await keyboard.preload()
  let ready = false
  const enabling = keyboard.enable().then(() => { ready = true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(ready, false)
  device.resolve()
  await enabling
  key('KeyA')
  assert.deepEqual(played, ['tick'])
  await keyboard.destroy()
})
