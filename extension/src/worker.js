import { updateToolbar } from './toolbar.js'
import { all, preferences, patterns, siteFor } from './rules.js'

// The popup and onAdded can both report the same approval.
let grants = Promise.resolve()
function grantAccess(site) {
  const result = grants.then(() => saveGrant(site))
  grants = result.catch(() => {})
  return result
}

async function saveGrant(site) {
  if (site !== null && (typeof site !== 'string' || !site || siteFor(site) !== site))
    throw new Error('Invalid site.')
  const origins = site === null ? all : [site + '/*']
  if (!(await chrome.permissions.contains({ origins }))) return

  const settings = preferences((await chrome.storage.local.get('settings')).settings)
  if (site === null ? settings.everywhere : settings.sites.includes(site)) return settings
  if (site === null) settings.everywhere = true
  else settings.sites.push(site)
  await chrome.storage.local.set({ settings })
  return settings
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('popup.html') || message?.type !== 'grant-access') return
  grantAccess(message.site).then(
    (settings) => reply(settings ? { settings } : { error: 'Site access was declined.' }),
    (error) => reply({ error: error.message }),
  )
  return true
})

const id = 'clackety'
async function sync() {
  const settings = preferences((await chrome.storage.local.get('settings')).settings)
  const matches = []
  for (const pattern of patterns(settings)) {
    if (await chrome.permissions.contains({ origins: [pattern] })) matches.push(pattern)
  }
  const [registered] = await chrome.scripting.getRegisteredContentScripts({ ids: [id] })
  if (!matches.length) {
    if (registered) await chrome.scripting.unregisterContentScripts({ ids: [id] })
    return
  }
  const spec = { id, matches, js: ['content.js'], runAt: 'document_start' }
  if (registered) await chrome.scripting.updateContentScripts([spec])
  else await chrome.scripting.registerContentScripts([spec])
  // Registration applies on navigation. Attach to existing permitted tabs too.
  const tabs = await chrome.tabs.query({ url: matches })
  await Promise.allSettled(
    tabs
      .filter((tab) => !tab.discarded)
      .map((tab) => chrome.scripting.executeScript({ target: { tabId: tab.id }, files: spec.js })),
  )
}

let pending = Promise.resolve()
function refresh() {
  updateToolbar()
  pending = pending.then(sync).catch(console.error)
}
chrome.tabs.onActivated.addListener(({ tabId }) => updateToolbar(tabId))
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (tab.active && (change.status || change.url)) updateToolbar(tabId)
})
chrome.runtime.onInstalled.addListener(refresh)
chrome.runtime.onStartup.addListener(refresh)
// Recover only explicit popup choices, including across worker restarts.
chrome.permissions.onAdded.addListener(async ({ origins = [] }) => {
  refresh()
  const requests = await chrome.storage.session.get(null)
  for (const [key, request] of Object.entries(requests)) {
    if (!key.startsWith('grant:')) continue
    const { site, time } = request
    if (Date.now() - time > 5 * 60_000) {
      await chrome.storage.session.remove(key)
      continue
    }
    const requested = site === null ? all : [site + '/*']
    if (!requested.some(origin => origins.includes(origin))) continue
    // Keep partial grants pending until both HTTP and HTTPS are available.
    if (await grantAccess(site)) await chrome.storage.session.remove(key)
  }
})
chrome.permissions.onRemoved.addListener(refresh)
chrome.storage.local.onChanged.addListener(({ settings }) => {
  if (!settings) return
  const before = preferences(settings.oldValue)
  const after = preferences(settings.newValue)
  if (JSON.stringify(patterns(before)) !== JSON.stringify(patterns(after))) refresh()
  else if (before.paused !== after.paused) updateToolbar()
})
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle') return
  const settings = preferences((await chrome.storage.local.get('settings')).settings)
  await chrome.storage.local.set({ settings: { ...settings, paused: !settings.paused } })
})

// The product page can check installation without reading any settings.
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  if (message?.type !== 'clackety:installed' || sender.frameId !== 0) return
  const { matches } = chrome.runtime.getManifest().externally_connectable
  if (matches.some((match) => match.startsWith('https://') && new URL(match).origin === sender.origin) ||
      (matches.includes('http://127.0.0.1/*') && sender.origin === 'http://127.0.0.1:5199'))
    reply({ installed: true })
})
