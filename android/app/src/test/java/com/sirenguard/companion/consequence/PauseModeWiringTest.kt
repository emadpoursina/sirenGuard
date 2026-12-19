package com.sirenguard.companion.consequence

import com.sirenguard.companion.snapshot.PauseBehavior
import com.sirenguard.companion.snapshot.Snapshot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * FR-015 wiring: while a phone pause is active, stopping one detector must not
 * stop or reset the other. The runtime drops only the stopped detector's
 * pending delay (app -> [ConsequenceController.onAppLeftForeground], website ->
 * [ConsequenceController.onSiteLeftForeground]), so the not-pausable detector's
 * delay keeps its original start and fires at the time originally expected.
 */
class PauseModeWiringTest {

    private val appKey = "pkg:com.example.app"
    private val siteKey = "site:youtube.com/shorts"

    @Test
    fun `stopping the app detector leaves the website delay alone`() {
        val controller = ConsequenceController()
        // Both detectors matched at t0 and their delays are running.
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertFalse(controller.observe("site", siteKey, 0L, 10))

        // Pause starts; App-detection is Pauseable, so the runtime drops only
        // the app detector's pending delay.
        controller.onAppLeftForeground()

        // The app delay restarts from the drop.
        assertFalse(controller.observe("app", appKey, 5_000L, 10))
        assertFalse(controller.observe("app", appKey, 14_999L, 10))
        assertTrue(controller.observe("app", appKey, 15_000L, 10))

        // The website delay kept its original start: it fires at t0+10s even
        // though the app detector was stopped in between.
        assertTrue(controller.observe("site", siteKey, 10_000L, 10))
    }

    @Test
    fun `stopping the website detector leaves the app delay alone`() {
        val controller = ConsequenceController()
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertFalse(controller.observe("site", siteKey, 0L, 10))

        // Website-detection is Pauseable while App-detection is Not pausable:
        // only the website timer is dropped.
        controller.onSiteLeftForeground()

        // The app delay kept its original start: it fires at t0+10s.
        assertTrue(controller.observe("app", appKey, 10_000L, 10))

        // The website delay restarted at the drop, so its first re-report
        // arms a fresh full delay.
        assertFalse(controller.observe("site", siteKey, 10_000L, 10))
        assertFalse(controller.observe("site", siteKey, 19_999L, 10))
        assertTrue(controller.observe("site", siteKey, 20_000L, 10))
    }

    @Test
    fun `a not-pausable detector keeps its delay across the whole pause`() {
        val controller = ConsequenceController()
        // Neither detector is stopped during the pause: no reset happens, so
        // both fire at the time originally expected.
        assertFalse(controller.observe("app", appKey, 0L, 10))
        assertFalse(controller.observe("site", siteKey, 0L, 10))
        assertFalse(controller.observe("app", appKey, 9_999L, 10))
        assertTrue(controller.observe("app", appKey, 10_000L, 10))
        assertTrue(controller.observe("site", siteKey, 10_000L, 10))
    }

    @Test
    fun `snapshot helpers decide which detector a pause stops`() {
        val both = Snapshot(
            appDetectionPauseBehavior = PauseBehavior.PAUSEABLE,
            websiteDetectionPauseBehavior = PauseBehavior.PAUSEABLE,
        )
        assertTrue(both.appStoppedByPause(paused = true))
        assertTrue(both.websiteStoppedByPause(paused = true))

        val neither = Snapshot(
            appDetectionPauseBehavior = PauseBehavior.NOT_PAUSABLE,
            websiteDetectionPauseBehavior = PauseBehavior.NOT_PAUSABLE,
        )
        assertFalse(neither.appStoppedByPause(paused = true))
        assertFalse(neither.websiteStoppedByPause(paused = true))

        // The helpers must not stop anything when no pause is active.
        assertEquals(false, both.appStoppedByPause(paused = false))
        assertEquals(false, both.websiteStoppedByPause(paused = false))
    }
}
