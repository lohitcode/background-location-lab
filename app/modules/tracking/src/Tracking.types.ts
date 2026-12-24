export type TrackingStatus = {
  running: boolean;
  tripId: string | null;
  queueDepth: number;
  lastSyncAt: number | null;
  lastError: string | null;
  lastSource: "foreground" | "background" | "closed" | null;
  startedAt: number | null;
};
