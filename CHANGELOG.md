# Changelog

## Unreleased

### Added

- The web demo now supports up to 200% volume.
- The web demo has an orange Play button, a speaker button with the same volume slider and Stereo checkbox as the extension. Both audio settings persist locally. The sound panel fades and scales from the speaker button unless reduced motion is enabled.
- Chrome extension 0.1.0 with 23 local sound packs, per-site permissions, a pause shortcut and an active-site toolbar indicator.
- Public privacy policy, extension installation guide and automatic installation detection for configured Chrome Web Store listings.
- GitHub Actions builds the extension on each push and publishes a tested ZIP, icon and checksums for matching extension tags.

### Changed

- The website links to the Chrome Web Store and checks whether Clackety is installed.
- Updated the README banner, social card and Chrome Web Store artwork to match the live keyboard.
- Clackety now lives at https://clackety.dev. Extension 0.1.1 allows the new site to check installation status.
- The redesigned website and extension share a sound preview, light and dark themes, and beveled controls. The demo starts with Cherry MX Black ABS.
- The interactive keyboard has deeper keycaps, softer highlights and a front-mounted amber light that brightens with each press and casts a faint reflection.
- Cloudflare deploys the website from `site/dist/` on pushes to `main`. The unpacked extension lives in `extension/dist/`.

### Fixed

- The demo requests audio resume when a frozen page returns.
- The extension saves a site even when Chrome's permission prompt closes the popup.

## [Chrome extension 0.2.6](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.6) - 2026-12-17

### Changed

- All 23 sound packs now use lossless recordings with separate press and release sounds and softer cutoffs.
- Matched mono and stereo levels for built-in packs. Brief tab and editor switches reuse the audio graph for five seconds.

## [0.2.3](https://github.com/hunvreus/clackety/tree/v0.2.3) - 2026-12-17

### Added

- Both `volume` and `setVolume()` accept gain up to 2. Values above 1 soften loud peaks.
- Added opt-in `autoResume` for unexpected audio interruptions.

### Changed

- Rebuilt all 23 packs from the original WAVs as lossless FLAC, preserving native sample rates and channels. Built-ins now require FLAC decoding in Web Audio.
- Matched mono and stereo levels for built-in packs using equal-power panning.

## [Chrome extension 0.2.5](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.5) - 2026-12-17

### Added

- Boost typing and preview sounds to 200% volume. Existing volume preferences and the 55% default stay unchanged.

## [Chrome extension 0.2.4](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.4) - 2026-12-17

### Changed

- The popup requests site permissions directly so Chrome can identify its parent window. The worker saves approved access if the popup closes.

## [Chrome extension 0.2.3](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.3) - 2026-12-17

### Fixed

- All 23 sound packs now play separate press and release sounds. Holding Shift keeps the return sound silent until you let go.
- The extension suspends audio in hidden tabs and reuses decoded sounds when an eligible editor regains focus.

## [0.2.2](https://github.com/hunvreus/clackety/tree/v0.2.2) - 2026-12-16

### Added

- Optional `keyboard.suspend()` pauses playback and keeps decoded samples available for `keyboard.resume()`.

## [0.2.1](https://github.com/hunvreus/clackety/tree/v0.2.1) - 2026-12-16

### Added

- The library now supports `keyboard.setStereo(width)` without reloading samples.
- `keyboard.resume()` attempts to wake existing audio without playing samples or adding listeners.

### Fixed

- Cherry MX, Everglide and Topre Purple Hybrid PBT now play the return sound on keyup, including when holding Shift. Removed extra strikes from Cherry MX Red PBT F6.

## [Chrome extension 0.2.2](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.2) - 2026-12-15

### Changed

- Selecting All sites requests Chrome permission directly. Declining returns to Some sites without losing the saved list.

## [Chrome extension 0.2.1](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.1) - 2026-12-15

### Fixed

- Turning off stereo centers notes that are already playing. Outdated listeners stop playing when Chrome invalidates the extension.
- All sites now requests new access from an explicit button and preserves the selected sites on cancellation.

## [Chrome extension 0.2.0](https://github.com/hunvreus/clackety/releases/tag/extension-v0.2.0) - 2026-12-15

### Added

- Adjust volume from 0% to 100% or turn off stereo to center the sound. Both settings are saved locally and apply to previews and typing in open tabs. Existing installs keep 55% volume and stereo enabled.

### Fixed

- The open popup follows the pause shortcut and preserves its state when editing other controls.

## [0.2.0](https://github.com/hunvreus/clackety/releases/tag/v0.2.0) - 2026-12-14

### Added

- Thirteen sound packs, including eight Cherry MX variants, two Everglide switches, Topre Purple Hybrid PBT, Type Joy and a Quirky Quack mix.

### Changed

- Preserve per-key recordings and share duplicate clips. Trim quiet tails and shorten gaps to 6 ms.
- Schedule preloaded manual playback synchronously when audio is running and reuse stereo panners.
- Preview a sample on switch changes. The demo uses a Basecoat native select, matching playback controls and a keyboard activity light.

## [0.1.0](https://github.com/hunvreus/clackety/releases/tag/v0.1.0) - 2026-12-14

### Added

- Ten lazy-loaded keyboard switches, custom samples, stereo panning and a local typing demo.

### Changed

- Each built-in switch now decodes one MP3 with trimmed attacks. The two most recent built-ins stay decoded per keyboard. Building from source requires FFmpeg with libmp3lame.
- Reused gain nodes for overlapping presses and releases.

### Fixed

- Held keys use the same switch for press and release. Keys pressed before loading finishes no longer produce isolated release sounds.
