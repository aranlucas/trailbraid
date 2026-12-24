---
name: verify
description: Verify Trailbraid by driving the production build in a headless browser. Import GPX files, move the distance window, remove and undo, save and reopen a session, reload. Use before shipping a change to GPX parsing, the map or profiles, storage or session files; skip for docs-only or test-only changes.
---

# Verify Trailbraid

`pnpm check:ci` covers the suites. This uses the built app with real files. No secrets are needed.

Run everything from the repository root in one zsh or bash shell.

## Launch

The server runs through portless, as `pnpm dev` does, but with a private proxy and a scratch home folder. Two runs can share a machine from two checkouts. Vite allows one preview per checkout.

```sh
EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)}; RUN=$(mktemp -d); NAME=verify.trailbraid
export PORTLESS_STATE_DIR=$RUN/portless PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 CLOUDFLARE_DEV_REGISTRY_PATH=$RUN/registry
export PORTLESS_PORT=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
portless() { HOME=$RUN/home node_modules/.bin/portless "$@"; }
app() { export HOME=$RUN/home; exec node_modules/.bin/portless run --no-worktree --name $NAME node_modules/.bin/vite preview; }
launch() {
  mkdir -p "$EVIDENCE" "$RUN/home" && cp test/fixtures/*.gpx "$EVIDENCE" &&
    pnpm install --frozen-lockfile && pnpm build || return 1
  app > "$EVIDENCE/app.log" 2>&1 < /dev/null & APP=$!
  URL=$(portless get $NAME --no-worktree)
  curl -sf -o /dev/null -w '%{http_code}\n' --retry 40 --retry-delay 1 --retry-all-errors $URL/
}
launch; echo "launch $?"
```

`200` and `launch 0` mean the app answers. If not, read `$EVIDENCE/app.log` and stop.

## Helpers

```sh
HOME=$RUN/home npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27
pw() { (cd "$EVIDENCE" && HOME=$RUN/home "$RUN/cli/node_modules/.bin/playwright-cli" -s=verify-$APP "$@"); }
quiet() { local out; out=$(pw --raw "$@") || { echo "FAILED: $*"; echo "$out"; return 1; }; }
tap() { quiet click "getByRole('button', { name: '$1' })"; }
set_to() { quiet fill "getByLabel('$1')" $2; }
add() { tap 'Import another route' && quiet upload $1; look; }
look() { pw --raw eval '() => [[...document.querySelectorAll("button[aria-pressed]")].map(b => (b.ariaPressed === "true" ? "*" : "") + (b.ariaLabel ?? b.textContent.trim())).join("; "), document.querySelector(".explore .row span")?.textContent, document.querySelector("[role=status]")?.textContent].join(" | ")'; }
fresh() { quiet localstorage-clear; quiet reload; look; }
quiet open $URL/; look
```

`look` prints the routes, the distance window and the message. `*` marks the selected route. It must list `Fern Loop` and `Ridge Traverse`. `fresh` goes back to those two demo routes. Any `FAILED:` line is a finding.

## Doctor

```sh
portless doctor > "$EVIDENCE/portless.txt" && echo "proxy is ours"
[ "$(portless list --json | jq -r '.routes[] | "\(.hostname) \(.pid)"')" = "$NAME.localhost $APP" ] && echo "route is ours"
BUILT=.cloudflare/output/v1/workers/default/assets/index.html
[ -f $BUILT ] && [ -z "$(find src public index.html package.json pnpm-lock.yaml tsconfig.json *.config.ts -newer $BUILT)" ] && echo "build is current"
curl -sf $URL/ | cmp -s - $BUILT && echo "this checkout's build"
```

Expect all four lines. If one is missing, do not drive this instance.

## Drive

[features/README.md](features/README.md) lists each feature. Run the files your change touches, or all three for a change to shared code, storage or the build.

## Evidence

Everything goes in `$EVIDENCE`, outside the repository. Open every screenshot. Pair each action with its `look` line, and check saved files as well as the screen.

## Clean up

```sh
pw close
kill $APP; wait $APP
portless list --json; portless proxy stop
rm -rf "${RUN:?}"
ls "$EVIDENCE"; echo "evidence: $EVIDENCE"; git status --short
```

Expect `{"routes":[]}` and `Proxy stopped.` Keep `$EVIDENCE`. The checkout must show only your own changes.

## Report

Give each step you ran, the `look` line that proves it, console errors and the evidence path. Say that this ran on local assets: the deployed site and browsers other than Chrome were not covered.
