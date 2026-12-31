import { imports, selectKeyboard } from './layout-store.js'
import { updateSettings } from './settings.js'
import { updateToolbar } from './toolbar.js'
import { all, asleep, preferences, patterns, siteFor } from './rules.js'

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

  return updateSettings(settings => {
    if (site === null ? settings.everywhere : settings.sites.includes(site)) return false
    if (site === null) settings.everywhere = true
    else settings.sites.push(site)
  })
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
  const { settings, grants } = await chrome.storage.local.get(['settings', 'grants'])
  const requested = patterns(preferences(settings))
  const allowed = await Promise.all(requested.map(pattern => chrome.permissions.contains({ origins: [pattern] })))
  const matches = requested.filter((_, index) => allowed[index])
  // Unregistering a script alone does not silence already-open documents.
  // Keep the saved site list intact for the Restore site access action.
  if (JSON.stringify(matches) !== JSON.stringify(grants)) await chrome.storage.local.set({ grants: matches })
  const [registered] = await chrome.scripting.getRegisteredContentScripts({ ids: [id] })
  if (!matches.length) {
    if (registered) await chrome.scripting.unregisterContentScripts({ ids: [id] })
    return
  }
  const spec = { id, matches, js: ['content.js'], runAt: 'document_start', allFrames: true }
  // Chrome 119 added origin matching for about:blank and srcdoc editors.
  if (Number(globalThis.navigator?.userAgent?.match(/Chrome\/(\d+)/)?.[1]) >= 119)
    spec.matchOriginAsFallback = true
  if (registered) await chrome.scripting.updateContentScripts([spec])
  else await chrome.scripting.registerContentScripts([spec])
  // Registration applies on navigation. Attach to existing permitted tabs too.
  const tabs = await chrome.tabs.query({ url: matches })
  await Promise.allSettled(
    tabs
      .filter((tab) => !tab.discarded)
      .map((tab) => chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: spec.js })),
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
// Audio checks the deadline locally even if the worker or its alarm wakes late.
function scheduleWake(settings) {
  if (asleep(settings)) chrome.alarms.create('wake', { when: settings.sleepUntil })
  else void chrome.alarms.clear('wake')
}
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'wake') updateToolbar()
})
chrome.runtime.onStartup.addListener(async () => {
  refresh()
  scheduleWake(preferences((await chrome.storage.local.get('settings')).settings))
})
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
  if (before.sleepUntil !== after.sleepUntil) scheduleWake(after)
  if (JSON.stringify(patterns(before)) !== JSON.stringify(patterns(after))) refresh()
  else if (before.paused !== after.paused || before.sleepUntil !== after.sleepUntil) updateToolbar()
})
chrome.commands.onCommand.addListener(command => updateSettings(settings => {
  if (command === 'toggle') {
    settings.paused = !asleep(settings) && !settings.paused
    delete settings.sleepUntil
  } else if (command === 'mouse') settings.mix = { ...settings.mix, mouse: !settings.mix?.mouse }
  else if (command === 'next' || command === 'previous') {
    const switches = [/* keyboards */]
    const voices = [...switches, ...imports(settings).map(item => item.id)]
    const index = voices.indexOf(settings.voice)
    selectKeyboard(settings, voices[(index + (command === 'next' ? 1 : -1) + voices.length) % voices.length])
  } else return false
}))

// The site can check installation, without reading or writing preferences.
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  if (sender.frameId !== 0) return
  const { matches } = chrome.runtime.getManifest().externally_connectable
  const allowed = matches.some(match => match.startsWith('https://') && new URL(match).origin === sender.origin) ||
    (matches.includes('http://127.0.0.1/*') && ['http://127.0.0.1:5199', 'http://127.0.0.1:5284'].includes(sender.origin))
  if (allowed && message?.type === 'clackety:installed') reply({ installed: true })
})
