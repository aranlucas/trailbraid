---
name: verify
description: Verify Trailbraid by driving the production build in a headless browser. Import GPX files, move the distance window, remove and undo, save and reopen a session, reload. Use before shipping a change to GPX parsing, the map or profiles, storage or session files; skip for docs-only or test-only changes.
---

# Verify Trailbraid

`pnpm check:ci` covers the suites. This uses the built app with real files. No secrets are needed.

Run everything from the repository root in one zsh or bash shell with Python 3 and lsof.

## Launch

The run builds a copy of your working tree, without ignored files such as `.env.local`, and installs it with a temporary home folder. The checkout, your pnpm store and your settings stay untouched, and two runs can go side by side. The server runs through portless with a private proxy.

```sh
REPO=$PWD RUN= COPY= SUMS= CHECKED= START= SEAL= OWNED= OPENED= APP= PROXY= PORTLESS_PORT= PORTLESS_STATE_DIR= NAME=verify.trailbraid
identity() { printf '%s\n' "$REPO" "$RUN" "$COPY" "$EVIDENCE" "$$" "$OWNED" "$OPENED" "$APP" "$PROXY" "$PORTLESS_PORT" "$PORTLESS_STATE_DIR"; }
prepare_run() {
  EVIDENCE=${VERIFY_EVIDENCE:-$(mktemp -d)} && [ -n "$EVIDENCE" ] && [ ! -L "$EVIDENCE" ] && mkdir -p "$EVIDENCE" &&
    EVIDENCE=$(cd "$EVIDENCE" && pwd -P) && RUN=$(mktemp -d) && [ -n "$RUN" ] && RUN=$(cd "$RUN" && pwd -P) || { RUN=; return 1; }
  COPY=$RUN/app; START=$(identity) && SEAL=$START && printf '%s\n' "$SEAL" > "$RUN/.verify-run"
}
valid_run() {
  [ -n "$RUN" ] && [ -n "$SEAL" ] && [ "$COPY" = "$RUN/app" ] && [ -d "$EVIDENCE" ] && [ ! -L "$EVIDENCE" ] &&
    [ "$(cd "$RUN" && pwd -P)" = "$RUN" ] && [ "$(cd "$EVIDENCE" && pwd -P)" = "$EVIDENCE" ] &&
    [ -f "$RUN/.verify-run" ] && [ ! -L "$RUN/.verify-run" ] && [ "$(identity)" = "$SEAL" ] &&
    printf '%s\n' "$START" | cmp - "$RUN/.verify-run"
}
prepare_run
iso() { env -u PNPM_HOME -u XDG_CONFIG_HOME -u XDG_CACHE_HOME -u XDG_DATA_HOME -u XDG_STATE_HOME HOME="${RUN:?}/home" "$@" < /dev/null; }
files() { (cd "$REPO" && comm -23 <(git ls-files -co --exclude-standard | sort -u) <(git ls-files -d | sort -u)); }
sums() { files | (cd "$REPO" && tr '\n' '\0' | xargs -0 shasum 2> /dev/null); }
port() { node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})'; }
portless() { iso "$COPY/node_modules/.bin/portless" "$@"; }
remember() {
  local row
  row=$(LC_ALL=C ps -p "$1" -o pid=,ppid=,lstart=) && [ "$(printf '%s\n' "$row" | awk '{print $2}')" = "$$" ] || return 1
  OWNED="${OWNED}
$row"; SEAL=$(identity)
}
inspect_run() {
  valid_run && [ -n "$START" ] || return 1
  case "$(command -v ps):$(command -v lsof):$(command -v python3)" in /*:/*:/*) ;; *) return 1 ;; esac
  LC_ALL=C python3 -I - "$$" "$RUN" "$EVIDENCE" "$OWNED" "$1" "$PORTLESS_PORT" <<'PYTHON'
import os, signal, socket, subprocess, sys
shell, run, evidence, saved, action, *ports = sys.argv[1:]
def lines(*args):
    return subprocess.check_output(args, text=True, errors="replace").splitlines()
rows = [line.split(None, 7) for line in lines("ps","-axww","-o","pid=,ppid=,lstart=,command=")]
ps = {r[0]:r for r in rows if len(r)>=7}
cwd, logs, listeners = {}, set(), {}
for line in lines("lsof","-nP","-d","cwd,1,2","-iTCP","-sTCP:LISTEN","-Fpn"):
    if line.startswith("p"): pid = line[1:]
    if line.startswith("f"): fd = line[1:]
    if line.startswith("n"):
        if fd=="cwd": cwd[pid] = line[1:]
        elif line[1:].startswith((run+"/", evidence+"/")): logs.add(pid)
        elif ":" in line: listeners.setdefault(line.rsplit(":",1)[1],set()).add(pid)
for pid in (shell, str(os.getpid())): assert pid in ps and pid in cwd
owned = set()
for row in saved.splitlines():
    if not row: continue
    pid, parent, *start = row.split()
    assert len(start)==5 and int(pid)>1
    if pid in ps:
        assert ps[pid][2:7]==start
        owned.add(pid)
    else:
        try: os.kill(int(pid),0)
        except ProcessLookupError: continue
        sys.exit("Incomplete ps")
while True:
    children = {p for p,r in ps.items() if r[1] in owned} - owned
    if not children: break
    owned.update(children)
for pid in owned: assert (cwd[pid]+"/").startswith(run+"/")
assert logs <= owned and all(p in owned for p,c in cwd.items() if (c+"/").startswith(run+"/"))
assert all(p in owned or all(x not in r[-1] for x in (run+"/log",run+"/app/")) for p,r in ps.items())
for port in filter(None, ports):
    assert listeners.get(port,set()) <= owned
    if port not in listeners:
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            sock.bind(("127.0.0.1",int(port)))
if action=="stop":
    for pid in owned:
        if ps[pid][1] in owned: continue
        current = lines("ps","-ww","-p",pid,"-o","lstart=,command=")
        assert current[0].split(None,5)==ps[pid][2:]
        os.kill(int(pid),signal.SIGTERM)
for pid in owned: print(*ps[pid][:7])
print("complete")
PYTHON
}
snapshot_run() {
  local rows
  rows=$(inspect_run check) && [ "${rows##*complete}" = "" ] && [ -n "$rows" ] && OWNED=${rows%complete} && SEAL=$(identity)
}
proxy_ready() {
  [ ! -L "$RUN/portless" ] && [ ! -L "$RUN/portless/proxy.pid" ] && [ -n "$PROXY" ] &&
    [ "$(cat "$RUN/portless/proxy.pid")" = "$PROXY" ] && portless doctor > "$EVIDENCE/portless.txt" &&
    grep -Fq "PID file points to the responding proxy process: $PROXY" "$EVIDENCE/portless.txt"
}
start_proxy() {
  local i
  valid_run && [ "$PORTLESS_STATE_DIR" = "$RUN/portless" ] && [ ! -L "$PORTLESS_STATE_DIR" ] && [ -n "$PORTLESS_PORT" ] || return 1
  (cd "$COPY" && export HOME=$RUN/home && exec node_modules/.bin/portless proxy start --foreground) > "$EVIDENCE/proxy.log" 2>&1 & PROXY=$!
  remember "$PROXY" || return 1
  for i in {1..50}; do [ -s "$RUN/portless/proxy.pid" ] && proxy_ready && return 0; sleep 0.2; done
  return 1
}
app() { cd "$COPY" && export HOME=$RUN/home && exec node_modules/.bin/portless run --no-worktree --name "$NAME" node_modules/.bin/vite preview; }
start() {
  valid_run && proxy_ready || return 1
  app >> "$EVIDENCE/app.log" 2>&1 < /dev/null & APP=$!
  remember "$APP" || return 1
  URL=$(portless get "$NAME" --no-worktree)
  curl -sf -o /dev/null -w '%{http_code}\n' --retry 40 --retry-delay 1 --retry-all-errors "$URL/"; local answer=$?
  snapshot_run && return "$answer"
}
launch() {
  valid_run && mkdir -p "$EVIDENCE" "$RUN/home" "$COPY" && cp test/fixtures/*.gpx "$EVIDENCE" || return 1
  SUMS=$(sums); files | tar -C "$REPO" -cf - -T - | tar -xf - -C "$COPY" || return 1
  (cd "$COPY" && iso pnpm install --frozen-lockfile && iso pnpm build && iso npm install --silent --prefix "$RUN/cli" @playwright/cli@0.1.27) > "$EVIDENCE/build.log" 2>&1 || return 1
  export PORTLESS_STATE_DIR=$RUN/portless PORTLESS_HTTPS=0 PORTLESS_SYNC_HOSTS=0 CLOUDFLARE_DEV_REGISTRY_PATH=$RUN/registry PORTLESS_PORT=$(port)
  SEAL=$(identity); start_proxy && start
}
launch && echo "launch 0"
```

