import { playSequence } from '../assets/sample.js'
import { detectInstallation } from './extension.js'
import { clackety, switches } from '../dist/index.js'

const $ = (selector) => document.querySelector(selector)
const theme = $('#theme')
const systemTheme = matchMedia('(prefers-color-scheme: dark)')
const root = document.documentElement

function applyTheme(darkMode) {
  root.dataset.theme = darkMode ? 'dark' : 'light'
  theme.setAttribute('aria-checked', String(darkMode))
  theme.title = darkMode ? 'Switch to light mode' : 'Switch to dark mode'
  $('meta[name="theme-color"]').content = darkMode ? '#1c1b19' : '#f7f2e8'
}

applyTheme(root.dataset.theme === 'dark')
systemTheme.addEventListener('change', (event) => {
  if (root.hasAttribute('data-auto-theme')) applyTheme(event.matches)
})
theme.onclick = () => {
  const next = root.dataset.theme !== 'dark'
  applyTheme(next)
  root.removeAttribute('data-auto-theme')
  try {
    localStorage.setItem('clackety-theme', next ? 'dark' : 'light')
  } catch {
    // Storage can be disabled. Keep the selection for this page.
  }
}

const select = $('select')
const preview = $('#preview')
const status = $('output')
let current = select.querySelector('option[selected]').value
const volume = $('#volume')
const stereo = $('#stereo')
const percent = $('#percent')
const speaker = $('#speaker')
const panel = $('#volume-panel')
const volumeControl = $('.volume-control')

function showVolume(open) {
  speaker.setAttribute('aria-expanded', String(open))
  if (open) {
    const room = window.innerHeight - speaker.getBoundingClientRect().bottom
    panel.classList.toggle('above', room < panel.offsetHeight + 16)
  }
  panel.inert = !open
  if (open) volume.focus({ preventScroll: true })
}
speaker.onclick = () => showVolume(panel.inert)
function dismissVolume(event) {
  if (!panel.inert && !volumeControl.contains(event.target)) showVolume(false)
}
document.addEventListener('pointerdown', dismissVolume)
document.addEventListener('focusin', dismissVolume)

try {
  const saved = JSON.parse(localStorage.getItem('clackety-audio'))
  if (Number.isInteger(saved?.volume) && saved.volume >= 0 && saved.volume <= Number(volume.max))
    volume.value = saved.volume
  if (typeof saved?.stereo === 'boolean') stereo.checked = saved.stereo
} catch {
  // Use the markup defaults when storage is unavailable or invalid.
}

const sound = clackety({ switch: current, autoResume: true })
function applyMix() {
  percent.textContent = volume.value + '%'
  volume.style.setProperty('--level', volume.valueAsNumber / Number(volume.max) * 100 + '%')
  volume.setAttribute('aria-valuetext', percent.textContent)
  speaker.classList.toggle('muted', volume.valueAsNumber === 0)
  speaker.setAttribute('aria-label', 'Volume ' + percent.textContent + (stereo.checked ? ', stereo' : ', mono'))
  sound.setVolume(volume.valueAsNumber / 100)
  sound.setStereo(stereo.checked ? 0.6 : 0)
}
function saveMix() {
  applyMix()
  try {
    localStorage.setItem('clackety-audio', JSON.stringify({
      volume: volume.valueAsNumber,
      stereo: stereo.checked,
    }))
  } catch {
    // Audio controls still work without storage.
  }
}
applyMix()
volume.oninput = applyMix
volume.onchange = stereo.onchange = saveMix
const keys = new Map()
const held = new Map()
const started = new Map()
const returning = new Map()
const paths = {
  Enter: 'M17 4v8H4.5M8 7l-5 5 5 5',
  Backspace: 'M7 4H18V16H7L1.5 10ZM10 8l4 4m0-4-4 4',
  ArrowLeft: 'M17 10H3m6-6-6 6 6 6',
  ArrowRight: 'M3 10h14m-6-6 6 6-6 6',
  ArrowUp: 'M10 17V3m-6 6 6-6 6 6',
  ArrowDown: 'M10 3v14m-6-6 6 6 6-6',
  Meta: 'M7 7H4.5a2.5 2.5 0 1 1 2.5-2.5v11A2.5 2.5 0 1 1 4.5 13h11A2.5 2.5 0 1 1 13 15.5v-11A2.5 2.5 0 1 1 15.5 7Z',
}

