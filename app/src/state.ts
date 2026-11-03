import * as Battery from "expo-battery";
import * as Device from "expo-device";
import * as Location from "expo-location";
import { AppState } from "react-native";
import Tracking from "../modules/tracking/src/TrackingModule";
import { postState } from "./api";
import { API_URL } from "./config";
import { getDeviceId } from "./db";
import type { DeviceState } from "./types";

export async function reportState(): Promise<void> {
  const deviceId = await getDeviceId();

  const [foreground, background, battery] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
    Battery.getBatteryLevelAsync().catch(() => -1),
  ]);

  const status = Tracking.getStatus();

  const appState =
    AppState.currentState === "active"
      ? "active"
      : AppState.currentState === "background"
        ? "background"
        : "inactive";

  const state: DeviceState = {
    deviceId,
    label: Device.modelName ?? Device.deviceName ?? "Android device",
    appState,
    permission:
      foreground.status === "granted"
        ? "granted"
        : foreground.status === "denied"
          ? "denied"
          : "undetermined",
    backgroundPermission:
      background.status === "granted"
        ? "granted"
        : background.status === "denied"
          ? "denied"
          : "undetermined",
    taskRegistered: status.running,
    serviceRunning: status.running,
    queueDepth: status.queueDepth,
    lastSyncAt: status.lastSyncAt,
    lastError: status.lastError,
    batteryLevel: battery >= 0 ? battery : null,
    apiUrl: API_URL,
    reportedAt: Date.now(),
  };

  await postState(state);
}
