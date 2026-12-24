# Background Location Lab

A three-layer harness for a driver-tracking claim:

```text
app/      Expo dev build + local `tracking` module
          native service in :tracking, native SQLite queue, native HTTP uploader
server/   Bun + Drizzle ORM + SQLite
web/      Vite + React + Leaflet
```

The point of this lab is the sentence an interviewer will probe: **tracking survives
the React Native process being killed.** The service, the queue, and the upload are not
JavaScript; they run in `dev.lohit.locationlab:tracking`.

## Why a separate process

A foreground service in the main process cannot survive that process dying — the
service *is* what keeps the process alive. To make “the RN process died, tracking
continued” mechanically true, the service must be in its own process:

```text
main process:    dev.lohit.locationlab          React Native / Expo / UI
service process: dev.lohit.locationlab:tracking TrackingService
                                                 ├─ LocationManager
                                                 ├─ SQLite queue
                                                 ├─ HttpURLConnection uploader
                                                 └─ foreground notification
```

The local Expo module is the bridge. `startTrip`, `stopTrip`, `getStatus`, and `flush`
cross into the native service; the UI never touches the queue.

## Workflow

```text
main process                 :tracking
-----------                  ---------
Expo UI                      Service
  | start/stop                  | GPS
  v                             v
Module  --- config --->      SQLite
  ^                             |
  | status.json                 v
  +------------------------  upload
```

```mermaid
flowchart TD
  A[Start trip] --> B[Request permissions]
  B --> C[POST /api/trips/start]
  C --> D[Tracking.startTrip]
  D --> E[Write tracking-config.json]
  E --> F[startForegroundService]
  F --> G[TrackingService :tracking]
  G --> H[startForeground + notification]
  H --> I[LocationManager]
  I --> J[onLocationChanged]
  J --> K[source via ActivityManager]
  K --> L[INSERT tracking.db]
  L --> M[flush]
  M --> N[POST /api/locations/batch]
  N -->|2xx| O[markSynced]
  N -->|failure| P[markFailed<br/>rows stay]
  P --> Q[next location]
  Q --> M
  R[Stop trip] --> S[ACTION_STOP]
  S --> T[removeUpdates]
  T --> M
  M --> U[stopForeground + stopSelf]
  V[am kill main] -.-> G
  W[force-stop] -.->|kills both| G
```

### What survives what

| Event | Collection | Queue | Upload | Source |
|---|---|---|---|---|
| Main process killed (`am kill`) | continues | native SQLite | continues | `closed` |
| Swipe from recents | continues | native SQLite | continues | `closed` after UI gone |
| Server down | continues | native queue grows | retries next fix | unchanged |
| Force-stop | stops | SQLite persists | stops | — |
| Reboot | boot receiver attempts | SQLite persists | resumes if service starts | — |

### Where the code lives

| File | Role |
|---|---|
| `app/modules/tracking/src/TrackingModule.ts` | JS bridge |
| `.../TrackingModule.kt` | `startTrip`, `stopTrip`, `getStatus`, `flush` |
| `.../TrackingService.kt` | `:tracking` lifecycle, notification, location |
| `.../TrackingDatabase.kt` | Native SQLite queue |
| `.../TrackingUploader.kt` | Batch POST, duplicate-safe retry |
| `.../TrackingConfig.kt` / `TrackingStatus.kt` | Cross-process files |
| `.../BootReceiver.kt` | Boot restart (unverified) |
| `app/App.tsx` | Start/Stop, trips, map, coordinates |

### The proof path

1. Start a trip; the service starts in `:tracking`.
2. Press Home; `adb shell am kill dev.lohit.locationlab` removes the main process.
3. `:tracking` stays foreground; the next fix is written natively and uploaded.
4. The server sees `source: closed`.
5. Stop the server for 35 s; restart; the next fix flushes the native backlog in one batch.
6. Force-stop is the limit; `getStatus` reconciles the stale status on the next launch.

See [`docs/v2-proof.md`](docs/v2-proof.md) for the exact commands and outputs.

## Verified

| Proof | Result |
|---|---|
| Kill the RN main process with `am kill` | Main process gone; `:tracking` PID stayed; a `closed` point reached the server |
| Foreground service | `processName=...:tracking`, `isForeground=true`, `types=0x00000008` (location) |
| Native queue during a 35 s server outage | 7 points queued; one batch accepted 7, `duplicates: 0` after restart |
| Force-stop | Kills both processes; documented as the limit |
| Stale-state recovery | After force-stop/reinstall, `getStatus` reconciled `running: true` to `false` |
| Native queue/upload | No JavaScript in the location → queue → upload path |

