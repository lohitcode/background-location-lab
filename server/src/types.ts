import type { Batch, Device, Event, Point, Trip } from "./schema";

export type PointSource = "foreground" | "background" | "closed" | "unknown";

export type LocationPoint = {
  id: string;
  tripId: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  capturedAt: number;
  source: PointSource;
  isMocked: boolean;
};

export type BatchRequest = {
  deviceId: string;
  tripId: string;
  batchId: string;
  sentAt: number;
  points: LocationPoint[];
};

export type BatchResponse = {
  ok: true;
  accepted: number;
  duplicates: number;
  serverTime: number;
};

export type DeviceState = {
  deviceId: string;
  label: string;
  appState: "active" | "background" | "inactive";
  permission: "granted" | "denied" | "undetermined";
  backgroundPermission: "granted" | "denied" | "undetermined";
  taskRegistered: boolean;
  serviceRunning: boolean | null;
  queueDepth: number;
  lastSyncAt: number | null;
  lastError: string | null;
  batteryLevel: number | null;
  apiUrl: string;
  reportedAt: number;
};

export type DeviceRow = Device;
export type TripRow = Trip;
export type PointRow = Point;
export type BatchRow = Batch;
export type EventRow = Event;
export type PublicBatch = Omit<BatchRow, "payloadJson">;

export type TripSummary = {
  id: string;
  deviceId: string;
  startedAt: number;
  endedAt: number | null;
  pointCount: number;
  lastCapturedAt: number | null;
};

export type ServerState = {
  now: number;
  devices: Array<{
    id: string;
    label: string;
    lastSeenAt: number | null;
    state: DeviceState | null;
  }>;
  trips: TripRow[];
  activeTrip: TripRow | null;
  points: PointRow[];
  batches: PublicBatch[];
  events: EventRow[];
  totals: { devices: number; trips: number; points: number; batches: number };
};
