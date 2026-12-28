export const all = ['https://*/*', 'http://*/*']
export const defaults = {
  paused: false,
  volume: 0.55,
  stereo: true,
  everywhere: false,
  voice: 'novelkeys-cream',
  sites: [],
}

export function siteFor(url) {
  let parsed
  try { parsed = new URL(url) } catch { return '' }
  const { protocol, hostname } = parsed
  if (!['http:', 'https:'].includes(protocol) || hostname === 'chromewebstore.google.com') return ''
  return protocol + '//' + hostname
}

export const tuning = {
  keyboardVolume: 1, releaseVolume: 0.75, mouseVolume: 1,
  tone: 0, pitch: 0.01, soften: false, muteModifiers: false,
  mouseSound: 'orochi', mouse: false, ding: false, muteMedia: false,
}

function validControl([name, value]) {
  if (!Object.hasOwn(tuning, name) || typeof value !== typeof tuning[name]) return false
  if (typeof value === 'boolean') return true
  if (name === 'mouseSound') return ['orochi', 'soft', 'crisp', 'classic', 'tactile'].includes(value)
  if (name === 'tone') return Number.isFinite(value) && Math.abs(value) <= 12
  return Number.isFinite(value) && value >= 0 && value <= (name === 'pitch' ? 1 : 2)
}

// Discard only stale/invalid controls. Never let an old tuning option prevent
// the rest of the keyboard from starting or the popup from rendering.
export function preferences(value) {
  if (!value || typeof value !== 'object') return { ...defaults, sites: [] }
  const { volume, stereo, mix, width } = value
  const validVolume = Number.isFinite(volume) && volume >= 0 && volume <= 2
  if (!validVolume || typeof stereo !== 'boolean' || !value.voice || typeof value.voice !== 'string') {
    value = {
      ...value,
      volume: validVolume ? volume : defaults.volume,
      stereo: typeof stereo === 'boolean' ? stereo : defaults.stereo,
      voice: typeof value.voice === 'string' && value.voice ? value.voice : defaults.voice,
    }
  }
  if (width !== undefined && !(Number.isFinite(width) && width >= 0 && width <= 1)) {
    value = { ...value }
    delete value.width
  }
  if (mix !== undefined) {
    const fields = Object.entries(mix || {})
    if (!mix || typeof mix !== 'object' || Array.isArray(mix) || !fields.every(validControl))
      value = { ...value, mix: Object.fromEntries(fields.filter(validControl)) }
  }
  if (Array.isArray(value.sites)) return value
  // Older field picks and exclusions must not silently become site-wide grants.
  const entries = Object.entries(value.sites ?? {})
  const sites = entries.filter(([, rule]) => rule?.mode === 'site').map(([site]) => site)
  return { ...value, everywhere: !!value.everywhere && sites.length === entries.length, sites }
}

export function applyAudio(player, settings) {
  player.setVolume(settings.volume)
  player.setStereo(settings.stereo ? settings.width ?? 0.6 : 0)
  player.setMix?.({ ...tuning, ...settings.mix })
}

export function asleep(settings) {
  return settings.sleepUntil > Date.now()
}

export function selected(settings, site) {
  if (!settings.paused && !asleep(settings) && site && (settings.everywhere || settings.sites.includes(site)))
    return settings.voice
}

export function patterns(settings) {
  if (settings.everywhere) return all
  return settings.sites.map((site) => site + '/*')
}

export function editable(element) {
  if (!element || element.disabled || element.readOnly) return false
  if (element.localName === 'input')
    return ['search', 'email', 'text', 'tel', 'url', 'number'].includes(element.type)
  return element.localName === 'textarea' || element.isContentEditable
}
