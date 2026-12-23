# Feature Specification: Trigger Pause Modes (Pauseable / Not pausable)

**Feature Branch**: `trigger-pause-modes` (Mac desktop app); the Android companion and the Mac's snapshot change land on `android-companion`

**Created**: 2026-12-18

**Status**: Draft

**Input**: User description (task card, verbatim):

```text
# Add pause-aware and pause-immune trigger modes

## Priority
P2

## Problem
Pausing monitoring currently suspends every trigger uniformly. The operator needs per-trigger control so some triggers stop while paused and others continue monitoring and firing even while a pause is active.

## Expected Result
Each trigger has a pause behavior setting with two modes:

- Pauseable: monitoring stops for that trigger while a pause is active.
- Not pausable (default): that trigger keeps monitoring and can fire even while a pause is active.

The chosen mode persists and is enforced consistently on both the Mac desktop app and the Android companion.

## Acceptance Criteria
- [X] Each trigger exposes a pause behavior choice with two modes: Pauseable and Not pausable.
- [X] All triggers default to Not pausable.
- [X] While a pause is active, a Pauseable trigger does not fire.
- [X] While a pause is active, a Not-pausable trigger still evaluates normally and fires using its normal delay and consequence.
- [X] The selected pause behavior persists across app restart and is respected after pause ends and resumes.
- [X] The pause behavior syncs to the Android companion through the snapshot contract, and the companion enforces the same mode for the triggers it evaluates.
- [X] Existing pause behavior tests pass, and new tests cover both modes on desktop and Android.

## Platform
- [x] macOS desktop app
- [x] Android companion app

## Technical Notes
Applies to the existing triggers (idle-timer, app-detection, website-detection, extension-guard). Desktop work targets `master`; Android work targets the `android-companion` branch/worktree. Verify at planning whether page-content scanning inherits the Website-detection trigger's mode.

## Dependencies
None known; verify at dispatch that no other open card touches trigger configuration, pause handling, or the snapshot contract.
```

## Clarifications

### Session 2026-12-18

- Q: Should switching a trigger from "Not pausable" to "Pauseable" ask for confirmation, the way turning a trigger off does today? → A: Option A. No confirmation in either direction. The choice is saved at once, like changing a trigger's delay.
- Q: When some triggers keep monitoring during a pause, what should the pause message say on the Mac and the phone? → A: Option A. Keep today's messages unchanged on both devices: the pause indicators keep their current wording.
- Q: When the Mac app is too old to send a trigger's pause behavior, how should the phone treat that trigger during a pause? → A: Option A. Treat it as Pauseable: the phone stops that trigger during a pause, as it does today.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Set the pause behavior of a trigger (Priority: P1)

The operator uses Siren Guard on a Mac with four triggers: Idle-timer, App-detection, Website-detection, and Extension guard. In Settings → Triggers, each of these triggers now shows a **Pause behavior** choice with two options: **Pauseable** and **Not pausable**. Every trigger starts as Not pausable. Choosing an option saves it immediately, the same way the trigger's other settings are saved.

**Why this priority**: The choice is the only new control in this feature. The operator cannot get per-trigger control without it, and it can be demonstrated on its own.

**Independent Test**: Open Settings → Triggers and confirm all four triggers show "Not pausable". Switch one trigger to "Pauseable" and confirm the saved indicator appears. Close and reopen Settings and confirm the trigger still shows "Pauseable". No pause needs to be started.

**Acceptance Scenarios**:

1. **Given** a fresh install or a settings reset, **When** the operator views any of the four triggers in Settings → Triggers, **Then** its pause behavior shows "Not pausable".
2. **Given** any trigger, **When** the operator changes its pause behavior in either direction, **Then** the new value is saved without a separate save step, without asking for the confirmation phrase or a countdown, and the saved indicator appears.
3. **Given** the operator views a trigger's pause behavior choice, **When** the choice is displayed, **Then** each option carries a short explanation of what the trigger does while a pause is active.
4. **Given** no pause is active, **When** the operator changes a trigger's pause behavior, **Then** monitoring continues unaffected until a pause is started.
5. **Given** a trigger whose stored pause behavior is not one of the two modes, **When** Siren Guard starts, **Then** the trigger is treated as Not pausable, Siren Guard starts normally, and the other triggers keep working.

