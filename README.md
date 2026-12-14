# ![Clackety](./assets/clackety.jpg)

Mechanical keyboard sounds for the web. Add press and release sounds to an editor,
a typing game, or a whole page. Works with JavaScript and TypeScript, with no runtime
dependencies.

## Quick start

Install with `npm install clackety` once published. For local development,
run `npm pack` here and install the resulting .tgz in your application.

```html
<button id="sound">Enable sound</button>
<textarea></textarea>
```

```ts
import { clackety } from 'clackety'

const keyboard = clackety({
  target: document.querySelector('textarea')!,
  switch: 'novelkeys-cream',
  volume: 0.5,
})

document.querySelector('#sound')!.addEventListener('click', async () => {
  await keyboard.enable()
})
```

Call enable from a click or tap so the browser can start audio. Call
`await keyboard.destroy()` when unmounting. Importing the module and creating
a keyboard are safe during server rendering. Audio and event methods require a browser.

## Options

| Option | Default | Purpose |
| --- | --- | --- |
| target | document | An HTMLElement, Window or Document to listen on |
| switch | novelkeys-cream | Built-in switch name or custom SoundPack |
| volume | 0.5 | Master gain from 0 to 1 |
| pitch | 0.01 | Random playback rate variation from 0 to 1, with 0.01 giving ±1% |
| stereo | 0 | Left/right spread from 0 to 1 using approximate QWERTY positions |

Clackety listens for physical key codes. It ignores repeats, composing keydowns
and unmatched releases. It never cancels input or stores typed text.

## Controls

```js
import { clackety, switches } from 'clackety'

const keyboard = clackety()
console.log(switches)                   // All built-in names
await keyboard.preload()                // Optional, attaches no listeners
await keyboard.enable()                 // Idempotent
keyboard.setVolume(0.3)
await keyboard.setSwitch('topre')
keyboard.disable()                      // Detach, keep samples ready
console.log(keyboard.enabled)           // false
await keyboard.play('Enter', 'down')    // Manual playback, even while disabled
await keyboard.play('Enter', 'up')
await keyboard.destroy()                // Release the audio context permanently
```

Await loading before typing. Input during initial loading can be silent. When
switching, the old sound stays active until the replacement is ready. Only the
latest selection takes effect. Loading failures reject the promise. Retry with
`setSwitch` or `enable`. An initial load failure detaches keyboard listeners.

## Switches

- `alps-skcm-blue`
- `drop-holy-panda`
- `durock-alpaca`
- `gateron-ink-black`
- `gateron-ink-red`
- `gateron-turquoise-tealios`
- `ibm-buckling-spring`
- `kailh-box-navy`
- `novelkeys-cream`
- `topre`

Each switch is a separate dynamic import containing WAV data. Use an ESM
bundler with code splitting to load only the selected pack. All packs are
included in the npm archive. No audio CDN or asset copy step is required.
If your site uses Content Security Policy, allow data URLs in `connect-src`
for built-in samples.

## Custom sounds

```ts
import type { SoundPack } from 'clackety'

const typewriter: SoundPack = {
  default: { down: ['/tick.wav', '/tap.wav'], up: ['/release.wav'] },
  Space: { down: ['/space.wav'] },
}
await keyboard.setSwitch(typewriter)
```

Use KeyboardEvent.code names. A key override replaces the whole default entry.
Omit up to silence releases. Samples are chosen randomly per press or release.
Relative URLs resolve against the page. Remote files require CORS access.

## Development

Use Node 22.12+ and pnpm 10. Run `pnpm install`, then `pnpm demo` for the
local switch tester. Run `pnpm typecheck` and `pnpm test` before packaging.
The build generates typed modules from the original archives and compiles ESM
and declarations to dist. Run `npm pack --dry-run` to review the release files.

## License

MIT. See [sound credits](NOTICE.md) for the original recordings and notices.
