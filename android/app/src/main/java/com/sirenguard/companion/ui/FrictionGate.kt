package com.sirenguard.companion.ui

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.LayoutInflater
import android.view.View
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.progressindicator.LinearProgressIndicator
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
import com.sirenguard.companion.R
import com.sirenguard.companion.snapshot.Snapshot

/**
 * Confirmation phrase plus 30-second countdown, the same friction as the Mac.
 * An empty snapshot phrase means the Mac has no phrase, so it is not required;
 * the countdown still runs.
 */
object FrictionGate {

    const val COUNTDOWN_SEC = 30

    /**
     * The Mac's rule, mirrored (friction-gate.js → countdownSecForAction for
     * 'pause-monitoring'): one wait-second per pause-minute, capped at the
     * full countdown. Anything that is not a positive number of minutes falls
     * back to the full countdown.
     */
    fun countdownSecForPause(minutes: Int): Int {
        return if (minutes > 0) minOf(COUNTDOWN_SEC, minutes) else COUNTDOWN_SEC
    }

    fun request(
        activity: Activity,
        snapshot: Snapshot,
        actionLabel: String,
        countdownSec: Int = COUNTDOWN_SEC,
        onConfirmed: () -> Unit,
    ) {
        val content = LayoutInflater.from(activity).inflate(R.layout.dialog_friction_gate, null)
        val explanation = content.findViewById<TextView>(R.id.frictionExplanation)
        val phraseLayout = content.findViewById<TextInputLayout>(R.id.phraseLayout)
        val phraseInput = content.findViewById<TextInputEditText>(R.id.phraseInput)
        val countdown = content.findViewById<TextView>(R.id.frictionCountdown)
        val progress = content.findViewById<LinearProgressIndicator>(R.id.frictionProgress)

        explanation.text = if (snapshot.phraseRequired) {
            "Type the confirmation phrase from the Mac reminder settings, then wait for the countdown."
        } else {
            "No confirmation phrase is set on the Mac. Wait for the countdown to finish."
        }
        phraseLayout.visibility = if (snapshot.phraseRequired) View.VISIBLE else View.GONE
        phraseInput.doAfterTextChanged { phraseLayout.error = null }

        progress.max = countdownSec.coerceAtLeast(1)
        progress.progress = countdownSec.coerceAtLeast(0)

        val dialog = MaterialAlertDialogBuilder(activity)
            .setTitle(actionLabel)
            .setView(content)
            .setPositiveButton("Confirm", null)
            .setNegativeButton("Cancel", null)
            .create()

        val handler = Handler(Looper.getMainLooper())
        var remaining = countdownSec
        var tick: Runnable? = null

        dialog.setOnShowListener {
            val positive = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
            positive.isEnabled = false
            tick = object : Runnable {
                override fun run() {
                    if (!dialog.isShowing) return
                    if (remaining > 0) {
                        countdown.text = "Confirm in $remaining seconds"
                        progress.setProgressCompat(remaining, true)
                        remaining -= 1
                        handler.postDelayed(this, 1_000L)
                    } else {
                        countdown.text = "Countdown complete"
                        progress.setProgressCompat(0, true)
                        positive.isEnabled = true
                    }
                }
            }
            handler.postDelayed(tick!!, 0L)

            positive.setOnClickListener {
                if (!positive.isEnabled) return@setOnClickListener
                if (snapshot.phraseRequired &&
                    phraseInput.text.toString() != snapshot.confirmationPhrase
                ) {
                    phraseLayout.error = "Phrase does not match"
                    return@setOnClickListener
                }
                dialog.dismiss()
                onConfirmed()
            }
        }

        dialog.setOnDismissListener {
            tick?.let { handler.removeCallbacks(it) }
        }
        dialog.show()
    }
}
