import assert from 'node:assert/strict'
import test from 'node:test'
import { addKeyboard, importKeyboard, keyboardFile, removeKeyboard, storeKeyboard } from '../extension/options/keyboard-files.js'
import { editKeys, originalPack } from '../extension/options/key-sources.js'
import { portableAudio } from '../extension/options/portable-audio.js'
import { board, imports, readKeyboard, selectKeyboard, splitLayout } from '../extension/src/layout-store.js'
import { canAutoplay, previewKeys } from '../extension/src/preview.js'
import { defaults, preferences } from '../extension/src/rules.js'
import { updateSettings } from '../extension/src/settings.js'

const imported = { name: 'Clicks', files: [btoa('click')], keys: { KeyA: { file: 0 } } }
const zip = { base: 'imported', imported, overrides: {} }
const muted = { base: 'topre', overrides: { Enter: { muted: true } } }

function storage(t, initial = {}) {
  const data = structuredClone({ settings: defaults, ...initial })
  globalThis.chrome = { storage: { local: {
    async get(keys) {
      return structuredClone(Object.fromEntries([keys].flat().map(key => [key, data[key]])))
    },
    async set(fields) { Object.assign(data, structuredClone(fields)) },
  } } }
  t.after(() => { delete globalThis.chrome })
  return data
}
const choose = id => updateSettings(settings => selectKeyboard(settings, id))

test('missing imported keyboards recover without discarding a legacy selection', () => {
  assert.equal(preferences({ ...defaults, boards: {}, voice: 'keyboard:deleted' }).voice, defaults.voice)
  assert.equal(preferences({ ...defaults, boards: {}, voice: 'imported' }).voice, defaults.voice)
  assert.equal(preferences({ ...defaults, voice: 'imported', custom: 'old', importName: 'Test' }).voice, 'imported')
})

test('saving a draft after switching keyboards edits only its original keyboard', async t => {
  storage(t)
  const original = await choose('topre')
  await choose(defaults.voice)
  const active = await updateSettings(settings => storeKeyboard(settings, original, muted))
  assert.equal(active.voice, defaults.voice)
  assert.equal(await readKeyboard(active), undefined)
  const restored = await choose('topre')
  assert.deepEqual((await readKeyboard(restored)).layout, muted)
  const reset = await updateSettings(settings => storeKeyboard(settings, restored, { base: 'topre', overrides: {} }))
  assert.equal(reset.voice, 'topre')
  assert.equal(await readKeyboard(reset), undefined)
})

test('a conflicting save or removal cannot overwrite a newer revision', async t => {
  storage(t)
  const original = await updateSettings(settings => addKeyboard(settings, muted, 'Test'))
  const changed = await updateSettings(settings => storeKeyboard(settings, original, { ...muted, overrides: {} }))
  await assert.rejects(updateSettings(settings => storeKeyboard(settings, original, muted)), /Save a copy/)
  await assert.rejects(updateSettings(settings => removeKeyboard(settings, original)), /changed elsewhere/)
  const copy = await updateSettings(settings => addKeyboard(settings, muted, 'Test copy'))
  assert.equal(imports(copy).length, 2)
  assert.deepEqual((await readKeyboard(copy)).layout.overrides, muted.overrides)
  assert.deepEqual((await readKeyboard(await choose(changed.voice))).layout.overrides, {})
})

test('multiple imports remain independent and removing one clears only its recordings', async t => {
  const data = storage(t)
  const a = await updateSettings(settings => addKeyboard(settings, zip))
  const b = await updateSettings(settings => addKeyboard(settings, zip))
  assert.deepEqual(imports(b).map(item => item.name), ['Clicks', 'Clicks (2)'])
  const first = await readKeyboard(a)
  const next = { ...first.layout, overrides: muted.overrides }
  const active = await updateSettings(settings => storeKeyboard(settings, a, next, first.samples))
  assert.equal(active.voice, b.voice)
  assert.equal(board(active, a.voice).packId, first.samples.id)
  assert.deepEqual((await readKeyboard(active)).layout.overrides, {})
  const removed = await updateSettings(settings => removeKeyboard(settings, b))
  assert.equal(removed.voice, defaults.voice)
  assert.equal(data['samples:' + b.voice], null)
  assert.equal(data['layout:' + b.voice], null)
  await assert.rejects(choose(b.voice), /removed/)
  assert.deepEqual((await readKeyboard(await choose(a.voice))).layout, next)
})

