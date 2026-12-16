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
    sound ??= clackety({ switch: next })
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
  function reset(el = document.activeElement) {
    held.clear()
    if (chrome.runtime?.id && selected(settings, site) && (document.hidden || !editable(el))) {
      sound?.suspend()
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
  window.addEventListener('focus', () => reset(), { signal })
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
      prepare(next)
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
