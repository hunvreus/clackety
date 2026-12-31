import { board, readKeyboard } from './layout-store.js'
import { clackety } from './engine/index.js'
import { applyAudio, editable, preferences, selected, siteFor } from './rules.js'

// A short trip to a reference tab should not put the editor's output to sleep.
const switchGrace = 20_000

function focusedElement() {
  let element = document.activeElement
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement
  return element
}

export async function attach() {
  const site = siteFor(location.href) || (window.origin && siteFor(window.origin))
  if (!site) return
  const wildcard = site.split(':')[0] + '://*/*'
  const stored = await chrome.storage.local.get(['settings', 'grants'])
  let settings = preferences(stored.settings)
  let grants = stored.grants
  let sound, voice, loading, keyboard
  let pause, wake, releaseMemory, retryAt = 0, session = 0
  const held = new Map()
  const buttons = new Set()
  const listeners = new AbortController()
  const { signal } = listeners

  function permitted() {
    if (!chrome.runtime?.id) {
      listeners.abort()
      clearTimeout(wake)
      detach()
      return
    }
    if (grants && !grants.includes(site + '/*') && !grants.includes(wildcard)) return
    return selected(settings, site)
  }

  function clear() {
    session++
    held.clear()
    buttons.clear()
  }
  function detach() {
    clear()
    clearTimeout(pause)
    clearTimeout(releaseMemory)
    void sound?.destroy().catch(() => {})
    sound = voice = loading = keyboard = undefined
  }

  function ensurePlayer(next) {
    if (!sound) {
      sound = clackety({ switch: next, autoResume: true })
      applyAudio(sound, settings)
    }
    return sound
  }

  async function loadVoice(next, player) {
    const version = board(settings)?.revision
    if (version && keyboard?.revision !== version) {
      const result = await readKeyboard(settings, keyboard)
      if (board(settings)?.revision !== version || voice !== next || sound !== player) return
      keyboard = result
    }
    const layout = keyboard?.layout
    await player.setSwitch(version && layout ? layout : next)
  }

  function prepare(next) {
    if (performance.now() < retryAt) return false
    idle(60000)
    const player = ensurePlayer(next)
    if (voice !== next) {
      voice = next
      const request = loadVoice(next, player)
      loading = request
      request.then(() => {
        if (loading === request) loading = undefined
      }, () => {
        if (loading === request) {
          voice = loading = undefined
          retryAt = performance.now() + 30000
          console.warn('Clackety could not load this keyboard. Try another sound in the popup.')
        }
      })
    }
    player.resume()
    return player
  }

  // Never play a fallback key during a layout read or replay a backlog
  // when a slow decode finishes after the user has already stopped typing.
  async function play(code, phase, tap, modifiers) {
    const player = sound, request = loading, current = session
    if (request) {
      await request
      if (performance.now() - tap.start > 150 || player !== sound || current !== session ||
          (loading && loading !== request) || document.hidden) {
        tap.skip = true
        return
      }
    }
    if (!tap.skip && player) {
      const remaining = phase === 'down' ? 150 - (performance.now() - tap.start) : 150
      if (remaining <= 0) { tap.skip = true; return }
      await player.play(code, phase, remaining, modifiers)
      if (phase === 'down' && performance.now() - tap.start > 150) tap.skip = true
    }
  }

  function scheduleWake() {
    clearTimeout(wake)
    if (settings.sleepUntil > Date.now()) wake = setTimeout(reset, settings.sleepUntil - Date.now() + 1)
  }
  function idle(delay = 5000) {
    clearTimeout(pause)
    clearTimeout(releaseMemory)
    if (!sound) return
    const deadline = performance.now() + 300_000
    pause = setTimeout(function park() {
      // Preserve long drags, but a lost keyup must not keep a tab awake forever.
      if ((held.size || buttons.size) && performance.now() < deadline) {
        pause = setTimeout(park, 5000)
        return
      }
      clear()
      sound?.suspend()
      releaseMemory = setTimeout(detach, 90_000)
    }, delay)
  }
  function reset(el = focusedElement()) {
    const next = permitted()
    if (!next) { detach(); return }
    if (document.hidden) { clear(); idle(switchGrace); return }
    if (!settings.mix?.mouse) buttons.clear()
    if (!sound && navigator.userActivation?.hasBeenActive === false) return
    if (editable(el)) { prepare(next); return }
    // Focus can return to the window one frame before a rich-text editor
    // restores its caret. Wake only a previously used keyboard on this site.
    if (sound && voice === next && (el === document.body || el === document.documentElement)) {
      sound.resume()
    }
    // Don't allocate a context for every idle frame on a complex page.
    if (settings.mix?.mouse && window === window.top && !sound) {
      const player = ensurePlayer(next)
      void player.preloadMouse().catch(() => {})
    }
    if (sound) idle()
  }
  function settingsChanged(changes) {
    if (changes.grants) grants = changes.grants.newValue
    if (!changes.settings && !changes.grants) return
    const previous = settings
    if (changes.settings) {
      settings = preferences(changes.settings.newValue)
      if (settings.mix?.mouseSound !== previous.mix?.mouseSound) buttons.clear()
      scheduleWake()
      if (sound) applyAudio(sound, settings)
    }
    if (board(settings)?.revision !== board(previous)?.revision || settings.voice !== previous.voice) {
      clear()
      retryAt = 0
      voice = loading = undefined
      if (!board(settings)?.revision) keyboard = undefined
      reset()
    } else if (changes.grants || previous.paused !== settings.paused ||
      previous.sleepUntil !== settings.sleepUntil || previous.mix?.mouse !== settings.mix?.mouse ||
      selected(previous, site) !== selected(settings, site)) reset()
  }
  chrome.storage.local.onChanged.addListener(settingsChanged)
  scheduleWake()
  reset()
  document.addEventListener('visibilitychange', () => reset(), { signal })
  document.addEventListener('resume', () => reset(), { signal })
  window.addEventListener('pageshow', event => {
    if (event.persisted) reset()
  }, { signal })
  window.addEventListener('focus', () => reset(), { signal })
  window.addEventListener('blur', () => { clear(); idle(switchGrace) }, { signal })
  window.addEventListener('focusin', event => reset(event.composedPath()[0]), { capture: true, signal })
  window.addEventListener('focusout', () => {
    idle(document.hidden || document.hasFocus?.() === false ? switchGrace : 5000)
  }, { capture: true, signal })
  window.addEventListener('pointerdown', event => {
    if (!event.isTrusted || document.hidden || !editable(event.composedPath()[0])) return
    const next = permitted()
    if (next) prepare(next)
  }, { capture: true, signal })

  function click(event) {
    if (!event.isTrusted || !settings.mix?.mouse || document.hidden) return
    const next = permitted()
    if (!next) return
    const down = event.type === 'mousedown'
    if (down) {
      buttons.add(event.button)
      ensurePlayer(next).resume()
    } else if (!buttons.delete(event.button) || !sound) return
    idle(editable(focusedElement()) ? 60000 : 5000)
    const pan = 2 * event.clientX / window.innerWidth - 1
    void sound.playMouse(event.button, down ? 'down' : 'up', pan).catch(() => {})
  }
  for (const type of ['mousedown', 'mouseup']) {
    window.addEventListener(type, click, { capture: true, passive: true, signal })
  }
  // A system drag or context menu may take over the rest of the gesture.
  for (const type of ['dragstart', 'contextmenu', 'pointercancel']) {
    window.addEventListener(type, event => {
      if (event.isTrusted) buttons.clear()
    }, { capture: true, signal })
  }
  window.addEventListener('keydown', event => {
    if (!event.isTrusted || event.repeat || event.isComposing || !event.code ||
        document.hidden || !editable(event.composedPath()[0])) return
    const next = permitted()
    if (!next) return
    if (!prepare(next)) return
    const tap = { start: performance.now(), skip: false }
    held.set(event.code, tap)
    tap.down = play(event.code, 'down', tap, event).catch(() => { tap.skip = true })
  }, { capture: true, signal })
  window.addEventListener('keyup', event => {
    if (!event.isTrusted) return
    const tap = held.get(event.code)
    held.delete(event.code)
    // Tab and Enter can change focus. Only a previously accepted press
    // can produce a release. No new typing is accepted outside the editor.
    if (tap && sound) {
      const current = session, code = event.code
      void tap.down.then(() => {
        if (!tap.skip && session === current && !document.hidden && permitted() === voice)
          return play(code, 'up', tap)
      }).catch(() => {})
    }
    if (event.code === 'MetaLeft' || event.code === 'MetaRight') held.clear()
  }, { capture: true, signal })
}
