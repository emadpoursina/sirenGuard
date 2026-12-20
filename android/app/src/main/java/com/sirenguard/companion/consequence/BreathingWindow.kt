package com.sirenguard.companion.consequence

/**
 * The relapse breathing window (contracts/companion-pause-wait-and-
 * breathing-window.md §2): a passive, per-identity wall-clock window in the
 * [com.sirenguard.companion.detection.DelayThenFire] style, evaluated on each
 * relapse observation — no timer, no Android dependencies.
 *
 * [onRelapse] answers "should the overlay fire now for this relapse
 * observation?": the first observation of an identity arms the window and
 * returns false (silent — no overlay, countdown or indicator), continued
 * presence of the same identity never restarts or extends the anchor or
 * the frozen length, and only expiry returns true (then the window
 * resets). A different identity re-arms with its own anchor; [reset]
 * cancels.
 *
 * The `windowSec` parameter is resolved once, when the window arms, and
 * stored with the anchor: a running window keeps that stored length until
 * expiry or [reset], so a mid-window snapshot sync (the caller re-reads
 * `snapshot.reminder.breathingWindowSec` on every poll) can neither
 * shorten nor lengthen it — the new value applies from the next window
 * that arms (FR-013, spec edge case "the running window keeps its
 * original length").
 *
 * One instance per detector lives in [ConsequenceController] (`appBreath`,
 * `siteBreath`), so an app relapse can never disturb a site window.
 */
class BreathingWindow {

    private var identityKey: String? = null
    private var sinceMs: Long = 0L
    private var armedWindowSec: Int = 0

    fun onRelapse(identityKey: String, nowMs: Long, windowSec: Int): Boolean {
        if (this.identityKey != identityKey) {
            // First observation of this identity: arm at the current wall
            // clock (the anchor never moves while it stays in front) and
            // freeze the window length for the whole run of this window.
            this.identityKey = identityKey
            sinceMs = nowMs
            armedWindowSec = resolveWindow(windowSec)
            return false
        }
        if (nowMs - sinceMs >= armedWindowSec * 1000L) {
            // Expiry: fire once, then reset so the next relapse breathes.
            reset()
            return true
        }
        return false
    }

    fun reset() {
        identityKey = null
        sinceMs = 0L
        armedWindowSec = 0
    }

    companion object {
        const val DEFAULT_WINDOW_SEC = 5

        /** The snapshot reading rule always feeds a whole 1-30; else default. */
        fun resolveWindow(value: Int): Int {
            return if (value in MIN_WINDOW_SEC..MAX_WINDOW_SEC) value else DEFAULT_WINDOW_SEC
        }

        private const val MIN_WINDOW_SEC = 1
        private const val MAX_WINDOW_SEC = 30
    }
}
