package dev.lohit.tracking

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
    val config = TrackingConfig.read(context) ?: return
    if (!config.active) return
    try {
      ContextCompat.startForegroundService(
        context,
        TrackingService.startIntent(context, config),
      )
    } catch (_: Exception) {
      // Android may refuse a foreground-service start from boot; the app will resume on open.
    }
  }
}
