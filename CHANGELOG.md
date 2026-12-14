# Changelog

## Unreleased

### Changed

- The demo starts with Cherry MX Black ABS, matching Classy.
- Cloudflare now builds and deploys the demo on pushes to `main`.

- The demo holds Shift for the initial C and uses compact copy icons for both code snippets.

- Added a social preview card, static switch list, search metadata and a Markdown guide to the demo. Refined the keyboard lighting and case.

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
