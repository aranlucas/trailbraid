import { distance } from "@turf/distance";
import { point } from "@turf/helpers";

export type RoutePoint = {
  lon: number;
  lat: number;
  ele?: number;
  breakBefore?: boolean;
};

export type Route = {
  id: string;
  name: string;
  color: string;
  points: RoutePoint[];
};

export type Sample = RoutePoint & { km: number };

const measured = new WeakMap<RoutePoint[], Sample[]>();

/** Cumulative distances, measured once per array. Never mutate points after passing them here. */
export function samples(points: RoutePoint[]): Sample[] {
  const cached = measured.get(points);

  if (cached) {
    return cached;
  }

  let km = 0;

  const data = points.map((p, i) => {
    if (i && !p.breakBefore) {
      km += distance(point([points[i - 1].lon, points[i - 1].lat]), point([p.lon, p.lat]), {
        units: "kilometers",
      });
    }

    return { ...p, km };
  });

  measured.set(points, data);

  return data;
}

export function summary(points: RoutePoint[], from = 0, to = Infinity) {
  const data = samples(points);
  const total = data.at(-1)?.km ?? 0;
  const start = Math.max(0, Math.min(from, total));
  const end = Math.max(start, Math.min(to, total));

  const elevations = data
    .filter((p) => p.km >= start && p.km <= end)
    .flatMap((p) => (p.ele === undefined ? [] : [p.ele]));

  let ascent = 0;
  let descent = 0;
  let known = true;
  let maxGrade = 0;

  for (let i = 1; i < data.length; i++) {
    const a = data[i - 1];
    const b = data[i];

    const d = b.km - a.km;

    // Elevation can change without moving, and such an edge lies at a single distance.
    const still = d <= 0;
    const outside = still ? b.km < from || b.km > to : b.km <= start || a.km >= end;

    if (b.breakBefore || outside) {
      continue;
    }

    const share = still ? 1 : (Math.min(b.km, end) - Math.max(a.km, start)) / d;

    if (a.ele === undefined || b.ele === undefined) {
      known = false;
      continue;
    }

    const delta = (b.ele - a.ele) * share;
    ascent += Math.max(0, delta);
    descent += Math.max(0, -delta);

    if (still) {
      continue;
    }

    elevations.push(
      a.ele + ((b.ele - a.ele) * (Math.max(a.km, start) - a.km)) / d,
      a.ele + ((b.ele - a.ele) * (Math.min(b.km, end) - a.km)) / d,
    );
    maxGrade = Math.max(maxGrade, (Math.abs(b.ele - a.ele) / (d * 1000)) * 100);
  }

  if (data.every((p) => p.ele === undefined)) {
    known = false;
  }

  return {
    distance: end - start,
    total,
    ascent: known ? ascent : null,
    descent: known ? descent : null,
    high: elevations.length ? Math.max(...elevations) : null,
    low: elevations.length ? Math.min(...elevations) : null,
    maxGrade: known ? maxGrade : null,
  };
}

export function unwrap<T extends RoutePoint>(points: T[], reference = points[0]?.lon ?? 0) {
  let previous = reference;

  return points.map((p) => {
    let lon = p.lon;

    while (lon - previous > 180) {
      lon -= 360;
    }

    while (lon - previous < -180) {
      lon += 360;
    }

    previous = lon;

    return { ...p, lon };
  });
}

export function mapPaths(routes: Route[], width = 960, height = 450) {
  const ref = routes[0]?.points[0]?.lon ?? 0;
  const unwrapped = routes.map((route) => ({ route, data: unwrap(samples(route.points), ref) }));
  const flat = unwrapped.flatMap(({ data }) => data);

  const cos = Math.max(
    0.01,
    Math.cos(((flat.reduce((s, p) => s + p.lat, 0) / flat.length) * Math.PI) / 180),
  );

  const xs = flat.map((p) => p.lon * cos);
  const ys = flat.map((p) => p.lat);

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const scale = Math.min(
    (width - 100) / Math.max(0.00001, maxX - minX),
    (height - 90) / Math.max(0.00001, maxY - minY),
  );

  return unwrapped.map(({ route, data }) => {
    const coords = data.map((p, i) => {
      const x = width / 2 + (p.lon * cos - (minX + maxX) / 2) * scale;
      const y = height / 2 - (p.lat - (minY + maxY) / 2) * scale;
      const position = `${x.toFixed(2)},${y.toFixed(2)}`;

      return {
        ...p,
        x,
        y,
        position,
        command: `${i === 0 || p.breakBefore ? "M" : "L"}${position}`,
      };
    });

    return {
      route,
      coords,
      path: coords.map((p) => p.command).join(" "),
      // Zero-length subpaths: round line caps draw each one as a dot.
      dots: coords
        .filter((_, i) => i % 20 === 0)
        .map((p) => `M${p.position}h0`)
        .join(" "),
    };
  });
}

type MapCoord = ReturnType<typeof mapPaths>[number]["coords"][number];

/** One path covering every edge that touches the window. Gaps between segments stay undrawn. */
export function windowPath(coords: MapCoord[], from: number, to: number) {
  const first = coords.findIndex((p, i) => i > 0 && p.km >= from);

  if (first === -1 || coords[first - 1].km > to) {
    return "";
  }

  const after = coords.findIndex((p, i) => i >= first && p.km > to);
  const edges = coords.slice(first, after === -1 ? undefined : after + 1);

  return [`M${coords[first - 1].position}`, ...edges.map((p) => p.command)].join(" ");
}

export function elevationPath(
  data: Sample[],
  x: (km: number) => number,
  y: (ele: number) => number,
) {
  return data
    .map((p, i) => {
      if (p.ele === undefined) {
        return "";
      }

      const connected = data[i - 1]?.ele !== undefined && !p.breakBefore;

      return `${connected ? "L" : "M"}${x(p.km)},${y(p.ele)}`;
    })
    .join(" ");
}
