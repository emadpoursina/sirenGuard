# Feature Specification: Android Pause Friction Scaling and Relapse Breathing Window

**Feature Branch**: `pause-friction-breathing-window` (Mac desktop app; created from `master` at `ba0969c`). The Android companion changes land on `android-companion`.

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description (task card, verbatim):

```text
User request: skip

Goal: Make Android companion pause friction scale with the chosen pause duration like desktop and add a desktop-configurable breathing window before the reminder overlay on all relapses.

Done when:
- A 5/10/15/20/30-minute pause on Android uses a 5/10/15/20/30-second confirm wait respectively, capped at 30 seconds.
- Non-pause friction gates such as quit monitoring keep the 30-second countdown.
- The breathing window is configurable in the Mac desktop app with default 5 seconds and accepted range 1–30 seconds, and syncs into the Android companion snapshot.
- On a relapse during an active re-entry block for either a flagged app or a matching Chrome page, the reminder overlay waits for the configured breathing window instead of appearing immediately.
- Leaving the flagged app or closing the tab or navigating away from the matching Chrome page during the breathing window prevents the overlay.
- If the same app or matching page is still active when the breathing window expires, the reminder overlay appears and the existing re-entry flow applies.
- Existing app/site delay-then-fire, re-entry block, and overlay behavior tests still pass.

In scope:
- Android pause friction scaling for pause monitoring.
- Mac desktop setting and snapshot sync for the breathing window.
- Android breathing delay for every relapse, both flagged apps and matching Chrome sites.

Out of scope:
- Hermes project registration or kanban card creation.
- Changing desktop pause durations/options or other friction gate delays.
- Changing the 5-minute re-entry block duration.

Constraints:
- Desktop snapshot/pairing changes target `master` in `/Users/emad/Projects/playground/sirenGuard`.
- Android companion changes target the `android-companion` branch/worktree at `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion`.
- Desktop reference: pause wait is one second per pause-minute, capped at 30 seconds; non-pause gates stay at 30 seconds.
- Preserve existing offline snapshot behavior and tests.

Context:
- Android companion is Kotlin under `android/`; desktop is Electron/CommonJS.
- Relevant existing areas: pause friction countdown, reminder overlay/re-entry flow, snapshot contract.
- My android phone is connected to mac using usb-cable
```

## Clarifications

### Session 2026-12-20

Recorded in skip mode (no operator questions were asked): each answer below is the recommended option for the question the clarification stage would have asked. All five answers are consistent with the requirements, stories, and assumptions in this spec, so no other spec text changes.

- Q: Where does the breathing window setting live on the Mac, and how is it entered? → A: In Settings → Reminder, alongside the caption and the confirmation phrase, as a seconds field labeled "Breathing window (seconds)". It accepts whole seconds only; a value outside 1–30 is refused and the field keeps the last valid value; a valid entry saves immediately, like the caption and the phrase, with no separate save step.
- Q: Should the phone show anything while the breathing window runs — a countdown, a hint, anything? → A: Nothing. The window is a silent grace period: no overlay, no notification, no countdown appears during it. The reminder overlay appears only if the window expires with the same app or matching page still active.
- Q: What should the phone do with a snapshot whose breathing window is missing (an older Mac) or outside 1–30 seconds? → A: Missing → the feature default, 5 seconds, and the sync succeeds. Out of range or not a whole number → clamped to the nearest bound, so 0 or less is treated as 1 second and anything above 30 as 30 seconds.
- Q: If the user stays put, does a running window restart or extend with each further relapse observation? → A: No. The window runs from the first relapse observation after re-entering; continued presence does not restart or extend it. Leaving the app or the matching page cancels it, and the next relapse observation starts a fresh window.
- Q: What happens if a pause is started while a breathing window is running? → A: The window behaves like the pending fire it replaces. For a Pauseable detector the window is discarded and no overlay appears; for a Not-pausable detector the window runs to expiry and the overlay can still appear during the pause. Stopping monitoring or quitting cancels a running window in every case.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The phone's pause confirmation scales with the pause duration (Priority: P1)

