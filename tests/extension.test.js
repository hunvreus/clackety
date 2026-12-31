import { toolbarState } from '../extension/src/toolbar.js'
import { playSequence } from '../assets/sample.js'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { switches } from 'clackety'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  all,
  applyAudio,
  defaults,
  editable,
  preferences,
  returnNames,
  patterns,
  selected,
  siteFor,
} from '../extension/src/rules.js'

const site = 'https://example.com'
test('toolbar reflects site selection, pause, and actual Chrome access', async () => {
  const settings = { ...defaults, sites: [site] }
  const granted = { contains: async ({ origins }) => origins[0] === site + '/*' }
  assert.equal(await toolbarState(settings, site + '/doc', granted), 'Active')
  assert.equal(await toolbarState(settings, site, { contains: async () => false }), 'Inactive')
  assert.equal(await toolbarState(defaults, site, granted), 'Inactive')
  settings.everywhere = true
  assert.equal(await toolbarState(settings, site, granted), 'Active')
  for (const url of [undefined, 'chrome://extensions', 'https://chromewebstore.google.com/'])
    assert.equal(await toolbarState(settings, url, null), 'Inactive')
  settings.paused = true
  assert.equal(await toolbarState(settings, site, granted), 'Paused')
})

test('site selection spans documents on the same host and protocol', () => {
  assert.equal(siteFor(site + ':8000/test?q=x'), site)
  assert.equal(siteFor('chrome://settings'), '')
  assert.equal(siteFor('https://chromewebstore.google.com/a'), '')
  assert.deepEqual(patterns(defaults), [])
  assert.equal(selected(defaults, site), undefined)
  const settings = { ...defaults, sites: [site] }
  assert.deepEqual(patterns(settings), [site + '/*'])
  for (const path of ['/p/first', '/p/second', '/new?view=1'])
    assert.equal(selected(settings, siteFor(site + path)), defaults.voice)
  assert.equal(selected(settings, 'https://sub.example.com'), undefined)
  assert.equal(selected(settings, 'http://example.com'), undefined)
  settings.everywhere = true
  assert.deepEqual(patterns(settings), all)
  assert.equal(selected(settings, 'https://elsewhere.com'), defaults.voice)
  settings.paused = true
  assert.equal(selected(settings, site), undefined)
})
test('legacy field picks and exclusions never expand access on upgrade', () => {
  const settings = preferences({
    ...defaults,
    everywhere: true,
    sites: {
      [site]: { mode: 'site' },
      'https://editor.example': { mode: 'fields' },
      'https://private.example': { mode: 'off' },
    },
  })
  assert.deepEqual(settings.sites, [site])
  assert.equal(settings.everywhere, false)
  assert.equal(selected(settings, 'https://editor.example'), undefined)
  assert.equal(preferences(settings), settings)
})
test('stale settings cannot prevent keyboard playback or fill the popup with unknown controls', () => {
  const settings = preferences({ sites: [site], width: -1, mix: {
    mouse: true, mouseSound: 'obsolete', pitch: 2, tone: -12, soften: 'false',
    mouseVolume: 2, keyboardVolume: 0, releaseVolume: NaN, obsolete: true,
  } })
  assert.equal(settings.voice, defaults.voice)
  assert.equal(settings.width, undefined)
  assert.deepEqual(settings.mix, { mouse: true, tone: -12, mouseVolume: 2, keyboardVolume: 0 })
  assert.equal(preferences(settings), settings)
})

