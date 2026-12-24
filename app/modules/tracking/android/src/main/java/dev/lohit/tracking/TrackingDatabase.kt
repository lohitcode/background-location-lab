package dev.lohit.tracking

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

data class NativePoint(
  val id: String,
  val tripId: String,
  val lat: Double,
  val lng: Double,
  val accuracy: Double?,
  val capturedAt: Long,
  val source: String,
)

class TrackingDatabase(context: Context) : SQLiteOpenHelper(context, DB_NAME, null, 1) {
  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL(
      """
      CREATE TABLE points (
        id TEXT PRIMARY KEY,
        trip_id TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        accuracy REAL,
        captured_at INTEGER NOT NULL,
        source TEXT NOT NULL,
        synced_at INTEGER,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT
      )
      """.trimIndent(),
    )
    db.execSQL("CREATE INDEX idx_points_unsynced ON points (synced_at, captured_at)")
  }

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

  fun insert(point: NativePoint): Boolean {
    val values = ContentValues().apply {
      put("id", point.id)
      put("trip_id", point.tripId)
      put("lat", point.lat)
      put("lng", point.lng)
      put("accuracy", point.accuracy)
      put("captured_at", point.capturedAt)
      put("source", point.source)
    }
    return writableDatabase.insertWithOnConflict(
      "points",
      null,
      values,
      SQLiteDatabase.CONFLICT_IGNORE,
    ) != -1L
  }

  fun unsynced(limit: Int): List<NativePoint> {
    val result = mutableListOf<NativePoint>()
    readableDatabase.rawQuery(
      "SELECT id, trip_id, lat, lng, accuracy, captured_at, source FROM points " +
        "WHERE synced_at IS NULL ORDER BY captured_at ASC LIMIT ?",
      arrayOf(limit.toString()),
    ).use { cursor ->
      while (cursor.moveToNext()) {
        result.add(
          NativePoint(
            id = cursor.getString(0),
            tripId = cursor.getString(1),
            lat = cursor.getDouble(2),
            lng = cursor.getDouble(3),
            accuracy = if (cursor.isNull(4)) null else cursor.getDouble(4),
            capturedAt = cursor.getLong(5),
            source = cursor.getString(6),
          ),
        )
      }
    }
    return result
  }

  fun queueDepth(): Int {
    readableDatabase.rawQuery(
      "SELECT COUNT(*) FROM points WHERE synced_at IS NULL",
      null,
    ).use { cursor ->
      return if (cursor.moveToFirst()) cursor.getInt(0) else 0
    }
  }

  fun markSynced(ids: List<String>, at: Long) {
    if (ids.isEmpty()) return
    val placeholders = ids.joinToString(",") { "?" }
    writableDatabase.execSQL(
      "UPDATE points SET synced_at = ? WHERE id IN ($placeholders)",
      arrayOf<Any?>(at, *ids.toTypedArray()),
    )
  }

  fun markFailed(ids: List<String>, error: String) {
    if (ids.isEmpty()) return
    val placeholders = ids.joinToString(",") { "?" }
    writableDatabase.execSQL(
      "UPDATE points SET attempts = attempts + 1, last_error = ? WHERE id IN ($placeholders)",
      arrayOf<Any?>(error, *ids.toTypedArray()),
    )
  }

  private companion object {
    const val DB_NAME = "tracking.db"
  }
}
