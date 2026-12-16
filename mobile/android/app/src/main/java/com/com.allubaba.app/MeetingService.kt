package com.allubaba.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/**
 * Keeps a fan meeting going while the phone is locked or another app is open. Android only allows that, and only lets
 * the microphone stay on, while a notification like this one is showing.
 */
class MeetingService : Service() {

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = build(intent?.getStringExtra("title") ?: getString(R.string.app_name), intent?.getStringExtra("text") ?: "")
    val speaking = intent?.getBooleanExtra("speaking", false) ?: false
    try {
      ServiceCompat.startForeground(this, ID, notification, types(speaking))
    } catch (e: Exception) {
      // Android refuses the microphone type when the permission is missing or the app is in the background.
      try {
        ServiceCompat.startForeground(this, ID, notification, types(false))
      } catch (again: Exception) {
        stopSelf()
      }
    }
    return START_NOT_STICKY
  }

  private fun types(speaking: Boolean): Int {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return 0
    val listen = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
    return if (speaking && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) listen or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else listen
  }

  private fun build(title: String, text: String): Notification {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, getString(R.string.meeting_channel), NotificationManager.IMPORTANCE_LOW)
      getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)
      ?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_btn_speak_now)
      .setContentTitle(title)
      .setContentText(text)
      .setContentIntent(open)
      .setOngoing(true)
      .setSilent(true)
      .build()
  }

  // Swiping the app away ends the meeting for this person.
  override fun onTaskRemoved(rootIntent: Intent?) {
    stopSelf()
    super.onTaskRemoved(rootIntent)
  }

  companion object {
    private const val ID = 7201
    private const val CHANNEL = "meetings"
  }
}
