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
  const file = browser.locator('input[type="file"]');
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

test("fit disconnected GPX segments without drawing or counting the gaps", async ({
  app,
  browser,
  screen,
}) => {
  await app.open("/");
  await screen.getByRole("button", { name: "Comparing routes" }).tap();
  await browser.locator('input[type="file"]').setInputFiles("test/fixtures/split.gpx");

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
