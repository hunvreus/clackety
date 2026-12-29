import { bindPreview } from './preview.js'
import { updateSettings } from './settings.js'
import { all, asleep, preferences, siteFor } from './rules.js'
const $ = (id) => document.getElementById(id)
const activeTab = chrome.tabs.query({ active: true, currentWindow: true })
const storedSettings = chrome.storage.local.get('settings')
let site, settings
const showPreview = bindPreview(action, { autoplay: false })
let missing = []
chrome.commands.getAll().then((commands) => {
  const shortcut = commands.find((c) => c.name === 'toggle')?.shortcut
  if (shortcut) $('power').title = 'Toggle Clackety (' + shortcut + ')'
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
  $('power').checked = !settings.paused
  $('sleep').disabled = !sleeping && (settings.paused || (!settings.everywhere && !settings.sites.length))
  if ($('sleep').disabled || (!sleeping && document.activeElement === $('resume'))) closeMenu()
  $('resume').hidden = !sleeping
  pauseButton.parentElement.setAttribute('data-paused', String(sleeping))
  $('pause-label').textContent = sleeping
    ? 'Paused until ' + new Date(settings.sleepUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : 'Pause'
  clearTimeout(wake)
  if (sleeping) {
    wake = setTimeout(showSleep, settings.sleepUntil - Date.now() + 1)
  }
}

const pauseButton = $('sleep')
const menu = $('durations')
function closeMenu() {
  menu.hidden = true
  pauseButton.setAttribute('aria-expanded', 'false')
}
function focusItem(index) {
  const items = menu.querySelectorAll('button:not([hidden])')
  items[(index + items.length) % items.length].focus()
}
function openMenu(index) {
  menu.hidden = false
  pauseButton.setAttribute('aria-expanded', 'true')
  focusItem(index)
}
pauseButton.onclick = () => menu.hidden ? openMenu(0) : closeMenu()
pauseButton.onkeydown = event => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  openMenu(event.key === 'ArrowDown' ? 0 : -1)
}
menu.onkeydown = event => {
  const index = [...menu.querySelectorAll('button:not([hidden])')].indexOf(event.target)
  switch (event.key) {
    case 'ArrowDown': focusItem(index + 1); break
    case 'ArrowUp': focusItem(index - 1); break
    case 'Home': focusItem(0); break
    case 'End': focusItem(-1); break
    case 'Tab':
      closeMenu()
      pauseButton.focus()
      return
    case 'Escape':
      event.stopPropagation()
      closeMenu()
      pauseButton.focus()
      break
    default: return
  }
  event.preventDefault()
}
function dismissOutside(event) {
  if (!menu.hidden && !pauseButton.parentElement.contains(event.target)) closeMenu()
}
document.addEventListener('pointerdown', dismissOutside)
document.addEventListener('focusin', dismissOutside)
menu.onclick = event => {
  const item = event.target.closest('button')
  if (!item || item.hidden) return
  closeMenu()
  pauseButton.focus()
  return setPause(Number(item.value))
}
const setPause = action(async minutes => {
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
  $('add').hidden = settings.everywhere || settings.sites.includes(site)
  $('add').disabled = !site
  $('empty').hidden = settings.everywhere || (!!site && settings.sites.length > 0)
  $('empty').textContent = site
    ? 'Add this site to hear sounds in text fields.'
    : 'Open a website, then click Add this site.'
  $('access-note').hidden = $('restore').hidden = true
  missing = []
  $('saved').replaceChildren()
  if (settings.everywhere) {
    chrome.permissions.contains({ origins: all }).then(allowed => {
      if (allowed || list !== siteList) return
      missing = all
      $('access-note').textContent = 'Chrome no longer allows Clackety on all sites.'
      $('sites').hidden = $('access-note').hidden = $('restore').hidden = false
    })
    return
  }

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
      row.firstChild.textContent = label + ' · Needs access'
      missing.push(origin + '/*')
      $('access-note').textContent = 'Restore access to hear sounds on the marked sites.'
      $('access-note').hidden = $('restore').hidden = false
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
  return async (...args) => {
    $('status').textContent = ''
    try {
      await fn(...args)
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
$('mouseSound').onchange = action(() => {
  const mouseSound = $('mouseSound').value
  return save(current => { current.mix = { ...current.mix, mouseSound } })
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
    for (const id of ['power', 'mode', 'voice', 'play', 'volume', 'mouse', 'mouseSound', 'test-mouse']) $(id).disabled = false
  })
  .catch(() => {
    $('status').textContent = 'Could not load your settings. Reopen Clackety.'
  })
