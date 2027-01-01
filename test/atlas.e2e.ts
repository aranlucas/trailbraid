import { readFile } from "node:fs/promises";
import { z } from "zod/mini";
import { expect } from "e2e";
import { test } from "@e2e-dev/web";

test("serve the atlas with the production privacy headers", async ({ app, browser }) => {
  await app.open("/");

  const headers = await browser.evaluate(async () => {
    const response = await fetch("/");

    return {
      policy: response.headers.get("content-security-policy"),
      referrer: response.headers.get("referrer-policy"),
    };
  });

  expect(headers.policy).toMatch(/(?:^|;)\s*connect-src 'self'\s*(?:;|$)/);
  expect(headers.referrer).toBe("no-referrer");
});

test("import, persist, remove, undo and export a GPX without losing a failed import", async ({
  app,
  browser,
  screen,
}) => {
  await app.open("/");
  const file = browser.locator('input[accept*="gpx"]');
  await file.setInputFiles("test/fixtures/walk.gpx");
  const walk = screen.getByRole("button", { name: /Fixture walk.*2.2 km.*20 m ascent/ });
  await expect(walk).toHaveAttribute("aria-pressed", "true");
  await browser.reload();
  await expect(walk).toBeVisible();
  await file.setInputFiles("test/fixtures/invalid.gpx");
  await expect(screen.getByRole("status")).toContainText("Every GPX point needs coordinates.");
  await expect(walk).toBeVisible();
  await screen.getByRole("button", { name: "Remove Fixture walk", exact: true }).tap();
  await expect(walk).toHaveCount(0);
  await screen.getByRole("button", { name: "Undo route change", exact: true }).tap();
  await expect(walk).toBeVisible();

  const download = await browser.waitForDownload(() =>
    screen.getByRole("button", { name: "Export notes", exact: true }).tap(),
  );

  const notes = z
    .object({
      routes: z.array(
        z.object({
          name: z.string(),
          distance: z.number(),
          ascent: z.nullable(z.number()),
          descent: z.nullable(z.number()),
        }),
      ),
    })
    .parse(JSON.parse(await readFile(download.absolutePath, "utf8")));

  expect(notes.routes).toHaveLength(3);
  expect(notes.routes[2]).toMatchObject({ name: "Fixture walk", ascent: 20, descent: 10 });
  expect(notes.routes[2].distance).toBeCloseTo(2.2239, 3);
  await browser.reload();
  await expect(walk).toBeVisible();
});

test("only points and elevations in the GPX namespace contribute to totals", async ({
  app,
  browser,
  screen,
}) => {
  await app.open("/");
  await browser.locator('input[accept*="gpx"]').setInputFiles({
    name: "overlay.gpx",
    mimeType: "application/gpx+xml",
    buffer: Buffer.from(`
      <gpx xmlns="http://www.topografix.com/GPX/1/1"
           xmlns:g="http://www.topografix.com/GPX/1/1" xmlns:x="urn:example:overlay">
        <trk><name>Short walk</name><trkseg>
          <trkpt lat="0" lon="0"><x:ele>900</x:ele><ele>10</ele></trkpt>
          <x:trkpt lat="40" lon="70"><ele>500</ele></x:trkpt>
          <g:trkpt lat="0" lon="0.02"><g:ele>30</g:ele></g:trkpt>
        </trkseg></trk>
      </gpx>`),
  });

  const walk = screen.getByRole("button", { name: /Short walk.*2\.2 km.*20 m ascent/ });
  await expect(walk).toHaveAttribute("aria-pressed", "true");
});

const encodedGpx = (encoding: string, name: string) =>
  `<?xml version="1.0" encoding="${encoding}"?>
    <gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><trkseg>
      <trkpt lat="0" lon="0"/><trkpt lat="0" lon="0.02"/>
    </trkseg></trk></gpx>`;

