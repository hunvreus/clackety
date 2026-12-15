export const all = ['https://*/*', 'http://*/*']
export const defaults = {
  paused: false,
  everywhere: false,
  voice: 'cherry-mx-black-abs',
  sites: [],
}

export function siteFor(url) {
  const { protocol, hostname } = new URL(url)
  if (!['http:', 'https:'].includes(protocol) || hostname === 'chromewebstore.google.com') return ''
  return protocol + '//' + hostname
}

// Older field picks and exclusions must not silently become site-wide grants.
export function preferences(value) {
  if (!value) return { ...defaults, sites: [] }
  if (Array.isArray(value.sites)) return value
  const entries = Object.entries(value.sites ?? {})
  const sites = entries.filter(([, rule]) => rule.mode === 'site').map(([site]) => site)
  return {
    paused: value.paused,
    voice: value.voice,
    everywhere: value.everywhere && sites.length === entries.length,
    sites,
  }
}

export function selected(settings, site) {
  if (!settings.paused && site && (settings.everywhere || settings.sites.includes(site)))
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
