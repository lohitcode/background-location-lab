import { Database } from "bun:sqlite";
import { asc, count, desc, eq, max, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { batches, devices, events, points, trips } from "./schema";
import type {
  BatchRequest,
  BatchResponse,
  DeviceState,
  PublicBatch,
  ServerState,
  TripSummary,
} from "./types";

const dbPath = process.env.LAB_DB ?? resolve(import.meta.dir, "../data/lab.db");
mkdirSync(dirname(dbPath), { recursive: true });

const sqlite = new Database(dbPath, { create: true });
sqlite.exec("PRAGMA journal_mode = WAL;");
sqlite.exec("PRAGMA foreign_keys = ON;");
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL DEFAULT '',
    state_json TEXT,
    last_seen_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS trips (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS points (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    trip_id TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    accuracy REAL,
    altitude REAL,
    speed REAL,
    heading REAL,
    captured_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'unknown',
    is_mocked INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX IF NOT EXISTS points_device_captured_idx ON points (device_id, captured_at);
  CREATE INDEX IF NOT EXISTS idx_points_trip ON points (trip_id, captured_at);

  CREATE TABLE IF NOT EXISTS batches (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    trip_id TEXT NOT NULL,
    point_count INTEGER NOT NULL,
    accepted INTEGER NOT NULL,
    duplicates INTEGER NOT NULL,
    received_at INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    payload_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    device_id TEXT,
    type TEXT NOT NULL,
    payload TEXT
  );
`);

export const db = drizzle(sqlite, { schema: { devices, trips, points, batches, events } });

function logEvent(type: string, deviceId: string | null, payload: unknown): void {
  db.insert(events)
    .values({
      at: Date.now(),
      deviceId,
      type,
      payload: payload === undefined ? null : JSON.stringify(payload),
    })
    .run();
}

export { logEvent };

export function upsertDevice(id: string, label: string): void {
  const now = Date.now();
  db.insert(devices)
    .values({ id, label, lastSeenAt: now })
    .onConflictDoUpdate({
      target: devices.id,
      set: {
        label: sql`CASE WHEN excluded.label != '' THEN excluded.label ELSE ${devices.label} END`,
        lastSeenAt: now,
      },
    })
    .run();
}

export function startTrip(tripId: string, deviceId: string, startedAt: number): void {
  upsertDevice(deviceId, "");
  db.insert(trips)
    .values({ id: tripId, deviceId, startedAt })
    .onConflictDoUpdate({
      target: trips.id,
      set: { deviceId, startedAt },
    })
    .run();
  logEvent("trip.started", deviceId, { tripId, startedAt });
}

export function endTrip(tripId: string, endedAt: number): void {
  db.update(trips).set({ endedAt }).where(eq(trips.id, tripId)).run();
  logEvent("trip.ended", null, { tripId, endedAt });
}

export function insertBatch(request: BatchRequest): BatchResponse {
  const t0 = performance.now();
  const now = Date.now();

  const existing = db
    .select({ id: batches.id })
    .from(batches)
    .where(eq(batches.id, request.batchId))
    .get();

  if (existing) {
    logEvent("batch.duplicate", request.deviceId, {
      batchId: request.batchId,
      tripId: request.tripId,
      points: request.points.length,
    });
    return { ok: true, accepted: 0, duplicates: request.points.length, serverTime: now };
  }

  let accepted = 0;
  let duplicates = 0;

  db.transaction((tx) => {
    for (const point of request.points) {
      const inserted = tx
        .insert(points)
        .values({
          id: point.id,
          deviceId: request.deviceId,
          tripId: request.tripId,
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy,
          altitude: point.altitude,
          speed: point.speed,
          heading: point.heading,
          capturedAt: point.capturedAt,
          receivedAt: now,
          source: point.source,
          isMocked: point.isMocked,
        })
        .onConflictDoNothing()
        .returning({ id: points.id })
        .all();
      if (inserted.length > 0) accepted++;
      else duplicates++;
    }

    tx.insert(batches)
      .values({
        id: request.batchId,
        deviceId: request.deviceId,
        tripId: request.tripId,
        pointCount: request.points.length,
        accepted,
        duplicates,
        receivedAt: now,
        durationMs: Math.round(performance.now() - t0),
        payloadJson: JSON.stringify(request),
      })
      .run();
  });

  upsertDevice(request.deviceId, "");
  logEvent("batch.accepted", request.deviceId, {
    batchId: request.batchId,
    tripId: request.tripId,
    points: request.points.length,
    accepted,
    duplicates,
  });

  return { ok: true, accepted, duplicates, serverTime: now };
}

export function replayBatch(batchId: string): BatchResponse | null {
  const row = db
    .select({ payloadJson: batches.payloadJson })
    .from(batches)
    .where(eq(batches.id, batchId))
    .get();
  if (!row) return null;
  return insertBatch(JSON.parse(row.payloadJson) as BatchRequest);
}

export function upsertState(state: DeviceState): void {
  const now = Date.now();
  db.insert(devices)
    .values({
      id: state.deviceId,
      label: state.label,
      stateJson: JSON.stringify(state),
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: devices.id,
      set: {
        label: sql`CASE WHEN excluded.label != '' THEN excluded.label ELSE ${devices.label} END`,
        stateJson: JSON.stringify(state),
        lastSeenAt: now,
      },
    })
    .run();

  logEvent("state.received", state.deviceId, {
    appState: state.appState,
    queueDepth: state.queueDepth,
    lastSyncAt: state.lastSyncAt,
    lastError: state.lastError,
  });
}

export function getTripPoints(tripId: string, limit = 2000) {
  return db
    .select()
    .from(points)
    .where(eq(points.tripId, tripId))
    .orderBy(asc(points.capturedAt))
    .limit(limit)
    .all();
}

export function getDeviceTrips(deviceId: string): TripSummary[] {
  return db
    .select({
      id: trips.id,
      deviceId: trips.deviceId,
      startedAt: trips.startedAt,
      endedAt: trips.endedAt,
      pointCount: count(points.id),
      lastCapturedAt: max(points.capturedAt),
    })
    .from(trips)
    .leftJoin(points, eq(points.tripId, trips.id))
    .where(eq(trips.deviceId, deviceId))
    .groupBy(trips.id)
    .orderBy(desc(trips.startedAt))
    .all();
}

export function getState(): ServerState {
  const deviceRows = db.select().from(devices).orderBy(desc(devices.lastSeenAt)).all();
  const tripRows = db.select().from(trips).orderBy(desc(trips.startedAt)).limit(20).all();
  const activeTrip = tripRows.find((trip) => trip.endedAt === null) ?? tripRows[0] ?? null;
  const pointRows = activeTrip ? getTripPoints(activeTrip.id) : [];
  const batchRows: PublicBatch[] = db
    .select({
      id: batches.id,
      deviceId: batches.deviceId,
      tripId: batches.tripId,
      pointCount: batches.pointCount,
      accepted: batches.accepted,
      duplicates: batches.duplicates,
      receivedAt: batches.receivedAt,
      durationMs: batches.durationMs,
    })
    .from(batches)
    .orderBy(desc(batches.receivedAt))
    .limit(20)
    .all();
  const eventRows = db.select().from(events).orderBy(desc(events.id)).limit(100).all();

  const total = (table: typeof devices | typeof trips | typeof points | typeof batches): number =>
    db.select({ n: count() }).from(table).get()?.n ?? 0;

  return {
    now: Date.now(),
    devices: deviceRows.map((device) => ({
      id: device.id,
      label: device.label,
      lastSeenAt: device.lastSeenAt,
      state: device.stateJson ? (JSON.parse(device.stateJson) as DeviceState) : null,
    })),
    trips: tripRows,
    activeTrip,
    points: pointRows,
    batches: batchRows,
    events: eventRows,
    totals: {
      devices: total(devices),
      trips: total(trips),
      points: total(points),
      batches: total(batches),
    },
  };
}

export function reset(): void {
  db.delete(events).run();
  db.delete(batches).run();
  db.delete(points).run();
  db.delete(trips).run();
  db.delete(devices).run();
  sqlite.exec("DELETE FROM sqlite_sequence WHERE name = 'events';");
  logEvent("lab.reset", null, { at: Date.now() });
}
