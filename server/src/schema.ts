import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const devices = sqliteTable("devices", {
  id: text("id").primaryKey(),
  label: text("label").notNull().default(""),
  stateJson: text("state_json"),
  lastSeenAt: integer("last_seen_at"),
});

export const trips = sqliteTable("trips", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull(),
  startedAt: integer("started_at").notNull(),
  endedAt: integer("ended_at"),
});

export const points = sqliteTable(
  "points",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id").notNull(),
    tripId: text("trip_id").notNull(),
    lat: real("lat").notNull(),
    lng: real("lng").notNull(),
    accuracy: real("accuracy"),
    altitude: real("altitude"),
    speed: real("speed"),
    heading: real("heading"),
    capturedAt: integer("captured_at").notNull(),
    receivedAt: integer("received_at").notNull(),
    source: text("source", { enum: ["foreground", "background", "closed", "unknown"] })
      .notNull()
      .default("unknown"),
    isMocked: integer("is_mocked", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    uniqueIndex("points_device_captured_idx").on(table.deviceId, table.capturedAt),
    index("idx_points_trip").on(table.tripId, table.capturedAt),
  ],
);

export const batches = sqliteTable("batches", {
  id: text("id").primaryKey(),
  deviceId: text("device_id").notNull(),
  tripId: text("trip_id").notNull(),
  pointCount: integer("point_count").notNull(),
  accepted: integer("accepted").notNull(),
  duplicates: integer("duplicates").notNull(),
  receivedAt: integer("received_at").notNull(),
  durationMs: integer("duration_ms").notNull().default(0),
  payloadJson: text("payload_json").notNull(),
});

export const events = sqliteTable("events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  at: integer("at").notNull(),
  deviceId: text("device_id"),
  type: text("type").notNull(),
  payload: text("payload"),
});

export type Device = typeof devices.$inferSelect;
export type Trip = typeof trips.$inferSelect;
export type Point = typeof points.$inferSelect;
export type Batch = typeof batches.$inferSelect;
export type Event = typeof events.$inferSelect;