The operator pauses monitoring on the Android companion for one of the usual durations — 5, 10, 15, 20, or 30 minutes. The confirmation dialog works exactly as today: it shows the action, asks for the confirmation phrase when the Mac has one set, and the Confirm button unlocks only after a wait. What changes is the wait. A 5-minute pause asks for a 5-second wait, a 10-minute pause for 10 seconds, 15 minutes for 15, 20 for 20, and 30 for 30 — one wait-second per pause-minute, the same rule the Mac already uses, never longer than 30 seconds. The confirmation phrase itself is unchanged, and the wait never exceeds 30 seconds whatever duration a future Mac might offer.

**Why this priority**: This is the first half of the feature and it is fully independent of the breathing window. Today a 5-minute pause costs the same 30-second wait as a 30-minute one, which is heavier than the Mac's own friction for the same choice; this story makes the phone match the Mac.

**Independent Test**: On the phone, tap Pause and choose 5 minutes: the countdown starts at 5 and Confirm unlocks after 5 seconds. Cancel, then choose each of 10, 15, 20, and 30 minutes in turn: each countdown matches the chosen minutes. Then tap Quit monitoring: its countdown still starts at 30.

**Acceptance Scenarios**:

1. **Given** the operator chooses a 5-minute pause on the phone, **When** the confirmation dialog appears, **Then** the countdown starts at 5 seconds and Confirm unlocks after 5 seconds, not 30.
2. **Given** the operator chooses a 10-minute pause, **When** the confirmation dialog appears, **Then** the countdown runs 10 seconds.
3. **Given** the operator chooses a 15-minute pause, **When** the confirmation dialog appears, **Then** the countdown runs 15 seconds.
4. **Given** the operator chooses a 20-minute pause, **When** the confirmation dialog appears, **Then** the countdown runs 20 seconds.
5. **Given** the operator chooses a 30-minute pause, **When** the confirmation dialog appears, **Then** the countdown runs 30 seconds.
6. **Given** any pause confirmation on the phone, **When** the countdown length is checked, **Then** it never exceeds 30 seconds.
7. **Given** the Mac has a confirmation phrase, **When** the pause dialog appears for any duration, **Then** the phrase is still required and must still match exactly before Confirm does anything, exactly as today.
8. **Given** the operator quits monitoring from the phone's status screen, **When** its confirmation dialog appears, **Then** the countdown is still 30 seconds, unchanged.
9. **Given** a pause duration the phone does not recognize as a positive number of minutes, **When** the confirmation dialog appears, **Then** the wait falls back to the full 30 seconds.
10. **Given** the pause itself, **When** it starts after confirmation, **Then** it behaves exactly as today: the same durations are offered from the Mac's allowed list, the same pause indicator shows, and "resume" works as before.

---

### User Story 2 - The breathing window is set on the Mac and reaches the phone (Priority: P1)

In Settings → Reminder on the Mac, below the caption and the confirmation phrase, the operator finds a new field: **Breathing window (seconds)**. It holds how long the Android companion waits, on a relapse, before showing the reminder overlay. It starts at 5 seconds on a fresh install and after a settings reset. The operator types a whole number of seconds between 1 and 30; anything outside that range is refused and the field keeps its last valid value; a valid entry saves immediately, with no separate save step, and survives a Mac restart. The chosen value travels to the phone inside the settings snapshot the Mac already sends, so the phone always works from the last value it synced — including while the Mac is asleep or off the LAN.

**Why this priority**: The breathing window cannot exist on the phone without the Mac setting and the sync that carries it. It is independently demonstrable without ever triggering a relapse.

**Independent Test**: Open Settings → Reminder on the Mac and confirm the field shows 5. Change it to 12; confirm the change sticks after leaving and reopening Settings and after restarting the Mac. Try to enter 0 and then 45; both are refused. Sync the phone and confirm it now uses 12 seconds (visible in the next relapse test). No relapse is needed to verify the setting itself.

**Acceptance Scenarios**:

