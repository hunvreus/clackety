import { clackety } from './engine/index.js'
import { applyAudio, editable, preferences, selected, siteFor } from './rules.js'

export async function attach() {
  const site = siteFor(location.href)
  let settings = preferences((await chrome.storage.local.get('settings')).settings)
  let sound
  let voice
  const held = new Set()
  function prepare(next) {
    if (next && next === voice) return
    voice = next
    if (!next) {
      held.clear()
      void sound?.destroy()
      sound = undefined
      return
    }
    sound ??= clackety({ switch: next, autoResume: true })
    applyAudio(sound, settings)
    sound.setSwitch(next).catch(() => {
      if (voice === next) voice = undefined
    })
  }
  const listeners = new AbortController()
  const { signal } = listeners
  function choose(el) {
    // Chrome leaves old DOM listeners in open tabs after an extension reload.
    if (!chrome.runtime?.id) {
      listeners.abort()
      prepare(undefined)
      return
    }
    if (editable(el) && !document.hidden) return selected(settings, site)
  }
  let pause
  function reset(el = document.activeElement) {
    clearTimeout(pause)
    held.clear()
    if (chrome.runtime?.id && selected(settings, site) && (document.hidden || !editable(el))) {
      // A toolbar click or a short tab switch needn't rebuild a warm audio graph.
      if (sound) pause = setTimeout(() => sound?.suspend(), 5000)
      return
    }
    prepare(choose(el))
    sound?.resume()
  }
  chrome.storage.local.onChanged.addListener((changes) => {
    if (!changes.settings) return
    const previous = settings
    settings = preferences(changes.settings.newValue)
    if (sound) applyAudio(sound, settings)
    if (selected(previous, site) !== selected(settings, site)) reset()
  })
  reset()
  document.addEventListener('visibilitychange', () => reset(), { signal })
  document.addEventListener('resume', () => reset(), { signal })
  window.addEventListener('pageshow', event => {
    if (event.persisted) reset()
  }, { signal })
  window.addEventListener('focus', () => reset(), { signal })
  window.addEventListener('pointerdown', event => {
    const el = event.composedPath()[0]
    const next = event.isTrusted && choose(el)
    if (next) {
      clearTimeout(pause)
      prepare(next)
      sound.resume()
    }
  }, { capture: true, signal })
  window.addEventListener('blur', () => held.clear(), { signal })
  window.addEventListener(
    'focusin',
    (event) => {
      reset(event.composedPath()[0])
    },
    { capture: true, signal },
  )
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        !event.isTrusted ||
        settings.paused ||
        event.repeat ||
        event.isComposing ||
        !event.code
      )
        return
      const el = event.composedPath()[0]
      if (!el) return
      const next = choose(el)
      if (!next) return
      clearTimeout(pause)
      prepare(next)
      sound.resume()
      held.add(event.code)
      void sound.play(event.code).catch(() => held.clear())
    },
    { capture: true, signal },
  )
  window.addEventListener(
    'keyup',
    (event) => {
      if (event.isTrusted && held.delete(event.code) && sound && choose(event.composedPath()[0]) === voice)
        void sound.play(event.code, 'up').catch(() => {})
    },
    { capture: true, signal },
  )
}
