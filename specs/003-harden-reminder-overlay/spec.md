# Feature Specification: Harden Reminder Overlay (Random Continue Clicks, Moving Button, Lockdown, Beep)

**Feature Branch**: `harden-reminder-overlay` (Mac desktop app; created from `master`)

**Created**: 2026-12-19

**Status**: Draft

**Input**: User description (task card, verbatim):

```text
Goal: Harden the desktop reminder overlay with a randomized Continue button position, a random 1–10 Continue click requirement, a locked full-screen window, and a continuous beep during the overlay.

Done when:
- Each reminder display selects a random required Continue click count in the inclusive range 1–10.
- Clicking Continue fewer than the required number of times does not close the overlay.
- Clicking Continue the required number of times closes the overlay and runs the existing consequence.
- The Continue button position is randomized for each reminder display and moves to a new randomized position after every click, including left/right movement.
- While the reminder overlay is active, Esc, Cmd+W, Cmd+M, window close/minimize controls, and full-screen exit do not dismiss it, hide it, or return the operator to the original window before the required clicks are completed.
- A continuous beep sound plays for the full duration the reminder overlay is active and stops when the overlay closes.
- Existing reminder media, caption, and trigger consequence behavior remain intact.

In scope:
- Desktop reminder overlay randomization for Continue position and click count.
- Locking the overlay full-screen and blocking the listed escape actions until the required clicks complete.
- Continuous beep audio for the overlay lifetime.

Out of scope:
- Hermes project registration or kanban card creation.
- Changing reminder media upload or caption semantics.
- Changing trigger detection or consequences beyond closing the overlay after required clicks.
- Android overlay behavior.

Constraints:
- Target `master` in `/Users/emad/Projects/playground/sirenGuard`.
- Touches the desktop reminder window and its close/continue flow.
- Preserve existing reminder media, caption, and consequence tests.

Context:
- Existing desktop Electron app reminder overlay and trigger consequence flow.

Open decisions:
- What exact position bounds should the Continue button randomize within?
- What beep tone and volume should be used?
```

## Clarifications

### Session 2026-12-19

Recorded in skip mode (no operator questions were asked): each answer below is the recommended option for the question the clarification stage would have asked. All five answers are consistent with the requirements, stories, and assumptions in this spec, so no other spec text changes.

- Q: Where exactly on the overlay may the Continue button land when its position is randomized? → A: Anywhere in the overlay's on-screen area, kept fully visible with a safety margin of about one button size (roughly 48 px) from every screen edge, spanning the full screen width and height so movement can go left, right, up, or down; each new placement always differs from the one it replaced.
- Q: What beep tone and volume should sound while the reminder overlay is up? → A: A short alert-style beep of roughly 800–1000 Hz at a moderate, fixed volume, repeating about once per second for the overlay's whole active period ("continuous" read as a continuously repeating beep); no settings toggle, and the system's volume and mute state are never changed.
- Q: Should the overlay show the operator how many Continue clicks are required or how many remain? → A: Never shown — no count and no progress display; the button simply keeps moving until the overlay closes.
- Q: Beyond the card's listed escape actions, should the lockdown also block every other action that would hide or close Siren Guard's windows, such as the app's own Hide menu command? → A: Yes — the Hide menu command and any other route that hides or closes Siren Guard's windows is blocked under the same rule; force-quitting Siren Guard, logging out, or powering off remain possible and out of scope.
- Q: When should the continuous beep start and stop relative to the overlay's lifetime? → A: It starts the instant the overlay appears, sounds through the countdown and all Continue clicks, and stops the instant the overlay closes.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A reminder takes a random number of Continue clicks (Priority: P1)

When a trigger fires, the reminder overlay appears as it does today: the media and the caption show, the countdown runs, and the Continue button becomes active when the countdown ends. What is new is what the button asks of the operator. Each time the overlay is shown, Siren Guard secretly draws a required number of Continue clicks between 1 and 10, and the overlay closes only after that many clicks on the active button. Clicking fewer times does not close it. The number is drawn fresh for every reminder, is never shown on screen, and cannot be predicted from the previous one. When the operator has clicked the drawn number of times, the overlay closes and the rest of the flow — the consequence, then the Mac locking — continues exactly as it does today.

