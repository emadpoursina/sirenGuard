package com.sirenguard.companion.consequence

import com.sirenguard.companion.detection.DelayThenFire

/**
 * Ties delay-then-fire, the breathing window, the overlay and the five-minute
 * re-entry block into one episode. The controller is fed by the Usage Access
 * and Chrome detectors and owns the only live delay state: detectors report
 * matches, not fires.
 *
 * Each detector gets its own delay and its own breathing window so a Chrome
 * visit cannot be cancelled by the foreground-app poll (Chrome is usually not
 * a flagged package) and vice versa.
 */
class ConsequenceController(
    val block: ReEntryBlock = ReEntryBlock(),
    private val appDelay: DelayThenFire = DelayThenFire(),
    private val siteDelay: DelayThenFire = DelayThenFire(),
    private val appBreath: BreathingWindow = BreathingWindow(),
    private val siteBreath: BreathingWindow = BreathingWindow(),
) {

    var reason: String? = null
        private set

    var identityKey: String? = null
        private set

    val overlayVisible: Boolean
        get() = block.overlayVisible

    /**
     * Returns true when the overlay should fire now. A relapse on the same
     * identity during the block runs the breathing window first (FR-009):
     * the first observation arms it silently, only expiry fires; an overlay
     * already showing neither arms nor fires (one overlay at a time). Every
     * other case arms the normal delay-then-fire for that detector, after
     * ending any window the relapse branch no longer covers.
     */
    fun observe(
        reason: String,
        identityKey: String,
        nowMs: Long,
        delaySec: Int,
        breathingWindowSec: Int = BreathingWindow.DEFAULT_WINDOW_SEC,
    ): Boolean {
        this.reason = reason
        this.identityKey = identityKey
        val delayThenFire = delayFor(reason)
        val breath = breathFor(reason)
        if (block.isRelapse(nowMs, identityKey)) {
            if (block.overlayVisible) {
                // One overlay at a time: no window arms, nothing fires.
                return false
            }
            // Drop any half-run timer so the next visit after the block
            // expires waits the full delay again, then arm/evaluate the
            // window instead of firing immediately (FR-009).
            delayThenFire.reset()
            return breath.onRelapse(identityKey, nowMs, breathingWindowSec)
        }
        // Not a relapse (first detection, different identity, or the block
        // expired): the relapse ended, so its window ends with it.
        breath.reset()
        return delayThenFire.onForeground(identityKey, nowMs, delaySec)
    }

    fun markOverlayShown(): Boolean = block.showOverlay()

    /**
     * Skip/dismiss finished: Home is best-effort, then the block starts on the
     * same wall clock even when Home failed.
     */
    fun completeEpisode(nowMs: Long, homeSucceeded: Boolean): Long {
        val key = identityKey
        block.hideOverlay()
        // Episode end is also a leave: cancel the live timers so the next
        // visit after the block expires starts the delay from zero.
        resetDelay()
        return block.startBlockEvenIfHomeFails(nowMs, key)
    }

    /** The flagged app left the foreground; cancels its pending fire and window. */
    fun onAppLeftForeground() {
        appDelay.reset()
        appBreath.reset()
    }

    /** Chrome left the matching page (or moved to another URL); cancels its pending fire and window. */
    fun onSiteLeftForeground() {
        siteDelay.reset()
        siteBreath.reset()
    }

    /** Pause, quit, stop monitoring, or an episode end cancels every pending fire and window. */
    fun resetDelay() {
        appDelay.reset()
        siteDelay.reset()
        appBreath.reset()
        siteBreath.reset()
    }

    fun reset() {
        resetDelay()
        block.clearBlock()
        reason = null
        identityKey = null
    }

    private fun delayFor(reason: String): DelayThenFire =
        if (reason == REASON_SITE) siteDelay else appDelay

    private fun breathFor(reason: String): BreathingWindow =
        if (reason == REASON_SITE) siteBreath else appBreath

    companion object {
        const val REASON_APP = "app"
        const val REASON_SITE = "site"
    }
}
