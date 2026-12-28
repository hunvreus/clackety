import { readKeyboard } from './layout-store.js'
import { updateSettings } from './settings.js'
import { applyAudio } from './rules.js'

const $ = id => document.getElementById(id)

// The popup and Sound page audition the same saved keyboard and mix.
// Only load the engine and recordings after an explicit preview.
export function bindPreview(action) {
  let settings, sample, keyboard
  let previewId = 0, clickPreviews = 0

  function setPlaying(playing) {
    $('play').classList.toggle('playing', playing)
    $('play').setAttribute('aria-label', playing ? 'Stop sample' : 'Play sample')
    $('play').title = playing ? 'Stop sample' : 'Play keyboard sample'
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
      const loaded = await readKeyboard(settings, keyboard)
      if (!current() || loaded?.revision !== (settings.custom || undefined)) return
      keyboard = loaded
      const selection = keyboard ? { ...keyboard.layout, base: voice } : voice
      sample ??= clackety({ switch: selection, autoResume: true })
      updateAudio()
      await sample.setSwitch(selection)
      if (current()) await playSequence(sample, current)
    } catch {
      if (current()) $('status').textContent = 'Could not play this sound.'
    } finally {
      if (current()) setPlaying(false)
    }
  }

  $('play').onclick = () => {
    if (!$('play').classList.contains('playing')) return preview($('voice').value)
    previewId++
    setPlaying(false)
    void sample?.destroy()
    sample = undefined
  }
  $('voice').onchange = action(async () => {
    const voice = $('voice').value
    void preview(voice)
    await updateSettings(current => { current.voice = voice })
  })

  if ($('test-mouse')) $('test-mouse').onclick = action(async () => {
    const { clackety } = await import('./engine/index.js')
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
      clickPreviews--
      if (!clickPreviews && sample === player) applyAudio(player, settings)
    }
  })

  function updateAudio() {
    if (!sample) return
    applyAudio(sample, settings)
    if (clickPreviews) sample.setMix({ mouse: true })
  }

  return next => {
    settings = next
    const voice = $('voice')
    const imported = voice.querySelector?.('[value="imported"]')
    if (!settings.importName) imported?.remove()
    else if (imported) imported.textContent = settings.importName
    else voice.add(new Option(settings.importName, 'imported'))
    voice.value = settings.voice
    updateAudio()
  }
}
