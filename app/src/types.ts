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

export type TripSummary = {
  id: string;
  deviceId: string;
  startedAt: number;
  endedAt: number | null;
  pointCount: number;
  lastCapturedAt: number | null;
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