test('upgrade pins shared edits to the active keyboard and preserves the original ZIP', async t => {
  const old = splitLayout({ ...zip, overrides: { ...muted.overrides, KeyA: { voice: 'imported' } } })
  const settings = { ...defaults, custom: 'v1', importName: imported.name, packId: old.samples.id }
  const data = storage(t, { settings, ...old })
  const saved = await readKeyboard(settings)
  assert.equal(saved.layout.base, defaults.voice)
  assert.deepEqual(saved.layout.overrides, old.layout.overrides)
  assert.equal(await readKeyboard(await choose('topre')), undefined)
  const pack = await choose('imported')
  assert.deepEqual((await readKeyboard(pack, saved)).layout, zip)
  const changed = await updateSettings(current => storeKeyboard(current, settings, saved.layout, saved.samples))
  assert.deepEqual((await readKeyboard(changed)).layout, zip)
  await updateSettings(current => removeKeyboard(current, pack))
  assert.equal(data.samples, null)
  assert.deepEqual((await readKeyboard(data.settings)).layout, saved.layout)
})

test('storage errors leave the current library intact and allow retry', async t => {
  const data = storage(t)
  const fail = t.mock.method(chrome.storage.local, 'set', async () => { throw Error('QUOTA_BYTES exceeded') })
  const save = () => updateSettings(settings => addKeyboard(settings, zip))
  await assert.rejects(save(), /free up disk space/)
  assert.deepEqual(data, { settings: defaults })
  fail.mock.restore()
  assert.equal(imports(await save()).length, 1)
})

test('automatic previews respect both pause modes and the relevant volume', () => {
  for (const change of [{ paused: true }, { sleepUntil: Date.now() + 60000 }, { volume: 0 }]) {
    for (const mouse of [true, false]) assert.equal(canAutoplay({ ...defaults, ...change }, mouse), false)
  }
  const settings = { ...defaults, sleepUntil: 1, mix: { keyboardVolume: 0 } }
  assert.equal(canAutoplay(settings), false)
  assert.equal(canAutoplay(settings, true), true)
  settings.mix = { mouseVolume: 0 }
  assert.equal(canAutoplay(settings), true)
  assert.equal(canAutoplay(settings, true), false)
})

const plain = { base: 'topre', overrides: {} }
const assign = (layout, keys, pack) =>
  editKeys(layout, new Set(keys), { voice: 'imported', audio: undefined }, pack)

test('a missing recording rejects the whole group without changing the draft', () => {
  const before = structuredClone(plain)
  assert.throws(() => assign(plain, ['KeyA', 'KeyB'], imported), /no sound for B/)
  assert.deepEqual(plain, before)
})

test('an old unmapped sound does not block resetting a different key', () => {
  const old = { ...plain, imported, overrides: {
    KeyA: { voice: 'imported' }, KeyB: { voice: 'imported', volume: 0.6 }, KeyC: { voice: 'imported' },
  } }
  const reset = editKeys(old, new Set(['KeyA']), null)
  assert.deepEqual(reset, { ...plain, overrides: { KeyB: { volume: 0.6 } } })
  assert.equal(old.overrides.KeyB.voice, 'imported')
  assert.deepEqual(assign(old, ['KeyA'], imported), assign(reset, ['KeyA'], imported))
})

test('mixing two ZIPs keeps selected recordings, timing and releases after removal and export', async t => {
  storage(t)
  const other = { name: 'Taps', files: [btoa('unused'), btoa('tap'), btoa('click')],
    keys: { KeyB: { file: 1, upFile: 2, timing: [[1, 23]] } } }
  const first = await updateSettings(settings => addKeyboard(settings, zip))
  const second = await updateSettings(settings => addKeyboard(settings, { ...zip, imported: other }))
  const active = await choose('topre')
  const a = assign(plain, ['KeyA'], imported)
  const both = assign(a, ['KeyB'], other)
  assert.deepEqual(a.imported, imported)
  assert.deepEqual(both.imported.files, [btoa('click'), btoa('tap')])
  assert.deepEqual(both.imported.keys.KeyB, { file: 1, upFile: 0, timing: [[1, 23]] })
  await updateSettings(settings => storeKeyboard(settings, active, both))
  await updateSettings(settings => removeKeyboard(settings, first))
  const remaining = await updateSettings(settings => removeKeyboard(settings, second))
  const { layout } = await readKeyboard(remaining)
  assert.deepEqual(layout, both)
  const exported = JSON.parse(await keyboardFile(layout, 'Mixed').text())
  assert.equal(exported.keySources, undefined)
  assert.deepEqual(exported.imported, both.imported)
  const reset = editKeys(layout, new Set(['KeyB']), null)
  assert.deepEqual(reset, a)
  assert.deepEqual(editKeys(reset, new Set(['KeyA']), null), plain)
})

