# Trailbraid

[![CI](https://github.com/aranlucas/trailbraid/actions/workflows/ci.yml/badge.svg)](https://github.com/aranlucas/trailbraid/actions/workflows/ci.yml)

[Open Trailbraid](https://trailbraid.lucasarango.space/)

Compare up to four GPX tracks on one canvas. Start with the sample routes, then narrow the distance window to compare the same stretch of each elevation profile. Your files stay in the browser. No map service, account or API key is required.

![Two routes weave across contour lines below a forested mountain ridge.](public/cover.jpg)

## Getting started

Requires the Node version in [`.node-version`](.node-version) and the pnpm version in [`package.json`](package.json).

```sh
pnpm install --frozen-lockfile
pnpm dev        # normally https://trailbraid.localhost
pnpm check:ci   # everything CI runs
```

The first `pnpm dev` may ask for `sudo` to bind port 443 and trust a local certificate. On a fresh Linux machine, run `pnpm exec e2e-web install chromium --with-deps` before the browser tests.

## Limits

- No navigation, weather, hazard assessment or online tiles. The decorative contours are not terrain.
- Ascent is raw, unsmoothed GPX ascent and can exaggerate noise. Missing elevations stay unknown, and gaps add no distance.
- GPX import is limited to 5 MB / 20,000 points, four routes per atlas.
- Routes are saved in browser storage. If it is unavailable or full, edits last only for the current visit. If a saved atlas cannot be read, the app replaces it with demo routes.
- Keep your original GPX files: exported notes are summaries and cannot restore an atlas. **Save session** files contain route coordinates, so share them with care.
- The app makes no external network requests for user data and has no analytics.

## Deployment

Deploys to Cloudflare Workers as static assets. Choose the intended Cloudflare account and access policy first.

```sh
pnpm exec cf auth login
pnpm exec cf deploy --dry-run   # build and validate without uploading
pnpm deploy
```

[`SECURITY.md`](SECURITY.md) · [`LICENSE`](LICENSE)
