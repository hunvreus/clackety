import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'
import { readFileSync } from 'node:fs'
import { attach } from '../extension/dist/page.js'

beforeEach(t => {
  t.mock.method(globalThis, 'fetch', async path => {
    const url = new URL(path)
    assert.equal(url.protocol, 'file:')
    assert.match(url.pathname, /\/extension\/dist\/engine\/generated\/[a-z0-9-]+\.flac$/)
    return new Response(readFileSync(url))
  })
})

test('the packaged extension keeps audio across tab switches and frees it on site removal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const input = { localName: 'textarea' }
  const settings = { sites: ['https://example.org'], voice: 'cherry-mx-black-abs' }
  let change
  globalThis.chrome = {
    runtime: { id: 'test' },
    storage: { local: {
      get: async () => ({ settings }),
      onChanged: { addListener(fn) { change = fn } },
    } },
  }
  globalThis.location = { href: 'https://example.org/editor' }
  globalThis.window = new EventTarget()
  globalThis.document = Object.assign(new EventTarget(), { activeElement: input, hidden: true })
  const counts = { created: 0, decoded: 0, suspended: 0, resumed: 0, closed: 0 }
  const decoded = Promise.withResolvers()
  globalThis.AudioContext = class {
    state = 'suspended'
    constructor() { counts.created++ }
    createGain() { return { context: this, gain: {}, connect() {}, disconnect() {} } }
    async decodeAudioData() { counts.decoded++; decoded.resolve(); return {} }
    async suspend() { counts.suspended++; this.state = 'suspended' }
    async resume() { counts.resumed++; this.state = 'running' }
    async close() { counts.closed++; this.state = 'closed' }
  }
  function hide(hidden) {
    document.hidden = hidden
    document.dispatchEvent(new Event('visibilitychange'))
  }
  await attach()
  assert.equal(counts.created, 0)
  hide(false)
  await decoded.promise
  hide(true)
  t.mock.timers.tick(12_000)
  assert.equal(counts.suspended, 0, 'a short visit to another tab keeps the keyboard ready')
  hide(false)
  t.mock.timers.tick(5000)
  assert.equal(counts.suspended, 0)
  hide(true)
  t.mock.timers.tick(20_000)
  document.activeElement = { localName: 'input', type: 'password' }
  hide(false)
  assert.equal(counts.resumed, 1)
  document.activeElement = input
  window.dispatchEvent(new Event('focus'))
  assert.deepEqual(counts, { created: 1, decoded: 1, suspended: 1, resumed: 2, closed: 0 })
  window.dispatchEvent(new Event('blur'))
  t.mock.timers.tick(20_000)
  document.activeElement = document.body = { localName: 'body' }
  window.dispatchEvent(new Event('focus'))
  assert.equal(counts.resumed, 3, 'prewarm the existing keyboard before the caret is restored')
  document.activeElement = input
  window.dispatchEvent(new Event('focus'))
  assert.equal(counts.decoded, 1)
  hide(true)
  change({ settings: { newValue: { ...settings, sites: [] } } })
  hide(false)
  assert.equal(counts.closed, 1)
  assert.equal(counts.created, 1)
})

