---
name: verify
description: Verify Trailbraid by driving the production build in a headless browser. Import GPX files, move the distance window, remove and undo, save and reopen a session, reload. Use before shipping a change to GPX parsing, the map or profiles, storage or session files; skip for docs-only or test-only changes.
---

# Verify Trailbraid

`pnpm check:ci` covers the suites. This uses the built app with real files. No secrets are needed.

## Launch

```sh
OUT=$(mktemp -d); echo $OUT
pnpm install --frozen-lockfile && pnpm build
cp test/fixtures/*.gpx $OUT/
node_modules/.bin/vite preview --host 127.0.0.1 --port 4174 --strictPort > $OUT/app.log 2>&1 & echo $! > $OUT/app.pid
curl -s -o /dev/null -w '%{http_code}\n' --retry 20 --retry-delay 1 --retry-connrefused http://127.0.0.1:4174/
pw() { (cd $OUT && npx -y @playwright/cli@latest -s=trailbraid "$@"); }
tap() { pw --raw click "getByRole('button', { name: '$1' })"; }
look() { pw --raw eval '() => [[...document.querySelectorAll("button[aria-pressed]")].map(b => (b.ariaPressed === "true" ? "*" : "") + (b.ariaLabel ?? b.textContent.trim())).join("; "), document.querySelector(".explore .row span")?.textContent, document.querySelector("[role=status]")?.textContent].join(" | ")'; }
pw open http://127.0.0.1:4174/
```

Ready when curl prints `200` and `look` lists the demo routes. `*` marks the selected route. A new shell needs `OUT` and the functions again; the browser session survives.

## Drive

`walk.gpx` is 2.2 km with 20 m ascent. Check your numbers against the file, not against the app.

```sh
look
pw screenshot --full-page --filename=map.png
# Import a file: "*Fixture walk 2.2 km · 20 m ascent" joins the list; a reload keeps it
tap 'Import another route' && pw --raw upload walk.gpx && look
pw --raw reload && look
# A broken file: "Every GPX point needs coordinates.", list unchanged
tap 'Import another route' && pw --raw upload invalid.gpx && look
# Remove, then undo
tap 'Remove Fixture walk' && look
tap 'Undo route change' && look
# Select a route, set a 2 to 4 km window, save the session, wreck it, reopen it
tap 'Ridge Traverse 10' && pw --raw fill "getByLabel('Window start')" 2 && pw --raw fill "getByLabel('Window end')" 4 && look
pw screenshot --full-page --filename=atlas.png
tap 'Save session' && tap 'Remove Ridge Traverse' && look
SESSION=$(cd $OUT && ls .playwright-cli/*.json | head -1); echo $SESSION
tap 'Open session' && pw --raw upload $SESSION && tap 'Replace atlas' && look
# Phone: true means no sideways scroll
pw resize 390 844
pw --raw eval '() => document.documentElement.scrollWidth <= innerWidth'
pw screenshot --full-page --filename=phone.png
pw console warning
```

Open the screenshots. `map.png` must draw both demo routes. `atlas.png` must shade 2 to 4 km on every profile; its routes shrink to dots because Fixture walk lies at 0°, 0°, far from the others.

Then try to break your change:

- Import `split.gpx`: "Split walk", 6.7 km and 30 m ascent. The gaps between its three legs must not be drawn or counted.
- Import a GPX without `<ele>`. Ascent must read as unknown, not 0.
- Import until the atlas holds four routes, then once more. The fifth must be refused with a message.
- Push **Window start** past **Window end**. The window must stay valid.
- Open `{"version":1,"routes":[]}` as a session. Expect "not a readable Trailbraid session" and an unchanged atlas.
- Run `pw localstorage-set trailbraid.atlas.v1 bad` and reload. Expect the demo routes and a recovery message.

## Clean up

```sh
pw close; kill $(cat $OUT/app.pid)
```

## Report

Give each step you ran, the `look` line that proves it, console errors, and the screenshot paths in `$OUT`. If the build or launch failed, quote the error from `$OUT/app.log`.
