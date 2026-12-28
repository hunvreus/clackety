import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { zipSync, strToU8 } from 'fflate'
import { readPack } from '../assets/import-pack.js'

function pack(config) {
  return readPack(zipSync({
    'pack/config.json': strToU8(JSON.stringify(config)),
    'pack/a.wav': strToU8('abc'), 'pack/b.ogg': strToU8('xyz'),
  }))
}

test('Mechvibes v2 keeps release timings and shares one copy of each file', () => {
  const result = pack({ audio_file: './a.wav', definitions: {
    KeyA: { timing: [[4, 8], [10, 20]] }, KeyB: { timing: [[1, 8]] },
    Enter: { audio_file: 'b.ogg', timing: [[1, 9]] },
  } })
  assert.deepEqual(result.files, [btoa('abc'), btoa('xyz')])
  assert.deepEqual(result.keys.KeyA, { file: 0, timing: [[4, 8], [10, 20]] })
  assert.equal(result.keys.Enter.file, 1)
})

test('legacy Mechvibes uses scan codes and offset plus duration or per-key filenames', () => {
  const result = pack({ sound: 'a.wav', defines: { 30: [100, 25], 57: 'b.ogg', 28: null } })
  assert.deepEqual(result.keys.KeyA.timing, [[100, 125]])
  assert.equal(result.keys.Space.file, 1)
  assert.equal(result.keys.Enter, undefined)
})

test('legacy Mechvibes keeps numpad divide, Print Screen and the other extended keys', () => {
  const codes = { 91: 'F13', 92: 'F14', 93: 'F15', 3597: 'NumpadEqual', 3612: 'NumpadEnter', 3637: 'NumpadDivide',
    3639: 'PrintScreen', 3640: 'AltRight', 3653: 'Pause' }
  const { keys } = pack({ defines: Object.fromEntries(Object.keys(codes).map(code => [code, 'a.wav'])) })
  assert.deepEqual(Object.keys(keys).sort(), Object.values(codes).sort())
})

test('unsupported packs and missing files fail before activation', () => {
  assert.throws(() => pack({ defs: { MouseLeft: { audio_file: 'a.wav' } } }))
  assert.throws(() => pack({ defs: { Space: { audio_file: 'https://example.org/a.wav' } } }))
  assert.throws(() => pack({ audio_file: 'b.ogg', defs: { KeyA: { timing: [[2, 1]] } } }))
})

test('imported names stay portable and empty recordings cannot replace a key', () => {
  const file = { audio_file: 'a.wav' }
  assert.equal(pack({ name: '  Pack\n1 ', defs: { KeyA: file } }).name, 'Pack 1')
  assert.equal(pack({ name: ' \t ', defs: { KeyA: file } }).name, 'Imported keyboard')
  const defs = Object.fromEntries(Array.from({ length: 257 }, (_, n) => ['Key' + n, file]))
  assert.throws(() => pack({ defs }), /256 key assignments/)
  assert.throws(() => readPack(zipSync({
    'config.json': strToU8(JSON.stringify({ defs: { KeyA: file } })),
    'a.wav': new Uint8Array(),
  })), /empty file/)
})

test('offline editor uses only packaged engine and scripts', () => {
  const html = readFileSync('extension/dist/editor.html', 'utf8')
  for (const id of ['theme', 'edit-panel', 'selection', 'palette', 'tile', 'undo', 'redo', 'tune', 'groups'])
    assert.ok(html.includes('id="' + id + '"'), id)
  assert.doesNotMatch(html, /id="(paint|pick|range)"|Import ZIP/)
  assert.match(html, /aria-roledescription="carousel"/)
  const pages = html.match(/<div class="button-group" role="group" aria-label="Scroll switches">([\s\S]*?)<\/div>/)[1]
  assert.equal(pages.match(/class="btn" data-variant="outline"/g).length, 2)
  assert.match(html, /class="btn switch-pick"/)
  assert.match(html, /class="btn listen"/)
  assert.doesNotMatch(html, /<script>|(?:src|action)="https?:|__STORE_ID__|clackety:review|id="accept"/)
  assert.match(html, /href="https:\/\/mechvibes\.com\/sound-packs\?type=keyboard"/)
  assert.match(html, /Import pack/)
  assert.match(html, /href="options.html"/)
  const main = html.match(/src="(\/assets\/editor-[^"]+\.js)"/)[1]
  assert.match(readFileSync('extension/dist' + main, 'utf8'), /\/engine\/index\.js/)
})

test('Thock packs keep separate press and release samples and respect the selected category', () => {
  const clip = { down: ['a.wav'], up: ['b.ogg'] }
  const result = pack({ sounds: { a: clip, default: clip } })
  assert.deepEqual(result.keys.KeyA, { file: 0, upFile: 1 })
  assert.equal(result.files.length, 2)
  assert.throws(() => pack({ metadata: { category: 'mouse' }, sounds: { left: clip } }))
  const mouse = readPack(readFileSync('assets/orochi.zip'), true)
  assert.deepEqual(Object.keys(mouse.keys).sort(), ['Left', 'Right'])
  assert.equal(mouse.files.length, 4)
})