1. **Given** a fresh install or a settings reset, **When** the operator views Settings → Reminder, **Then** the breathing window shows 5 seconds.
2. **Given** the breathing window field, **When** the operator enters a whole number from 1 to 30, **Then** the value saves immediately, without a separate save step, and the saved indicator appears.
3. **Given** the breathing window field, **When** the operator enters anything outside 1–30, or a non-whole value, **Then** the entry is refused and the field keeps the last valid value; nothing outside 1–30 is ever stored.
4. **Given** a saved breathing window, **When** the operator quits and relaunches the Mac app, **Then** the field still shows the saved value.
5. **Given** the operator resets settings, **When** Settings → Reminder is viewed, **Then** the breathing window is back at 5 seconds.
6. **Given** a saved breathing window, **When** the phone completes a sync, **Then** the phone carries that value in its snapshot and uses it for relapses.
7. **Given** a change to the breathing window on the Mac, **When** the phone's next sync succeeds, **Then** the phone uses the new value from that sync onward, including during an active phone pause.
8. **Given** the Mac is unreachable, **When** the phone keeps monitoring, **Then** the phone keeps using the breathing window from its last successful sync, like every other synced setting.
9. **Given** a Mac app too old to send a breathing window, **When** the phone syncs, **Then** the sync succeeds and the phone uses the default 5 seconds.
10. **Given** a phone app too old to know the breathing window, **When** it syncs from a Mac that sends one, **Then** the sync still succeeds and the phone keeps behaving as it did before this feature.

---

### User Story 3 - A flagged-app relapse gets a moment to breathe (Priority: P1)

Earlier, a flagged Android app triggered the reminder, the overlay ran, and the five-minute re-entry block started. Two minutes later the operator re-opens that same flagged app. Today the overlay slams back over the screen the instant the app is detected. Now it does not. The phone silently waits out the configured breathing window first. If the operator leaves the flagged app during those seconds — presses Home, switches to anything else — no overlay appears at all, nothing locks, and the block simply keeps running as it was. But if the operator is still in that same flagged app when the window expires, the reminder overlay appears and everything then follows the existing relapse flow: the overlay with its media and caption, the skip gate, going Home, and the five-minute block restarting from that moment.

**Why this priority**: This is the heart of the second half of the feature. It gives a relapse the same one-chance-to-leave grace that desktop-style friction gives every other gate, and it is the case the operator hits most often.

**Independent Test**: Sync the phone with the breathing window at 10 seconds. Open a flagged app long enough to trigger the reminder, skip it, and land on Home with the block running. Re-open the same flagged app: no overlay appears at first. Within the 10 seconds, press Home: no overlay ever appears. Re-open the same app again and this time stay in it: the overlay appears when the window expires, and skipping it goes Home and restarts the block, exactly as before.

**Acceptance Scenarios**:

1. **Given** an active re-entry block for a flagged app, **When** the operator re-opens that same app, **Then** the reminder overlay does not appear immediately; the phone silently waits the configured breathing window.
2. **Given** the breathing window is running for a flagged app, **When** the operator leaves that app before the window expires, **Then** no overlay appears, no Home action runs, and the block is not restarted.
3. **Given** the operator is still in the same flagged app when the breathing window expires, **Then** the reminder overlay appears with its usual media and caption, and the existing relapse flow applies: the skip gate, then Home, then the five-minute block restarting.
4. **Given** the operator leaves the flagged app during the window and re-opens it again while the block is still active, **When** the second relapse is observed, **Then** a fresh breathing window starts; each relapse observation gets its own window.
5. **Given** the operator stays in the flagged app, **When** further observations of the same app arrive while a window is already running, **Then** the window is neither restarted nor extended; it still expires at its original moment.
6. **Given** the overlay appears after the window expires, **When** the operator interacts with it, **Then** everything about the overlay is as today: the media and caption display, the skip button follows the existing min-watch rule, and only one overlay can show at a time.
7. **Given** the overlay permission is missing when the window expires, **When** the phone cannot draw the overlay, **Then** today's fallback applies: the phone explains the missing permission, still goes Home, and restarts the block.
8. **Given** no re-entry block is active for that app, **When** the operator opens the flagged app, **Then** the normal delay-then-fire runs, exactly as today; the breathing window does not apply to first detections.

---

### User Story 4 - A matching-page relapse in Chrome gets the same moment (Priority: P2)

The same grace applies to websites. A matching Chrome page triggered the reminder earlier and the five-minute block is running. The operator re-opens that same matching page on the phone. The overlay does not appear at once; the breathing window runs first. Closing the tab, navigating to a different page, or leaving Chrome entirely during the window prevents the overlay. Still on the matching page when the window expires, the operator gets the reminder overlay and the existing relapse flow, same as for apps.

**Why this priority**: The card asks for the breathing window on every relapse, and Chrome pages are the other half of relapses. It shares the window mechanism with the app case, so it ranks just below it.

