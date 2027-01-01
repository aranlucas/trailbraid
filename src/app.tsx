import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Atlas, Profile } from "@/atlas";
import { summary } from "@/route";
import { MAX_GPX_BYTES, decodeGpx, parseGpx } from "@/gpx";

import { MAX_SESSION_BYTES, parseSession, serializeSession } from "@/atlas-data";
import type { Session } from "@/atlas-data";
import { createAtlasStore } from "@/atlas-storage";

const format = (n: number | null, suffix: string) =>
  n === null
    ? "Unknown"
    : `${suffix === "km" ? n.toFixed(1) : Math.round(n).toLocaleString()} ${suffix}`;

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type DistanceWindowProps = {
  start: number;
  end: number;
  max: number;
  onStartChange: (value: number) => void;
  onEndChange: (value: number) => void;
};

function DistanceWindow({ start, end, max, onStartChange, onEndChange }: DistanceWindowProps) {
  // A range input cannot reach a max that is not a multiple of its step, so round the track up
  // and clamp the value back to the real route length.
  const trackMax = Math.ceil(max * 10 - 1e-9) / 10;

  return (
    <div className="window-controls">
      <label>
        From{" "}
        <input
          aria-label="Window start"
          aria-valuetext={`${start.toFixed(1)} kilometres`}
          type="range"
          min="0"
          max={trackMax}
          step="0.1"
          value={start}
          onChange={(e) => onStartChange(Math.min(Number(e.target.value), end))}
        />
      </label>
      <label>
        To{" "}
        <input
          aria-label="Window end"
          aria-valuetext={`${end.toFixed(1)} kilometres`}
          type="range"
          min="0"
          max={trackMax}
          step="0.1"
          value={end}
          onChange={(e) => onEndChange(Math.min(Math.max(Number(e.target.value), start), max))}
        />
      </label>
    </div>
  );
}

