import assert from 'node:assert/strict'
import test from 'node:test'
import { attach } from '../extension/dist/page.js'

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
  t.mock.timers.tick(500)
  hide(false)
  t.mock.timers.tick(5000)
  assert.equal(counts.suspended, 0)
  hide(true)
  t.mock.timers.tick(5000)
  document.activeElement = { localName: 'input', type: 'password' }
  hide(false)
  assert.equal(counts.resumed, 1)
  document.activeElement = input
  window.dispatchEvent(new Event('focus'))
  assert.deepEqual(counts, { created: 1, decoded: 1, suspended: 1, resumed: 2, closed: 0 })
  hide(true)
  change({ settings: { newValue: { ...settings, sites: [] } } })
  hide(false)
  assert.equal(counts.closed, 1)
  assert.equal(counts.created, 1)
})
