import { board, imports, readKeyboard, selectKeyboard } from './layout-store.js'
import { updateSettings } from './settings.js'
import { applyAudio, asleep } from './rules.js'

const $ = id => document.getElementById(id)

export function canAutoplay(settings, mouse = false) {
  const gain = mouse ? settings.mix?.mouseVolume : settings.mix?.keyboardVolume
  return !settings.paused && !asleep(settings) && settings.volume > 0 && gain !== 0
}

// Match the Mac audition for edited keyboards, including packs with just
// one playable key. Explicit mutes must never be bypassed by a preview.
export function previewKeys(layout, muteModifiers = false) {
  const keys = layout.imported?.keys ?? {}
  function playable(code) {
    const edit = layout.overrides[code]
    if (edit?.muted || edit?.volume === 0 || code === 'default') return false
    if (muteModifiers && /^(Shift|Control|Alt|Meta)(Left|Right)$|^CapsLock$/.test(code)) return false
    return edit?.audio || layout.base !== 'imported' ||
      (edit?.voice && edit.voice !== 'imported') ||
      keys[code] || (code === 'NumpadEnter' && keys.Enter) || keys.default
  }
  const preferred = ['KeyA', 'KeyS', 'Space', 'KeyK', 'Enter'].filter(playable)
  if (preferred.length) return preferred
  return [...new Set([...Object.keys(keys), ...Object.keys(layout.overrides)])].filter(playable).slice(0, 5)
}

export function bindGainSliders(root) {
  // The mark is unity gain. Preserve single-step keyboard adjustments.
  for (const slider of root.querySelectorAll('.gain input')) {
    let dragging = false
    slider.onpointerdown = () => { dragging = true }
    slider.onpointercancel = slider.onkeydown = () => { dragging = false }
    slider.addEventListener('change', () => {
      if (dragging && Math.abs(slider.valueAsNumber - 100) <= 2) {
        slider.value = 100
        slider.dispatchEvent(new Event('input'))
      }
      dragging = false
    })
  }
}

function updateImports(menu, packs) {
  menu.querySelector?.('optgroup')?.remove()
  if (packs.length) {
    const group = document.createElement('optgroup')
    group.label = 'Imported'
    for (const { id, name } of packs) group.append(new Option(name, id))
    menu.append(group)
  }
}

export function bindPreview(action, { autoplay = true } = {}) {
  let settings, sample, keyboard
  bindGainSliders(document)
  let previewId = 0, clickPreviews = 0, selectionId = 0

  function setPlaying(playing) {
    $('play').classList.toggle('playing', playing)
    $('play').setAttribute('aria-label', playing ? 'Stop preview' : 'Preview keyboard')
    $('play').title = playing ? 'Stop preview' : 'Preview keyboard'
  }
  function stop() {
    previewId++
    if ($('play').classList?.contains('playing')) setPlaying(false)
    void sample?.destroy()
    sample = undefined
    clickPreviews = 0
  }

  async function preview(enter = false) {
    const request = ++previewId
    const current = () => request === previewId
    setPlaying(!enter)
    $('status').textContent = ''
    try {
      const [{ clackety }, { playSequence }] = await Promise.all([
        import('./engine/index.js'),
        import('./sample.js'),
      ])
      if (!current()) return
      const loaded = await readKeyboard(settings, keyboard)
      if (!current() || loaded?.revision !== board(settings)?.revision) return
      keyboard = loaded
      const edit = keyboard?.layout.overrides.Enter
      if (enter && (edit?.muted || edit?.volume === 0)) {
        $('status').textContent = 'Enter is muted. Choose Customize Keys to turn its sound back on.'
        return
      }
      const selection = keyboard?.layout ?? settings.voice
      sample ??= clackety({ switch: selection, autoResume: true })
      updateAudio()
      const player = sample
      await player.setSwitch(selection)
      if (!current()) return
      if (enter) {
        await player.play('Enter', 'down', Infinity, { shiftKey: true })
        await new Promise(resolve => setTimeout(resolve, 75))
        if (current()) await player.play('Enter', 'up')
      } else if (keyboard) {
        const codes = previewKeys(keyboard.layout, settings.mix?.muteModifiers)
        if (!codes.length) $('status').textContent = 'No keys to preview. Check the key sounds and mute settings.'
        for (const code of codes) {
          if (!current()) break
          await player.play(code)
          await new Promise(resolve => setTimeout(resolve, 75))
          if (!current()) break
          await player.play(code, 'up')
          await new Promise(resolve => setTimeout(resolve, 40))
        }
      } else await playSequence(player, current)
    } catch {
      if (current()) $('status').textContent = 'Could not play this sound.'
    } finally {
      if (current()) setPlaying(false)
    }
  }

  if ($('test-return')) $('test-return').onclick = () => preview(true)
  $('play').onclick = () => $('play').classList.contains('playing') ? stop() : preview()
  $('voice').onchange = action(async () => {
    const voice = $('voice').value
    const id = ++selectionId
    stop()
    const next = await updateSettings(current => { selectKeyboard(current, voice) })
    if (id !== selectionId) return
    // Storage notifications may arrive after the write resolves.
    refresh(next)
    if (autoplay && !$('voice').closest('[hidden]') && canAutoplay(next)) void preview()
  })

  if ($('test-mouse')) $('test-mouse').onclick = action(async () => {
    const id = previewId
    const { clackety } = await import('./engine/index.js')
    if (id !== previewId) return
    const player = sample ??= clackety({ autoResume: true })
    applyAudio(player, settings)
    clickPreviews++
    player.setMix({ mouse: true })
    try {
      await player.preloadMouse()
      if (sample !== player) return
      await player.playMouse()
      await new Promise(resolve => setTimeout(resolve, 90))
      if (sample === player) await player.playMouse(0, 'up')
    } finally {
      if (sample === player) {
        clickPreviews--
        if (!clickPreviews) applyAudio(player, settings)
      }
    }
  })

  function updateAudio() {
    if (!sample) return
    applyAudio(sample, settings)
    if (clickPreviews) sample.setMix({ mouse: true })
  }

  let mouseList = '', keyboardList = ''
  function refresh(next) {
    if (settings && (settings.voice !== next.voice ||
        board(settings)?.revision !== board(next)?.revision ||
        settings.mix?.mouseSound !== next.mix?.mouseSound ||
        settings.paused !== next.paused || settings.sleepUntil !== next.sleepUntil)) {
      stop()
      keyboard = undefined
    }
    settings = next
    const boards = imports(settings)
    const key = JSON.stringify(boards)
    if (keyboardList !== key) {
      keyboardList = key
      updateImports($('voice'), boards)
    }
    $('voice').value = settings.voice
    const packs = settings.mousePacks ?? []
    const list = JSON.stringify(packs)
    if (mouseList !== list) {
      mouseList = list
      updateImports($('mouseSound'), packs)
    }
    $('mouseSound').value = settings.mix?.mouseSound ?? 'orochi'
    updateAudio()
  }
  return refresh
}