test('audio preferences preserve older installs, silence and centered sound', () => {
  const old = { sites: [site], voice: defaults.voice, paused: false, everywhere: false }
  const calls = []
  const player = { setVolume: v => calls.push(v), setStereo: v => calls.push(v) }
  applyAudio(player, preferences(old))
  applyAudio(player, preferences({ ...old, volume: 0, stereo: false }))
  applyAudio(player, preferences({ ...old, volume: 2.1, stereo: 'off' }))
  assert.deepEqual(calls, [0.55, 0.6, 0, 0, 0.55, 0.6])
  assert.deepEqual(preferences(old).sites, old.sites)
})
test('skip passwords, readonly controls and non-text targets', () => {
  for (const type of ['password', 'hidden', 'submit', 'checkbox', 'file'])
    assert.equal(editable({ localName: 'input', type }), false)
  assert.equal(editable({ localName: 'textarea', readOnly: true }), false)
  assert.equal(editable({ localName: 'input', type: 'text' }), true)
  assert.equal(editable({ isContentEditable: true }), true)
})
test('the shared preview holds Shift for C, spells Clackety and stops between keys', async () => {
  const events = []
  const sound = { play: (code, phase = 'down') => events.push([code, phase]) }
  const delay = () => {}
  await playSequence(sound, () => true, undefined, delay)
  assert.deepEqual(events.slice(0, 4), [
    ['ShiftRight', 'down'], ['KeyC', 'down'], ['KeyC', 'up'], ['ShiftRight', 'up'],
  ])
  assert.equal(events.slice(4).filter(([, phase]) => phase === 'down').map(([code]) => code.slice(3)).join(''), 'LACKETY')
  assert.equal(events.length, 18)
  events.length = 0
  await playSequence(sound, () => events.length < 2, undefined, delay)
  assert.equal(events.length, 2)
})

