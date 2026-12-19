package com.sirenguard.companion.snapshot

/**
 * The pause behavior of a detector the Mac sent in the pairing snapshot
 * (contracts/snapshot-pause-behavior.md).
 *
 * - [PAUSEABLE]: while a phone pause is active the detector does not fire and
 *   its pending delay is discarded.
 * - [NOT_PAUSABLE]: the detector keeps running and can fire during the pause.
 *
 * [fromSnapshot] implements the companion reading rule (FR-017):
 * NOT_PAUSABLE only for the exact text "not-pausable". A missing field, null,
 * or any other text reads as PAUSEABLE, because such a snapshot comes from a
 * Mac app that cannot send the choice, and before this feature a pause stopped
 * every detector.
 */
enum class PauseBehavior {
    PAUSEABLE,
    NOT_PAUSABLE;

    companion object {
        const val PAUSEABLE_TEXT = "pauseable"
        const val NOT_PAUSABLE_TEXT = "not-pausable"

        fun fromSnapshot(text: String?): PauseBehavior {
            return if (text == NOT_PAUSABLE_TEXT) NOT_PAUSABLE else PAUSEABLE
        }
    }
}
