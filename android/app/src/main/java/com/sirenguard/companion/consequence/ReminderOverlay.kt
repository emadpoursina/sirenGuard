package com.sirenguard.companion.consequence

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.VideoView
import androidx.core.content.ContextCompat
import com.google.android.material.button.MaterialButton
import com.sirenguard.companion.R
import com.sirenguard.companion.snapshot.ReminderCopy
import java.io.File

/**
 * Full-screen reminder overlay. Skip stays disabled until the video ends, or
 * for minWatchSec when the clip is a still image or not playable (a still has
 * no end event, so the watch window is timed). One overlay at a time.
 * No Device Admin and no lock screen takeover.
 */
class ReminderOverlay(private val context: Context) {

    private val windowManager =
        context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val handler = Handler(Looper.getMainLooper())
    private var root: View? = null
    private var completion: (() -> Unit)? = null
    private var unlockTask: Runnable? = null
    private var finished = false

    fun canDraw(): Boolean = Settings.canDrawOverlays(context)

    fun isShowing(): Boolean = root != null

    fun show(
        reminder: ReminderCopy,
        mediaFile: File?,
        onComplete: () -> Unit,
    ): Boolean {
        if (root != null) return false
        if (!canDraw()) return false

        completion = onComplete
        finished = false

        val container = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            background = GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(Color.rgb(18, 18, 21), Color.rgb(8, 8, 10)),
            )
            setPadding(dp(24), dp(52), dp(24), dp(36))
            isClickable = true
        }

        container.addView(buildBrandRow())

        val caption = TextView(context).apply {
            text = reminder.caption
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f)
            gravity = Gravity.CENTER
            setLineSpacing(0f, 1.25f)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                topMargin = dp(18)
            }
        }

        val hint = TextView(context).apply {
            setTextColor(Color.argb(175, 255, 255, 255))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                topMargin = dp(12)
            }
        }

        val skip = MaterialButton(context).apply {
            text = "Skip"
            isAllCaps = false
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            isEnabled = false
            cornerRadius = dp(26)
            insetTop = 0
            insetBottom = 0
            minHeight = dp(52)
            minimumHeight = dp(52)
            setPadding(dp(36), 0, dp(36), 0)
            backgroundTintList = skipBackgroundTint()
            setTextColor(skipTextColors())
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                dp(52),
            ).apply {
                gravity = Gravity.CENTER_HORIZONTAL
                topMargin = dp(10)
            }
            setOnClickListener { finish() }
        }

        val mediaView = buildMedia(reminder, mediaFile) {
            unlockSkip(skip, hint)
        }

        if (mediaView != null) {
            val mediaWrap = FrameLayout(context).apply {
                background = GradientDrawable().apply {
                    shape = GradientDrawable.RECTANGLE
                    cornerRadius = dp(20).toFloat()
                    setColor(Color.rgb(26, 26, 30))
                }
                outlineProvider = ViewOutlineProvider.BACKGROUND
                clipToOutline = true
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    0,
                    1f,
                ).apply {
                    topMargin = dp(14)
                }
            }
            mediaWrap.addView(
                mediaView,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                ),
            )
            container.addView(mediaWrap)
        } else {
            container.addView(
                View(context),
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f),
            )
        }

        if (reminder.caption.isNotBlank()) {
            container.addView(caption)
        }
        container.addView(hint)
        container.addView(skip)
        if (mediaView == null) {
            container.addView(
                View(context),
                LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f),
            )
        }

        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            type,
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.CENTER
        }

        return try {
            windowManager.addView(container, params)
            root = container
            // Timed Skip for stills and missing clips. Videos keep the same
            // timer as a safety net: overlay VideoView on some OEMs never
            // fires onCompletion, so waiting only for the clip would trap Skip.
            scheduleSkipUnlock(skip, hint, minWatchMs(reminder.minWatchSec))
            true
        } catch (_: Exception) {
            completion = null
            false
        }
    }

    private fun buildBrandRow(): View {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
        }
        val mark = ImageView(context).apply {
            setImageResource(R.drawable.ic_stat_siren)
            layoutParams = LinearLayout.LayoutParams(dp(16), dp(16))
        }
        val label = TextView(context).apply {
            text = "SIREN GUARD"
            setTextColor(Color.argb(155, 255, 255, 255))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f)
            letterSpacing = 0.12f
            setPadding(dp(8), 0, 0, 0)
        }
        row.addView(mark)
        row.addView(label)
        return row
    }

    private fun scheduleSkipUnlock(skip: MaterialButton, hint: TextView, delayMs: Long) {
        unlockTask?.let { handler.removeCallbacks(it) }
        val runnable = object : Runnable {
            private var remainingMs = delayMs

            override fun run() {
                if (finished) return
                if (remainingMs <= 0L) {
                    unlockTask = null
                    skip.isEnabled = true
                    hint.text = "Skip unlocked"
                    return
                }
                val seconds = ((remainingMs + 999L) / 1000L).toInt()
                hint.text = "Skip unlocks in ${seconds}s"
                remainingMs -= 1_000L
                handler.postDelayed(this, 1_000L)
            }
        }
        unlockTask = runnable
        handler.post(runnable)
    }

    private fun unlockSkip(skip: MaterialButton, hint: TextView) {
        unlockTask?.let { handler.removeCallbacks(it) }
        unlockTask = null
        if (finished) return
        skip.isEnabled = true
        hint.text = "Skip unlocked"
    }

    /** Removes the overlay without running the completion callback. */
    fun hide() {
        finished = true
        completion = null
        removeRoot()
    }

    private fun finish() {
        if (finished) return
        finished = true
        val callback = completion
        completion = null
        removeRoot()
        callback?.invoke()
    }

    private fun removeRoot() {
        unlockTask?.let { handler.removeCallbacks(it) }
        unlockTask = null
        val view = root ?: return
        root = null
        runCatching { windowManager.removeView(view) }
    }

    private fun buildMedia(
        reminder: ReminderCopy,
        mediaFile: File?,
        onPlaybackEnd: () -> Unit,
    ): View? {
        if (mediaFile == null || !mediaFile.isFile || mediaFile.length() == 0L) {
            return null
        }
        return when (reminder.mediaKind) {
            ReminderCopy.MEDIA_VIDEO -> buildVideo(mediaFile, onPlaybackEnd)
            ReminderCopy.MEDIA_IMAGE -> buildImage(mediaFile)
            else -> null
        }
    }

    private fun buildVideo(mediaFile: File, onPlaybackEnd: () -> Unit): View {
        val video = VideoView(context)
        video.setOnPreparedListener { player ->
            player.isLooping = false
            video.start()
        }
        video.setOnCompletionListener { onPlaybackEnd() }
        video.setOnErrorListener { _, _, _ ->
            // A broken clip must not trap the operator behind a dead overlay.
            onPlaybackEnd()
            true
        }
        video.setVideoPath(mediaFile.absolutePath)
        return video
    }

    private fun buildImage(mediaFile: File): View? {
        val bitmap = BitmapFactory.decodeFile(mediaFile.absolutePath) ?: return null
        return ImageView(context).apply {
            setImageBitmap(bitmap)
            scaleType = ImageView.ScaleType.FIT_CENTER
        }
    }

    private fun skipBackgroundTint(): ColorStateList =
        ColorStateList(
            arrayOf(
                intArrayOf(-android.R.attr.state_enabled),
                intArrayOf(),
            ),
            intArrayOf(
                Color.rgb(42, 42, 46),
                ContextCompat.getColor(context, R.color.sg_brand),
            ),
        )

    private fun skipTextColors(): ColorStateList =
        ColorStateList(
            arrayOf(
                intArrayOf(-android.R.attr.state_enabled),
                intArrayOf(),
            ),
            intArrayOf(
                Color.rgb(142, 142, 147),
                Color.WHITE,
            ),
        )

    private fun dp(value: Int): Int =
        (value * context.resources.displayMetrics.density).toInt()

    companion object {
        /**
         * Skip is gated by the clip only when a video view can play. A still
         * image has no end event, so `minWatchSec` times the wait instead
         * (FR-008, US2/AC2).
         */
        fun waitsForClipEnd(mediaKind: String, hasMediaView: Boolean): Boolean {
            return hasMediaView && mediaKind == ReminderCopy.MEDIA_VIDEO
        }

        /** Never zero: an invalid `minWatchSec` falls back to one second. */
        fun minWatchMs(minWatchSec: Int): Long {
            return minWatchSec.coerceAtLeast(1) * 1000L
        }

        /** Clip duration when known; otherwise the min-watch window. */
        fun skipUnlockDelayMs(minWatchSec: Int, clipDurationMs: Int): Long {
            val minMs = minWatchMs(minWatchSec)
            if (clipDurationMs <= 0) {
                return minMs
            }
            return maxOf(minMs, clipDurationMs.toLong())
        }
    }
}
