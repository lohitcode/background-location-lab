import { useEffect, useState } from "react";
import {
  fetchDeviceTrips,
  fetchState,
  fetchTripPoints,
  replayBatch,
  resetLab,
} from "./api";
import MapPanel from "./components/MapPanel";
import type { Point, PointSource, ServerState, TripSummary } from "./types";

const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function clock(ms: number | null | undefined): string {
  return ms ? timeFormat.format(ms) : "—";
}

function age(ms: number | null | undefined, now: number): string {
  if (!ms) return "—";
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m ago`;
}

function duration(start: number, end: number | null): string {
  const seconds = Math.max(0, Math.round(((end ?? Date.now()) - start) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function delayClass(delay: number): string {
  return delay < 0 || delay > 60_000 ? "warn" : "";
}

function short(id: string): string {
  return id.slice(0, 8);
}

function payloadSummary(payload: string | null): string {
  if (!payload) return "";
  try {
    const text = JSON.stringify(JSON.parse(payload));
    return text.length > 160 ? `${text.slice(0, 157)}...` : text;
  } catch {
    return payload.length > 160 ? `${payload.slice(0, 157)}...` : payload;
  }
}

function SourceBadge({ source }: { source: PointSource }) {
  const label =
    source === "foreground" ? "FG" : source === "background" ? "BG" : source === "closed" ? "CLOSED" : "?";
  return <span className={`source source-${source}`}>{label}</span>;
}

export default function App() {
  const [state, setState] = useState<ServerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const [now, setNow] = useState(Date.now());

  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [points, setPoints] = useState<Point[]>([]);
  const [loadingTrips, setLoadingTrips] = useState(false);
  const [loadingPoints, setLoadingPoints] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const tick = async () => {
      try {
        const next = await fetchState();
        if (!cancelled) {
          setState(next);
          setError(null);
          setNow(Date.now());
        }
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        if (!cancelled) timer = window.setTimeout(tick, 1000);
      }
    };

    void tick();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);

  const devices = state?.devices ?? [];
  const selectedDevice = devices.find((device) => device.id === selectedDeviceId) ?? devices[0] ?? null;
  const effectiveDeviceId = selectedDevice?.id ?? null;
  const deviceState = selectedDevice?.state ?? null;

  useEffect(() => {
    if (!selectedDeviceId && devices[0]) setSelectedDeviceId(devices[0].id);
  }, [devices, selectedDeviceId]);

  useEffect(() => {
    if (!effectiveDeviceId) {
      setTrips([]);
      setSelectedTripId(null);
      return;
    }

    let cancelled = false;
    setLoadingTrips(true);

    const load = async () => {
      try {
        const next = await fetchDeviceTrips(effectiveDeviceId);
        if (cancelled) return;
        setTrips(next);
        setSelectedTripId((current) => {
          if (current && next.some((trip) => trip.id === current)) return current;
          return next.find((trip) => trip.endedAt === null)?.id ?? next[0]?.id ?? null;
        });
        setError(null);
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        if (!cancelled) setLoadingTrips(false);
      }
    };

    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [effectiveDeviceId]);

  useEffect(() => {
    if (!selectedTripId) {
      setPoints([]);
      return;
    }

    let cancelled = false;
    setLoadingPoints(true);

    const load = async () => {
      try {
        const next = await fetchTripPoints(selectedTripId);
        if (!cancelled) {
          setPoints(next);
          setError(null);
        }
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
      } finally {
        if (!cancelled) setLoadingPoints(false);
      }
    };

    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedTripId]);

  const deviceBatches = (state?.batches ?? []).filter((batch) => batch.deviceId === effectiveDeviceId);
  const lastBatch = deviceBatches[0];
  const online = lastBatch ? now - lastBatch.receivedAt < 30_000 : false;
  const selectedTrip = trips.find((trip) => trip.id === selectedTripId) ?? null;
  const lastPoint = points[points.length - 1];
  const queueDepth = deviceState?.queueDepth ?? 0;

  const handleReplay = async (batchId: string) => {
    setBusy(true);
    try {
      await replayBatch(batchId);
      setState(await fetchState());
      if (selectedTripId) setPoints(await fetchTripPoints(selectedTripId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm("Clear all devices, trips, points, batches and events?")) return;
    setBusy(true);
    try {
      await resetLab();
      setState(await fetchState());
      setSelectedDeviceId(null);
      setSelectedTripId(null);
      setTrips([]);
      setPoints([]);
      setFitKey(0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const selectDevice = (id: string) => {
    setSelectedDeviceId(id);
    setSelectedTripId(null);
    setPoints([]);
  };

  const selectTrip = (id: string) => {
    setSelectedTripId(id);
    setPoints([]);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1>Location Lab</h1>
          <p className="small">
            Android background location → Bun + Drizzle/SQLite → live dashboard
          </p>
        </div>
        <div className="topbar-actions">
          <span className={`pill ${online ? "ok" : "bad"}`}>{online ? "device online" : "no recent batch"}</span>
          <span className="small">{points.length} points</span>
          <span className="small">{state?.totals.batches ?? 0} batches</span>
          <button onClick={() => setFitKey((key) => key + 1)} disabled={points.length === 0}>
            Fit map
          </button>
          <button className="danger" onClick={() => void handleReset()} disabled={busy}>
            Reset lab
          </button>
        </div>
      </header>

      {error && <div className="banner bad">{error}</div>}

      <main className="grid">
        <section className="stack">
          <div className="panel map-panel">
            <div className="panel-head">
              <h2>Live trip</h2>
              <span className="small">
                {selectedTrip
                  ? `trip ${short(selectedTrip.id)} · started ${clock(selectedTrip.startedAt)}`
                  : "select a trip"}
              </span>
            </div>
            <MapPanel points={points} activeTrip={selectedTrip} fitKey={fitKey} />
            <div className="map-foot small">
              <span>
                last point: {lastPoint ? `${lastPoint.lat.toFixed(5)}, ${lastPoint.lng.toFixed(5)}` : "—"}
              </span>
              <span>age: {age(lastPoint?.capturedAt, now)}</span>
              <span>accuracy: {lastPoint?.accuracy != null ? `${Math.round(lastPoint.accuracy)} m` : "—"}</span>
              <span>source: {lastPoint ? <SourceBadge source={lastPoint.source} /> : "—"}</span>
              <span>mock: {lastPoint?.isMocked ? "yes" : "no"}</span>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>Coordinates</h2>
              <span className="small">{loadingPoints && points.length === 0 ? "loading…" : `${points.length} points`}</span>
            </div>
            <div className="table-wrap coordinates">
              <table>
                <thead>
                  <tr>
                    <th>captured</th>
                    <th>lat</th>
                    <th>lng</th>
                    <th>source</th>
                    <th>accuracy</th>
                    <th>received</th>
                    <th>delay</th>
                  </tr>
                </thead>
                <tbody>
                  {points.length === 0 && (
                    <tr>
                      <td colSpan={7} className="empty">
                        No points for this trip.
                      </td>
                    </tr>
                  )}
                  {points
                    .slice()
                    .reverse()
                    .map((point) => (
                      <tr key={point.id}>
                        <td className="mono">{clock(point.capturedAt)}</td>
                        <td className="mono">{point.lat.toFixed(5)}</td>
                        <td className="mono">{point.lng.toFixed(5)}</td>
                        <td>
                          <SourceBadge source={point.source} />
                        </td>
                        <td>{point.accuracy != null ? `${Math.round(point.accuracy)} m` : "—"}</td>
                        <td className="mono">{clock(point.receivedAt)}</td>
                        <td className={delayClass(point.receivedAt - point.capturedAt)}>
                          {point.receivedAt - point.capturedAt} ms
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>API log</h2>
              <span className="small">server events</span>
            </div>
            <div className="log">
              {(state?.events ?? []).length === 0 && <div className="empty">No events yet.</div>}
              {(state?.events ?? []).map((event) => (
                <div className="log-row" key={event.id}>
                  <span className="mono muted">{clock(event.at)}</span>
                  <span
                    className={`tag ${
                      event.type.includes("duplicate")
                        ? "warn"
                        : event.type.includes("not_found")
                          ? "bad"
                          : ""
                    }`}
                  >
                    {event.type}
                  </span>
                  <span className="mono">{event.deviceId ? short(event.deviceId) : "—"}</span>
                  <span className="mono muted ellipsis">{payloadSummary(event.payload)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <aside className="stack">
          <div className="panel">
            <div className="panel-head">
              <h2>Device</h2>
              <span className={`pill ${online ? "ok" : "bad"}`}>{online ? "online" : "idle"}</span>
            </div>
            {devices.length === 0 && <div className="empty">No device has reported yet.</div>}
            {devices.length > 0 && (
              <select
                className="select"
                value={effectiveDeviceId ?? ""}
                onChange={(event) => selectDevice(event.target.value)}
              >
                {devices.map((device) => (
                  <option key={device.id} value={device.id}>
                    {device.label || short(device.id)}
                  </option>
                ))}
              </select>
            )}
            {selectedDevice && (
              <div className="kv">
                <span>id</span>
                <span className="mono">{short(selectedDevice.id)}</span>
                <span>label</span>
                <span>{selectedDevice.label || "—"}</span>
                <span>last seen</span>
                <span>{age(selectedDevice.lastSeenAt, now)}</span>
                <span>app state</span>
                <span>{deviceState?.appState ?? "—"}</span>
                <span>foreground</span>
                <span>{deviceState?.permission ?? "—"}</span>
                <span>background</span>
                <span>{deviceState?.backgroundPermission ?? "—"}</span>
                <span>task</span>
                <span>{deviceState?.taskRegistered ? "registered" : "not registered"}</span>
                <span>service</span>
                <span>
                  {deviceState?.serviceRunning == null
                    ? "—"
                    : deviceState.serviceRunning
                      ? "running"
                      : "stopped"}
                </span>
                <span>battery</span>
                <span>
                  {deviceState?.batteryLevel != null
                    ? `${Math.round(deviceState.batteryLevel * 100)}%`
                    : "—"}
                </span>
                <span>api url</span>
                <span className="mono ellipsis">{deviceState?.apiUrl ?? "—"}</span>
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>Trips</h2>
              <span className="small">{loadingTrips && trips.length === 0 ? "loading…" : trips.length}</span>
            </div>
            {trips.length === 0 && <div className="empty">No trips for this device.</div>}
            <div className="trip-list">
              {trips.map((trip) => (
                <button
                  key={trip.id}
                  className={`trip-item ${trip.id === selectedTripId ? "active" : ""}`}
                  onClick={() => selectTrip(trip.id)}
                >
                  <span className="trip-main">
                    <span className="trip-time">{clock(trip.startedAt)}</span>
                    <span className="small">
                      {trip.endedAt ? `ended ${clock(trip.endedAt)}` : "LIVE"} · {trip.pointCount} points ·{" "}
                      {duration(trip.startedAt, trip.endedAt)}
                    </span>
                  </span>
                  <span className="chevron">›</span>
                </button>
              ))}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>Queue</h2>
              <span className="small">reported by app</span>
            </div>
            <div className="big">{queueDepth}</div>
            <div className="small">unsynced fixes</div>
            <div className="kv compact">
              <span>last sync</span>
              <span>{age(deviceState?.lastSyncAt, now)}</span>
              <span>last error</span>
              <span className={deviceState?.lastError ? "bad" : "muted"}>
                {deviceState?.lastError ?? "none"}
              </span>
              <span>last batch</span>
              <span>{lastBatch ? `${lastBatch.accepted}/${lastBatch.pointCount} accepted` : "—"}</span>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>Batches</h2>
              <span className="small">latest first</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>time</th>
                    <th>batch</th>
                    <th>points</th>
                    <th>accepted</th>
                    <th>dupes</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {deviceBatches.length === 0 && (
                    <tr>
                      <td colSpan={6} className="empty">
                        No batches for this device.
                      </td>
                    </tr>
                  )}
                  {deviceBatches.map((batch) => (
                    <tr key={batch.id}>
                      <td className="mono">{clock(batch.receivedAt)}</td>
                      <td className="mono">{short(batch.id)}</td>
                      <td>{batch.pointCount}</td>
                      <td>{batch.accepted}</td>
                      <td className={batch.duplicates > 0 ? "warn" : ""}>{batch.duplicates}</td>
                      <td>
                        <button className="tiny" onClick={() => void handleReplay(batch.id)} disabled={busy}>
                          replay
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>Totals</h2>
            </div>
            <div className="totals">
              <div>
                <strong>{state?.totals.devices ?? 0}</strong>
                <span>devices</span>
              </div>
              <div>
                <strong>{state?.totals.trips ?? 0}</strong>
                <span>trips</span>
              </div>
              <div>
                <strong>{state?.totals.points ?? 0}</strong>
                <span>points</span>
              </div>
              <div>
                <strong>{state?.totals.batches ?? 0}</strong>
                <span>batches</span>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <h2>Clock</h2>
            </div>
            <div className="kv compact">
              <span>server</span>
              <span className="mono">{clock(state?.now)}</span>
              <span>last point</span>
              <span className="mono">{clock(lastPoint?.capturedAt)}</span>
              <span>last received</span>
              <span className="mono">{clock(lastPoint?.receivedAt)}</span>
              <span>capture → receive</span>
              <span className={lastPoint ? delayClass(lastPoint.receivedAt - lastPoint.capturedAt) : ""}>
                {lastPoint ? `${lastPoint.receivedAt - lastPoint.capturedAt} ms` : "—"}
              </span>
            </div>
            <p className="small">
              Negative means the phone clock is ahead of the server; a large positive value is sync
              delay or a slow network.
            </p>
          </div>
        </aside>
      </main>
    </div>
  );
}
