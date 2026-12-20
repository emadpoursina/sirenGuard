# Data Model: Harden Reminder Overlay

**Feature**: `specs/003-harden-reminder-overlay` | **Date**: 2026-12-19

Nothing in this feature is persisted. All four entities are in-memory, per-reminder-display state: nothing is written to `electron-store`, the settings schema does not change, and no migration runs (spec assumption: "Nothing is stored: no new settings, no migration"). The entities and their rules below are the contract the new modules implement and the tests enforce.

## 1. Required Continue clicks

The secret number of active-button clicks a single reminder display demands.

| Field | Type | Rule |
|-------|------|------|
| `requiredClicks` | integer 1–10 inclusive | Drawn uniformly at random once per reminder display, at the moment the `reminder:show` payload arrives (FR-001). Independent of every other display's draw. Never stored, never sent over IPC, never rendered — no getter exposes it (SC-001). |
| `clicksRegistered` | integer ≥ 0 | Reset to 0 with each draw. Incremented by exactly one per click on the *active* button; clicks on the disabled/hidden button, during the min-watch countdown, never increment it (FR-009). |

**State machine of one display's dismissal gate** (`renderer/reminder/reminder.js` + `renderer/reminder/harden.js`):

```text
[overlay shown] --reminder:show--> counting-down
  |  draws requiredClicks, starts the beep, button hidden/disabled
counting-down --min-watch met (or video ended early, video only)--> button-active
  |  first randomized placement of the button
button-active --click registered, clicksRegistered < requiredClicks--> button-active
  |  new randomized placement, differs from the previous one
button-active --click registered, clicksRegistered = requiredClicks--> completed
  |  beep stops, reminder:complete IPC, overlay hides, lock pipeline continues
```

Validation: `1 ≤ requiredClicks ≤ 10` always (SC-001); every display is completable — after exactly `requiredClicks` active clicks the display is completed, never stuck (FR-011, SC-007); a click after completion is ignored via the existing `completed` flag.

## 2. Continue button placement

The on-screen position the Continue button occupies while active.

| Field | Type | Rule |
|-------|------|------|
| `left`, `top` | integers, CSS pixels | Uniform random draw inside the overlay viewport: `left ∈ [48, viewportWidth − buttonWidth − 48]`, `top ∈ [48, viewportHeight − buttonHeight − 48]` (POSITION_MARGIN_PX = 48, about one button size, per the spec's Clarification). Both ranges span nearly the full screen, so consecutive placements move left, right, up or down (FR-005). |
| `previous` | placement or null | The last placement within the page's lifetime, carried across displays. A new placement always differs from it — bounded redraws, then a 1 px in-bounds nudge — whenever the usable area has more than one position (SC-003). The first placement of a display therefore also differs from the previous display's last placement (story 3.1). |

Invariants: the whole button is always visible and clickable, never cut off by an edge (FR-005, story 3.4); on a viewport too small for the margins the range clamps or centers rather than going negative; the button's label ("Continue"), size and appearance rules are unchanged from today (story 3.5).

## 3. Overlay active period

The span the lockdown lasts — mirrored in the main process as a single boolean.

| Field | Type | Rule |
|-------|------|------|
| `overlayActive` | boolean, module-private to `reminder-overlay.js` | `true` from just before `reminderWindow.show()` on each display; `false` in `hideReminder()` *before* the window hides (the one legitimate hide), and in `destroyReminderWindow()`. Read through the new export `isOverlayActive()`. |

While `true`, the window-level guards hold: Esc, Cmd+W, Cmd+M, Cmd+H and Cmd+Ctrl+F keydowns are preventDefaulted (`overlay-lockdown.js` classifier); a `close` is prevented; a `hide` immediately re-shows and reactivates; a `blur` schedules bounded refocus (`app.focus({ steal: true })` + `focus()`, 40 ms and 350 ms) so switching apps or Spaces cannot keep focus or expose another app; the window is a borderless, non-fullscreenable window covering the primary display's full bounds at screen-saver level on every Space; and the app-menu Hide item no-ops (FR-006, FR-007, SC-004). While `false`, every one of those paths behaves exactly as today (FR-007). The period ends exactly when the display completes — never later — so no guard outlives the overlay (story 2.7).

## 4. Beep

The repeating audible tone for the overlay's whole active period.

| Field | Type | Rule |
|-------|------|------|
| frequency | 880 Hz (sine) | Fixed, inside the clarified 800–1000 Hz band. No setting, no toggle (spec Assumptions). |
| duration | 180 ms | Short alert-style tone with a gain envelope to avoid clicks. |
| interval | 1000 ms | Repeats about once per second for the entire active period, however long that is (FR-008). |
| gain | 0.4 (fixed) | Moderate app-level volume. The system's volume and mute state are never read or changed (story 4.5). |
| state | sounding / silent | Sounding from the `reminder:show` handler (countdown included) until `finishOnce()` stops it at the completing click, or until the process ends. `start()` is idempotent; `stop()` clears the single interval so no beep can continue past the overlay's close (SC-005). |

Best-effort by construction: the audio context is created lazily, every tone call is wrapped in try/catch, an interrupted context (output change mid-reminder) gets a resume attempt before each tone, and a muted or absent output never affects the count, the movement, the lockdown or the consequence (edge cases).

## Relationships

```text
reminder:show ──creates──> Required Continue clicks (one per display)
                        └─starts──> Beep (exactly one train per display)
button-active ──produces──> Continue button placement (one on activation, one per non-completing click)
Required Continue clicks ──completed──> ends──> Beep AND Overlay active period (same instant)
Overlay active period ──gates──> every lockdown guard (window-level, main process)
```

The four entities are created and destroyed together with one reminder display; none survives it, none is shared between two displays, and none is observable outside the process.
