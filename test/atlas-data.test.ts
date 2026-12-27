import { expect, test } from "vitest";
import {
  COLORS,
  parseSession,
  restore,
  seedRoutes,
  serializeAtlas,
  serializeSession,
} from "@/atlas-data";

const points = [
  { lon: 0, lat: 0, ele: 10 },
  { lon: 0.01, lat: 0, ele: 30 },
  { lon: 0.02, lat: 0, ele: 20 },
];

test("restore accepts an empty saved atlas and rejects invalid versions and route IDs", () => {
  expect(restore('{"version":1,"routes":[]}')).toEqual([]);
  expect(() => restore('{"version":2,"routes":[]}')).toThrow("The saved atlas could not be read.");
  expect(() =>
    restore(JSON.stringify({ version: 1, routes: [{ id: 1, name: "x", points }] })),
  ).toThrow("The saved atlas could not be read.");
  expect(() =>
    restore(
      JSON.stringify({
        version: 1,
        routes: [
          { id: "a", name: "x", points },
          { id: "a", name: "y", points },
        ],
      }),
    ),
  ).toThrow("Invalid saved route.");
});

const session = {
  format: "trailbraid-session",
  version: 1,
  atlas: { version: 1, routes: [{ id: "a", name: "Alpha", points }] },
  selected: "a",
  window: { from: 0.5, to: 1.5 },
};

test("a saved session reads back to the same routes, selection and window", () => {
  const routes = [{ id: "a", name: "Alpha", color: COLORS[0], points }];
  const original = { routes, selected: "a", window: { from: 0.5, to: 1.5 } };

  expect(parseSession(serializeSession(original))).toEqual(original);
});

test("an empty session needs no selected route", () => {
  const empty = { routes: [], selected: "", window: { from: 0, to: 0 } };

  expect(parseSession(serializeSession(empty))).toEqual(empty);
});

test.each([
  ["not JSON", "{nope"],
  ["a notes export", JSON.stringify({ version: 1, routes: [], windowKm: { from: 0, to: 1 } })],
  ["a bare saved atlas", JSON.stringify({ version: 1, routes: [] })],
  ["a future version", JSON.stringify({ ...session, version: 2 })],
  ["a selection that names no route", JSON.stringify({ ...session, selected: "zzz" })],
  ["an inverted window", JSON.stringify({ ...session, window: { from: 2, to: 1 } })],
  ["a negative window", JSON.stringify({ ...session, window: { from: -1, to: 1 } })],
  [
    "duplicate route ids",
    JSON.stringify({
      ...session,
      atlas: {
        version: 1,
        routes: [
          { id: "a", name: "x", points },
          { id: "a", name: "y", points },
        ],
      },
    }),
  ],
  [
    "route points outside the valid range",
    JSON.stringify({
      ...session,
      atlas: {
        version: 1,
        routes: [{ id: "a", name: "x", points: [{ lon: 999, lat: 0 }, ...points] }],
      },
    }),
  ],
])("a session file with %s is rejected", (_name, text) => {
  expect(() => parseSession(text)).toThrow("This is not a readable Trailbraid session file.");
});

test("a saved route keeps its colour when the atlas is restored, even without the earlier routes", () => {
  const [, ridge] = seedRoutes();
  const restored = restore(serializeAtlas([ridge]));

  expect(restored.map((route) => route.color)).toEqual([ridge.color]);
});

test("restored colours stay unique when saved colours repeat or are not in the palette", () => {
  const [fern, ridge] = seedRoutes();

  const restored = restore(
    serializeAtlas([
      { ...fern, color: "#123456" },
      { ...ridge, color: fern.color },
      { ...fern, id: "third", color: fern.color },
    ]),
  );

  expect(new Set(restored.map((route) => route.color)).size).toBe(3);
  expect(restored[1]?.color).toBe(fern.color);
});