**Why this priority**: The random click requirement is the heart of the feature. Today one reflexive click dismisses the reminder; this story is what makes the operator actually stop and interact with it.

**Independent Test**: Make a reminder appear (for example with the floating button's Manual Click → Lock). After the countdown, click Continue and keep clicking, counting as you go: the overlay stays open after some clicks and always closes by the tenth. Repeat over several reminders: the number of clicks needed varies rather than sticking to one fixed value.

**Acceptance Scenarios**:

1. **Given** a reminder display, **When** the overlay appears, **Then** Siren Guard has drawn a required Continue click count between 1 and 10, inclusive, which the overlay does not reveal.
2. **Given** the Continue button is active and the operator has clicked it fewer times than the drawn count, **When** they click Continue again, **Then** the overlay stays open and the reminder flow does not advance.
3. **Given** the operator has clicked Continue the drawn number of times, **When** the final click lands, **Then** the overlay closes, the trigger's consequence proceeds as it does today, and the Mac locks afterward, exactly as after today's single click.
4. **Given** one reminder display followed by another, **When** each display appears, **Then** each has drawn its own count, independently, and the second display's count is not predictable from the first.
5. **Given** a display whose drawn count is 1, **When** the operator clicks Continue once after the countdown, **Then** the overlay closes on that single click.
6. **Given** repeated reminder displays across many runs, **When** the drawn counts are collected, **Then** counts from across the whole 1–10 range appear, with no fixed repeating sequence.

---

### User Story 2 - The overlay stays put until the clicks are done (Priority: P1)

While the reminder overlay is up and the required clicks are not yet done, the operator cannot get rid of it by the usual escape routes. Pressing Esc does nothing. Cmd+W does not close it. Cmd+M does not minimize it. There are no working close or minimize controls on it. Exiting full-screen mode does not shrink it or bring back the window the operator was using. Switching apps or Spaces does not leave it behind either — it stays covering the screen in front of what the operator switched to. The overlay stays full-screen and in front of everything until the operator completes the drawn number of Continue clicks; only then does the Mac return to normal, following the existing lock flow.

**Why this priority**: Without this story the click requirement would be pointless — any of these one-key routes would dismiss the reminder faster than clicking. It is the other half of the hardening, and it is independently demonstrable.

**Independent Test**: Make a reminder appear. Before completing the clicks, press Esc, then Cmd+W, then Cmd+M, try any close or minimize control, and try to leave full-screen mode. After each attempt the overlay is still there, still covering the screen, still in front, and the window the operator was using before has not returned.

**Acceptance Scenarios**:

1. **Given** the overlay is active and the drawn clicks are incomplete, **When** the operator presses Esc, **Then** the overlay remains visible, in front, and in focus, and the operator is not returned to their previous window.
2. **Given** the overlay is active and the drawn clicks are incomplete, **When** the operator presses Cmd+W, **Then** the overlay is not closed and nothing about the reminder changes.
3. **Given** the overlay is active and the drawn clicks are incomplete, **When** the operator presses Cmd+M, **Then** the overlay is not minimized or hidden and remains covering the screen.
4. **Given** the overlay is active and the drawn clicks are incomplete, **When** the operator uses the window's close or minimize controls, **Then** the controls have no effect on the overlay.
5. **Given** the overlay is active, full-screen, with the drawn clicks incomplete, **When** the operator tries to exit full-screen mode, **Then** the overlay stays full-screen and in front, and the operator is not returned to their previous window.
6. **Given** the overlay is active with the drawn clicks incomplete, **When** the operator hides the Siren Guard app (for example the app's Hide menu command) or switches apps or Spaces, **Then** the overlay stays visible and in front on every Space and over other apps, and is not hidden short of quitting Siren Guard.
7. **Given** the operator has completed the drawn clicks, **When** the overlay closes, **Then** the Mac behaves as it does today after the reminder: the consequence has run and the screen locks.

---

### User Story 3 - The Continue button moves to a random spot every time (Priority: P2)

The Continue button no longer sits in one predictable place. When it becomes active on a reminder display, it appears somewhere random on the overlay. Every time the operator clicks it without completing the requirement, the button immediately jumps to a new random spot. The spots span the whole overlay — left and right, top and bottom — so the operator must find and aim at the button again for each click; it never sits still long enough for muscle memory, and two spots in a row are never the same. Wherever it lands, the whole button is visible and clickable, and its label, size, and appearance are the same as today's.

**Why this priority**: The movement is what makes each required click a deliberate act. It supports the click requirement rather than standing alone, so it ranks below the count and the lockdown, but the card asks for it explicitly, including left/right movement.

**Independent Test**: Make a reminder appear. After the countdown, note where Continue sits, then click it: it has moved. Click again: it moves again. Over enough placements the button visits both halves of the screen, and it is always fully visible.

**Acceptance Scenarios**:

1. **Given** a reminder display, **When** the Continue button becomes active, **Then** it appears at a randomized position, different from the position it held on the previous reminder display.
2. **Given** a Continue click that does not complete the drawn count, **When** the click lands, **Then** the button immediately moves to a new randomized position, different from the one just clicked.
3. **Given** many button placements across displays and clicks, **When** the positions are collected, **Then** they span the whole overlay area: some left of center, some right of center, some above, some below.
4. **Given** any randomized placement, **When** the button is drawn there, **Then** the entire button is visible and clickable, never cut off by a screen edge.
5. **Given** the button's look, **When** it moves, **Then** its label, size, and appearance are unchanged from today's Continue button.

---

### User Story 4 - A beep sounds the whole time the reminder is up (Priority: P2)

From the moment the reminder overlay appears until the moment it closes, a beep sounds continuously — a steady, repeating beep that starts with the overlay, keeps going through the countdown and through all the Continue clicks, and stops the instant the overlay closes. It is clearly audible at a comfortable, moderate volume; it does not change the system's volume or mute setting; and it lasts exactly as long as the reminder does, however long that is.

**Why this priority**: The beep makes a lingering overlay hard to ignore and reinforces the reminder, but the reminder still enforces its count without it, so it ranks below the count and the lockdown.

**Independent Test**: Make a reminder appear and listen: the beep starts with the overlay and keeps sounding through the countdown and the clicks. Complete the required clicks; the beep stops the moment the overlay closes and does not continue afterward.

**Acceptance Scenarios**:

1. **Given** the reminder overlay just appeared, **When** it becomes active, **Then** the beep starts sounding.
2. **Given** the overlay is active, **When** any moment of its lifetime is checked — during the countdown, between clicks, however long it lasts — **Then** the beep is sounding.
3. **Given** the final required click, **When** the overlay closes, **Then** the beep stops at that moment.
4. **Given** the overlay has closed, **When** the operator listens afterward, **Then** no beep continues into the lock screen or beyond.
5. **Given** the system's audio is muted or no audio output is available, **When** a reminder appears, **Then** the reminder still works — clicks, lockdown, consequence — and the app does not change the system's volume or mute state.

---

### User Story 5 - Everything else about the reminder still works (Priority: P3)

The hardening changes only how the overlay is dismissed and how much attention it demands. The configured media (an image, a video, or the fallback text when no media is set) still displays, the caption still shows under it, and the min-watch countdown still runs with Continue inactive until it ends — with today's rule that a video which ends early unlocks Continue. Whatever triggered the reminder still carries out its consequence as it does today, and the Mac still locks after the overlay closes. The reminder settings, the media upload, and the caption behave exactly as before, and the existing automated tests for all of that keep passing.

**Why this priority**: Nothing here is new behavior; it is the guarantee that the hardening breaks nothing. It matters from the first release, but it is verified by the existing tests and by watching one ordinary reminder, rather than needing its own new flow.

**Independent Test**: Run the existing automated reminder and consequence tests and confirm they pass. Then watch one full reminder end to end: media, caption, countdown, Continue, consequence, lock — all as before, with the overlay just taking more clicks and making noise on the way out.

**Acceptance Scenarios**:

1. **Given** a reminder configured with media and a caption, **When** the overlay appears, **Then** the media displays (image, video, or fallback as configured) with the caption beneath it, as today.
2. **Given** the min-watch countdown is still running, **When** the operator clicks anywhere on the overlay, **Then** nothing counts toward the requirement, and the Continue button appears only when the countdown ends, as today.
3. **Given** a video reminder whose clip ends before the countdown, **When** the clip ends, **Then** the Continue button becomes active early, as today.
4. **Given** any trigger (Idle-timer, App-detection, Website-detection, Extension guard, or the manual button), **When** it fires, **Then** its consequence runs as it does today and the Mac locks after the overlay closes, with no change to detection, delays, or the consequence itself.
5. **Given** the existing automated tests for reminder media, caption, min-watch, and the consequence pipeline, **When** the suite runs, **Then** they pass.

---

### Edge Cases

- What happens when the drawn count is 1? The overlay closes on the first Continue click, as today's single click does. The button still appears at a randomized position first, and the beep still sounds for the overlay's short life.
- What happens when clicks land very quickly, or the operator clicks where the button just was? Every press of the active button counts exactly once; the requirement counts clicks, not their speed. A click where the button used to be hits nothing, because the button has already moved.
- What happens when Esc, Cmd+W, or Cmd+M is pressed repeatedly or held down? Nothing accumulates. There is no key sequence that completes or dismisses the reminder.
- What happens when the operator switches apps or Spaces while the overlay is up? The overlay stays visible and in front on every Space (including other apps' full-screen Spaces) and reclaims focus if another app takes it; the operator cannot reach the desktop or another app behind it. The operator is not returned to their previous window before the clicks complete.
- What happens when the overlay opens over another app's full-screen view? The overlay appears above it, and the lockdown, click requirement, and beep apply unchanged.
- What happens when the reminder lasts a long time (a long video with a high drawn count)? The beep sounds for the whole active period, however long, and the overlay stays up until the last click.
- What happens when the system audio is muted or unavailable? The reminder still works — the count, movement, lockdown, and consequence are unaffected — and the app does not force audio on or change the system volume or mute state.
- What happens when the audio output changes mid-reminder, for example headphones unplugged? The beep continues on the current output; the reminder is otherwise unaffected.
- What happens when the final click closes the overlay? The beep stops immediately, and nothing sounds during the lock screen or afterward.
- What happens when the operator tries to quit Siren Guard or shut down the Mac while the overlay is up? Today's quit friction applies as it does to every quit attempt. If the app actually terminates, the overlay and the beep end with the process. Force-quitting Siren Guard, logging out, or powering off remain possible and are out of scope to block.
- What happens when a second trigger fires while the overlay is up? The existing single-reminder-at-a-time behavior applies; the next reminder display, whenever it happens, draws its own fresh count and position.
- What happens on an existing installation after upgrading? The reminder hardens immediately with no settings change: nothing is stored, so no migration is needed.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: On each reminder display, Siren Guard MUST draw a required Continue click count at random from the inclusive range 1–10. The draw MUST be independent of every other display's draw, and the drawn count MUST NOT be revealed to the operator.
- **FR-002**: The reminder overlay MUST NOT close, hide, or release the Mac until the operator has clicked the active Continue button the drawn number of times.
- **FR-003**: On the click that completes the drawn count, the overlay MUST close, and the reminder flow MUST continue exactly as it does today after a single Continue click: the trigger's consequence proceeds as it already does, and the Mac locks afterward.
- **FR-004**: The Continue button MUST appear at a randomized on-screen position each time it becomes active on a reminder display, and MUST move to a new randomized position immediately after every click that does not complete the drawn count.
- **FR-005**: The randomized positions MUST be able to land anywhere in the overlay's visible area, spanning the full width and height of the screen, so consecutive placements can move left, right, up, or down. Every placement MUST keep the button fully visible and clickable, never cut off by a screen edge, and each new placement MUST differ from the position it replaced. The button's label, size, and appearance MUST be unchanged from today's.
- **FR-006**: For the entire time the overlay is active with the drawn count unmet, the following MUST NOT dismiss the overlay, hide it, or return the operator to the window they were using: the Esc key; Cmd+W; Cmd+M; the window's close and minimize controls; any exit from full-screen mode; and any other action that would hide or close Siren Guard's windows, such as the app's Hide menu command.
- **FR-007**: For its entire active period, the overlay MUST cover the whole screen, remain full-screen, and stay in front of every other window on every workspace, including when the operator switches apps or Spaces or another app is in full-screen.
- **FR-008**: A beep MUST sound continuously for the entire active period of the overlay, from the moment it appears until it closes, and MUST stop at the moment the overlay closes. No beep may continue afterward.
- **FR-009**: The existing reminder content behavior MUST be preserved: the media (image, video, or the no-media fallback) and the caption display as they do today; the Continue button stays inactive during the min-watch countdown and becomes active under today's rules, including the rule that a video which ends early unlocks it; and clicks before the button is active do not count toward the drawn count.
- **FR-010**: The trigger consequence pipeline MUST be unchanged: whichever consequence a trigger carries out (quitting a flagged app, closing a flagged website, the idle redirect, quitting a guarded browser) runs as it does today, at the time it runs today, and the Mac locks after the overlay closes.
- **FR-011**: Every reminder display MUST be completable: an operator who performs the drawn number of Continue clicks always closes the overlay. No display may end in an overlay that cannot be closed.
- **FR-012**: All existing automated tests covering reminder media, caption, and min-watch gating, and the consequence pipeline, MUST keep passing; none may be deleted or weakened. New automated tests MUST cover the drawn count range, the close-only-at-required-clicks rule, the button's per-display and per-click movement including left/right, the beep's start and stop with the overlay's lifetime, and the blocking of every listed escape action.

### Key Entities

- **Required Continue clicks**: A whole number between 1 and 10, drawn at random when a reminder display appears. It belongs to that display alone, is never stored, and is never shown to the operator.
- **Continue button position**: The on-screen placement of the active Continue button. Drawn at random when the button becomes active on a display, and redrawn at random after each click that does not complete the requirement. Always fully on-screen.
- **Overlay active period**: The span from the reminder overlay appearing to its closing after the required clicks. The lockdown and the beep last exactly this long, no more.
- **Beep**: A repeating audible tone that sounds for the overlay's whole active period and stops at its close. It does not alter the system's volume or mute state.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of reminder displays, the required Continue clicks drawn is between 1 and 10 inclusive. Across at least 100 collected displays, every value in the range appears, and the count of one display is not predictable from the counts before it.
- **SC-002**: In 100% of test runs, an overlay whose Continue button has been clicked fewer times than drawn stays open, and an overlay clicked the drawn number of times closes and is followed by today's consequence and lock.
- **SC-003**: In 100% of placements, the Continue button's position is different from its immediately previous position, and across collected placements both the left and the right half of the screen are visited.
- **SC-004**: In 100% of test runs, each listed escape action — Esc, Cmd+W, Cmd+M, the close and minimize controls, full-screen exit — leaves the overlay fully visible and in front until the required clicks are complete.
- **SC-005**: In 100% of test runs, the beep is sounding throughout the overlay's active period and stops at the moment the overlay closes, with no beep continuing afterward.
- **SC-006**: 100% of the existing automated tests for reminder media, caption, min-watch gating, and the consequence pipeline pass, none deleted or weakened. New automated tests cover the drawn count range, the close rule, the button movement including left/right, the beep's lifetime, and every listed escape action.
- **SC-007**: In 100% of test runs, an operator who performs the drawn number of Continue clicks closes the overlay; no run produces an overlay that cannot be closed.

## Assumptions

Consequences that follow from the task card:

- The hardening applies to every desktop reminder display whatever the trigger — Idle-timer, App-detection, Website-detection, Extension guard, and the manual button — because they all show the same overlay.
- Nothing is stored: no new settings, no migration. The click count, the button position, and the beep are fixed behaviors of the overlay itself.
- The Android companion is untouched, per the card.
- The card's phrase "runs the existing consequence" is satisfied by keeping the flow as it is today: the consequence already runs while the overlay is up, and the Mac locks after the overlay closes. Completing the drawn clicks closes the overlay, which lets that flow continue; the consequence is not rescheduled or moved.

Defaults chosen where the task card is silent. The worker was instructed not to ask questions (`skip`), so these are recorded here for `/speckit.plan` rather than put to the operator:

- **Position bounds (the card's first open decision)**: the recommended option was chosen — the button may land anywhere in the overlay's on-screen area, kept fully visible with a safety margin of roughly one button-size (about 48 px) from every screen edge. The range spans the whole screen width and height, so consecutive placements can move left, right, up, or down, and each new placement always differs from the one before. The button keeps today's label ("Continue"), size, and appearance.
- **Beep tone and volume (the card's second open decision)**: the recommended option was chosen — a short, alert-style beep of roughly 800–1000 Hz at a moderate, fixed volume, repeating about once per second. "Continuous" is read as a continuously repeating beep rather than one unbroken tone, which matches the usual meaning and is less grating; either way it lasts the entire active period. The beep offers no settings toggle, does not change the system volume or mute state, and is best-effort: if audio is muted or unavailable, the reminder still works.
- The drawn count is uniform over 1–10, drawn fresh at each display, never displayed, and not configurable. The overlay gives no sign of how many clicks remain; the button simply keeps moving. Revealing the count would defeat the friction; a progress display would be a follow-up if the operator wants one.
- The min-watch gate comes first, as today: Continue stays inactive through the countdown, and only clicks on the active button count. The beep, however, starts when the overlay appears — the whole active period, countdown included.
- The lockdown covers the card's listed actions plus, under the same rule, any action that would hide or close Siren Guard's windows — for example the app's own Hide menu command, which exists today and would otherwise be a one-key bypass. This is the one deliberate extension beyond the card's list; it is flagged here for the operator. Force-quitting Siren Guard, logging out, or powering off the Mac remain possible and out of scope to block; the existing quit friction still applies.
- The beep stops when the overlay closes, and equally ends if the app terminates while the overlay is up.
- The card states no priority for the feature; the user-story priorities (P1 to P3) only rank the stories against each other.

Findings from checking the current product, for planning:

- The reminder overlay is a frameless, transparent, always-on-top window. At planning it used macOS native full-screen (`fullscreen: true`), which puts a window on its own Space and left it behind when switching apps or Spaces; UAT round 2 replaced that with a borderless full-display window on every Space (see the round-2 finding below). It displays media (image or video) and a caption, runs a min-watch countdown (default 10 s), then reveals a single Continue button fixed in the bottom-center footer; one click completes, the window hides, and the lock pipeline continues. The trigger's consequence (app quit, website close, idle redirect, guarded-browser quit) already runs in parallel while the overlay is up; the Mac locks once the overlay completes. (reminder-overlay.js, renderer/reminder/, lock-orchestration.js)
- **UAT round-2 finding (2026-12-20)**: native macOS full-screen created its own Space, so switching apps or Spaces left the overlay behind and let the operator reach the desktop. The overlay is now a borderless, screen-sized window covering the primary display's full frame (menu bar and Dock areas included), at screen-saver level, visible on every Space and above other apps' full-screen windows, and not fullscreenable so native full-screen cannot engage. If another app takes focus, the overlay reclaims activation. Requirements FR-006, FR-007 and US2 AC5/AC6 are unchanged; this makes them hold on Spaces and app switches.
- The overlay window has no close or minimize controls today (frameless), and the application menu has no Close-window role, but it does have a Hide role — see the lockdown assumption above. The listed escape actions are hardened regardless, so none of them, and no route a future surface adds, may dismiss the overlay.
- Existing automated coverage to keep green: test/reminder-overlay-logic.test.js (min-watch gating for video, image, and fallback), test/04-lock-orchestration-pipeline.test.js (mocks the overlay module), and the consequence tests (05-idle-consequence-action, 11-app-consequence-action, website-consequence-action). New tests are needed for the drawn count, the close rule, the movement, the lockdown, and the beep; the beep and the escape-blocking are window/main-process level behaviors, so the plan should keep them testable at a module boundary the way the overlay is mocked today.
- No active `.specs-fire` run exists, and the earlier `reminder-overlay` work item is completed, so no other open card touches the overlay window or its close/continue flow.
- The desktop work lands on branch `harden-reminder-overlay`, created from `master`; this spec lives at `specs/003-harden-reminder-overlay` (sequential numbering; 001 and 002 exist).
- `.specify/memory/constitution.md` is an unfilled template, so it adds no project principles to this spec.

## Out of Scope

- Hermes project registration or kanban card creation
- Changing reminder media upload or caption semantics
- Changing trigger detection, delays, or consequences beyond the overlay closing after the required clicks
- Android overlay behavior
- New settings or toggles: the click-count range, the beep's tone/volume/on-off, and the position bounds are fixed, not operator-configurable
- Showing the operator the required or remaining click count
- Blocking force-quit, logout, or power-off
- Randomizing the media, the caption, the min-watch duration, or anything else about the reminder's content
- Multi-display behavior: the overlay covers the screen it covers today, unchanged
