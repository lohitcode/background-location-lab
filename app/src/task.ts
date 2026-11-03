import * as BackgroundTask from "expo-background-task";
import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState } from "react-native";
import { postBatch } from "./api";
import { BATCH_SIZE, LOCATION_TASK, SYNC_TASK } from "./config";
import {
  enqueue,
  getActiveTripId,
  getDeviceId,
  getUiAliveAt,
  getUnsynced,
  markFailed,
  markSynced,
  setLastError,
  setLastSync,
} from "./db";
import type { BatchRequest, LocationPoint, PointSource } from "./types";

async function currentSource(): Promise<PointSource> {
  if (AppState.currentState === "active") return "foreground";
  const uiAliveAt = await getUiAliveAt();
  return Date.now() - uiAliveAt < 20_000 ? "background" : "closed";
}

export async function flushQueue(): Promise<{ sent: number; error: string | null }> {
  const rows = await getUnsynced(BATCH_SIZE);
  if (rows.length === 0) return { sent: 0, error: null };

  const tripId = rows[0]?.tripId;
  if (!tripId) return { sent: 0, error: null };
  const group = rows.filter((row) => row.tripId === tripId);
  const deviceId = await getDeviceId();

  const points: LocationPoint[] = group.map((row) => ({
    id: row.id,
    tripId,
    lat: row.lat,
    lng: row.lng,
    accuracy: row.accuracy,
    altitude: row.altitude,
    speed: row.speed,
    heading: row.heading,
    capturedAt: row.capturedAt,
    source: row.source,
    isMocked: row.isMocked,
  }));

  const request: BatchRequest = {
    deviceId,
    tripId,
    batchId: Crypto.randomUUID(),
    sentAt: Date.now(),
    points,
  };

  try {
    const response = await postBatch(request);
    await markSynced(
      group.map((row) => row.id),
      Date.now(),
    );
    await setLastSync(Date.now());
    await setLastError("");
    return { sent: response.accepted, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await markFailed(
      group.map((row) => row.id),
      message,
    );
    await setLastError(message);
    return { sent: 0, error: message };
  }
}

export async function flushAll(): Promise<{ sent: number; error: string | null }> {
  let sent = 0;
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = await flushQueue();
    sent += result.sent;
    if (result.error || result.sent === 0) return { sent, error: result.error };
  }
  return { sent, error: null };
}

if (!TaskManager.isTaskDefined(LOCATION_TASK)) {
  TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
    if (error) {
      await setLastError(`location: ${error.message}`);
      return;
    }
    const tripId = await getActiveTripId();
    if (!tripId) return;

    const payload = data as { locations?: Location.LocationObject[] } | undefined;
    const locations = payload?.locations ?? [];
    if (locations.length > 0) {
      const source = await currentSource();
      await enqueue(
        tripId,
        locations.map((location) => ({ ...location, source })),
      );
    }
    await flushAll();
  });
}

if (!TaskManager.isTaskDefined(SYNC_TASK)) {
  TaskManager.defineTask(SYNC_TASK, async () => {
    const result = await flushAll();
    return result.error
      ? BackgroundTask.BackgroundTaskResult.Failed
      : BackgroundTask.BackgroundTaskResult.Success;
  });
}
