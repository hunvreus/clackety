# Clackety store listing

Use English and the name Clackety. The manifest supplies the short description and extension version. Suggested category is Just for Fun. Suggested distribution is free and public.

## Detailed description

```text
Give your keyboard a little character. Clackety plays mechanical keyboard sounds as you type in Chrome.

Pick from 23 keyboards, from Cherry MX Black to IBM Buckling Spring. Press Play to hear a sample. Adjust the volume or turn off stereo to center the sound.

Want sound in your notes and email? Choose Some sites, then click Add this site on each one. Choose All sites and grant access if you want sounds wherever Chrome allows extensions to run.

The toolbar key turns orange when Clackety is active on the current site. Pause or resume with the switch or press Alt+Shift+K (Option+Shift+K on Mac).

All sounds are included. No account, tracking, or streaming. Clackety uses key presses and releases to play sounds locally. It never saves or sends what you type. Standard password fields stay silent.
```

- Homepage https://clackety.dev/
- Support https://github.com/hunvreus/clackety/issues
- Privacy policy https://clackety.dev/privacy

## Privacy practices

**Single purpose** — Play mechanical keyboard sounds locally while the user types in editable areas of websites they enable.

### Permission justifications

- **activeTab** — Identify the current site when the user opens the toolbar popup so they can add that site before persistent access has been granted.
- **storage** — Save the selected keyboard, volume, stereo setting, sound switch, play mode and chosen sites in local Chrome storage.
- **scripting** — Register packaged scripts on authorized pages and activate them in existing tabs so a new selection takes effect without reloading.
- **Optional host access** — Users can enable sounds on any HTTP or HTTPS site. Some sites requests access to the chosen site. All sites requests access across HTTP and HTTPS. Access lets Clackety detect typing and play sounds on approved pages.
- **Remote code** — No. The extension bundles its scripts, fonts and sound packs. The Clackety homepage can check installation status locally. It receives only an installed flag.

Review the [data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) and [privacy policy](https://clackety.dev/privacy) before certifying. For disclosure of data used, include User activity (physical key events processed in memory) and Web history (tab URLs for matching and user-selected sites stored locally). Clackety reads no field values and retains no keystroke or browsing history. These data stay on the device. No sale, advertising, unrelated use or credit decisions. Verify each certification against the current dashboard wording.

## Reviewer test instructions

No account or login required.

1. Open https://www.wikipedia.org/ and open Clackety from the extensions menu. Choose a keyboard and press Play. Change Volume, uncheck Stereo and press Play again to hear the centered sound.
2. Select Some sites, click Add this site and allow Chrome's site permission. Type in the search box. The toolbar key should be orange when enabled.
3. Toggle the switch off and type again. Resume with the switch or Alt+Shift+K (Option+Shift+K on Mac) if assigned. With the popup open, check that the switch follows the shortcut. Reopen the popup to verify that Volume and Stereo were saved.
4. To test All sites, choose it with a site still saved, click Allow access to all sites if shown and approve the optional wider access. Switch back to Some sites to verify the saved list. Use regular top-level web pages for testing.

## Submission checklist

1. Use the matching [GitHub extension release](https://github.com/hunvreus/clackety/releases) for `clackety.zip` and `icon-128.png`. Verify them with `shasum -a 256 -c SHA256SUMS`. For a local build, run `pnpm build:store` at the repository root. In the [developer dashboard](https://chrome.google.com/webstore/devconsole), verify the publisher contact email and create a new item with **clackety.zip** only. If the item already exists, use **Package → Upload new package** on that item instead. Google requires an increased manifest version for updates.
2. Use **icon-128.png** and choose one to five screenshots. Use the three 1280×800 screenshots in **images/** in numbered order. The first illustrates the keyboard sounds. The other two show the actual popup with example sites and the pause shortcut. The 440×280 small and 1400×560 marquee promo tiles are optional.
3. Enter the listing, privacy practices, reviewer instructions and distribution choices. Preview the listing. Choose deferred publishing if you want to control when it goes live after review.
4. Once public, configure CLACKETY_STORE_ID for the redesigned site using the assigned ID and deploy it. Verify the store link and installation detection.
