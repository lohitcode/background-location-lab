package dev.lohit.tracking

import android.content.Context
import android.content.Intent
import org.json.JSONObject
import java.io.File

data class TrackingConfig(
  val apiUrl: String,
  val deviceId: String,
  val tripId: String,
  val label: String,
  val active: Boolean,
) {
  fun toJson(): JSONObject = JSONObject().apply {
    put("apiUrl", apiUrl)
    put("deviceId", deviceId)
    put("tripId", tripId)
    put("label", label)
    put("active", active)
  }

  fun toIntent(context: Context, action: String): Intent =
    Intent(context, TrackingService::class.java).apply {
      this.action = action
      putExtra("apiUrl", apiUrl)
      putExtra("deviceId", deviceId)
      putExtra("tripId", tripId)
      putExtra("label", label)
    }

  companion object {
    private const val FILE = "tracking-config.json"

    fun read(context: Context): TrackingConfig? {
      val file = File(context.filesDir, FILE)
      if (!file.exists()) return null
      return try {
        val json = JSONObject(file.readText())
        TrackingConfig(
          apiUrl = json.optString("apiUrl"),
          deviceId = json.optString("deviceId"),
          tripId = json.optString("tripId"),
          label = json.optString("label"),
          active = json.optBoolean("active", false),
        )
      } catch (_: Exception) {
        null
      }
    }

    fun write(context: Context, config: TrackingConfig) {
      File(context.filesDir, FILE).writeText(config.toJson().toString())
    }

    fun fromIntent(intent: Intent?): TrackingConfig? {
      if (intent == null) return null
      val apiUrl = intent.getStringExtra("apiUrl") ?: return null
      val deviceId = intent.getStringExtra("deviceId") ?: return null
      val tripId = intent.getStringExtra("tripId") ?: return null
      return TrackingConfig(
        apiUrl = apiUrl,
        deviceId = deviceId,
        tripId = tripId,
        label = intent.getStringExtra("label") ?: "",
        active = true,
      )
    }
  }
}
