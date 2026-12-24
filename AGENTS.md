# Agent notes

Run `pnpm check:ci` before finishing (about 10 s with Chromium installed). It does not cover the Cloudflare deploy or CI's Linux library check. On a fresh Linux machine run `pnpm exec e2e-web install chromium --with-deps` first.

- **Scripts:** prefer an existing tool's flag, config or plugin, a one-line package script, or a Vitest test. A custom script is only for behavior specific to this repo. Its first comment names the native option it couldn't use and why; it has a test, and the PR quotes that comment.
- **Libraries:** use a well-maintained library, preferably one already installed, before hand-writing general-purpose code. The PR says why a dependency was picked, or why a library didn't fit. Distances use `@turf/distance`; route data validation uses `zod/mini`.
- **Tests:** name the behavior and the credible mistake a test catches, with an independently justified expected result. Assert contracts, not implementation. Never delete or weaken a failing test to make the suite pass.
