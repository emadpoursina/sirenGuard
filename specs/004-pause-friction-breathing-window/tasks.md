# Tasks: Android Pause Friction Scaling and Relapse Breathing Window

**Input**: Design documents from `specs/004-pause-friction-breathing-window/` (plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md)

**Prerequisites**: plan.md (required), spec.md (required) — both present. research.md, data-model.md, contracts/snapshot-breathing-window.md, contracts/companion-pause-wait-and-breathing-window.md, quickstart.md all present and used below.

**Tests**: Included — FR-018 explicitly requires new automated tests (scaled waits, unchanged gates, the setting's default/range/persistence/sync, and both breathing-window relapse paths). Tests are written FIRST in each story and must FAIL before that story's implementation.

**Organization**: Tasks are grouped by user story (spec.md P1→P3: US1 pause scaling, US2 setting+sync, US3 app relapse window, US4 site relapse window, US5 regression) so each story is independently implementable and testable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

Two working trees, one repo. Every task names its tree; relative paths are rooted there.

- **Desktop worktree** (branch `pause-friction-breathing-window`, from `master` `ba0969c`, merges to `master`): `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/pause-friction-breathing-window` — Electron/CommonJS at the root; tests in `test/` run with `bun run test`.
- **Android worktree** (branch `android-companion`): `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion` — Kotlin under `android/`; JVM tests run with `./gradlew test` from `android/`.

The wire field `reminder.breathingWindowSec` is spelled identically on both branches so they merge cleanly back to `master` (research.md decision 9).

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Make both fresh worktrees runnable and pin the green baseline every later task must not break (quickstart.md prerequisites).

- [X] T001 Copy the machine-local `config.js` into the desktop worktree: `cp /Users/emad/Projects/playground/sirenGuard/config.js ./config.js` (gitignored, absent in a fresh worktree; 4 test files fail to import `./config` without it)
- [X] T002 [P] Verify the desktop baseline in the desktop worktree: `bun run test` — expect 224 + 21 pass, 0 fail (quickstart.md verified baseline)
- [X] T003 [P] Verify the Android baseline in the android worktree: `cd /Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion/android && ./gradlew test` — all existing tests green

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented.

None required. This is a surgical brownfield feature: no new dependencies, no migrations, no schema bump (`schemaVersion` stays `1`), no new project structure. Both codebases and test suites are already in place (verified in Phase 1). User story work can begin immediately after Phase 1.

**Checkpoint**: Baselines green on both platforms — user story implementation can now begin.

---

## Phase 3: User Story 1 - The phone's pause confirmation scales with the pause duration (Priority: P1) 🎯 MVP

**Goal**: On the Android companion, a pause of N minutes waits N seconds at the confirmation gate — one wait-second per pause-minute, capped at 30, exactly the desktop `friction-gate.js` rule — while quit monitoring keeps its full 30-second wait (FR-001–FR-004).

**Independent Test**: On the phone, tap Pause and choose 5 minutes: the countdown starts at 5 and Confirm unlocks after 5 seconds. Choose 10, 15, 20, and 30 minutes in turn: each countdown matches the minutes. Tap Quit monitoring: its countdown still starts at 30.

### Tests for User Story 1

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T004 [P] [US1] Create `android/app/src/test/java/com/sirenguard/companion/ui/FrictionGateCountdownTest.kt` (new, pure JVM — no dialog) in the android worktree, pinning the contract table of contracts/companion-pause-wait-and-breathing-window.md §1: 5/10/15/20/30 minutes → 5/10/15/20/30 seconds; any positive minutes above 30 → 30 (cap, FR-002); 0/negative → 30 (fallback, FR-004); the `request(...)` default `countdownSec` stays `COUNTDOWN_SEC` = 30 (FR-003)

### Implementation for User Story 1

- [X] T005 [P] [US1] Add pure `countdownSecForPause(minutes: Int): Int` to `android/app/src/main/java/com/sirenguard/companion/ui/FrictionGate.kt` in the android worktree — positive → `min(COUNTDOWN_SEC, minutes)`, anything not a positive number of minutes → `COUNTDOWN_SEC` (30); mirrors desktop `countdownSecForAction('pause-monitoring')` (FR-001–FR-004)
- [X] T006 [US1] Add `countdownSec: Int = COUNTDOWN_SEC` parameter to `FrictionGate.request(...)` in `android/app/src/main/java/com/sirenguard/companion/ui/FrictionGate.kt`; the countdown TextView and the unlock runnable use it; the confirmation-phrase requirement and exact-match check stay untouched (US1/AC7) (depends T005)
- [X] T007 [US1] In `android/app/src/main/java/com/sirenguard/companion/ui/StatusActivity.kt`, make `showPausePicker()` pass `FrictionGate.countdownSecForPause(minutes)` into `FrictionGate.request(...)`; the quit-monitoring call site stays byte-identical (default 30, US1/AC8) (depends T005, T006)

**Checkpoint**: Phone pause waits scale with the chosen minutes; quit stays at 30; `./gradlew test` green including the new `FrictionGateCountdownTest`.

---

## Phase 4: User Story 2 - The breathing window is set on the Mac and reaches the phone (Priority: P1)

**Goal**: A "Breathing window (seconds)" field in Settings → Reminder on the Mac — whole seconds, default 5, accepted range "1–30 inclusive", immediate save, refuses anything else — carried to the phone inside the nested `reminder` object of the v1 snapshot, and read tolerantly there (FR-005–FR-008).

**Independent Test**: Open Settings → Reminder on the Mac: the field shows 5. Change to 12; it sticks across reopen and app restart. Enter 0 and 45: both refused. Sync the phone: it now carries 12. No relapse is needed to verify the setting.

### Tests for User Story 2

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T008 [P] [US2] Extend `test/00-store.test.js` in the desktop worktree with breathing-window cases (electron-store stays stubbed — never the real config file): `reminder.breathingWindowSec` defaults to 5; a whole 1–30 sets, persists and reads back; `0` / `45` / `2.5` / `'abc'` / `null` are refused keeping the last valid value; `resetSettings()` → 5 (FR-005, FR-006)
- [X] T009 [P] [US2] Extend `test/pairing-server.test.js` in the desktop worktree to pin contracts/snapshot-breathing-window.md: `buildSnapshot()` always includes `reminder.breathingWindowSec` equal to the store value; default 5 when the reminder lacks it; normalized to a whole 1–30 when the injected store value is out of range; `schemaVersion` stays `1` (FR-007)
- [X] T010 [P] [US2] Create `android/app/src/test/java/com/sirenguard/companion/snapshot/ReminderCopyBreathingWindowTest.kt` (new, pure JVM) in the android worktree: the reading-rule table — field absent/`null` → 5; whole 1–30 → as-is; whole below 1 (incl. 0, negatives) → 1; whole above 30 → 30; not a whole number (e.g. `2.5`) → 1 (FR-008, spec edge case); the `ReminderCopy` data-class default is 5; `toJson` includes the field (round-trip)

### Implementation for User Story 2

- [X] T011 [US2] In `store.js` (desktop worktree): `defaultReminder()` gains `breathingWindowSec: 5`; export pure `normalizeBreathingWindowSec(value, fallback)` — whole number 1–30 → `value`, anything else (0, 45, 2.5, `'abc'`, `null`, missing) → `fallback`; `setReminder()` runs it after the merge so an invalid partial keeps the previous valid value and nothing outside 1–30 is ever stored; `resetSettings()` (`store.clear()`) already returns the default 5 (FR-005, FR-006) (depends T008)
- [X] T012 [P] [US2] In `renderer/sections/reminder.js` (desktop worktree): new field below the confirmation phrase — `<input id="reminder-breathing-window" type="number" min="1" max="30" step="1">` labeled "Breathing window (seconds)"; `syncFromSettings` populates it from `settings.reminder.breathingWindowSec`; on `change`, a whole 1–30 → `window.dashboard.updateSettings({ reminder: { breathingWindowSec } })` (immediate save; the shared saved indicator in `renderer/settings.js` already fires), anything else → inline error text, the field reverts to the last valid value, nothing sent (US2/AC2–AC3) (depends T011)
- [X] T013 [US2] In `pairing-server.js` (desktop worktree): `buildSnapshot()` adds `breathingWindowSec` to the nested `reminder` object beside `caption` and `minWatchSec`, normalized through the same store helper so the wire never carries an out-of-range value even from a hand-edited config; `schemaVersion` stays `1`; no route, auth or other field moves (FR-007) (depends T011)
- [X] T014 [P] [US2] In `android/app/src/main/java/com/sirenguard/companion/snapshot/SnapshotModels.kt` (android worktree): `ReminderCopy` gains `breathingWindowSec: Int = 5`, a pure companion reader (`breathingWindowFrom(raw: Double?)`: absent → 5; whole 1–30 → as-is; below 1 or not whole → 1; above 30 → 30 — raw double so org.json cannot truncate a fraction), `fromJson` wiring through it, and `toJson` writes the field so the saved offline snapshot round-trips it across restarts (FR-008, SC-004) (depends T010)

**Checkpoint**: The Mac setting saves/refuses/persists/resets correctly, the snapshot always carries a whole 1–30, the phone reads it tolerantly and persists it; `bun run test` and `./gradlew test` green.

---

## Phase 5: User Story 3 - A flagged-app relapse gets a moment to breathe (Priority: P1)

**Goal**: On a relapse (the same flagged app detected while its active re-entry block covers that identity), the phone silently runs the configured breathing window instead of firing the overlay immediately; leaving the app cancels; staying until expiry fires the overlay and today's relapse flow unchanged (FR-009–FR-015).

**Independent Test**: With the window synced at 10 s: trigger a reminder on a flagged app, skip it, land on Home with the block running. Re-open the app: no overlay at first. Press Home within 10 s: no overlay ever. Re-open and stay: the overlay appears at expiry, skipping goes Home, the block restarts as before.

> **Depends on US2 for the MonitorRuntime call-site wiring only (T014)**: the window mechanism itself (`BreathingWindow` + `ConsequenceController`, default 5) is implementable and JVM-testable without it.

### Tests for User Story 3

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation. The two rewritten assertions below intentionally replace pre-feature contracts FR-009 changes (research.md decision 8) — same scenario, same boundary, new pinned behavior; they must be mentioned in the PR description.**

- [X] T015 [P] [US3] Create `android/app/src/test/java/com/sirenguard/companion/consequence/BreathingWindowTest.kt` (new, pure JVM, injected `nowMs`) in the android worktree, pinning contracts/companion-pause-wait-and-breathing-window.md §2: arm on first relapse observation; continued presence of the same identity neither restarts nor extends (anchor `sinceMs` never moves, FR-013); expiry (`nowMs − sinceMs ≥ windowSec·1000`) fires and resets; a different identity re-arms; `reset()` cancels; expiry is wall-clock, not tick-count
- [X] T016 [P] [US3] Update `android/app/src/test/java/com/sirenguard/companion/consequence/ReEntryBlockTest.kt`: rewrite `relapse on the same identity shows the overlay immediately` to the window contract — the relapse observation returns false (window armed, silent), a later observation past the configured window returns true; the block's own primitives (`isRelapse`/`isBlocked`/expiry) keep their assertions unchanged (FR-009, FR-016)
- [X] T017 [P] [US3] Update `android/app/src/test/java/com/sirenguard/companion/consequence/ConsequenceWiringTest.kt` (app-path additions): an app relapse arms silently then fires at expiry; `onAppLeftForeground` during the window cancels with no overlay and no block restart (FR-010); a relapse observed while the overlay is showing neither arms nor fires (one-overlay rule, FR-016); a Pauseable pause discards a running window vs a Not-pausable one letting it expire (FR-015)

### Implementation for User Story 3

- [X] T018 [US3] Create `android/app/src/main/java/com/sirenguard/companion/consequence/BreathingWindow.kt` (new, android worktree): passive per-identity wall-clock window, `DelayThenFire`-shaped — `onRelapse(identityKey: String, nowMs: Long, windowSec: Int): Boolean` arms at the first observation (never restarts/extends on continued presence), returns true only at expiry (then resets), re-arms on a different identity; `reset()` cancels; pure JVM state, no Android imports (depends T015)
- [X] T019 [US3] Wire the window into `android/app/src/main/java/com/sirenguard/companion/consequence/ConsequenceController.kt`: fields `appBreath`/`siteBreath` beside the two `DelayThenFire` timers; `observe()` gains `breathingWindowSec: Int = 5`; relapse branch — if `block.overlayVisible` → return false (no window arms), else reset that detector's `DelayThenFire` and return `breath.onRelapse(...)` instead of firing immediately (FR-009); non-relapse branch resets that detector's window first; `onAppLeftForeground`/`onSiteLeftForeground`/`resetDelay`/`reset` also reset the windows so the existing cancellation paths carry FR-010 and FR-015; `completeEpisode`, `ReEntryBlock`, the five-minute duration untouched (FR-016) (depends T018)
- [X] T020 [US3] In `android/app/src/main/java/com/sirenguard/companion/detection/MonitorRuntime.kt` (android worktree): both `consequence.observe(...)` call sites pass `snapshot.reminder.breathingWindowSec`; nothing else — `fire()`, the overlay, the Home fallback and the no-permission toast stay as today (depends T014, T019)

**Checkpoint**: App relapses breathe silently; leave prevents, expiry fires with the existing flow; `./gradlew test` green including `BreathingWindowTest`, the updated `ReEntryBlockTest`/`ConsequenceWiringTest`, and untouched `DelayThenFireTest`/`PauseModeWiringTest`/`ReminderSkipGateTest`/`PauseBehaviorTest`.

---

## Phase 6: User Story 4 - A matching-page relapse in Chrome gets the same moment (Priority: P2)

**Goal**: The same breathing window covers matching Chrome pages: tab closed, navigated away, or Chrome left during the window prevents the overlay; still on the matching page at expiry, the overlay and existing relapse flow apply (FR-009, FR-010, FR-012).

**Independent Test**: With the block running for a matching site, re-open the matching page: no overlay at first. Navigate to a different page within the window: no overlay ever. Return and stay: the overlay appears at expiry and the existing flow follows.

> **Depends on US3**: the mechanism is shared (`siteBreath`, wired in T019, and the site call site, wired in T020). This phase pins the site path at the same module boundary.

### Tests for User Story 4

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T021 [US4] Update `android/app/src/test/java/com/sirenguard/companion/consequence/ConsequenceWiringTest.kt`: rewrite `a website relapse during the block fires immediately` to the window contract — the relapse observation (e.g. +500 ms into the block) returns false (silent window armed), a later observation past the configured window returns true — same scenario, same boundary, new pinned behavior (FR-009; research.md decision 8; PR-description note)
- [X] T022 [US4] Add site-path leave-prevents cases to `android/app/src/test/java/com/sirenguard/companion/consequence/ConsequenceWiringTest.kt`: a matching-page relapse arms silently; `onSiteLeftForeground` during the window (tab closed, navigated to a non-matching page, or Chrome left) cancels with no overlay and no block restart (FR-010, US4/AC2–AC4); a return to the matching page during the same block starts a fresh window (FR-013); a first detection with no active block keeps the configured `websiteDelaySec` delay-then-fire (FR-012, US4/AC7) (depends T021)

**Checkpoint**: Both relapse paths — flagged apps and matching Chrome pages — breathe, cancel on leave, and fire at expiry with the existing flow.

---

## Phase 7: User Story 5 - Everything else keeps working (Priority: P3)

**Goal**: Nothing outside the two changes moves: Mac friction/reminder/re-entry untouched, five-minute block, overlay content/min-watch/one-at-a-time, pause behavior, first detections — every existing suite green, none deleted or weakened (FR-016–FR-018).

**Independent Test**: Run the existing automated suites on both platforms and confirm they pass. Then on the phone: start a 5-minute pause (indicator and resume as before); let a flagged app trigger normally (delay, overlay, block as before).

- [X] T023 [P] [US5] Run the full desktop suite in the desktop worktree: `bun run test` — all green, and untouched files verify unchanged Mac behavior: `test/friction-gate.test.js` (the Mac's own rule is the reference, FR-017), `test/pause-behavior.test.js`, `test/re-entry-block.test.js`, `test/reminder-*.test.js`, rest of suite (depends T011–T013)
- [X] T024 [P] [US5] Run the full Android suite in the android worktree: `./gradlew test` — all green, untouched `DelayThenFireTest`, `PauseModeWiringTest`, `ReminderSkipGateTest`, `PauseBehaviorTest`, `HostnameMatchTest` pass, no test deleted or weakened (FR-018, SC-007) (depends T018–T022)

**Checkpoint**: Full suites green on both platforms; US1–US4 checkpoints all hold.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentation and end-to-end validation across both stories' platforms.

- [X] T025 [P] Update `README.md` in the desktop worktree: the reminder-settings section gains the breathing-window field with its range and default (whole seconds, 1–30, default 5), and one line on what the phone does with it (scaled pause wait + relapse breathing window, cross-referencing the setting)
- [X] T026 [P] Update `CHANGELOG.md` in the desktop worktree: unreleased entries — the desktop setting, the snapshot field `reminder.breathingWindowSec`, and the phone-side behavior summary (note the two rewritten relapse assertions for the PR description, research.md decision 8)
- [x] T027 Run the quickstart.md validation end-to-end: the manual Mac-setting walkthrough (§2), scaled pause waits on the phone (§3, via `./gradlew assembleDebug && adb install -r app/build/outputs/apk/debug/app-debug.apk` on the USB-connected phone `R5CT50ZANQZ`), the breathing window on a real relapse — app and Chrome (§4), and the compatibility spot-checks (§5)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately. T002/T003 block nothing but establish the green baseline.
- **Foundational (Phase 2)**: Empty by design — no blocking prerequisites exist for this brownfield feature.
- **User Stories (Phases 3–7)**: Can begin after Phase 1.
  - US1 and US2 are fully independent of each other (different platforms/files) and can run in parallel.
  - US3's core (BreathingWindow + ConsequenceController, default 5) is independent; its call-site wiring (T020) depends on **US2's T014** (`ReminderCopy.breathingWindowSec` must exist to be passed).
  - US4 depends on **US3** (shared mechanism: `siteBreath` in T019, site call site in T020) — it adds only test coverage.
  - US5 depends on all prior stories' implementation.
- **Polish (Phase 8)**: T025/T026 can start once US2's Mac work lands; T027 after US5.

### User Story Dependencies

- **User Story 1 (P1)**: Can start after Setup — no dependencies on any other story (android worktree only, `ui/FrictionGate.kt` + `ui/StatusActivity.kt`).
- **User Story 2 (P1)**: Can start after Setup — independent of US1 (Mac files + the phone's `snapshot/SnapshotModels.kt`).
- **User Story 3 (P1)**: Core independent of US1/US2; full wiring (T020) needs US2's T014. Independently testable either way (controller default 5).
- **User Story 4 (P2)**: Depends on US3's mechanism; pins the site path in tests.
- **User Story 5 (P3)**: Depends on US1–US4 being complete.

### Within Each User Story

- Tests MUST be written and FAIL before implementation (TDD per FR-018's explicit test requirement).
- Pure rule/model first (T005, T011, T014, T018), then wiring (T006–T007, T012–T013, T019–T020), then story-level verification.
- Same-file tasks are sequential (T005→T006; T011→T012/T013; T018→T019; T021→T022).

### Parallel Opportunities

- **Phase 1**: T002 (desktop baseline) and T003 (android baseline) run in parallel.
- **Across stories**: US1 (android `ui/`) and US2 (desktop `store.js`/renderer/pairing + android `snapshot/`) touch disjoint files — the two stories can proceed in parallel throughout.
- **Within US2**: the Mac tasks (T011→T012, T013) and the phone task (T010→T014) are disjoint file sets — parallel tracks.
- **Within US3**: the three test tasks T015/T016/T017 are different files — parallel; T018 follows T015.
- **Within US5**: T023 (desktop suite) and T024 (android suite) run in parallel.
- **Polish**: T025/T026 are different files — parallel.

---

## Parallel Example: User Story 2

```bash
# Mac track (desktop worktree) and phone track (android worktree) together:
Task: "Extend test/00-store.test.js with breathing-window cases"          # T008
Task: "Extend test/pairing-server.test.js snapshot assertions"             # T009
Task: "Create ReminderCopyBreathingWindowTest.kt reading-rule tests"      # T010

# Then implementation, still two parallel tracks:
Task: "store.js default + normalizeBreathingWindowSec"                    # T011
Task: "SnapshotModels.kt ReminderCopy field + reader + round-trip"         # T014
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (config.js copy + both baselines green)
2. Complete Phase 3: User Story 1 (pause scaling — fully independent, one platform)
3. **STOP and VALIDATE**: on the phone, each pause duration's wait matches its minutes; quit still 30
4. Ship if only pause scaling is wanted

### Incremental Delivery

1. Setup → baselines green
2. US1 → pause scaling works on-device (MVP!)
3. US2 → the setting exists on the Mac and reaches the phone's snapshot
4. US3 → app relapses breathe (leave prevents, expiry fires)
5. US4 → site relapses breathe — the feature is now complete on both relapse paths
6. US5 → full regression on both platforms; Polish (README/CHANGELOG) → quickstart UAT on the USB-connected phone

### Parallel Team Strategy

With two implement workers:

1. Both complete Phase 1 together (or either one, once)
2. Developer A: US1 then US3's core (android `ui/` + `consequence/`)
3. Developer B: US2 (Mac files + android `snapshot/`) — hands T014's field to A for T020
4. Either: US4 tests, then US5 + Polish together

---

## Notes

- [P] tasks = different files, no dependencies on incomplete tasks
- [Story] labels map tasks to spec.md user stories for traceability
- Every task's file path is relative to its named worktree (see Path Conventions)
- Two existing assertions are REWRITTEN, never deleted or weakened: `ReEntryBlockTest`'s "relapse on the same identity shows the overlay immediately" (T016) and `ConsequenceWiringTest`'s "a website relapse during the block fires immediately" (T021) — FR-009 deliberately changes the contract they pinned (research.md decision 8); note this in the PR description
- Field constraints are quoted verbatim from data-model.md / contracts in the tasks that enforce them — do not relax them at implementation time
- Verify tests fail before implementing; commit after each task or logical group; stop at any checkpoint to validate the story independently
- `schemaVersion` stays `1`; no new dependencies on either platform

---

## Phase 9: Convergence

- [X] T028 In the android worktree, fix `android/app/src/main/java/com/sirenguard/companion/consequence/BreathingWindow.kt`: resolve `windowSec` once when the window arms and store it alongside `identityKey`/`sinceMs`, then use that stored length for the expiry check until expiry/reset (and on `reset()` clear it), so a mid-window snapshot sync can neither shorten nor lengthen a running window; add `BreathingWindowTest` cases pinning both directions while armed — arm with 10 s then observe with `windowSec=2` must not fire early, arm with 2 s then observe with `windowSec=10` must still fire at the original 2 s — and clarify contracts/companion-pause-wait-and-breathing-window.md §2 if its state table still implies re-reading the parameter per FR-013 / spec edge case "the running window keeps its original length" (contradicts)
