import { rows } from './key-rows.js'
import { keyLabel } from './key-label.js'
import mark from './mark.svg?raw'
import { playSequence } from './sample.js'
import { clackety } from '../dist/index.js'

const $ = selector => document.querySelector(selector)

export function mountKeyboard({ loadMix, saveMix, onSwitch }) {
  const select = $('#switch')
  const preview = $('#preview')
  const status = $('.controls output')
  const current = select.querySelector('option[selected]')?.value ?? select.value
  const volume = $('#volume')
  const stereo = $('#stereo')
  const percent = $('#percent')
  const speaker = $('#speaker')
  const panel = $('#volume-panel')
  const volumeControl = $('.volume-control')

  function showVolume(open) {
    speaker.setAttribute('aria-expanded', String(open))
    panel.inert = !open
    if (open) {
      const room = window.innerHeight - speaker.getBoundingClientRect().bottom
      const rect = speaker.getBoundingClientRect()
      panel.classList.toggle('above', room < panel.offsetHeight + 16 && rect.top > panel.offsetHeight + 16)
    }
    if (open) volume.focus({ preventScroll: true })
  }
  speaker.onclick = () => showVolume(panel.inert)
  function dismissVolume(event) {
    if (!panel.inert && !volumeControl.contains(event.target)) showVolume(false)
  }
  document.addEventListener('pointerdown', dismissVolume)
  document.addEventListener('focusin', dismissVolume)

  loadMix?.(volume, stereo)
  const sound = clackety({ switch: current, autoResume: true })
  const width = 0.6
  function applyMix() {
    percent.textContent = volume.value + '%'
    volume.style.setProperty('--level', volume.valueAsNumber / Number(volume.max) * 100 + '%')
    volume.setAttribute('aria-valuetext', percent.textContent)
    speaker.classList.toggle('muted', volume.valueAsNumber === 0)
    speaker.setAttribute('aria-label', 'Volume ' + percent.textContent + (stereo.checked ? ', stereo' : ', mono'))
    sound.setVolume(volume.valueAsNumber / 100)
    sound.setStereo(stereo.checked ? width : 0)
  }
  applyMix()
  volume.oninput = () => applyMix()
  volume.onchange = stereo.onchange = ({ target }) => {
    applyMix()
    Promise.resolve(saveMix(target, volume.valueAsNumber / 100, stereo.checked))
      .catch(() => { status.textContent = 'Could not save the audio settings.' })
  }
  const keys = new Map()
  const held = new Map()
  const started = new Map()
  const returning = new Map()
  const paths = {
    Enter: mark.match(/id="return" d="([^"]+)"/)[1],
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
  let active = current

  function error() {
    status.textContent = 'Audio unavailable. Try another switch or reload the page.'
  }

  function press(code, source, audible = true, modifiers) {
    if (source !== 'preview' && source !== 'preview-shift') {
      if (sampling) stopPreview()
    }
    const button = keys.get(code)
    if (!button || held.has(source)) return
    held.set(source, code)
    clearTimeout(returning.get(code))
    started.set(code, performance.now())
    button.classList.add('pressed')
    if (audible) sound.play(code, 'down', 150, modifiers).catch(error)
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
    if (audible) sound.play(code, 'up', 150).catch(error)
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
      button.setAttribute('aria-label', keyLabel(code))
      if (code === 'KeyF' || code === 'KeyJ') button.dataset.home = ''
      button.append(keycap(code, legend))
      keys.set(code, button)
      button.onpointerdown = (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        button.setPointerCapture(event.pointerId)
        // A touch on the public keyboard might be the start of a scroll.
        if (event.pointerType !== 'touch') press(code, event.pointerId, true, event)
      }
      button.onpointerup =
        button.onpointercancel =
        button.onlostpointercapture =
          (event) => {
            if (event.type === 'pointerup' && event.pointerType === 'touch' && !held.has(event.pointerId)) {
              press(code, button, true, event)
              setTimeout(() => release(button), 95)
            }
            release(event.pointerId)
          }
      button.onclick = (event) => {
        if (event.detail) return
        press(code, button, true, event)
        setTimeout(() => release(button), 95)
      }
      line.append(button)
    }
    $('#keys').append(line)
  }

  document.addEventListener('keydown', (event) => {
    if (event.isComposing) return
    if (!panel.inert && event.key === 'Escape') {
      event.preventDefault()
      showVolume(false)
      speaker.focus()
      return
    }
    // Track modifier keys independently, regardless of which one was pressed first.
    if (/^(Meta|Control|Alt|Shift)(Left|Right)$/.test(event.code)) {
      if (!event.repeat) press(event.code, event.code, true, event)
      return
    }
    if (event.target.matches('select')) return
    if (event.target.matches('input') && !/^(Key|Digit)/.test(event.code)) return
    if (event.target.closest('button,a') && ['Space', 'Enter'].includes(event.code)) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.code === 'Space') event.preventDefault()
    if (event.repeat) return
    press(event.code, event.code, true, event)
  })
  document.addEventListener('keyup', (event) => release(event.code))
  // Release the audio output when focus moves to another app.
  let park
  function leavePage() {
    stopPreview()
    clearTimeout(park)
    // Allow a short release to finish when focus moves to another pane.
    if (document.hidden) sound.suspend()
    else park = setTimeout(() => sound.suspend(), 180)
  }
  function wakeAudio() {
    if (document.hidden) return
    clearTimeout(park)
    if (navigator.userActivation?.hasBeenActive !== false) sound.resume()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) leavePage()
    else wakeAudio()
  })
  document.addEventListener('resume', wakeAudio)
  window.addEventListener('focus', wakeAudio)
  window.addEventListener('pointerdown', wakeAudio, { capture: true })
  window.addEventListener('keydown', wakeAudio, { capture: true })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) wakeAudio()
  })
  window.addEventListener('blur', () => {
    leavePage()
    held.clear()
    for (const timer of returning.values()) clearTimeout(timer)
    returning.clear()
    for (const button of keys.values()) button.classList.remove('pressed')
  })
  // Keep native keyboard navigation, but let typing resume after a pointer selection.
  document.addEventListener('click', event => {
    if (!event.detail) return
    const button = event.target.closest('.tester button, .mast button')
    if (button === document.activeElement) button?.blur()
  })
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
      await sound.setSwitch(next)
      if (token !== generation) return
      active = next
      onSwitch?.(next)
      void playSample()
    } catch {
      if (token !== generation) return
      select.value = active
      error()
    } finally {
      if (token === generation) {
        select.removeAttribute('aria-busy')
      }
    }
  }

  function cycle(step) {
    select.selectedIndex = (select.selectedIndex + step + select.options.length) % select.options.length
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

  sound.preload().catch(error)
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('ready')))
}
