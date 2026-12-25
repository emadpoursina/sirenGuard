package com.sirenguard.companion.ui

import android.Manifest
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Bundle
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.sirenguard.companion.R
import com.sirenguard.companion.detection.MonitorNotifications
import com.sirenguard.companion.detection.MonitorRuntime
import com.sirenguard.companion.detection.MonitorService
import com.sirenguard.companion.detection.PauseController
import com.sirenguard.companion.pairing.PairingClient
import com.sirenguard.companion.pairing.PairingSync
import com.sirenguard.companion.snapshot.SnapshotStore

/** Read-only status screen. No add/edit/delete of lists and no panic button. */
class StatusActivity : AppCompatActivity() {

    private lateinit var store: SnapshotStore
    private lateinit var pauseController: PauseController

    private lateinit var monitoring: TextView
    private lateinit var statusDetail: TextView
    private lateinit var statusDot: View
    private lateinit var appsCount: TextView
    private lateinit var sitesCount: TextView
    private lateinit var statsRow: View
    private lateinit var statsEmpty: TextView
    private lateinit var lastSynced: TextView
    private lateinit var errorBanner: MaterialCardView
    private lateinit var errorText: TextView
    private lateinit var permissions: LinearLayout
    private lateinit var refreshButton: MaterialButton
    private lateinit var refreshProgress: LinearProgressIndicator
    private lateinit var startButton: MaterialButton
    private lateinit var pauseButton: MaterialButton
    private lateinit var quitButton: MaterialButton
    private lateinit var forgetButton: MaterialButton

    private var refreshInFlight = false
    private var notificationPrompted = false
    private lateinit var notificationPermissionLauncher: ActivityResultLauncher<String>

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        notificationPermissionLauncher = registerForActivityResult(
            ActivityResultContracts.RequestPermission(),
        ) { granted ->
            if (granted && MonitorRuntime.monitoringEnabled) {
                // Re-post the foreground notification now that Android allows it.
                MonitorService.start(this)
            }
            refresh()
        }
        UiSupport.setupEdgeToEdge(this)
        store = SnapshotStore(this)
        pauseController = PauseController(this)
        MonitorRuntime.init(this)
        if (!store.isPaired()) {
            startActivity(Intent(this, PairingActivity::class.java))
            finish()
            return
        }
        setContentView(R.layout.activity_status)
        UiSupport.applySystemBarInsets(findViewById(R.id.statusRoot))

        monitoring = findViewById(R.id.monitoring)
        statusDetail = findViewById(R.id.statusDetail)
        statusDot = findViewById(R.id.statusDot)
        appsCount = findViewById(R.id.appsCount)
        sitesCount = findViewById(R.id.sitesCount)
        statsRow = findViewById(R.id.statsRow)
        statsEmpty = findViewById(R.id.statsEmpty)
        lastSynced = findViewById(R.id.lastSynced)
        errorBanner = findViewById(R.id.errorBanner)
        errorText = findViewById(R.id.errorText)
        permissions = findViewById(R.id.permissions)
        refreshButton = findViewById(R.id.refreshButton)
        refreshProgress = findViewById(R.id.refreshProgress)
        startButton = findViewById(R.id.startButton)
        pauseButton = findViewById(R.id.pauseButton)
        quitButton = findViewById(R.id.quitButton)
        forgetButton = findViewById(R.id.forgetButton)

