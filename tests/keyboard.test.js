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

test('a real-time play deadline discards a backlog, but intentional previews still play', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const wake = Promise.withResolvers()
  globalThis.AudioContext = class extends AudioContext {
    async resume() { await wake.promise; this.state = 'running' }
  }
  const keyboard = clackety({ switch: custom })
  await keyboard.preload()
  const notes = Array.from({ length: 20 }, () => keyboard.play('KeyA', 'down', 150))
  const preview = keyboard.play('KeyA', 'up')
  now = 300
  wake.resolve()
  await Promise.all([...notes, preview])
  assert.deepEqual(played, ['tock'])
  await keyboard.play('KeyA', 'down', 150)
  assert.deepEqual(played, ['tock', 'tick'])
  await keyboard.destroy()
})

test('overlapping edits share pending decodes for built-ins and uploaded clips', async () => {
  const audio = btoa('wave')
  const keyboard = clackety()
  await Promise.all(Array.from({ length: 10 }, (_, index) => keyboard.setSwitch({
    base: 'topre', overrides: { KeyA: { audio, volume: index / 10 }, KeyB: { audio } },
  })))
  assert.equal(decodes, 2)
  await keyboard.play('KeyA')
  assert.deepEqual(played, ['wave'])
  assert.ok(gains.some(gain => gain.value === 0.9))
  await keyboard.destroy()
})

test('moving focus within a targeted container keeps releases, leaving it cancels them', async () => {
  const inside = { nodeType: 1 }
  const container = Object.assign(new EventTarget(), { contains(node) {
    assert.equal(node.nodeType, 1)
    return node === inside
  } })
  const keyboard = clackety({ target: container, switch: custom })
  await keyboard.enable()
  for (const relatedTarget of [inside, { nodeType: 1 }, new EventTarget()]) {
    container.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyA' }))
    container.dispatchEvent(new Event('blur'))
    container.dispatchEvent(Object.assign(new Event('focusout'), { relatedTarget }))
    container.dispatchEvent(Object.assign(new Event('keyup'), { code: 'KeyA' }))
  }
  assert.deepEqual(played, ['tick', 'tock', 'tick', 'tick'])
  await keyboard.destroy()
})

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

test('plays presses and releases while an input method composes text', async () => {
  const keyboard = clackety({ target, switch: custom, returnSound: 'glass' })
  await keyboard.enable()
  const composing = { isComposing: true }
  // The first keydown precedes compositionstart, so only its keyup is composing.
  key('KeyA')
  key('KeyA', 'keyup', composing)
  key('KeyB', 'keydown', composing)
  key('KeyB', 'keydown', { ...composing, repeat: true })
  key('KeyB', 'keyup', composing)
  assert.deepEqual(played, ['tick', 'tock', 'tick', 'tock'])
  // Confirming text plays the key without the extra Enter sound.
  key('Enter', 'keydown', composing)
  key('Enter', 'keyup')
  assert.deepEqual(played.slice(4), ['tick', 'tock'])
  key('Enter')
  key('Enter', 'keyup')
  assert.deepEqual(played.slice(6), ['tick', 'fLaC', 'tock'])
  await keyboard.destroy()
})

test('deduplicates loading and events, handles missing keyups and detaches', async () => {
  const keyboard = clackety({ target, switch: custom, stereo: 1 })
  await Promise.all([keyboard.enable(), keyboard.enable(), keyboard.preload()])
  assert.equal(decodes, 2)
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
  assert.equal(gains.length, 3)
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
  const [left, right, mix] = nodes.slice(3)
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
  assert.equal(nodes.length, 6)
  assert.equal(mix.channelCount, 2)
  await keyboard.destroy()
})

test('a custom keyboard inherits the base, can mute keys, and mixes other packs and clips', async () => {
  const keyboard = clackety({ switch: {
    base: 'topre',
    overrides: {
      KeyA: { muted: true },
      Enter: { voice: 'novelkeys-cream', volume: 0.42 },
      Space: { audio: btoa('test') },
    },
  } })
  for (const code of ['KeyA', 'KeyB', 'Enter', 'Space']) {
    await keyboard.play(code)
    await keyboard.play(code, 'up')
  }
  assert.deepEqual(played, ['fLaC', 'fLaC', 'fLaC', 'fLaC', 'test'])
  assert.equal(decodes, 3)
  assert.equal(gains.filter(gain => gain.value === 0.42).length, 2)
  await keyboard.destroy()
})

