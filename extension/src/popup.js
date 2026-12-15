import { all, applyAudio, preferences, siteFor } from './rules.js'
const $ = (id) => document.getElementById(id)
const palette = matchMedia('(prefers-color-scheme: dark)')
function syncTheme() {
  document.documentElement.dataset.theme = palette.matches ? 'dark' : 'light'
}
syncTheme()
palette.addEventListener('change', syncTheme)
const activeTab = chrome.tabs.query({ active: true, currentWindow: true })
const storedSettings = chrome.storage.local.get('settings')
let site, settings, sample
let previewId = 0
let missing = []
let requestingAll = false
chrome.commands.getAll().then((commands) => {
  const shortcut = commands.find((c) => c.name === 'toggle')?.shortcut
  if (!shortcut) return
  $('shortcut').textContent = shortcut
  $('shortcut').parentElement.hidden = false
})

// The shortcut runs in the worker. Keep in-progress slider edits and focus intact.
chrome.storage.local.onChanged.addListener(({ settings: change }) => {
  if (!change) return
  const next = preferences(change.newValue)
  if (!settings) settings = next
  else settings.paused = next.paused
  $('power').checked = !settings.paused
})

function render() {
  $('power').checked = !settings.paused
  $('voice').value = settings.voice
  $('stereo').checked = settings.stereo
  $('volume').value = Math.round(settings.volume * 100)
  updateAudio()
  $('mode').value = settings.everywhere || requestingAll ? 'all' : 'some'
  $('allow-all').hidden = !requestingAll
  $('sites').hidden = settings.everywhere || requestingAll
  $('add').hidden = settings.sites.includes(site)
  $('add').disabled = !site
  $('add').title = site ? '' : 'Clackety can only be added to regular websites.'
  $('empty').hidden = settings.sites.length > 0
  $('restore').hidden = true
  missing = []
  $('saved').replaceChildren()
  if (settings.everywhere || requestingAll) return

  for (const origin of settings.sites) {
    const row = document.createElement('li')
    const label = origin.replace(/^https:\/\//, '')
    row.textContent = label
    const origins = [origin + '/*']
    const remove = $('remove').content.firstElementChild.cloneNode(true)
    remove.title = 'Remove ' + label
    remove.setAttribute('aria-label', remove.title)
    remove.onclick = action(async () => {
      settings.sites = settings.sites.filter((entry) => entry !== origin)
      await save()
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
  render()
})

async function save() {
  await chrome.storage.local.set({ settings })
  render()
}
function action(fn) {
  return async () => {
    $('status').textContent = ''
    try {
      await fn()
    } catch (error) {
      settings = preferences((await chrome.storage.local.get('settings')).settings)
      render()
      $('status').textContent = error.message
    }
  }
}
async function grantAccess(site) {
  const result = await chrome.runtime.sendMessage({ type: 'grant-access', site })
  if (result.error) throw new Error(result.error)
  if (site === null) requestingAll = false
  settings = result.settings
  render()
}
function setPlaying(playing) {
  $('play').classList.toggle('playing', playing)
  $('play').setAttribute('aria-label', playing ? 'Stop sample' : 'Play sample')
}
async function preview(voice) {
  const request = ++previewId
  const current = () => request === previewId
  setPlaying(true)
  $('status').textContent = ''
  try {
    const [{ clackety }, { playSequence }] = await Promise.all([
      import('./engine/index.js'),
      import('./sample.js'),
    ])
    if (!current()) return
    sample ??= clackety({ switch: voice })
    applyAudio(sample, settings)
    await Promise.all([sample.setSwitch(voice), playSequence(sample, current)])
  } catch {
    if (current()) $('status').textContent = 'Could not play this sound.'
  } finally {
    if (current()) setPlaying(false)
  }
}
function updateAudio() {
  $('percent').textContent = $('volume').value + '%'
  $('volume').style.setProperty('--level', $('percent').textContent)
  if (sample) applyAudio(sample, settings)
}
$('volume').oninput = () => {
  settings.volume = $('volume').valueAsNumber / 100
  updateAudio()
}
$('volume').onchange = action(() => chrome.storage.local.set({ settings }))
$('stereo').onchange = action(async () => {
  settings.stereo = $('stereo').checked
  updateAudio()
  await chrome.storage.local.set({ settings })
})
$('power').onchange = action(async () => {
  settings.paused = !$('power').checked
  await save()
})
$('play').onclick = () => {
  if (!$('play').classList.contains('playing')) return preview($('voice').value)
  previewId++
  setPlaying(false)
  void sample?.destroy()
  sample = undefined
}
$('voice').onchange = action(async () => {
  settings.voice = $('voice').value
  preview(settings.voice)
  await save()
})
$('add').onclick = action(async () => {
  if (!site || settings.sites.includes(site)) return
  await grantAccess(site)
})
// A native select can lose user activation before Chrome receives the request.
// Use a direct click for new grants and keep the saved site list until approval.
$('allow-all').onclick = action(async () => {
  $('allow-all').disabled = $('mode').disabled = true
  try {
    await grantAccess(null)
  } finally {
    $('allow-all').disabled = $('mode').disabled = false
  }
})
$('mode').onchange = action(async () => {
  $('mode').disabled = true
  try {
    if ($('mode').value === 'all') {
      requestingAll = !(await chrome.permissions.contains({ origins: all }))
      if (requestingAll) return render()
      settings.everywhere = true
    } else {
      requestingAll = false
      if (!settings.everywhere) return render()
      await chrome.permissions.remove({ origins: all })
      settings.everywhere = false
    }
    await save()
  } finally {
    $('mode').disabled = false
  }
})

// Render the shell without waiting for the browser or fetching audio modules.
Promise.all([activeTab, storedSettings])
  .then(([[current], stored]) => {
    site = current?.url && siteFor(current.url)
    settings ??= preferences(stored.settings)
    render()
    for (const id of ['power', 'mode', 'voice', 'play', 'volume', 'stereo']) $(id).disabled = false
  })
  .catch(() => {
    $('status').textContent = 'Could not load your settings. Reopen Clackety.'
  })
