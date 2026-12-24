# Import routes

The atlas opens with two demo routes and holds up to four. The user adds GPX files, removes routes, and can undo each change.

## Sub-features

- Import a track, with its distance and ascent
- Tracks with gaps, and tracks without elevation
- Refuse broken files and a fifth route
- Remove and undo
- Route coordinates stay in the browser

## How to get to it (user POV)

Press **Import GPX**, or **+** beside **Routes**, and choose a file. **×** beside a route removes it. **Undo route change** brings it back.

## Driving it with @playwright/cli

Preconditions: the baseline in [README.md](README.md).

1. Import a track of 2.2 km that climbs 20 m. `*Fixture walk 2.2 km · 20 m ascent` joins the list.

   ```sh
   fresh; add walk.gpx
   ```

2. Import a file without coordinates. The message is `Every GPX point needs coordinates.` and the list does not change.

   ```sh
   add invalid.gpx
   ```

3. Remove the route, then undo. It leaves the list and comes back.

   ```sh
   tap 'Remove Fixture walk'; look; tap 'Undo route change'; look
   ```

4. Import a track in three separate legs. `Split walk` is 6.7 km with 30 m ascent: the gaps are not counted. `split.png` shows three short lines with empty space between them.

   ```sh
   fresh; tap 'Comparing routes'; add split.gpx
   quiet screenshot --full-page --filename=split.png
   ```

5. Import a track without elevation. It says `Unknown ascent`, not 0. The atlas now holds four routes.

   ```sh
   sed 's/<ele>[^<]*<.ele>//g' "$EVIDENCE/walk.gpx" > "$EVIDENCE/flat.gpx"; add flat.gpx
   ```

6. Import a fifth. The message is `This atlas holds four routes. Remove one before importing.` and there are still four.

   ```sh
   add walk.gpx
   ```

7. Import again while recording every request that carries a body or leaves this app. A test request goes first, to prove that the recorder works. Only `POST …/control` is listed: no route left the browser.

   ```sh
   pw --raw run-code "async page => { const sent = []; page.on('request', r => { if (r.postData() || !r.url().startsWith('$URL/')) sent.push(r.method() + ' ' + r.url()); }); await page.evaluate(() => fetch('/control', { method: 'POST', body: 'x' })); await page.getByRole('button', { name: 'Remove Split walk' }).click(); await page.locator('input[accept*=gpx]').setInputFiles('split.gpx'); await page.getByRole('button', { name: 'Split walk 6.7 km' }).waitFor(); return sent; }"
   ```

## Gotchas

- `Fixture walk` and `Split walk` lie at 0°, 0°, far from the demo routes. Next to them every route shrinks to a dot, so step 4 turns comparing off first.