**Independent Test**: With the block running for a matching site, re-open the matching page in Chrome: no overlay at first. Navigate to a different page within the window: no overlay ever appears. Return to the matching page and stay: the overlay appears when the window expires, and the existing flow follows.

**Acceptance Scenarios**:

1. **Given** an active re-entry block for a matching page, **When** the operator re-opens that same matching page in Chrome, **Then** the overlay does not appear immediately; the breathing window runs first.
2. **Given** the breathing window is running for a matching page, **When** the operator closes the tab, **Then** no overlay appears and the block is not restarted.
3. **Given** the breathing window is running for a matching page, **When** the operator navigates to a page that does not match, **Then** no overlay appears and the block is not restarted.
4. **Given** the breathing window is running for a matching page, **When** the operator leaves Chrome entirely, **Then** no overlay appears and the block is not restarted.
5. **Given** the same matching page is still open when the window expires, **Then** the overlay appears and the existing relapse flow applies, exactly as for apps.
6. **Given** the operator moves from the matching page to a non-matching page and back during the same block, **When** the matching page is observed again, **Then** a fresh breathing window starts, since the previous one was cancelled by the navigation.
7. **Given** no re-entry block is active for that site, **When** the operator opens the matching page, **Then** the normal website delay-then-fire runs, exactly as today.

---

### User Story 5 - Everything else keeps working (Priority: P3)

Nothing outside the two changes moves. The pause durations offered on the phone still come from the Mac's allowed list, the pause indicator still shows, and a pause still stops exactly the triggers it stopped before. First detections still run their normal app and website delays. The five-minute block is still five minutes. The overlay's content, min-watch, and one-at-a-time rule are untouched. The Mac's own pause friction, reminder, and re-entry behavior are unchanged — only the new setting is added. Every existing automated test for delay-then-fire, the re-entry block, the overlay, the snapshot contract, and pause behavior still passes.

**Why this priority**: Nothing here is new behavior; it is the guarantee that the two changes break nothing. It is verified by the existing suites plus one ordinary pause and one ordinary reminder run, so it does not need its own flow.

**Independent Test**: Run the existing automated suites on the desktop and on the Android companion and confirm they pass. Then, on the phone, start a 5-minute pause and confirm the pause indicator and resume work as before; let a flagged app trigger normally (no block active) and confirm the delay, overlay, and block all behave as before.

**Acceptance Scenarios**:

1. **Given** any pause duration chosen on the phone, **When** the pause starts, **Then** the pause indicator, the end time, and "resume now" behave exactly as today.
2. **Given** a Pauseable or Not-pausable trigger configuration synced to the phone, **When** a pause is active, **Then** the phone stops or keeps each detector exactly as before this feature.
3. **Given** a flagged app or matching page with no active block, **When** it is first opened, **Then** the normal delay-then-fire runs with its configured delay, unchanged.
4. **Given** a completed reminder episode, **When** the block starts, **Then** it is still five minutes long.
5. **Given** the Mac desktop app, **When** its pause friction, reminder overlay, and re-entry behavior are used, **Then** they behave exactly as before this feature; only the new breathing-window setting is added.
6. **Given** the existing automated tests for delay-then-fire, the re-entry block, the overlay, the snapshot contract, and pause behavior, **When** the suites run on both platforms, **Then** they pass, none deleted or weakened.

---

### Edge Cases

