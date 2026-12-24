package dev.lohit.tracking

import android.content.Context
import org.json.JSONObject
import java.io.File

data class TrackingStatus(
  val running: Boolean,
  val tripId: String?,
  val queueDepth: Int,
  val lastSyncAt: Long?,
  val lastError: String?,
  val lastSource: String?,
  val startedAt: Long?,
) {
  fun toJson(): JSONObject = JSONObject().apply {
    put("running", running)
    put("tripId", tripId ?: JSONObject.NULL)
    put("queueDepth", queueDepth)
    put("lastSyncAt", lastSyncAt ?: JSONObject.NULL)
    put("lastError", lastError ?: JSONObject.NULL)
    put("lastSource", lastSource ?: JSONObject.NULL)
    put("startedAt", startedAt ?: JSONObject.NULL)
  }

  companion object {
    private const val FILE = "tracking-status.json"

    fun empty(): TrackingStatus =
      TrackingStatus(false, null, 0, null, null, null, null)

    fun read(context: Context): TrackingStatus {
      val file = File(context.filesDir, FILE)
      if (!file.exists()) return empty()
      return try {
        val json = JSONObject(file.readText())
        TrackingStatus(
          running = json.optBoolean("running", false),
          tripId = if (json.isNull("tripId")) null else json.optString("tripId"),
          queueDepth = json.optInt("queueDepth", 0),
          lastSyncAt = if (json.isNull("lastSyncAt")) null else json.optLong("lastSyncAt"),
          lastError = if (json.isNull("lastError")) null else json.optString("lastError"),
          lastSource = if (json.isNull("lastSource")) null else json.optString("lastSource"),
          startedAt = if (json.isNull("startedAt")) null else json.optLong("startedAt"),
        )
      } catch (_: Exception) {
        empty()
      }
    }

    fun write(context: Context, status: TrackingStatus) {
      File(context.filesDir, FILE).writeText(status.toJson().toString())
    }
  }
}
