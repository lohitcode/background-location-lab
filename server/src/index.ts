import {
  endTrip,
  getDeviceTrips,
  getState,
  getTripPoints,
  insertBatch,
  logEvent,
  replayBatch,
  reset,
  startTrip,
  upsertState,
} from "./db";
import type { BatchRequest, DeviceState, PointSource } from "./types";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: CORS });
}

function bad(message: string, status = 400): Response {
  return json({ ok: false, error: message }, status);
}

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

type RawPoint = {
  id: string;
  lat: number;
  lng: number;
  capturedAt: number;
  accuracy?: unknown;
  altitude?: unknown;
  speed?: unknown;
  heading?: unknown;
  source?: unknown;
  isMocked?: unknown;
};

function isPoint(value: unknown): value is RawPoint {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.lat === "number" &&
    typeof value.lng === "number" &&
    typeof value.capturedAt === "number"
  );
}

function sourceOf(value: unknown): PointSource {
  return value === "foreground" || value === "background" || value === "closed" ? value : "unknown";
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeBatch(value: unknown): BatchRequest | null {
  if (!isRecord(value)) return null;
  const { deviceId, tripId, batchId, sentAt, points } = value;
  if (
    typeof deviceId !== "string" ||
    typeof tripId !== "string" ||
    typeof batchId !== "string" ||
    !Array.isArray(points) ||
    !points.every(isPoint)
  ) {
    return null;
  }
  return {
    deviceId,
    tripId,
    batchId,
    sentAt: typeof sentAt === "number" ? sentAt : Date.now(),
    points: (points as RawPoint[]).map((point) => ({
      id: point.id,
      tripId,
      lat: point.lat,
      lng: point.lng,
      accuracy: numberOrNull(point.accuracy),
      altitude: numberOrNull(point.altitude),
      speed: numberOrNull(point.speed),
      heading: numberOrNull(point.heading),
      capturedAt: point.capturedAt,
      source: sourceOf(point.source),
      isMocked: point.isMocked === true,
    })),
  };
}

function normalizeState(value: unknown, deviceId: string): DeviceState | null {
  if (!isRecord(value)) return null;
  const appState = value.appState;
  if (appState !== "active" && appState !== "background" && appState !== "inactive") return null;
  return {
    deviceId,
    label: typeof value.label === "string" ? value.label : "",
    appState,
    permission: value.permission === "granted" ? "granted" : value.permission === "denied" ? "denied" : "undetermined",
    backgroundPermission:
      value.backgroundPermission === "granted"
        ? "granted"
        : value.backgroundPermission === "denied"
          ? "denied"
          : "undetermined",
    taskRegistered: value.taskRegistered === true,
    serviceRunning: typeof value.serviceRunning === "boolean" ? value.serviceRunning : null,
    queueDepth: typeof value.queueDepth === "number" ? value.queueDepth : 0,
    lastSyncAt: typeof value.lastSyncAt === "number" ? value.lastSyncAt : null,
    lastError: typeof value.lastError === "string" ? value.lastError : null,
    batteryLevel: typeof value.batteryLevel === "number" ? value.batteryLevel : null,
    apiUrl: typeof value.apiUrl === "string" ? value.apiUrl : "",
    reportedAt: typeof value.reportedAt === "number" ? value.reportedAt : Date.now(),
  };
}

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

  if (method === "GET" && path === "/api/health") {
    return json({ ok: true, now: Date.now() });
  }

  if (method === "GET" && path === "/api/state") {
    return json(getState());
  }

  if (method === "POST" && path === "/api/reset") {
    reset();
    return json({ ok: true });
  }

  if (method === "POST" && path === "/api/trips/start") {
    const body = await readJson(request);
    if (!isRecord(body) || typeof body.deviceId !== "string" || body.deviceId.length === 0) {
      return bad("deviceId is required");
    }
    const tripId = typeof body.tripId === "string" && body.tripId.length > 0 ? body.tripId : crypto.randomUUID();
    const startedAt = typeof body.startedAt === "number" ? body.startedAt : Date.now();
    startTrip(tripId, body.deviceId, startedAt);
    return json({ ok: true, tripId, startedAt });
  }

  const endMatch = path.match(/^\/api\/trips\/([^/]+)\/end$/);
  if (method === "POST" && endMatch) {
    const body = await readJson(request);
    const endedAt = isRecord(body) && typeof body.endedAt === "number" ? body.endedAt : Date.now();
    endTrip(decodeURIComponent(endMatch[1] ?? ""), endedAt);
    return json({ ok: true, endedAt });
  }

  if (method === "POST" && path === "/api/locations/batch") {
    const batch = normalizeBatch(await readJson(request));
    if (!batch) return bad("invalid batch payload");
    return json(insertBatch(batch));
  }

  const replayMatch = path.match(/^\/api\/batches\/([^/]+)\/replay$/);
  if (method === "POST" && replayMatch) {
    const result = replayBatch(decodeURIComponent(replayMatch[1] ?? ""));
    if (!result) return bad("batch not found", 404);
    return json(result);
  }

  const stateMatch = path.match(/^\/api\/devices\/([^/]+)\/state$/);
  if (method === "POST" && stateMatch) {
    const deviceId = decodeURIComponent(stateMatch[1] ?? "");
    if (deviceId.length === 0) return bad("deviceId is required");
    const state = normalizeState(await readJson(request), deviceId);
    if (!state) return bad("invalid state payload");
    upsertState(state);
    return json({ ok: true });
  }

  const deviceTripsMatch = path.match(/^\/api\/devices\/([^/]+)\/trips$/);
  if (method === "GET" && deviceTripsMatch) {
    const deviceId = decodeURIComponent(deviceTripsMatch[1] ?? "");
    return json({ ok: true, trips: getDeviceTrips(deviceId) });
  }

  const pointsMatch = path.match(/^\/api\/trips\/([^/]+)\/points$/);
  if (method === "GET" && pointsMatch) {
    const tripId = decodeURIComponent(pointsMatch[1] ?? "");
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 2000), 5000);
    return json({ ok: true, points: getTripPoints(tripId, limit) });
  }

  logEvent("http.not_found", null, { method, path });
  return bad("not found", 404);
}

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: process.env.HOST ?? "0.0.0.0",
  async fetch(request) {
    const started = performance.now();
    const response = await handle(request);
    const url = new URL(request.url);
    console.log(
      `${request.method} ${url.pathname} ${response.status} ${Math.round(performance.now() - started)}ms`,
    );
    return response;
  },
});

console.log(`location-lab server listening on http://${server.hostname}:${server.port}`);
