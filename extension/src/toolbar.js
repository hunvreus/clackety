import { asleep, preferences, selected, siteFor } from './rules.js'

export async function toolbarState(settings, url, permissions) {
  if (asleep(settings)) return 'Sleeping'
  if (settings.paused) return 'Paused'
  // Chrome hides URLs outside our grants. No tabs permission is needed.
  const site = url && siteFor(url)
  if (selected(settings, site) && (await permissions.contains({ origins: [site + '/*'] })))
    return 'Active'
  return 'Inactive'
}

async function paint(tabId) {
  const [tab, stored] = await Promise.all([
    chrome.tabs.get(tabId),
    chrome.storage.local.get('settings'),
  ])
  const state = await toolbarState(preferences(stored.settings), tab.url, chrome.permissions)
  const { action, icons } = chrome.runtime.getManifest()
  await Promise.all([
    chrome.action.setIcon({ tabId, path: state === 'Active' ? icons : action.default_icon }),
    chrome.action.setTitle({ tabId, title: 'Clackety · ' + state }),
  ])
}

// Serialize updates per tab so a late icon decode cannot undo a pause.
const pending = new Map()
export function updateToolbar(tabId) {
  if (tabId === undefined) {
    chrome.tabs.query({ active: true }).then((tabs) => {
      for (const tab of tabs) updateToolbar(tab.id)
    })
    return
  }
  const previous = pending.get(tabId) || Promise.resolve()
  const next = previous
    .then(() => paint(tabId))
    .catch((error) => {
      if (!/No tab with id/.test(error.message)) console.error(error)
    })
    .finally(() => {
      if (pending.get(tabId) === next) pending.delete(tabId)
    })
  pending.set(tabId, next)
}
