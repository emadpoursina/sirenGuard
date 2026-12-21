package com.sirenguard.companion.consequence

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The breathing-window contract from contracts/
 * companion-pause-wait-and-breathing-window.md §2 (FR-009–FR-014): a passive
 * per-identity wall-clock window in the DelayThenFire style — the first
 * relapse observation arms silently, continued presence never restarts or
 * extends the anchor, only expiry fires (and then it resets), a different
 * identity re-arms, and reset() cancels. Time is injected as nowMs, so every
 * rule is a plain JVM test.
 */
class BreathingWindowTest {

    private val key = "pkg:com.example.app"

    @Test
    fun `the first relapse observation arms silently and returns false`() {
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 5))
    }

    @Test
    fun `expiry fires only when the wall clock reaches the window`() {
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 5))
        assertFalse(window.onRelapse(key, 4_999L, 5))
        assertTrue(window.onRelapse(key, 5_000L, 5))
    }

    @Test
    fun `continued presence never restarts or extends the window`() {
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 5))
        // Re-observed at +4 s: the anchor must stay at 0, so expiry is still
        // exactly 5 s after the first observation — not 5 s after this one.
        assertFalse(window.onRelapse(key, 4_000L, 5))
        assertFalse(window.onRelapse(key, 4_999L, 5))
        assertTrue(window.onRelapse(key, 5_000L, 5))
    }

    @Test
    fun `firing resets the window so the next relapse breathes again`() {
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 5))
        assertTrue(window.onRelapse(key, 5_000L, 5))

        // The fire consumed the window: the same identity observed again
        // starts a fresh window instead of firing twice.
        assertFalse(window.onRelapse(key, 5_001L, 5))
        assertFalse(window.onRelapse(key, 9_999L, 5))
        assertTrue(window.onRelapse(key, 10_001L, 5))
    }

    @Test
    fun `a different identity re-arms the window with a fresh anchor`() {
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 5))
        assertFalse(window.onRelapse("pkg:com.other.app", 3_000L, 5))

        // The new identity's window runs from its own first observation.
        assertFalse(window.onRelapse("pkg:com.other.app", 7_999L, 5))
        assertTrue(window.onRelapse("pkg:com.other.app", 8_000L, 5))
    }

    @Test
    fun `reset cancels a running window`() {
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 5))
        window.reset()

        // Past the old expiry: nothing fires, a fresh window is armed instead.
        assertFalse(window.onRelapse(key, 5_000L, 5))
        assertFalse(window.onRelapse(key, 9_999L, 5))
        assertTrue(window.onRelapse(key, 10_000L, 5))
    }

    @Test
    fun `expiry is wall-clock, not tick-count`() {
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 1_000L, 5))
        // One hundred extra observations inside a millisecond of wall time
        // must not advance the window.
        repeat(100) { assertFalse(window.onRelapse(key, 1_001L, 5)) }
        assertFalse(window.onRelapse(key, 5_999L, 5))
        assertTrue(window.onRelapse(key, 6_000L, 5))
    }

    @Test
    fun `a mid-window sync to a shorter length does not fire the running window early`() {
        // FR-013 / spec edge case: a running window keeps the length it was
        // armed with. The Mac shrinks the setting to 2 s mid-window: the
        // armed 10 s window must not fire at 2 s.
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 10))
        assertFalse(window.onRelapse(key, 2_000L, 2))
        assertFalse(window.onRelapse(key, 9_999L, 2))
        assertTrue(window.onRelapse(key, 10_000L, 2))
    }

    @Test
    fun `a mid-window sync to a longer length still fires at the original length`() {
        // The mirror direction: the Mac grows the setting to 10 s mid-window;
        // the armed 2 s window must still fire at 2 s, not stretch to 10 s.
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 2))
        assertFalse(window.onRelapse(key, 1_999L, 10))
        assertTrue(window.onRelapse(key, 2_000L, 10))
    }

    @Test
    fun `a fresh window picks up the latest synced length`() {
        // The new value applies from the next window that arms, not from the
        // one already running.
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 10))
        assertTrue(window.onRelapse(key, 10_000L, 2))
        assertFalse(window.onRelapse(key, 11_000L, 2))
        assertFalse(window.onRelapse(key, 12_999L, 2))
        assertTrue(window.onRelapse(key, 13_000L, 2))
    }

    @Test
    fun `an invalid window falls back to the default five seconds`() {
        // The snapshot reading rule always feeds a whole 1-30; anything else
        // gets the feature default instead of never firing / firing instantly.
        val window = BreathingWindow()
        assertFalse(window.onRelapse(key, 0L, 0))
        assertFalse(window.onRelapse(key, 4_999L, 0))
        assertTrue(window.onRelapse(key, 5_000L, 0))
    }
}