test('the packaged player pairs Tab across focus changes and stops on permission revocation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const site = 'https://example.org'
  const textarea = { localName: 'textarea' }
  const password = { localName: 'input', type: 'password' }
  const host = { shadowRoot: { activeElement: textarea } }
  const settings = { sites: [site], voice: 'novelkeys-cream', volume: 0.5, stereo: false }
  const matches = [site + '/*']
  const decoded = Array.from({ length: 4 }, () => Promise.withResolvers())
  const wake = Promise.withResolvers()
  let context, suspended = 0, decodes = 0
  const listeners = {}
  let change, plays = 0, closed = 0, created = 0
  globalThis.window = {
    origin: site, innerWidth: 1000,
    addEventListener(type, fn, options) {
      listeners[type] = fn
      if (type === 'blur') assert.ok(!options.capture, 'child blur must not lose held keys')
    },
  }
  globalThis.document = Object.assign(new EventTarget(), { activeElement: host, hidden: false })
  globalThis.location = { href: 'about:srcdoc' }
  globalThis.chrome = {
    runtime: { id: 'test' },
    storage: { local: {
      get: async () => ({ settings, grants: matches }),
      onChanged: { addListener(fn) { change = fn } },
    } },
  }
  globalThis.AudioContext = class {
    state = 'running'
    constructor() { created++; context = this }
    createGain() { return { context: this, gain: {}, connect() {}, disconnect() {} } }
    createStereoPanner() { return { connect() {}, pan: {} } }
    createBufferSource() { return { playbackRate: {}, connect() {}, start() { plays++ } } }
    async decodeAudioData() { decoded[decodes++].resolve(); return {} }
    async resume() { await wake.promise; this.state = 'running' }
    async suspend() { suspended++; this.state = 'suspended' }
    async close() { closed++; this.state = 'closed' }
  }
  t.after(() => {
    for (const key of ['window', 'document', 'location', 'chrome', 'AudioContext']) delete globalThis[key]
  })
  await attach()
  assert.equal(created, 1, 'shadow DOM textarea in a same-origin srcdoc preloads the keyboard')
  await decoded[0].promise
  await new Promise(resolve => setImmediate(resolve))
  const key = (type, code, element, patch) => listeners[type]({
    type, code, composedPath: () => [element], isTrusted: true, ...patch,
  })
  key('keydown', 'Tab', textarea)
  key('keydown', 'Tab', textarea, { repeat: true })
  listeners.focusout()
  document.activeElement = password
  listeners.focusin({ composedPath: () => [password] })
  key('keyup', 'Tab', password)
  key('keydown', 'KeyA', password)
  key('keyup', 'KeyA', textarea)
  key('keydown', 'KeyB', textarea, { isTrusted: false })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(plays, 2)
  change({ grants: { newValue: [] } })
  key('keydown', 'Space', textarea)
  assert.equal(plays, 2)
  assert.equal(closed, 1)
  assert.equal(created, 1)
  document.activeElement = textarea
  change({ grants: { newValue: ['https://*/*'] } })
  assert.equal(created, 2, 'the https wildcard also restores a frame with an inherited origin')
  await decoded[1].promise
  await new Promise(resolve => setImmediate(resolve))
  context.state = 'suspended'
  for (const code of ['KeyA', 'KeyB', 'KeyC']) {
    key('keydown', code, textarea)
    key('keyup', code, textarea)
  }
  now += 300
  wake.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(plays, 2, 'neither delayed presses nor orphan releases replay after an interruption')
  key('keydown', 'KeyA', textarea)
  key('keyup', 'KeyA', textarea)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(plays, 4, 'typing resumes immediately')
  key('keydown', 'KeyA', textarea, { isComposing: true })
  key('keydown', 'KeyA', textarea, { isComposing: true, repeat: true })
  key('keyup', 'KeyA', textarea, { isComposing: true })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(plays, 6, 'input method text plays one press and release')

  document.activeElement = password
  change({ settings: { newValue: { ...settings, mix: { mouse: true } } } })
  const mouse = (type, button = 0) => listeners[type]({ type, button, clientX: 300, isTrusted: true })
  mouse('mousedown')
  t.mock.timers.tick(6000)
  assert.equal(suspended, 0, 'a long drag must keep the audio graph alive')
  mouse('mouseup')
  await decoded[2].promise
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(plays, 8)
  t.mock.timers.tick(5001)
  assert.equal(suspended, 1)
  for (const type of ['dragstart', 'contextmenu', 'pointercancel']) {
    const before = suspended
    const button = type === 'contextmenu' ? 2 : 0
    mouse('mousedown', button)
    mouse(type, button)
    await new Promise(resolve => setImmediate(resolve))
    t.mock.timers.tick(5001)
    assert.equal(suspended, before + 1, type + ' without mouseup must not prevent suspension')
  }
  mouse('mousedown')
  now += 300_001
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(5001)
  assert.equal(suspended, 5, 'an orphaned press cannot keep a tab awake forever')
  document.activeElement = textarea
  const withReturn = { ...settings, mix: { returnSound: 'glass', shiftReturnOnly: true } }
  change({ settings: { newValue: withReturn } })
  await decoded[3].promise
  await new Promise(resolve => setImmediate(resolve))
  const beforeEnter = plays
  for (const patch of [{}, { shiftKey: true, ctrlKey: true }, { shiftKey: true }]) {
    key('keydown', 'Enter', textarea, patch)
    key('keyup', 'Enter', textarea)
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.equal(plays - beforeEnter, 7, 'three key pairs and one Shift+Enter sound')
  const id = 'keyboard:test'
  const custom = { ...withReturn, voice: id, boards: { [id]: { name: 'Quiet Enter', revision: 'v1' } } }
  chrome.storage.local.get = async () => ({
    ['layout:' + id]: { base: settings.voice, overrides: { Enter: { muted: true } } },
  })
  async function tapEnter(next) {
    change({ settings: { newValue: next } })
    key('keydown', 'Enter', textarea)
    key('keyup', 'Enter', textarea)
    await new Promise(resolve => setImmediate(resolve))
  }
  await tapEnter(custom)
  assert.equal(plays - beforeEnter, 7, 'an imported keyboard can mute Enter')
  await tapEnter({ ...custom, voice: settings.voice })
  assert.equal(plays - beforeEnter, 9, 'the original keyboard still plays both phases')
  await tapEnter(custom)
  assert.equal(plays - beforeEnter, 9, 'the edit follows the imported keyboard')
  t.mock.timers.tick(60_001)
  t.mock.timers.tick(90_001)
  assert.equal(closed, 2, 'idle tabs release their decoded samples')
  change({ settings: { newValue: { ...settings, paused: true } } })
  assert.equal(closed, 2)
})
