# Contract: Companion pause wait and breathing window modules

**Applies to**: the Android companion (branch `android-companion`), modules `ui/FrictionGate.kt`, `consequence/BreathingWindow.kt` (new), `consequence/ConsequenceController.kt`, `detection/MonitorRuntime.kt`. The Mac's own `friction-gate.js` is the reference rule and is **unchanged** (FR-017).

Two module contracts: the scaled pause confirmation wait, and the relapse breathing window. Both are pure, wall-clock state machines in the style of `DelayThenFire`/`ReEntryBlock`, so every rule below is a JVM unit test with plain `nowMs` values.

## 1. Pause confirmation wait — `FrictionGate`

`FrictionGate.request(activity, snapshot, actionLabel, countdownSec = COUNTDOWN_SEC, onConfirmed)` and the pure `FrictionGate.countdownSecForPause(minutes: Int): Int`.

| Request | `countdownSecForPause` | Dialog countdown | Requirement |
|----------|------------------------|------------------|-------------|
| Pause for 5 minutes | 5 | 5 s, Confirm unlocks after 5 s | FR-001, US1/AC1 |
| Pause for 10 / 15 / 20 / 30 minutes | 10 / 15 / 20 / 30 | matches the minutes | FR-001, US1/AC2–AC5 |
| Pause for any positive minutes above 30 | 30 | capped | FR-002, US1/AC6 |
| Minutes not a positive number (0, negative) | 30 (`COUNTDOWN_SEC`) | full fallback wait | FR-004, US1/AC9 |
| Any non-pause gate (`Quit monitoring`) | default `COUNTDOWN_SEC` = 30 | unchanged, call site untouched | FR-003, US1/AC8 |

- The rule mirrors the desktop `countdownSecForAction('pause-monitoring')`: one wait-second per pause-minute, capped at 30, invalid → 30.
- Unchanged on purpose: the confirmation-phrase requirement and exact-match check, the countdown-unlock mechanism, `PauseController` (the pause itself), the durations offered from the Mac's allowed list, and the pause indicator/resume behavior (US1/AC7, AC10; FR-016).

## 2. Breathing window — `consequence/BreathingWindow` (new)

```kotlin
class BreathingWindow {
    fun onRelapse(identityKey: String, nowMs: Long, windowSec: Int): Boolean
    fun reset()
}
```

`onRelapse` answers "should the overlay fire now for this relapse observation?":

| State before the call | Same identity | Result |
|-----------------------|---------------|--------|
| Idle | — | `false`; the window arms at `(identityKey, nowMs)` — its anchor — and freezes `windowSec` (resolved through `resolveWindow`) as the running length. Silent: no overlay, countdown or indicator (FR-014). |
| Armed | continued presence | `false` until `nowMs − sinceMs ≥ armedWindowSec·1000`, where `armedWindowSec` is the length stored **when the window armed** — not the parameter of the current call; the anchor and the length both stay put (FR-013). |
| Armed | expiry reached | `true` (fire); the window resets (anchor and stored length cleared). |
| Armed | a different identity | re-arms at the new identity, anchor and length; `false`. |

`windowSec` is resolved **once, when the window arms**, and stored alongside `identityKey`/`sinceMs`; the running window uses that stored length until expiry or `reset()`, which clears it. This is what makes the spec edge case hold — *"the running window keeps its original length; the new value applies from the phone's next successful sync"* — even though `MonitorRuntime` re-reads `snapshot.reminder.breathingWindowSec` on every poll: a mid-window sync can neither shorten nor lengthen a running window (arm 10 s, sync shrinks to 2 s → still fires at 10 s; arm 2 s, sync grows to 10 s → still fires at 2 s), and the new value takes effect for the next window that arms.

`windowSec` is always a whole 1–30 (the snapshot reading rule feeds it; default 5).

## 3. Episode wiring — `ConsequenceController`

`observe(reason, identityKey, nowMs, delaySec, breathingWindowSec = 5): Boolean` (new parameter, default = the feature default). The caller passes `snapshot.reminder.breathingWindowSec`.

| Branch | Old behavior | New behavior |
|--------|--------------|--------------|
| Relapse (`block.isRelapse`), no overlay showing | returned `true` immediately | resets that detector's `DelayThenFire`, then returns `breath.onRelapse(identityKey, nowMs, breathingWindowSec)` — arm/evaluate the window (FR-009). |
| Relapse while an overlay is showing | returned `true`, `fire()` no-op'd via the one-overlay rule | returns `false`; no window arms, no second overlay (spec edge case, FR-016). |
| Not a relapse (first detection, different identity, or block expired) | delay-then-fire | same, but that detector's `BreathingWindow` is reset first — a relapse ends when the block expires or the identity differs (spec edge cases). |

Cancellation — a running window is a pending fire, so it dies with them (FR-010, FR-015):

| Existing callback | Effect on windows |
|-------------------|-------------------|
| `onAppLeftForeground()` | resets `appBreath` (with `appDelay`) — leaving the flagged app prevents the overlay. |
| `onSiteLeftForeground()` | resets `siteBreath` (with `siteDelay`) — tab closed, page navigated away, or Chrome left. |
| `resetDelay()` (episode end, pause) | resets both windows — Pauseable pause discards; `completeEpisode` runs it. |
| `reset()` (stop/quit monitoring) | resets both windows and the block — cancelled in every case. |

Not-pausable during a pause: `MonitorRuntime` keeps calling `observe`, so the window runs to expiry and can fire mid-pause — the pending-fire rule the pause-modes feature set (FR-015, spec clarification 5).

`MonitorRuntime` changes only at the two call sites: `snapshot.reminder.breathingWindowSec` is passed as the new argument — re-read on every poll, but `BreathingWindow` consumes it only when a window arms (§2), so the re-read cannot move a running window. `fire()`, `ReminderOverlay`, `ReEntryBlock` (still five minutes), the one-overlay rule and the no-permission toast fallback are untouched (FR-016, US3/AC6–AC7).

## 4. Invariants the tests must pin

| Invariant | Requirement |
|-----------|-------------|
| Every pause duration 5/10/15/20/30 → wait 5/10/15/20/30; cap 30; invalid → 30; quit → 30. | FR-001–FR-004, SC-001, SC-002 |
| First relapse observation arms silently; expiry (and only expiry, with the identity still active) fires. | FR-009, FR-011, FR-014, SC-005 |
| Continued presence never restarts, extends, or re-lengthens a running window (its length is frozen at arm); a leave cancels; a return starts a fresh window at the current synced length. | FR-013, FR-010, US3/AC4–AC5 |
| Leave-prevents cases: app left, tab closed, page navigated, Chrome left → zero overlays. | FR-010, US4/AC2–AC4, SC-005 |
| First detections (no active block) keep the configured delay-then-fire, unchanged. | FR-012, US3/AC8, US4/AC7 |
| Pauseable pause discards a running window; Not-pausable lets it expire. | FR-015 |
| Stop/quit cancels in every case. | FR-015 |
| The five-minute block, overlay content/min-watch, one-overlay-at-a-time and permission fallback are unchanged. | FR-016, US5 |
