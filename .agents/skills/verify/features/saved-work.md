# Saved work

The atlas saves itself in the browser. The user can also save a session file, open it later, and export route notes.

## Sub-features

- Routes survive a reload
- Save a session, preview it, then replace the atlas
- Refuse a file that is not a session
- Export notes
- Recover from damaged storage

## How to get to it (user POV)

Use **Save session**, **Open session** and **Export notes** in the header. Opening shows a preview first; **Replace atlas** confirms it.

## Driving it with @playwright/cli

Preconditions: the baseline in [README.md](README.md). Downloads land in `$EVIDENCE/.playwright-cli`.

1. Import a route and reload. `Fixture walk` is still listed.

   ```sh
   fresh; add walk.gpx; quiet reload; look
   ```

2. Set a window and save the session. The file holds three routes and the window `{"from":2,"to":4}`.

   ```sh
   tap 'Ridge Traverse 10'; set_to 'Window start' 2; set_to 'Window end' 4; tap 'Save session'; look
   SESSION=.playwright-cli/trailbraid-session.json; jq -c '[(.atlas.routes | length), .window]' "$EVIDENCE/$SESSION"
   ```

3. Change the atlas, then open the session. The preview appears and the list does not change until you confirm. After that, Ridge Traverse is back and selected, and the window is `2.0 – 4.0 km`.

   ```sh
   tap 'Remove Ridge Traverse'; set_to 'Window end' 8; look
   tap 'Open session'; quiet upload $SESSION; look
   pw --raw eval '() => document.querySelector("[aria-label=\"Session preview\"]").innerText'
   tap 'Replace atlas'; look
   ```

4. Open a file with no session in it. The message is `This is not a readable Trailbraid session file.` and the atlas does not change.

   ```sh
   echo '{"version":1,"routes":[]}' > "$EVIDENCE/bad.json"
   tap 'Open session'; quiet upload bad.json; look
   ```

5. Export notes. The file gives Fixture walk 2.22 km, 20 m up and 10 m down, as in the GPX file.

   ```sh
   tap 'Export notes'; jq -c '.routes[] | [.name, .distance, .ascent, .descent]' "$EVIDENCE/.playwright-cli/trailbraid-notes.json"
   ```

6. Damage the saved atlas and reload. The demo routes load with `Saved atlas was unreadable.`

   ```sh
   quiet localstorage-set trailbraid.atlas.v1 bad; quiet reload; look
   ```

## Gotchas

- Undo lasts for one visit. After a reload the button is disabled.
- A second download in the same run may get a different file name. Delete the old one, or start a new run.