---

### User Story 2 - Pause only the triggers that are pauseable (Priority: P1)

The operator has set some triggers to Pauseable and left others Not pausable. They pause monitoring from the menu bar for one of the usual durations, behind the usual confirmation. During the pause, Pauseable triggers stop: they do not evaluate and never fire. Not-pausable triggers keep monitoring exactly as if there were no pause. When a Not-pausable trigger's condition is met, the reminder appears after its normal delay and its normal consequence follows. When the pause ends, Pauseable triggers resume.

**Why this priority**: This is the requested behavior. It replaces the single all-or-nothing pause with per-trigger control.

**Independent Test**: Set App-detection to Pauseable and Website-detection to Not pausable. Start a pause. Keep a flagged app in front longer than its delay and confirm nothing fires. Then keep a flagged website open longer than its delay and confirm the reminder appears and the usual consequence follows. End the pause and confirm the flagged app now triggers after its delay.

**Acceptance Scenarios**:

1. **Given** a pause is active and the Idle-timer trigger is set to Pauseable, **When** the Mac stays idle longer than the idle threshold, **Then** no reminder or lock starts.
2. **Given** a pause is active and the Idle-timer trigger is set to Not pausable, **When** the Mac stays idle longer than the idle threshold, **Then** the reminder and lock start as they do when no pause is active.
3. **Given** a pause is active and the App-detection trigger is set to Pauseable, **When** a flagged app stays in front longer than its delay, **Then** nothing fires.
4. **Given** a pause is active and the App-detection trigger is set to Not pausable, **When** a flagged app stays in front longer than its delay, **Then** the reminder appears after the normal delay and the normal consequence follows.
5. **Given** a pause is active and the Website-detection trigger is set to Pauseable, **When** a flagged website stays open longer than its delay, **Then** nothing fires. The same holds for a page that matches by its content.
6. **Given** a pause is active and the Website-detection trigger is set to Not pausable, **When** a flagged website stays open longer than its delay, **Then** the reminder appears after the normal delay and the normal consequence follows. The same holds for a page that matches by its content.
7. **Given** a pause is active and the Extension guard is set to Pauseable, **When** a guarded browser runs without the extension checking in, **Then** the browser is not quit.
8. **Given** a pause is active and the Extension guard is set to Not pausable, **When** a guarded browser runs without the extension checking in for longer than its grace period, **Then** the browser is quit as it is when no pause is active.
9. **Given** a pause ends, **When** a Pauseable trigger's condition is still met, **Then** the trigger resumes and fires after its normal delay. A flagged website that stayed open counts as still met, and the Extension guard starts with a fresh grace period.
10. **Given** a Pauseable trigger whose condition stopped being met during the pause, **When** the pause ends, **Then** the trigger does not fire for that earlier match.
11. **Given** a trigger that is turned off, **When** a pause starts or ends, **Then** the trigger stays off, whatever its pause behavior.

---

### User Story 3 - Keep the choice across restarts and repeated pauses (Priority: P2)

The operator sets a trigger to Pauseable once. From then on the choice is part of the trigger's saved settings. It is still there after Siren Guard is quit and relaunched, and every later pause stops that trigger again. If Siren Guard is relaunched while a pause is still running, the pause keeps its original end time and the Pauseable trigger stays stopped until the pause ends.

**Why this priority**: Without persistence the operator would have to re-enter the choice after every restart. It matters as soon as the choice exists, but it is not needed to demonstrate the behavior once.

**Independent Test**: Set a trigger to Pauseable, start a pause, quit and relaunch Siren Guard during the pause, and confirm the trigger still shows Pauseable and does not fire until the pause ends. Start a second pause and confirm the trigger is stopped again.

**Acceptance Scenarios**:

1. **Given** a trigger set to Pauseable, **When** the operator quits and relaunches Siren Guard, **Then** the trigger still shows Pauseable and a new pause stops it.
2. **Given** a trigger set to Pauseable, **When** one pause ends and a later pause starts, **Then** the trigger is stopped again during the later pause.
3. **Given** a pause is active, **When** Siren Guard is quit and relaunched before the pause ends, **Then** the pause keeps its original end time and every Pauseable trigger stays stopped until then.
4. **Given** one or more triggers set to Pauseable, **When** the operator resets settings, **Then** every trigger returns to Not pausable.

---

### User Story 4 - The Android companion follows the same modes (Priority: P2)

The operator pauses monitoring on the phone, as today, behind the confirmation phrase and countdown. The phone knows each trigger's pause behavior from its last sync with the Mac. During the phone's pause, a Pauseable trigger does not fire on the phone. A Not-pausable trigger keeps detecting and fires with its normal delay and consequence: the reminder overlay, then Home, then the five-minute re-entry block.

**Why this priority**: The Mac and the phone must enforce the same rule. The phone depends on the choice existing on the Mac, so it comes after the Mac stories.

**Independent Test**: On the Mac, set App-detection to Pauseable and Website-detection to Not pausable, then sync the phone. Pause on the phone. Keep a flagged Android app in the foreground longer than its delay and confirm no overlay appears. Open a matching page in Chrome longer than the website delay and confirm the overlay appears, followed by Home and the re-entry block.

**Acceptance Scenarios**:

1. **Given** the Mac has App-detection set to Pauseable and Website-detection set to Not pausable, **When** the phone completes a sync, **Then** the phone uses those two modes.
2. **Given** a pause is active on the phone and App-detection is Pauseable, **When** a flagged Android app stays in the foreground longer than its delay, **Then** no overlay appears.
3. **Given** a pause is active on the phone and Website-detection is Not pausable, **When** a matching Chrome page stays open longer than the website delay, **Then** the overlay appears after the normal delay, followed by Home and the five-minute re-entry block. Opening the matching page again during the block shows the overlay immediately, as when no pause is active.
4. **Given** a Pauseable trigger whose condition is still met, **When** the phone's pause ends, **Then** the trigger resumes and fires after its normal delay.
5. **Given** the operator changes a trigger's pause behavior on the Mac, **When** the phone's next sync succeeds, **Then** the phone enforces the new pause behavior. This also holds while a pause is active on the phone.
6. **Given** the phone cannot reach the Mac, **When** monitoring keeps running, **Then** the phone keeps enforcing the pause behavior from its last successful sync.
7. **Given** a Mac app that does not send pause behavior, **When** the phone syncs, **Then** the sync succeeds and every trigger the phone evaluates stops during a phone pause, as it did before this feature.
8. **Given** a phone app that does not know about pause behavior, **When** it syncs from a Mac app that sends it, **Then** the sync succeeds and the phone keeps its previous pause behavior.
9. **Given** a pause that is active on the Mac only, **When** a trigger's condition is met on the phone, **Then** the phone behaves as it does when no pause is active. The reverse also holds: a pause on the phone has no effect on the Mac.

---

### User Story 5 - Clean transitions when a pause starts, ends, or a mode changes (Priority: P3)

A pause that starts or ends in the middle of things must not disturb a Not-pausable trigger. If a Not-pausable trigger has already started a reminder or lock, starting a pause does not cancel it. If one of its delays is running when a pause ends, the delay is not restarted. Changing a trigger's pause behavior while a pause is active takes effect at once.

**Why this priority**: These situations are uncommon, but handling them wrongly would let a pause cancel a lock the operator deliberately made immune, or give extra time to a Not-pausable trigger. The main behavior works without them.

**Independent Test**: Set App-detection to Not pausable and put a flagged app in front. Start a pause while the lock is still in its cancel window and confirm the lock is not cancelled. On a later run, with a pause active and a delay running, change App-detection to Pauseable and confirm the delay is discarded and nothing fires until the pause ends.

