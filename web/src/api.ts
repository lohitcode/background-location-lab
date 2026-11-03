import type { Point, ServerState, TripSummary } from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${response.status} ${body}`.trim());
  }
  return (await response.json()) as T;
}

export function fetchState(): Promise<ServerState> {
  return request<ServerState>("/api/state");
}

export async function fetchDeviceTrips(deviceId: string): Promise<TripSummary[]> {
  const body = await request<{ ok: true; trips: TripSummary[] }>(
    `/api/devices/${encodeURIComponent(deviceId)}/trips`,
  );
  return body.trips;
}

export async function fetchTripPoints(tripId: string): Promise<Point[]> {
  const body = await request<{ ok: true; points: Point[] }>(
    `/api/trips/${encodeURIComponent(tripId)}/points`,
  );
  return body.points;
}

export function replayBatch(batchId: string): Promise<unknown> {
  return request(`/api/batches/${encodeURIComponent(batchId)}/replay`, { method: "POST" });
}

export function resetLab(): Promise<unknown> {
  return request("/api/reset", { method: "POST" });
}
