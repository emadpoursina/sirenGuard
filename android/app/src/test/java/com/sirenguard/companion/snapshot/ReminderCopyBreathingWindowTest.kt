package com.sirenguard.companion.snapshot

import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The breathing-window reading rule from contracts/snapshot-breathing-window.md
 * (FR-008, spec edge case): absent/null -> 5, whole 1-30 -> as-is, below 1 or
 * not a whole number -> 1, above 30 -> 30.
 *
 * org.json is stubbed in JVM unit tests (see PauseBehaviorTest), so the
 * round-trip itself runs on-device only: `ReminderCopy.toJson()` writes the
 * `breathingWindowSec` field (SnapshotModels.kt) and `fromJson` reads it back
 * through the pure reader pinned below — the wire shape is fixed by the Mac
 * contract test (test/pairing-server.test.js), the same division of labor the
 * snapshot contract documents.
 */
class ReminderCopyBreathingWindowTest {

    @Test
    fun `an absent or null field reads as the default five`() {
        assertEquals(5, ReminderCopy.breathingWindowFrom(null))
        assertEquals(5, ReminderCopy.fromJson(null).breathingWindowSec)
    }

    @Test
    fun `a whole number in range is used as-is`() {
        assertEquals(1, ReminderCopy.breathingWindowFrom(1.0))
        assertEquals(12, ReminderCopy.breathingWindowFrom(12.0))
        assertEquals(30, ReminderCopy.breathingWindowFrom(30.0))
    }

    @Test
    fun `a whole number below one clamps to one`() {
        assertEquals(1, ReminderCopy.breathingWindowFrom(0.0))
        assertEquals(1, ReminderCopy.breathingWindowFrom(-5.0))
        assertEquals(1, ReminderCopy.breathingWindowFrom(-30.0))
    }

    @Test
    fun `a whole number above thirty clamps to thirty`() {
        assertEquals(30, ReminderCopy.breathingWindowFrom(31.0))
        assertEquals(30, ReminderCopy.breathingWindowFrom(45.0))
        assertEquals(30, ReminderCopy.breathingWindowFrom(999.0))
    }

    @Test
    fun `a value that is not a whole number reads as one`() {
        // The spec's edge-case table; a real Mac never sends a fraction
        // (research.md decision 4), so this only ever sees hostile input.
        assertEquals(1, ReminderCopy.breathingWindowFrom(2.5))
        assertEquals(1, ReminderCopy.breathingWindowFrom(0.5))
        assertEquals(1, ReminderCopy.breathingWindowFrom(30.9))
    }

    @Test
    fun `the data-class default is five`() {
        assertEquals(5, ReminderCopy().breathingWindowSec)
        assertEquals(5, Snapshot().reminder.breathingWindowSec)
    }
}