Full commands and outputs: [`docs/v2-proof.md`](docs/v2-proof.md).

| Evidence | What it shows |
|---|---|
| ![Dashboard](docs/dashboard.jpeg) | Device picker, trips, path, coordinate table, batch replay, API log |
| ![Trip detail](docs/app-trip-detail.png) | The app’s trip detail: Leaflet path and FG/BG/CLOSED rows |
| ![Tracking](docs/app-tracking.png) | Tracking active, Start/Stop, and the old-trips list |

## Prerequisites

- Bun 1.3+
- JDK 17
- Android SDK with API 36, build-tools 36, NDK 27.1
- A physical Android device with USB debugging enabled

## Run

```bash
# from the lab root
bun run install:all

# terminal 1 — server on :3000
bun run server

# terminal 2 — dashboard on :5173
bun run web

# terminal 3 — build/install the app on the attached device
bun run android
```

If the app is already built:

```bash
adb install -r app/android/app/build/outputs/apk/debug/app-debug.apk
adb reverse tcp:3000 tcp:3000
adb reverse tcp:8081 tcp:8081
```

The app calls `http://127.0.0.1:3000`; `adb reverse` forwards that to the host. Rerun it
after replugging the device.

## First run

1. Open **Location Lab**.
2. Tap **Start trip**.
3. Allow **While using the app**, then **Allow all the time**.
4. Allow notifications on Android 13+.
5. Disable battery optimization for the app if the OEM battery manager is aggressive.
6. The notification **Trip tracking** appears.

## Test matrix

| # | Action | Expected |
|---|---|---|
| 1 | Start trip, move | Points appear on the web map; source `foreground` |
| 2 | Press Home | Source becomes `background` |
| 3 | `adb shell am kill dev.lohit.locationlab` | Main process gone; `:tracking` alive; points continue as `closed` |
| 4 | Server down 35 s, then restart | One batch carries the native backlog; duplicates 0 |
| 5 | Tap **Stop trip** (after relaunch) | Service and notification stop; trip ends |
| 6 | `adb shell am force-stop dev.lohit.locationlab` | Both processes stop — the limit |
| 7 | Relaunch after force-stop | `getStatus` shows `running: false`, config `active: false` |

Useful commands:

```bash
adb shell ps -A | grep locationlab
adb shell dumpsys activity services dev.lohit.locationlab | grep -E "processName|isForeground"
adb shell dumpsys notification --noredact | grep -E "Trip tracking|channel=tracking"
adb logcat -s ReactNativeJS LocationManager
```

## Coordinate source

The native service records the source from the main process’s Android importance:

- **FG** — the main process is in the foreground.
- **BG** — the main process is alive but not in the foreground.
- **CLOSED** — the main process is absent (killed, or the task is gone).
- **?** — an older record without a source.

This is determined natively; there is no JavaScript heartbeat.

## API

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/trips/start` | create a trip |
| `POST` | `/api/trips/:id/end` | end a trip |
| `POST` | `/api/locations/batch` | insert points; dedupe by batch and `(device, capturedAt)` |
| `POST` | `/api/devices/:id/state` | upsert device state |
| `GET` | `/api/devices/:id/trips` | trips with point counts |
| `GET` | `/api/trips/:id/points` | points for a trip |
| `POST` | `/api/batches/:id/replay` | replay the same batch (idempotency test) |
| `GET` | `/api/state` | devices, recent batches, events, totals |
| `POST` | `/api/reset` | clear the lab database |

SQLite lives in `server/data/lab.db` (WAL). The Drizzle schema is
`server/src/schema.ts`; `bun run db:generate` generates a migration.

## Limits

- **Force-stop stops everything.** No app architecture survives it.
- **iOS is out of scope.** Background location is best-effort and a force-quit stops it.
- **OEM battery managers** can still kill the service. Test on the target fleet and guide
  users through battery settings.
- **The boot receiver is implemented but not yet verified** on this device.
- The app’s map is a WebView with Leaflet and OpenStreetMap tiles; no Google Maps key is
  needed.

## Baseline

Earlier in this repository's history is the first demo: `expo-location`’s foreground
service, an app-side SQLite queue, and the same server/dashboard. It showed why a
foreground service in the main process does not survive process death. The current
implementation replaces that JS data path with the native `:tracking` service and adds
the proof above.