test('Chrome ZIP contains the unpacked extension and byte-identical lazy audio', async () => {
  const files = unzipSync(readFileSync('extension/clackety.zip'))
  const disk = readdirSync('extension/dist', { recursive: true })
    .filter((name) => statSync('extension/dist/' + name).isFile())
    .map((name) => name.replaceAll('\\', '/'))
  assert.deepEqual(Object.keys(files).sort(), disk.sort())
  for (const [name, data] of Object.entries(files)) {
    assert.ok(readFileSync('extension/dist/' + name).equals(data), name)
  }
  const text = (name) => new TextDecoder().decode(files[name])
  const manifest = JSON.parse(text('manifest.json'))
  assert.equal(manifest.manifest_version, 3)
  for (const [size, path] of Object.entries(manifest.icons)) {
    const png = Buffer.from(files[path])
    assert.equal(png.readUInt32BE(16), Number(size))
    assert.equal(png.readUInt32BE(20), Number(size))
    assert.equal(png[25], 6, 'Icons must have an alpha channel')
  }
  for (const [size, path] of Object.entries(manifest.action.default_icon)) {
    const png = Buffer.from(files[path])
    assert.equal(png.readUInt32BE(16), Number(size))
    assert.equal(png.readUInt32BE(20), Number(size))
    assert.equal(png[25], 6)
    assert.ok(!png.equals(files[manifest.icons[size]]))
  }
  assert.equal(manifest.host_permissions, undefined)
  assert.ok(manifest.permissions.includes('unlimitedStorage'))
  const popup = text(manifest.action.default_popup)
  assert.match(popup, /for="mode">Play on/)
  assert.match(popup, /role="switch" aria-label="Enable Clackety"/)
  assert.match(popup, /id="empty" role="status"/)
  assert.doesNotMatch(popup, /allow-all|Allow access to all sites/)
  assert.doesNotMatch(popup, /Open a website to add it/)
  const footer = popup.match(/<footer>([\s\S]*?)<\/footer>/)[1]
  assert.match(footer, /id="options"[\s\S]*id="mode"/)
  assert.doesNotMatch(footer, /id="shortcut"/)
  assert.match(popup, /Some sites/)
  assert.match(popup, /All sites/)
  assert.doesNotMatch(popup, /id="pick"|id="summary"/)
  assert.doesNotMatch(popup, /<details|id="(tone|pitch|pad|stereo|width)"|Sound settings<\/summary>/)
  assert.doesNotMatch(popup, /href="editor.html"/)
  const rows = ['sleep', 'resume', 'power', 'volume', 'voice', 'mouseSound', 'options', 'mode', 'sites'].map(id => popup.indexOf('id="' + id + '"'))
  assert.ok(rows.every((row, i) => row >= 0 && (!i || rows[i - 1] < row)))
  assert.match(popup, /id="test-mouse"/)
  assert.match(popup, /<button id="sleep"[^>]+aria-haspopup="menu"/)
  assert.match(popup, /id="durations" role="menu"/)
  assert.match(popup, /id="resume"/)
  assert.match(popup, /id="options"/)
  assert.equal(manifest.options_page, 'options.html')
  const page = text(manifest.options_page)
  assert.match(popup, /<h1>Clackety<\/h1>/)
  assert.match(page, /<h1 class="wordmark">Clackety for Chrome<\/h1>/)
  assert.doesNotMatch(page, /id="theme"/)
  assert.match(page, /<h1 id="pane-title">Keyboard<\/h1>/)
  assert.match(page, /id="key-count" hidden/)
  for (const [, label] of page.matchAll(/<(?:a|button) [^>]*class="link"[^>]*>(.*?)<\/(?:a|button)>/g))
    assert.match(label, /^[^<]+<svg .+<\/svg>$/)
  const pages = ['keyboard', 'mouse', 'playback', 'general', 'about']
  assert.deepEqual([...page.matchAll(/data-page="(\w+)"/g)].map(m => m[1]), pages)
  assert.deepEqual([...page.matchAll(/href="#\/(\w+)"/g)].map(m => m[1]), pages)
  for (const id of ['voice', 'mouseSound']) {
    assert.equal(page.split('data-cycle="' + id + '"').length, 3)
  }
  assert.ok(Object.keys(files).some(path => /^assets\/options-.*\.js$/.test(path) && text(path).includes('return-options')))
  for (const id of ['tone', 'pitch', 'width', 'keyboardVolume', 'releaseVolume', 'mouseVolume',
    'mouseSound', 'test-mouse', 'mouseReleaseVolume', 'returnSound', 'test-return', 'returnVolume', 'shiftReturnOnly', 'muteMedia', 'muteModifiers', 'soften', 'reset-mix']) {
    assert.ok(page.includes('id="' + id + '"'), id)
  }
  for (const id of ['customize', 'edit-panel', 'import-mouse', 'mouse-pack', 'forget-mouse'])
    assert.ok(page.includes('id="' + id + '"'), id)
  assert.doesNotMatch(page, /<script>|(?:src|action)="https?:|<!-- (switches|mice|navigation) -->/)
  assert.ok(files['preview.js'])
  assert.match(popup, /id="mouse" type="checkbox"/)
  assert.ok(manifest.web_accessible_resources[0].resources.includes('engine/generated/*.flac'))
  assert.ok(files['engine/catalog.js'].length < 100_000)
  const { catalog, mice, accents } = await import('../dist/catalog.js')
  assert.deepEqual(Object.keys(returnNames).filter(id => id !== 'off').sort(), Object.keys(accents).sort())
  const returns = Object.fromEntries(Object.entries(accents).map(([id, load]) => ['return-' + id, load]))
  for (const [id, loader] of Object.entries({ ...catalog, ...mice, ...returns })) {
    const { default: pack } = await loader()
    assert.ok(Buffer.from(pack.data, 'base64').equals(files['engine/generated/' + id + '.flac']), id)
  }
  assert.ok(text('worker.js').includes(JSON.stringify(switches)))
  assert.ok(!files['pick.js'])
  assert.equal(text('sample.js'), readFileSync('assets/sample.js', 'utf8'))
  assert.deepEqual(
    [...popup.match(/<select id="voice"[\s\S]*?<\/select>/)[0].matchAll(/<option value="([^"]+)"/g)]
      .map((match) => match[1])
      .slice(0, switches.length),
    switches,
  )
  assert.doesNotMatch(text('popup.js'), /from ['"]\.\/engine\//)
  assert.ok(files[manifest.background.service_worker])
  assert.deepEqual(
    Object.keys(files)
      .filter((f) => f.startsWith('engine/generated/'))
      .sort(),
    [...switches, ...Object.keys(mice), ...Object.keys(returns)].map((s) => 'engine/generated/' + s + '.flac').sort(),
  )
})

test('worker persists approved popup choices even after the popup closes', async (t) => {
  let listener, added, stored, command, grants, removed, spec, external, reviewTab
  const event = { addListener() {} }
  const popup = { url: 'chrome-extension://test/popup.html' }
  const permissions = new Set()
  const requests = {}
  let writes = 0
  globalThis.chrome = {
    runtime: {
      getURL: (path) => 'chrome-extension://test/' + path,
      onMessage: { addListener(fn) { listener = fn } },
      onInstalled: event, onStartup: event, onMessageExternal: { addListener(fn) { external = fn } },
      getManifest: () => ({ externally_connectable: { matches: ['https://clackety.dev/*'] } }),
    },
    alarms: { onAlarm: event },
    commands: { onCommand: { addListener(fn) { command = fn } } },
    tabs: {
      onActivated: event, onUpdated: event, query: async () => [],
      create: async ({ url }) => { reviewTab = url },
    },
    scripting: {
      getRegisteredContentScripts: async () => [],
      registerContentScripts: async ([script]) => { spec = script },
    },
    permissions: {
      onAdded: { addListener(fn) { added = fn } },
      onRemoved: { addListener(fn) { removed = fn } },
      contains: async ({ origins }) => origins.every(origin => permissions.has(origin)),
    },
    storage: {
      session: {
        get: async () => structuredClone(requests),
        set: async change => Object.assign(requests, structuredClone(change)),
        remove: async key => { delete requests[key] },
      },
      local: {
        onChanged: event,
        get: async () => structuredClone({ settings: stored, grants }),
        set: async data => {
          if (data.settings) { writes++; stored = data.settings }
          if (data.grants) grants = data.grants
        },
      },
    },
  }
  t.after(() => { delete globalThis.chrome })
  await import('../extension/src/worker.js')
  const message = { type: 'grant-access', site }
  assert.equal(listener(message, { url: site }, () => {}), undefined)
  const send = (request) => new Promise((reply) => listener(request, popup, reply))
  assert.match((await send(message)).error, /declined/)
  assert.equal(stored, undefined)

  const origins = [site + '/*']
  requests['grant:old'] = { site, time: 0 }
  permissions.add(origins[0])
  await added({ origins })
  assert.equal(stored, undefined)
  assert.deepEqual(requests, {})

  requests['grant:site'] = { site, time: Date.now() }
  await added({ origins: ['https://other.example/*'] })
  assert.equal(stored, undefined)
  // Only the browser event reaches the worker after popup dismissal.
  await added({ origins })
  assert.deepEqual(patterns(stored), origins)
  assert.deepEqual(requests, {})
  await send(message)
  assert.equal(writes, 1)

  requests['grant:all'] = { site: null, time: Date.now() }
  permissions.add(all[0])
  await added({ origins: [all[0]] })
  assert.equal(stored.everywhere, false)
  permissions.add(all[1])
  await added({ origins: [all[1]] })
  assert.equal(stored.everywhere, true)
  assert.deepEqual(requests, {})
  await command('toggle')
  assert.equal(await toolbarState(stored, site, null), 'Paused')
  await command('toggle')
  assert.equal(await toolbarState(stored, site, { contains: async () => true }), 'Active')
  assert.deepEqual(stored.sites, [site])
  await Promise.all([command('toggle'), command('mouse'), command('toggle')])
  assert.equal(stored.paused, false)
  assert.equal(stored.mix.mouse, true)
  permissions.delete(all[0])
  removed()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(grants, [all[1]])
  assert.equal(spec.allFrames, true)
  assert.deepEqual(spec.matches, grants)
  assert.deepEqual(stored.sites, [site])

  const saved = structuredClone(stored)
  const layout = { base: 'topre', overrides: { Space: { volume: 0.4 } } }
  const review = { type: 'clackety:review', layout }
  const origin = 'https://clackety.dev'
  const sender = { origin, frameId: 0 }
  for (const frame of [{ origin, frameId: 1 }, { origin: site, frameId: 0 }, { origin: 'http://127.0.0.1:5284', frameId: 0 }])
    assert.equal(external(review, frame, assert.fail), undefined)
  assert.equal(reviewTab, undefined)
  assert.deepEqual(await new Promise(reply => external({ type: 'clackety:installed' }, sender, reply)),
    { installed: true })
  assert.equal(external(review, sender, assert.fail), undefined)
  assert.equal(requests.review, undefined)
  assert.equal(reviewTab, undefined)
  assert.deepEqual(stored, saved, 'the website cannot open the editor or change extension settings')
})

test('store build limits installation checks to production and preserves packaged assets', () => {
  const dev = unzipSync(readFileSync('extension/clackety.zip'))
  const store = unzipSync(readFileSync('extension/store/upload/clackety.zip'))
  const decode = (files) => JSON.parse(new TextDecoder().decode(files['manifest.json']))
  const expected = decode(dev)
  expected.externally_connectable.matches = ['https://clackety.dev/*']
  assert.deepEqual(decode(store), expected)
  assert.deepEqual(Object.keys(store), Object.keys(dev))
  for (const name of Object.keys(dev)) {
    if (name !== 'manifest.json') assert.deepEqual(store[name], dev[name])
  }
  const icon = readFileSync('extension/store/upload/icon-128.png')
  assert.ok(icon.equals(store[expected.icons[128]]))
  assert.equal(icon.readUInt32BE(16), 128)
  assert.equal(icon.readUInt32BE(20), 128)
})

test('store artwork has the expected dimensions and opaque RGB format', () => {
  for (const [name, width, height] of [
    ['01-keyboards', 1280, 800],
    ['02-sites', 1280, 800],
    ['03-pause', 1280, 800],
    ['04-sound', 1280, 800],
    ['05-customize', 1280, 800],
    ['promo-small', 440, 280],
    ['promo-marquee', 1400, 560],
  ]) {
    const png = readFileSync('extension/store/images/' + name + '.png')
    assert.equal(png.readUInt32BE(16), width, name)
    assert.equal(png.readUInt32BE(20), height, name)
    assert.equal(png[25], 2, name)
  }
})

test('the popup preserves pause and saved sites across audio and access changes', async (t) => {
  let requests = 0, approved = false, optionsOpened = 0
  let changed, saved
  const controls = {}
  const pending = {}
  globalThis.document = {
    documentElement: { dataset: {} }, addEventListener() {},
    querySelectorAll: () => [],
    getElementById(id) {
      return controls[id] ??= {
        style: { setProperty() {} }, replaceChildren() {}, focus() {}, parentElement: { setAttribute() {} },
        setAttribute(name, value) { this[name] = value },
      }
    },
  }
  globalThis.matchMedia = () => ({ addEventListener() {} })
  globalThis.chrome = {
    tabs: { query: async () => [{ url: site }] },
    commands: { getAll: async () => [] },
    permissions: {
      contains: async () => true,
      request({ origins }) {
        requests++
        assert.deepEqual(origins, requests === 1 ? [site + '/*'] : all)
        assert.equal(Object.values(pending)[0].site, requests === 1 ? site : null)
        return Promise.resolve(approved)
      },
      remove: async ({ origins }) => assert.deepEqual(origins, all),
    },
    runtime: {
      openOptionsPage: async () => { optionsOpened++ },
      sendMessage: async (request) => {
        assert.deepEqual(request, { type: 'grant-access', site: null })
        assert.equal(approved, true)
        saved.everywhere = true
        return { settings: structuredClone(saved) }
      },
    },
    storage: { session: {
      set: async data => Object.assign(pending, data),
      remove: async key => { delete pending[key] },
    }, local: {
      get: async () => ({ settings: structuredClone(saved ?? defaults) }),
      set: async ({ settings }) => { saved = structuredClone(settings) },
      onChanged: { addListener(fn) { changed = fn } },
    } },
  }
  t.after(() => {
    delete globalThis.chrome
    delete globalThis.document
    delete globalThis.matchMedia
  })
  await import('../extension/src/popup.js')
  assert.equal(controls.power.checked, true)
  assert.equal(controls.pitch, undefined)
  assert.equal(controls.sleep.disabled, true)
  assert.match(controls.empty.textContent, /text fields/)
  saved = { ...defaults, everywhere: true }
  changed({ settings: { newValue: saved } })
  assert.equal(controls.sleep.disabled, false)
  await controls.options.onclick()
  assert.equal(optionsOpened, 1)
  const pauseFor = async value => {
    controls.durations.hidden = true
    const item = { value, focus() {}, closest() { return this } }
    controls.durations.querySelectorAll = () => [item]
    controls.sleep.onclick()
    assert.equal(controls.sleep['aria-expanded'], 'true')
    await controls.durations.onclick({ target: item })
    assert.equal(controls.sleep['aria-expanded'], 'false')
    assert.equal(controls.durations.hidden, true)
  }
  await pauseFor('15')
  assert.ok(saved.sleepUntil > Date.now())
  assert.match(controls['pause-label'].textContent, /^Paused until /)
  assert.equal(controls.power.checked, true)
  assert.equal(controls.resume.hidden, false)
  await pauseFor('30')
  assert.ok(saved.sleepUntil > Date.now() + 29 * 60000)
  await pauseFor('0')
  assert.equal(saved.sleepUntil, undefined)
  assert.equal(controls.resume.hidden, true)
  assert.equal(controls['pause-label'].textContent, 'Pause')
  controls.mouseSound.value = 'classic'
  await controls.mouseSound.onchange()
  assert.equal(saved.mix.mouseSound, 'classic')
  assert.ok(!saved.mix.mouse)
  controls.volume.valueAsNumber = 180
  controls.volume.oninput()
  saved = { ...defaults, paused: true, voice: 'cherry-mx-red-abs', custom: 'new-layout' }
  changed({ settings: { newValue: structuredClone(saved) } })
  assert.equal(controls.power.checked, false)
  await controls.volume.onchange()
  assert.equal(saved.paused, true)
  assert.equal(preferences(saved).volume, 1.8)
  assert.equal(saved.custom, 'new-layout')
  assert.equal(saved.voice, 'cherry-mx-red-abs')
  saved.paused = false
  changed({ settings: { newValue: structuredClone(saved) } })
  assert.equal(controls.power.checked, true)
  controls.mouse.checked = true
  saved.mix = { tone: 3 } // The other writer commits before its notification arrives.
  await controls.mouse.onchange()
  assert.equal(saved.mix.tone, 3)
  assert.equal(saved.mix.mouse, true)
  assert.equal(saved.stereo, true)
  assert.equal(saved.volume, 1.8)
  const add = controls.add.onclick()
  assert.equal(requests, 1)
  await add
  assert.deepEqual(pending, {})
  assert.deepEqual(saved.sites, [])
  controls.mode.value = 'all'
  const denied = controls.mode.onchange()
  assert.equal(requests, 2, 'request starts synchronously on selection')
  await denied
  assert.equal(saved.everywhere, false)
  assert.equal(controls.mode.value, 'some')
  assert.equal(controls.mode.disabled, false)
  assert.equal(controls.sites.hidden, false)
  assert.match(controls.status.textContent, /declined/)
  approved = true
  for (let i = 0; i < 2; i++) {
    controls.mode.value = 'all'
    await controls.mode.onchange()
    assert.equal(saved.everywhere, true)
    assert.equal(controls.sites.hidden, true)
    controls.mode.value = 'some'
    await controls.mode.onchange()
    assert.equal(saved.everywhere, false)
    assert.equal(controls.sites.hidden, false)
  }
  assert.equal(requests, 4)
  assert.deepEqual(pending, {})
  chrome.permissions.contains = async () => false
  changed({ settings: { newValue: { ...saved, everywhere: true } } })
  await Promise.resolve()
  assert.equal(controls.restore.hidden, false)
  assert.equal(controls.add.hidden, true)
  assert.match(controls['access-note'].textContent, /all sites/)
  chrome.permissions.request = async ({ origins }) => {
    assert.deepEqual(origins, all)
    chrome.permissions.contains = async () => true
    return true
  }
  await controls.restore.onclick()
  assert.equal(controls.sites.hidden, true)
})

test('sleep ends on the stored deadline even when the service worker is idle', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 10_000 })
  const timed = { ...defaults, everywhere: true, sleepUntil: 11_000 }
  const permissions = { contains: async () => true }
  assert.equal(selected(timed, site), undefined)
  assert.equal(await toolbarState(timed, site, permissions), 'Paused')
  t.mock.timers.tick(1000)
  assert.equal(selected(timed, site), defaults.voice)
  assert.equal(await toolbarState(timed, site, permissions), 'Active')
})

