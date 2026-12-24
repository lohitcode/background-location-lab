import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { fetchDeviceTrips, fetchTripPoints } from "./src/api";
import TripMap from "./src/components/TripMap";
import { API_URL } from "./src/config";
import { getDeviceId, initDb } from "./src/db";
import { permissionState, startTrip, stopTrip } from "./src/location";
import { reportState } from "./src/state";
import Tracking from "./modules/tracking/src/TrackingModule";
import type { LocationPoint, PointSource, TripSummary } from "./src/types";

const MONO = Platform.OS === "android" ? "monospace" : "Menlo";
const TOP_PADDING = Platform.OS === "android" ? (StatusBar.currentHeight ?? 24) + 8 : 12;

function permissionLabel(status: string): string {
  return status === "granted" ? "on" : status === "denied" ? "off" : "—";
}

function fmtTime(ms: number | null): string {
  return ms ? new Date(ms).toLocaleTimeString() : "—";
}

function fmtDateTime(ms: number | null): string {
  return ms ? new Date(ms).toLocaleString() : "—";
}

function fmtDuration(start: number, end: number | null): string {
  const seconds = Math.max(0, Math.round(((end ?? Date.now()) - start) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function SourceBadge({ source }: { source: PointSource }) {
  const label =
    source === "foreground" ? "FG" : source === "background" ? "BG" : source === "closed" ? "CLOSED" : "?";
  return (
    <Text
      style={[
        styles.badge,
        source === "foreground"
          ? styles.badgeFg
          : source === "background"
            ? styles.badgeBg
            : source === "closed"
              ? styles.badgeClosed
              : styles.badgeUnknown,
      ]}
    >
      {label}
    </Text>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

export default function App() {
  const [deviceId, setDeviceId] = useState("");
  const [screen, setScreen] = useState<"home" | "trip">("home");
  const [trips, setTrips] = useState<TripSummary[]>([]);
  const [selectedTrip, setSelectedTrip] = useState<TripSummary | null>(null);
  const [points, setPoints] = useState<LocationPoint[]>([]);
  const [loadingPoints, setLoadingPoints] = useState(false);
  const [running, setRunning] = useState(false);
  const [queue, setQueue] = useState(0);
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [permissions, setPermissions] = useState({ foreground: "undetermined", background: "undetermined" });
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const addLog = useCallback((line: string) => {
    setLog((current) => [`${new Date().toLocaleTimeString()}  ${line}`, ...current].slice(0, 8));
  }, []);

  const refreshHome = useCallback(async () => {
    try {
      const id = await getDeviceId();
      const status = Tracking.getStatus();
      setDeviceId(id);
      setRunning(status.running);
      setQueue(status.queueDepth);
      setLastSync(status.lastSyncAt);
      setLastError(status.lastError);
      setPermissions(await permissionState());
      setTrips(await fetchDeviceTrips(id));
    } catch (error) {
      addLog(`refresh: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [addLog]);

  useEffect(() => {
    let active = true;

    (async () => {
      await initDb();
      if (!active) return;
      await refreshHome();
      await reportState().catch(() => undefined);
    })().catch((error) => addLog(`init: ${error instanceof Error ? error.message : String(error)}`));

    const homeTimer = setInterval(() => void refreshHome(), 5000);
    const stateTimer = setInterval(() => void reportState().catch(() => undefined), 10_000);

    return () => {
      active = false;
      clearInterval(homeTimer);
      clearInterval(stateTimer);
    };
  }, [refreshHome, addLog]);

  const handleStart = async () => {
    setBusy(true);
    try {
      const result = await startTrip("Location Lab device");
      addLog(`trip started ${result.tripId.slice(0, 8)}`);
      await refreshHome();
      await reportState().catch(() => undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      addLog(`start failed: ${message}`);
      Alert.alert("Could not start trip", message);
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      await stopTrip();
      addLog("trip stopped");
      await refreshHome();
      await reportState().catch(() => undefined);
    } catch (error) {
      addLog(`stop failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleOpenTrip = async (trip: TripSummary) => {
    setSelectedTrip(trip);
    setScreen("trip");
    setLoadingPoints(true);
    try {
      setPoints(await fetchTripPoints(trip.id));
    } catch (error) {
      addLog(`points: ${error instanceof Error ? error.message : String(error)}`);
      setPoints([]);
    } finally {
      setLoadingPoints(false);
    }
  };

  const handleRefreshTrip = async () => {
    if (!selectedTrip) return;
    setLoadingPoints(true);
    try {
      const nextTrips = await fetchDeviceTrips(deviceId);
      setTrips(nextTrips);
      setSelectedTrip(nextTrips.find((trip) => trip.id === selectedTrip.id) ?? selectedTrip);
      setPoints(await fetchTripPoints(selectedTrip.id));
    } catch (error) {
      addLog(`refresh trip: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoadingPoints(false);
    }
  };

  const handleBack = () => {
    setScreen("home");
    setSelectedTrip(null);
    setPoints([]);
    void refreshHome();
  };

  if (screen === "trip" && selectedTrip) {
    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar barStyle="light-content" />
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.header}>
            <Pressable onPress={handleBack} style={styles.back}>
              <Text style={styles.backText}>‹ Trips</Text>
            </Pressable>
            <Pressable onPress={() => void handleRefreshTrip()} style={styles.refresh} disabled={loadingPoints}>
              <Text style={styles.refreshText}>{loadingPoints ? "Loading…" : "Refresh"}</Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardLabel}>TRIP {selectedTrip.id.slice(0, 8)}</Text>
            <Text style={styles.tripTitle}>{fmtDateTime(selectedTrip.startedAt)}</Text>
            <Text style={styles.muted}>
              {selectedTrip.endedAt ? `ended ${fmtDateTime(selectedTrip.endedAt)}` : "LIVE"} ·{" "}
              {selectedTrip.pointCount} points · {fmtDuration(selectedTrip.startedAt, selectedTrip.endedAt)}
            </Text>
          </View>

          <View style={styles.mapWrap}>
            {loadingPoints ? (
              <ActivityIndicator color="#38e8c6" style={styles.mapLoading} />
            ) : (
              <TripMap points={points} />
            )}
          </View>

          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardLabel}>COORDINATES</Text>
              <Text style={styles.muted}>{points.length}</Text>
            </View>
            {points.length === 0 && <Text style={styles.empty}>No points yet.</Text>}
            {points
              .slice()
              .reverse()
              .map((point) => (
                <View key={point.id} style={styles.pointRow}>
                  <View style={styles.pointMain}>
                    <Text style={styles.pointCoord}>
                      {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
                    </Text>
                    <Text style={styles.muted}>
                      {fmtTime(point.capturedAt)} ·{" "}
                      {point.accuracy != null ? `${Math.round(point.accuracy)} m` : "—"} ·{" "}
                      {point.isMocked ? "mock" : "gps"}
                    </Text>
                  </View>
                  <SourceBadge source={point.source} />
                </View>
              ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <View>
            <Text style={styles.title}>Location Lab</Text>
            <Text style={styles.subtitle}>Start a trip. Close the app. Watch the queue.</Text>
          </View>
          <View style={[styles.statusDot, running ? styles.dotOn : styles.dotOff]} />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>TRIP</Text>
          <Text style={styles.bigStatus}>{running ? "Tracking" : "Not tracking"}</Text>
          <Text style={styles.muted}>
            {running
              ? "Foreground service and notification are active."
              : "Start a trip to collect fixes."}
          </Text>
          <Pressable
            style={[styles.primary, running ? styles.stop : styles.start, busy && styles.disabled]}
            onPress={running ? () => void handleStop() : () => void handleStart()}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator color="#081014" />
            ) : (
              <Text style={styles.primaryText}>{running ? "Stop trip" : "Start trip"}</Text>
            )}
          </Pressable>
        </View>

        <View style={styles.row}>
          <Stat label="queue" value={String(queue)} />
          <Stat label="last sync" value={lastSync ? fmtTime(lastSync) : "—"} />
          <Stat label="fg / bg" value={`${permissionLabel(permissions.foreground)} / ${permissionLabel(permissions.background)}`} />
        </View>

        {lastError && <Text style={styles.error}>last error: {lastError}</Text>}

        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardLabel}>OLD TRIPS</Text>
            <Text style={styles.muted}>{trips.length}</Text>
          </View>
          {trips.length === 0 && <Text style={styles.empty}>No trips yet.</Text>}
          {trips.map((trip) => (
            <Pressable key={trip.id} style={styles.tripRow} onPress={() => void handleOpenTrip(trip)}>
              <View style={styles.pointMain}>
                <Text style={styles.tripTitle}>{fmtDateTime(trip.startedAt)}</Text>
                <Text style={styles.muted}>
                  {trip.endedAt ? `ended ${fmtTime(trip.endedAt)}` : "LIVE"} · {trip.pointCount} points ·{" "}
                  {fmtDuration(trip.startedAt, trip.endedAt)}
                </Text>
              </View>
              <Text style={styles.chevron}>›</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>LOG</Text>
          {log.length === 0 && <Text style={styles.empty}>No app events yet.</Text>}
          {log.map((line, index) => (
            <Text key={`${index}-${line}`} style={styles.logLine}>
              {line}
            </Text>
          ))}
        </View>

        {__DEV__ && running && (
          <Pressable
            style={styles.kill}
            onPress={() =>
              Alert.alert(
                "Kill RN process?",
                "The native :tracking process should keep collecting and uploading.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Kill",
                    style: "destructive",
                    onPress: () => Tracking.killMainProcess(),
                  },
                ],
              )
            }
          >
            <Text style={styles.killText}>Kill RN process (proof)</Text>
          </Pressable>
        )}

        <Text style={styles.footer}>
          device {deviceId.slice(0, 8)} · api {API_URL}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#0b0f14",
  },
  scroll: {
    padding: 16,
    paddingTop: TOP_PADDING,
    paddingBottom: 40,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    letterSpacing: -0.5,
    color: "#e6edf3",
  },
  subtitle: {
    color: "#8b9bb0",
    fontSize: 12,
    marginTop: 2,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  dotOn: {
    backgroundColor: "#3ddc97",
  },
  dotOff: {
    backgroundColor: "#3a4a5a",
  },
  card: {
    backgroundColor: "#111820",
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: "#1e2a36",
    marginBottom: 12,
  },
  cardHead: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  cardLabel: {
    color: "#8b9bb0",
    fontSize: 10,
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  bigStatus: {
    fontSize: 30,
    fontWeight: "700",
    color: "#e6edf3",
  },
  muted: {
    color: "#8b9bb0",
    fontSize: 12,
  },
  primary: {
    marginTop: 14,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  start: {
    backgroundColor: "#38e8c6",
  },
  stop: {
    backgroundColor: "#ff6b6b",
  },
  primaryText: {
    color: "#081014",
    fontWeight: "700",
    fontSize: 15,
  },
  disabled: {
    opacity: 0.5,
  },
  row: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 12,
  },
  stat: {
    flex: 1,
    backgroundColor: "#111820",
    borderWidth: 1,
    borderColor: "#1e2a36",
    borderRadius: 12,
    padding: 12,
  },
  statLabel: {
    color: "#8b9bb0",
    fontSize: 10,
    letterSpacing: 1,
  },
  statValue: {
    fontSize: 15,
    fontWeight: "700",
    marginTop: 4,
    color: "#e6edf3",
  },
  error: {
    color: "#ff6b6b",
    fontSize: 12,
    marginBottom: 12,
  },
  kill: {
    borderWidth: 1,
    borderColor: "rgba(255,107,107,0.35)",
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
    marginBottom: 12,
  },
  killText: {
    color: "#ff6b6b",
    fontSize: 12,
    fontWeight: "600",
  },
  tripRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: "#1e2a36",
  },
  tripTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#e6edf3",
  },
  chevron: {
    color: "#8b9bb0",
    fontSize: 24,
    marginLeft: 8,
  },
  empty: {
    color: "#8b9bb0",
    fontSize: 12,
    paddingVertical: 8,
  },
  logLine: {
    color: "#b9c6d4",
    fontSize: 11,
    fontFamily: MONO,
    paddingVertical: 2,
  },
  footer: {
    color: "#8b9bb0",
    fontSize: 10,
    textAlign: "center",
    marginTop: 8,
  },
  back: {
    paddingVertical: 6,
  },
  backText: {
    color: "#38e8c6",
    fontSize: 15,
    fontWeight: "600",
  },
  refresh: {
    paddingVertical: 6,
  },
  refreshText: {
    color: "#38e8c6",
    fontSize: 13,
  },
  mapWrap: {
    height: 300,
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#1e2a36",
    marginBottom: 12,
    backgroundColor: "#111820",
  },
  mapLoading: {
    flex: 1,
  },
  pointRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#1e2a36",
  },
  pointMain: {
    flex: 1,
  },
  pointCoord: {
    fontSize: 13,
    fontFamily: MONO,
    color: "#e6edf3",
  },
  badge: {
    fontSize: 10,
    fontWeight: "700",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
  },
  badgeFg: {
    color: "#3ddc97",
    backgroundColor: "rgba(61,220,151,0.12)",
  },
  badgeBg: {
    color: "#f5a524",
    backgroundColor: "rgba(245,165,36,0.12)",
  },
  badgeClosed: {
    color: "#ff6b6b",
    backgroundColor: "rgba(255,107,107,0.12)",
  },
  badgeUnknown: {
    color: "#8b9bb0",
    backgroundColor: "rgba(139,155,176,0.12)",
  },
});
