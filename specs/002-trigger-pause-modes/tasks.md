# Tasks: Trigger Pause Modes (Pauseable / Not pausable)

**Input**: Design documents from `/specs/002-trigger-pause-modes/` (worktree `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/trigger-pause-modes`)

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/trigger-pause-behavior.md, contracts/snapshot-pause-behavior.md, quickstart.md — all present.

**Tests**: Included. FR-019 in spec.md explicitly requires new automated tests for both modes on each of the four Mac triggers and both companion detectors, plus coverage of saving and syncing the pause behavior.

**Organization**: Tasks are grouped by user story (US1 P1, US2 P1, US3 P2, US4 P2, US5 P3, in that order). This feature is delivered as two workstreams (plan.md, "Delivery and merge notes"):

| Workstream | Worktree | Branch |
|------------|----------|--------|
| D — desktop | `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/trigger-pause-modes` | `trigger-pause-modes` |
| C — companion | `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion` | `android-companion` |

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (US1–US5)
- File paths are relative to the worktree being edited. Phases 3, 4, 5 and 7 (US1, US2, US3, US5) edit the **desktop** worktree. Phase 6 (US4) edits the **companion** worktree and starts by mirroring the Mac-side edits onto that branch. README/CHANGELOG (Polish) belong to the desktop workstream.

Field names, option texts, export names and owner kinds are fixed in `contracts/trigger-pause-behavior.md` and `contracts/snapshot-pause-behavior.md`. Do not rename them.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Worktree preparation and recorded test baselines, per quickstart.md