test('Sound options keep edits local to their fields and preserve the last positive stereo width', async t => {
  let stored = { ...defaults, width: 0.8, mix: { tone: 2 }, sites: [site] }, changed
  const controls = new Map()
  const control = id => {
    if (!controls.has(id)) controls.set(id, {
      style: { setProperty() {} }, setAttribute(name, value) { this[name] = value },
      get valueAsNumber() { return Number(this.value) },
    })
    return controls.get(id)
  }
  globalThis.document = {
    documentElement: { dataset: { theme: 'light' } }, getElementById: control, querySelector: control, querySelectorAll: () => [],
  }
  globalThis.matchMedia = () => ({ addEventListener() {} })
  globalThis.chrome = { storage: { local: {
    async get() { return { settings: structuredClone(stored) } },
    async set({ settings }) {
      stored = structuredClone(settings)
      changed({ settings: { newValue: structuredClone(settings) } })
    },
    onChanged: { addListener(fn) { changed = fn } },
  } } }
  t.after(() => {
    delete globalThis.chrome
    delete globalThis.document
    delete globalThis.matchMedia
  })
  const { bindSound } = await import('../extension/options/sound.js')
  await bindSound()
  control('volume').value = 95
  control('volume').oninput()
  await control('volume').onchange()
  assert.equal(stored.volume, 0.95)
  assert.equal(control('key-count').hidden, true)
  changed({ layout: { newValue: { overrides: { Enter: { muted: true } } } } })
  assert.equal(control('test-return').disabled, true)
  assert.equal(control('key-count').textContent, '1 key changed')
  changed({ settings: { newValue: structuredClone(stored) } })
  assert.equal(control('test-return').disabled, true, 'a mix update must not re-enable a muted key')
  changed({ layout: { newValue: { overrides: { KeyA: { tone: 1 }, KeyB: { tone: 2 } } } } })
  assert.equal(control('key-count').textContent, '2 keys changed')
  assert.equal(control('test-return').disabled, false)
  changed({ layout: { newValue: null } })
  assert.equal(control('key-count').hidden, true)
  assert.equal(control('tone')['aria-valuetext'], '2 semitones')
  assert.equal(control('pitch')['aria-valuetext'], '1%')
  control('width').value = 0
  control('width').oninput()
  assert.equal(control('width-value').textContent, 'Mono')
  await control('width').onchange()
  assert.equal(stored.stereo, false)
  assert.equal(stored.width, 0.8)
  control('width').value = 65
  control('width').oninput()
  stored.mix.mouse = true
  stored.paused = true
  changed({ settings: { newValue: structuredClone(stored) } })
  assert.equal(control('width').value, 65)
  await control('width').onchange()
  assert.equal(stored.stereo, true)
  assert.equal(stored.width, 0.65)
  assert.equal(stored.mix.mouse, true)
  assert.equal(stored.mix.tone, 2)
  assert.equal(control('muteModifiers').checked, true)
  control('muteModifiers').checked = false
  await control('muteModifiers').onchange()
  assert.equal(stored.mix.muteModifiers, true)
  assert.equal(control('return-options').hidden, true)
  stored.mix.ding = true
  stored.mix.releaseVolume = 0.4
  changed({ settings: { newValue: structuredClone(stored) } })
  assert.equal(control('return-options').hidden, false)
  assert.equal(control('returnSound').value, 'typewriter')
  assert.equal(control('returnVolume').value, 75)
  assert.equal(control('mouseReleaseVolume').value, 40)
  control('releaseVolume').value = 55
  await control('releaseVolume').onchange()
  assert.equal(stored.mix.mouseReleaseVolume, 0.4)
  assert.equal(stored.mix.returnSound, 'typewriter')
  assert.equal(stored.mix.ding, undefined)
  stored.custom = 'my-keyboard'
  stored.mix.mouseSound = 'tactile'
  t.after(() => { delete globalThis.confirm })
  globalThis.confirm = () => false
  await control('reset-mix').onclick()
  assert.equal(stored.volume, 0.95)
  globalThis.confirm = () => true
  await control('reset-mix').onclick()
  assert.equal(stored.volume, defaults.volume)
  assert.deepEqual(stored.mix, { mouseSound: 'tactile' })
  assert.equal(stored.width, 0.6)
  assert.equal(stored.custom, 'my-keyboard')
  assert.equal(stored.paused, true)
  assert.deepEqual(stored.sites, [site])
})

test('imported mouse audio stays lazy and stable across volume changes', async t => {
  const id = 'mouse:12345678-1234-1234-1234-123456789abc'
  const pack = { name: 'Mouse' }
  const reads = []
  globalThis.chrome = { storage: { local: {
    async get(key) { reads.push(key); return { [id]: pack } },
  } } }
  t.after(() => { delete globalThis.chrome })
  const sources = []
  const player = { setVolume() {}, setStereo() {}, setMix(mix) { sources.push(mix.mouseSound) } }
  const settings = preferences({ ...defaults, mix: { mouseSound: id, mouse: true } })
  applyAudio(player, settings)
  applyAudio(player, { ...settings, volume: 0.4 })
  assert.equal(sources[0], sources[1])
  assert.deepEqual(reads, [])
  assert.equal(await sources[0](), pack)
  assert.deepEqual(reads, [id])
})
