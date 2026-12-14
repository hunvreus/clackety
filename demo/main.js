import { clackety, switches } from '../dist/index.js'

const $ = (selector) => document.querySelector(selector)
const field = $('textarea')
const board = $('.board')
const select = $('select')
const volume = $('input')
const preview = $('#preview')
const status = $('output')
const sound = clackety({ volume: 0.55, stereo: 0.6 })
const keys = new Map()
const held = new Map()
const started = new Map()
const returning = new Map()
const paths = {
  Enter: 'M17 4v8H3m5-5-5 5 5 5',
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
let shift = false
let caps = false
let lastVolume = 55
let current = 'novelkeys-cream'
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

function press(code, source) {
  const button = keys.get(code)
  if (!button || held.has(source)) return
  held.set(source, code)
  clearTimeout(returning.get(code))
  started.set(code, performance.now())
  button.classList.add('pressed')
  board.classList.add('lit')
  sound.play(code).catch(error)
}

function release(source) {
  const code = held.get(source)
  if (!code) return
  held.delete(source)
  // Very short taps can begin and end inside a single paint.
  if (![...held.values()].includes(code)) {
    const delay = Math.max(0, 62 - (performance.now() - started.get(code)))
    returning.set(
      code,
      setTimeout(() => {
        keys.get(code).classList.remove('pressed')
        returning.delete(code)
      }, delay),
    )
  }
  board.classList.toggle('lit', held.size > 0)
  sound.play(code, 'up').catch(error)
}

function clear() {
  field.value = ''
  $('#clear').hidden = true
}

function edit(code, legend) {
  const start = field.selectionStart
  const end = field.selectionEnd
  const insert = (text) => field.setRangeText(text, start, end, 'end')
  if (code.startsWith('Shift')) {
    shift = !shift
    for (const id of ['ShiftLeft', 'ShiftRight']) keys.get(id).setAttribute('aria-pressed', shift)
  } else if (code === 'CapsLock') {
    caps = !caps
    keys.get(code).setAttribute('aria-pressed', caps)
  } else if (code === 'Escape') clear()
  else if (code === 'Backspace') {
    const previous = [...field.value.slice(0, start)].pop()
    field.setRangeText('', start === end ? start - (previous?.length ?? 0) : start, end, 'end')
  } else if (code.startsWith('Arrow')) {
    const pos = {
      ArrowLeft: start - 1,
      ArrowRight: end + 1,
      ArrowUp: 0,
      ArrowDown: field.value.length,
    }[code]
    field.setSelectionRange(Math.max(0, pos), Math.max(0, pos))
  } else if (code.startsWith('Key')) {
    insert(caps !== shift ? legend : legend.toLowerCase())
    if (shift) edit('ShiftLeft')
  } else if (code === 'Enter') insert('\n')
  else if (code === 'Space') insert(' ')
  else if (code === 'Tab') insert('\t')
  else if (!/^(Meta|Alt|Control)/.test(code)) insert(code === 'Minus' ? '-' : legend)
  field.scrollTop = field.scrollHeight
  field.oninput()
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
      edit(code, legend)
    }
    button.onpointerup =
      button.onpointercancel =
      button.onlostpointercapture =
        (event) => release(event.pointerId)
    button.onclick = (event) => {
      if (event.detail) return
      press(code, button)
      edit(code, legend)
      setTimeout(() => release(button), 95)
    }
    line.append(button)
  }
  $('#keys').append(line)
}

document.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (event.target.matches('select,input')) return
  if (event.target.closest('button,a') && ['Space', 'Enter'].includes(event.code)) return
  if (event.metaKey || event.ctrlKey || event.altKey) {
    if (/^(Meta|Control|Alt)/.test(event.code)) press(event.code, event.code)
    return
  }
  if (
    event.target !== field &&
    (event.key.length === 1 || ['Enter', 'Backspace'].includes(event.code))
  ) {
    field.focus({ preventScroll: true })
  }
  if (event.repeat) return
  press(event.code, event.code)
  if (event.code === 'Escape') clear()
})
document.addEventListener('keyup', (event) => release(event.code))
window.addEventListener('blur', () => {
  held.clear()
  for (const timer of returning.values()) clearTimeout(timer)
  returning.clear()
  for (const button of keys.values()) button.classList.remove('pressed')
  board.classList.remove('lit')
})
field.oninput = () => {
  $('#clear').hidden = !field.value
}
$('#clear').onclick = clear

for (const id of switches) {
  const name = id.replaceAll('-', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
  select.add(
    new Option(
      name.replace('Ibm', 'IBM').replace('Skcm', 'SKCM').replace('Novelkeys', 'NovelKeys'),
      id,
    ),
  )
}
// Keep native keyboard navigation, but let typing resume after a pointer selection.
let pointerSelection = false
select.onpointerdown = () => {
  pointerSelection = true
}
select.onkeydown = () => {
  pointerSelection = false
}
volume.onpointerup = () => volume.blur()
select.value = current
select.onchange = async () => {
  if (pointerSelection) select.blur()
  const next = select.value
  const token = ++generation
  status.textContent = ''
  $('.select').classList.add('busy')
  select.setAttribute('aria-busy', 'true')
  try {
    const loading = sound.setSwitch(next)
    const audition = sound.play('Enter')
    await Promise.all([loading, audition])
    if (token !== generation) return
    current = next
    $('#chosen').textContent = next
    status.textContent = ''
  } catch {
    if (token !== generation) return
    select.value = current
    sound.setSwitch(current).catch(error)
    error()
  } finally {
    if (token === generation) {
      $('.select').classList.remove('busy')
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

volume.oninput = () => {
  const value = volume.valueAsNumber
  volume.style.setProperty('--value', value + '%')
  $('#percent').textContent = value + '%'
  sound.setVolume(value / 100)
  if (value) lastVolume = value
  $('#mute').setAttribute('aria-label', value ? 'Mute sound' : 'Unmute sound')
  $('#waves').setAttribute('d', value ? 'M16 8q4 4 0 8m3-11q7 7 0 14' : 'M16 9l6 6m0-6-6 6')
}

$('#mute').onclick = () => {
  volume.value = volume.valueAsNumber ? 0 : lastVolume
  volume.oninput()
}
preview.onclick = async () => {
  preview.disabled = true
  preview.lastElementChild.textContent = 'Playing…'
  for (const letter of 'CLACKETY') {
    press('Key' + letter, 'preview')
    await new Promise((resolve) => setTimeout(resolve, 85))
    release('preview')
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
  preview.lastElementChild.textContent = 'Play sample'
  preview.disabled = false
}

for (const button of document.querySelectorAll('.snippet button')) {
  button.onclick = async () => {
    const code = button.previousElementSibling
    try {
      await navigator.clipboard.writeText(code.textContent)
      button.textContent = 'Copied'
    } catch {
      window.getSelection().selectAllChildren(code)
      button.textContent = 'Selected'
    }
    setTimeout(() => {
      button.textContent = 'Copy'
    }, 1800)
  }
}
sound.preload().catch(error)
