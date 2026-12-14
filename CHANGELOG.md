# Changelog

## [0.1.0](https://github.com/hunvreus/clackety/releases/tag/v0.1.0) - 2026-12-14

### Added

- Ten lazy-loaded keyboard switches, custom samples, stereo panning and a local typing demo.

### Changed

- Each built-in switch now decodes one MP3 with trimmed attacks. The two most recent built-ins stay decoded per keyboard. Building from source requires FFmpeg with libmp3lame.
- Reused gain nodes for overlapping presses and releases.

### Fixed

- Held keys use the same switch for press and release. Keys pressed before loading finishes no longer produce isolated release sounds.
