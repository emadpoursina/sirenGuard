package com.sirenguard.companion.snapshot

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The snapshot reading rule from contracts/snapshot-pause-behavior.md (FR-017):
 * NOT_PAUSABLE only for the exact text "not-pausable"; PAUSEABLE for anything
 * else — "pauseable", an unknown string, null or an absent field, because a Mac
 * app that cannot send the choice had its triggers stopped by every pause
 * before this feature.
 */
class PauseBehaviorTest {

    @Test
    fun `not-pausable only for the exact text`() {
        assertEquals(PauseBehavior.NOT_PAUSABLE, PauseBehavior.fromSnapshot("not-pausable"))
    }

    @Test
    fun `anything else reads as pauseable`() {
        assertEquals(PauseBehavior.PAUSEABLE, PauseBehavior.fromSnapshot("pauseable"))
        assertEquals(PauseBehavior.PAUSEABLE, PauseBehavior.fromSnapshot(""))
        assertEquals(PauseBehavior.PAUSEABLE, PauseBehavior.fromSnapshot("NOT-PAUSABLE"))
        assertEquals(PauseBehavior.PAUSEABLE, PauseBehavior.fromSnapshot("Not pausable"))
        assertEquals(PauseBehavior.PAUSEABLE, PauseBehavior.fromSnapshot("not-pausable "))
        assertEquals(PauseBehavior.PAUSEABLE, PauseBehavior.fromSnapshot("sometimes"))
        assertEquals(PauseBehavior.PAUSEABLE, PauseBehavior.fromSnapshot(null))
    }

    @Test
    fun `snapshot defaults both fields to pauseable`() {
        // A snapshot from a Mac app without this feature carries neither field
        // (the data-class defaults), so every detector the phone evaluates
        // stops during a phone pause. JSON parsing itself runs on-device only:
        // org.json is stubbed in JVM unit tests, so the field names and values
        // are fixed by the Mac contract test (test/pairing-server.test.js).
        val legacy = Snapshot()
        assertEquals(PauseBehavior.PAUSEABLE, legacy.appDetectionPauseBehavior)
        assertEquals(PauseBehavior.PAUSEABLE, legacy.websiteDetectionPauseBehavior)
        assertEquals(Snapshot.SCHEMA_VERSION, legacy.schemaVersion)

        // The same defaults when only other fields are set, as a sync from an
        // older Mac app would leave them.
        val fromOlderMac = Snapshot(
            schemaVersion = 1,
            appDetectionEnabled = true,
            websiteDetectionEnabled = true,
            appDelaySec = 10,
            websiteDelaySec = 10,
        )
        assertEquals(PauseBehavior.PAUSEABLE, fromOlderMac.appDetectionPauseBehavior)
        assertEquals(PauseBehavior.PAUSEABLE, fromOlderMac.websiteDetectionPauseBehavior)
    }

    @Test
    fun `snapshot keeps the sent pause behavior values`() {
        // The values set from a sync (fromJson maps the wire text with
        // PauseBehavior.fromSnapshot, covered above) are held on the snapshot
        // the detector reads on every event, also during an active pause.
        val snapshot = Snapshot(
            appDetectionPauseBehavior = PauseBehavior.PAUSEABLE,
            websiteDetectionPauseBehavior = PauseBehavior.NOT_PAUSABLE,
        )
        assertEquals(PauseBehavior.PAUSEABLE, snapshot.appDetectionPauseBehavior)
        assertEquals(PauseBehavior.NOT_PAUSABLE, snapshot.websiteDetectionPauseBehavior)
        assertEquals(Snapshot.SCHEMA_VERSION, snapshot.schemaVersion)
    }

    @Test
    fun `stopped helpers only stop a pauseable detector while paused`() {
        val snapshot = Snapshot(
            appDetectionPauseBehavior = PauseBehavior.PAUSEABLE,
            websiteDetectionPauseBehavior = PauseBehavior.NOT_PAUSABLE,
        )
        assertTrue(snapshot.appStoppedByPause(paused = true))
        assertFalse(snapshot.appStoppedByPause(paused = false))
        assertFalse(snapshot.websiteStoppedByPause(paused = true))
        assertFalse(snapshot.websiteStoppedByPause(paused = false))
    }
}
