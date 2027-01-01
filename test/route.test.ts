import { expect, test } from "vitest";
import { elevationPath, mapPaths, samples, summary, unwrap, windowPath } from "@/route";

const points = [
  { lon: 0, lat: 0, ele: 10 },
  { lon: 0.01, lat: 0, ele: 30 },
  { lon: 0.02, lat: 0, ele: 20 },
];

test("selection distance and elevation use both clipped boundaries of a single edge", () => {
  const edge = points.slice(0, 2);
  const length = samples(edge)[1].km;
  const selected = summary(edge, length / 4, (length * 3) / 4);

  expect(selected.distance).toBeCloseTo(length / 2, 10);
  expect(selected.low).toBeCloseTo(15, 10);
  expect(selected.high).toBeCloseTo(25, 10);
  expect(selected.ascent).toBeCloseTo(10, 10);
});

test("selection extrema include both clipped boundaries and interior samples", () => {
  const length = samples(points)[1].km;
  const selected = summary(points, length / 2, length * 1.5);

  expect(selected.low).toBeCloseTo(20, 10);
  expect(selected.high).toBe(30);
});

test("selection extrema do not interpolate across missing elevations or segment gaps", () => {
  const length = samples(points)[1].km;
  const missing = [{ lon: 0, lat: 0 }, points[1]];
  expect(summary(missing, length / 4, (length * 3) / 4).high).toBeNull();
  const separated = [points[0], { ...points[1], breakBefore: true }, points[2]];
  const selected = summary(separated, length / 4, (length * 3) / 4);

  expect(selected.low).toBeCloseTo(22.5, 10);
  expect(selected.high).toBeCloseTo(27.5, 10);
});

test("segment gaps never add distance or elevation", () => {
  const data = [...points, { lon: 120, lat: 40, ele: 1000, breakBefore: true }];
  expect(summary(data).distance).toBe(summary(points).distance);
  expect(summary(data).ascent).toBe(20);
});

test("missing elevation remains unknown", () => {
  expect(
    summary([
      { lon: 0, lat: 0 },
      { lon: 0.01, lat: 0, ele: 30 },
    ]).ascent,
  ).toBeNull();
});

test("duplicates do not divide by zero", () => {
  const s = summary([points[0], points[0], points[1]]);
  expect(Number.isFinite(s.maxGrade)).toBe(true);
});

test("elevation changes recorded without moving count towards ascent and descent", () => {
  const climb = [points[0], { ...points[0], ele: 50 }, { ...points[1], ele: 50 }, points[1]];
  const length = samples(climb)[3].km;

  expect(summary(climb)).toMatchObject({ ascent: 40, descent: 20, high: 50, low: 10, maxGrade: 0 });
  // Neither stop lies inside these windows; the second starts beyond the end of the route.
  expect(summary(climb, length / 4, length / 2)).toMatchObject({ ascent: 0, descent: 0 });
  expect(summary(climb, length + 1, length + 2)).toMatchObject({ ascent: 0, descent: 0 });
});

test("dateline unwrap keeps map local", () => {
  const r = {
    id: "x",
    name: "Dateline",
    color: "#000",
    points: [
      { lon: 179.9, lat: 0 },
      { lon: -179.9, lat: 0.1 },
    ],
  };

  expect(summary(r.points).distance).toBeLessThan(30);
  expect(Math.abs(unwrap(r.points)[1].lon - 180.1)).toBeLessThan(1e-6);
  const [west, east] = mapPaths([r])[0].coords;
  expect(west.y - east.y).toBeGreaterThan(225);
  expect((east.x - west.x) / (west.y - east.y)).toBeCloseTo(2, 2);
});

test("elevation paths restart after missing elevations and segment gaps", () => {
  const data = [
    { lon: 0, lat: 0, km: 0, ele: 10 },
    { lon: 1, lat: 0, km: 1, ele: 20 },
    { lon: 2, lat: 0, km: 2 },
    { lon: 3, lat: 0, km: 3, ele: 30 },
    { lon: 4, lat: 0, km: 4, ele: 40, breakBefore: true },
    { lon: 5, lat: 0, km: 5, ele: 50 },
  ];

  expect(
    elevationPath(
      data,
      (km) => km * 2,
      (ele) => ele / 10,
    )
      .trim()
      .split(/\s+/),
  ).toEqual(["M0,1", "L2,2", "M6,3", "M8,4", "L10,5"]);
});

test("the map highlight covers every edge touching the window and never bridges a gap", () => {
  // Legs 0–1–2 and 3–4 along the equator, one 0.01° edge (about 1.1 km) apart.
  const route = {
    id: "x",
    name: "Split",
    color: "#000",
    points: [
      { lon: 0, lat: 0 },
      { lon: 0.01, lat: 0 },
      { lon: 0.02, lat: 0 },
      { lon: 0.05, lat: 0, breakBefore: true },
      { lon: 0.06, lat: 0 },
    ],
  };

  const [{ coords }] = mapPaths([route]);
  const edge = coords[1].km;

  // The [start, end] point indexes of each line drawn, ignoring moves that draw nothing.
  const lines = (from: number, to: number) => {
    const steps = windowPath(coords, from, to).match(/[ML][^ML]+/g) ?? [];

    return steps.flatMap((step, i) =>
      step.startsWith("L")
        ? [[steps[i - 1], step].map((s) => coords.findIndex((p) => s.includes(p.position)))]
        : [],
    );
  };

  expect(lines(edge * 0.25, edge * 0.75)).toEqual([[0, 1]]);
  expect(lines(edge * 1.5, edge * 2.5)).toEqual([
    [1, 2],
    [3, 4],
  ]);
  expect(lines(edge * 9, edge * 10)).toEqual([]);
});
