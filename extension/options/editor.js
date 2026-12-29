import { bindGainSliders, canAutoplay } from '../src/preview.js'
import { rows } from '../../assets/key-rows.js'
import { editKeys, originalPack } from './key-sources.js'
import { keyLabel } from '../../assets/key-label.js'
import { checkLayout } from '../../assets/layout.js'
import { clackety, switches } from '../../dist/index.js'
import { board, imports, readKeyboard } from '../src/layout-store.js'
import { preferences, applyAudio } from '../src/rules.js'
import { updateSettings } from '../src/settings.js'
import { addKeyboard, keyboardFile, limit, storeKeyboard } from './keyboard-files.js'

const template = document.getElementById('edit-panel')
const legends = { Escape: 'esc', Tab: '⇥', CapsLock: '⇪', ShiftLeft: '⇧', ShiftRight: '⇧',
  AltLeft: '⌥', ControlLeft: '⌃', Space: 'space' }
const groups = {
  Letters: /^Key/, Numbers: /^Digit/, Modifiers: /^(Shift|Alt|Control|Meta|CapsLock)/,
  Arrows: /^Arrow/, 'All visible keys': /.*/,
}
const extra = ['ControlRight', 'AltRight', 'Backquote', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown',
  ...Array.from({ length: 20 }, (_, i) => 'F' + (i + 1)),
  ...'0123456789'.split('').map(n => 'Numpad' + n), 'NumpadEnter', 'NumpadAdd', 'NumpadSubtract',
  'NumpadMultiply', 'NumpadDivide', 'NumpadDecimal', 'NumLock']