test("import GPX files that are not encoded as UTF-8", async ({ app, browser, screen }) => {
  await app.open("/");
  const file = browser.locator('input[accept*="gpx"]');

  await file.setInputFiles({
    name: "latin1.gpx",
    mimeType: "application/gpx+xml",
    buffer: Buffer.from(encodedGpx("ISO-8859-1", "Forêt"), "latin1"),
  });
  await expect(screen.getByRole("button", { name: /^Forêt 2\.2 km/ })).toBeVisible();

  await file.setInputFiles({
    name: "utf16.gpx",
    mimeType: "application/gpx+xml",
    buffer: Buffer.from(`\uFEFF${encodedGpx("UTF-16", "Zürich")}`, "utf16le"),
  });
  await expect(screen.getByRole("button", { name: /^Zürich 2\.2 km/ })).toBeVisible();
});

test("fit disconnected GPX segments without drawing or counting the gaps", async ({
  app,
  browser,
  screen,
}) => {
  await app.open("/");
  await screen.getByRole("button", { name: "Comparing routes" }).tap();
  await browser.locator('input[accept*="gpx"]').setInputFiles("test/fixtures/split.gpx");

  // Three 0.02° equatorial legs, with elevation changes of +10, -30 and +20 m.
  const walk = screen.getByRole("button", { name: /Split walk.*6\.7 km.*30 m ascent/ });
  await expect(walk).toHaveAttribute("aria-pressed", "true");
  await expect(browser.locator("aside dl")).toContainText(/Descent\s*30 m/);

  // Each leg intersects the selected window. Probe both the route and its highlight
  // across the fitted map, including the gaps within a track and between tracks.
  const strokes = await browser.evaluate(() => {
    const map = document.querySelector<SVGSVGElement>(".atlas svg");

    if (!map) {
      throw new Error("Route map is missing");
    }

    const { width, height } = map.viewBox.baseVal;
    const paths = [...map.querySelectorAll<SVGPathElement>(".map-route path")];

    return [0.1, 0.3, 0.5, 0.7, 0.9].map((fraction) => {
      const probe = new DOMPoint(width * fraction, height / 2);

      return paths.filter((path) => path.isPointInStroke(probe)).length;
    });
  });

  expect(strokes).toEqual([2, 0, 2, 0, 2]);
});

test("reopen a saved session with the same routes, selection and window, and refuse bad files", async ({
  app,
  browser,
  screen,
}) => {
  await app.open("/");
  const sessionFile = browser.locator('[data-testid="session-input"]');
  const ridge = screen.getByRole("button", { name: /Ridge Traverse 10\.6 km/ });
  const fern = screen.getByRole("button", { name: /Fern Loop 8\.2 km/ });
  await ridge.tap();
  await browser.locator('input[aria-label="Window start"]').fill("2");
  await browser.locator('input[aria-label="Window end"]').fill("4");

  const download = await browser.waitForDownload(() =>
    screen.getByRole("button", { name: "Save session", exact: true }).tap(),
  );

  await expect(screen.getByRole("status")).toContainText("route coordinates");

  // Change everything the session holds.
  await screen.getByRole("button", { name: "Remove Ridge Traverse", exact: true }).tap();
  await fern.tap();
  await browser.locator('input[aria-label="Window end"]').fill("1");
  await browser.locator('input[aria-label="Window start"]').fill("0.5");
  await expect(ridge).toHaveCount(0);

  // A bad file is refused and changes nothing.
  await sessionFile.setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":1,"routes":[]}'),
  });

  await expect(screen.getByRole("status")).toContainText("not a readable Trailbraid session");
  await expect(ridge).toHaveCount(0);
  await expect(screen.getByRole("region", { name: "Session preview" })).toHaveCount(0);

  // A good file is previewed first; the atlas is untouched until confirmed.
  await sessionFile.setInputFiles(download.absolutePath);
  const preview = screen.getByRole("region", { name: "Session preview" });
  await expect(preview).toContainText("Ridge Traverse");
  await expect(preview).toContainText("2.0 – 4.0 km");
  await expect(ridge).toHaveCount(0);
  await screen.getByRole("button", { name: "Replace atlas", exact: true }).tap();
  await expect(fern).toBeVisible();
  await expect(ridge).toHaveAttribute("aria-pressed", "true");
  await expect(browser.locator(".explore .row span")).toHaveText("2.0 – 4.0 km");
});
