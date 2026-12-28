import { preferences } from './rules.js'

// The popup, editor tabs and service worker share the extension origin.
// Serialize read/modify/write so a volume change cannot undo a layout or grant.
let queue = Promise.resolve()
export function updateSettings(edit) {
  async function write() {
    const settings = preferences((await chrome.storage.local.get('settings')).settings)
    const extra = edit(settings)
    if (extra !== false) await chrome.storage.local.set({ settings, ...extra })
    return settings
  }
  if (globalThis.navigator?.locks) return navigator.locks.request('clackety-settings', write)
  const pending = queue.then(write)
  queue = pending.catch(() => {})
  return pending
}
