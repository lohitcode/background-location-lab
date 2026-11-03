import * as Crypto from "expo-crypto";
import * as Location from "expo-location";
import { PermissionsAndroid, Platform } from "react-native";
import Tracking from "../modules/tracking/src/TrackingModule";
import { endTrip as apiEndTrip, startTrip as apiStartTrip } from "./api";
import { API_URL } from "./config";
import { getDeviceId } from "./db";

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

  const started = Tracking.startTrip(API_URL, deviceId, tripId, label);
  if (!started) {
    throw new Error("Native tracking service did not start.");
  }

  return { tripId };
}

export async function stopTrip(): Promise<void> {
  const status = Tracking.getStatus();
  Tracking.stopTrip();
  if (status.tripId) {
    await apiEndTrip(status.tripId).catch(() => undefined);
  }
}

export async function isRunning(): Promise<boolean> {
  return Tracking.getStatus().running;
}

export async function permissionState(): Promise<{ foreground: string; background: string }> {
  const foreground = await Location.getForegroundPermissionsAsync();
  const background = await Location.getBackgroundPermissionsAsync();
  return { foreground: foreground.status, background: background.status };
}