`200` and `launch 0` mean something answers; Doctor proves that it is this app. If not, read `build.log` and `app.log` in `$EVIDENCE`, clean up and stop.

## Helpers

```sh
browser() { valid_run || return 1; if [ "$1" = open ]; then OPENED=$RUN; SEAL=$(identity); fi; (cd "$EVIDENCE" && iso "$RUN/cli/node_modules/.bin/playwright-cli" -s="${RUN##*/}" "$@"); }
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
  proxy_ready && echo "proxy is ours" &&
    [ "$(portless list --json | jq -r '.routes[] | "\(.hostname) \(.pid)"')" = "$NAME.localhost $APP" ] && echo "route is ours" &&
    [ -n "$SUMS" ] && [ "$SUMS" = "$(sums)" ] && echo "build is current" &&
    curl -sf $URL/ | cmp - "$COPY/.cloudflare/output/v1/workers/default/assets/index.html" && echo "page is this build" &&
    browser open $URL/ > /dev/null && [ "$(browser --raw eval '() => location.origin + " " + document.title')" = "\"$URL Trailbraid\"" ] && echo "browser shows it"
}
doctor() { CHECKED=; snapshot_run || return 1; checks > "$EVIDENCE/doctor.txt" 2>&1 && CHECKED=1; cat "$EVIDENCE/doctor.txt"; [ -n "$CHECKED" ] || { echo "STOP: Doctor failed"; return 1; }; }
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
cleanup() {
  local live i
  [ -n "${START:-}" ] && valid_run || return 1
  # Close this run's browser first: its CLI daemon is not a recorded process, so the snapshot would refuse it.
  if [ -n "$OPENED" ]; then [ "$OPENED" = "$RUN" ] && browser close || return 1; OPENED=; SEAL=$(identity); fi
  for i in {1..10}; do snapshot_run && break; [ "$i" = 10 ] && return 1; sleep 0.5; done
  [ ! -L "$RUN/portless" ] && [ ! -L "$RUN/portless/proxy.pid" ] || return 1
  if [ -e "$RUN/portless/proxy.pid" ]; then [ -n "$PROXY" ] && [ "$(cat "$RUN/portless/proxy.pid")" = "$PROXY" ] || return 1; fi
  for i in {1..10}; do
    live=$(inspect_run stop) || return 1
    [ "$live" = complete ] && break
    sleep 0.5
  done
  [ "$live" = complete ] && valid_run && rm -rf "${RUN:?}" && [ -d "$EVIDENCE" ] && echo "all processes stopped; evidence kept: $EVIDENCE" && git status --short
}
cleanup
```

Use the same shell. Launch saves child PIDs and start times. Cleanup checks their working directories and descendants. An unrelated log writer blocks cleanup. If ownership or inspection fails, keep the run and logs for inspection. Never retry with a guessed PID.

## Report

Give each step you ran, the `look` line that proves it, console errors and the evidence path. Say that this ran on local assets: the deployed site and browsers other than Chrome were not covered.
