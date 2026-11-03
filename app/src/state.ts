import * as Battery from "expo-battery";
import * as Device from "expo-device";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState } from "react-native";
import { postState } from "./api";
import { API_URL, LOCATION_TASK } from "./config";
import { getDeviceId, getLastError, getLastSync, queueDepth } from "./db";
import type { DeviceState } from "./types";

export async function reportState(): Promise<void> {
  const deviceId = await getDeviceId();

  const [foreground, background, taskRegistered, serviceRunning, queue, lastSync, lastError, battery] =
    await Promise.all([
      Location.getForegroundPermissionsAsync(),
      Location.getBackgroundPermissionsAsync(),
      TaskManager.isTaskRegisteredAsync(LOCATION_TASK),
      Location.hasStartedLocationUpdatesAsync(LOCATION_TASK),
      queueDepth(),
      getLastSync(),
      getLastError(),
      Battery.getBatteryLevelAsync().catch(() => -1),
    ]);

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
    taskRegistered,
    serviceRunning,
    queueDepth: queue,
    lastSyncAt: lastSync,
    lastError,
    batteryLevel: battery >= 0 ? battery : null,
    apiUrl: API_URL,
    reportedAt: Date.now(),
  };

  await postState(state);
}
