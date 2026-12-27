// Exercise the actual guide in disposable sessions. Stub process inspection so a failed check
// can never signal a real app or stop a developer's proxy.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";

const guide = readFileSync(join(import.meta.dirname, "../.agents/skills/verify/SKILL.md"), "utf8");

function block(name: string) {
  const section = guide.split("## " + name + "\n")[1]?.split("\n## ")[0] ?? "";
  const script = /```sh\n([\s\S]*?)```/u.exec(section)?.[1];

  if (!script) {
    throw new Error(`Missing shell instructions in ${name}`);
  }

  return script;
}

const launch = block("Launch");
const cleanup = block("Clean up");
const end = launch.indexOf("\nproxy_ready() {");

if (end < 0) {
  throw new Error("Cannot isolate session setup from the live launch");
}

const setup = launch.slice(0, end);

const shells = ["/bin/bash", "/bin/zsh"].filter((shell) => existsSync(shell));
const success = /all processes stopped|ports free/u;

let root: string;
let app: ChildProcess | undefined;

afterEach(() => {
  app?.kill();
  app = undefined;
  rmSync(root, { recursive: true, force: true });
});

function stage() {
  root = realpathSync(mkdtempSync(join(tmpdir(), "verify-cleanup-")));

  const run = join(root, "run");
  const bin = join(root, "bin");
  const evidence = join(root, "evidence");
  const calls = join(root, "calls");

  for (const dir of [run, bin, evidence]) {
    mkdirSync(dir);
  }

  const fake = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\necho ${name} >> "$HOME/calls"\n${body}\n`, {
      mode: 0o755,
    });
  };

  fake("mktemp", 'test "$1" = -d && echo "$HOME/run"');
  fake("git", 'test "$1" = status');
  fake("portless", "exit 1");
  fake("sleep", "exit 0");
  fake("rm", '[ "$#" = 2 ] && [ "$1" = -rf ] && [ "$2" = "$HOME/run" ] && /bin/rm -rf "$2"');

  // The shell and inspector are outside the run. There are no owned processes to stop.
  fake(
    "ps",
    `[ "$FAIL" != ps ] || exit 127
for pid in "$SHELL_PID" "$PPID"; do echo "$pid 1 Mon Jan 1 00:00:00 2024 test"; done`,
  );
  fake(
    "lsof",
    `[ "$FAIL" != lsof ] || exit 127
for pid in "$SHELL_PID" "$PPID"; do printf 'p%s\\nfcwd\\nn%s\\n' "$pid" "$PWD"; done`,
  );

  function clean(shell: string, before = "", vars: Record<string, string> = {}) {
    const result = spawnSync(shell, ["-c", `export SHELL_PID=$$\n${before}\n${cleanup}`], {
      cwd: root,
      encoding: "utf8",
      timeout: 4000,
      env: {
        NODE_ENV: "test",
        HOME: root,
        VERIFY_EVIDENCE: evidence,
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        ...vars,
      },
    });

    expect(result.error).toBeUndefined();

    return {
      ...result,
      calls: existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : [],
    };
  }

  return { run, evidence, clean };
}

describe.each(shells)("%s", (shell) => {
  test("reports nothing as stopped when Launch never ran", () => {
    const { clean } = stage();
    const result = clean(shell);
    expect(result.status).toBe(1);
    expect(result.stdout).not.toMatch(success);
    expect(result.calls).toEqual([]);
  });

  test("leaves a live run alone in a fresh shell without Launch's helpers", () => {
    const { run, evidence, clean } = stage();
    app = spawn("sleep", ["60"], { cwd: run, stdio: "ignore" });
    writeFileSync(join(run, ".verify-run"), `${run}\n`);

    const result = clean(shell, "", {
      RUN: run,
      EVIDENCE: evidence,
      APP: String(app.pid),
      PORTLESS_STATE_DIR: join(run, "portless"),
    });

    expect(result.status).toBe(1);
    expect(result.stdout).not.toMatch(success);
    expect(result.calls).toEqual([]);
    expect(existsSync(run)).toBe(true);
    const state = spawnSync("ps", ["-o", "stat=", "-p", String(app.pid)], { encoding: "utf8" });
    expect(state.stdout.trim()).toMatch(/^[^Z]/u);
  });

  test.each(["ps", "lsof"])("keeps a launched session when %s fails", (tool) => {
    const { run, clean } = stage();
    const result = clean(shell, setup, { FAIL: tool });
    expect(result.calls).toContain(tool);
    expect(result.status).toBe(1);
    expect(result.stdout).not.toMatch(success);
    expect(result.calls).not.toContain("portless");
    expect(result.calls).not.toContain("rm");
    expect(existsSync(join(run, ".verify-run"))).toBe(true);
  });

  test("refuses a replaced run marker before inspecting processes", () => {
    const { run, clean } = stage();
    const result = clean(shell, setup + '\necho unrelated > "$RUN/.verify-run"');
    expect(result.status).toBe(1);
    expect(result.calls).toEqual(["mktemp"]);
    expect(existsSync(run)).toBe(true);
  });

  test("removes only the verified run when no processes remain", () => {
    const { run, evidence, clean } = stage();
    const result = clean(shell, setup);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(success);
    expect(result.calls).toContain("lsof");
    expect(existsSync(run)).toBe(false);
    expect(existsSync(evidence)).toBe(true);
  });
});
