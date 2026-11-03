import * as Crypto from "expo-crypto";
import * as SQLite from "expo-sqlite";
import type { LocationPoint, PointSource } from "./types";

export type IncomingLocation = {
  coords: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    altitude: number | null;
    speed: number | null;
    heading: number | null;
  };
  timestamp: number;
  source: PointSource;
  mocked?: boolean;
};

export type QueuedPoint = LocationPoint & {
  syncedAt: number | null;
  attempts: number;
  lastError: string | null;
};

type QueueRow = {
  id: string;
  trip_id: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  captured_at: number;
  source: string;
  is_mocked: number;
  synced_at: number | null;
  attempts: number;
  last_error: string | null;
};

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS location_queue (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    accuracy REAL,
    altitude REAL,
    speed REAL,
    heading REAL,
    captured_at INTEGER NOT NULL,
    source TEXT NOT NULL DEFAULT 'unknown',
    is_mocked INTEGER NOT NULL DEFAULT 0,
    synced_at INTEGER,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_queue_unsynced ON location_queue (synced_at, captured_at);
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("location-lab.db");
      await db.execAsync(SCHEMA);
      return db;
    })();
  }
  return dbPromise;
}

export async function initDb(): Promise<void> {
  await getDb();
}

async function getMeta(key: string): Promise<string | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM meta WHERE key = ?", key);
  return row?.value ?? null;
}

async function setMeta(key: string, value: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    key,
    value,
  );
}

async function deleteMeta(key: string): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM meta WHERE key = ?", key);
}

export async function getDeviceId(): Promise<string> {
  const existing = await getMeta("deviceId");
  if (existing) return existing;
  const id = Crypto.randomUUID();
  await setMeta("deviceId", id);
  return id;
}

export async function getActiveTripId(): Promise<string | null> {
  return getMeta("activeTripId");
}

export async function setActiveTripId(tripId: string): Promise<void> {
  await setMeta("activeTripId", tripId);
}

export async function clearActiveTripId(): Promise<void> {
  await deleteMeta("activeTripId");
}

export async function getLastSync(): Promise<number | null> {
  const value = await getMeta("lastSyncAt");
  return value ? Number(value) : null;
}

export async function setLastSync(at: number): Promise<void> {
  await setMeta("lastSyncAt", String(at));
}

export async function getUiAliveAt(): Promise<number> {
  const value = await getMeta("uiAliveAt");
  return value ? Number(value) : 0;
}

export async function setUiAliveAt(at: number): Promise<void> {
  await setMeta("uiAliveAt", String(at));
}

export async function getLastError(): Promise<string | null> {
  const value = await getMeta("lastError");
  return value ? value : null;
}

export async function setLastError(error: string): Promise<void> {
  if (error) await setMeta("lastError", error);
  else await deleteMeta("lastError");
}

export async function enqueue(tripId: string, locations: IncomingLocation[]): Promise<number> {
  const db = await getDb();
  let inserted = 0;
  await db.withTransactionAsync(async () => {
    for (const location of locations) {
      const result = await db.runAsync(
        `INSERT OR IGNORE INTO location_queue
           (id, trip_id, lat, lng, accuracy, altitude, speed, heading, captured_at, source, is_mocked)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        Crypto.randomUUID(),
        tripId,
        location.coords.latitude,
        location.coords.longitude,
        location.coords.accuracy,
        location.coords.altitude,
        location.coords.speed,
        location.coords.heading,
        location.timestamp,
        location.source,
        location.mocked ? 1 : 0,
      );
      inserted += result.changes;
    }
  });
  return inserted;
}

export async function getUnsynced(limit: number): Promise<QueuedPoint[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<QueueRow>(
    "SELECT * FROM location_queue WHERE synced_at IS NULL ORDER BY captured_at ASC LIMIT ?",
    limit,
  );
  return rows.map((row) => ({
    id: row.id,
    tripId: row.trip_id,
    lat: row.lat,
    lng: row.lng,
    accuracy: row.accuracy,
    altitude: row.altitude,
    speed: row.speed,
    heading: row.heading,
    capturedAt: row.captured_at,
    source: row.source as PointSource,
    isMocked: row.is_mocked === 1,
    syncedAt: row.synced_at,
    attempts: row.attempts,
    lastError: row.last_error,
  }));
}

export async function markSynced(ids: string[], at: number): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const placeholders = ids.map(() => "?").join(",");
  await db.runAsync(`UPDATE location_queue SET synced_at = ? WHERE id IN (${placeholders})`, at, ...ids);
}

export async function markFailed(ids: string[], error: string): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDb();
  const placeholders = ids.map(() => "?").join(",");
  await db.runAsync(
    `UPDATE location_queue SET attempts = attempts + 1, last_error = ? WHERE id IN (${placeholders})`,
    error,
    ...ids,
  );
}

export async function queueDepth(): Promise<number> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM location_queue WHERE synced_at IS NULL",
  );
  return row?.n ?? 0;
}

export async function clearQueue(): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM location_queue");
}