function keycap(code, legend) {
  const cap = document.createElement('span')
  cap.className = 'cap'
  const face = document.createElement('span')
  face.className = 'face'
  const path = paths[code.startsWith('Meta') ? 'Meta' : code]
  if (path) face.innerHTML = `<svg aria-hidden="true" viewBox="0 0 20 20"><path d="${path}"/></svg>`
  else face.textContent = legend
  cap.append(face)
  return cap
}
let generation = 0

const letters = (row) => [...row].map((letter) => ['Key' + letter, letter])
const rows = [
  [
    ['Escape', 'esc'],
    ...[...'1234567890'].map((n) => ['Digit' + n, n]),
    ['Minus', '−'],
    ['Equal', '='],
    ['Backspace', '⌫', 2],
  ],
  [
    ['Tab', 'tab', 1.5],
    ...letters('QWERTYUIOP'),
    ['BracketLeft', '['],
    ['BracketRight', ']'],
    ['Backslash', '\\', 1.5],
  ],
  [
    ['CapsLock', 'caps', 1.75],
    ...letters('ASDFGHJKL'),
    ['Semicolon', ';'],
    ['Quote', "'"],
    ['Enter', '↵', 2.25],
  ],
  [
    ['ShiftLeft', 'shift', 2.25],
    ...letters('ZXCVBNM'),
    ['Comma', ','],
    ['Period', '.'],
    ['Slash', '/'],
    ['ShiftRight', 'shift', 2.75],
  ],
  [
    ['ControlLeft', 'ctrl', 1.25],
    ['AltLeft', 'alt', 1.25],
    ['MetaLeft', '⌘', 1.25],
    ['Space', '', 6.25],
    ['MetaRight', '⌘'],
    ['ArrowLeft', '←'],
    ['ArrowUp', '↑'],
    ['ArrowDown', '↓'],
    ['ArrowRight', '→'],
  ],
]

function error() {
  status.textContent = 'Audio unavailable. Try another switch or reload the page.'
}

function press(code, source, audible = true) {
  if (sampling && source !== 'preview' && source !== 'preview-shift') stopPreview()
  const button = keys.get(code)
  if (!button || held.has(source)) return
  held.set(source, code)
  clearTimeout(returning.get(code))
  started.set(code, performance.now())
  button.classList.add('pressed')
  if (audible) sound.play(code).catch(error)
}

function release(source, audible = true) {
  const code = held.get(source)
  if (!code) return
  held.delete(source)
  // Very short taps can begin and end inside a single paint.
  if (![...held.values()].includes(code)) {
    const delay = Math.max(0, 36 - (performance.now() - started.get(code)))
    function lift() {
      keys.get(code).classList.remove('pressed')
      returning.delete(code)
    }
    if (delay) returning.set(code, setTimeout(lift, delay))
    else lift()
  }
  if (audible) sound.play(code, 'up').catch(error)
}

for (const row of rows) {
  const line = document.createElement('div')
  line.className = 'row'
  for (const [code, legend, width = 1] of row) {
    const button = document.createElement('button')
    button.className = 'key'
    if (['Backspace', 'Enter'].includes(code)) button.classList.add('accent')
    else if (legend.length > 1 || code.startsWith('Meta') || code.startsWith('Arrow'))
      button.classList.add('mod')
    button.style.flex = width
    button.setAttribute('aria-label', code.startsWith('Key') ? legend : code)
    if (code === 'KeyF' || code === 'KeyJ') button.dataset.home = ''
    button.append(keycap(code, legend))
    keys.set(code, button)
    button.onpointerdown = (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      button.setPointerCapture(event.pointerId)
      press(code, event.pointerId)
    }
    button.onpointerup =
      button.onpointercancel =
      button.onlostpointercapture =
        (event) => release(event.pointerId)
    button.onclick = (event) => {
      if (event.detail) return
      press(code, button)
      setTimeout(() => release(button), 95)
    }
    line.append(button)
  }
  $('#keys').append(line)
}

