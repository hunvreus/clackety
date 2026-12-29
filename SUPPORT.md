# Clackety support

Get help with [Clackety for Mac](#mac) or [Clackety for Chrome](#chrome). For a private reply, email [hunvreus@gmail.com](mailto:hunvreus@gmail.com?subject=Clackety%20support).

## Clackety for Mac

### Where is Clackety?

Look for the Return key in the menu bar. If the menu bar is crowded, open Clackety again from Applications to show the controls. Click the play button next to a keyboard to preview it.

### I can hear the preview but typing is silent

1. Turn on Clackety at the top of the menu.
2. In **System Settings → Privacy & Security → Input Monitoring**, enable Clackety. If macOS asks, quit and reopen the app.
3. Type in a regular document, such as a new note. Secure keyboard entry may prevent typing sounds.
4. If paused, open the menu beside the switch and choose **Resume**. Check the output device, master volume and automatic pauses in **Settings → Playback**. On older versions, look under **Sound** and **General**.

If you switched between the direct download and the Mac App Store, keep a single copy in Applications. If necessary, remove the old entry from Input Monitoring, then use the plus button to choose the copy you now use.

### I hear each key twice

If you run the Mac app and the Chrome extension together, pause the extension in Chrome. Clackety for Mac already plays sounds across apps.

### How do I move a custom keyboard?

In **Settings → Keyboard**, select the keyboard and choose **Export…**. Open the resulting `.clackety` file on another Mac or import it in Chrome. Choose **Import** to add keyboard ZIPs. Use **Settings → Mouse** for mouse packs.

### Remove local data

To remove one imported pack, select it in **Settings → Keyboard** or **Settings → Mouse** and click **Remove…**. Export any keyboard you want to keep first.

To clear all local data or remove packs on older versions, quit Clackety. In Finder, choose **Go → Go to Folder** and paste the path for your version.

- **Mac App Store** — `~/Library/Containers/dev.clackety.mac/Data/Library/Application Support/Clackety/`
- **Direct download** — `~/Library/Application Support/Clackety/`

Move the matching `Keyboard-…json` or `Mouse-…json` file to the Trash. Older versions may have saved a keyboard as `Layout.json`. The folder may be absent if you have never imported a pack.

To clear preferences and per-key edits too, move only the `dev.clackety.mac.plist` file from the appropriate Preferences folder to the Trash while Clackety is closed. Log out and back in before reopening Clackety. Files you exported elsewhere are unaffected.

- **Mac App Store** — `~/Library/Containers/dev.clackety.mac/Data/Library/Preferences/`
- **Direct download** — `~/Library/Preferences/`

## Clackety for Chrome

Open Clackety on a regular website. Choose **Some sites → Add this site** and approve access, or choose **All sites**. Type in a text field. Standard password fields and protected Chrome pages stay silent.

Open **Settings** to adjust keyboard, mouse and playback levels. Choose **Keyboard → Customize Keys…** to change individual keys. Choose **Done** to save or **Cancel** to discard edits. Under **Mouse → Import…**, you can add a Mechvibes or Thock ZIP with both left and right clicks. If the extension was just installed or updated, refresh the page and try again.

## Still need help?

[Email support](mailto:hunvreus@gmail.com?subject=Clackety%20support) or [report an issue on GitHub](https://github.com/hunvreus/clackety/issues). Include your macOS or Chrome version and whether the preview plays. GitHub issues are public. Keep private information out of reports.
