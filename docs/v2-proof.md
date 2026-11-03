# V2 proof — the RN process dies, the native service keeps going

Device: CMF Phone 1 (A015), Android 16 / API 36.
Build: debug, arm64-v8a, package `dev.lohit.locationlab`.

## Architecture under test

```text
main process:    dev.lohit.locationlab          (React Native / Expo)
service process: dev.lohit.locationlab:tracking (dev.lohit.tracking.TrackingService)
```

The service is declared with `android:process=":tracking"` and
`android:foregroundServiceType="location"`. It owns the location listener, the native
SQLite queue, and the HTTP batch uploader.

## Proof 1 — kill the React Native process

```text
$ adb shell ps -A | grep locationlab
u0_a326  31691  ...  dev.lohit.locationlab
u0_a326  32436  ...  dev.lohit.locationlab:tracking

$ adb shell am kill dev.lohit.locationlab

$ adb shell ps -A | grep locationlab
u0_a326  32436  ...  dev.lohit.locationlab:tracking
```

The main process is gone. The service process remains, and:

```text
processName=dev.lohit.locationlab:tracking
isForeground=true foregroundId=4242 types=0x00000008
foregroundNoti=Notification(channel=tracking ... flags=ONGOING_EVENT|NO_CLEAR|FOREGROUND_SERVICE)
```

A point captured after the kill was accepted by the server with `source: "closed"`:

```json
{"source":"closed","capturedAt":1793693784097,"receivedAt":1793693784764}
```

The native service determines the source from the main process's importance. When the
main process is absent, the source is `closed`; no JavaScript heartbeat is involved.

## Proof 2 — native queue across a server outage

With the RN process still dead, the server was stopped for 35 seconds. The service kept
collecting and writing to the native SQLite queue. After the server restarted, the next
location update flushed the backlog in one batch:

```json
{
  "pointCount": 7,
  "accepted": 7,
  "duplicates": 0,
  "receivedAt": 1793693850060
}
```

The point delays show the outage window: `20060 ms`, `17437 ms`, `10060 ms`, then `60 ms`
for the live point. All seven are `closed`.

## Proof 3 — force-stop is the limit

`adb shell am force-stop dev.lohit.locationlab` kills the main process and the
`:tracking` service. No app architecture survives a force-stop.

After the force-stop, installing a new build left a stale status file (`running: true`)
and config (`active: true`). On the next app launch, `TrackingModule.getStatus` checked
`ActivityManager.getRunningServices`, saw no `TrackingService`, and reconciled both files:

```json
{"running":false,...,"tripId":"c4b6fd6f-..."}
{"active":false,...,"tripId":"c4b6fd6f-..."}
```

That keeps the UI honest and prevents the boot receiver from restarting an ended trip.

## What this proves

- **True:** location collection, queueing, and uploading continue when the React Native
  main process is killed.
- **True:** the queue and uploader are native; no JS is in the data path.
- **True:** a native batch replays the backlog after a server outage with zero duplicates.
- **Not true:** survival of a force-stop. Android kills every process in the package.
- **Not implemented:** iOS. A force-quit stops background location; this branch is
  Android-first.