test('reset after reopening an imported base restores original audio and keypad inheritance', async t => {
  storage(t)
  const base = { ...zip, imported: { ...imported, keys: { Enter: { file: 0 } } } }
  const other = { name: 'Other', files: [btoa('tap')], keys: { default: { file: 0 } } }
  const next = assign(base, ['Enter', 'KeyB'], other)
  assert.equal(next.imported.keys.Enter.file, 1)
  assert.equal(next.imported.keys.NumpadEnter.file, 0)
  assert.equal(next.imported.keys.KeyB.file, 1)
  assert.deepEqual(originalPack(next), base.imported)
  const settings = await updateSettings(settings => addKeyboard(settings, next))
  const { layout } = await readKeyboard(settings)
  const edited = editKeys(layout, new Set(['Enter']), { volume: 0.5 })
  assert.equal(edited.imported, layout.imported)
  const reset = editKeys(edited, new Set(['Enter', 'KeyB']), null)
  assert.deepEqual(reset, { ...base, name: imported.name })
})

test('a reimported ZIP mix can reset keys and rejects invalid original mappings', async () => {
  const other = { name: 'Other', files: [btoa('tap')], keys: { KeyA: { file: 0 } } }
  const mix = assign(zip, ['KeyA'], other)
  const read = data => importKeyboard(new File([keyboardFile(data)], 'mix.clackety'), () => false)
  const opened = await read(mix)
  assert.deepEqual(editKeys(opened, new Set(['KeyA']), null), { ...zip, name: imported.name })
  assert.deepEqual(opened.imported, mix.imported)
  const bad = structuredClone(mix)
  bad.keySources.original.keys.KeyA.file = 1
  await assert.rejects(read(bad), /Invalid keyboard/)
  mix.keySources.names.KeyB = 'Other'
  await assert.rejects(read(mix), /Invalid borrowed/)
})

test('preview finds playable keys in a sparse pack and respects mutes and volume', () => {
  const sparse = { ...zip, imported: { ...imported, keys: { KeyB: { file: 0 }, ControlLeft: { file: 0 } } } }
  assert.deepEqual(previewKeys(sparse, true), ['KeyB'])
  const overrides = { ControlLeft: { muted: true }, KeyB: { volume: 0 }, KeyC: { audio: 'YQ==' } }
  assert.deepEqual(previewKeys({ ...sparse, overrides }), ['KeyC'])
  assert.deepEqual(previewKeys({ ...sparse, overrides: { KeyB: { muted: true } } }, true), [])
  assert.deepEqual(previewKeys({ ...sparse, overrides: { Space: { voice: 'topre' } } }), ['Space'])
})

test('export converts Opus and WebM to stereo PCM and leaves originals and Vorbis untouched', async t => {
  const vorbis = btoa('OggS' + ' '.repeat(24) + '\x01vorbis')
  const opus = btoa('OggS' + ' '.repeat(24) + 'OpusHead')
  const data = { ...zip, imported: { ...imported, files: [opus, vorbis] }, overrides: { KeyA: { audio: btoa('WebM') } } }
  let converted = 0
  globalThis.OfflineAudioContext = class {
    async decodeAudioData() {
      converted++
      return { numberOfChannels: 2, length: 2, sampleRate: 48000, getChannelData: i => i ? [-1, 0.25] : [1, 0] }
    }
  }
  t.after(() => { delete globalThis.OfflineAudioContext })
  const result = await portableAudio(data, 1000)
  assert.equal(converted, 2)
  assert.equal(data.imported.files[0], opus)
  assert.equal(data.overrides.KeyA.audio, btoa('WebM'))
  assert.equal(result.imported.files[1], vorbis)
  assert.equal(result.imported.files[0], result.overrides.KeyA.audio)
  const wav = Buffer.from(result.imported.files[0], 'base64')
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.readUInt32LE(24), 48000)
  assert.equal(wav.readUInt32LE(40), 8)
  assert.deepEqual([44, 46, 48, 50].map(i => wav.readInt16LE(i)), [32767, -32768, 0, 8192])
  await assert.rejects(portableAudio(data, 48), /exceed 8.5 MB/)
})