test('opt-in mouse uses one lazy sprite, pairs button events and bounds the route cache', async t => {
  globalThis.window = { innerWidth: 1000 }
  t.after(() => delete globalThis.window)
  const strokes = []
  globalThis.AudioContext = class extends AudioContext {
    createBufferSource() {
      return { ...node, playbackRate: {}, start(_, offset) { strokes.push(offset) } }
    }
  }
  const board = clackety({ target, switch: custom, stereo: 1 })
  await board.enable()
  const initial = decodes
  await board.playMouse()
  assert.equal(decodes, initial)
  board.setMix({ mouse: true })
  await board.preload()
  assert.equal(decodes, initial + 1)
  const click = (type, button) => target.dispatchEvent(Object.assign(new Event(type), { button, clientX: 750 }))
  click('mouseup', 0)
  for (const button of [0, 2]) {
    click('mousedown', button)
    click('mouseup', button)
  }
  assert.equal(new Set(strokes).size, 4)
  assert.equal(pans[0].value, 0.5)
  for (let i = 0; i <= 1000; i++) await board.playMouse(0, 'down', i / 500 - 1)
  assert.equal(pans.length, 22)
  for (const type of ['dragstart', 'contextmenu', 'pointercancel']) {
    const before = strokes.length
    click('mousedown', 2)
    click(type, 2)
    click('mouseup', 2)
    assert.equal(strokes.length, before + 1, type + ' cancels the release')
  }
  board.disable()
  click('mousedown', 0)
  assert.equal(strokes.length, 1008)
  await board.destroy()
})

test('mix changes tune held keys without decoding and can silence modifiers', async () => {
  const rates = []
  globalThis.AudioContext = class extends AudioContext {
    createBufferSource() {
      return { ...node, playbackRate: {}, start() { rates.push(this.playbackRate.value) } }
    }
  }
  const board = clackety({ target, switch: custom, pitch: 0 })
  await board.enable()
  const before = decodes
  key('KeyA')
  board.setMix({ muteModifiers: true, releaseVolume: 0.25, tone: -12 })
  key('KeyA', 'keyup')
  key('ShiftLeft')
  key('ShiftLeft', 'keyup')
  assert.deepEqual(rates, [1, 0.5])
  assert.equal(gains[2].value, 0.25)
  assert.equal(decodes, before)
  assert.throws(() => board.setMix({ tone: 13 }), RangeError)
  assert.throws(() => board.setMix({ mouseVolume: -1 }), RangeError)
  await board.destroy()
})

test('media mute detects existing players and resumes when muted or removed', async () => {
  const video = { volume: 1, isConnected: true }
  document.querySelectorAll = () => [video]
  const board = clackety({ switch: custom, muteMedia: true })
  await board.play()
  assert.equal(played.length, 0)
  video.muted = true
  await board.play()
  board.setMix({ muteMedia: false })
  video.muted = false
  board.setMix({ muteMedia: true })
  video.isConnected = false
  await board.play()
  assert.equal(played.length, 2)
  await board.destroy()
})

test('timed sleep silences keyboard and mouse and wakes without rebuilding', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const board = clackety({ target, switch: custom, mouse: true })
  await board.enable()
  const before = decodes
  board.sleep(500)
  await board.play('KeyA')
  await board.playMouse()
  assert.equal(played.length, 0)
  t.mock.timers.tick(500)
  await board.play('KeyA')
  await board.playMouse()
  assert.deepEqual(played, ['tick', 'fLaC'])
  board.sleep(500)
  board.sleep(0)
  key('KeyA')
  assert.equal(played.length, 3)
  assert.equal(decodes, before)
  assert.throws(() => board.sleep(-1), RangeError)
  await board.destroy()
})

test('output selection uses the existing context and surfaces unsupported devices', async () => {
  const board = clackety()
  await assert.rejects(board.setOutputDevice('headphones'), { name: 'NotSupportedError' })
  await board.destroy()
  const outputs = []
  globalThis.AudioContext = class extends AudioContext {
    async setSinkId(id) { outputs.push(id) }
  }
  const routed = clackety()
  await routed.setOutputDevice('headphones')
  await routed.setOutputDevice('')
  assert.deepEqual(outputs, ['headphones', ''])
  await routed.destroy()
})

