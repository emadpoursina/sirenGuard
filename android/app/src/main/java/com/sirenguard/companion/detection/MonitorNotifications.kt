package com.sirenguard.companion.detection

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/**
 * The persistent monitoring notification is the visible sign that the
 * foreground service is running. Android 13+ requires the POST_NOTIFICATIONS
 * runtime permission before Android will show it; without the permission the
 * service still runs, but the notification and icon stay hidden and the
 * status screen explains how to allow them.
 */
object MonitorNotifications {

    const val CHANNEL_ID = "siren_guard_monitoring"

    private const val PREFS = "siren_guard_notifications"
    private const val KEY_RUNTIME_ASKED = "runtime_permission_asked"

    fun needsRuntimePermission(context: Context): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !hasRuntimePermission(context)

    fun hasRuntimePermission(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED

    /** True when the monitoring notification can actually appear in the shade. */
    fun isVisible(context: Context): Boolean {
        if (!hasRuntimePermission(context)) return false
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
        val channel = manager?.getNotificationChannel(CHANNEL_ID) ?: return true
        return channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    /** True once the system runtime prompt has been shown; avoids nagging on every launch. */
    fun wasRuntimePermissionAsked(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getBoolean(KEY_RUNTIME_ASKED, false)

    fun markRuntimePermissionAsked(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_RUNTIME_ASKED, true)
            .apply()
    }

    fun appNotificationSettings(context: Context): Intent =
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
}
