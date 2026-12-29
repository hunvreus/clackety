# Clackety for Mac

Clackety is a menu bar app for macOS 15 or later. The app uses SwiftUI, a listen-only event tap, AVAudioFile and libvorbisfile for decoding and a Core Audio output unit. ZIP import runs the shared bundled fflate reader in JavaScriptCore. The Node build step shares the browser library's sample ranges, recordings and attribution.

## Run

For local development, install [rcodesign](https://github.com/indygreg/apple-platform-rs/releases/tag/apple-codesign%2F0.29.0) on PATH or place its executable at `~/Library/Application Support/Clackety/Development/rcodesign`. Alternatively set `CLACKETY_SIGN_IDENTITY` to the name of a valid Apple signing identity. Keep the same signer across builds.

From the repository root with Swift 6, Node, pnpm and FFmpeg installed, run the following commands.

```sh
pnpm install
pnpm build:desktop
open desktop/dist/Clackety.app
```

The first desktop build downloads checksum-pinned [Xiph sources](https://xiph.org/downloads/) for libogg and libvorbis. Subsequent builds use the verified archives in `desktop/dist/.sources/`. The libraries are linked into Clackety. Playback and pack imports work offline.

Local development builds prefer a saved menu bar position near the right edge, including when opened from Finder or with `pnpm desktop:local`. macOS decides which items fit. Builds with `CLACKETY_SIGN_IDENTITY` or `--release` use the standard position.

Local builds reuse a self-signed development certificate in `~/Library/Application Support/Clackety/Development/identity`. Keep the private key local. No certificate is installed as a trusted root. These builds are for local use only.

When migrating from an ad-hoc build or changing certificates, macOS may still show a checked entry for the previous app. Remove just the old Clackety entry from Input Monitoring with the minus button, add the current app with the plus button, then enable it and relaunch if prompted. Use `open -R desktop/dist/Clackety.app` from the repository root to reveal the current build. Ordinary permission checks never show a dialog.

Click the monochrome Return keycap in the menu bar or reopen Clackety.app to show the same panel. Press Escape or switch apps to dismiss it. There is no Dock icon. Open the panel and press Play to preview a keyboard. The switch enables system-wide playback. Grant access in System Settings → Privacy & Security → Input Monitoring. Quit and reopen Clackety if macOS requests it. Disable the Chrome extension while testing desktop playback.

The menu bar panel controls master volume, keyboard sounds and mouse clicks. Use Play beside either pack to hear a sample, even when mouse clicks are off. Choose **Pause** to pause for 5, 15 or 30 minutes or 1 hour. The menu next to the power switch shows the end time. Open it again to resume or choose another duration.

Open **Settings…** for more options.

- **Keyboard** controls keyboard and release volume, pitch, variation and modifier sounds. Choose **Customize Keys…** and press a key, click the keyboard diagram or use **All Keys**. Return and Escape keep their usual sheet actions. **Reset key** restores the selected key. Preview changes as you go. **Done** saves them for this keyboard, and **Cancel** or Escape discards them.
- **Mouse** lets you preview, select or import click sounds. Choosing a pack leaves the on/off switch alone.
- **Playback** controls the output device, master volume, stereo width, peak limiting and automatic pauses. If your chosen output disconnects, Clackety waits for it to reconnect. Choose **System default** to follow macOS. Automatic pauses use activity flags, so even muted calls or silent streams may trigger them. Clackety records no audio.
- **General** controls launch at login and optional global shortcuts. **Reset Sound Settings…** keeps your packs, key edits, output device and shortcuts. By default, Option + Shift with comma or period switches keyboards, K pauses or resumes and M toggles mouse clicks. Click a shortcut to change it or press Delete while recording to clear it. Combine Command with a second modifier to keep shortcuts like Copy and Paste available. A conflict affects only that shortcut.
- **About** shows the app version and build number, with links to the website, support, privacy policy and sound credits.

### Return sounds

In **Keyboard → Extra sound on Return**, choose a recording to hear it over the normal Return key or keypad Enter. Choose **Off** for the key sound alone. **Only on Shift-Return** keeps the effect quiet when you send a chat message with Return. This setting applies across apps.

The extra sound starts at 75% and goes up to 200%. Release the slider to preview the mix. A new strike gently fades the previous effect. Muting Return or setting its key volume to zero silences both sounds.

### Volume

The tick below each volume slider marks 100%. Release the slider near the tick to snap to 100%. Keyboard, mouse and release volumes go up to 150%. Master and individual key volumes go up to 200%.

### Sound packs

In **Keyboard** and **Mouse**, use the paired arrows or the dropdown to select a sound pack and hear a sample. Play repeats the sample. Pausing suppresses automatic previews. The menu bar picker and global shortcuts change packs silently.

Choose **Remove…** to remove a selected imported pack. Export any keyboard you want to keep first.

- **Keyboard → Import…** accepts Mechvibes v1/v2 and Thock keyboard ZIPs, portable `.clackety` files and older JSON exports. Each import creates a local keyboard. Use packs you have rights to use, with up to 6 MB of uncompressed audio and configuration. Thock imports use the first sample per phase. Supported pack audio includes WAV, MP3, FLAC and Ogg Vorbis.
- **Keyboard → Browse Mechvibes** opens the [keyboard catalog](https://mechvibes.com/sound-packs?type=keyboard) in your browser. Choose **Download zip** and drop the ZIP onto the Keyboard pane. Mouse ZIPs go in the Mouse pane.
- **Keyboard → Export…** saves a portable `.clackety` file up to 8.5 MB. Double-click it on Mac or use **Import pack** in the Chrome extension to open it with its key edits and recordings.

Sound settings are in local user defaults. The direct download stores imported layouts and recordings in `~/Library/Application Support/Clackety/`. The Mac App Store build uses the same relative path inside its sandbox. See [support](https://clackety.dev/support#data) for both locations. Physical key codes are used for playback and held-key tracking. No typing history is saved. The app makes no network requests. Turning the switch off removes the event tap.

## Verification

```sh
desktop/dist/Clackety.app/Contents/MacOS/Clackety --test --output --bench
```

The local build runs offline render, file compatibility, and synthetic input checks before replacing the app. Add `--layout path/to/export.clackety` to the executable test command to verify an export. Adding `--export path/to/test.clackety` writes a new test file with edits to A and B. The optional output check sends silence to the default and explicitly selected output paths. The benchmark measures a 48-voice mix with 512 frames, excluding device and input latency.

Run `pnpm test:desktop` to build a disposable [universal app](https://developer.apple.com/documentation/apple-silicon/building-a-universal-macos-binary) with its own bundle ID. The script archives and extracts the app, verifies the signature and both architectures, and runs the tests on the extracted executable. Apple silicon Macs with Rosetta installed also run the Intel build.

The input tap and note queue run on a dedicated thread. Keyboard edits swap sound data while notes already playing keep their original recordings. The output parks after a minute without sound and wakes on demand. The optional output test reports submission and first callback times separately. Both exclude physical input and speaker latency.

## Prepare a Mac App Store release

Set the marketing version and a new build number in `desktop/Info.plist`. Run `pnpm archive:store` from the repository root with full Xcode selected. The script prepares the offline sound library, decoder and privacy manifest, then uses Xcode to archive both architectures. It checks signatures, sandbox entitlements, resources and dSYMs. A disposable copy runs the import, export, input and audio checks under its own sandbox identity.

Open `desktop/dist/Clackety-Store-<version>-<build>.xcarchive` in Xcode Organizer. Choose **Distribute App → App Store Connect** and the team that owns `dev.clackety.mac`. Preserve the build number when uploading. Xcode applies distribution signing at this step. Keep the archive and symbols for diagnostics.

After processing, select the build in App Store Connect. Verify previews before granting Input Monitoring, then test typing in another app, mouse clicks, importing a file and exporting a keyboard on a clean Mac or in TestFlight. Use [support](https://clackety.dev/support) and [privacy](https://clackety.dev/privacy#mac) for the product page. Keep the store package separate from the direct download.

## Prepare a direct download

Use one **Developer ID Application** signing identity for your team’s Mac apps. If this Mac already has a valid identity, skip certificate creation. If several are available, set `CLACKETY_SIGN_IDENTITY` to the desired hash from `security find-identity -v -p codesigning`.

### Set up a new signing Mac

1. In Keychain Access on the build Mac, [create a certificate signing request](https://developer.apple.com/help/account/certificates/create-a-certificate-signing-request/) and save it to disk. If a request already exists for this Mac, reuse it. Keep the private key in Keychain.
2. Ask the team’s **Account Holder** to select **Developer ID Application** in [Apple Certificates](https://developer.apple.com/account/resources/certificates/add), upload the `.certSigningRequest` and download the `.cer`. Only the [Account Holder can issue a local Developer ID certificate](https://developer.apple.com/help/account/certificates/create-developer-id-certificates/). Double-click the returned `.cer` on the Mac that generated the request. An Account Holder working directly on the build Mac can instead use Xcode → Settings → Accounts → Manage Certificates.
3. Confirm the identity appears in `security find-identity -v -p codesigning`. If the key is present but the chain is incomplete, install the matching [Apple Developer ID intermediate](https://www.apple.com/certificateauthority/) in the login Keychain. Leave system trust settings unchanged.

### Sign and notarize with Xcode

Use this option when you’re signed into the team in Xcode. It uses the existing Apple Account session.

1. Run `pnpm archive:mac`. Open the generated `.xcarchive` in Xcode. It contains a locally signed universal app for Organizer only.
2. Select **Distribute App → Custom → Direct Distribution → Upload**. Confirm the destination says **Send to Apple notary service**. Choose the paid team, manual signing and the team's Developer ID Application certificate. Review the app and version, then upload.
3. After Organizer shows the app is notarized, choose **Export Notarized App**. Run `pnpm release:mac --from-xcode /path/to/Clackety.app` on the exported app. This verifies the team, bundle ID, version and both CPU architectures, attaches the ticket and checks the final ZIP without another submission.

### Sign and notarize from Terminal

Double-click **Set up signing.command** in Finder or run `pnpm setup:mac`. Enter your Apple Account email. Generate an [app-specific password](https://account.apple.com/) and enter it in Apple's secure Terminal prompt. The tool uses the certificate's team ID and saves a Keychain profile named `clackety`. To reuse an existing profile, skip setup and set `CLACKETY_NOTARY_PROFILE` to its name. Run `pnpm check:mac` to verify the local identity and notarization credentials. Setup and verification never submit an app.

When the build is ready for submission to [Apple's notary service](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow), run the following command.

```sh
pnpm release:mac
```

The command builds a universal app, signs it with the hardened runtime and secure timestamp, runs the archive tests and submits it to Apple. If waiting is interrupted, use `pnpm release:mac --resume` with the original files. The receipt binds the submission to the team, version, build and archive checksum. For a rejected submission, inspect `xcrun notarytool log <submission-id> --keychain-profile clackety`, correct the cause and increase `CFBundleVersion` before rebuilding.

### Verify the download

After acceptance, the script staples the ticket and checks the extracted ZIP with codesign, lipo, stapler and Gatekeeper. It leaves the development copy and its Input Monitoring identity in place. Test the final `desktop/dist/mac-v<version>/Clackety.zip` on a clean Mac, including the Input Monitoring prompt and relaunch. Attach that ZIP and `SHA256SUMS` to the matching GitHub release before deploying the homepage. The intermediate `Clackety-for-notarization.zip` has no stapled ticket.

## Scheduling experiment

Run the silent Swift scheduling probe on a Mac with command line tools installed.

```sh
swiftc -O desktop/Latency.swift -o /tmp/clackety-latency
/tmp/clackety-latency
```

The probe opens the default output for two three-second runs. It leaves hardware settings alone, emits zeros and requires no access to keyboard events or microphone input.

## Method

Compare the default output Audio Unit render callback with three 256-frame AudioQueue buffers at the device rate. The queue configuration follows [Thock's SoundManager](https://github.com/kamillobinski/thock/blob/b64456ea9eb65f945874a57d7ecf062e95af23ce/Thock/Managers/SoundManager.swift) and [default settings](https://github.com/kamillobinski/thock/blob/b64456ea9eb65f945874a57d7ecf062e95af23ce/Thock/Managers/SettingsManager.swift). The queue probe requests the scheduled time of each buffer when enqueuing it. The direct probe reads the render timestamp. After 20 callbacks of warmup, simulate arrivals every 0.1 ms and measure the time to the next callback's first scheduled frame.

Three local runs on built-in MacBook Pro speakers at 48 kHz, with 512 hardware frames, gave the following ranges.

| Output path | Median | 95th percentile |
| --- | ---: | ---: |
| DefaultOutput | 17.46–17.47 ms | 22.26–22.27 ms |
| AudioQueue, three 256-frame buffers | 33.34–33.37 ms | 38.14–38.17 ms |

These are scheduling estimates. Thock also requests a hardware buffer size change, which can reduce latency on a compatible device. The probe excludes input delivery, mixing, sample onset and acoustic delay. It cannot establish an app-to-app speed difference.

The website links to the GitHub release tagged `mac-v<version>`, where the version is `CFBundleShortVersionString` in `desktop/Info.plist`. Attach the final notarized archive as `Clackety.zip` to that release before deploying the site. For example, version 0.1.0 uses `mac-v0.1.0`. The local Vite server serves `desktop/dist/Clackety-local.zip` after `pnpm build:desktop`. The site build never includes this development archive.