test('key labels distinguish sides and avoid exposing physical key codes', async () => {
  const { keyLabel } = await import('../assets/key-label.js')
  for (const [code, name] of Object.entries({
    KeyA: 'A', Digit1: '1', MetaRight: 'Right Command', BracketLeft: 'Left bracket',
    ShiftLeft: 'Left Shift', ArrowUp: 'Up arrow', Space: 'Space bar', CapsLock: 'Caps Lock',
  })) assert.equal(keyLabel(code), name)
})

test('options and desktop share mouse labels and preserve stored IDs', async () => {
  const { mousePacks } = await import('../assets/mouse-packs.js')
  assert.deepEqual(mousePacks.map(item => item.id), ['orochi', 'soft', 'crisp', 'classic', 'tactile'])
  const html = readFileSync('extension/dist/options.html', 'utf8')
  for (const { name, id } of mousePacks) assert.ok(html.includes(`<option value="${id}">${name}</option>`))
})

test('exported layouts reopen with per-key edits and reject malformed assignments', async () => {
  const { checkLayout } = await import('../assets/layout.js')
  const builtin = name => name === 'novelkeys-cream'
  const layout = { base: 'novelkeys-cream', overrides: { KeyA: { muted: true }, Space: { tone: -3 } } }
  const saved = JSON.parse(JSON.stringify(layout))
  checkLayout(saved, builtin)
  assert.deepEqual(saved, layout)
  for (const overrides of [[], { KeyA: 'mute' }, { KeyA: { muted: 'false' } }, { Space: { voice: 'imported' } }])
    assert.throws(() => checkLayout({ ...saved, overrides }, builtin))
  assert.match(readFileSync('extension/dist/editor.html', 'utf8'), /accept="\.zip,\.json,\.clackety"/)
})

test('volume edits and tab previews keep recorded audio out of metadata writes and reads', async t => {
  const { splitLayout, joinLayout, readKeyboard } = await import('../extension/src/layout-store.js')
  const imported = { name: 'Test', files: [btoa('click')], keys: { KeyB: { file: 0 } } }
  const initial = {
    name: 'Board', base: 'imported', imported,
    overrides: { KeyA: { audio: btoa('tap') }, KeyB: { tone: -3 } },
  }
  assert.equal(joinLayout(initial), initial, 'legacy self-contained layouts still work')
  const first = splitLayout(initial)
  const { id } = first.samples
  assert.ok(id)
  assert.deepEqual(joinLayout(first.layout, first.samples), initial)
  assert.throws(() => joinLayout(first.layout), /Missing keyboard/)
  let data = first, reads = 0, metadata = 0
  globalThis.chrome = { storage: { local: { get: async keys => {
    if (keys === 'layout') { metadata++; return { layout: data.layout } }
    reads++
    return structuredClone(data)
  } } } }
  t.after(() => { delete globalThis.chrome })
  let current = await readKeyboard({ custom: 'initial', packId: id })
  const original = current.layout.imported
  for (let i = 0; i < 30; i++) {
    const draft = { ...initial, overrides: { ...initial.overrides, Space: { volume: i / 20 } } }
    data = splitLayout(draft, first.samples)
    assert.equal(data.samples, first.samples)
    assert.doesNotMatch(JSON.stringify(data.layout), /"audio"|"files"/)
    current = await readKeyboard({ custom: 'draft' + i, packId: id }, current)
    assert.equal(current.layout.imported, original)
    assert.deepEqual(current.layout, draft)
  }
  assert.equal(reads, 1)
  assert.equal(metadata, 30)
  const replaced = splitLayout({ ...initial, overrides: {} }, first.samples)
  assert.notEqual(replaced.samples.id, id)
  assert.deepEqual(replaced.samples.clips, {})
  assert.equal(splitLayout({ base: 'topre', overrides: {} }, replaced.samples).samples, null)
})

test('portable file validation rejects unusable names, key codes and conflicting audio', async () => {
  const { checkLayout } = await import('../assets/layout.js')
  const valid = name => name === 'topre'
  const base = { base: 'topre', overrides: {} }
  for (const bad of [
    { name: {} }, { name: ' '.repeat(10) }, { name: 'Test\nName' }, { audioId: 'foreign' },
    { overrides: { constructor: { volume: 0 } } },
    { overrides: { Enter: { audio: 'AAAAA===' } } },
    { overrides: { KeyA: { audio: 'AAAA', voice: 'topre' } } },
  ]) assert.throws(() => checkLayout({ ...base, ...bad }, valid))
})

test('Mechvibes v2 mouse packs preserve both clicks and optional releases on Mac', () => {
  const file = defs => zipSync({
    'demo/config.json': strToU8(JSON.stringify({ name: 'Click', defs, audio_file: 'buttons.ogg' })),
    'demo/buttons.ogg': strToU8('OggS'),
  })
  const MouseLeft = { timing: [[1, 30], [31, 69]] }
  const MouseRight = { timing: [[0, 26]] }
  const zip = file({ MouseLeft, MouseRight })
  assert.throws(() => readPack(zip), /keyboard keys/)
  assert.throws(() => readPack(file({ MouseLeft }), true), /left and right/)
  const mouse = readPack(zip, true)
  assert.equal(mouse.files.length, 1)
  assert.deepEqual(mouse.keys, { Left: { file: 0, ...MouseLeft }, Right: { file: 0, ...MouseRight } })
})
