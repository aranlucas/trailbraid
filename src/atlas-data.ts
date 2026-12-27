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
  .array(
    z.object({
      id: z.string(),
      name: z.string(),
      color: z.optional(z.string()),
      points: RoutePointsSchema,
    }),
  )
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

  // A saved colour is kept when it is one of the palette colours and no earlier route has it.
  const colors = new Set<string>();

  const kept = saved.map((r) => {
    if (r.color !== undefined && COLORS.includes(r.color) && !colors.has(r.color)) {
      colors.add(r.color);

      return r.color;
    }

    return null;
  });

  return saved.map((r, i) => {
    if (ids.has(r.id)) {
      throw new Error("Invalid saved route.");
    }

    ids.add(r.id);

    const color = kept[i] ?? COLORS.find((candidate) => !colors.has(candidate)) ?? COLORS[0];
    colors.add(color);

    return { id: r.id, name: r.name.slice(0, 80), color, points: r.points };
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
  try {
    const { atlas, selected, window } = SessionSchema.parse(JSON.parse(text));
    const routes = toRoutes(atlas.routes);

    if (!routes.length || routes.some((route) => route.id === selected)) {
      return { routes, selected, window };
    }
  } catch {
    // Format, schema and duplicate-ID errors share the same import message.
  }

  throw new Error("This is not a readable Trailbraid session file.");
}
