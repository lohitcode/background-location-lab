package dev.lohit.tracking

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors

object TrackingUploader {
  private val executor = Executors.newSingleThreadExecutor()

  fun flush(
    context: Context,
    database: TrackingDatabase,
    config: TrackingConfig,
    onDone: (() -> Unit)? = null,
  ) {
    executor.execute {
      var lastError: String? = null
      var lastSyncAt: Long? = null
      var lastSource: String? = null

      try {
        var rounds = 0
        while (rounds < 5) {
          val rows = database.unsynced(50)
          if (rows.isEmpty()) break

          val tripId = rows.first().tripId
          val group = rows.filter { it.tripId == tripId }
          lastSource = group.last().source

          val body = JSONObject().apply {
            put("deviceId", config.deviceId)
            put("tripId", tripId)
            put("batchId", UUID.randomUUID().toString())
            put("sentAt", System.currentTimeMillis())
            put("points", JSONArray().apply {
              group.forEach { point ->
                put(JSONObject().apply {
                  put("id", point.id)
                  put("tripId", point.tripId)
                  put("lat", point.lat)
                  put("lng", point.lng)
                  put("accuracy", point.accuracy ?: JSONObject.NULL)
                  put("altitude", JSONObject.NULL)
                  put("speed", JSONObject.NULL)
                  put("heading", JSONObject.NULL)
                  put("capturedAt", point.capturedAt)
                  put("source", point.source)
                  put("isMocked", false)
                })
              }
            })
          }

          val code = post("${config.apiUrl}/api/locations/batch", body.toString())
          if (code in 200..299) {
            val now = System.currentTimeMillis()
            database.markSynced(group.map { it.id }, now)
            lastSyncAt = now
          } else {
            database.markFailed(group.map { it.id }, "HTTP $code")
            lastError = "HTTP $code"
            break
          }
          rounds++
        }
      } catch (error: Exception) {
        lastError = error.message ?: error.javaClass.simpleName
      }

      val previous = TrackingStatus.read(context)
      TrackingStatus.write(
        context,
        TrackingStatus(
          running = config.active,
          tripId = config.tripId,
          queueDepth = database.queueDepth(),
          lastSyncAt = lastSyncAt ?: previous.lastSyncAt,
          lastError = lastError,
          lastSource = lastSource ?: previous.lastSource,
          startedAt = previous.startedAt,
        ),
      )
      onDone?.invoke()
    }
  }

  private fun post(url: String, body: String): Int {
    val connection = (URL(url).openConnection() as HttpURLConnection).apply {
      requestMethod = "POST"
      connectTimeout = 15_000
      readTimeout = 15_000
      doOutput = true
      setRequestProperty("Content-Type", "application/json")
    }
    try {
      OutputStreamWriter(connection.outputStream, Charsets.UTF_8).use { it.write(body) }
      return connection.responseCode
    } finally {
      connection.disconnect()
    }
  }
}