**Acceptance Scenarios**:

1. **Given** a Not-pausable trigger has started a reminder or lock, including one still in its cancel window, **When** the operator starts a pause, **Then** that reminder or lock continues and is not cancelled.
2. **Given** a Pauseable trigger has started a lock that is still in its cancel window, **When** the operator starts a pause, **Then** that lock is cancelled, as it is today.
3. **Given** a Not-pausable trigger's delay is running when a pause ends, **When** the delay elapses, **Then** the trigger fires once, at the time originally expected.
4. **Given** the Extension guard is set to Not pausable, **When** a pause ends, **Then** its grace period is not restarted.
5. **Given** a pause is active, **When** the operator changes a trigger from Not pausable to Pauseable, **Then** the trigger stops at once, any pending fire is discarded, and it resumes when the pause ends.
6. **Given** a pause is active, **When** the operator changes a trigger from Pauseable to Not pausable, **Then** the trigger starts evaluating at once and can fire during the rest of the pause.

---

### Edge Cases

- What happens when a pause starts while every enabled trigger is Not pausable? Monitoring is unaffected. The pause still counts down, the menu bar still shows the remaining time, and "Resume Monitoring Now" still works.
- What happens when an existing installation is upgraded? No trigger has a stored pause behavior, so every trigger behaves as Not pausable. Until the operator sets a trigger to Pauseable, a pause no longer stops that trigger.
- How does the system handle a stored pause behavior it does not recognize, for example one written by hand or by a newer version? The trigger is treated as Not pausable. Siren Guard starts normally and the other triggers keep working.
- What happens when a Pauseable trigger is turned off and on again during a pause? It stays stopped until the pause ends.
- What happens when the Website-detection trigger is Not pausable during a pause? Website reports are evaluated live. The rule that remembers a flagged website opened during a pause and triggers again when the pause ends must not also run for it.
- What happens when page-content scanning is on and the Website-detection trigger is Pauseable? Pages that match by content are ignored during the pause, the same as address matches.
- What happens when a Pauseable trigger and a Not-pausable trigger both meet their conditions during a pause? Only the Not-pausable trigger can fire. There is still at most one reminder or lock at a time.
- What happens when the Idle-timer trigger is Not pausable and the operator is idle past the threshold during a pause? It fires. The operator chose this, and can set the trigger to Pauseable to stop it.
- What happens to the Extension guard when it is Not pausable during a pause? Extension check-ins keep being recorded, so a protected browser is not quit by mistake.
- What happens on the phone when a pause starts while a fire is pending? A pending fire for a Pauseable trigger is discarded. A pending fire for a Not-pausable trigger continues.
- What happens on the phone when all triggers are Not pausable and the operator pauses? Detection is unaffected and the status screen still shows the pause.
- What is the difference between a trigger with no stored pause behavior on the Mac and settings that carry no pause behavior at all on the phone? They are different cases. On the Mac the operator has not chosen yet, so the trigger gets the default, Not pausable. On the phone the Mac app is too old to send the choice, so the phone keeps the behavior it had before this feature (see User Story 4, scenario 7).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Each of the four Mac triggers (Idle-timer, App-detection, Website-detection, Extension guard) MUST have a pause behavior with exactly two modes: Pauseable and Not pausable.
- **FR-002**: Every trigger MUST default to Not pausable. This applies on a fresh install, after a settings reset, and to any existing trigger that has no stored pause behavior.
- **FR-003**: Settings → Triggers MUST show the pause behavior of each trigger as a choice between the two modes. A change MUST be saved immediately, without a separate save step and without restarting the app. A change in either direction MUST NOT ask for the confirmation phrase or a countdown.
- **FR-004**: While a pause is active, an enabled Pauseable trigger MUST NOT fire. It MUST stop evaluating, and any pending detection that has not yet fired MUST be discarded.
- **FR-005**: While a pause is active, an enabled Not-pausable trigger MUST keep evaluating. When its condition is met, it MUST fire with the same delay, reminder, and consequence as when no pause is active.
- **FR-006**: A trigger that is turned off MUST NOT fire, whatever its pause behavior and whether or not a pause is active. The on/off switch takes precedence over the pause behavior.
- **FR-007**: For a Pauseable trigger, starting a pause, being in a pause, and ending a pause MUST behave as pausing does today for every trigger. This includes triggering again after the pause for a flagged website that is still open, and giving the Extension guard a fresh grace period after the pause.
- **FR-008**: Page-content scanning MUST follow the pause behavior of the Website-detection trigger.
- **FR-009**: Starting a pause MUST NOT cancel or interrupt a reminder or lock that a Not-pausable trigger has already started. This includes a lock that is still in its cancel window.
- **FR-010**: Ending a pause MUST NOT reset or restart a Not-pausable trigger's detection that is in progress. A running delay MUST keep its original start, and the Extension guard's grace period MUST NOT be restarted.
- **FR-011**: The selected pause behavior MUST be stored with the trigger's other settings. It MUST survive an app restart and MUST NOT be changed by starting, ending, or resuming from a pause.
- **FR-012**: A change to a trigger's pause behavior MUST take effect immediately, including during an active pause. Changing to Pauseable MUST stop the trigger at once. Changing to Not pausable MUST let it evaluate at once.
- **FR-013**: An unrecognized stored pause behavior MUST be treated as Not pausable. It MUST NOT stop the app from starting or stop other triggers from working.
- **FR-014**: The settings the Mac sends to the Android companion MUST include the pause behavior of every trigger the companion evaluates, which are App-detection and Website-detection. Each mode MUST mean the same thing on the Mac and on the phone.
- **FR-015**: The companion MUST enforce the pause behavior from its latest successful sync while a pause is active on the phone. A Pauseable trigger MUST NOT fire, and its pending detection MUST be discarded. A Not-pausable trigger MUST fire with its normal delay and consequence.
- **FR-016**: The companion MUST apply a newly synced pause behavior immediately, including during an active pause on the phone. It MUST keep enforcing the last synced pause behavior when the Mac cannot be reached.
- **FR-017**: An updated companion MUST accept, without showing an error, settings that do not include pause behavior. These come from a Mac app without this feature. In that case the companion MUST treat every trigger it evaluates as Pauseable. A companion without this feature MUST still accept settings that include pause behavior.
- **FR-018**: The pause itself MUST be unchanged: the durations (5, 10, 15, 20, or 30 minutes), the confirmation, "Resume Monitoring Now", the end time kept across restarts, and the wording of the pause indicators on the Mac and on the phone. A pause started on the Mac MUST apply only on the Mac, and a pause started on the phone MUST apply only on the phone.
- **FR-019**: Existing pause tests MUST pass. They MAY be updated only to name a trigger's pause behavior where they rely on every trigger being stopped by a pause, and none MAY be deleted. New automated tests MUST cover both modes for each of the four Mac triggers and for both triggers the companion evaluates, and MUST cover saving and syncing the pause behavior.