- What happens when the breathing window is configured longer than the re-entry block's remaining time? The window can still expire inside the block and fire the overlay; the block's remaining time does not shorten the window. If the block expires while the window runs, the relapse is over: the window is cancelled and the next visit is a first detection with its normal delay.
- What happens when the operator flicks away and back into the flagged app within the same window? The window was cancelled by the leave; the return is a new relapse observation and starts a fresh window.
- What happens when two different flagged identities are involved — the block is for app A and the operator opens flagged app B? B is not a relapse for the block's identity, so B runs the normal delay-then-fire. The block for A keeps running untouched.
- What happens when a pause is started while a breathing window runs? The window behaves like the pending fire it replaces: a Pauseable detector discards it and no overlay appears; a Not-pausable detector lets it run to expiry, so the overlay can still appear during the pause. Stopping monitoring or quitting cancels the window in every case.
- What happens when the phone restarts mid-window? The window, like the block, lives only in memory; after a restart there is no block, so the next visit is a first detection with its normal delay.
- What happens when the overlay is already showing and a relapse is observed? Today's one-overlay-at-a-time rule applies; the new relapse cannot start a window or a second overlay while one is up.
- What happens when the snapshot's breathing window is missing, out of range, or fractional? Missing → 5 seconds; below 1 or not a whole number → treated as 1; above 30 → treated as 30. Sync never fails because of it.
- What happens when the Mac's allowed pause durations someday include a value above 30 minutes? The pause wait caps at 30 seconds, mirroring the desktop rule.
- What happens when the operator changes the breathing window on the Mac while a window is running on the phone? The running window keeps its original length; the new value applies from the phone's next successful sync.
- What happens on an existing installation after upgrading? The Mac shows the breathing window at its default 5 seconds; the phone, after its next sync, breathes for 5 seconds on relapses with no operator action.
- What happens to the confirmation phrase during a scaled pause wait? Nothing: the phrase rules are unchanged; only the wait's length scales with the chosen duration.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: On the Android companion, the confirmation wait for pausing monitoring MUST equal the chosen pause duration measured in seconds — one wait-second per pause-minute. A 5-minute pause MUST wait 5 seconds, 10 minutes 10, 15 minutes 15, 20 minutes 20, and 30 minutes 30.
- **FR-002**: The pause confirmation wait MUST NOT exceed 30 seconds for any pause duration.
- **FR-003**: Every confirmation gate on the phone that is not a pause — notably quitting monitoring — MUST keep today's full 30-second wait.
- **FR-004**: A pause duration the phone cannot read as a positive number of minutes MUST fall back to the full 30-second wait. The pause itself MUST be unchanged: the same durations offered from the Mac's allowed list, the same confirmation phrase rules, the same indicator and resume behavior.
- **FR-005**: The Mac MUST expose a breathing window setting in the reminder settings, measured in whole seconds, with a default of 5 and an accepted range of 1 to 30 inclusive. It MUST save immediately without a separate save step, persist across app restarts, and return to 5 after a settings reset.
- **FR-006**: The Mac MUST refuse any entry outside the 1–30 range or not a whole number, keeping the last valid value, and MUST never store a value outside the range.
- **FR-007**: The Mac MUST include the breathing window in the settings snapshot it sends the Android companion, alongside the existing reminder settings. The offline snapshot behavior MUST be preserved: the phone keeps working from its last successful sync while the Mac is unreachable.
- **FR-008**: The Android companion MUST accept a snapshot without a breathing window (an older Mac) without error and use the 5-second default. A synced value outside 1–30, or not a whole number, MUST be treated as the nearest bound within the range. A companion without this feature MUST still accept a snapshot that carries the breathing window.
- **FR-009**: On a relapse — the same flagged app or the same matching Chrome page detected while an active re-entry block covers that identity — the companion MUST wait the configured breathing window before showing the reminder overlay, instead of showing it immediately.
- **FR-010**: If the flagged app leaves the foreground, or the matching page is closed or navigated away from, before the breathing window expires, the reminder overlay MUST NOT appear, and no part of the episode (Home, block restart) MUST run for that observation.
- **FR-011**: If the same flagged app or matching page is still active when the breathing window expires, the reminder overlay MUST appear, and the existing relapse flow MUST apply unchanged: the overlay with its media and caption, the existing skip gate, going Home, and the five-minute block restarting from that completion.
- **FR-012**: The breathing window MUST apply to every relapse on the phone, both flagged apps and matching Chrome pages. First detections — no active block for that identity — MUST keep today's delay-then-fire with its configured delays.
- **FR-013**: Each relapse observation MUST start a fresh breathing window when none is running for that identity. Continued presence while a window runs MUST NOT restart or extend it. Leaving and returning during the same block MUST start a new window on the return.
- **FR-014**: During the breathing window the phone MUST NOT show any reminder overlay, countdown, or other indicator; the grace is silent. Nothing from the overlay MAY appear before the window expires.
- **FR-015**: Starting a pause, stopping monitoring, or quitting MUST treat a running breathing window like the pending fire it replaces: a Pauseable detector discards the window; a Not-pausable detector lets it run to expiry; stop monitoring and quit cancel it in every case.
- **FR-016**: The five-minute re-entry block duration, the overlay's content and min-watch gating, the one-overlay-at-a-time rule, and the overlay-permission fallback MUST be unchanged.
- **FR-017**: The Mac's own pause friction, reminder overlay, and re-entry behavior MUST be unchanged; the only desktop addition is the breathing window setting and its snapshot field.
- **FR-018**: All existing automated tests covering app and site delay-then-fire, the re-entry block, the overlay, the snapshot contract, and pause behavior MUST keep passing; none may be deleted or weakened. New automated tests MUST cover the scaled wait for every pause duration, the unchanged 30-second non-pause gates, the setting's default, range, persistence, and snapshot sync, and the breathing window's app and site relapse paths (leave prevents, expiry fires).

