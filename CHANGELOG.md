# Changelog

## Unreleased

### Fixed

- Play key sounds while an input method composes text, for languages such as Bangla, Chinese, Japanese and Korean.

## 2026-12-29

### Clackety for Mac 0.2.0

- Choose from seven Return sounds, control their volume and optionally play them only on Shift+Return.
- Cycle through keyboard and mouse packs with previews. Customize individual keys and keyboard shortcuts in Settings.
- Preview partial packs using the keys they contain. Older missing assignments fall back to the base recording.
- Pause sits beside the power switch and shows the end time. General can reset sound settings while keeping packs and key edits.
- About identifies the Mac app alongside its version and build number.

### Clackety for Chrome 0.4.0

- Mix sounds from multiple imported packs. Missing recordings leave the selected keys unchanged. Preview partial packs and export browser-specific clips as WAV for Mac.
- The popup mirrors the Mac menu bar controls and places Pause beside the power switch. Settings groups controls under Keyboard, Mouse, Playback, General and About.
- Customize keys opens in Settings. Preview changes before choosing Done or Cancel. Both follow the system appearance.
- Keep multiple imported keyboards and separate key edits for each keyboard. Existing edits stay with the keyboard selected at upgrade.
- Save drafts to the original keyboard after switching sounds. If another tab edits the same keyboard, you can save a copy.
- Pause silences automatic previews. Play still lets you audition a sound.
- Import and remove mouse packs in Mouse settings. Resetting sound settings preserves selected packs.
- Choose from seven Enter sounds with a separate volume and a Shift+Enter option. The previous bell setting selects Typewriter.

### Clackety for JavaScript 0.4.0

- Fall back to the base recording when a key override points to a missing sound.
- Choose from seven Enter sounds with a separate volume and a Shift+Enter option.
- Mouse releases can have their own volume. Existing mixes keep their levels.

## 2026-12-28

### Clackety for Mac 0.1.0

- Play 23 keyboard and five mouse sounds across apps from the menu bar on macOS 15 or later. Adjust tone, stereo width and volume, choose an output device or pause during calls.
- Import keyboard and mouse ZIPs from Mechvibes and Thock, including Ogg Vorbis recordings. Edit individual keys and exchange `.clackety` files with the Chrome extension.
- Editing a key keeps the audio engine running. Slow file loads and output device changes no longer block input handling.

### Clackety for Chrome 0.3.0

- Quick controls stay in the popup. Open Sound settings for mouse clicks, mix levels and pitch. Use Import or edit to customize a keyboard in a full tab.
- Import Mechvibes and Thock keyboard ZIPs and exchange `.clackety` files with the Mac app. New installs start with NovelKeys Cream. Existing selections are preserved.
- Load lossless recordings directly and recover from interrupted playback without replaying queued sounds.

### Clackety for JavaScript 0.3.0

- The library supports per-key layouts, five mouse packs, separate mix controls and output selection.
- Recover from interrupted playback without replaying queued sounds. Built-in recordings remain bundled in lazy modules.

### Website

- The demo features the Mac menu bar app and Chrome extension. It starts with NovelKeys Cream and loads lossless audio files directly.
- Added a JavaScript integration skill, full documentation at `/llms-full.txt`, a Markdown privacy policy and a security contact.

## [Clackety for Chrome 0.2.6](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.6) - 2026-12-17

### Changed

- All 23 sound packs now use lossless recordings with separate press and release sounds and softer cutoffs.
- Matched mono and stereo levels for built-in packs. Brief tab and editor switches reuse the audio graph for five seconds.

## [Clackety for JavaScript 0.2.3](https://github.com/hunvreus/clackety/tree/v0.2.3) - 2026-12-17

### Added

- Both `volume` and `setVolume()` accept gain up to 2. Values above 1 soften loud peaks.
- Added opt-in `autoResume` for unexpected audio interruptions.

### Changed

- Rebuilt all 23 packs from the original WAVs as lossless FLAC, preserving native sample rates and channels. Built-ins now require FLAC decoding in Web Audio.
- Matched mono and stereo levels for built-in packs using equal-power panning.

## [Clackety for Chrome 0.2.5](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.5) - 2026-12-17

### Added

- The web demo supports up to 200% volume.
- Boost typing and preview sounds to 200% volume. Existing volume preferences and the 55% default stay unchanged.

## [Clackety for Chrome 0.2.4](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.4) - 2026-12-17

### Changed

- The popup requests site permissions directly so Chrome can identify its parent window. The worker saves approved access if the popup closes.