        startButton.setOnClickListener {
            MonitorService.start(this@StatusActivity)
            requestNotificationPermission(force = true)
            refresh()
        }
        refreshButton.setOnClickListener { refreshFromMac() }
        pauseButton.setOnClickListener {
            if (pauseController.isPaused()) {
                pauseController.resume()
                refresh()
            } else {
                showPausePicker()
            }
        }
        quitButton.setOnClickListener { requestQuit() }
        forgetButton.setOnClickListener { confirmForget() }
    }

    override fun onResume() {
        super.onResume()
        if (store.isPaired()) {
            if (MonitorRuntime.monitoringEnabled) {
                // Keep the monitoring notification posted (including right after
                // the permission was granted in system settings).
                MonitorService.start(this)
                requestNotificationPermission(force = false)
            }
            refresh()
        }
    }

    override fun onStart() {
        super.onStart()
        if (store.isPaired()) {
            PairingSync.pull(this) {
                runOnUiThread { if (!isFinishing) refresh() }
            }
        }
    }

    private fun refresh() {
        val session = store.readSession()
        val snapshot = store.readSnapshot()
        if (session == null) {
            startActivity(Intent(this, PairingActivity::class.java))
            finish()
            return
        }

        val paused = pauseController.isPaused()
        val enabled = MonitorRuntime.monitoringEnabled
        val dotColorRes = when {
            enabled && paused -> {
                monitoring.text = "Paused — ${(pauseController.remainingMs() / 60_000L) + 1} min left"
                statusDetail.text = "Detection is paused until the timer ends or you resume."
                R.color.sg_warn
            }
            enabled -> {
                monitoring.text = "Monitoring is on"
                statusDetail.text = "Watching flagged Android apps and Chrome sites."
                R.color.sg_success
            }
            else -> {
                monitoring.text = "Monitoring is off"
                statusDetail.text = "If Android stopped it, tap Start monitoring to restore."
                R.color.sg_error
            }
        }
        statusDot.backgroundTintList = ColorStateList.valueOf(UiSupport.color(this, dotColorRes))

        lastSynced.text = "Last synced: ${session.lastSyncedAt ?: "never"}"
        if (snapshot == null) {
            statsRow.visibility = View.GONE
            statsEmpty.visibility = View.VISIBLE
        } else {
            statsRow.visibility = View.VISIBLE
            statsEmpty.visibility = View.GONE
            appsCount.text = snapshot.androidApps.size.toString()
            sitesCount.text = snapshot.websiteTargets.size.toString()
        }
        showError(session.lastError?.let { "Last error: $it" })

        startButton.visibility = if (enabled) View.GONE else View.VISIBLE
        if (paused) {
            pauseButton.text = "Resume monitoring"
            pauseButton.setIconResource(R.drawable.ic_play)
        } else {
            pauseButton.text = "Pause monitoring"
            pauseButton.setIconResource(R.drawable.ic_pause)
        }

        PermissionsUi.render(this, permissions)
    }

    private fun requestNotificationPermission(force: Boolean) {
        if (!MonitorNotifications.needsRuntimePermission(this)) return
        if (!force && (notificationPrompted || MonitorNotifications.wasRuntimePermissionAsked(this))) {
            return
        }
        notificationPrompted = true
        MonitorNotifications.markRuntimePermissionAsked(this)
        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    private fun refreshFromMac() {
        if (refreshInFlight) return
        val session = store.readSession() ?: return
        refreshInFlight = true
        refreshButton.isEnabled = false
        refreshProgress.visibility = View.VISIBLE
        showError(null)
        Thread {
            val result = PairingClient().pullAndPersist(
                store,
                session.host,
                session.port,
                session.pairingSecret,
            )
            runOnUiThread {
                if (isFinishing) return@runOnUiThread
                refreshInFlight = false
                refreshButton.isEnabled = true
                refreshProgress.visibility = View.GONE
                refresh()
                if (!result.success) {
                    showError(result.error ?: "Refresh failed. Keeping the last snapshot.")
                }
            }
        }.start()
    }

    private fun showError(message: String?) {
        if (message.isNullOrBlank()) {
            errorBanner.visibility = View.GONE
            errorText.text = ""
        } else {
            errorText.text = message
            errorBanner.visibility = View.VISIBLE
        }
    }

    private fun showPausePicker() {
        val snapshot = store.readSnapshot() ?: return
        val labels = PauseController.ALLOWED_MINUTES.map { "$it minutes" }.toTypedArray()
        MaterialAlertDialogBuilder(this)
            .setTitle("Pause monitoring")
            .setItems(labels) { _, which ->
                val minutes = PauseController.ALLOWED_MINUTES[which]
                FrictionGate.request(
                    this,
                    snapshot,
                    "Pause for $minutes minutes",
                    FrictionGate.countdownSecForPause(minutes),
                ) {
                    pauseController.pause(minutes)
                    refresh()
                }
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun requestQuit() {
        val snapshot = store.readSnapshot() ?: return
        FrictionGate.request(this, snapshot, "Quit monitoring") {
            MonitorService.stop(this)
            MonitorRuntime.stopMonitoring()
            refresh()
        }
    }

    private fun confirmForget() {
        MaterialAlertDialogBuilder(this)
            .setTitle("Forget pairing?")
            .setMessage("This clears the local snapshot and stops detection. The Mac lists are unchanged.")
            .setPositiveButton("Forget") { _, _ ->
                MonitorService.stop(this)
                MonitorRuntime.stopMonitoring()
                pauseController.resume()
                store.forgetPairing()
                startActivity(Intent(this, PairingActivity::class.java))
                finish()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }
}
