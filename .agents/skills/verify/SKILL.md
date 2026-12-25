---
name: verify
description: Verify Trailbraid by driving the production build in a headless browser. Import GPX files, move the distance window, remove and undo, save and reopen a session, reload. Use before shipping a change to GPX parsing, the map or profiles, storage or session files; skip for docs-only or test-only changes.
---

# Verify Trailbraid

`pnpm check:ci` covers the suites. This uses the built app with real files. No secrets are needed.

Run everything from the repository root in one zsh or bash shell.

## Launch

The run builds a copy of your working tree, without ignored files such as `.env.local`, and installs it with a temporary home folder. The checkout, your pnpm store and your settings stay untouched, and two runs can go side by side. The server runs through portless with a private proxy.

```sh
REPO=$PWD; EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)}; RUN=$(mktemp -d) && : > "$RUN/.verify-run" || RUN=; COPY=$RUN/app NAME=verify.trailbraid APP= CHECKED=
iso() { env -u PNPM_HOME -u XDG_CONFIG_HOME -u XDG_CACHE_HOME -u XDG_DATA_HOME -u XDG_STATE_HOME HOME="${RUN:?}/home" "$@" < /dev/null; }
files() { (cd "$REPO" && comm -23 <(git ls-files -co --exclude-standard | sort -u) <(git ls-files -d | sort -u)); }
sums() { files | (cd "$REPO" && tr '\n' '\0' | xargs -0 shasum 2> /dev/null); }
port() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
portless() { iso "$COPY/node_modules/.bin/portless" "$@"; }
tree() { local p; for p in $(pgrep -P $1); do echo $p; tree $p; done; }
track() { ps -ww -o pid=,lstart=,command= -p "$( (echo $1; tree $1) | paste -sd, -)" >> "$RUN/procs"; }
strays() { ps -axww -o pid=,lstart=,command= | grep -F "${RUN:?}/" | grep -vF 'grep -F' >> "$RUN/procs"; }   # runs from this run's folder, but Launch was interrupted before it was recorded
alive() { ps -ww -o pid=,lstart=,command= -p "$(awk '{print $1}' "$RUN/procs" | sort -u | paste -sd, -)" 2> /dev/null | grep -Fxf "$RUN/procs" | awk '{print $1}'; }
app() { cd "$COPY" && export HOME=$RUN/home && exec node_modules/.bin/portless run --no-worktree --name $NAME node_modules/.bin/vite preview; }
start() {
  app >> "$EVIDENCE/app.log" 2>&1 < /dev/null & APP=$!
  URL=$(portless get $NAME --no-worktree)
  curl -sf -o /dev/null -w '%{http_code}\n' --retry 40 --retry-delay 1 --retry-all-errors $URL/; local answer=$?
  track $APP; return $answer
}
launch() {
  [ -n "$RUN" ] && mkdir -p "$EVIDENCE" "$RUN/home" "$COPY" && : > "$RUN/procs" && cp test/fixtures/*.gpx "$EVIDENCE" || return 1
  SUMS=$(sums); files | tar -C "$REPO" -cf - -T - | tar -xf - -C "$COPY" || return 1
  (cd "$COPY" && iso pnpm install --frozen-lockfile && iso pnpm build && iso npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27) > "$EVIDENCE/build.log" 2>&1 || return 1
  export PORTLESS_STATE_DIR=$RUN/portless PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 CLOUDFLARE_DEV_REGISTRY_PATH=$RUN/registry PORTLESS_PORT=$(port)
  start
}
launch; echo "launch $?"
```

`200` and `launch 0` mean something answers; Doctor proves that it is this app. If not, read `build.log` and `app.log` in `$EVIDENCE`, clean up and stop.

## Helpers

```sh
browser() { (cd "$EVIDENCE" && iso "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@"); }
pw() { [ -n "$CHECKED" ] || { echo "STOP: Doctor has not passed" >&2; return 1; }; browser "$@"; }
quiet() { local out; out=$(pw --raw "$@") || { echo "FAILED: $*"; echo "$out"; return 1; }; }
tap() { quiet click "getByRole('button', { name: '$1' })"; }
set_to() { quiet fill "getByLabel('$1')" $2; }
add() { tap 'Import another route' && quiet upload $1; look; }
look() { pw --raw eval '() => [[...document.querySelectorAll("button[aria-pressed]")].map(b => (b.ariaPressed === "true" ? "*" : "") + (b.ariaLabel ?? b.textContent.trim())).join("; "), document.querySelector(".explore .row span")?.textContent, document.querySelector("[role=status]")?.textContent].join(" | ")'; }
fresh() { quiet localstorage-clear; quiet reload; look; }
```

`look` prints the routes, the distance window and the message. `*` marks the selected route. It must list `Fern Loop` and `Ridge Traverse`. `fresh` goes back to those two demo routes. Any `FAILED:` line is a finding.

## Doctor

```sh
checks() {
  portless doctor > "$EVIDENCE/portless.txt" && echo "proxy is ours" &&
    [ "$(portless list --json | jq -r '.routes[] | "\(.hostname) \(.pid)"')" = "$NAME.localhost $APP" ] && echo "route is ours" &&
    [ -n "$SUMS" ] && [ "$SUMS" = "$(sums)" ] && echo "build is current" &&
    curl -sf $URL/ | cmp - "$COPY/.cloudflare/output/v1/workers/default/assets/index.html" && echo "page is this build" &&
    browser open $URL/ > /dev/null && [ "$(browser --raw eval '() => location.origin + " " + document.title')" = "\"$URL Trailbraid\"" ] && echo "browser shows it"
}
doctor() { CHECKED=; checks > "$EVIDENCE/doctor.txt" 2>&1 && CHECKED=1; cat "$EVIDENCE/doctor.txt"; [ -n "$CHECKED" ] || { echo "STOP: Doctor failed"; return 1; }; }
doctor
look
```

Expect all five lines, then the page. The checks stop at the first that fails, and `pw` and its helpers refuse to run until all have passed.

## Drive

[features/README.md](features/README.md) lists each feature. Run the files your change touches, or all three for a change to shared code, storage or the build.

## Evidence

Everything goes in `$EVIDENCE`, outside the repository. Open every screenshot. Pair each action with its `look` line, and check saved files as well as the screen.

## Clean up

```sh
[ -n "$APP" ] && { browser close; strays; [ -s "$PORTLESS_STATE_DIR/proxy.pid" ] && portless proxy stop; }
alive | xargs kill 2> /dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do [ -z "$(alive)" ] && break; sleep 0.5; done
alive | xargs kill -9 2> /dev/null; sleep 0.2; [ -z "$(alive)" ] && echo "all processes stopped"
[ -f "${RUN:?}/.verify-run" ] && rm -rf "$RUN"
ls "$EVIDENCE"; echo "evidence: $EVIDENCE"; git status --short
```

Expect `Proxy stopped.` and `all processes stopped`. This also works after a crash: it stops the processes in `$RUN/procs` and any other that runs from `$RUN`. Keep `$EVIDENCE`. The checkout must show only your own changes.

## Report

Give each step you ran, the `look` line that proves it, console errors and the evidence path. Say that this ran on local assets: the deployed site and browsers other than Chrome were not covered.
