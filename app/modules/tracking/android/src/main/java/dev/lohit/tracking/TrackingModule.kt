package dev.lohit.tracking

import android.content.Context
import android.os.Process
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TrackingModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Tracking")

    Function("startTrip") { apiUrl: String, deviceId: String, tripId: String, label: String ->
      val context = appContext.reactContext
      if (context == null) {
        false
      } else {
        val config = TrackingConfig(apiUrl, deviceId, tripId, label, true)
        TrackingConfig.write(context, config)
        ContextCompat.startForegroundService(
          context,
          TrackingService.startIntent(context, config),
        )
        true
      }
    }

    Function("stopTrip") {
      val context = appContext.reactContext
      if (context == null) {
        false
      } else {
        context.startService(TrackingService.stopIntent(context))
        true
      }
    }

    Function("flush") {
      val context = appContext.reactContext
      if (context == null) {
        false
      } else {
        context.startService(TrackingService.flushIntent(context))
        true
      }
    }

    Function("getStatus") {
      val context = appContext.reactContext
      if (context == null) {
        "{}"
      } else {
        val status = TrackingStatus.read(context)
        if (!isServiceRunning(context) && status.running) {
          TrackingConfig.read(context)?.let {
            TrackingConfig.write(context, it.copy(active = false))
          }
          val stopped = status.copy(running = false)
          TrackingStatus.write(context, stopped)
          stopped.toJson().toString()
        } else {
          status.toJson().toString()
        }
      }
    }

    Function("killMainProcess") {
      Process.killProcess(Process.myPid())
    }
  }

  @Suppress("DEPRECATION")
  private fun isServiceRunning(context: Context): Boolean {
    val manager =
      context.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
    return manager.getRunningServices(Int.MAX_VALUE).any {
      it.service.className == TrackingService::class.java.name
    }
  }
}
