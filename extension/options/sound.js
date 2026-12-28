import { bindTheme } from '../../assets/theme.js'
import { bindPreview } from '../src/preview.js'
import { preferences, tuning } from '../src/rules.js'
import { updateSettings } from '../src/settings.js'

bindTheme()
const $ = id => document.getElementById(id)
const showPreview = bindPreview(action)
const controls = { width: 0.6, ...tuning }
const editing = new Map()
let settings

// Preview continuously while dragging, then persist just the changed field.
// External edits can arrive from the popup, another settings tab or a shortcut.
function render(next) {
  settings = preferences(next)
  for (const [name, value] of editing) setControl(settings, name, value)
  const values = { ...controls, ...settings.mix, width: settings.stereo ? settings.width ?? 0.6 : 0 }
  for (const [name, value] of Object.entries(values)) {
    const input = $(name)
    input.disabled = false
    if (typeof value === 'string') input.value = value
    else if (typeof value === 'boolean') input.checked = value
    else {
      const number = Math.round(value * (name === 'tone' ? 1 : 100))
      input.value = number
      input.style.setProperty('--level', (number - input.min) / (input.max - input.min) * 100 + '%')
      const text = name === 'tone' ? (number > 0 ? '+' : '') + number + ' st'
        : name === 'width' && !number ? 'Mono' : number + '%'
      $(name + '-value').textContent = text
      input.setAttribute('aria-valuetext', name === 'tone'
        ? number + (Math.abs(number) === 1 ? ' semitone' : ' semitones') : text)
    }
  }
  for (const id of ['voice', 'play', 'test-mouse', 'reset-mix']) $(id).disabled = false
  showPreview(settings)
}

function setControl(current, name, value) {
  if (name === 'width') {
    current.stereo = value > 0
    if (value) current.width = value
  } else current.mix = { ...current.mix, [name]: value }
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

for (const [name, initial] of Object.entries(controls)) {
  const input = $(name)
  const read = () => typeof initial === 'string' ? input.value
    : typeof initial === 'boolean' ? input.checked
    : input.valueAsNumber / (name === 'tone' ? 1 : 100)
  input.oninput = () => {
    editing.set(name, read())
    render(settings)
  }
  input.onchange = action(async () => {
    const value = read()
    editing.delete(name)
    await updateSettings(current => setControl(current, name, value))
  })
}

$('reset-mix').onclick = action(async () => {
  editing.clear()
  await updateSettings(current => {
    current.mix = {}
    current.width = 0.6
    current.stereo = true
  })
})

async function load() {
  try {
    const result = await chrome.storage.local.get('settings')
    render(result.settings)
  } catch {
    $('status').textContent = 'Could not load settings. Reload the page to try again.'
  }
}
chrome.storage.local.onChanged.addListener(({ settings }) => {
  if (settings) render(settings.newValue)
})
void load()
