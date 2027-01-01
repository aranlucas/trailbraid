import type { Route, RoutePoint } from "@/route";
import { MAX_POINTS, validatePoints } from "@/route-validation";

export const MAX_GPX_BYTES = 5_000_000;

export type ImportedRoute = Pick<Route, "name" | "points">;

export type GpxNode = {
  localName: string;
  namespaceURI: string | null;
  children: ArrayLike<GpxNode>;
  textContent: string | null;
  getAttribute: (name: string) => string | null;
};

export type GpxDocument = {
  documentElement: GpxNode;
  querySelector: (selector: string) => GpxNode | null;
};

function children(node: GpxNode, ...names: string[]) {
  return Array.from(node.children).filter(
    (child) => child.namespaceURI === node.namespaceURI && names.includes(child.localName),
  );
}

function routeGroups(root: GpxNode) {
  const tracks = children(root, "trk", "trkseg")
    .flatMap((source) => {
      const segments = source.localName === "trkseg" ? [source] : children(source, "trkseg");

      return segments.map((segment) => ({ source, nodes: children(segment, "trkpt") }));
    })
    .filter(({ nodes }) => nodes.length > 0);

  if (tracks.length) {
    return tracks;
  }

  return children(root, "rte")
    .map((source) => ({ source, nodes: children(source, "rtept") }))
    .filter(({ nodes }) => nodes.length > 0);
}

function readName(node: GpxNode | undefined) {
  const name = node && children(node, "name")[0]?.textContent?.trim();

  return name?.length ? name : undefined;
}

function declaredEncoding(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return "utf-16le";
  }

  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return "utf-16be";
  }

  const start = new TextDecoder("latin1").decode(bytes.subarray(0, 200));

  const declared = /^<\?xml[^>]*?\sencoding\s*=\s*["']([^"']+)["']/.exec(start)?.[1];

  // A declaration readable one byte at a time cannot be UTF-16, whatever it says.
  return !declared || /utf-16|ucs-2|unicode/i.test(declared) ? "utf-8" : declared;
}

/** Reads UTF-8 whatever the file declares, since some exporters declare it wrongly. */
export function decodeGpx(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Not UTF-8, so the byte order mark or XML declaration says what it is.
  }

  try {
    return new TextDecoder(declaredEncoding(bytes)).decode(bytes);
  } catch {
    // An unknown encoding can still have readable coordinates.
    return new TextDecoder().decode(bytes);
  }
}

const decimal = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/;

export function parseGpx(text: string, parse: (text: string) => GpxDocument): ImportedRoute {
  if (text.length > MAX_GPX_BYTES || new TextEncoder().encode(text).byteLength > MAX_GPX_BYTES) {
    throw new Error("GPX files are limited to 5 MB.");
  }

  if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
    throw new Error("GPX files with DTD or entity declarations are not supported.");
  }

  const doc = parse(text);

  if (doc.querySelector("parsererror") || doc.documentElement?.localName !== "gpx") {
    throw new Error("Choose a valid GPX file.");
  }

  const root = doc.documentElement;
  const groups = routeGroups(root);
  const points: RoutePoint[] = [];

  for (const { nodes } of groups) {
    for (const [i, el] of nodes.entries()) {
      const lon = el.getAttribute("lon")?.trim();
      const lat = el.getAttribute("lat")?.trim();

      if (!lon || !lat || !decimal.test(lon) || !decimal.test(lat)) {
        throw new Error("Every GPX point needs coordinates.");
      }

      const elevation = children(el, "ele")[0]?.textContent?.trim();

      const coordinate: RoutePoint = { lon: Number(lon), lat: Number(lat) };

      if (elevation) {
        coordinate.ele = Number(elevation);
      }

      if (i === 0 && points.length) {
        coordinate.breakBefore = true;
      }

      points.push(coordinate);

      if (points.length > MAX_POINTS) {
        throw new Error("A route is limited to 20,000 points.");
      }
    }
  }

  const name =
    readName(groups[0]?.source) ??
    readName(children(root, "metadata")[0]) ??
    readName(root) ??
    "Imported route";

  return { name: name.slice(0, 80), points: validatePoints(points) };
}
