package dev.lohit.tracking

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.UUID

class TrackingService : Service() {
  private lateinit var database: TrackingDatabase
  private lateinit var locationManager: LocationManager
  private var config: TrackingConfig? = null

  private val listener = object : LocationListener {
    override fun onLocationChanged(location: Location) {
      val current = config ?: return
      val source = currentSource()
      val point = NativePoint(
        id = UUID.randomUUID().toString(),
        tripId = current.tripId,
        lat = location.latitude,
        lng = location.longitude,
        accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
        capturedAt = location.time,
        source = source,
      )
      database.insert(point)
      val previous = TrackingStatus.read(this@TrackingService)
      TrackingStatus.write(
        this@TrackingService,
        previous.copy(
          running = true,
          tripId = current.tripId,
          queueDepth = database.queueDepth(),
          lastSource = source,
        ),
      )
      TrackingUploader.flush(this@TrackingService, database, current)
    }
  }

  override fun onCreate() {
    super.onCreate()
    database = TrackingDatabase(this)
    locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
    createChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_START -> {
        val next = TrackingConfig.fromIntent(intent) ?: TrackingConfig.read(this)
        if (next != null) startTracking(next) else stopSelf()
      }
      ACTION_STOP -> stopTracking()
      ACTION_FLUSH -> config?.let { TrackingUploader.flush(this, database, it) }
      else -> {
        val stored = TrackingConfig.read(this)
        if (stored?.active == true) startTracking(stored) else stopSelf()
      }
    }
    return if (config?.active == true) START_STICKY else START_NOT_STICKY
  }

  private fun startTracking(next: TrackingConfig) {
    config = next.copy(active = true)
    val current = config ?: return
    TrackingConfig.write(this, current)

    ServiceCompat.startForeground(
      this,
      NOTIFICATION_ID,
      buildNotification(),
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
      } else {
        0
      },
    )

    startLocationUpdates()

    val previous = TrackingStatus.read(this)
    TrackingStatus.write(
      this,
      previous.copy(
        running = true,
        tripId = current.tripId,
        queueDepth = database.queueDepth(),
        startedAt = previous.startedAt ?: System.currentTimeMillis(),
        lastError = null,
      ),
    )

    TrackingUploader.flush(this, database, current)
  }

  private fun startLocationUpdates() {
    if (
      ContextCompat.checkSelfPermission(
        this,
        android.Manifest.permission.ACCESS_FINE_LOCATION,
      ) != PackageManager.PERMISSION_GRANTED
    ) {
      TrackingStatus.write(
        this,
        TrackingStatus.read(this).copy(lastError = "location permission not granted"),
      )
      return
    }

    for (provider in listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)) {
      try {
        locationManager.requestLocationUpdates(
          provider,
          10_000L,
          0f,
          listener,
          Looper.getMainLooper(),
        )
      } catch (_: Exception) {
        // Provider is unavailable on this device; the other one may still work.
      }
    }
  }

  private fun stopTracking() {
    config = (config ?: TrackingConfig.read(this))?.copy(active = false)
    config?.let { TrackingConfig.write(this, it) }
    try {
      locationManager.removeUpdates(listener)
    } catch (_: Exception) {
      // Already removed.
    }

    val current = config
    if (current == null) {
      stopForegroundCompat()
      stopSelf()
      return
    }

    TrackingUploader.flush(this, database, current) {
      TrackingStatus.write(
        this,
        TrackingStatus.read(this).copy(
          running = false,
          queueDepth = database.queueDepth(),
        ),
      )
      stopForegroundCompat()
      stopSelf()
    }
  }

  private fun stopForegroundCompat() {
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
  }

  private fun currentSource(): String {
    val manager = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val main = manager.runningAppProcesses?.firstOrNull { it.processName == packageName }
    return when {
      main == null -> "closed"
      main.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND -> "foreground"
      else -> "background"
    }
  }

  private fun buildNotification(): Notification {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val contentIntent = launchIntent?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("Trip tracking")
      .setContentText("Native tracking service active")
      .setSmallIcon(android.R.drawable.ic_menu_mylocation)
      .setOngoing(true)
      .setContentIntent(contentIntent)
      .build()
  }

  private fun createChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Trip tracking",
        NotificationManager.IMPORTANCE_LOW,
      )
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
  }

  override fun onDestroy() {
    try {
      locationManager.removeUpdates(listener)
    } catch (_: Exception) {
      // Already removed.
    }
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  companion object {
    const val ACTION_START = "dev.lohit.tracking.START"
    const val ACTION_STOP = "dev.lohit.tracking.STOP"
    const val ACTION_FLUSH = "dev.lohit.tracking.FLUSH"
    private const val CHANNEL_ID = "tracking"
    private const val NOTIFICATION_ID = 4242

    fun startIntent(context: Context, config: TrackingConfig): Intent =
      config.toIntent(context, ACTION_START)

    fun stopIntent(context: Context): Intent =
      Intent(context, TrackingService::class.java).setAction(ACTION_STOP)

    fun flushIntent(context: Context): Intent =
      Intent(context, TrackingService::class.java).setAction(ACTION_FLUSH)
  }
}
