import { expect, test } from "vitest";
import { type GpxNode, MAX_GPX_BYTES, decodeGpx, parseGpx } from "@/gpx";
import { gpxDocument, gpxNode } from "@test/helpers/gpx";

test("parser refuses DTD declarations before XML parsing", () => {
  expect(() =>
    parseGpx("<!DOCTYPE gpx []>", () => {
      throw new Error("should not parse");
    }),
  ).toThrow(/DTD/);
});

test.each([
  { declared: "windows-1252", actual: "latin1" },
  // Some exporters declare one encoding and write UTF-8.
  { declared: "UTF-16", actual: "utf8" },
  { declared: "ISO-8859-1", actual: "utf8" },
] as const)("GPX declared as $declared and written as $actual is readable", (file) => {
  const text = `<?xml version="1.0" encoding="${file.declared}"?><gpx><name>Forêt</name></gpx>`;
  expect(decodeGpx(Buffer.from(text, file.actual))).toBe(text);
});

test.each(["x-nope", "UTF-16"])("coordinates survive a wrong %s declaration", (encoding) => {
  const text = `<?xml version="1.0" encoding="${encoding}"?><trkpt lat="1" lon="2"/>é`;
  expect(decodeGpx(Buffer.from(text, "latin1"))).toContain('lat="1" lon="2"');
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

const foreign = (node: GpxNode) => ({ ...node, namespaceURI: "urn:example:overlay" });

test("foreign elements cannot override a GPX route or add points to it", () => {
  const points = [
    foreign(gpxNode("trkpt", { lon: "60", lat: "30" }, [])),
    foreign(gpxNode("trkpt", { lon: "61", lat: "30" }, [])),
  ];

  const segment = foreign(gpxNode("trkseg", {}, points));
  const overlay = foreign(gpxNode("trk", {}, [segment]));

  const route = gpxNode("rte", {}, [
    gpxNode("rtept", { lon: "0", lat: "0" }, []),
    foreign(gpxNode("rtept", { lon: "70", lat: "40" }, [])),
    gpxNode("rtept", { lon: "0.01", lat: "0" }, []),
  ]);

  const root = gpxNode("gpx", {}, [overlay, route]);

  expect(parseGpx("<gpx/>", () => gpxDocument(root)).points).toEqual([
    { lon: 0, lat: 0 },
    { lon: 0.01, lat: 0 },
  ]);
});

test("populated tracks supply both the name and geometry and stay disconnected", () => {
  const root = gpxNode("gpx", {}, [
    gpxNode("rte", {}, [
      gpxNode("name", {}, [], "Plan"),
      gpxNode("rtept", { lon: "8", lat: "8" }, []),
      gpxNode("rtept", { lon: "9", lat: "9" }, []),
    ]),
    gpxNode("trk", {}, [gpxNode("name", {}, [], "Empty"), gpxNode("trkseg", {}, [])]),
    gpxNode("trk", {}, [
      gpxNode("name", {}, [], "Recording"),
      gpxNode("trkseg", {}, [
        gpxNode("trkpt", { lon: "1", lat: "2" }, []),
        gpxNode("trkpt", { lon: "2", lat: "2" }, []),
      ]),
      gpxNode("trkseg", {}, []),
    ]),
    gpxNode("trk", {}, [
      gpxNode("trkseg", {}, [
        gpxNode("trkpt", { lon: "50", lat: "3" }, []),
        gpxNode("trkpt", { lon: "51", lat: "3" }, []),
      ]),
    ]),
  ]);

  expect(parseGpx("<gpx/>", () => gpxDocument(root))).toEqual({
    name: "Recording",
    points: [
      { lon: 1, lat: 2 },
      { lon: 2, lat: 2 },
      { lon: 50, lat: 3, breakBefore: true },
      { lon: 51, lat: 3 },
    ],
  });
});

test("route fallback skips empty namesakes and preserves gaps between routes", () => {
  const root = gpxNode("gpx", {}, [
    gpxNode("rte", {}, [gpxNode("name", {}, [], "Empty")]),
    gpxNode("rte", {}, [
      gpxNode("name", {}, [], "Walk"),
      gpxNode("rtept", { lon: "1", lat: "2" }, []),
      gpxNode("rtept", { lon: "2", lat: "3" }, []),
    ]),
    gpxNode("rte", {}, [gpxNode("rtept", { lon: "30", lat: "40" }, [])]),
    gpxNode("trk", {}, [gpxNode("trkseg", {}, [])]),
  ]);

  expect(parseGpx("<gpx/>", () => gpxDocument(root))).toEqual({
    name: "Walk",
    points: [
      { lon: 1, lat: 2 },
      { lon: 2, lat: 3 },
      { lon: 30, lat: 40, breakBefore: true },
    ],
  });
});

test.each(["0x10", "bad", " ", "181"])(
  "invalid track longitude %j cannot trigger route fallback",
  (lon) => {
    const root = gpxNode("gpx", {}, [
      gpxNode("rte", {}, [
        gpxNode("rtept", { lon: "0", lat: "0" }, []),
        gpxNode("rtept", { lon: "1", lat: "1" }, []),
      ]),
      gpxNode("trk", {}, [
        gpxNode("trkseg", {}, [
          gpxNode("trkpt", { lon, lat: "1" }, []),
          gpxNode("trkpt", { lon: "2", lat: "2" }, []),
        ]),
      ]),
    ]);

    expect(() => parseGpx("<gpx/>", () => gpxDocument(root))).toThrow(/coordinates/i);
  },
);

test("an unnamed recording uses file metadata and ignores nested extension points", () => {
  const root = gpxNode("gpx", {}, [
    gpxNode("metadata", {}, [gpxNode("name", {}, [], "Day trip")]),
    gpxNode("trk", {}, [
      gpxNode("name", {}, [], "  "),
      gpxNode("trkseg", {}, [
        gpxNode("trkpt", { lon: "-1.5", lat: "0" }, []),
        gpxNode("trkpt", { lon: "0", lat: "0" }, []),
        gpxNode("extensions", {}, [gpxNode("trkpt", { lon: "80", lat: "45" }, [])]),
      ]),
    ]),
  ]);

  expect(parseGpx("<gpx/>", () => gpxDocument(root))).toEqual({
    name: "Day trip",
    points: [
      { lon: -1.5, lat: 0 },
      { lon: 0, lat: 0 },
    ],
  });
});