document.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (!panel.inert && event.key === 'Escape') {
    showVolume(false)
    speaker.focus()
    return
  }
  if (event.target.matches('select')) return
  if (event.target.matches('input') && !/^(Key|Digit)/.test(event.code)) return
  if (event.target.closest('button,a') && ['Space', 'Enter'].includes(event.code)) return
  if (event.metaKey || event.ctrlKey || event.altKey) {
    if (/^(Meta|Control|Alt)/.test(event.code)) press(event.code, event.code)
    return
  }
  if (event.code === 'Space') event.preventDefault()
  if (event.repeat) return
  press(event.code, event.code)
})
document.addEventListener('keyup', (event) => release(event.code))
// Give the output device a head start after a tab switch. The first gesture
// still unlocks audio if the browser blocks background resumes.
function wakeAudio() {
  if (!document.hidden && navigator.userActivation?.hasBeenActive !== false) sound.resume()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPreview()
  else wakeAudio()
})
document.addEventListener('resume', wakeAudio)
window.addEventListener('focus', wakeAudio)
window.addEventListener('pointerdown', wakeAudio, { capture: true })
window.addEventListener('pageshow', (event) => {
  if (event.persisted) wakeAudio()
})
window.addEventListener('blur', () => {
  stopPreview()
  held.clear()
  for (const timer of returning.values()) clearTimeout(timer)
  returning.clear()
  for (const button of keys.values()) button.classList.remove('pressed')
})
// Keep native keyboard navigation, but let typing resume after a pointer selection.
let pointerSelection = false
select.onpointerdown = () => {
  pointerSelection = true
}
select.onkeydown = () => {
  pointerSelection = false
}
select.value = current
select.onchange = async () => {
  if (pointerSelection) select.blur()
  stopPreview()
  const next = select.value
  const token = ++generation
  status.textContent = ''
  select.setAttribute('aria-busy', 'true')
  try {
    const loading = sound.setSwitch(next)
    void playSample()
    await loading
    if (token !== generation) return
    current = next
    $('#chosen').textContent = next
  } catch {
    if (token !== generation) return
    select.value = current
    sound.setSwitch(current).catch(error)
    error()
  } finally {
    if (token === generation) {
      select.removeAttribute('aria-busy')
    }
  }
}

function cycle(step) {
  select.selectedIndex = (select.selectedIndex + step + switches.length) % switches.length
  select.onchange()
}
$('#prev').onclick = () => cycle(-1)
$('#next').onclick = () => cycle(1)

let playback = 0
let sampling = false
function stopPreview() {
  sampling = false
  playback++
  release('preview', false)
  release('preview-shift', false)
  preview.classList.remove('playing')
  preview.setAttribute('aria-label', 'Play sample')
}

async function playSample() {
  sampling = true
  const token = ++playback
  try {
    preview.classList.add('playing')
    preview.setAttribute('aria-label', 'Stop sample')
    await playSequence(sound, () => playback === token, (code, phase) => {
      const source = code === 'ShiftRight' ? 'preview-shift' : 'preview'
      if (phase === 'down') press(code, source, false)
      else release(source, false)
    })
  } catch {
    if (playback === token) error()
  } finally {
    if (playback === token) stopPreview()
  }
}

preview.onclick = () => {
  if (preview.classList.contains('playing')) stopPreview()
  else void playSample()
}

for (const button of document.querySelectorAll('.snippet button')) {
  const code = button.previousElementSibling
  const feedback = button.nextElementSibling
  let reset
  button.onclick = async () => {
    clearTimeout(reset)
    try {
      await navigator.clipboard.writeText(code.textContent)
      feedback.textContent = 'Copied'
      button.classList.add('copied')
    } catch {
      window.getSelection().selectAllChildren(code)
      feedback.textContent = 'Code selected. Copy it manually.'
    }
    reset = setTimeout(() => {
      button.classList.remove('copied')
      feedback.textContent = ''
    }, 1600)
  }
}
sound.preload().catch(error)

detectInstallation()
