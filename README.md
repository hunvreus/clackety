# ![Clackety](https://raw.githubusercontent.com/hunvreus/clackety/main/assets/clackety.jpg?v=a2ca57585101)

**Clackety for JavaScript** adds mechanical keyboard sounds to an editor,
a typing game, or a whole page. Works with JavaScript and TypeScript, with no runtime
dependencies.

[Try the keyboard](https://clackety.dev/) · [Clackety for Mac](https://clackety.dev/#mac) · [Clackety for Chrome](https://chromewebstore.google.com/detail/clackety/higdnmjaknpgbkddkpfcigmnphhgoajc)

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
| tone | 0 | Keyboard transposition in semitones, −12 to +12. Also changes sample speed |
| keyboardVolume | 1 | Keyboard gain, 0 to 2 |
| releaseVolume | 0.75 | Key release gain, 0 to 2 |
| mouse | false | Enable mouse press and release sounds |
| mouseSound | orochi | Click pack, `orochi`, `soft` (MX 620), `crisp` (MX Master 3), `classic` or `tactile`. A loader returning a promise for an imported pack with Left and Right entries also works. |
| mouseVolume | 1 | Mouse gain, 0 to 2 |
| mouseReleaseVolume | releaseVolume | Optional independent mouse release gain, 0 to 2 |
| muteModifiers | false | Silence Control, Shift, Alt, Meta and Caps Lock |
| soften | false | Apply the peak softener even below the boost threshold |
| returnSound | off | Extra sound on Enter and NumpadEnter. Choose `off`, `typewriter`, `small-bell`, `glass`, `ceramic`, `woodblock`, `kalimba` or `pop` |
| returnVolume | 0.75 | Extra sound gain relative to the keyboard, 0 to 2 |
| shiftReturnOnly | false | Require Shift alone with Enter for the extra sound |
| muteMedia | false | Suppress new sounds while unmuted audio or video elements play in this document |
| stereo | 0 | Left/right spread from 0 to 1 using approximate QWERTY positions |

Clackety listens for physical key codes, including keys pressed while an input
method composes text. It ignores repeats and unmatched releases. It never
cancels input or stores typed text.

## Controls

```js
import { clackety, switches } from 'clackety'

const keyboard = clackety()
console.log(switches)                   // All built-in names
await keyboard.preload()                // Optional, warms selected sounds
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
For live manual input, `keyboard.play('KeyA', 'down', 150)` skips the sound if
loading or waking takes more than 150 ms. Omit the deadline for an intentional preview.

## Import a sound pack

Find a keyboard you like in the [Mechvibes catalog](https://mechvibes.com/sound-packs?type=keyboard) and choose **Download zip**. Keep the file zipped.

- **Chrome** — Open **Settings → Keyboard → Import…** and choose the ZIP. The new sound becomes active on your enabled sites.
- **Mac** — Go to **Settings → Keyboard → Import…** and choose the ZIP. Each import adds a keyboard to the menu bar picker.

## Customize a keyboard

In Chrome, open **Settings → Keyboard → Customize Keys…**. Choose **Done** to apply changes on enabled sites. **Cancel** or Escape asks before discarding unsaved changes.

- Click or drag to select keys. Shift-click to add or remove keys. **All Keys** lists groups, changed keys and keys outside the diagram.
- Choose a **Key sound** to hear it. Adjust volume or pitch, mute the selection or choose **Add audio…** for one key. You can also drop an audio clip up to 1 MB onto a key. Mix sounds from several imported packs. If a pack has no recording for a selected key, the selection stays unchanged.
- **Reset Key** restores the base sound. To clear every edit, select **All changed keys** and choose **Reset Keys**. Undo and redo keep up to 30 changes while the editor is open.
- In **Keyboard**, **Import…** accepts Clackety files, older JSON exports and Mechvibes or Thock ZIPs. **Export…** saves a portable `.clackety` file with the base, edits and imported audio. Open it on Mac or import it in Chrome.
- In **Mouse**, choose **Import…** to add a Mechvibes or Thock mouse ZIP with left and right clicks. Preview the sound or turn on **Play mouse clicks**.

A ZIP can include up to 6 MB of uncompressed audio and configuration. Chrome keeps imported keyboards in the picker alongside the built-in sounds. Each keyboard has its own saved key edits. It understands common Mechvibes v1 scan codes, v2 key definitions with one or two timing segments, and Thock’s first recording per phase. Some packs omit keys or releases. Available audio formats depend on the browser or OS. When exporting, Chrome converts browser-specific recordings such as Opus to WAV on your device. A complete portable keyboard can be up to 8.5 MB after conversion.

The [JavaScript example](https://clackety.dev/#install) follows the sound selected on the demo. A `.clackety` file contains JSON. A trusted export can also be passed to the library as a `Layout`.

```js
const layout = JSON.parse(await file.text())
await keyboard.setSwitch(layout)
```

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
built-in keyboards and the two most recent mouse packs independently. A key held across a switch change keeps its original release
sound. Custom recordings retain their original timing.

Use `keyboard.setMix({ returnSound: 'glass', shiftReturnOnly: true })` for an extra sound on Shift+Enter. Plain Enter still plays the normal key. This shortcut checks the modifiers, since apps decide whether Enter submits a message or inserts a line break. For manual playback, pass the event as the fourth argument to `keyboard.play(event.code, 'down', 150, event)`.

The extra sound follows master and keyboard volume. Muting Enter also mutes its extra sound. Only the chosen recording loads. Await `keyboard.preload()` after a change to warm it before typing. Import `returnSounds` for the available names. The legacy `ding: true` option selects Typewriter unless you set `returnSound` explicitly.

Call `keyboard.sleep(900000)` to suppress new sounds for 15 minutes and `keyboard.sleep(0)` to wake early. In browsers supporting AudioContext output selection, `await keyboard.setOutputDevice(id)` uses a previously authorized device ID. Pass the empty string for the system default. The method rejects when unsupported or unauthorized.

Change these options live with `keyboard.setMix({ tone: -2, pitch: 0.02, mouse: true })`.
Master volume and stereo width have their own setters. With mouse enabled,
`enable()` listens for mouse presses and releases on the same target, including
trackpad clicks delivered as mouse events. For manual playback,
`await keyboard.preloadMouse()` warms just the click samples.
Call `keyboard.playMouse(2, 'down', 0.5)` and later `keyboard.playMouse(2, 'up', 0.5)`
for a right click halfway to the right. Button 2 uses the right recordings.
Other buttons use the left pair. Pan ranges from −1 to 1 and scales with stereo width.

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

## Clackety for Mac

[Download Clackety for Mac](https://clackety.dev/#mac) on macOS 15 or later. Unzip the download and drag Clackety to Applications. Open it and use the monochrome Return keycap in the menu bar to preview sounds. Turn on Clackety and allow Input Monitoring for playback across apps. Pause the browser extension to avoid hearing duplicate keystrokes.

In **Settings → Keyboard → Customize Keys…**, select a key to change its sound and click **Done** to save. Back in **Keyboard**, choose **Export…** to move your keyboard to another Mac or the Chrome extension. Double-click a saved `.clackety` file or choose **Import…** to open it on Mac. [Desktop controls and tests](desktop/README.md).

## Clackety for Chrome

[Install Clackety from the Chrome Web Store](https://chromewebstore.google.com/detail/clackety/higdnmjaknpgbkddkpfcigmnphhgoajc). Open a website and select **Clackety** from Chrome’s Extensions menu.

For development, run `pnpm build:extension` after setup and load `extension/dist/`. Reload the extension after rebuilding. When upgrading from 0.2.0 or earlier, refresh previously open websites once to clear old sound listeners.

Choose **Some sites** and click **Add this site** on each site you want to hear.
Choose **Allow** in Chrome’s permission prompt. The popup requests access directly, and the background worker saves the approved site even if the popup closes.
Use the trash button to remove a site. Choose **All sites** to play everywhere Chrome allows. Approve Chrome’s permission prompt if it appears. Your saved sites remain available when you switch back.
When switching back, click **Restore site access** if Chrome needs access again.
The toolbar key is orange when sounds are enabled on the current site and gray when paused or inactive.
Use the on/off switch or **Alt+Shift+K** (**Option+Shift+K** on Mac) to pause or resume all sounds. The switch updates even when the popup is open. Check `chrome://extensions/shortcuts` to change the shortcut or assign it if Chrome left it blank.

Choose a keyboard and press **Play** to preview it. **Volume** runs from 0% to 200% and starts at 55%. Above 100%, Clackety boosts quieter sounds by up to 6 dB and softens loud peaks. Set **Stereo width** to zero in **Settings → Playback** to center every key. Both settings apply to previews and typing across enabled sites without reloading.

Use **Pause** for 5, 15, 30 or 60 minutes. The Chrome alarms permission lets the toolbar wake when the timer ends. Open the pause menu beside the switch and choose **Resume** to end the pause early.

Open **Settings** at the bottom of the popup. **Keyboard** and **Mouse** each have a sound picker, preview button and independent volume and release controls. Use the adjacent arrows to cycle through packs and hear each one. Choose **Extra sound on Enter** to preview a recording and adjust its level. Turn on **Only on Shift+Enter** to keep plain Enter free of the extra sound. Choose Razer Orochi V2, Logitech MX 620, Logitech MX Master 3, Classic click or Wheel click and use **Preview mouse sound** to listen. Enable **Play mouse clicks** for pointer-positioned clicks anywhere on approved pages. Assign optional next keyboard, previous keyboard and mouse shortcuts at `chrome://extensions/shortcuts`.

**Mute while media plays on the page** checks ordinary audio and video elements in the active document. An editor in a same-origin frame can also detect media in the top document. Other tabs and Web Audio players are outside its scope.

**General** lists keyboard shortcuts and lets you reset sound settings. Switching packs preserves individual key overrides and site permissions.

One keyboard applies across enabled sites. Sites match by protocol and hostname.
Embedded editors on the same origin are supported. Cross-origin frames and
Chrome’s internal pages are excluded. Earlier field-only picks require adding
the site explicitly. Standard password inputs stay silent.

Settings stay in Chrome local storage. Clackety plays bundled samples locally
and never saves or sends typed text or keystrokes.

## Development

Use Node 22.12+, pnpm 10 and FFmpeg with FLAC support (`brew install ffmpeg`
on macOS). Only contributors rebuilding or testing the library need FFmpeg.
Run `pnpm install`, then `pnpm demo` for the [local keyboard demo](http://127.0.0.1:5284/). Run `pnpm typecheck` and `pnpm test` before packaging.
The build trims each original WAV near its attack, adds a short edge fade
and separates unique clips by 2 ms before encoding each switch. Tests decode all
clips and check boundaries and attack timing. The compiler writes ESM and
declarations to dist. Run `npm pack --dry-run` to review the release files.

## Repository layout

- `src/` contains the library. Its compiled JavaScript and declarations go in `dist/`.
- `packs/` holds original sound archives. The build regenerates `src/catalog.ts` and `src/generated/`.
- `extension/src/` contains the Chrome source. Load `extension/dist/` in Chrome.
- `site/` contains the website and Worker. Cloudflare serves `site/dist/`.
- `desktop/` contains the Swift menu bar app and native audio checks.
- `assets/` holds artwork and shared interface files. Build scripts and tests live in `scripts/` and `tests/`.

## Website

On the [demo](https://clackety.dev/), click the speaker to adjust **Volume** or uncheck **Stereo** for mono. The website remembers both preferences in this browser, independently of the extension.

Run `pnpm build:demo` to generate the static site in `site/dist/`. The site and extension load one FLAC file per selected pack. The npm package bundles audio in lazy ES modules. Tailwind compiles the Basecoat controls at build time. Cloudflare serves static assets directly. Page visits on www and the original workers.dev host redirect to https://clackety.dev.

The [guide index](https://clackety.dev/llms.txt) links to the [full documentation](https://clackety.dev/llms-full.txt) and the [Clackety integration skill](skills/clackety/SKILL.md). The build generates `clackety.md` and `llms-full.txt` from this README and publishes the skill and its SHA-256 digest at `/.well-known/agent-skills/`. The homepage, [support](https://clackety.dev/support) and [privacy policy](https://clackety.dev/privacy) appear in the sitemap and support `Accept: text/markdown`. Edit `SUPPORT.md` or `PRIVACY.md` to update both formats. Review the contact and expiry in `site/public/.well-known/security.txt` before renewal.

Cloudflare Workers Builds deploys the [demo](https://clackety.dev/) on pushes to `main`. Preview builds are disabled. Publish the [verified Mac archive](desktop/README.md#prepare-a-direct-download) on GitHub before deploying a homepage that points to it. Publishing to npm remains manual.

### Chrome Web Store

The extension, npm package and Mac app have separate versions. GitHub Actions runs the Linux and Mac checks on branch pushes and pull requests. Wait for both checks to pass on the exact commit on `main` before publishing any release.

For Chrome, update `extension/src/manifest.json` before committing. Push an `extension-v<version>` tag on the tested commit. CI retrieves the ZIP from the successful `main` run, checks its manifest against the tag and attaches that ZIP, the icon and checksums to a [GitHub release](https://github.com/hunvreus/clackety/releases). If the artifact has expired, rerun CI on the same commit before tagging.

Upload the release's `clackety.zip` to Google manually. For local verification, `pnpm build:store` writes `extension/store/upload/clackety.zip`.
See the [store listing and submission checklist](extension/store/listing.md). The site links to the public listing by default. Set
`CLACKETY_STORE_ID` to override its ID at build time. The site checks only this
extension, on page load and when focus returns. The unpacked build can also be
detected at `http://127.0.0.1:5284` with the local demo or Vite preview, and at the earlier preview origin `http://127.0.0.1:5199`. If the site moves domains,
update the origin in the manifest, store build, metadata and Worker before publishing the extension.

## License

The code is MIT licensed. See [sound credits](NOTICE.md) for recording licenses, including the Pixabay terms for Quirky Quack.
