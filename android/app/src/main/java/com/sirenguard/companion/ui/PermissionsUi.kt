package com.sirenguard.companion.ui

import android.accessibilityservice.AccessibilityServiceInfo
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.net.Uri
import android.provider.Settings
import android.view.LayoutInflater
import android.view.View
import android.view.accessibility.AccessibilityManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.google.android.material.button.MaterialButton
import com.sirenguard.companion.R
import com.sirenguard.companion.detection.ChromeAccessibilityService
import com.sirenguard.companion.detection.MonitorNotifications
import com.sirenguard.companion.detection.UsageMonitor

/** Permission rows with an explanation and a deep link when something is missing. */
object PermissionsUi {

    private data class PermissionItem(
        val title: String,
        val granted: Boolean,
        val description: String,
        val intent: Intent,
    )

    fun render(activity: Activity, container: LinearLayout) {
        container.removeAllViews()

        val items = listOf(
            PermissionItem(
                title = "Usage Access",
                granted = UsageMonitor.hasUsageAccess(activity),
                description = "Required to see which app is in the foreground. Without it, app detection stays off; Chrome detection is unaffected.",
                intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS),
            ),
            PermissionItem(
                title = "Accessibility (Chrome URL)",
                granted = isAccessibilityEnabled(activity),
                description = "Required to read the current Google Chrome address. Without it, Chrome URL detection stays off; app detection is unaffected.",
                intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS),
            ),
            PermissionItem(
                title = "Display over other apps",
                granted = Settings.canDrawOverlays(activity),
                description = "Required to show the reminder overlay. Without it, the reminder cannot appear and the companion explains instead.",
                intent = Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:${activity.packageName}"),
                ),
            ),
            PermissionItem(
                title = "Notifications",
                granted = MonitorNotifications.isVisible(activity),
                description = "Required to show the monitoring notification icon. Without it Android hides the notification; detection keeps running.",
                intent = MonitorNotifications.appNotificationSettings(activity),
            ),
        )

        val inflater = LayoutInflater.from(activity)
        items.forEachIndexed { index, item ->
            val row = inflater.inflate(R.layout.item_permission, container, false)
            bindRow(activity, row, item)
            container.addView(row)
            if (index < items.lastIndex) {
                container.addView(
                    View(activity).apply {
                        setBackgroundColor(UiSupport.color(activity, R.color.sg_hairline))
                        layoutParams = LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT,
                            dp(activity, 1),
                        )
                    }
                )
            }
        }
    }

    private fun bindRow(activity: Activity, row: View, item: PermissionItem) {
        val icon = row.findViewById<ImageView>(R.id.permIcon)
        val title = row.findViewById<TextView>(R.id.permTitle)
        val badge = row.findViewById<TextView>(R.id.permBadge)
        val description = row.findViewById<TextView>(R.id.permDescription)
        val openButton = row.findViewById<MaterialButton>(R.id.permButton)

        val accentColor = UiSupport.color(
            activity,
            if (item.granted) R.color.sg_success else R.color.sg_error,
        )
        val containerColor = UiSupport.color(
            activity,
            if (item.granted) R.color.sg_success_container else R.color.sg_error_container,
        )

        icon.setImageResource(if (item.granted) R.drawable.ic_check_circle else R.drawable.ic_error)
        icon.imageTintList = ColorStateList.valueOf(accentColor)
        title.text = item.title
        badge.text = if (item.granted) "Granted" else "Required"
        badge.setTextColor(accentColor)
        badge.backgroundTintList = ColorStateList.valueOf(containerColor)
        description.text = item.description

        if (item.granted) {
            openButton.visibility = View.GONE
        } else {
            openButton.visibility = View.VISIBLE
            openButton.setOnClickListener { activity.startActivity(item.intent) }
        }
    }

    /**
     * AccessibilityManager reflects the live bound-service list; the secure
     * setting string can lag behind on some OEM builds (Samsung showed
     * "Required" while the service was bound). The secure string stays as a fallback.
     */
    private fun isAccessibilityEnabled(activity: Activity): Boolean {
        val component = ComponentName(activity, ChromeAccessibilityService::class.java)
        val manager = activity.getSystemService(Context.ACCESSIBILITY_SERVICE) as? AccessibilityManager
        val boundByManager = manager?.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
            ?.any { info ->
                val serviceInfo = info.resolveInfo?.serviceInfo ?: return@any false
                serviceInfo.packageName == component.packageName && serviceInfo.name == component.className
            } == true
        if (boundByManager) return true

        val enabled = Settings.Secure.getString(
            activity.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: return false
        val flat = component.flattenToString()
        val short = component.flattenToShortString()
        return enabled.split(':').any {
            it.equals(flat, ignoreCase = true) || it.equals(short, ignoreCase = true)
        }
    }

    private fun dp(activity: Activity, value: Int): Int =
        (value * activity.resources.displayMetrics.density).toInt()
}
