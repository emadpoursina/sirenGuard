package com.sirenguard.companion.ui

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The scaled pause confirmation wait from contracts/
 * companion-pause-wait-and-breathing-window.md §1 (FR-001–FR-004): the phone
 * mirrors the Mac's friction-gate rule — one wait-second per pause-minute,
 * capped at 30 — while every non-pause gate keeps the full countdown through
 * the default parameter.
 */
class FrictionGateCountdownTest {

    @Test
    fun `pause durations scale to one second per minute`() {
        for (minutes in listOf(5, 10, 15, 20, 30)) {
            assertEquals(minutes, FrictionGate.countdownSecForPause(minutes))
        }
    }

    @Test
    fun `positive minutes above 30 cap at the full countdown`() {
        assertEquals(30, FrictionGate.countdownSecForPause(31))
        assertEquals(30, FrictionGate.countdownSecForPause(45))
        assertEquals(30, FrictionGate.countdownSecForPause(60))
    }

    @Test
    fun `minutes that are not a positive number fall back to the full countdown`() {
        assertEquals(30, FrictionGate.countdownSecForPause(0))
        assertEquals(30, FrictionGate.countdownSecForPause(-1))
        assertEquals(30, FrictionGate.countdownSecForPause(-30))
    }

    @Test
    fun `the default countdown stays 30 for every non-pause gate`() {
        // Quit monitoring (and any other gate) calls request() without a
        // countdownSec, so the default parameter is COUNTDOWN_SEC = 30.
        assertEquals(30, FrictionGate.COUNTDOWN_SEC)
    }
}