export async function openEditor() {
  if (!template.isConnected) return
  const dialog = template.cloneNode(true)
  const $ = id => dialog.querySelector('#' + id)
  const settings = preferences((await chrome.storage.local.get('settings')).settings)
  const saved = await readKeyboard(settings)
  const initial = saved?.layout ?? { overrides: {}, base: settings.voice }
  let layout = initial
  bindGainSliders(dialog)
  checkLayout(layout, id => switches.includes(id))
  const names = new Map([...document.getElementById('voice').options].map(option => [option.value, option.text]))
  const title = board(settings)?.name ?? names.get(settings.voice)
  const baseName = layout.base === 'imported' ? layout.imported.name : names.get(layout.base)
  const packs = imports(settings).filter(({ id }) => id !== settings.voice && (board(settings, id).zip || id === 'imported'))
  $('board-name').textContent = title
  const player = clackety({ switch: layout, autoResume: true })
  let playback
  function applySettings(next) {
    playback = preferences(next)
    applyAudio(player, { ...playback, mix: { ...playback.mix, mouse: false } })
  }
  function syncAudio({ settings: change }) {
    if (change) applySettings(change.newValue)
  }
  applySettings(settings)
  const grid = $('keys')
  const menu = $('groups')
  const sound = $('key-sound')
  const keys = new Map()
  for (const row of rows) {
    const line = document.createElement('div')
    for (const [code, label, width = 1] of row) {
      const button = document.createElement('button')
      button.className = 'key'
      button.dataset.code = code
      button.textContent = legends[code] ?? label
      button.title = keyLabel(code)
      button.setAttribute('aria-label', button.title)
      button.style.flex = width
      keys.set(code, button)
      line.append(button)
    }
    grid.append(line)
  }

  function choices(name, options) {
    if (!options.length) return
    const group = document.createElement('optgroup')
    group.label = name
    for (const [label, value] of options) group.append(new Option(label, value))
    menu.append(group)
  }

  const past = [], future = []
  let listedKeys
  const status = $('edit-status')
  const gain = $('key-volume'), tone = $('key-tone'), mute = $('key-muted')
  let selected = new Set([Object.keys(layout.overrides).sort()[0] ?? 'Space'])
  let busy = false, saving = false, generation = 0
  const first = () => selected.values().next().value

  function level(input, output, mixed, suffix) {
    const n = input.valueAsNumber
    input.style.setProperty('--level', (n - input.min) / (input.max - input.min) * 100 + '%')
    const label = mixed ? 'Mixed' : n + suffix
    input.setAttribute('aria-valuetext', label)
    $(output).textContent = label
  }
  function render() {
    const overrides = layout.overrides
    const edits = [...selected].map(key => overrides[key] ?? {})
    const edit = edits[0]
    const single = selected.size === 1
    const name = single ? keyLabel(first()) : selected.size + ' keys'
    for (const [code, button] of keys) {
      button.classList.toggle('changed', !!overrides[code])
      button.setAttribute('aria-pressed', String(selected.has(code)))
      button.tabIndex = code === (keys.has(first()) ? first() : 'Space') ? 0 : -1
    }
    const changed = Object.keys(overrides)
    const signature = changed.join(',')
    if (signature !== listedKeys) {
      listedKeys = signature
      menu.replaceChildren(new Option('All Keys', ''))
      menu.options[0].hidden = true
      if (changed.length) choices('Changed keys', [['All changed keys', 'changed'], ...changed.map(key => [keyLabel(key), key])])
      choices('Select group', Object.keys(groups).map(name => [name, name]))
      choices('Other keys', extra.map(key => [keyLabel(key), key]))
    }
    if (document.activeElement !== menu) menu.value = ''
    $('selection-label').textContent = name
    $('play-key').title = 'Preview ' + keyLabel(first())
    $('play-key').setAttribute('aria-label', $('play-key').title)
    mute.setAttribute('aria-label', 'Mute ' + name)
    $('play-key').disabled = !!edit.muted || edit.volume === 0
    $('reset-key').hidden = ![...selected].some(key => overrides[key])
    $('reset-key').textContent = single ? 'Reset Key' : 'Reset Keys'
    $('undo').hidden = !past.length
    $('redo').hidden = !future.length
    mute.checked = edits.every(item => item.muted)
    mute.indeterminate = !mute.checked && edits.some(item => item.muted)
    gain.disabled = tone.disabled = sound.disabled = mute.checked
    const voice = code => {
      const item = overrides[code]
      if (item?.audio) return 'clip'
      const name = layout.keySources?.names[code]
      if (name || (item?.voice === 'imported' && layout.base !== 'imported')) {
        const pack = packs.find(pack => pack.name === (name ?? layout.imported.name))
        return pack ? 'pack:' + pack.id : 'embedded:' + (name ?? layout.imported.name)
      }
      return item?.voice === layout.base ? '' : item?.voice ?? ''
    }
    const value = voice(first())
    const mixed = [...selected].some(code => voice(code) !== value)
    sound.replaceChildren(new Option('Default (' + baseName + ')', ''))
    if (mixed) sound.add(new Option('Mixed', 'mixed'))
    else if (edit.audio) sound.add(new Option('Custom audio', 'clip'))
    else if (value.startsWith('embedded:')) sound.add(new Option(value.slice(9), value))
    for (const id of switches) if (id !== layout.base) sound.add(new Option(names.get(id), id))
    for (const { id, name } of packs) sound.add(new Option(name, 'pack:' + id))
    if (single) sound.add(new Option(edit.audio ? 'Replace audio…' : 'Add audio…', 'upload'))
    sound.value = mixed ? 'mixed' : value
    gain.value = Math.round((edit.volume ?? 1) * 100)
    tone.value = edit.tone ?? 0
    level(gain, 'gain-value', edits.some(e => (e.volume ?? 1) !== (edit.volume ?? 1)), '%')
    level(tone, 'tone-value', edits.some(e => (e.tone ?? 0) !== (edit.tone ?? 0)), Math.abs(tone.value) === 1 ? ' semitone' : ' semitones')
  }

  async function preview() {
    const code = first(), token = ++generation
    if ($('play-key').disabled) return
    try {
      await player.play(code, 'down', Infinity, { shiftKey: true })
      await new Promise(resolve => setTimeout(resolve, 85))
      if (token === generation) await player.play(code, 'up')
    } catch { if (dialog.open) status.textContent = 'Could not preview this key.' }
  }
  function choose(codes, audition = true) {
    if (busy || !codes.size) return
    selected = codes
    render()
    if (audition && canAutoplay(playback)) void preview()
  }
  function lock(value) {
    busy = value
    dialog.setAttribute('aria-busy', String(value))
    $('done').disabled = $('save-copy').disabled = value
  }
  // Keep the focused control in the tab order while a recording decodes.
  for (const type of ['keydown', 'pointerdown', 'click']) {
    dialog.addEventListener(type, event => {
      if (!busy || event.target === $('cancel') || ['Escape', 'Tab'].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
    }, true)
  }
  // History contains immutable drafts. Only Done writes to extension storage.
  async function change(next, from, to = past) {
    if (busy || !dialog.open) return
    lock(true)
    status.textContent = ''
    try {
      if (Object.keys(next.overrides).length > 256) throw Error('Choose at most 256 keys.')
      await player.setSwitch(next)
      if (!dialog.open) return
      to.push({ layout, selected })
      if (to.length > 30) to.shift()
      if (from) selected = from.pop().selected
      else future.length = 0
      layout = next
      render()
      if (canAutoplay(playback)) void preview()
    } catch (error) {
      if (!dialog.open) return
      await player.setSwitch(layout).catch(() => {})
      render()
      status.textContent = 'Could not apply this sound. ' + error.message
    } finally { lock(false) }
  }
  function update(patch, source) {
    return change(editKeys(layout, selected, patch, source))
  }
  async function upload(file) {
    if (!file || busy || selected.size !== 1) return
    lock(true)
    try {
      if (!file.size || file.size > 1_000_000) throw Error('Choose an audio clip under 1 MB.')
      const { encode } = await import('../../assets/import-pack.js')
      const audio = encode(new Uint8Array(await file.arrayBuffer()))
      if (!dialog.open) return
      lock(false)
      await update({ audio, voice: undefined, muted: false })
    } catch (error) { status.textContent = error.message }
    finally { lock(false) }
  }
  $('clip-file').onchange = event => {
    void upload(event.target.files[0])
    event.target.value = ''
  }
  sound.onchange = async () => {
    const voice = sound.value
    if (voice === 'upload') { render(); $('clip-file').click() }
    else if (voice.startsWith('pack:')) {
      lock(true)
      try {
        const pack = await readKeyboard({ ...settings, voice: voice.slice(5) })
        if (!pack?.layout.imported) throw Error('This keyboard is no longer available.')
        lock(false)
        const source = originalPack(pack.layout)
        await update({ voice: 'imported', audio: undefined }, { ...source, name: board(settings, voice.slice(5)).name })
      } catch (error) { render(); status.textContent = error.message }
      finally { lock(false) }
    } else if (voice !== 'mixed' && voice !== 'clip' && !voice.startsWith('embedded:')) void update({ voice, audio: undefined })
  }
  gain.oninput = () => level(gain, 'gain-value', false, '%')
  tone.oninput = () => level(tone, 'tone-value', false, Math.abs(tone.value) === 1 ? ' semitone' : ' semitones')
  gain.onchange = () => update({ volume: gain.valueAsNumber / 100 })
  tone.onchange = () => update({ tone: tone.valueAsNumber })
  mute.onchange = () => update({ muted: mute.checked })
  $('reset-key').onclick = () => update(null)
  $('play-key').onclick = preview
  $('undo').onclick = () => change(past.at(-1).layout, past, future)
  $('redo').onclick = () => change(future.at(-1).layout, future, past)
  menu.onblur = () => { menu.value = '' }
  menu.onchange = () => {
    if (!menu.value) return
    if (menu.value === 'changed') return choose(new Set(Object.keys(layout.overrides)))
    const group = groups[menu.value]
    choose(new Set(group ? [...keys.keys()].filter(key => group.test(key)) : [menu.value]))
  }

  let drag
  grid.onpointerdown = event => {
    const code = event.target.dataset.code
    if (!code || event.button !== 0) return
    event.preventDefault()
    dialog.focus({ preventScroll: true })
    const codes = event.shiftKey || event.metaKey || event.ctrlKey ? new Set(selected) : new Set()
    drag = { pointer: event.pointerId, remove: codes.has(code) }
    if (drag.remove) codes.delete(code)
    else codes.add(code)
    grid.setPointerCapture(event.pointerId)
    choose(codes)
  }
  grid.onpointermove = event => {
    if (drag?.pointer !== event.pointerId) return
    const code = document.elementFromPoint(event.clientX, event.clientY)?.dataset.code
    if (!keys.has(code) || selected.has(code) !== drag.remove) return
    const codes = new Set(selected)
    if (drag.remove) codes.delete(code)
    else codes.add(code)
    choose(codes, false)
  }
  grid.onlostpointercapture = () => { drag = null }
  grid.onclick = event => {
    if (!event.detail && event.target.dataset.code) choose(new Set([event.target.dataset.code]))
  }
  grid.ondragover = event => event.preventDefault()
  grid.ondrop = event => {
    event.preventDefault()
    if (!busy && event.target.dataset.code) {
      choose(new Set([event.target.dataset.code]), false)
      void upload(event.dataTransfer.files[0])
    }
  }
  dialog.onkeydown = event => {
    if (event.isComposing || busy) return
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault()
      const button = $(event.shiftKey ? 'redo' : 'undo')
      if (!button.hidden) button.click()
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.target.tagName === 'SELECT') return
    if (event.key === 'Enter' && event.target.tagName !== 'BUTTON') {
      event.preventDefault()
      $('done').click()
    } else if (event.target !== dialog && !event.target.dataset.code) {
      return
    } else if (event.target.dataset.code && event.key.startsWith('Arrow')) {
      event.preventDefault()
      const current = event.target
      const row = current.parentElement
      const horizontal = event.key === 'ArrowLeft' ? current.previousElementSibling : current.nextElementSibling
      const adjacent = event.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling
      const index = [...row.children].indexOf(current)
      const target = ['ArrowUp','ArrowDown'].includes(event.key) ? adjacent?.children[Math.min(index, adjacent.children.length - 1)] : horizontal
      if (target) {
        const codes = event.shiftKey ? new Set(selected) : new Set()
        codes.add(target.dataset.code)
        choose(codes)
        target.focus()
      }
    } else if (!event.repeat && (keys.has(event.code) || extra.includes(event.code)) &&
      !/^(Escape|Tab|Enter|NumpadEnter|Arrow|Shift|Control|Meta|Alt)/.test(event.code) &&
      !(event.code === 'Space' && event.target !== dialog)) {
      event.preventDefault()
      choose(new Set([event.code]))
    }
  }
  function discard() {
    return !saving && (layout === initial || confirm('Discard your unsaved key changes?'))
  }
  $('cancel').onclick = () => { if (discard()) dialog.close() }
  dialog.oncancel = event => { if (!discard()) event.preventDefault() }
  function beforeUnload(event) {
    if (layout !== initial) { event.preventDefault(); event.returnValue = true }
  }
  async function save(copy) {
    if (busy) return
    if (layout === initial) return dialog.close()
    saving = true
    lock(true)
    $('cancel').disabled = true
    try {
      checkLayout(layout, id => switches.includes(id))
      if (keyboardFile(layout, title).size > limit) throw Error('Keep the keyboard under 8.5 MB.')
      await updateSettings(current => {
        if (copy) return addKeyboard(current, { ...layout, name: title.slice(0, 70) + ' copy' })
        if (board(current, settings.voice)?.revision !== saved?.revision) $('save-copy').hidden = false
        return storeKeyboard(current, settings, layout, saved?.samples)
      })
      dialog.close()
    } catch (error) { status.textContent = error.message }
    finally { saving = false; lock(false); $('cancel').disabled = false }
  }
  $('done').onclick = () => save(false)
  $('save-copy').onclick = () => save(true)
  dialog.onclose = () => {
    generation++
    chrome.storage.local.onChanged.removeListener(syncAudio)
    window.removeEventListener('beforeunload', beforeUnload)
    void player.destroy()
    dialog.replaceWith(template)
  }
  render()
  template.replaceWith(dialog)
  chrome.storage.local.onChanged.addListener(syncAudio)
  window.addEventListener('beforeunload', beforeUnload)
  dialog.showModal()
  dialog.focus()
}
