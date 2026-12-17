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

test('all bundled switches decode once each and play separate releases', async () => {
  const keyboard = clackety()
  for (const name of switches) {
    await keyboard.setSwitch(name)
    await keyboard.play('KeyA')
    const before = played.length
    await keyboard.play('Space', 'up')
    assert.equal(played.length - before, 1, name)
  }
  assert.equal(decodes, 23)
  assert.equal(switches.length, 23)
  assert.deepEqual(played, Array(46).fill('fLaC'))
  assert.equal(keyboard.enabled, false)
  await keyboard.destroy()
})

test('holding Shift through another keystroke plays its release only on keyup', async () => {
  const keyboard = clackety({ target, switch: 'cherry-mx-black-abs' })
  await keyboard.enable()
  key('ShiftLeft')
  key('ShiftLeft', 'keydown', { repeat: true })
  key('KeyC')
  key('KeyC', 'keyup')
  assert.equal(played.length, 3)
  key('ShiftLeft', 'keyup')
  assert.equal(played.length, 4)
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

test('boost softens peaks and leaves ordinary volume linear', async () => {
  const curves = []
  globalThis.AudioContext.prototype.createWaveShaper = () => {
    const shaper = { ...node }
    curves.push(shaper)
    return shaper
  }
  assert.throws(() => clackety({ volume: 2.01 }), RangeError)
  const keyboard = clackety({ volume: 2, switch: custom })
  await keyboard.preload()
  const { curve } = curves[0]
  assert.equal(gains[0].value, 1)
  assert.equal(curve[1280], 0.5)
  assert.equal(curve[768], -0.5)
  assert.ok(curve[1536] > 0.9 && curve[1536] < 1)
  assert.ok(curve.every(x => Math.abs(x) <= 1))
  keyboard.setVolume(1.5)
  assert.equal(curves.length, 1)
  assert.equal(gains[0].value, 0.75)
  keyboard.setVolume(1)
  assert.equal(gains[0].value, 1)
  assert.throws(() => keyboard.setVolume(3), RangeError)
  assert.throws(() => keyboard.setStereo(2), RangeError)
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

test('built-in cache reuses two switches and evicts the least recently used', async () => {
  const keyboard = clackety()
  await keyboard.preload()
  await keyboard.setSwitch('topre')
  await keyboard.setSwitch('novelkeys-cream')
  assert.equal(decodes, 2)
  await keyboard.setSwitch('drop-holy-panda')
  await keyboard.setSwitch('topre')
  assert.equal(decodes, 4)
  await keyboard.destroy()
})

test('a held key releases through the original pack and reuses gain nodes', async () => {
  const keyboard = clackety({ target, switch: custom })
  await keyboard.enable()
  key('KeyA')
  await keyboard.setSwitch('topre')
  key('KeyA', 'keyup')
  key('KeyA')
  key('KeyA', 'keyup')
  assert.deepEqual(played, ['tick', 'tock', 'fLaC', 'fLaC'])
  assert.equal(gains.length, 2)
  await keyboard.destroy()
})

test('loading across a key press never creates an orphan release', async () => {
  const keyboard = clackety({ target, switch: custom })
  const loading = keyboard.enable()
  key('KeyA')
  await loading
  key('KeyA', 'keyup')
  assert.deepEqual(played, [])
  await keyboard.destroy()
})

test('failed built-in decodes can be retried', async () => {
  const keyboard = clackety()
  const decode = AudioContext.prototype.decodeAudioData
  AudioContext.prototype.decodeAudioData = () => Promise.reject(new Error('decode failed'))
  await assert.rejects(keyboard.preload(), /decode failed/)
  AudioContext.prototype.decodeAudioData = decode
  await keyboard.play()
  assert.deepEqual(played, ['fLaC'])
  await keyboard.destroy()
})

test('a delayed resume only plays the latest tap of a repeated key', async () => {
  const keyboard = clackety({ target, switch: custom })
  const device = Promise.withResolvers()
  AudioContext.prototype.resume = async function () {
    await device.promise
    this.state = 'running'
  }
  await keyboard.enable()
  key('KeyA')
  key('KeyA', 'keyup')
  key('KeyA')
  device.resolve()
  await new Promise(resolve => setImmediate(resolve))
  key('KeyA', 'keyup')
  assert.deepEqual(played, ['tick', 'tock'])
  await keyboard.destroy()
})

test('warm manual plays schedule synchronously and reuse stereo routes', async () => {
  const keyboard = clackety({ switch: custom, stereo: 1 })
  await keyboard.play('KeyA')
  const calls = Array.from({length: 100}, () => keyboard.play('KeyA'))
  assert.equal(played.length, 101)
  assert.equal(pans.length, 1)
  await Promise.all(calls)
  await keyboard.destroy()
})

test('live stereo changes reuse the same samples and panners', async () => {
  const keyboard = clackety({ switch: custom })
  await keyboard.play('KeyA')
  assert.equal(pans.length, 0)
  keyboard.setStereo(1)
  await keyboard.play('KeyA')
  const full = pans[0].value
  await keyboard.play('KeyA', 'up')
  assert.equal(pans.length, 2)
  keyboard.setStereo(0.5)
  assert.deepEqual(pans.map(pan => pan.value), [full / 2, full / 2])
  await keyboard.play('KeyA')
  assert.equal(pans[0].value, full / 2)
  keyboard.setStereo(0)
  assert.deepEqual(pans.map(pan => pan.value), [0, 0])
  await keyboard.play('KeyZ')
  assert.equal(pans.length, 2)
  keyboard.setStereo(1)
  assert.deepEqual(pans.map(pan => pan.value), [full, full])
  assert.equal(decodes, 2)
  assert.throws(() => keyboard.setStereo(2), RangeError)
  await keyboard.destroy()
})

test('resume wakes existing audio without loading, playing or attaching listeners', async () => {
  let context
  let resumes = 0
  globalThis.AudioContext = class extends AudioContext {
    constructor() { super(); context = this }
    resume() { resumes++; return super.resume() }
  }
  const keyboard = clackety({ target })
  keyboard.resume()
  assert.equal(context, undefined)
  await keyboard.play('KeyA')
  context.state = 'suspended'
  keyboard.resume()
  keyboard.resume()
  assert.equal(context.state, 'running')
  assert.equal(resumes, 2)
  assert.equal(keyboard.enabled, false)
  assert.equal(played.length, 1)
  const tap = keyboard.play('KeyB')
  assert.equal(played.length, 2)
  await tap
  assert.equal(decodes, 1)
  await keyboard.destroy()
  keyboard.resume()
  assert.equal(resumes, 2)
})

test('suspension is opt-in and retains decoded audio without replaying held keys', async () => {
  let contexts = 0
  let suspends = 0
  globalThis.AudioContext = class extends AudioContext {
    constructor() { super(); contexts++ }
    async suspend() { suspends++; this.state = 'suspended' }
  }
  const keyboard = clackety({ target, switch: custom })
  keyboard.suspend()
  assert.equal(contexts, 0)
  await keyboard.enable()
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(suspends, 0)
  key('ShiftLeft')
  keyboard.suspend()
  keyboard.suspend()
  target.dispatchEvent(new Event('pointerdown'))
  key('KeyA')
  await keyboard.play('KeyA')
  await keyboard.preload()
  assert.equal(suspends, 1)
  assert.deepEqual(played, ['tick'])
  keyboard.resume()
  key('ShiftLeft', 'keyup')
  key('KeyA')
  key('KeyA', 'keyup')
  assert.deepEqual(played, ['tick', 'tick', 'tock'])
  assert.equal(contexts, 1)
  assert.equal(decodes, 2)
  await keyboard.destroy()
  keyboard.suspend()
})

test('a fast tab return wakes a late suspension and drops pending plays', async () => {
  const pause = Promise.withResolvers()
  let context
  globalThis.AudioContext = class extends AudioContext {
    constructor() { super(); context = this }
    async suspend() { await pause.promise; this.state = 'suspended' }
  }
  const keyboard = clackety()
  const pending = keyboard.play('KeyA')
  keyboard.suspend()
  keyboard.resume()
  pause.resolve()
  await pending
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(context.state, 'running')
  assert.deepEqual(played, [])
  await keyboard.play('KeyA')
  assert.deepEqual(played, ['fLaC'])
  assert.equal(decodes, 1)
  await keyboard.destroy()
})

test('automatic device recovery is opt-in and respects explicit suspension', async () => {
  let ctx
  globalThis.AudioContext = class extends AudioContext {
    constructor() { super(); ctx = this }
    async suspend() { this.state = 'suspended' }
  }
  const manual = clackety({ switch: custom })
  await manual.preload()
  assert.equal(ctx.onstatechange, undefined)
  await manual.destroy()

  const keyboard = clackety({ switch: custom, autoResume: true })
  await keyboard.play('KeyA')
  ctx.state = 'interrupted'
  ctx.onstatechange()
  assert.equal(ctx.state, 'running')
  assert.equal(decodes, 4)
  assert.deepEqual(played, ['tick'])
  keyboard.suspend()
  ctx.onstatechange()
  assert.equal(ctx.state, 'suspended')
  await keyboard.destroy()
  assert.equal(ctx.onstatechange, null)
})

test('bundled stereo clips keep equal power and center both channels in mono', async () => {
  const nodes = []
  globalThis.AudioContext = class extends AudioContext {
    createGain() {
      const gain = super.createGain()
      nodes.push(gain)
      return gain
    }
    createChannelSplitter() { return node }
    createChannelMerger() { return node }
    decodeAudioData() { return { numberOfChannels: 2 } }
  }
  const keyboard = clackety({ switch: 'cherry-mx-black-abs', stereo: 0.6 })
  await keyboard.play('KeyA')
  const [left, right, mix] = nodes.slice(2)
  const power = () => left.gain.value ** 2 + right.gain.value ** 2
  assert.ok(left.gain.value > right.gain.value)
  assert.equal(mix.channelCount, 2)
  assert.ok(Math.abs(power() - 1) < 1e-6)
  keyboard.setStereo(0)
  assert.equal(mix.channelCountMode, 'explicit')
  assert.equal(mix.channelCount, 1)
  assert.ok(Math.abs(left.gain.value - right.gain.value) < 1e-6)
  assert.ok(Math.abs(power() - 1) < 1e-6)
  keyboard.setStereo(0.6)
  await keyboard.play('KeyA')
  assert.equal(nodes.length, 5)
  assert.equal(mix.channelCount, 2)
  await keyboard.destroy()
})
