import { expect, test } from "vitest";
import { MAX_GPX_BYTES, parseGpx } from "@/gpx";
import { gpxDocument, gpxNode } from "@test/helpers/gpx";

test("parser refuses DTD declarations before XML parsing", () => {
  expect(() =>
    parseGpx("<!DOCTYPE gpx []>", () => {
      throw new Error("should not parse");
    }),
  ).toThrow(/DTD/);
});

test("GPX tracks retain segment gaps, elevation and trimmed names", () => {
  const document = gpxDocument(
    gpxNode("gpx", {}, [
      gpxNode("name", {}, [], "  Forest walk  "),
      gpxNode("trkseg", {}, [
        gpxNode("trkpt", { lon: "0", lat: "0" }, [gpxNode("ele", {}, [], " 12 ")]),
        gpxNode("trkpt", { lon: "0.01", lat: "0" }, []),
      ]),
      gpxNode("trkseg", {}, [
        gpxNode("trkpt", { lon: "5", lat: "1" }, []),
        gpxNode("trkpt", { lon: "5.01", lat: "1" }, []),
      ]),
    ]),
  );

  const route = parseGpx("<gpx/>", () => document);
  expect(route.name).toBe("Forest walk");
  expect(route.points).toEqual([
    { lon: 0, lat: 0, ele: 12 },
    { lon: 0.01, lat: 0 },
    { lon: 5, lat: 1, breakBefore: true },
    { lon: 5.01, lat: 1 },
  ]);
});

test("GPX route elements import without a track and unnamed routes get a fallback name", () => {
  const route = gpxNode("rte", {}, [
    gpxNode("rtept", { lon: "0", lat: "0" }, []),
    gpxNode("rtept", { lon: "0.01", lat: "0" }, []),
  ]);

  const document = gpxDocument(gpxNode("gpx", {}, [gpxNode("name", {}, [], "   "), route]));

  expect(parseGpx("<gpx/>", () => document)).toEqual({
    name: "Imported route",
    points: [
      { lon: 0, lat: 0 },
      { lon: 0.01, lat: 0 },
    ],
  });
  const unnamed = gpxDocument(gpxNode("gpx", {}, [route]));
  expect(parseGpx("<gpx/>", () => unnamed).name).toBe("Imported route");
});

test("the GPX parser rejects non-GPX roots and XML parser errors", () => {
  expect(() => parseGpx("<html/>", () => gpxDocument(gpxNode("html", {}, [])))).toThrow(
    "Choose a valid GPX file.",
  );
  const malformed = gpxNode("gpx", {}, [gpxNode("parsererror", {}, [])]);
  expect(() => parseGpx("broken", () => gpxDocument(malformed))).toThrow(
    "Choose a valid GPX file.",
  );
});

test("the 5 MB limit rejects multibyte GPX before parsing XML", () => {
  const text = "<gpx>" + "é".repeat(MAX_GPX_BYTES / 2) + "</gpx>";

  expect(() =>
    parseGpx(text, () => {
      throw new Error("should not parse");
    }),
  ).toThrow(/5 MB/);
});

test("an empty track segment does not hide a usable route", () => {
  const route = gpxNode("rte", {}, [
    gpxNode("rtept", { lon: "1", lat: "2" }, []),
    gpxNode("rtept", { lon: "3", lat: "4" }, []),
  ]);

  const doc = gpxDocument(gpxNode("gpx", {}, [gpxNode("trkseg", {}, []), route]));

  expect(parseGpx("<gpx/>", () => doc).points).toEqual([
    { lon: 1, lat: 2 },
    { lon: 3, lat: 4 },
  ]);
});
