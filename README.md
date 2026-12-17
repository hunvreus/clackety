# ![Clackety](https://raw.githubusercontent.com/hunvreus/clackety/main/assets/clackety.jpg?v=a2ca57585101)

Mechanical keyboard sounds for the web. Add press and release sounds to an editor,
a typing game, or a whole page. Works with JavaScript and TypeScript, with no runtime
dependencies.

[Try the interactive keyboard](https://clackety.dev/) · [Add to Chrome](https://chromewebstore.google.com/detail/clackety/higdnmjaknpgbkddkpfcigmnphhgoajc)

The demo follows your system theme until you select light or dark in the header. Your browser remembers the choice.

## Quick start

```sh
npm install clackety
```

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
| autoResume | false | Attempt to wake the audio device after an unexpected interruption |
| target | document | An HTMLElement, Window or Document to listen on |
| switch | novelkeys-cream | Built-in switch name or custom SoundPack |
| volume | 0.5 | Master gain from 0 to 2. Values above 1 boost the sound and soften loud peaks |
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

Clackety includes 23 sound packs.

- `alps-skcm-blue`
- `cherry-mx-black-abs`
- `cherry-mx-black-pbt`
- `cherry-mx-blue-abs`
- `cherry-mx-blue-pbt`
- `cherry-mx-brown-abs`
- `cherry-mx-brown-pbt`
- `cherry-mx-red-abs`
- `cherry-mx-red-pbt`
- `drop-holy-panda`
- `durock-alpaca`
- `everglide-crystal-purple`
- `everglide-oreo`
- `gateron-ink-black`
- `gateron-ink-red`
- `gateron-turquoise-tealios`
- `ibm-buckling-spring`
- `kailh-box-navy`
- `novelkeys-cream`
- `quirky-quack`
- `topre-purple-hybrid-pbt`
- `topre`
- `type-joy`

All 23 built-in packs play separate press and release sounds. The build splits the combined recordings for Cherry MX, Everglide and Topre Purple Hybrid PBT before lossless encoding. Quirky Quack layers a duck call over mechanical keystrokes.

Each built-in switch loads as one dynamic import containing a lossless FLAC at the original WAV sample rate and channel count. Use an ESM
bundler with code splitting to load only the selected pack. All packs are
included in the npm archive. No audio CDN or asset copy step is required.
Built-ins need FLAC decoding through Web Audio. They make no extra fetches for
individual clips. Custom URL packs still use fetch.

For fast first input, call `keyboard.preload()` when the editor opens, then
`keyboard.enable()` on a user gesture. Each keyboard caches the two most recent
built-in switches. A key held across a switch change keeps its original release
sound. Custom recordings retain their original timing.

Use `keyboard.setStereo(width)` to change stereo width from 0 to 1 during playback.
Built-in packs use equal-power panning. At zero width both ears receive the same signal.
Stereo recordings keep their left and right channels when stereo is enabled.

### Optional tab handling

The library leaves audio suspension to your app. Set `autoResume: true` to try to
recover from unexpected audio context interruptions. This respects explicit
`suspend()` calls. It cannot prevent hardware sleep or bypass browser autoplay rules.
The demo and extension opt in. The extension waits five seconds before suspending
when the editor loses focus or its tab is hidden.

Starting with 0.2.2,
`suspend()` pauses an existing context, drops pending notes and keeps decoded
sounds ready. Both manual and automatic playback stay silent until `resume()`.
Neither method creates a context. After preloading, you can use them together.

```js
function onVisibilityChange() {
  if (document.hidden) keyboard.suspend()
  else keyboard.resume()
}
document.addEventListener('visibilitychange', onVisibilityChange)
// On teardown, remove the listener before destroying the keyboard.
```

The browser may require a user gesture to resume playback. A discarded tab
loads a new page and loses its cache.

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

## Chrome extension

[Install Clackety from the Chrome Web Store](https://chromewebstore.google.com/detail/clackety/higdnmjaknpgbkddkpfcigmnphhgoajc). Open a website and select **Clackety** from Chrome’s Extensions menu.

For development, run `pnpm build:extension` after setup and load `extension/dist/`. Reload the extension after rebuilding. When upgrading from 0.2.0 or earlier, refresh previously open websites once to clear old sound listeners.

Choose **Some sites** and click **Add this site** on each site you want to hear.
Choose **Allow** in Chrome’s permission prompt. The popup requests access directly, and the background worker saves the approved site even if the popup closes.
Use the trash button to remove a site. Choose **All sites** to play everywhere Chrome allows. Approve Chrome’s permission prompt if it appears. Your saved sites remain available when you switch back.
When switching back, click **Restore site access** if Chrome needs access again.
The toolbar key is orange when sounds are enabled on the current site and gray when paused or inactive.
Use the on/off switch or **Alt+Shift+K** (**Option+Shift+K** on Mac) to pause or resume typing sounds. The switch updates even when the popup is open. Check `chrome://extensions/shortcuts` to change the shortcut or assign it if Chrome left it blank.

Choose a keyboard and press **Play** to preview it. **Volume** runs from 0% to 200% and starts at 55%. Above 100%, Clackety boosts quieter sounds by up to 6 dB and softens loud peaks. Uncheck **Stereo** to center every key. Both settings apply to previews and typing across enabled sites without reloading.

One keyboard applies across documents and sites. Sites match by protocol and
hostname. Earlier field-only picks require adding the site explicitly.
Browser pages, embedded frames and password inputs are excluded.

Settings stay in Chrome local storage. Clackety plays bundled samples locally
and never saves or sends typed text or keystrokes.

## Development

Use Node 22.12+, pnpm 10 and FFmpeg with FLAC support (`brew install ffmpeg`
on macOS). Only contributors rebuilding or testing the library need FFmpeg.
Run `pnpm install`, then `pnpm demo` for the
local switch tester. Run `pnpm typecheck` and `pnpm test` before packaging.
The build trims each original WAV near its attack, adds a short edge fade
and separates unique clips by 2 ms before encoding each switch. Tests decode all
clips and check boundaries and attack timing. The compiler writes ESM and
declarations to dist. Run `npm pack --dry-run` to review the release files.

## Repository layout

- `src/` contains the library. Its compiled JavaScript and declarations go in `dist/`.
- `packs/` holds original sound archives. The build regenerates `src/catalog.ts` and `src/generated/`.
- `extension/src/` contains the Chrome source. Load `extension/dist/` in Chrome.
- `site/` contains the website and Worker. Cloudflare serves `site/dist/`.
- `assets/` holds artwork. Build scripts and tests live in `scripts/` and `tests/`.

## Website

On the [demo](https://clackety.dev/), click the speaker to adjust **Volume** or uncheck **Stereo** for mono. The website remembers both preferences in this browser, independently of the extension.

Run `pnpm build:demo` to generate the static site in `site/dist/`. Tailwind compiles the Basecoat controls at build time. The build generates the switch list, social metadata, sitemap, robots.txt, llms.txt and a Markdown guide from the catalog and README. Cloudflare serves static assets directly. Page visits on www and the original workers.dev host redirect to https://clackety.dev. The homepage Worker also serves the guide for requests that prefer `text/markdown`.

Cloudflare Workers Builds deploys the [demo](https://clackety.dev/) on pushes to `main`. Preview builds are disabled. Publishing to npm remains manual.

### Chrome Web Store

The extension and npm package have separate versions. GitHub Actions builds and tests the extension on each push and pull request. For a release, update the version in `extension/src/manifest.json`, commit it and push an `extension-v<version>` tag on the tested commit. CI checks the tag against the manifest and attaches the production ZIP, icon and checksums to a [GitHub release](https://github.com/hunvreus/clackety/releases).

Upload the release's `clackety.zip` to Google manually. For local verification, `pnpm build:store` writes `extension/store/upload/clackety.zip`.
See the [store listing and submission checklist](extension/store/listing.md). The site links to the public listing by default. Set
`CLACKETY_STORE_ID` to override its ID at build time. The site checks only this
extension, on page load and when focus returns. The unpacked build can also be
detected at `http://127.0.0.1:5199` with Vite preview. If the site moves domains,
update the origin in the manifest, store build, metadata and Worker before publishing the extension.

## License

The code is MIT licensed. See [sound credits](NOTICE.md) for recording licenses, including the Pixabay terms for Quirky Quack.
