# Background Location Lab

A three-layer test harness for the driver-tracking architecture:

```text
app/      Expo dev build — expo-location + foreground service + SQLite queue
server/   Bun + Drizzle ORM + SQLite — trips, batches, points, device state
web/      Vite + React + Leaflet — device picker, trips, path, coordinate table
```

The app has two actions: **Start trip** and **Stop trip**. It lists old trips; opening one
renders the path and every coordinate with the capture state (`FG`, `BG`, `CLOSED`).

## Workflow (baseline)

This branch is the **same-process** implementation: the service, the queue, and the
uploader all live in the React Native process.

```text
Start trip
  -> permissions
  -> POST /api/trips/start
  -> expo-location FGS + notification
  -> TaskManager task per fix
       -> SQLite queue (app-side)
       -> postBatch -> server
            -> fail: rows stay
            -> next task retries
       -> background-task retry ~15m
Stop trip
  -> stop updates -> flush -> end trip
```

```mermaid
flowchart TD
  A[Start trip] --> B[Request permissions]
  B --> C[POST /api/trips/start]
  C --> D[Location.startLocationUpdatesAsync]
  D --> E[Android FGS + notification<br/>same process]
  E --> F[TaskManager location task]
  F --> G[SQLite queue<br/>app-side]
  G --> H[postBatch]
  H --> I[POST /api/locations/batch]
  I -->|2xx| J[markSynced]
  I -->|failure| K[markFailed<br/>rows stay]
  K --> L[next fix or sync task]
  L --> H
  M[background-task<br/>~15 min] --> H
  N[Stop trip] --> O[stopLocationUpdatesAsync]
  O --> H
  H --> P[end trip]
```

### What survives what

| Event | Collection | Queue | Upload |
|---|---|---|---|
| Swipe from recents | continues (FGS, same process) | app-side SQLite | JS task continues |
| `adb shell am kill` | stops | SQLite persists | stops until app reopens |
| Force-stop | stops | persists | stops |
| Reboot | stops | persists | stops until app opens |

### Where the code lives

| File | Role |
|---|---|
| `app/App.tsx` | Start/Stop, trips, map, coordinate rows |
| `app/src/location.ts` | Permissions + `expo-location` start/stop |
| `app/src/task.ts` | Location task + `flushAll` |
| `app/src/db.ts` | App-side SQLite queue |
| `app/src/api.ts` | Batch, state, trips, points |
| `app/src/state.ts` | State report |
| `server/src/db.ts` | Drizzle/SQLite batch dedupe |
| `web/src/App.tsx` | Device/trip picker, map, coordinates |

### Why this branch is not the process-death claim

The foreground service is in the **main process**. `am kill` takes the service with it. The
SQLite queue survives, but collection and upload stop until the app reopens. The
`feat/native-tracking-service` branch moves the service, queue, and upload into
`:tracking` and proves the stronger claim.

## Verified on the device

| Evidence | What it shows |
|---|---|
| ![Dashboard](docs/dashboard.jpeg) | Device picker, trips, live path, coordinate table, batch replay, API log |
| ![Trip detail](docs/app-trip-detail.png) | The app’s trip detail: Leaflet path and FG/BG/CLOSED coordinate rows |
| ![Tracking](docs/app-tracking.png) | Foreground service active; Start/Stop and the old-trips list |

The first run collected **50 points over 7m54s**. A dropped `adb reverse` bridge queued
**20 points**, which were accepted in **one batch** after reconnect with `duplicates: 0`.
Replaying that batch returned `accepted: 0`, `duplicates: 20`.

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

If the device is attached but the app is already built, install the debug APK:

```bash
adb install -r app/android/app/build/outputs/apk/debug/app-debug.apk
```

Keep the USB bridge in place. `adb reverse` is per connection; rerun it after replugging:

```bash
adb reverse tcp:3000 tcp:3000
adb reverse tcp:8081 tcp:8081
```

The app calls `http://127.0.0.1:3000`; `adb reverse` forwards that to the host.

## First run on the phone

1. Open **Location Lab**.
2. Tap **Start trip**.
3. Allow **While using the app**, then **Allow all the time** when prompted.
4. On Android 13+, allow notifications so the foreground-service notification is visible.
5. Disable battery optimization for the app if the OEM battery manager is aggressive.
6. The notification **Trip tracking** should appear.

## Test matrix

| # | Action | Expected |
|---|---|---|
| 1 | Start trip, move | Points appear on the web map within a few seconds |
| 2 | Swipe the app from recents | Notification stays; points keep arriving; source becomes `CLOSED` |
| 3 | Airplane mode for 2 minutes | No batches; the queue grows |
| 4 | Airplane mode off | One batch carries the backlog; no loss |
| 5 | Stop the server, collect, restart | The app retries; the backlog flushes |
| 6 | `adb shell am force-stop dev.lohit.locationlab` | Points stop; notification gone |
| 7 | Reopen the app | The service restarts; the queue flushes |
| 8 | Press **replay** on a batch in the web | `accepted: 0`, duplicates counted, total points unchanged |
| 9 | Reboot the device | The service does not auto-start; open the app to resume |

Useful commands:

```bash
adb shell dumpsys activity services dev.lohit.locationlab | grep -i location
adb shell dumpsys notification --noredact | grep -i locationlab
adb logcat -s ReactNativeJS ExpoLocation LocationTaskService
adb shell dumpsys deviceidle whitelist +dev.lohit.locationlab
```

## Coordinate source

The app records a `source` on every point:

- **FG** — `AppState.currentState === "active"` when the fix was captured.
- **BG** — the app was not active, but the UI heartbeat was written within the last 20 seconds
  (the app is still alive, just backgrounded).
- **CLOSED** — no UI heartbeat for 20 seconds; the foreground service is still feeding the task.
- **?** — older points or a payload that did not carry a source.

`CLOSED` is an inference, not an OS event. The foreground service keeps the process alive, so
there is no reliable JS signal for "the task was removed" without a native callback.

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

The server stores SQLite in `server/data/lab.db` (WAL). The Drizzle schema is
`server/src/schema.ts`; `bun run db:generate` generates a migration.

## Notes

- `expo-location`'s `foregroundService` option creates the Android notification and keeps the
  service alive after the app is swiped from recents when `killServiceOnDestroy: false`.
- A force-stop stops everything; no library or module can survive it.
- iOS background execution is best-effort and a force-quit stops it. This lab is Android-first.
- The app's map is a WebView with Leaflet and OpenStreetMap tiles; no Google Maps key is needed.