### Key Entities

- **Pause behavior**: A setting that belongs to one trigger and has two modes, Pauseable and Not pausable. Its default is Not pausable. It is saved with the trigger and, for App-detection and Website-detection, sent to the companion.
- **Trigger**: A monitoring rule with an on/off switch, a delay, and its own list of things to watch. The Mac has Idle-timer, App-detection, Website-detection, and Extension guard. The phone evaluates App-detection and Website-detection.
- **Pause window**: A period during which a pause is active on one device. It starts with a chosen duration of 5 to 30 minutes, can be ended early, and is unchanged by this feature.
- **Snapshot**: The copy of the Mac's settings that the companion keeps and works from, including when the Mac is unreachable. It now also carries the pause behavior of App-detection and Website-detection.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With every trigger left at its default, starting a pause changes nothing. In 100% of test runs, each enabled trigger fires during the pause at the same time and with the same consequence as when no pause is active.
- **SC-002**: With a trigger set to Pauseable, it fires in 0% of test runs while a pause is active. After the pause ends, it fires within one monitoring check plus its normal delay whenever its condition is still met.
- **SC-003**: With a trigger set to Not pausable, the time from the condition being met to the reminder appearing is the same during a pause as when no pause is active, in 100% of test runs, on the Mac and on the phone.
- **SC-004**: The chosen pause behavior is still in effect after an app restart, after a pause ends, and after a later pause starts, in 100% of test runs. On the phone it is still in effect after the companion restarts and while the Mac is unreachable.
- **SC-005**: After the operator changes a trigger's pause behavior on the Mac, the phone enforces the new behavior from its next successful sync. That is immediately after a manual refresh, and otherwise within the companion's normal refresh interval.
- **SC-006**: 100% of existing pause tests pass, and both modes are covered by automated tests for each of the four Mac triggers and both triggers the companion evaluates.
- **SC-007**: An operator can change the pause behavior of any trigger in under 10 seconds from Settings → Triggers.

