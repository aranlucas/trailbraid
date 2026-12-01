import { expect, test } from "vitest";
import { restore } from "@/atlas-data";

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