test('mouse packs switch live without reloading the keyboard', async () => {
  const board = clackety({ mouse: true })
  for (const mouseSound of ['soft', 'crisp', 'classic', 'tactile', 'orochi']) {
    board.setMix({ mouseSound })
    for (const side of [0, 2]) {
      await board.playMouse(side, 'down')
      await board.playMouse(side, 'up')
    }
  }
  assert.equal(decodes, 5)
  assert.equal(played.length, 20)
  for (const mouseSound of ['tactile', 'orochi', 'tactile']) {
    board.setMix({ mouseSound })
    await board.playMouse()
  }
  assert.equal(decodes, 5, 'both recent mouse packs are already warm')
  assert.throws(() => board.setMix({ mouseSound: 'missing' }), RangeError)
  await board.destroy()
})

test('an imported mouse pack loads once and plays both presses and releases', async () => {
  let loads = 0
  const mouseSound = async () => {
    loads++
    return { files: ['l', 'lu', 'r', 'ru'].map(s => btoa(s)),
      keys: { Left: { file: 0, upFile: 1 }, Right: { file: 2, upFile: 3 } } }
  }
  const board = clackety({ mouse: true, mouseSound })
  assert.equal(loads, 0)
  await board.preloadMouse()
  board.setMix({ mouseSound, mouseVolume: 0.8 })
  for (const side of [0, 2]) {
    await board.playMouse(side, 'down')
    await board.playMouse(side, 'up')
  }
  assert.equal(loads, 1)
  assert.equal(decodes, 4)
  assert.equal(played.length, 4)
  board.setMix({ mouseSound: async () => ({ files: [], keys: {} }) })
  await assert.rejects(board.preloadMouse())
  await board.destroy()
})

test('changing levels on a multi-switch layout reuses its voices and uploaded clips', async () => {
  const board = clackety()
  for (let i = 0; i < 30; i++) {
    await board.setSwitch({
      base: 'topre',
      overrides: {
        KeyA: { voice: 'novelkeys-cream', volume: i / 20 },
        KeyB: { voice: 'cherry-mx-black-abs', tone: i % 12 },
        KeyC: { audio: btoa('clip') },
        KeyD: { audio: btoa('clip'), volume: i / 20 },
      },
    })
    await board.play('KeyA')
  }
  assert.equal(decodes, 4)
  assert.equal(played.length, 30)
  await board.destroy()
})

test('a failed imported file leaves manual playback available and the same file retryable', async () => {
  const board = clackety({ switch: custom })
  await board.play('Space')
  const imported = { files: [btoa('snap')], keys: { Space: { file: 0 } } }
  const layout = { base: 'imported', imported, overrides: {} }
  const decode = AudioContext.prototype.decodeAudioData
  AudioContext.prototype.decodeAudioData = async () => { throw Error('bad recording') }
  await assert.rejects(board.setSwitch(layout), /bad recording/)
  await board.play('Space')
  AudioContext.prototype.decodeAudioData = decode
  await board.setSwitch(layout)
  await board.play('Space')
  assert.deepEqual(played, ['tick', 'tick', 'snap'])
  await board.destroy()
})

test('a tap ending during device wake plays both phases once, and blur cancels it', async () => {
  for (const blur of [false, true]) {
    const wake = Promise.withResolvers()
    AudioContext.prototype.resume = async function () {
      await wake.promise
      this.state = 'running'
    }
    const board = clackety({ target, switch: custom })
    await board.enable()
    key('KeyA')
    key('KeyA', 'keyup')
    if (blur) target.dispatchEvent(new Event('blur'))
    wake.resolve()
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(played, blur ? [] : ['tick', 'tock'])
    played.length = 0
    await board.destroy()
  }
})

test('a failed mouse pack does not silence keyboard presses or manual previews', async () => {
  const decode = AudioContext.prototype.decodeAudioData
  AudioContext.prototype.decodeAudioData = function (bytes) {
    if (bytes.byteLength > 100) return Promise.reject(Error('click unavailable'))
    return decode.call(this, bytes)
  }
  const board = clackety({ target, switch: custom, mouse: true })
  await board.enable()
  await assert.rejects(board.preloadMouse(), /click unavailable/)
  key('KeyA')
  key('KeyA', 'keyup')
  await board.play()
  assert.deepEqual(played, ['tick', 'tock', 'tick'])
  await board.destroy()
})