## Assumptions

Consequences of "Not pausable by default", which follow from the task card:

- After upgrading, every trigger on an existing installation behaves as Not pausable. A pause stops no trigger until the operator sets one to Pauseable.
- The Manual Click → Lock button is not one of the four triggers and is unchanged. It still works during a pause, and starting a pause still cancels a manual lock that is in its cancel window, as it does today.

Defaults chosen where the task card is silent. Those marked *(confirmed in clarify)* were confirmed by the operator on 2026-12-18; the others remain defaults:

- The feature's own priority is P2, as the task card states. The priorities on the user stories (P1 to P3) only rank the stories against each other.
- Changing the pause behavior is an ordinary settings change. It does not ask for the confirmation phrase or a countdown. Starting a pause stays behind the existing confirmation. *(confirmed in clarify)*
- The pause indicators keep their current wording: "Monitoring paused — resumes in N min" in the menu bar and "Paused — N min left" on the phone. They describe the pause window, not which triggers are still running. Settings → Triggers shows each trigger's mode. Listing the triggers that keep running in the indicator is a possible follow-up. *(confirmed in clarify)*
- Each option of the pause behavior choice shows a short explanation, for example "Stops while paused" and "Keeps monitoring while paused".
- The pause behavior is a property of a trigger, not of a single flagged app or website.
- A pause is not synchronized between the Mac and the phone. Each device's own pause is governed by the pause behavior of each trigger.
- Idle-timer and Extension guard do not exist on the phone. Their pause behavior applies on the Mac only.
- When the phone receives settings with no pause behavior, every trigger it evaluates is treated as Pauseable. Before this feature a pause stopped every trigger, so this keeps the phone behaving as before and keeps it consistent with an older Mac app. It applies only until an updated Mac app sends the pause behavior. *(confirmed in clarify)*

Findings from checking the current product, for planning:

- Page-content scanning follows the Website-detection trigger. A page that matches by content reaches the app through the same path as a website address match, and scanning is already tied to the Website-detection trigger's on/off switch. No separate control is needed.
- The Mac desktop work lands on branch `trigger-pause-modes`, which is based on `master`. The Android companion and the Mac's pairing service that produces the snapshot exist only on branch `android-companion`. The companion half of this feature, including the change to what the Mac sends, lands there. The two branches have diverged, so the stored pause behavior must be defined the same way on both for them to merge cleanly.
- No other open card touches trigger configuration, pause handling, or the snapshot contract. Every work item in the project's `.specs-fire` state is completed with no active run, and the only other Spec Kit feature, `001-android-companion`, is complete.
- `.specify/memory/constitution.md` is an unfilled template, so it adds no project principles to this spec.

## Out of Scope

- Changing the pause durations, the pause confirmation, or "Resume Monitoring Now"
- Synchronizing pause state between the Mac and the phone
- Editing the pause behavior, or any list, on the phone
- A pause behavior for a single flagged app or website
- More than two pause modes, for example "pausable for a limited time"
- New triggers, and any change to Manual Click → Lock
- Idle-timer and Extension guard on the phone
- Rewording the pause indicators
