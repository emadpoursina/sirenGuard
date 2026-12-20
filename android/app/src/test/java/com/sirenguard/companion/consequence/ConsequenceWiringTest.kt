package com.sirenguard.companion.consequence

import com.sirenguard.companion.detection.WebsiteMonitor
import com.sirenguard.companion.snapshot.Snapshot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Wiring tests for FR-006 / FR-007 / FR-009 (US2/AC4–AC5, US3/AC1–AC4).
 *
 * The detectors report matches; [ConsequenceController] is the only owner of
 * delay-then-fire, so leaving, pausing or finishing an episode must cancel the
 * live timer and the website delay must be applied exactly once.
 */
class ConsequenceWiringTest {

    private val appKey = "pkg:com.example.app"
    private val siteKey = "site:youtube.com/shorts"

    private fun snapshot(delaySec: Int = 10): Snapshot {
        return Snapshot(
            websiteTargets = listOf("youtube.com/shorts"),
            appDetectionEnabled = true,
            websiteDetectionEnabled = true,
            appDelaySec = delaySec,
            websiteDelaySec = delaySec,
        )
    }

    @Test
    fun `leaving a flagged app cancels the live pending fire`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))

        // The foreground poll reports a leave: the armed timer must be dropped.
        controller.onAppLeftForeground()

        assertFalse(controller.observe("app", appKey, 5_000L, 10))
        assertFalse(controller.observe("app", appKey, 14_999L, 10))
        assertTrue(controller.observe("app", appKey, 15_000L, 10))
    }

    @Test
    fun `episode end resets the delay so the next visit after the block waits`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)

        // Block expires: data-model "blocked + now >= blockExpiresAt -> idle".
        val afterBlock = 10_000L + ReEntryBlock.FIVE_MINUTES_MS
        assertFalse(controller.observe("app", appKey, afterBlock, 10))
        assertFalse(controller.observe("app", appKey, afterBlock + 9_999L, 10))
        assertTrue(controller.observe("app", appKey, afterBlock + 10_000L, 10))
    }

    @Test
    fun `pause cancels a pending fire for both detectors`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertFalse(controller.observe("site", siteKey, 0L, 10))

        controller.resetDelay()

        assertFalse(controller.observe("app", appKey, 6_000L, 10))
        assertFalse(controller.observe("site", siteKey, 6_000L, 10))
        assertFalse(controller.observe("app", appKey, 15_999L, 10))
        assertFalse(controller.observe("site", siteKey, 15_999L, 10))
        assertTrue(controller.observe("app", appKey, 16_000L, 10))
        assertTrue(controller.observe("site", siteKey, 16_000L, 10))
    }

    @Test
    fun `the app poll does not cancel a pending website fire`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("site", siteKey, 0L, 10))

        // Chrome is in front and is not a flagged app package, so only the app
        // timer is dropped.
        controller.onAppLeftForeground()

        assertFalse(controller.observe("site", siteKey, 9_999L, 10))
        assertTrue(controller.observe("site", siteKey, 10_000L, 10))
    }

    @Test
    fun `leaving the matching site cancels the live pending fire`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("site", siteKey, 0L, 10))

        controller.onSiteLeftForeground()

        assertFalse(controller.observe("site", siteKey, 6_000L, 10))
        assertFalse(controller.observe("site", siteKey, 15_999L, 10))
        assertTrue(controller.observe("site", siteKey, 16_000L, 10))
    }

    @Test
    fun `website monitor is a pure match and the delay is applied exactly once`() {
        val monitor = WebsiteMonitor()
        val controller = ConsequenceController()
        val snap = snapshot()
        val url = "https://www.youtube.com/shorts/abc"

        val target = monitor.evaluate(url, snap)
        assertEquals("youtube.com/shorts", target)

        // WebsiteMonitor has no timer of its own, so the first observe() call
        // arms the delay for the full websiteDelaySec.
        val key = "site:$target"
        val delay = Snapshot.normalizeDelay(snap.websiteDelaySec)
        assertFalse(controller.observe("site", key, 0L, delay))
        assertFalse(controller.observe("site", key, 9_999L, delay))
        assertTrue(controller.observe("site", key, 10_000L, delay))
    }

    @Test
    fun `website monitor returns no target for non-matching or hidden urls`() {
        val monitor = WebsiteMonitor()
        val snap = snapshot()

        assertEquals(
            "youtube.com/shorts",
            monitor.evaluate("https://youtube.com/shorts/abc", snap),
        )
        assertNull(monitor.evaluate("https://youtube.com/watch?v=1", snap))
        assertNull(monitor.evaluate("https://example.com/shorts", snap))
        assertNull(monitor.evaluate(null, snap))
        assertNull(monitor.evaluate("https://youtube.com/shorts/abc", snap.copy(websiteDetectionEnabled = false)))
    }

    @Test
    fun `a website relapse during the block breathes before it fires`() {
        // FR-009 (research.md decision 8): rewritten, not deleted — same
        // scenario, same boundary, new pinned behavior.
        val monitor = WebsiteMonitor()
        val controller = ConsequenceController()
        val snap = snapshot()

        val target = monitor.evaluate("https://youtube.com/shorts/abc", snap)
        val key = "site:$target"
        assertFalse(controller.observe("site", key, 0L, 10))
        assertTrue(controller.observe("site", key, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)

        // Same matching page again 500 ms later: the window arms silently —
        // no delay grace, but no immediate fire either.
        val relapse = monitor.evaluate("https://youtube.com/shorts/other", snap)
        assertEquals(target, relapse)
        assertFalse(controller.observe("site", "site:$relapse", 10_500L, 10))
        assertFalse(controller.observe("site", "site:$relapse", 15_499L, 10))
        // Past the configured window (default 5 s): the overlay fires.
        assertTrue(controller.observe("site", "site:$relapse", 15_500L, 10))
    }

    @Test
    fun `an app relapse arms the window silently and fires at expiry (FR-009)`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)

        // Re-opened 500 ms into the block: silent window, no overlay.
        assertFalse(controller.observe("app", appKey, 10_500L, 10))
        assertFalse(controller.observe("app", appKey, 15_499L, 10))
        // Still there when the window expires: the overlay fires and the
        // existing relapse flow applies unchanged.
        assertTrue(controller.observe("app", appKey, 15_500L, 10))
    }

    @Test
    fun `leaving the flagged app during the window cancels it without a block restart (FR-010)`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)
        val blockEnd = 10_000L + ReEntryBlock.FIVE_MINUTES_MS

        // Re-open: the window arms silently. Press Home within it.
        assertFalse(controller.observe("app", appKey, 11_000L, 10))
        controller.onAppLeftForeground()

        // Past the old expiry: no overlay ever — the cancelled window would
        // have fired exactly here, at 11_000+5 s — and the five-minute block
        // still expires when the original episode put it (no restart).
        assertFalse(controller.observe("app", appKey, 16_000L, 10))
        assertEquals(blockEnd, controller.block.blockExpiresAt)

        // A return during the same block starts a fresh window: it armed on
        // the first observation back (16_000) and fires 5 s later.
        assertFalse(controller.observe("app", appKey, 20_999L, 10))
        assertTrue(controller.observe("app", appKey, 21_000L, 10))
    }

    @Test
    fun `a relapse while the overlay is showing neither arms nor fires (FR-016)`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)

        // Arm a window and let it fire; the fire shows the overlay again.
        assertFalse(controller.observe("app", appKey, 11_000L, 10))
        assertTrue(controller.observe("app", appKey, 16_000L, 10))
        assertTrue(controller.markOverlayShown())

        // The overlay is up: another relapse observation must not arm a
        // window and must not fire a second overlay — even long past any
        // window that could have been armed.
        assertFalse(controller.observe("app", appKey, 16_500L, 10))
        assertFalse(controller.observe("app", appKey, 25_000L, 10))
    }

    @Test
    fun `a Pauseable pause discards a running window (FR-015)`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)

        // Window armed, then the pause starts: the runtime drops only the
        // Pauseable detector's live state (onAppLeftForeground), so the
        // pending fire dies with it.
        assertFalse(controller.observe("app", appKey, 11_000L, 10))
        controller.onAppLeftForeground()
        assertFalse(controller.observe("app", appKey, 16_000L, 10))
        assertFalse(controller.observe("app", appKey, 20_999L, 10))
        assertTrue(controller.observe("app", appKey, 21_000L, 10))
    }

    @Test
    fun `a Not-pausable detector lets its window expire (FR-015)`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)

        // No leave callback arrives (the detector is Not-pausable), so the
        // observations keep coming and the window runs to expiry mid-pause.
        assertFalse(controller.observe("app", appKey, 11_000L, 10))
        assertFalse(controller.observe("app", appKey, 15_999L, 10))
        assertTrue(controller.observe("app", appKey, 16_000L, 10))
    }

    @Test
    fun `stop monitoring cancels a running window in every case (FR-015)`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)

        // Window armed at 11_000 — it would fire at 16_000 if it survived.
        assertFalse(controller.observe("app", appKey, 11_000L, 10))
        controller.reset() // stop / quit monitoring

        // No stale overlay: the episode is gone, so the next visit is a
        // first detection that waits the full delay again.
        assertFalse(controller.observe("app", appKey, 16_000L, 10))
        assertFalse(controller.observe("app", appKey, 25_999L, 10))
        assertTrue(controller.observe("app", appKey, 26_000L, 10))
    }

    @Test
    fun `a block that expires mid-window falls through to delay-then-fire`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)
        val blockEnd = 10_000L + ReEntryBlock.FIVE_MINUTES_MS

        // Arm a window one second before the block expires.
        assertFalse(controller.observe("app", appKey, blockEnd - 1_000L, 10))
        // The block expires while the window is armed: the relapse ends with
        // it and this observation is a first detection again — the configured
        // delay-then-fire takes over, unchanged.
        assertFalse(controller.observe("app", appKey, blockEnd, 10))
        assertFalse(controller.observe("app", appKey, blockEnd + 9_999L, 10))
        assertTrue(controller.observe("app", appKey, blockEnd + 10_000L, 10))
    }

    @Test
    fun `a matching-page relapse arms silently, leaving cancels, returning starts fresh (FR-010, FR-013)`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("site", siteKey, 0L, 10))
        assertTrue(controller.observe("site", siteKey, 10_000L, 10))
        assertTrue(controller.markOverlayShown())
        controller.completeEpisode(10_000L, homeSucceeded = true)
        val blockEnd = 10_000L + ReEntryBlock.FIVE_MINUTES_MS

        // Re-open the matching page: silent window, no overlay.
        assertFalse(controller.observe("site", siteKey, 11_000L, 10))
        // Tab closed / navigated away / Chrome left during the window.
        controller.onSiteLeftForeground()

        // Past the old expiry: no overlay, and the block was not restarted.
        // (The cancelled window would have fired exactly here, at 11_000+5 s.)
        assertFalse(controller.observe("site", siteKey, 16_000L, 10))
        assertEquals(blockEnd, controller.block.blockExpiresAt)

        // A return during the same block starts a fresh window: it armed on
        // the first observation back (16_000) and fires 5 s later.
        assertFalse(controller.observe("site", siteKey, 20_999L, 10))
        assertTrue(controller.observe("site", siteKey, 21_000L, 10))
    }

    @Test
    fun `a first website detection with no active block keeps the configured delay-then-fire (FR-012)`() {
        val controller = ConsequenceController()
        val delaySec = 7
        assertFalse(controller.observe("site", siteKey, 0L, delaySec))
        assertFalse(controller.observe("site", siteKey, 6_999L, delaySec))
        assertTrue(controller.observe("site", siteKey, 7_000L, delaySec))
        // No block ever ran for a first detection.
        assertNull(controller.block.blockExpiresAt)
    }
}
