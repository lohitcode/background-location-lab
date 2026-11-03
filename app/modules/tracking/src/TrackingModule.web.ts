import type { TrackingStatus } from "./Tracking.types";

const empty: TrackingStatus = {
  running: false,
  tripId: null,
  queueDepth: 0,
  lastSyncAt: null,
  lastError: null,
  lastSource: null,
  startedAt: null,
};

const Tracking = {
  startTrip: () => false,
  stopTrip: () => false,
  flush: () => false,
  getStatus: (): TrackingStatus => empty,
  killMainProcess: () => undefined,
};

export default Tracking;
export type { TrackingStatus } from "./Tracking.types";
