import { preferences } from './rules.js'

// The popup, editor tabs and service worker share the extension origin.
// Serialize read/modify/write so a volume change cannot undo a layout or grant.
let queue = Promise.resolve()
export function updateSettings(edit) {
  async function write() {
    const settings = preferences((await chrome.storage.local.get('settings')).settings)
    const extra = edit(settings)
    if (extra === false) return settings
    try {
      await chrome.storage.local.set({ settings, ...extra })
    } catch (error) {
      if (/quota|disk full|no space/i.test(error.message))
        throw Error('Not enough storage. Remove an unused pack or free up disk space, then try again.')
      throw error
    }
    return settings
  }
  if (globalThis.navigator?.locks) return navigator.locks.request('clackety-settings', write)
  const pending = queue.then(write)
  queue = pending.catch(() => {})
  return pending
}
