export type PointSource = "foreground" | "background" | "closed" | "unknown";

export type Point = {
  id: string;
  deviceId: string;
  tripId: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  capturedAt: number;
  receivedAt: number;
  source: PointSource;
  isMocked: boolean;
};

export type Trip = {
  id: string;
  deviceId: string;
  startedAt: number;
  endedAt: number | null;
};

export type TripSummary = Trip & {
  pointCount: number;
  lastCapturedAt: number | null;
};

export type Batch = {
  id: string;
  deviceId: string;
  tripId: string;
  pointCount: number;
  accepted: number;
  duplicates: number;
  receivedAt: number;
  durationMs: number;
};

export type EventRow = {
  id: number;
  at: number;
  deviceId: string | null;
  type: string;
  payload: string | null;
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

export type Device = {
  id: string;
  label: string;
  lastSeenAt: number | null;
  state: DeviceState | null;
};

export type ServerState = {
  now: number;
  devices: Device[];
  trips: Trip[];
  activeTrip: Trip | null;
  points: Point[];
  batches: Batch[];
  events: EventRow[];
  totals: { devices: number; trips: number; points: number; batches: number };
};