### Key Entities

- **Pause confirmation wait**: The seconds the phone's confirmation dialog keeps Confirm locked for a pause request. One second per chosen pause-minute, capped at 30. Only pause requests scale; every other gate keeps 30 seconds.
- **Breathing window**: A whole number of seconds between 1 and 30, default 5, configured on the Mac and synced to the phone. The silent grace the phone gives itself on a relapse before showing the reminder overlay.
- **Relapse**: A detection of the same flagged app or matching Chrome page while an active re-entry block covers that identity. Today it fires the overlay immediately; with this feature it starts a breathing window instead.
- **Re-entry block**: The five-minute period after a completed reminder episode, unchanged by this feature. A relapse is only a relapse while it runs.
- **Snapshot**: The copy of the Mac's settings the phone keeps and works from, including offline. It now also carries the breathing window; older snapshots without it read as 5 seconds.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of test runs, each pause duration on the phone — 5, 10, 15, 20, and 30 minutes — produces a confirmation wait of exactly the matching seconds, and no pause wait ever exceeds 30 seconds.
- **SC-002**: In 100% of test runs, non-pause confirmation gates on the phone, including quit monitoring, keep the full 30-second wait.
- **SC-003**: The breathing window can be viewed and changed on the Mac in under 10 seconds; the stored value is within 1–30 in 100% of runs, persists across restart in 100% of runs, and returns to 5 after a settings reset in 100% of runs.
- **SC-004**: After a breathing-window change on the Mac, the phone enforces the new value from its next successful sync — immediately after a manual refresh and otherwise within the companion's normal refresh interval — in 100% of test runs, including while the Mac is unreachable afterward.
- **SC-005**: In 100% of relapse test runs, leaving the flagged app or the matching page before the window expires results in 0 overlays; staying until expiry results in the overlay followed by the existing relapse flow.
- **SC-006**: In 100% of test runs, a snapshot without the breathing window syncs successfully and the phone uses the 5-second default; no sync ever fails because of the field.
- **SC-007**: 100% of existing automated tests for delay-then-fire, the re-entry block, the overlay, the snapshot contract, and pause behavior pass on both platforms, none deleted or weakened, and new automated tests cover the scaled waits, the unchanged gates, the setting and its sync, and both relapse paths.

## Assumptions

Consequences that follow from the task card:

- The card's phrase "on all relapses" means every relapse on the Android companion, both flagged apps and matching Chrome pages. The breathing window changes only the phone's relapse timing; the Mac's own reminder and re-entry behavior is unchanged (the card's in-scope limits the breathing delay to Android).
- "Capped at 30 seconds" is a safety rule: the Mac's allowed pause durations top out at 30 minutes today, so the cap binds only if that list ever grows.
- The breathing window slots between the relapse detection and the overlay: first the window, then — if it expires — the overlay and the existing flow. It never changes what the overlay shows or what follows it.
- The pause durations offered on the phone continue to come from the Mac's snapshot; the scaling rule works for any positive duration that list may someday hold.

Defaults chosen where the task card is silent. The worker was instructed not to ask questions (`skip`), so these are recorded here for `/speckit.plan` rather than put to the operator:

- **Setting placement and entry**: Settings → Reminder on the Mac, alongside the caption and the confirmation phrase, as a seconds field. Whole seconds only, saved immediately like the caption, refused outside 1–30. The reminder section is where the phone-facing reminder behavior already lives, so the window belongs there.
- **A silent window**: nothing shows on the phone while the window runs. A visible countdown would be a feature of its own and could be a follow-up; silence matches the card, which describes only the overlay being delayed.
- **Snapshot compatibility**: the field follows the pause-behavior precedent — an older Mac's snapshot without the field reads as the default 5 seconds; an older phone still accepts snapshots carrying it; an out-of-range or fractional value clamps to the nearest whole bound within 1–30.
- **Window anchoring**: a window runs from the first relapse observation; continued presence neither restarts nor extends it; a leave cancels it and a return starts a fresh one.
- **Pause interaction**: a running window inherits exactly the pending-fire rules the pause-modes feature set for fires — Pauseable discards, Not-pausable continues — so no new pause semantics are invented.
- **No countdown floor dispute**: the desktop rule uses one second per minute with a 1-second floor for any valid positive duration; the phone mirrors the desktop rule, including the 30-second fallback for unreadable durations.
- The card states no priority for the feature; the user-story priorities (P1 to P3) only rank the stories against each other.

