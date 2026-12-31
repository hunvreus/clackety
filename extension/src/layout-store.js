// Keep the portable file self-contained, but store its audio separately.
// A volume, pitch or mute edit then writes a few bytes of metadata and
// preserves the imported pack's identity in each tab's decoder cache.
export function splitLayout(snapshot, previous) {
  const { imported, overrides, base, name } = snapshot
  const layout = { base, overrides: {} }
  if (name) layout.name = name
  if (snapshot.keySources) layout.keySources = snapshot.keySources
  const clips = {}
  for (const [key, { audio, ...edit }] of Object.entries(overrides)) {
    layout.overrides[key] = edit
    if (audio) clips[key] = audio
  }
  const keys = Object.keys(clips)
  if (!imported && !keys.length) return { layout, samples: null }
  const same = previous && previous.imported === imported &&
    keys.length === Object.keys(previous.clips).length && keys.every(key => previous.clips[key] === clips[key])
  const samples = same ? previous : { id: crypto.randomUUID(), imported, clips }
  layout.audioId = samples.id
  return { layout, samples }
}

export function joinLayout(layout, samples) {
  // Older drafts include all of their recordings in the layout itself.
  if (!layout?.audioId) return layout
  const { audioId, ...snapshot } = layout
  if (samples?.id !== audioId) throw Error('Missing keyboard recordings. Import the keyboard again.')
  if (samples.imported) snapshot.imported = samples.imported
  snapshot.overrides = { ...layout.overrides }
  for (const [key, audio] of Object.entries(samples.clips))
    snapshot.overrides[key] = { ...snapshot.overrides[key], audio }
  return snapshot
}

// Older versions had one layout shared across the picker. Pin it to the
// keyboard in use on upgrade. Its embedded ZIP stays available on its own.
export function keyboardIndex(settings) {
  if (settings.boards) return settings.boards
  if (!settings.custom) return {}
  const entry = { revision: settings.custom, packId: settings.packId, legacy: true }
  const index = { [settings.voice]: entry }
  if (settings.importName) {
    if (settings.voice === 'imported') entry.name = settings.importName
    else index.imported = { ...entry, revision: 'zip:' + entry.revision, name: settings.importName, packOnly: true }
  }
  return index
}

export function board(settings, id = settings.voice) {
  return keyboardIndex(settings)[id]
}

export function imports(settings) {
  return Object.entries(keyboardIndex(settings)).filter(([, item]) => item.name)
    .map(([id, item]) => ({ id, name: item.name }))
}

export function selectKeyboard(settings, id) {
  const index = keyboardIndex(settings)
  if ((id === 'imported' || id.startsWith('keyboard:')) && !index[id])
    throw Error('This keyboard was removed. Choose another keyboard.')
  settings.boards = index
  delete settings.custom
  delete settings.packId
  delete settings.importName
  settings.voice = id
}

export function layoutKey(settings) {
  return !settings.boards || board(settings)?.legacy ? 'layout' : 'layout:' + settings.voice
}

// Fetch recordings once per audio revision. A metadata-only edit can
// reuse the same decoded pack, including after switching back to a draft.
export async function readKeyboard(settings, cached) {
  const entry = board(settings)
  if (!entry) return
  const { revision, packId, legacy, packOnly } = entry
  if (cached?.revision === revision) return cached
  const key = layoutKey(settings)
  const audioKey = legacy ? 'samples' : 'samples:' + settings.voice
  const reuse = packId && cached?.samples?.id === packId
  const data = await chrome.storage.local.get(reuse ? key : [key, audioKey])
  const samples = reuse ? cached.samples : data[audioKey]
  if (!data[key]) throw Error('Missing saved keyboard.')
  let layout = joinLayout(data[key], samples)
  if (packOnly) layout = { base: 'imported', imported: layout.imported, overrides: {} }
  else if (legacy && settings.voice) layout = { ...layout, base: settings.voice }
  return { revision, layout, samples }
}
