import * as BackgroundTask from "expo-background-task";
import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { PermissionsAndroid, Platform } from "react-native";
import { endTrip as apiEndTrip, startTrip as apiStartTrip } from "./api";
import { LOCATION_TASK, SYNC_TASK } from "./config";
import {
  clearActiveTripId,
  getActiveTripId,
  getDeviceId,
  setActiveTripId,
  setLastError,
} from "./db";
import { flushAll } from "./task";

export async function startTrip(label: string): Promise<{ tripId: string }> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (foreground.status !== "granted") {
    throw new Error("Foreground location permission was not granted.");
  }

  const background = await Location.requestBackgroundPermissionsAsync();
  if (background.status !== "granted") {
    throw new Error("Background location permission was not granted.");
  }

  if (Platform.OS === "android" && Number(Platform.Version) >= 33) {
    await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  }

  const deviceId = await getDeviceId();
  const tripId = Crypto.randomUUID();
  await apiStartTrip(deviceId, tripId, label);
  await setActiveTripId(tripId);

  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: 10_000,
    distanceInterval: 0,
    pausesUpdatesAutomatically: false,
    foregroundService: {
      notificationTitle: "Trip tracking",
      notificationBody: "Location tracking is active",
      notificationColor: "#38e8c6",
      killServiceOnDestroy: false,
    },
  });

  if (!(await TaskManager.isTaskRegisteredAsync(SYNC_TASK))) {
    await BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: 15 });
  }

  return { tripId };
}

export async function stopTrip(): Promise<void> {
  const tripId = await getActiveTripId();
  await Location.stopLocationUpdatesAsync(LOCATION_TASK).catch(() => undefined);
  await flushAll();
  if (tripId) {
    await apiEndTrip(tripId).catch(async (error) => {
      await setLastError(error instanceof Error ? error.message : String(error));
    });
  }
  await clearActiveTripId();
}

export async function isRunning(): Promise<boolean> {
  return Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
}

export async function permissionState(): Promise<{ foreground: string; background: string }> {
  const foreground = await Location.getForegroundPermissionsAsync();
  const background = await Location.getBackgroundPermissionsAsync();
  return { foreground: foreground.status, background: background.status };
}