Findings from checking the current product, for planning:

- The phone's confirmation gate is a single dialog (FrictionGate.kt) with a hardcoded 30-second countdown used by both "Pause for N minutes" and "Quit monitoring" from the status screen (StatusActivity.kt). It takes the snapshot but not the action kind, so the scaling change needs the kind or minutes passed in. The phrase check and the countdown-unlock mechanism stay as they are.
- The desktop already implements the reference rule (friction-gate.js, `countdownSecForAction`): pause-monitoring waits one second per minute, capped at 30, floored at 1; every other gate kind returns the 30-second constant. `test/friction-gate.test.js` covers it and must stay green.
- The phone's relapse path today: ConsequenceController.observe() returns fire-now for a relapse (`isRelapse`), MonitorRuntime.fire() then shows the overlay at once; leaving the app or the matching page cancels via onAppLeftForeground()/onSiteLeftForeground(). The breathing window slots between the relapse decision and the fire, with the same leave events as its cancellation. The five-minute block, the one-overlay rule, and the no-permission toast fallback all live in the same modules and stay untouched (ReEntryBlock.kt, MonitorRuntime.kt, ReminderOverlay.kt).
- The snapshot is schemaVersion 1, built by buildSnapshot() in pairing-server.js, read tolerantly by Snapshot.fromJson (SnapshotModels.kt) — missing fields fall back to defaults, the exact pattern this feature needs for the breathing window. `test/pairing-server.test.js` and SnapshotModels-level tests cover the contract and must stay green.
- Desktop reminder settings live in the Reminder section (renderer/sections/reminder.js) and persist through the store's reminder object; the caption and confirmation phrase already save immediately on change, which the new field should match. The snapshot's reminder object already carries caption and minWatchSec to the phone, so the window rides the same path.
- The pause durations the phone offers come from the snapshot's allowed-minutes list (5, 10, 15, 20, 30), and the phone's pause flow (PauseController.kt) is otherwise untouched by this feature.
- Existing automated coverage to keep green: on the phone, DelayThenFireTest, ReEntryBlockTest, ConsequenceWiringTest, PauseModeWiringTest, ReminderSkipGateTest, PauseBehaviorTest; on the desktop, friction-gate.test.js, pause-behavior.test.js, pairing-server.test.js, re-entry-block.test.js, and the reminder overlay tests. New tests are needed for the scaled waits, the setting, the sync field, and both breathing-window relapse paths; the window is timer state like the existing delay-then-fire timers, so it should be testable at the same module boundary.
- Branch layout: the desktop setting and snapshot field land on the feature branch from `master` at `ba0969c` (merging to master); the Android changes land on `android-companion`, which stems from the same master. The snapshot field must be defined identically on both so the branches merge cleanly — the same arrangement the pause-modes feature used.
- The operator's Android phone is connected to the Mac over USB, so on-device verification of the scaled waits and the breathing window is available during UAT.
- `.specify/memory/constitution.md` is an unfilled template, so it adds no project principles to this spec.
- No other open card touches the phone's friction gate, the snapshot contract, or the relapse flow: the pause-modes and reminder-hardening work items are complete on both branches.

## Out of Scope

- Hermes project registration or kanban card creation
- Changing the Mac's pause durations, pause options, or any desktop friction gate delay
- Changing the 5-minute re-entry block duration
- Changing first-detection delay-then-fire on either platform
- Applying the breathing window to the Mac's own reminder overlay or re-entry behavior
- Changing the overlay's media, caption, min-watch gating, or the one-overlay-at-a-time rule
- Showing any countdown or indicator on the phone during the breathing window
- Synchronizing pause state between the Mac and the phone
- Editing the breathing window on the phone; it is Mac-configured only
- Values outside 1–30 seconds, fractional seconds, or a per-app/per-site breathing window