- [X] T001 Prepare the desktop worktree and record its baseline: in `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/trigger-pause-modes` run `bun install`, `cp config.example.js config.js`, then `bun run test` — expect 143 pass, 0 fail (`test/04-lock-orchestration-pipeline.test.js` runs as the script's second command)
- [X] T002 [P] Record the companion-workstream baselines in `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion`: `bun run test` (expect 153 pass, 0 fail) and `cd android && ./gradlew :app:testDebugUnitTest` (expect 36 tests, 0 failures)
- [X] T003 [P] Re-run the dispatch check from the task card: confirm no other open card touches trigger configuration, pause handling, or the snapshot contract (check the `.specs-fire` state; planning on 2026-12-18 found every work item completed with no active run)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The stored field and the dependency-free vocabulary that every user story reads. No user story work can begin until this phase is complete.

**⚠️ CRITICAL**: No user story can be implemented until `pauseBehavior` is stored and `pause-behavior.js` exists.

- [X] T004 Write test/pause-behavior.test.js (new) first and watch it fail: cover the reading rule ("Reading `pauseBehavior` returns `pauseable` only for that exact text. Anything else, including a missing value, reads as `not-pausable`." and "Reading an unrecognized value must not throw, and must not affect other triggers."), `normalizePauseBehavior`, `isStoppedByPause(trigger, pauseActive)`, `pauseBehaviorChanges(beforeTriggers, afterTriggers)`, and the stored defaults in store.js, using the same store stub as test/00-store.test.js
- [X] T005 Create pause-behavior.js at the repository root (next to the other main-process modules): a dependency-free CommonJS module exporting `PAUSEABLE` = `"pauseable"`, `NOT_PAUSABLE` = `"not-pausable"`, `PAUSE_BEHAVIORS` = `["pauseable", "not-pausable"]`, `normalizePauseBehavior(value)`, `isStoppedByPause(trigger, pauseActive)` and `pauseBehaviorChanges(beforeTriggers, afterTriggers)` exactly as fixed in contracts/trigger-pause-behavior.md; nothing in it may throw
- [X] T006 Edit store.js: require `NOT_PAUSABLE` from pause-behavior.js and give every trigger object it builds `pauseBehavior: NOT_PAUSABLE` — the four defaults and every entry built by `migrateTriggersSchema()` ("Every trigger object that `store.js` builds in `migrateTriggersSchema()` carries `pauseBehavior: 'not-pausable'`."); no new accessor and no startup write

**Checkpoint**: test/pause-behavior.test.js green; the Phase 1 baselines still green.

---

## Phase 3: User Story 1 - Set the pause behavior of a trigger (Priority: P1) 🎯 MVP

**Goal**: Each of the four triggers shows a Pause behavior choice in Settings → Triggers, defaults to Not pausable, and saves at once like the delay fields.

**Independent Test**: Open Settings → Triggers and confirm all four triggers show "Not pausable". Switch one trigger to "Pauseable" and confirm the saved indicator appears. Close and reopen Settings and confirm the trigger still shows "Pauseable". No pause needs to be started.

### Tests for User Story 1

- [X] T007 [US1] Extend test/pause-behavior.test.js with the save path (write first, watch it fail): `updateSettings({ triggers })` persists each trigger's `pauseBehavior` merged by id, so the saved value reads back (FR-003; FR-019 "saving")

### Implementation for User Story 1

- [X] T008 [US1] Edit renderer/sections/triggers.js: add one **Pause behavior** select to each of the four trigger rows (Idle-timer, App-detection, Website-detection, Extension guard) with label `Pause behavior`, first option `Not pausable — keeps monitoring while paused` (value `not-pausable`, selected by default) and second option `Pauseable — stops while paused` (value `pauseable`); `persistTriggers()` writes the selected value into that trigger's `pauseBehavior`; `syncFromSettings()` shows a stored `pauseable` as Pauseable and anything else as Not pausable; the select saves on `change` like the delay fields, is available whether the trigger is on or off, and uses the existing `.field` styles — Manual Click → Lock gets no such control, and renderer/settings.css, renderer/settings.js and settings-preload.js do not change

**Checkpoint**: The choice exists for all four triggers, saves at once with the Saved indicator, survives closing and reopening Settings, and defaults to Not pausable after a fresh install or reset.

---

## Phase 4: User Story 2 - Pause only the triggers that are pauseable (Priority: P1)

**Goal**: While a pause is active, a Pauseable trigger stops evaluating and never fires; a Not-pausable trigger evaluates and fires exactly as if there were no pause, with its normal delay and consequence.

**Independent Test**: Set App-detection to Pauseable and Website-detection to Not pausable. Start a pause. Keep a flagged app in front longer than its delay and confirm nothing fires. Then keep a flagged website open longer than its delay and confirm the reminder appears and the usual consequence follows. End the pause and confirm the flagged app now triggers after its delay.

### Tests for User Story 2 (all written first, all failing before implementation)

- [X] T009 [P] [US2] Write test/idle-trigger.test.js (new): both modes for Idle-timer (US2 scenarios 1 and 2), the `onPauseStarted()` handler, and the on/off switch (FR-006)
- [X] T010 [P] [US2] Write test/app-detection-trigger.test.js (new): both modes for App-detection (US2 scenarios 3 and 4), a delay that keeps its original start across a pause (US2 scenario 9, US5 scenario 3), and the pause handler
- [X] T011 [P] [US2] Edit test/website-detection-trigger.test.js: name the behavior in the four existing pause tests ("does not arm while monitoring is paused", "arms after the pause ends when still on the flagged site", "does not arm after the pause when the site was left during it", "starting a pause stops a pending arm and replays the site afterwards") by setting `pauseBehavior: 'pauseable'` — no existing test is deleted — and add new tests covering both modes (US2 scenarios 5, 6, 9 and 10; the same gate covers page-content matches, which reach `onSiteMatch` through the same path, FR-008)
- [X] T012 [P] [US2] Edit test/extension-guard.test.js: name the behavior for the paused half of the existing "disabled or paused guard never triggers" test, and add new tests covering both modes and the grace period rule (US2 scenarios 7 and 8, US5 scenario 4)
- [X] T013 [P] [US2] Edit test/04-lock-orchestration-pipeline.test.js: add tests for `cancel(owner)` — a trigger cannot cancel another trigger's lock, a trigger can cancel its own, and the owner-less `cancel()` used by the floating button still cancels any cancellable flow (FR-009)

### Implementation for User Story 2

- [X] T014 [US2] Edit lock-orchestration.js: `cancel(owner)` returns at once when an owner is given and it differs from `currentTriggerKind`; the rest of the function is unchanged (do this before T015–T018, which pass owners)
- [X] T015 [P] [US2] Edit idle-trigger.js: the paused check in `tick()` becomes `isStoppedByPause(config, isMonitoringPaused())`, both `cancel()` calls pass `owner: 'idle'`, and a new `onPauseStarted()` returns at once unless the trigger is stopped by a pause, then drops its pending state and cancels its own armed lock
- [X] T016 [P] [US2] Edit app-detection-trigger.js: same pattern with `owner: 'app'`; its `onPauseStarted()` also sets `flaggedSinceMs` to `null`
- [X] T017 [P] [US2] Edit website-detection-trigger.js: the paused branch in `onSiteMatch` and the body of `onPauseStarted` run only when the trigger is stopped by a pause; the guard in `onPauseEnded` becomes the trigger-aware check; `cancelArmedState()` passes `owner: 'website'`
- [X] T018 [P] [US2] Edit extension-guard.js: the paused check in `tick()` becomes trigger aware; `disarm()` passes `owner: 'extension-guard'`; new `onPauseStarted()` clears `runningSince` and disarms; `onPauseEnded()` restarts the grace period only when the guard's own mode is Pauseable; both handlers are exported at module level, as `onPauseEnded` is today
- [X] T019 [US2] Edit main.js: `onPauseStarted()` calls `onPauseStarted()` on all four triggers and then `lockOrchestration.cancel({ owner: 'manual' })`; `onPauseEnded()` is unchanged

**Checkpoint**: With per-trigger modes set, a pause stops only the Pauseable triggers; the full suite from Phase 1 stays green plus the new tests.

---

## Phase 5: User Story 3 - Keep the choice across restarts and repeated pauses (Priority: P2)

**Goal**: The choice is stored with the trigger's other settings, survives a restart and a settings reset, and is never rewritten by starting, ending or resuming from a pause.

**Independent Test**: Set a trigger to Pauseable, start a pause, quit and relaunch Siren Guard during the pause, and confirm the trigger still shows Pauseable and does not fire until the pause ends. Start a second pause and confirm the trigger is stopped again.

### Tests for User Story 3

- [X] T020 [US3] Extend test/pause-behavior.test.js (write first): `resetSettings()` returns every trigger to `not-pausable` ("`defaultTriggersArray()` and `defaultExtensionGuardTrigger()` include `pauseBehavior: 'not-pausable'`"), and `startPause()`/`clearPause()` never modify the `triggers` array ("The value changes only through the settings window. Starting, ending or resuming from a pause never writes to `triggers`.") — FR-011, US3 scenarios 1–4

### Implementation for User Story 3

- [X] T021 [US3] Extend test/idle-trigger.test.js and test/app-detection-trigger.test.js with the relaunch-into-running-pause safety net: construct the trigger while `isMonitoringPaused()` is already true, with no `onPauseStarted()` call (as after a relaunch), and assert a Pauseable trigger does not fire at its first poll while a Not-pausable trigger does (US3 scenario 3) — the poll-time checks from T015/T016 are that safety net; no source change is expected beyond what Phase 4 already delivered

**Checkpoint**: The stored value survives save/load, reset and the pause lifecycle; a relaunch into a running pause starts Pauseable triggers stopped and keeps the pause's original end time.

---

## Phase 6: User Story 4 - The Android companion follows the same modes (Priority: P2)

**Goal**: The Mac's snapshot carries both pause behavior fields at `schemaVersion` 1, and the companion enforces the synced mode per detector during a phone pause — App-detection and Website-detection only.

**Independent Test**: On the Mac, set App-detection to Pauseable and Website-detection to Not pausable, then sync the phone. Pause on the phone. Keep a flagged Android app in the foreground longer than its delay and confirm no overlay appears. Open a matching page in Chrome longer than the website delay and confirm the overlay appears, followed by Home and the re-entry block.

All tasks in this phase run in the companion worktree `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion` (branch `android-companion`).

### Mirror the Mac-side change onto this branch

- [X] T022 [US4] Apply the same Mac-side edits from Phases 2–5 to this branch: copy pause-behavior.js byte-identical, and apply the same edits to store.js, lock-orchestration.js, idle-trigger.js, app-detection-trigger.js, website-detection-trigger.js, extension-guard.js, main.js and renderer/sections/triggers.js — store.js, main.js and renderer/sections/triggers.js differ between the branches, so edit this branch's own version at the places listed in plan.md §Design; then run `bun run test` and keep it green
- [X] T023 [US4] Mirror the Mac-side test edits on this branch: copy test/pause-behavior.test.js, test/idle-trigger.test.js and test/app-detection-trigger.test.js byte-identical, and apply the same edits to test/website-detection-trigger.test.js, test/extension-guard.test.js and test/04-lock-orchestration-pipeline.test.js (new tests are added after a test that exists on both branches, so the edits merge without conflict); run `bun run test` — expect all pass with the three new files listed

### Tests for the snapshot and the companion (written first, failing before implementation)

- [X] T024 [P] [US4] Edit test/pairing-server.test.js: `buildSnapshot` carries `appDetectionPauseBehavior` and `websiteDetectionPauseBehavior` with a normalized value — including when the stored value is missing or unrecognized — and `schemaVersion` is still `1` (FR-014)
- [X] T025 [P] [US4] Write android/app/src/test/java/com/sirenguard/companion/snapshot/PauseBehaviorTest.kt (new): the snapshot reading rule — "`fromSnapshot(text)`: NOT_PAUSABLE only for \"not-pausable\"; PAUSEABLE for anything else" (FR-017)
- [X] T026 [P] [US4] Write android/app/src/test/java/com/sirenguard/companion/consequence/PauseModeWiringTest.kt (new): one stopped detector leaves the other detector's delay alone (FR-015)

### Implementation for the snapshot and the companion

- [X] T027 [US4] Edit pairing-server.js: `buildSnapshot()` adds `appDetectionPauseBehavior` and `websiteDetectionPauseBehavior`, each from the matching trigger's `pauseBehavior` normalized through pause-behavior.js ("The Mac sends a normalized value even when the stored value is missing or unrecognized."); `SCHEMA_VERSION` stays `1`
- [X] T028 [US4] Create android/app/src/main/java/com/sirenguard/companion/snapshot/PauseBehavior.kt (new): the enum `PAUSEABLE` / `NOT_PAUSABLE` with `fromSnapshot(text)` per contracts/snapshot-pause-behavior.md
- [X] T029 [US4] Edit android/app/src/main/java/com/sirenguard/companion/snapshot/SnapshotModels.kt: `Snapshot` gains `appDetectionPauseBehavior` and `websiteDetectionPauseBehavior` (both default `PAUSEABLE`), `appStoppedByPause(paused)` and `websiteStoppedByPause(paused)`, and the two fields in `fromJson` and `toJson` ("Both fields are written by `toJson()`, so they survive a companion restart.")
- [X] T030 [US4] Edit android/app/src/main/java/com/sirenguard/companion/detection/MonitorRuntime.kt: `onForegroundPackage` and `onChromeUrl` read the snapshot first and stop only the detector whose mode is Pauseable, dropping only that detector's pending delay; in `onForegroundPackage`, the report that Chrome left the foreground now comes before that stop
- [X] T031 [P] [US4] Update the v1 pairing contract on this branch: add the two optional snapshot fields to specs/001-android-companion/contracts/lan-pairing-http.md and specs/001-android-companion/data-model.md, keeping `schemaVersion` at `1` and matching contracts/snapshot-pause-behavior.md

**Checkpoint**: Both Mac suites and the companion suite are green; the snapshot carries the modes; the phone enforces them per detector.

---

## Phase 7: User Story 5 - Clean transitions when a pause starts, ends, or a mode changes (Priority: P3)

**Goal**: Pause starts, pause ends and mode changes during a pause never disturb a Not-pausable trigger, and a mode change takes effect at once.

**Independent Test**: Set App-detection to Not pausable and put a flagged app in front. Start a pause while the lock is still in its cancel window and confirm the lock is not cancelled. On a later run, with a pause active and a delay running, change App-detection to Pauseable and confirm the delay is discarded and nothing fires until the pause ends.

The cancel-window guarantees come from T013/T014 (owner-checked cancel) and the delay/grace-period rules from T010/T012; this phase adds the mode-change wiring and its tests.

### Tests for User Story 5

- [X] T032 [P] [US5] Extend test/website-detection-trigger.test.js (write first): the mode change during a pause in both directions — changing to Pauseable stops the trigger at once and discards the pending fire; changing to Not pausable lets it evaluate and fire during the rest of the pause (US5 scenarios 5 and 6, FR-012)

### Implementation for User Story 5

- [X] T033 [US5] Edit main.js: add `applyPauseBehaviorChanges(before)` and run it after the save in both the `settings:update` and `settings:reset` handlers — capture the triggers before the save, compute `pauseBehaviorChanges(before, triggers)`, and while a pause is active call the changed trigger's `onPauseStarted()` if it is now Pauseable, or its `onPauseEnded()` if it has one and is now Not pausable; with no pause active the result is ignored (US1 scenario 4)

**Checkpoint**: All five stories' behavior holds together: transitions are clean and the full suites stay green.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, full-suite validation, the additional review the project rules require, and the quickstart hand checks.

- [X] T034 [P] Update README.md in the desktop workstream: the "Pausing monitoring" section describes the per-trigger Pause behavior setting, the Not pausable default, and that a pause stops no trigger until one is set to Pauseable
- [X] T035 [P] Add a CHANGELOG.md entry under "Unreleased" in the desktop workstream stating the new setting, and that a pause stops no trigger until one is set to Pauseable
- [X] T036 Run the full automated suites in both worktrees and record the counts against the baselines from T001/T002: `bun run test` in the desktop worktree (all pass, with test/pause-behavior.test.js, test/idle-trigger.test.js and test/app-detection-trigger.test.js listed), `bun run test` in the companion worktree (all pass, same three new files), and `cd android && ./gradlew :app:testDebugUnitTest` (BUILD SUCCESSFUL, with PauseBehaviorTest and PauseModeWiringTest in the report)
- [X] T037 Give the security-sensitive changes the additional review the project rules ask for (`.specs-fire/standards/constitution.md`): the owner check in lock-orchestration.js `cancel()`, the `settings:update` and `settings:reset` handlers in main.js, and the new snapshot fields in pairing-server.js; confirm settings-preload.js, renderer/settings.js and renderer/settings.css are unchanged, and that no new dependency was added on either platform
- [X] T038 Run the hand checks in specs/002-trigger-pause-modes/quickstart.md: the Mac checks for User Stories 1, 2, 3 and 5 in the desktop worktree, and the companion checks for User Story 4 in the companion worktree — `bun start` uses the real settings file, so keep a copy of config.json first (quickstart §Prerequisites); steps that need a physical phone are marked for the operator

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup — BLOCKS all user stories
- **User Stories (Phases 3–7)**: All depend on Foundational completion
  - US1 (Phase 3) and US2 (Phase 4) can proceed in parallel after Foundational
  - US3 (Phase 5) depends on US1 (the control that saves the value) and US2's poll-time checks (T021 builds on them)
  - US4 (Phase 6) depends on Foundational; its mirror tasks (T022–T023) apply the Phase 2–5 Mac-side edits, so they follow those edits; the snapshot and companion tasks (T024–T031) depend only on the mirrored pause-behavior.js and store.js from T022
  - US5 (Phase 7) depends on US2 (it reuses the pause handlers) and US1 (mode changes arrive through the settings window)
- **Polish (Phase 8)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: After Foundational — no dependencies on other stories
- **User Story 2 (P1)**: After Foundational — independent of US1 in code (its tests stub the store); within the story, T014 before T015–T018, and T015–T018 before T019
- **User Story 3 (P2)**: After US1 and US2
- **User Story 4 (P2)**: After Foundational; mirrors the US1/US2/US3/US5 edits on the companion branch — the two workstreams can otherwise run in parallel because they follow the same contracts
- **User Story 5 (P3)**: After US2 and US1

### Within Each User Story

- Tests are written FIRST and must FAIL before implementation
- T014 (lock pipeline) before the trigger edits that pass owners (T015–T018)
- Trigger modules before the main.js wiring that calls them (T019, T033)
- Story complete and suite green before moving to the next priority

### Parallel Opportunities

- T002 and T003 run in parallel with T001 (different worktrees and checks)
- T009–T013 (five test files), T024–T026 and T032: all tests for a story run in parallel
- T015–T018: four different trigger files, in parallel after T014
- T025/T026 (Kotlin tests) run in parallel with T024 and with the T022/T023 mirror
- T034/T035 (README, CHANGELOG) run in parallel
- The two workstreams run in parallel once Foundational exists (different worktrees, different branches)

---

## Parallel Example: User Story 2

```bash
# Launch all User Story 2 tests together (they must fail first):
Task: "Write test/idle-trigger.test.js (new)"
Task: "Write test/app-detection-trigger.test.js (new)"
Task: "Edit test/website-detection-trigger.test.js"
Task: "Edit test/extension-guard.test.js"
Task: "Edit test/04-lock-orchestration-pipeline.test.js"

# Then, after T014, launch the four trigger edits together:
Task: "Edit idle-trigger.js (owner: 'idle')"
Task: "Edit app-detection-trigger.js (owner: 'app')"
Task: "Edit website-detection-trigger.js (owner: 'website')"
Task: "Edit extension-guard.js (owner: 'extension-guard')"
```

## Parallel Example: User Story 4

```bash
# After the T022/T023 mirror, launch the companion tests together:
Task: "Edit test/pairing-server.test.js (buildSnapshot fields)"
Task: "Write android/.../snapshot/PauseBehaviorTest.kt"
Task: "Write android/.../consequence/PauseModeWiringTest.kt"

# Then the implementations, in order: pairing-server.js → PauseBehavior.kt → SnapshotModels.kt → MonitorRuntime.kt
```

---

## Implementation Strategy

### MVP First (Setup + Foundational + User Story 1)

1. Complete Phase 1: Setup (baselines recorded)
2. Complete Phase 2: Foundational (`pauseBehavior` stored, `pause-behavior.js` exists)
3. Complete Phase 3: User Story 1 (the choice exists in Settings → Triggers, saves at once, persists)
4. **STOP and VALIDATE**: quickstart.md User Story 1 hand checks — all four triggers default to Not pausable, a change saves and survives reopening Settings

### Incremental Delivery

1. Setup + Foundational → foundation ready
2. Add User Story 1 → the control, saved and persistent (MVP)
3. Add User Story 2 → the requested per-trigger pause behavior on the Mac
4. Add User Story 3 → persistence and relaunch guarantees
5. Add User Story 4 → snapshot fields and companion enforcement
6. Add User Story 5 → transition edge cases (mode changes during a pause)
7. Polish → README, CHANGELOG, full suites, additional review, quickstart hand checks

### Parallel Team Strategy

With two developers:

1. Both complete Setup and Foundational together (Foundational lands first on `trigger-pause-modes`)
2. Once Foundational exists:
   - Developer A (desktop worktree): US1 → US2 → US3 → US5 → README/CHANGELOG
   - Developer B (companion worktree): T022–T023 mirror → snapshot and companion tasks (T024–T031)
3. The workstreams share only the contracts in specs/002-trigger-pause-modes/contracts/, so they stay mergeable; the one expected conflict (the `settings:update` handler in main.js) resolves by keeping both the `syncPairingServer()` call and `applyPauseBehaviorChanges(before)`

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] labels map tasks to user stories for traceability
- Conventional Commits on each workstream's own branch; commit after each task or logical group
- No existing test is deleted (FR-019); edits to existing tests only name the behavior where they rely on every trigger being stopped by a pause
- Each user story is independently completable and testable at its checkpoint
- Stop at any checkpoint to validate the story independently
- Avoid: vague tasks, same-file conflicts between parallel tasks, cross-story dependencies that break independence
- No new dependencies on either platform; `schemaVersion` stays `1`; the pause durations, confirmation, "Resume Monitoring Now" and pause indicator wording stay as they are (FR-018)
