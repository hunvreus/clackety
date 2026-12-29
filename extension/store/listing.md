# Clackety for Chrome

Use English and the name Clackety. The manifest supplies the short description and extension version. Suggested category is Just for Fun. Suggested distribution is free and public.

## Detailed description

```text
Give your keyboard a little character. Clackety for Chrome plays mechanical keyboard sounds as you type.

Pick from 23 keyboards, from Cherry MX Black to IBM Buckling Spring. Press Play to hear a sample. Adjust the volume in the popup. Open Settings to fine-tune the pitch and stereo width.

Customize a single key or a group of keys. Mix sounds from different packs, change pitch and volume, mute a key or use your own recording. Choose Settings → Keyboard → Import and open a Mechvibes or Thock keyboard ZIP, or open a saved Clackety keyboard.

Preview five built-in mouse sounds or import a mouse ZIP in Settings → Mouse and turn on mouse clicks when you find one you like. Adjust key and mouse release volumes separately. Add a sound on Enter or just Shift+Enter. Pause for a few minutes or mute while media plays on the page.

Want sound in your notes and email? Choose Some sites, then click Add this site on each one. Choose All sites and grant access if you want sounds wherever Chrome allows extensions to run.

The toolbar key turns orange when Clackety is active on the current site. Pause or resume with the switch or press Alt+Shift+K (Option+Shift+K on Mac).

All built-in sounds are included. No account, tracking, or streaming. Clackety uses key presses and releases to play sounds locally. It never saves or sends what you type. Standard password fields stay silent.
```

- Homepage https://clackety.dev/
- Support https://github.com/hunvreus/clackety/issues
- Privacy policy https://clackety.dev/privacy

## Privacy practices

**Single purpose** — Play local sounds for typing in editable areas and optional mouse clicks on websites the user enables.

### Permission justifications

- **activeTab** — Identify the current site when the user opens the toolbar popup so they can add that site before persistent access has been granted.
- **storage** — Save keyboard edits and recordings, sound settings, play mode and chosen sites locally.
- **unlimitedStorage** — Keep multiple user-imported audio packs and per-key clips on this device, even when their combined size exceeds the default local storage quota.
- **alarms** — Refresh toolbar status when the user’s pause timer ends.
- **scripting** — Register packaged scripts on authorized pages and activate them in existing tabs so a new selection takes effect without reloading.
- **Optional host access** — Choosing **Some sites** requests access to each selected site. Choosing **All sites** requests access across HTTP and HTTPS. Clackety uses this access to detect typing and play sounds on approved pages.
- **Remote code** — The extension bundles its scripts, fonts and sound packs. The Clackety homepage can check installation status locally. The reply only confirms installation. Browse Mechvibes opens the catalog in a separate tab.

Review the [data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) and [privacy policy](https://clackety.dev/privacy) before certifying. For disclosure of data used, include User activity (keyboard events, optional mouse events and media playback state processed in memory) and Web history (tab URLs for matching and user-selected sites stored locally). Clackety reads no field values and retains no keystroke or browsing history. These data stay on the device. No sale, advertising, unrelated use or credit decisions. Verify each certification against the current dashboard wording.

## Reviewer test instructions

No account or login required.

1. Open https://www.wikipedia.org/ and open Clackety from the extensions menu. Choose a keyboard and press Play to hear a sample. Change Volume, open Settings → Playback, set Stereo width to Mono and go back to Keyboard to press Play to hear the centered sound.
2. Return to the Wikipedia tab and reopen Clackety. Select Some sites, click Add this site and allow Chrome's site permission. Type in the search box. The toolbar key should be orange when enabled.
3. Toggle the switch off and type again. Resume with the switch or Alt+Shift+K (Option+Shift+K on Mac) if assigned. With the popup open, check that the switch follows the shortcut. Reopen the popup to check Volume and open Settings → Playback to verify that Stereo width was saved.
4. To test All sites, choose it with a site still saved, then approve Chrome’s permission prompt if shown. Switch back to Some sites to verify the saved list. Use regular top-level web pages for testing.
5. Choose Settings → Keyboard → Customize Keys, select a key and change its sound. Choose Done. Export the file, reset the key and import the file again. Verify that the saved sound is restored.
6. Open Settings → Mouse and preview a mouse sound. Turn on Play mouse clicks, then turn it off. Return to the popup, choose a duration under Pause, then open the same menu and choose Resume.

## Submission checklist

1. Use the matching [GitHub extension release](https://github.com/hunvreus/clackety/releases) for `clackety.zip` and `icon-128.png`. Verify them with `shasum -a 256 -c SHA256SUMS`. For a local build, run `pnpm build:store` at the repository root. In the [developer dashboard](https://chrome.google.com/webstore/devconsole), open the existing Clackety item and use **Package → Upload new package**. Google requires an increased manifest version for updates.
2. Use **icon-128.png** and the five 1280×800 screenshots in **images/**. Lead with **01-keyboards** and **02-sites**, then show **05-customize**, **04-sound** and **03-pause**. The site names are examples. The 440×280 small and 1400×560 marquee promo tiles are optional.
3. Enter the listing, privacy practices, reviewer instructions and distribution choices. Preview the listing. Use automatic publication for a standard release.
4. Submit for review. Once approved, verify the store version and installation detection at https://clackety.dev/.
