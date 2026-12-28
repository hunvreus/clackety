---
name: clackety
description: Add or debug mechanical keyboard and mouse sounds in browser apps using the Clackety JavaScript and TypeScript library. Use for Web Audio activation, per-key sounds, sound packs and playback controls.
---

# Clackety for the web

Check the project's installed version and existing audio controls. Use the project's package manager to install `clackety` if needed. The [API guide](https://clackety.dev/clackety.md) lists built-in switch names, mix controls and custom layouts. Check the installed TypeScript declarations when targeting an older release.

## Connect a typing surface

Create one instance per independent surface after its DOM element exists. Pass an explicit `target` for an editor or a game. Omitting it listens across the document. Keep password inputs and unrelated fields outside the target.

```js
import { clackety } from 'clackety'

export function attachSounds(editor, toggle) {
  const keys = clackety({ target: editor, switch: 'novelkeys-cream', volume: 0.5 })
  toggle.setAttribute('aria-pressed', 'false')

  async function change() {
    toggle.disabled = true
    try {
      if (keys.enabled) keys.disable()
      else await keys.enable()
    } catch (error) {
      console.warn('Could not start keyboard sounds', error)
    } finally {
      toggle.setAttribute('aria-pressed', String(keys.enabled))
      toggle.disabled = false
    }
  }

  toggle.addEventListener('click', change)
  return async () => {
    toggle.removeEventListener('click', change)
    await keys.destroy()
  }
}
```

Use a labeled button with `type="button"`. Call `enable()` directly from a click or tap so the browser can start audio. Run the returned cleanup on unmount. With server rendering, attach after hydration.

## Choose the playback path

- For ordinary typing, `enable()` handles key presses and releases. Adding manual playback for the same events doubles the sound.
- For a virtual keyboard, call `play('KeyA', 'down')` on press and `play('KeyA', 'up')` on release. Use physical `KeyboardEvent.code` values. Manual playback works even when automatic listening is disabled, so apply the app's mute state to these calls.
- Update an existing instance with `setVolume()`, `setStereo()`, `setMix()` or `await setSwitch()`. Stereo width zero centers the sound. Use the exported `switches` array for a picker. Pass a trusted parsed Clackety layout to `setSwitch()` for per-key edits.

Test the production bundle in a browser. Start from a fresh page, enable sound, type, pause, switch packs, then remount. Check that typing outside the target stays quiet, each press plays once and lazy audio modules load from the deployed path.
