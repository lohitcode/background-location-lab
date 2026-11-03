import { API_URL } from "./config";
import type { BatchRequest, BatchResponse, DeviceState, LocationPoint, TripSummary } from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${API_URL}${path}`, { ...init, signal: controller.signal });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`${init?.method ?? "GET"} ${path} -> ${response.status} ${body}`.trim());
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

export function startTrip(deviceId: string, tripId: string, label: string) {
  return request<{ ok: true; tripId: string; startedAt: number }>("/api/trips/start", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ deviceId, tripId, label, startedAt: Date.now() }),
  });
}

export function endTrip(tripId: string) {
  return request<{ ok: true; endedAt: number }>(
    `/api/trips/${encodeURIComponent(tripId)}/end`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ endedAt: Date.now() }),
    },
  );
}

export function postBatch(requestBody: BatchRequest) {
  return request<BatchResponse>("/api/locations/batch", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(requestBody),
  });
}

export function postState(state: DeviceState) {
  return request<{ ok: true }>(`/api/devices/${encodeURIComponent(state.deviceId)}/state`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(state),
  });
}

export async function fetchDeviceTrips(deviceId: string): Promise<TripSummary[]> {
  const body = await request<{ ok: true; trips: TripSummary[] }>(
    `/api/devices/${encodeURIComponent(deviceId)}/trips`,
  );
  return body.trips;
}

export async function fetchTripPoints(tripId: string): Promise<LocationPoint[]> {
  const body = await request<{ ok: true; points: LocationPoint[] }>(
    `/api/trips/${encodeURIComponent(tripId)}/points`,
  );
  return body.points;
}
