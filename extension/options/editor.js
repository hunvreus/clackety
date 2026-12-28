import { splitLayout, joinLayout } from '../src/layout-store.js'
import { updateSettings } from '../src/settings.js'
import { checkLayout } from '../../assets/layout.js'
import { keyLabel as keyName } from '../../assets/key-label.js'
import { carousel } from './carousel.js'
import { finish, order, model } from './switches.js'
import { clackety, switches } from '../../dist/index.js'
import { preferences, tuning as defaults } from '../src/rules.js'

const $ = id => document.getElementById(id)
const builtin = name => switches.includes(name)
const custom = layout => !!layout.imported || Object.keys(layout.overrides).length > 0
const limit = 8_500_000

export function createEditor({ keys, select, sound, stopPreview, applyMix }) {
  let layout = { base: select.value, overrides: {} }
  let version = 0
  let pending = false
  let unsaved = false
  let ownChange, reloadAfterSave = false
  let savedSamples
  const writeControls = ['import-layout', 'export-layout', 'prev', 'next',
    'switch', 'key-muted', 'key-volume', 'key-tone', 'upload-key', 'reset-key'].map($)
  function busy(value) {
    pending = value
    $('edit-panel').setAttribute('aria-busy', String(value))
    for (const control of writeControls) {
      // Keep arrow-key focus when the control itself initiated this edit.
      control.disabled = value && control !== document.activeElement
    }
    if (!value && reloadAfterSave) {
      queueMicrotask(() => {
        if (!reloadAfterSave || pending) return
        reloadAfterSave = false
        void start()
      })
    }
  }
  window.addEventListener('beforeunload', event => {
    if (pending || unsaved) {
      event.preventDefault()
      event.returnValue = true
    }
  })

  let feedback
  function message(text, temporary = false) {
    clearTimeout(feedback)
    $('edit-status').classList.toggle('temporary', temporary)
    $('edit-status').textContent = text
    document.querySelector('.pack-help').hidden = !!text
    if (temporary && text) feedback = setTimeout(() => message(''), 2700)
  }
  const selected = new Set()
  const past = [], future = []
  const palette = $('palette')
  const names = new Map([...select.options].map(option => [option.value, option.text]))
  const selectionName = () => selected.size === 1 ? keyName(selected.values().next().value) : selected.size + ' keys'
  let last
  let stroke
  let previewPlayer
  let previewToken = 0
  let importTile, shownVoice
  const syncCarousel = carousel(palette, $('earlier'), $('later'))
  function stopListening() {
    previewToken++
    const button = palette.querySelector('.listen.playing')
    if (button) {
      button.classList.remove('playing')
      button.setAttribute('aria-label', button.title)
    }
  }
  function pausePreviews() {
    stopListening()
    previewPlayer?.suspend()
  }
  let tuning
  function syncMix(settings) {
    tuning = { ...settings, mix: { ...defaults, ...settings.mix } }
    $('volume').value = Math.round(settings.volume * 100)
    $('stereo').checked = settings.stereo
    applyMix(tuning)
  }
  async function listen(voice) {
    const playing = palette.querySelector('[data-voice="' + voice + '"] .listen')
    const stopping = playing?.classList.contains('playing')
    stopListening()
    if (stopping) return
    const token = previewToken
    playing?.classList.add('playing')
    playing?.setAttribute('aria-label', 'Stop preview of ' + names.get(voice))
    stopPreview()
    const pack = voice === 'imported' ? { base: voice, imported: layout.imported, overrides: {} } : voice
    previewPlayer ??= clackety({ switch: pack, autoResume: true })
    previewPlayer.resume()
    previewPlayer.setVolume($('volume').valueAsNumber / 100)
    if (tuning) previewPlayer.setMix(tuning.mix ?? {})
    previewPlayer.setStereo($('stereo').checked ? tuning?.width ?? 0.6 : 0)
    try {
      await previewPlayer.setSwitch(pack)
      for (const code of ['KeyA', 'KeyS', 'Space']) {
        if (token !== previewToken) return
        await previewPlayer.play(code)
        await new Promise(resolve => setTimeout(resolve, 86))
        if (token !== previewToken) return
        await previewPlayer.play(code, 'up')
        await new Promise(resolve => setTimeout(resolve, 56))
      }
    } catch { if (token === previewToken) message('Could not preview this switch.') }
    finally { if (token === previewToken) stopListening() }
  }

  function tile(id) {
    const card = $('tile').content.firstElementChild.cloneNode(true)
    const name = names.get(id)
    const [stem, shell] = finish(id)
    card.dataset.voice = id
    card.style.setProperty('--stem', stem)
    card.style.setProperty('--shell', shell)
    card.querySelector('.model').innerHTML = model
    const split = id === 'imported' ? ['Imported', name] :
      name.match(/^(Cherry MX|Gateron|Everglide|Kailh|Topre|Drop|Durock|Alps|NovelKeys|NuPhy|LEOBOG|IBM) (.+)$/)?.slice(1) ?? ['Clackety', name.split(' · ')[0]]
    card.querySelector('small').textContent = id === 'type-joy' ? 'WebDevCody' : id === 'topre' ? 'Keyboard' : split[0]
    card.querySelector('b').textContent = split[1]
    const pick = card.querySelector('.switch-pick')
    pick.setAttribute('aria-label', name)
    pick.title = name
    pick.onclick = () => {
      if (pending) return
      if (selected.size) update({ voice: id === layout.base ? undefined : id, audio: undefined, muted: false })
      else if (id === layout.base) void listen(id)
      else void change({ ...layout, base: id, name: undefined }, { preview: 'KeyA' })
    }
    const play = card.querySelector('.listen')
    play.setAttribute('aria-label', 'Preview ' + name)
    play.title = 'Preview ' + name
    play.onclick = () => void listen(id)
    if (id === 'imported') {
      const remove = document.createElement('button')
      remove.className = 'remove-pack'
      remove.setAttribute('aria-label', 'Remove imported keyboard')
      remove.title = 'Remove imported keyboard'
      remove.textContent = '×'
      remove.onclick = removeImported
      card.append(remove)
    }
    return card
  }
  function renderKeys() {
    for (const [code, button] of keys) {
      const edit = layout.overrides[code]
      const voice = edit?.voice
      const tint = voice ? finish(voice)[0] : edit?.audio ? '#73a56d' : ''
      button.style.setProperty('--tint', tint)
      button.classList.toggle('tinted', !!tint)
      button.classList.toggle('silent', !!edit?.muted)
      button.classList.toggle('modified', !!edit)
      button.classList.toggle('editing', selected.has(code))
      button.title = keyName(code) + ' · ' + (edit?.muted ? 'Muted' : edit?.audio ? 'Uploaded clip' : names.get(voice ?? layout.base))
      button.setAttribute('aria-pressed', String(selected.has(code)))
    }
  }
  function render() {
    if (importTile !== layout.imported) {
      select.querySelector('[value="imported"]')?.remove()
      palette.querySelector('[data-voice="imported"]')?.remove()
      importTile = layout.imported
      if (importTile) {
        names.set('imported', importTile.name)
        select.add(new Option(importTile.name, 'imported'))
        palette.prepend(tile('imported'))
        palette.scrollLeft = 0
      }
    }
    select.value = layout.base
    renderKeys()
    if (!palette.querySelector('.tile:not([data-voice=imported])')) {
      for (const id of order) if (names.has(id)) palette.append(tile(id))
    }
    syncCarousel()
    $('reset-keys').disabled = !Object.keys(layout.overrides).length
    $('undo').disabled = !past.length
    $('redo').disabled = !future.length
    $('selection').hidden = !selected.size
    $('clear-selection').hidden = !selected.size
    document.querySelector('[data-group="row"]').hidden = !selected.size || !last || !selected.has(last)
    $('selection-label').textContent = selected.size ? selectionName() : 'Switches'
    $('reset-key').hidden = ![...selected].some(code => layout.overrides[code])
    const assigned = new Set([...selected].map(code => {
      const edit = layout.overrides[code]
      return edit?.audio ? 'Uploaded clip' : edit?.voice ?? layout.base
    }))
    const voice = selected.size ? (assigned.size === 1 ? [...assigned][0] : null) : layout.base
    for (const card of palette.children) {
      const id = card.dataset.voice
      card.querySelector('.switch-pick').setAttribute('aria-pressed', String(id === voice))
      card.classList.toggle('base', selected.size > 0 && layout.base === id && id !== 'imported')
    }
    if (shownVoice !== voice) {
      shownVoice = voice
      // Move this strip only. scrollIntoView would move the keyboard too.
      const card = palette.querySelector('[aria-pressed="true"]')?.closest('.tile')
      if (card) {
        const bounds = palette.getBoundingClientRect(), item = card.getBoundingClientRect()
        if (item.left < bounds.left || item.right > bounds.right) {
          const left = palette.scrollLeft + item.left - bounds.left - (bounds.width - item.width) / 2
          palette.scrollTo({ left, behavior: document.body.classList.contains('ready') ? 'auto' : 'instant' })
        }
      }
    }
    if (!selected.size) { showSettings(false); $('assignment').textContent = ''; return }
    $('assignment').textContent = voice ? names.get(voice) ?? voice : 'Mixed switches'
    const reset = $('reset-key')
    reset.title = selected.size === 1 ? 'Reset key' : 'Reset selected keys'
    reset.setAttribute('aria-label', reset.title)
    const edits = [...selected].map(code => layout.overrides[code] ?? {})
    const edit = edits[0]
    $('key-volume').value = Math.round((edit.volume ?? 1) * 100)
    $('key-tone').value = edit.tone ?? 0
    const mute = $('key-muted')
    const muted = edits.every(e => e.muted)
    const mixed = !muted && edits.some(e => e.muted)
    mute.setAttribute('aria-pressed', mixed ? 'mixed' : String(muted))
    mute.querySelector('span').textContent = muted ? 'Muted' : 'Mute'
    mute.title = (muted ? 'Unmute ' : 'Mute ') + (selected.size === 1 ? selectionName() : 'selected keys')
    $('upload-key').hidden = selected.size !== 1
    $('upload-key').querySelector('span').textContent = edit.audio ? 'Replace audio' : 'Add audio'
    levels(edits.some(e => (e.volume ?? 1) !== (edit.volume ?? 1)), edits.some(e => (e.tone ?? 0) !== (edit.tone ?? 0)))
  }
  function levels(mixedVolume, mixedTone) {
    $('gain-value').textContent = mixedVolume ? 'Mixed' : $('key-volume').value + '%'
    const tone = $('key-tone').valueAsNumber
    $('tone-value').textContent = mixedTone ? 'Mixed' : (tone > 0 ? '+' : '') + tone + (Math.abs(tone) === 1 ? ' semitone' : ' semitones')
    $('key-tone').setAttribute('aria-valuetext', $('tone-value').textContent)
    $('key-volume').setAttribute('aria-valuetext', $('gain-value').textContent)
    for (const range of [$('key-tone'), $('key-volume')]) {
      range.style.setProperty('--level', (range.valueAsNumber - Number(range.min)) / (range.max - range.min) * 100 + '%')
    }
  }
  async function save(snapshot) {
    const data = splitLayout(snapshot, savedSamples)
    await updateSettings(settings => {
      if (reloadAfterSave) return false
      const packId = data.samples?.id ?? null
      const changed = packId !== (settings.packId ?? null)
      settings.voice = snapshot.base
      settings.custom = custom(snapshot) ? crypto.randomUUID() : null
      settings.importName = snapshot.imported?.name ?? null
      settings.packId = packId
      ownChange = { voice: settings.voice, custom: settings.custom }
      const fields = { layout: settings.custom ? data.layout : null }
      if (changed) fields.samples = data.samples
      return fields
    })
    // The popup or another editor won the settings lock while we were loading.
    if (reloadAfterSave) return false
    savedSamples = data.samples
    return true
  }
  function selection(snapshot) {
    return custom(snapshot) ? snapshot : snapshot.base
  }
  async function change(next, { preview = false, persist = true, history = persist } = {}) {
    const token = ++version
    busy(true)
    stopListening()
    stopPreview()
    const progress = setTimeout(() => message('Loading…', true), 250)
    try {
      // Selection and level edits only reuse previously validated audio.
      if (next.imported !== layout.imported || !persist ||
          Object.entries(next.overrides).some(([key, edit]) => edit.audio && edit.audio !== layout.overrides[key]?.audio)) {
        if (keyboardFile(next).size > limit) throw Error('Keyboard too large. Keep the saved layout under 8.5 MB.')
        checkLayout(next, builtin)
      }
      await sound.setSwitch(selection(next))
      if (token !== version) return false
      if (history) {
        past.push(layout)
        if (past.length > 30) past.shift()
        // Keep at most one older pack when replacing multi-megabyte audio.
        if (next.imported !== layout.imported) past.splice(0, past.length - 1)
        future.length = 0
      }
      layout = next
      render()
      if (preview) {
        void sound.play(preview).catch(() => message('Could not preview this key.'))
        setTimeout(() => {
          if (token === version) void sound.play(preview, 'up').catch(() => {})
        }, 105)
      }
      if (persist) {
        try {
          if (!await save(next)) return false
          unsaved = false
        } catch {
          ownChange = undefined
          unsaved = !!custom(next)
          if (unsaved) message('Not saved. Export your keyboard to keep it.')
          else message('Could not save this keyboard in Chrome.')
          // The audible draft did change. History must follow that draft.
          return true
        }
      }
      if (token === version) message(persist ? 'Saved in Chrome' : '', true)
      return true
    } catch (error) {
      if (token !== version) return false
      // A bad clip can arrive before the initial preload has finished, when
      // the audio engine has no successfully decoded pack to fall back to.
      await sound.setSwitch(selection(layout)).catch(() => {})
      if (token !== version) return false
      render()
      message('Could not load this keyboard. ' + error.message)
      return false
    } finally {
      clearTimeout(progress)
      if (token === version) busy(false)
    }
  }
  function update(patch, codes = [...selected]) {
    if (!codes.length) return
    if (pending) return render()
    const overrides = { ...layout.overrides }
    for (const code of codes) {
      if (patch) {
        const edit = { ...overrides[code], ...patch }
        if (edit.volume === 1) delete edit.volume
        if (!edit.tone) delete edit.tone
        if (!edit.muted) delete edit.muted
        if (!edit.voice) delete edit.voice
        if (!edit.audio) delete edit.audio
        if (Object.keys(edit).length) { overrides[code] = edit; continue }
      }
      delete overrides[code]
    }
    return change({ ...layout, overrides }, { preview: codes[0] })
  }
  async function travel(from, to) {
    if (pending || !from.length) return
    const previous = layout
    if (await change(from.at(-1), { history: false })) {
      from.pop()
      to.push(previous)
      render()
    }
  }
  $('undo').onclick = () => travel(past, future)
  $('redo').onclick = () => travel(future, past)
  function showSettings(show) {
    $('inspector').hidden = !show
    $('tune').setAttribute('aria-expanded', String(show))
  }
  $('tune').onclick = () => showSettings($('inspector').hidden)
  function clearSelection() {
    selected.clear()
    render()
  }
  $('clear-selection').onclick = clearSelection
  $('groups').onclick = e => {
    const group = e.target.dataset.group
    if (!group || pending) return
    selected.clear()
    const tests = {
      all: () => true, letters: code => code.startsWith('Key'), digits: code => code.startsWith('Digit'),
      mods: code => /^(Shift|Alt|Control|Meta|CapsLock)/.test(code),
      arrows: code => code.startsWith('Arrow'),
      row: code => keys.get(code).parentElement === keys.get(last).parentElement,
    }
    for (const code of keys.keys()) if (tests[group](code)) selected.add(code)
    render()
  }
  function begin(code, event) {
    stopListening()
    if (pending || stroke) return
    const extend = event.shiftKey || event.ctrlKey || event.metaKey
    if (!extend) {
      for (const key of selected) keys.get(key).classList.remove('editing')
      selected.clear()
    }
    stroke = { id: event.pointerId, remove: selected.has(code), x: event.clientX, y: event.clientY }
    touch(code)
  }
  function touch(code) {
    if (!code) return
    last = code
    if (stroke.remove) selected.delete(code)
    else selected.add(code)
    // Only the crossed key changes while dragging. Avoid a full keyboard
    // render and forced reflow at every interpolation step.
    keys.get(code).classList.toggle('editing', !stroke.remove)
  }
  for (const [code, button] of keys) button.dataset.code = code
  $('keys').addEventListener('pointermove', e => {
    if (!stroke || e.pointerId !== stroke.id) return
    const dx = e.clientX - stroke.x, dy = e.clientY - stroke.y
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 10))
    const crossed = new Set()
    for (let i = 1; i <= steps; i++) {
      const el = document.elementFromPoint(stroke.x + dx * i / steps, stroke.y + dy * i / steps)
      const code = el?.closest('.key')?.dataset.code
      if (code && last !== code) crossed.add(code)
    }
    // Read hit targets as a batch before changing the key styles.
    for (const code of crossed) touch(code)
    stroke.x = e.clientX
    stroke.y = e.clientY
  })
  function cancelStroke() {
    if (!stroke) return
    stroke = null
    clearSelection()
  }
  function end(event) {
    if (!stroke || stroke.id !== event.pointerId) return
    if (event.type === 'pointercancel' || event.type === 'lostpointercapture') return cancelStroke()
    stroke = null
    render()
  }
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) void travel(future, past)
      else void travel(past, future)
    }
    if (e.key === 'Escape' && !e.defaultPrevented) {
      if (!$('inspector').hidden) {
        showSettings(false)
        $('tune').focus({ preventScroll: true })
      } else if (selected.size) {
        stroke = null
        if ($('selection').contains(document.activeElement)) keys.get(last)?.focus({ preventScroll: true })
        clearSelection()
      }
    }
  })
  $('import-layout').onclick = () => $('pack-file').click()
  $('reset-key').onclick = () => update(null)
  $('reset-keys').onclick = () => {
    if (!pending && confirm('Reset all individual keys to the base keyboard?')) void change({ ...layout, overrides: {} })
  }
  $('key-muted').onclick = () => update({ muted: $('key-muted').getAttribute('aria-pressed') !== 'true' })
  $('key-volume').oninput = () => levels(false, $('tone-value').textContent === 'Mixed')
  $('key-tone').oninput = () => levels($('gain-value').textContent === 'Mixed', false)
  $('key-volume').onchange = e => update({ volume: e.target.valueAsNumber / 100 })
  $('key-tone').onchange = e => update({ tone: e.target.valueAsNumber })
  $('upload-key').onclick = () => $('clip-file').click()
  async function importFile(file, clip = false) {
    if (!file || pending) return
    const code = [...selected][0]
    if (clip && selected.size !== 1) return message('Select one key or drop the audio directly on a key.')
    if (!file.size) return message('This file is empty. Choose another file.')
    busy(true)
    try {
      if (!clip && /\.(?:json|clackety)$/i.test(file.name)) {
        if (file.size > limit) throw Error('Choose a Clackety keyboard under 8.5 MB.')
        const next = JSON.parse(await file.text())
        checkLayout(next, builtin)
        if (custom(layout) && !confirm('Replace your current keyboard and key edits with this file?')) return
        return await change(next)
      }
      if (clip) {
        if (file.size > 1_000_000) throw Error('Choose a clip under 1 MB.')
        const available = limit - keyboardFile(layout).size + (layout.overrides[code]?.audio?.length ?? 0)
        if (4 * Math.ceil(file.size / 3) > available) throw Error('This clip would exceed the 8.5 MB keyboard limit. Use a smaller clip.')
      } else if (file.size > 8_000_000) throw Error('Choose a ZIP under 8 MB with up to 6 MB of uncompressed audio.')
      message('Reading ' + file.name + '…')
      const { readPack, encode } = await import('../../assets/import-pack.js')
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (clip) {
        busy(false)
        return await update({ audio: encode(bytes), voice: undefined, muted: false }, [code])
      }
      const imported = readPack(bytes)
      if (layout.imported && !confirm('Replace ' + layout.imported.name + ' and its key assignments?')) return message('Import cancelled.')
      const overrides = withoutImportedKeys()
      if (await change({ imported, overrides, base: 'imported' }) && !unsaved) {
        message(imported.name + ' is now your keyboard in Chrome.', true)
      }
    } catch (error) {
      message('Import failed. ' + error.message)
    } finally { busy(false) }
  }
  for (const id of ['pack-file', 'clip-file']) $(id).onchange = e => {
    void importFile(e.target.files[0], id === 'clip-file')
    e.target.value = ''
  }
  document.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() })
  document.addEventListener('drop', e => {
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    if (pending) return
    if (e.dataTransfer.files.length !== 1) return message('Drop one file at a time.')
    const file = e.dataTransfer.files[0]
    const clip = file.type.startsWith('audio/') || /\.(?:wav|flac|mp3|ogg|m4a|aac|aiff?)$/i.test(file.name)
    const code = e.target.closest('.key')?.dataset.code
    if (clip && keys.has(code)) {
      selected.clear()
      selected.add(code)
      last = code
      render()
    }
    void importFile(file, clip)
  })
  function withoutImportedKeys() {
    return Object.fromEntries(Object.entries(layout.overrides).filter(([, edit]) => edit.voice !== 'imported'))
  }
  function removeImported() {
    if (pending || !confirm('Remove this imported keyboard and restore keys that use it?')) return
    const overrides = withoutImportedKeys()
    void change({ base: builtin(layout.base) ? layout.base : 'novelkeys-cream', overrides })
  }
  function keyboardFile(snapshot) {
    const name = snapshot.name || (snapshot.base === 'imported' ? snapshot.imported?.name : names.get(snapshot.base))
    return new Blob([JSON.stringify({ ...snapshot, name })], { type: 'application/octet-stream' })
  }
  function download() {
    const file = keyboardFile(layout)
    if (file.size > limit) return message('Reduce the keyboard to 8.5 MB before exporting.')
    const link = document.createElement('a')
    const name = layout.name || names.get(layout.base) || layout.base
    link.download = 'Clackety - ' + name.replace(/[^a-zA-Z0-9 ._-]/g, '_') + '.clackety'
    link.href = URL.createObjectURL(file)
    link.click()
    unsaved = false
    message('Open this file in Clackety for Mac or import it here.', true)
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  $('export-layout').onclick = () => download()
  async function start() {
    past.length = future.length = 0
    render()
    const token = version
    busy(true)
    try {
      const stored = await chrome.storage.local.get(['settings', 'layout', 'samples'])
      const settings = preferences(stored.settings)
      syncMix(settings)
      savedSamples = stored.samples
      const saved = settings.custom && joinLayout(stored.layout, savedSamples)
      const initial = { overrides: {}, ...saved, base: settings.voice }
      if (!builtin(initial.base) && initial.base !== 'imported') initial.base = 'novelkeys-cream'
      await change(initial, { persist: false })
    } catch { message('Could not restore your keyboard. Import a saved copy to recover it.') }
    finally { if (token === version) busy(false) }
  }
  // A popup switch change or another editor's save invalidates this draft.
  chrome.storage.local.onChanged.addListener(({ settings }) => {
    if (!settings) return
    const { oldValue, newValue } = settings
    syncMix(preferences(newValue))
    if (oldValue?.custom === newValue?.custom && oldValue?.voice === newValue?.voice) return
    const own = ownChange && ownChange.voice === newValue?.voice && ownChange.custom === newValue?.custom
    ownChange = undefined
    if (own) return
    if (pending) reloadAfterSave = true
    else void start()
  })
  return {
    start,
    get busy() { return pending },
    begin, end, cancelStroke, stopListening, pausePreviews,
    switchBase(base) {
      if (pending) { select.value = layout.base; return false }
      return change({ ...layout, base, name: undefined })
    },
  }
}
