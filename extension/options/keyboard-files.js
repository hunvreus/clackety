import { board, imports, keyboardIndex, selectKeyboard, splitLayout } from '../src/layout-store.js'
import { defaults } from '../src/rules.js'
import { checkLayout } from '../../assets/layout.js'

export const limit = 8_500_000
// Commit the index, selected keyboard and changed recordings together.
// The editor always saves to the board it opened, even after a shortcut.
function writeBoard(settings, id, entry, data) {
  const index = keyboardIndex(settings)
  const previous = index[id]
  if (entry) index[id] = entry
  else delete index[id]
  settings.boards = index
  selectKeyboard(settings, settings.voice === id && previous?.name && !entry ? defaults.voice : settings.voice)
  const fields = { ['layout:' + id]: data?.layout ?? null }
  if (previous?.legacy || previous?.packId !== entry?.packId)
    fields['samples:' + id] = data?.samples ?? null
  if (previous?.legacy && !Object.values(index).some(item => item.legacy)) {
    fields.layout = null
    fields.samples = null
  }
  return fields
}

export function storeKeyboard(settings, original, layout, samples) {
  const id = original.voice
  const current = board(settings, id)
  if (current?.revision !== board(original)?.revision)
    throw Error('This keyboard changed elsewhere. Save a copy to keep your edits.')
  if (!current?.name && !layout.imported && !Object.keys(layout.overrides).length)
    return writeBoard(settings, id, null)
  const data = splitLayout(layout, samples)
  const entry = { name: current?.name, zip: layout.base === 'imported', revision: crypto.randomUUID(), packId: data.samples?.id }
  return writeBoard(settings, id, entry, data)
}

export function addKeyboard(settings, layout, label) {
  const id = 'keyboard:' + crypto.randomUUID()
  const names = new Set(imports(settings).map(item => item.name))
  const title = layout.name || layout.imported?.name || label || 'Imported keyboard'
  let name = title
  for (let n = 2; names.has(name); n++) name = title.slice(0, 70) + ' (' + n + ')'
  const data = splitLayout({ ...layout, name })
  const fields = writeBoard(settings, id, { name, zip: layout.base === 'imported', revision: crypto.randomUUID(), packId: data.samples?.id }, data)
  selectKeyboard(settings, id)
  return fields
}

export function removeKeyboard(settings, original) {
  const entry = board(settings, original.voice)
  if (!entry?.name || entry.revision !== board(original)?.revision)
    throw Error('This keyboard changed elsewhere. Select it again to remove it.')
  return writeBoard(settings, original.voice, null)
}

export async function importKeyboard(file, builtin) {
  if (!file.size) throw Error('This file is empty. Choose another file.')
  if (/\.(?:json|clackety)$/i.test(file.name)) {
    if (file.size > limit) throw Error('Choose a Clackety keyboard under 8.5 MB.')
    const next = JSON.parse(await file.text())
    checkLayout(next, builtin)
    // An edited ZIP needs the original mapping to undo borrowed sounds.
    // Validate that mapping against its own (shorter) file table before
    // letting Reset or another keyboard use it.
    if (next.keySources !== undefined) {
      const { names, original } = next.keySources ?? {}
      const count = original?.count
      if (next.base !== 'imported' || !Number.isInteger(count) || count < 1 || count > next.imported.files.length ||
          !names || typeof names !== 'object' || Array.isArray(names))
        throw Error('Invalid original keyboard mapping.')
      const pack = { ...next.imported, files: next.imported.files.slice(0, count), keys: original.keys }
      checkLayout({ base: 'imported', imported: pack, overrides: {} }, builtin)
      for (const [code, name] of Object.entries(names)) {
        if (next.overrides[code]?.voice !== 'imported' || !Object.hasOwn(next.imported.keys, code) ||
            typeof name !== 'string' || !name.trim() || name.length > 75 || /[\u0000-\u001f\u007f]/.test(name))
          throw Error('Invalid borrowed keyboard sound.')
      }
      next.keySources = { names, original: { count, keys: original.keys } }
    }
    return next
  }
  if (file.size > 8_000_000) throw Error('Choose a ZIP under 8 MB with up to 6 MB of uncompressed audio.')
  const { readPack } = await import('../../assets/import-pack.js')
  const imported = readPack(new Uint8Array(await file.arrayBuffer()))
  return { imported, overrides: {}, base: 'imported' }
}

export function keyboardFile(snapshot, label) {
  const name = snapshot.name || (snapshot.base === 'imported' ? snapshot.imported?.name : label)
  const { base, imported, overrides } = snapshot
  const keySources = base === 'imported' ? snapshot.keySources : undefined
  return new Blob([JSON.stringify({ base, imported, overrides, name, keySources })], { type: 'application/octet-stream' })
}

export async function exportKeyboard(layout, label) {
  const { portableAudio } = await import('./portable-audio.js')
  const file = keyboardFile(await portableAudio(layout, limit), label)
  if (file.size > limit) throw Error('Reduce the keyboard to 8.5 MB before exporting.')
  const link = document.createElement('a')
  const name = layout.name || label || layout.base
  link.download = 'Clackety - ' + name.replace(/[^a-zA-Z0-9 ._-]/g, '_') + '.clackety'
  link.href = URL.createObjectURL(file)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
