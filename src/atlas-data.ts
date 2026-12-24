import { z } from "zod/mini";
import { summary } from "@/route";
import type { Route, RoutePoint } from "@/route";
import { RoutePointsSchema } from "@/route-validation";

export const COLORS = ["#24624c", "#c16b39", "#5868a1", "#a33f64"];

export const MAX_ROUTES = COLORS.length;

const ATLAS_VERSION = 1;

const SESSION_FORMAT = "trailbraid-session";

export const MAX_SESSION_BYTES = 25_000_000;

const SavedRoutesSchema = z
  .array(z.object({ id: z.string(), name: z.string(), points: RoutePointsSchema }))
  .check(z.maxLength(MAX_ROUTES));

const SavedAtlasSchema = z.object({
  version: z.literal(ATLAS_VERSION),
  routes: SavedRoutesSchema,
});

const kilometres = z.number().check(z.refine((v) => Number.isFinite(v) && v >= 0));

const SessionSchema = z.object({
  format: z.literal(SESSION_FORMAT),
  version: z.literal(1),
  atlas: SavedAtlasSchema,
  selected: z.string(),
  window: z.object({ from: kilometres, to: kilometres }).check(z.refine((w) => w.from <= w.to)),
});

export type Session = {
  routes: Route[];
  selected: string;
  window: { from: number; to: number };
};

function makeSeedRoute(
  id: string,
  name: string,
  target: number,
  base: number,
  gain: number,
  wide: number,
  color: string,
): Route {
  const pts: RoutePoint[] = Array.from({ length: 121 }, (_, i) => {
    const t = i / 120;
    const theta = t * Math.PI * 2;

    return {
      lon: -122 + (0.025 * wide * Math.cos(theta) + 0.007 * Math.sin(theta * 3)),
      lat: 45 + (0.018 * Math.sin(theta) + 0.003 * Math.sin(theta * 5)),
      ele: Math.round(base + gain * Math.pow(Math.sin(Math.PI * t), 2)),
    };
  });

  const current = summary(pts).distance;
  const factor = target / current;

  const points = pts.map((p) => ({
    ...p,
    lon: -122 + (p.lon + 122) * factor,
    lat: 45 + (p.lat - 45) * factor,
  }));

  return { id, name, color, points };
}

export function seedRoutes(): Route[] {
  return [
    makeSeedRoute("fern", "Fern Loop", 8.2, 732, 410, 1, COLORS[0]),
    makeSeedRoute("ridge", "Ridge Traverse", 10.6, 610, 620, 1.4, COLORS[1]),
  ];
}

function toRoutes(saved: z.infer<typeof SavedRoutesSchema>): Route[] {
  const ids = new Set<string>();

  return saved.map((r, i) => {
    if (ids.has(r.id)) {
      throw new Error("Invalid saved route.");
    }

    ids.add(r.id);

    return { id: r.id, name: r.name.slice(0, 80), color: COLORS[i], points: r.points };
  });
}

export function restore(text: string | null): Route[] {
  if (text === null) {
    return seedRoutes();
  }

  const result = SavedAtlasSchema.safeParse(JSON.parse(text));

  if (!result.success) {
    throw new Error("The saved atlas could not be read.");
  }

  return toRoutes(result.data.routes);
}

export function serializeAtlas(routes: Route[]): string {
  return JSON.stringify({ version: ATLAS_VERSION, routes });
}

export function serializeSession(session: Session): string {
  return JSON.stringify({
    format: SESSION_FORMAT,
    version: 1,
    atlas: { version: ATLAS_VERSION, routes: session.routes },
    selected: session.selected,
    window: session.window,
  });
}

/** Reads a session file. Throws a user-readable error and returns nothing for any bad file. */
export function parseSession(text: string): Session {
  const unreadable = new Error("This is not a readable Trailbraid session file.");
  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch {
    throw unreadable;
  }

  const result = SessionSchema.safeParse(json);

  if (!result.success) {
    throw unreadable;
  }

  let routes: Route[];

  try {
    routes = toRoutes(result.data.atlas.routes);
  } catch {
    throw unreadable;
  }

  const { selected } = result.data;

  if (routes.length > 0 && !routes.some((r) => r.id === selected)) {
    throw unreadable;
  }

  return { routes, selected, window: result.data.window };
}