export default function App() {
  const [store] = useState(() => createAtlasStore(() => localStorage));

  const { routes, notice, canUndo } = useSyncExternalStore(store.subscribe, store.getSnapshot);

  const { setNotice } = store;
  const [active, setActive] = useState(routes[0]?.id ?? "");
  const [compare, setCompare] = useState(true);
  const [from, setFrom] = useState(1.5);
  const [to, setTo] = useState(5.5);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Session | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const sessionInput = useRef<HTMLInputElement>(null);
  const chosen = routes.find((r) => r.id === active) ?? routes[0];

  const visible = useMemo(
    () => (compare ? routes : chosen ? [chosen] : []),
    [compare, routes, chosen],
  );

  const totals = useMemo(
    () => routes.map((route) => ({ route, total: summary(route.points) })),
    [routes],
  );

  const overview = totals.find(({ route }) => route === chosen)?.total;

  const max = Math.max(
    1,
    ...totals.filter(({ route }) => visible.includes(route)).map(({ total }) => total.distance),
  );

  const end = Math.min(to, max);
  const start = Math.min(from, end);

  function loadDemo() {
    setActive(store.loadDemo());
  }

  function undo() {
    const restored = store.undo();

    if (restored !== undefined) {
      setActive(restored);
    }
  }

  async function importFile(file?: File) {
    if (!file || busy) {
      return;
    }

    setBusy(true);

    try {
      if (file.size > MAX_GPX_BYTES) {
        throw new Error("GPX files are limited to 5 MB.");
      }

      const parsed = parseGpx(decodeGpx(new Uint8Array(await file.arrayBuffer())), (t) =>
        new DOMParser().parseFromString(t, "application/xml"),
      );

      const route = {
        ...parsed,
        id: crypto.randomUUID(),
      };

      store.addRoute(route);
      setActive(route.id);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);

      if (input.current) {
        input.current.value = "";
      }
    }
  }

  function exportNotes() {
    const data = {
      version: 1,
      generatedAt: new Date().toISOString(),
      windowKm: { from: start, to: end },
      routes: routes.map((r) => ({
        name: r.name,
        ...summary(r.points),
        selected: summary(r.points, start, end),
      })),
      note: "Geometry/elevation diagnostics only. Decorative contours are not terrain. Raw GPX ascent is unsmoothed.",
    };

    download(JSON.stringify(data, null, 2), "trailbraid-notes.json");
    setNotice("Route notes exported.");
  }

  function saveSession() {
    download(
      serializeSession({
        routes,
        selected: chosen?.id ?? "",
        window: { from: start, to: end },
      }),
      "trailbraid-session.json",
    );
    setNotice("Session saved. The file contains your route coordinates; share it with care.");
  }

  async function previewSession(file?: File) {
    if (!file) {
      return;
    }

    try {
      if (file.size > MAX_SESSION_BYTES) {
        throw new Error("Session files are limited to 25 MB.");
      }

      setPending(parseSession(await file.text()));
    } catch (e) {
      setPending(null);
      setNotice(e instanceof Error ? e.message : "Session could not be opened.");
    } finally {
      if (sessionInput.current) {
        sessionInput.current.value = "";
      }
    }
  }

  function applySession() {
    if (!pending) {
      return;
    }

    store.replaceRoutes(pending.routes, "Session opened. Undo is available.");
    setActive(pending.selected);
    setFrom(pending.window.from);
    setTo(pending.window.to);
    setPending(null);
  }

  const segment = chosen ? summary(chosen.points, start, end) : null;

  return (
    <>
      <header>
        <div>
          <h1>Trailbraid</h1>
          <p>Your routes, seen differently.</p>
        </div>
        <nav>
          <button
            type="button"
            className="primary"
            onClick={() => input.current?.click()}
            disabled={busy}
          >
            {busy ? "Reading GPX…" : "Import GPX"}
          </button>
          <button type="button" onClick={exportNotes} disabled={!routes.length}>
            Export notes
          </button>
          <button type="button" onClick={saveSession} disabled={!routes.length}>
            Save session
          </button>
          <button type="button" onClick={() => sessionInput.current?.click()}>
            Open session
          </button>
        </nav>
        <input
          ref={sessionInput}
          hidden
          type="file"
          data-testid="session-input"
          accept=".json,application/json"
          onChange={(e) => {
            previewSession(e.target.files?.[0]).catch(() =>
              setNotice("Session could not be opened."),
            );
          }}
        />
        <input
          ref={input}
          hidden
          type="file"
          accept=".gpx,application/gpx+xml"
          onChange={(e) => {
            importFile(e.target.files?.[0]).catch(() => setNotice("Import failed."));
          }}
        />
      </header>
      {notice && (
        <div className="notice" role="status">
          {notice}
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss message">
            ×
          </button>
        </div>
      )}
      {pending && (
        <section className="session-preview" aria-label="Session preview">
          <h2>Replace this atlas with the session?</h2>
          <p>
            {pending.routes.length
              ? pending.routes
                  .map((r) => `${r.name} (${format(summary(r.points).distance, "km")})`)
                  .join(", ")
              : "No routes"}
            . Window {pending.window.from.toFixed(1)} – {pending.window.to.toFixed(1)} km.
          </p>
          <p>Your current routes are replaced. Undo route change reverses it during this visit.</p>
          <button type="button" className="primary" onClick={applySession}>
            Replace atlas
          </button>
          <button type="button" onClick={() => setPending(null)}>
            Cancel
          </button>
        </section>
      )}
      <main>
        <aside>
          <div className="row">
            <h2>Routes</h2>
            <button
              type="button"
              className="icon"
              onClick={() => input.current?.click()}
              aria-label="Import another route"
              disabled={busy}
            >
              +
            </button>
          </div>
          <div className="routes">
            {totals.map(({ route: r, total }) => (
              <div className={`route-row ${chosen?.id === r.id ? "selected" : ""}`} key={r.id}>
                <button
                  type="button"
                  className="route-select"
                  onClick={() => setActive(r.id)}
                  aria-pressed={chosen?.id === r.id}
                  aria-label={`${r.name} ${format(total.distance, "km")} · ${format(total.ascent, "m")} ascent`}
                >
                  <i style={{ background: r.color }} />
                  <span>
                    <strong>{r.name}</strong>
                    <small>
                      {format(total.distance, "km")} · {format(total.ascent, "m")} ascent
                    </small>
                  </span>
                </button>
                <button
                  type="button"
                  className="icon remove"
                  onClick={() => store.removeRoute(r.id)}
                  aria-label={`Remove ${r.name}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="compare"
            onClick={() => setCompare((c) => !c)}
            aria-pressed={compare}
          >
            <span aria-hidden="true">◯◯</span> {compare ? "Comparing routes" : "Compare routes"}
          </button>
          {overview && (
            <section>
              <h2>Route overview</h2>
              <dl>
                {[
                  ["Distance", format(overview.distance, "km")],
                  ["Ascent", format(overview.ascent, "m")],
                  ["Descent", format(overview.descent, "m")],
                  ["High point", format(overview.high, "m")],
                  ["Low point", format(overview.low, "m")],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <section className="tools">
            <h2>Keep exploring</h2>
            <button type="button" onClick={undo} disabled={!canUndo}>
              Undo route change
            </button>
            <button type="button" onClick={loadDemo}>
              Load demo routes
            </button>
            <small>
              Raw elevation, without smoothing. Gaps stay separate; missing elevation stays unknown.
            </small>
          </section>
        </aside>
        <div className="workspace">
          {routes.length ? (
            <>
              <Atlas
                routes={visible}
                active={chosen?.id ?? ""}
                from={start}
                to={end}
                onSelect={setActive}
              />
              <div className="explore">
                <div className="row">
                  <h2>Explore the climb</h2>
                  <span>
                    {start.toFixed(1)} – {end.toFixed(1)} km
                  </span>
                </div>
                <p>Move the window. The map and profiles update together.</p>
                <DistanceWindow
                  start={start}
                  end={end}
                  max={max}
                  onStartChange={setFrom}
                  onEndChange={setTo}
                />
                {segment && (
                  <section className="segment-summary">
                    <h3>Selected segment · {chosen?.name}</h3>
                    <dl>
                      {[
                        ["From", format(start, "km")],
                        ["To", format(end, "km")],
                        ["Distance", format(segment.distance, "km")],
                        ["Ascent", format(segment.ascent, "m")],
                        ["Descent", format(segment.descent, "m")],
                      ].map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}
                {visible.map((r) => (
                  <Profile route={r} from={start} to={end} maximum={max} key={r.id} />
                ))}
              </div>
            </>
          ) : (
            <div className="empty">
              <h2>A fresh page in your atlas.</h2>
              <p>Import a GPX track or explore the two synthetic demo routes.</p>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                Import your first GPX
              </button>
              <button type="button" onClick={loadDemo}>
                Load demo routes
              </button>
            </div>
          )}
        </div>
      </main>
      <footer>
        Local files. No map service. Synthetic demo routes.{" "}
        <span>Distances in km · elevations in m</span>
      </footer>
    </>
  );
}
