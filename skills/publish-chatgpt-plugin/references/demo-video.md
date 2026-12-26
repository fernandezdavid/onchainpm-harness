# The demo video

One recording of the five positive and three negative cases. OpenAI asks for a link that a reviewer can open. A plain screen recording is enough; it needs no voice or titles.

## Before you record

- Run every case once in the same account, so nothing surprises you.
- **Sign in before you start.** The recording never shows a sign-in page, a code or an inbox.
- Close every other tab and window. ChatGPT's `@` and plugin menus can list open tab titles, and an email tab title can hold a sign-in code. Pick the plugin before the recording starts.
- Turn on Do Not Disturb. Keep the display awake.
- Record only the page area, not the tab bar, the address bar or the desktop.
- If an agent drives the browser, check that its border or badge is not in the picture. Nobody else touches the machine.

## Record

- One new chat for each case. Type the exact prompt from the package.
- Wait for the full answer. Scroll slowly through long ones.
- For a write: show the proposal, the yes, the result, and the undo.

On macOS, `ffmpeg` can record one area of a screen. List the screens first, then set the crop:

```bash
ffmpeg -f avfoundation -list_devices true -i ""
ffmpeg -f avfoundation -capture_cursor 0 -framerate 30 -i "<screen number>:none" \
  -vf "crop=<w>:<h>:<x>:<y>,scale=1920:-2,format=yuv420p" raw.mkv
```

## Edit

- Cut the start and the end. Shorten long waits to about three seconds. `ffmpeg -vf freezedetect=n=-60dB:d=3` finds them.
- Never cut inside an answer. The reviewer must see what the product really said.
- Remove metadata: `-map_metadata -1`.

## Check, then upload

1. Look at frames from the whole file, at least one every two seconds, and at every moment a menu was open. Search for codes, email addresses, tab titles, names and notifications.
2. Get the person's OK for the upload. Upload it as unlisted, with comments off.
3. Open the link in a private window. It must play without a sign-in.
4. Put the link in `review.demo_recording_url` and build the ZIP again.
5. Delete the raw recording when the person agrees. It holds everything you cut.

Browser automation tools can have a small upload limit (10 MB in one case). Encode a smaller copy at the same resolution instead of a lower one.

Record again only when a case changes.
