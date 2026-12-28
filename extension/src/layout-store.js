// Keep the portable file self-contained, but store its audio separately.
// A volume, pitch or mute edit then writes a few bytes of metadata and
// preserves the imported pack's identity in each tab's decoder cache.
export function splitLayout(snapshot, previous) {
  const { imported, overrides, base, name } = snapshot
  const layout = { base, overrides: {} }
  if (name) layout.name = name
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

// Fetch a recording at most once per revision of the audio, even when the
// editor sends dozens of key adjustments. The caller checks the revision.
export async function readKeyboard(settings, cached) {
  if (!settings.custom) return
  if (cached?.revision === settings.custom) return cached
  const reuse = settings.packId && cached?.samples?.id === settings.packId
  const data = await chrome.storage.local.get(reuse ? 'layout' : ['layout', 'samples'])
  const samples = reuse ? cached.samples : data.samples
  if (!data.layout) throw Error('Missing saved keyboard.')
  return { revision: settings.custom, layout: joinLayout(data.layout, samples), samples }
}
