import { requireNativeModule } from "expo";
import type { TrackingStatus } from "./Tracking.types";

const native = requireNativeModule("Tracking");

const Tracking = {
  startTrip(apiUrl: string, deviceId: string, tripId: string, label: string): boolean {
    return native.startTrip(apiUrl, deviceId, tripId, label);
  },

  stopTrip(): boolean {
    return native.stopTrip();
  },

  flush(): boolean {
    return native.flush();
  },

  getStatus(): TrackingStatus {
    return JSON.parse(native.getStatus()) as TrackingStatus;
  },

  killMainProcess(): void {
    native.killMainProcess();
  },
};

export default Tracking;
export type { TrackingStatus } from "./Tracking.types";
