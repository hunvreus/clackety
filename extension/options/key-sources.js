import { keyLabel } from '../../assets/key-label.js'

function recording(pack, code) {
  return pack.keys[code] ?? (code === 'NumpadEnter' ? pack.keys.Enter : undefined) ?? pack.keys.default
}

// Audio stays in one table, including when a key borrows a sliced press
// and a separate release. Only the editor needs the original mapping for Reset.
export function originalPack(layout) {
  const pack = layout.imported
  const original = layout.keySources?.original
  return original ? { name: pack.name, files: pack.files.slice(0, original.count), keys: original.keys } : pack
}

export function editKeys(layout, selected, patch, source) {
  const overrides = { ...layout.overrides }
  for (const code of selected) {
    const edit = patch ? { ...overrides[code], ...patch } : {}
    if (edit.volume === 1) delete edit.volume
    if (!edit.tone) delete edit.tone
    if (!edit.muted) delete edit.muted
    if (!edit.voice) delete edit.voice
    if (!edit.audio) delete edit.audio
    if (Object.keys(edit).length) overrides[code] = edit
    else delete overrides[code]
  }
  const next = { ...layout, overrides }
  if (!source && ![...selected].some(code => layout.overrides[code]?.voice === 'imported' &&
      overrides[code]?.voice !== 'imported')) return next

  const base = layout.base === 'imported' ? originalPack(layout) : undefined
  const files = base ? [...base.files] : []
  const keys = { ...base?.keys }
  const names = {}
  const indices = new Map(files.map((file, index) => [file, index]))
  function index(audio) {
    if (!indices.has(audio)) indices.set(audio, files.push(audio) - 1)
    return indices.get(audio)
  }
  for (const [code, edit] of Object.entries(overrides)) {
    if (edit.voice !== 'imported') continue
    const replace = source && selected.has(code)
    // A legacy imported base may explicitly refer to itself.
    if (base && !replace && !layout.keySources?.names[code]) continue
    const pack = replace ? source : layout.imported
    const entry = pack && recording(pack, code)
    if (!entry) {
      if (replace) throw Error('“' + pack.name + '” has no sound for ' + keyLabel(code) + '. Choose another pack.')
      // Older editors allowed a missing key in a sparse pack. Keep its
      // other adjustments and the same fallback sound used in playback.
      const { voice, ...rest } = edit
      if (Object.keys(rest).length) overrides[code] = rest
      else delete overrides[code]
      continue
    }
    if (base && code === 'Enter' && !keys.NumpadEnter && (keys.Enter || keys.default))
      keys.NumpadEnter = keys.Enter ?? keys.default
    const key = { ...entry, file: index(pack.files[entry.file]) }
    if (entry.upFile !== undefined) key.upFile = index(pack.files[entry.upFile])
    keys[code] = key
    names[code] = replace ? source.name : layout.keySources?.names[code] ?? pack.name
  }
  if (files.length > 256 || Object.keys(keys).length > 256)
    throw Error('A keyboard can have up to 256 recordings and 256 key assignments.')
  const labels = new Set(Object.values(names))
  if (labels.size) {
    const name = base?.name ?? (labels.size === 1 ? Object.values(names)[0] : 'Mixed sounds')
    next.imported = { name, keys, files }
    next.keySources = { names }
    if (base) next.keySources.original = { count: base.files.length, keys: base.keys }
  } else {
    delete next.keySources
    if (base) next.imported = base
    else delete next.imported
  }
  return next
}
