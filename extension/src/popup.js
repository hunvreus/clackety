import { bindPreview } from './preview.js'
import { updateSettings } from './settings.js'
import { all, asleep, preferences, siteFor } from './rules.js'
const $ = (id) => document.getElementById(id)
const palette = matchMedia('(prefers-color-scheme: dark)')
function syncTheme() {
  document.documentElement.dataset.theme = palette.matches ? 'dark' : 'light'
}
syncTheme()
palette.addEventListener('change', syncTheme)
const activeTab = chrome.tabs.query({ active: true, currentWindow: true })
const storedSettings = chrome.storage.local.get('settings')
let site, settings
const showPreview = bindPreview(action)
let missing = []
chrome.commands.getAll().then((commands) => {
  const shortcut = commands.find((c) => c.name === 'toggle')?.shortcut
  if (!shortcut) return
  $('shortcut').textContent = shortcut
  $('shortcut').parentElement.hidden = false
})

// Rebase a slider drag onto incoming edits from shortcuts and the editor.
// Each write only touches its own fields, even if another tab just saved.
let changingVolume = false
function receive(next) {
  if (changingVolume) next.volume = settings.volume
  settings = next
  render()
}
chrome.storage.local.onChanged.addListener(({ settings: change }) => {
  if (change) receive(preferences(change.newValue))
})

let wake
function showSleep() {
  const sleeping = asleep(settings)
  $('power').checked = !settings.paused && !sleeping
  $('sleep').disabled = !!settings.paused
  $('sleep').value = sleeping ? 'until' : '0'
  clearTimeout(wake)
  if (sleeping) {
    $('until').textContent = 'Until ' + new Date(settings.sleepUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    wake = setTimeout(showSleep, settings.sleepUntil - Date.now() + 1)
  }
}
$('sleep').onchange = action(async () => {
  const minutes = Number($('sleep').value)
  const until = Date.now() + 60000 * minutes
  await save(current => {
    if (minutes) current.sleepUntil = until
    else delete current.sleepUntil
  })
})

let siteList
function render() {
  showSleep()
  $('mouse').checked = !!settings.mix?.mouse
  $('volume').value = Math.round(settings.volume * 100)
  showVolume()
  const list = JSON.stringify([site, settings.everywhere, settings.sites])
  $('mode').value = settings.everywhere ? 'all' : 'some'
  if (list === siteList) return
  siteList = list
  $('sites').hidden = settings.everywhere
  $('add').hidden = settings.sites.includes(site)
  $('add').disabled = !site
  $('add').title = site ? '' : 'Clackety can only be added to regular websites.'
  $('empty').hidden = settings.sites.length > 0
  $('restore').hidden = true
  missing = []
  $('saved').replaceChildren()
  if (settings.everywhere) return

  for (const origin of settings.sites) {
    const row = document.createElement('li')
    const label = origin.replace(/^https:\/\//, '')
    row.textContent = label
    const origins = [origin + '/*']
    const remove = $('remove').content.firstElementChild.cloneNode(true)
    remove.title = 'Remove ' + label
    remove.setAttribute('aria-label', remove.title)
    remove.onclick = action(async () => {
      await save(current => {
        current.sites = current.sites.filter(entry => entry !== origin)
      })
      await chrome.permissions.remove({ origins })
    })
    row.append(remove)
    $('saved').append(row)

    // Revoking all-sites access may also revoke the individual grants.
    chrome.permissions.contains({ origins }).then((allowed) => {
      if (allowed || !row.isConnected) return
      row.dataset.blocked = ''
      row.title = 'Chrome needs permission to play sounds on this site'
      missing.push(origin + '/*')
      $('restore').hidden = false
    })
  }
}

$('restore').onclick = action(async () => {
  if (!(await chrome.permissions.request({ origins: [...missing] })))
    throw new Error('Site access was declined.')
  siteList = undefined
  render()
})

async function save(edit) {
  receive(await updateSettings(edit))
}

function action(fn) {
  return async () => {
    $('status').textContent = ''
    try {
      await fn()
    } catch (error) {
      receive(preferences((await chrome.storage.local.get('settings')).settings))
      $('status').textContent = error.message
    }
  }
}
async function grantAccess(site) {
  const origins = site === null ? all : [site + '/*']
  // Start both calls in the gesture. The prompt can close this popup.
  const key = 'grant:' + crypto.randomUUID()
  const pending = chrome.storage.session.set({ [key]: { site, time: Date.now() } })
  try {
    const [, approved] = await Promise.all([pending, chrome.permissions.request({ origins })])
    if (!approved) throw new Error('Site access was declined.')
    // An existing grant produces no onAdded event.
    const result = await chrome.runtime.sendMessage({ type: 'grant-access', site })
    if (result.error) throw new Error(result.error)
    receive(result.settings)
  } finally {
    await chrome.storage.session.remove(key)
  }
}
function showVolume() {
  const volume = $('volume')
  $('percent').textContent = volume.value + '%'
  volume.setAttribute('aria-valuetext', $('percent').textContent)
  volume.style.setProperty('--level', volume.valueAsNumber / Number(volume.max) * 100 + '%')
  showPreview(settings)
}
$('volume').oninput = () => {
  changingVolume = true
  settings.volume = $('volume').valueAsNumber / 100
  showVolume()
}
$('volume').onchange = action(() => {
  changingVolume = false
  const volume = settings.volume
  return save(current => { current.volume = volume })
})
$('mouse').onchange = action(() => {
  const mouse = $('mouse').checked
  return save(current => { current.mix = { ...current.mix, mouse } })
})
$('options').onclick = action(() => chrome.runtime.openOptionsPage())
$('power').onchange = action(async () => {
  const paused = !$('power').checked
  await save(current => {
    delete current.sleepUntil
    current.paused = paused
  })
})
$('add').onclick = action(async () => {
  if (!site || settings.sites.includes(site)) return
  await grantAccess(site)
})
$('mode').onchange = action(async () => {
  const mode = $('mode')
  mode.disabled = true
  try {
    if (mode.value === 'all') {
      await grantAccess(null)
      return
    }
    await chrome.permissions.remove({ origins: all })
    await save(current => { current.everywhere = false })
  } finally {
    mode.disabled = false
  }
})

// Render the shell without waiting for the browser or fetching audio modules.
Promise.all([activeTab, storedSettings])
  .then(([[current], stored]) => {
    site = current?.url && siteFor(current.url)
    settings ??= preferences(stored.settings)
    render()
    for (const id of ['power', 'mode', 'voice', 'play', 'volume', 'mouse']) $(id).disabled = false
  })
  .catch(() => {
    $('status').textContent = 'Could not load your settings. Reopen Clackety.'
  })