test('Enter layers only the selected recording, preserves pitch and fades the previous tail', async () => {
  const sources = [], fades = []
  globalThis.AudioContext = class extends AudioContext {
    currentTime = 1
    createGain() {
      const gain = super.createGain()
      gain.gain.setValueAtTime = () => {}
      gain.gain.linearRampToValueAtTime = (...args) => fades.push(args)
      return gain
    }
    createBufferSource() {
      return { ...node, playbackRate: { value: 1 },
        start(at) { sources.push({ buffer: this.buffer, rate: this.playbackRate.value, at }) },
        stop(at) { fades.push(at) },
      }
    }
  }
  const board = clackety({ target, switch: custom, stereo: 1, tone: 12, pitch: 0, shiftReturnOnly: true })
  await board.enable()
  assert.equal(decodes, 2)
  board.setMix({ ding: true })
  await board.preload()
  assert.equal(decodes, 3)
  for (const modifiers of [{}, { metaKey: true }, { altKey: true }, { ctrlKey: true }]) {
    key('Enter', 'keydown', { shiftKey: !!Object.keys(modifiers).length, ...modifiers })
    key('Enter', 'keyup')
  }
  assert.equal(sources.length, 8)
  key('NumpadEnter', 'keydown', { shiftKey: true })
  key('NumpadEnter', 'keydown', { shiftKey: true, repeat: true })
  key('NumpadEnter', 'keyup')
  assert.deepEqual(sources.slice(8), [
    { buffer: 'tick', rate: 2, at: 0 }, { buffer: 'fLaC', rate: 1, at: 1.015 }, { buffer: 'tock', rate: 2, at: 0 },
  ])
  assert.equal(pans.at(-1).value, 0.3)
  board.setStereo(0)
  assert.equal(pans.at(-1).value, 0)
  assert.equal(gains[3].value, 0.75)
  board.setMix({ returnVolume: 2 })
  assert.equal(gains[3].value, 2)
  await board.play('Enter', 'down', Infinity, { shiftKey: true })
  assert.deepEqual(fades, [[0, 1.03], 1.03])
  board.setMix({ ding: false })
  await board.play('Enter', 'down', Infinity, { shiftKey: true })
  assert.equal(sources.at(-1).buffer, 'tick')
  assert.throws(() => board.setMix({ returnSound: 'unknown' }), RangeError)
  assert.throws(() => board.setMix({ returnVolume: 2.1 }), RangeError)
  await board.destroy()
})

test('an optional Enter recording never blocks typing, plays stale audio or overrides a mute', async () => {
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  const decode = AudioContext.prototype.decodeAudioData
  let attempts = 0
  AudioContext.prototype.decodeAudioData = function (bytes) {
    if (bytes.byteLength < 100) return decode.call(this, bytes)
    attempts++
    started.resolve()
    if (attempts === 1) return pending.promise
    if (attempts === 2) return Promise.reject(Error('bad recording'))
    return 'current'
  }
  const board = clackety({ switch: custom, target })
  await board.enable()
  board.setMix({ returnSound: 'glass' })
  await board.play('Enter', 'down', 150)
  assert.deepEqual(played, ['tick'])
  await started.promise
  board.setMix({ returnSound: 'pop' })
  await board.preload()
  await board.preload()
  pending.resolve('stale')
  await new Promise(resolve => setImmediate(resolve))
  board.setVolume(0)
  await board.play('Enter')
  board.setVolume(1)
  await board.setSwitch({ base: 'topre', overrides: { Enter: { muted: true } } })
  await board.play('Enter')
  assert.ok(!played.includes('current'))
  await board.setSwitch(custom)
  await board.play('Enter')
  assert.equal(played.at(-1), 'current')
  await board.destroy()
})

test('mouse release follows legacy mixes until set independently', async () => {
  const board = clackety({ mouse: true, releaseVolume: 0.2 })
  await board.playMouse()
  assert.equal(gains[4].value, 0.2)
  board.setMix({ mouseReleaseVolume: 0.6, releaseVolume: 0 })
  assert.equal(gains[2].value, 0)
  assert.equal(gains[4].value, 0.6)
  assert.throws(() => board.setMix({ mouseReleaseVolume: -1 }), RangeError)
  await board.destroy()
})

test('a legacy override missing from a partial keyboard uses the base strike and release', async () => {
  const board = clackety({ switch: { base: 'topre', imported: {
    files: [btoa('snap')], keys: { KeyA: { file: 0 } },
  }, overrides: { KeyB: { voice: 'imported' }, KeyC: { voice: 'imported', muted: true } } } })
  for (const code of ['KeyB', 'KeyC']) {
    await board.play(code)
    await board.play(code, 'up')
  }
  assert.equal(played.length, 2)
  assert.ok(played.every(sample => sample !== 'snap'))
  await board.destroy()
})
