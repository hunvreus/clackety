import { board, layoutKey } from '../src/layout-store.js'
import { bindPreview, canAutoplay } from '../src/preview.js'
import { defaults, preferences, tuning } from '../src/rules.js'
import { updateSettings } from '../src/settings.js'

const $ = id => document.getElementById(id)
let showPreview
const controls = { volume: defaults.volume, width: 0.6, ...tuning }
const editing = new Map()
let settings

// Preview continuously while dragging, then persist just the changed field.
// External edits can arrive from the popup, another settings tab or a shortcut.
function render(next) {
  settings = { ...preferences(next) }
  for (const [name, value] of editing) setControl(settings, name, value)
  const values = { ...controls, ...settings.mix, volume: settings.volume, width: settings.stereo ? settings.width ?? 0.6 : 0 }
  for (const [name, value] of Object.entries(values)) {
    const input = $(name)
    input.disabled = false
    if (typeof value === 'string') input.value = value
    else if (typeof value === 'boolean') input.checked = name === 'muteModifiers' ? !value : value
    else {
      const number = Math.round(value * (name === 'tone' ? 1 : 100))
      input.value = number
      input.style.setProperty('--level', (number - input.min) / (input.max - input.min) * 100 + '%')
      const text = name === 'tone' ? (number > 0 ? '+' : '') + number + (Math.abs(number) === 1 ? ' semitone' : ' semitones')
        : name === 'width' && !number ? 'Mono' : number + '%'
      $(name + '-value').textContent = text
      input.setAttribute('aria-valuetext', text.replace(/^\+/, ''))
    }
  }
  for (const id of ['voice', 'play', 'test-mouse', 'reset-mix']) $(id).disabled = false
  $('forget-mouse').hidden = !settings.mousePacks?.some(pack => pack.id === values.mouseSound)
  $('forget').hidden = !board(settings)?.name
  $('return-options').hidden = values.returnSound === 'off'
  showPreview(settings)
}

function setControl(current, name, value) {
  if (name === 'volume') current.volume = value
  else if (name === 'width') {
    current.stereo = value > 0
    if (value) current.width = value
  } else {
    if (name === 'releaseVolume' && current.mix?.mouseReleaseVolume === undefined)
      current.mix = { ...current.mix, mouseReleaseVolume: tuning.mouseReleaseVolume }
    current.mix = { ...current.mix, [name]: value }
  }
}

function action(fn) {
  return async () => {
    $('status').textContent = ''
    try {
      await fn()
    } catch {
      $('status').textContent = 'Could not apply the change. Try again.'
      await load()
    }
  }
}

// Count only saved overrides. Their audio is stored separately.
function showEdits(layout) {
  const count = Object.keys(layout?.overrides ?? {}).length
  $('key-count').hidden = !count
  $('key-count').textContent = count === 1 ? '1 key changed' : count + ' keys changed'
  const enter = layout?.overrides?.Enter
  const muted = !!enter?.muted || enter?.volume === 0
  $('test-return').disabled = muted
  $('test-return').title = muted ? 'Enter is muted in Customize Keys.' : 'Preview Enter'
}

async function refreshEdits(snapshot) {
  const key = layoutKey(snapshot)
  const entry = board(snapshot)
  const layout = entry && !entry.packOnly ? (await chrome.storage.local.get(key))[key] : null
  if (snapshot.voice === settings.voice && board(snapshot)?.revision === board(settings)?.revision)
    showEdits(layout)
}

async function load() {
  try {
    const result = await chrome.storage.local.get('settings')
    render(result.settings)
    await refreshEdits(settings)
    for (const button of document.querySelectorAll('[data-cycle], #import, #customize, #import-mouse, #export')) button.disabled = false
  } catch {
    $('status').textContent = 'Could not load settings. Reload the page to try again.'
  }
}
export function bindSound() {
  showPreview = bindPreview(action)
  chrome.storage.local.onChanged.addListener(changes => {
    const previous = settings
    if (changes.settings) render(changes.settings.newValue)
    if (!settings) return
    const change = changes[layoutKey(settings)]
    if (change) showEdits(board(settings)?.packOnly ? null : change.newValue)
    else if (previous?.voice !== settings.voice || board(previous ?? {})?.revision !== board(settings)?.revision)
      void refreshEdits(settings)
  })
  for (const [name, initial] of Object.entries(controls)) {
    const input = $(name)
    const read = () => typeof initial === 'string' ? input.value
      : name === 'muteModifiers' ? !input.checked
      : typeof initial === 'boolean' ? input.checked
      : input.valueAsNumber / (name === 'tone' ? 1 : 100)
    input.oninput = () => {
      editing.set(name, read())
      render(settings)
    }
    input.onchange = action(async () => {
      const value = read()
      editing.delete(name)
      if ((name === 'returnSound' || name === 'returnVolume') && canAutoplay(settings) &&
          settings.mix?.returnSound && settings.mix.returnSound !== 'off' && settings.mix.returnVolume !== 0)
        $('test-return').click()
      if (name === 'mouseSound' && canAutoplay(settings, true)) $('test-mouse').click()
      await updateSettings(current => setControl(current, name, value))
    })
  }

  $('reset-mix').onclick = action(async () => {
    if (!confirm('Reset sound settings and master volume? This also turns off mouse clicks and automatic pauses. Your packs, key edits and site access stay the same.')) return
    editing.clear()
    await updateSettings(current => {
      current.volume = defaults.volume
      current.mix = { mouseSound: current.mix?.mouseSound ?? tuning.mouseSound }
      current.width = 0.6
      current.stereo = true
    })
  })
  return load()
}