## [Clackety for Chrome 0.2.3](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.3) - 2026-12-17

### Fixed

- The website links to the Chrome Web Store and checks whether Clackety is installed.
- All 23 sound packs now play separate press and release sounds. Holding Shift keeps the return sound silent until you let go.
- The extension suspends audio in hidden tabs and reuses decoded sounds when an eligible editor regains focus.

## [Clackety for JavaScript 0.2.2](https://github.com/hunvreus/clackety/tree/v0.2.2) - 2026-12-16

### Added

- Optional `keyboard.suspend()` pauses playback and keeps decoded samples available for `keyboard.resume()`.

## [Clackety for JavaScript 0.2.1](https://github.com/hunvreus/clackety/tree/v0.2.1) - 2026-12-16

### Added

- The library now supports `keyboard.setStereo(width)` without reloading samples.
- `keyboard.resume()` attempts to wake existing audio without playing samples or adding listeners.

### Fixed

- Cherry MX, Everglide and Topre Purple Hybrid PBT now play the return sound on keyup, including when holding Shift. Removed extra strikes from Cherry MX Red PBT F6.

## [Clackety for Chrome 0.2.2](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.2) - 2026-12-15

### Changed

- The demo’s sound panel fades and scales from the speaker button unless reduced motion is enabled.
- Selecting All sites requests Chrome permission directly. Declining returns to Some sites without losing the saved list.

## [Clackety for Chrome 0.2.1](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.1) - 2026-12-15

### Fixed

- The demo’s orange Play button and speaker button expose a sound preview and persistent volume and stereo controls.
- Turning off stereo centers notes that are already playing. Outdated listeners stop playing when Chrome invalidates the extension.
- All sites now requests new access from an explicit button and preserves the selected sites on cancellation.

## [Clackety for Chrome 0.2.0](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.0) - 2026-12-15

### Added

- Updated the README banner, social card and Chrome Web Store artwork to match the live keyboard.
- Adjust volume from 0% to 100% or turn off stereo to center the sound. Both settings are saved locally and apply to previews and typing in open tabs. Existing installs keep 55% volume and stereo enabled.

### Fixed

- The open popup follows the pause shortcut and preserves its state when editing other controls.

## [Clackety for Chrome 0.1.1](https://github.com/hunvreus/clackety/releases/tag/extension-v0.1.1) - 2026-12-15

### Changed

- Clackety moved to https://clackety.dev. The extension lets the site check installation status.
- The interactive keyboard has deeper keycaps, softer highlights and a front-mounted amber light that brightens with each press and casts a faint reflection.

## [Clackety for Chrome 0.1.0](https://github.com/hunvreus/clackety/releases/tag/extension-v0.1.0) - 2026-12-15

### Added

- The first Chrome extension included 23 local sound packs, per-site permissions, a pause shortcut and an active-site toolbar indicator.
- The redesigned website and extension share a sound preview, light and dark themes, and beveled controls.
- Public privacy policy, extension installation guide and automatic installation detection for configured Chrome Web Store listings.
- GitHub Actions builds the extension on each push and publishes a tested ZIP, icon and checksums for matching extension tags. Cloudflare deploys the website from `site/dist/` on pushes to `main`.

### Fixed

- The demo requests audio resume on tab return.
- The extension saves a site even when Chrome's permission prompt closes the popup.

## [Clackety for JavaScript 0.2.0](https://github.com/hunvreus/clackety/releases/tag/v0.2.0) - 2026-12-14

### Added

- Thirteen sound packs, including eight Cherry MX variants, two Everglide switches, Topre Purple Hybrid PBT, Type Joy and a Quirky Quack mix.

### Changed

- Preserve per-key recordings and share duplicate clips. Trim quiet tails and shorten gaps to 6 ms.
- Schedule preloaded manual playback synchronously when audio is running and reuse stereo panners.
- Preview a sample on switch changes. The demo uses a Basecoat native select, matching playback controls and a keyboard activity light.

## [Clackety for JavaScript 0.1.0](https://github.com/hunvreus/clackety/releases/tag/v0.1.0) - 2026-12-14

### Added

- Ten lazy-loaded keyboard switches, custom samples, stereo panning and a local typing demo.

### Changed

- Each built-in switch now decodes one MP3 with trimmed attacks. The two most recent built-ins stay decoded per keyboard. Building from source requires FFmpeg with libmp3lame.
- Reused gain nodes for overlapping presses and releases.

### Fixed

- Held keys use the same switch for press and release. Keys pressed before loading finishes no longer produce isolated release sounds.
