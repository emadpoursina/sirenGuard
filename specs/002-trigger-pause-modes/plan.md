# Implementation Plan: Trigger Pause Modes (Pauseable / Not pausable)

**Branch**: `trigger-pause-modes` for the Mac app, `android-companion` for the companion and the Mac's snapshot sender | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-trigger-pause-modes/spec.md`

## Summary

Today a pause stops every trigger, because four trigger modules and the lock pipeline all ask one global question, `isMonitoringPaused()`. This feature gives each of the four Mac triggers a stored `pauseBehavior` of `pauseable` or `not-pausable`, defaulting to `not-pausable`. Each trigger then asks a trigger-aware question instead: am I stopped by a pause right now? A Pauseable trigger stops and drops its pending detection when a pause starts. A Not-pausable trigger runs through the pause unchanged.

Three pieces make that safe:

- A new dependency-free module, `pause-behavior.js`, defines the two values and the rule. The same file lands on both branches, so both store the setting the same way.
- `lockOrchestration.cancel()` gains an optional owner. A trigger can then cancel only a lock it armed, so starting a pause can never drop a lock that a Not-pausable trigger started.
- The Mac's snapshot for the Android companion gains two optional fields and keeps `schemaVersion` 1. The companion reads them on every detection event and stops only the detector whose mode is Pauseable.

The work is delivered in two workstreams, one per branch. Both make the same Mac-side change. The `android-companion` workstream also changes what the Mac sends and how the phone enforces it.

## Design

The rules behind each change are in [research.md](./research.md) and the data shapes are in [data-model.md](./data-model.md). This section lists what changes where, so that `tasks.md` can be written from it.

### Mac app: shared vocabulary (both workstreams)

| File | Change |
|------|--------|
| `pause-behavior.js` (new) | Exports `PAUSEABLE`, `NOT_PAUSABLE`, `PAUSE_BEHAVIORS`, `normalizePauseBehavior`, `isStoppedByPause(trigger, pauseActive)` and `pauseBehaviorChanges(before, after)`. No dependencies. See [contracts/trigger-pause-behavior.md](./contracts/trigger-pause-behavior.md). |
| `store.js` | Requires `NOT_PAUSABLE` from the new module. Every trigger object it builds gets `pauseBehavior: NOT_PAUSABLE`: the four defaults and the entries built by `migrateTriggersSchema()`. No new accessor and no startup write. |

### Mac app: runtime (both workstreams)

| File | Change |
|------|--------|
| `lock-orchestration.js` | `cancel(owner)` returns at once when an owner is given and it differs from `currentTriggerKind`. The rest of the function is unchanged. |
| `idle-trigger.js` | The paused check in `tick()` becomes `isStoppedByPause(config, isMonitoringPaused())`. Both calls to `cancel()` pass `owner: 'idle'`. New `onPauseStarted()`. |
| `app-detection-trigger.js` | Same pattern with `owner: 'app'`. Its `onPauseStarted()` also sets `flaggedSinceMs` to `null`. |
| `website-detection-trigger.js` | The paused branch in `onSiteMatch` and the body of `onPauseStarted` run only when the trigger is stopped by a pause. The guard in `onPauseEnded` becomes the trigger-aware check. `cancelArmedState()` passes `owner: 'website'`. |
| `extension-guard.js` | The paused check in `tick()` becomes trigger aware. `disarm()` passes `owner: 'extension-guard'`. New `onPauseStarted()`, which clears `runningSince` and disarms. `onPauseEnded()` restarts the grace period only when the guard's own mode is Pauseable. Both handlers are exported at module level, as `onPauseEnded` is today. |
| `main.js` | `onPauseStarted()` calls `onPauseStarted()` on all four triggers and then `lockOrchestration.cancel({ owner: 'manual' })`. `onPauseEnded()` is unchanged. A new `applyPauseBehaviorChanges(before)` runs after the save in the `settings:update` and `settings:reset` handlers. |

How `main.js` reacts to a save:

```text
before = triggers before the save
save
changes = pauseBehaviorChanges(before, triggers after the save)
if a pause is active, for each change:
  now Pauseable     → that trigger's onPauseStarted()
  now Not pausable  → that trigger's onPauseEnded() if it has one
```

### Mac app: settings window (both workstreams)

| File | Change |
|------|--------|
| `renderer/sections/triggers.js` | One `Pause behavior` select in each of the four trigger rows. `persistTriggers()` writes the selected value into that trigger's `pauseBehavior`. `syncFromSettings()` shows a stored `pauseable` as Pauseable and anything else as Not pausable. Each select saves on `change`, like the delay fields. |

`renderer/settings.css`, `renderer/settings.js` and `settings-preload.js` do not change.

### Tests: Mac app (both workstreams)

| File | Change |
|------|--------|
| `test/pause-behavior.test.js` (new) | The reading rule, `isStoppedByPause`, `pauseBehaviorChanges`, and the stored defaults in `store.js`. It uses the same store stub as `test/00-store.test.js`. |
| `test/idle-trigger.test.js` (new) | Both modes for Idle-timer, the pause handler, and the on/off switch. |
| `test/app-detection-trigger.test.js` (new) | Both modes for App-detection, a delay that keeps its start across a pause, and the pause handler. |
| `test/website-detection-trigger.test.js` | Four existing pause tests name the behavior by setting `pauseBehavior: 'pauseable'`. New tests cover both modes and the mode change during a pause. |
| `test/extension-guard.test.js` | The existing "disabled or paused" test names the behavior for its paused half. New tests cover both modes and the grace period rule. |
| `test/04-lock-orchestration-pipeline.test.js` | New tests for `cancel(owner)`: a trigger cannot cancel another trigger's lock, and can cancel its own. |

No existing test is deleted. In the three existing test files, new tests are added after a test that exists on both branches, and the edits to existing tests are the same on both branches. Those edits therefore merge without a conflict.

### Companion workstream only (branch `android-companion`)

| File | Change |
|------|--------|
| `pairing-server.js` | `buildSnapshot()` adds `appDetectionPauseBehavior` and `websiteDetectionPauseBehavior`, normalized through `pause-behavior.js`. `SCHEMA_VERSION` stays `1`. |
| `test/pairing-server.test.js` | `buildSnapshot` is checked for the two fields, including a missing or unrecognized stored value. |
| `android/app/src/main/java/com/sirenguard/companion/snapshot/PauseBehavior.kt` (new) | The enum and `fromSnapshot(text)`. |
| `android/app/src/main/java/com/sirenguard/companion/snapshot/SnapshotModels.kt` | `Snapshot` gains the two fields, `appStoppedByPause(paused)`, `websiteStoppedByPause(paused)`, and the two fields in `fromJson` and `toJson`. |
| `android/app/src/main/java/com/sirenguard/companion/detection/MonitorRuntime.kt` | `onForegroundPackage` and `onChromeUrl` read the snapshot first and stop only a detector that is stopped by the pause. In `onForegroundPackage`, the report that Chrome left the foreground now comes before that stop. |
| `android/app/src/test/.../snapshot/PauseBehaviorTest.kt` (new) | The snapshot reading rule. |
| `android/app/src/test/.../consequence/PauseModeWiringTest.kt` (new) | One stopped detector leaves the other detector's delay alone. |
| `specs/001-android-companion/contracts/lan-pairing-http.md`, `data-model.md` | The two snapshot fields are added to the existing contract. |

No new dependency is added on either platform. The phone's screens, strings and pause window do not change.

### Documentation (desktop workstream)

| File | Change |
|------|--------|
| `README.md` | The section "Pausing monitoring" describes the new setting and the default. |
| `CHANGELOG.md` | An entry under "Unreleased" that states the new setting, and that a pause stops no trigger until one is set to Pauseable. |

## Technical Context

**Language/Version**: Mac: JavaScript, CommonJS, ES2020 and later, run by Electron and tested with Bun 1.4.0. Companion: Kotlin 2.1.20 on JDK 17.

**Primary Dependencies**: Mac: `electron` ^43.0.0 and `electron-store` ^11.0.2, both already in use. Companion: AndroidX core, appcompat and lifecycle, with JUnit 4.13.2 for tests. Nothing is added.

**Storage**: Mac: the `triggers` array in `electron-store`. Each entry gains `pauseBehavior`. Companion: the app-private `snapshot.json`, which gains two fields. The pause window on each device is unchanged.

**Testing**: Mac: `bun run test`, which uses `bun:test` with `mock.module`. Companion: `cd android && ./gradlew :app:testDebugUnitTest`, which runs JUnit 4 tests on the JVM.

**Target Platform**: macOS with Electron 43. Android 8.0 (API 26) and later for the companion. The two talk over the existing pairing HTTP service on the local network.

**Project Type**: A desktop app with an Android companion module in the same repository.

**Performance Goals**: A Pauseable trigger stops in the same main-process turn as the pause start or the save. The poll-time check is the fallback, within one poll (5 seconds, or 10 for the Extension guard). The Saved indicator appears as soon as the select changes. On the phone a synced mode applies at the next detection event, which is about one second later.

**Constraints**: No new dependencies. `schemaVersion` stays `1`. The pause durations, confirmation, "Resume Monitoring Now" and the pause indicator wording stay as they are. A pause is not synchronized between the devices. The phone cannot edit the setting.

**Scale/Scope**: Four Mac triggers and two phone detectors. On the Mac, one new module, eight edited source files and six test files. On the companion side, two edited Mac files, three Kotlin files and two test files.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template, so it defines no gates. The gates below come from the project's own rules: `.specs-fire/standards/constitution.md`, `.specs-fire/standards/coding-standards.md`, `.specs-fire/standards/tech-stack.md` and `.cursor/rules/ai-rules.mdc`.

| Gate | Before research | After design |
|------|-----------------|--------------|
| No new external dependency without approval | PASS. None is planned. | PASS. None is added. |
| Plain CommonJS JavaScript on the Mac, no TypeScript | PASS | PASS. One new JavaScript module. |
| Kotlin only under `android/` | PASS | PASS |
| Surgical edits that match the surrounding style | PASS | PASS. The change to the lock pipeline is two lines. |
| Persistence stays in `store.js` behind small functions | PASS | PASS. The value is stored through the existing `triggers` accessors. |
| Bun is the package manager | PASS | PASS. Tests run with `bun run test`. |
| Security-sensitive changes to lock logic or IPC handlers get an additional review | PASS | PASS, with a review flag. `lockOrchestration.cancel()` and the `settings:update` handler change. |
| IPC contract changes are documented; breaking ones are noted in the PR | PASS | PASS. The settings payload gains a field. Nothing breaks and `settings-preload.js` is unchanged. The contract is in `contracts/`. |
| The browser extension's local server stays on `127.0.0.1`, and pairing stays behind its secret | PASS | PASS. Neither server's routes or binding change. |
| Tests never lock the real screen or write the real settings file | PASS | PASS. New tests use mocks only. |
| Conventional Commits on a feature branch | PASS | PASS. Each workstream commits on its own branch. |
| README is kept up to date | PASS | PASS. README and CHANGELOG are part of the desktop workstream. |
| Research, then plan, then execute for a change that touches two or more files | PASS. This plan is that step. | PASS |

**Gate result**: PASS. No gate is violated.

Two rule files are out of date, and this plan follows the code instead. The testing standard says there is no automated test suite, but `bun run test` exists. The AI rules list a mobile version as out of scope, but the companion was approved as feature `001-android-companion`.

## Project Structure

### Documentation (this feature)

```text
specs/002-trigger-pause-modes/
├── plan.md                              # This file
├── research.md                          # Phase 0
├── data-model.md                        # Phase 1
├── quickstart.md                        # Phase 1
├── contracts/
│   ├── trigger-pause-behavior.md        # Stored field, settings IPC, window control, cancel rule
│   └── snapshot-pause-behavior.md       # The two new snapshot fields
├── checklists/
│   └── requirements.md
└── spec.md
```

`tasks.md` is not created in this stage.

### Source Code: desktop workstream

Worktree `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/trigger-pause-modes`, branch `trigger-pause-modes`.

```text
pause-behavior.js                 # New. The two values and the rule.
store.js                          # Default pause behavior on every trigger it builds.
lock-orchestration.js             # cancel(owner).
idle-trigger.js                   # Trigger-aware pause check, onPauseStarted().
app-detection-trigger.js          # Trigger-aware pause check, onPauseStarted().
website-detection-trigger.js      # Trigger-aware pause handlers.
extension-guard.js                # Trigger-aware pause handlers.
main.js                           # Pause start wiring, reaction to a saved change.
renderer/sections/triggers.js     # The Pause behavior select in four rows.
test/
├── pause-behavior.test.js        # New
├── idle-trigger.test.js          # New
├── app-detection-trigger.test.js # New
├── website-detection-trigger.test.js
├── extension-guard.test.js
└── 04-lock-orchestration-pipeline.test.js
README.md
CHANGELOG.md
```

### Source Code: companion workstream

Worktree `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion`, branch `android-companion`.

```text
# The same Mac-side change as above, plus:
pairing-server.js                 # Two new fields in buildSnapshot().
test/pairing-server.test.js

android/app/src/main/java/com/sirenguard/companion/
├── snapshot/
│   ├── PauseBehavior.kt          # New
│   └── SnapshotModels.kt
└── detection/
    └── MonitorRuntime.kt

android/app/src/test/java/com/sirenguard/companion/
├── snapshot/PauseBehaviorTest.kt         # New
└── consequence/PauseModeWiringTest.kt    # New

specs/001-android-companion/
├── contracts/lan-pairing-http.md
└── data-model.md
```

**Structure Decision**: No new top-level directory and no new package. The shared rule gets one small module at the repository root, next to the other main-process modules. The companion change stays inside the existing `snapshot/` and `detection/` packages.

```mermaid
flowchart LR
  subgraph mac [Mac app]
    UI[Settings window] -->|settings:update| ST[store.js triggers]
    ST --> TR[Four trigger modules]
    TR -->|cancel with owner| LO[lock-orchestration.js]
    ST --> PS[pairing-server.js]
    PB[pause-behavior.js] -.-> TR
    PB -.-> PS
  end
  PS -->|GET /v1/snapshot| SNAP[Snapshot on the phone]
  subgraph phone [Android companion]
    SNAP --> MR[MonitorRuntime]
  end
```

## Delivery and merge notes

- The two workstreams share the contracts in this folder and can be built in either order.
- `pairing-server.js` exists only on `android-companion`, so the snapshot change is made only there.
- Files that are identical on both branches take the same edit on both. A commit that touches only those files can be copied from one branch to the other without changes.
- Three files differ between the branches and are edited by both workstreams: `store.js`, `main.js` and `renderer/sections/triggers.js`. Each workstream edits its own branch's version at the places listed under Design.
- One merge conflict is expected and is safe to resolve by keeping both sides: the `settings:update` handler in `main.js`, where `android-companion` already has a `syncPairingServer()` call. The resolved handler keeps that call and adds `applyPauseBehaviorChanges(before)`.
- `renderer/sections/triggers.js` may also conflict, because `android-companion` adds an Android apps block to the same file. The four selects are added to both versions.

## Risks

| Risk | Handling |
|------|----------|
| After the upgrade, a pause stops no trigger until the operator sets one to Pauseable. | Required by the task card and stated in the spec. README and CHANGELOG say so. |
| A trigger cancels a lock that another trigger armed. | Prevented by the owner check in `cancel()` and covered by a pipeline test. |
| The wiring in `main.js` has no unit tests. | Its logic is kept to one loop over the results of a tested function. The hand checks for User Story 5 in `quickstart.md` cover the wiring. |
| The companion's JSON reading cannot be unit tested. | The Mac contract test fixes the field names and values. Quickstart step 7 for the companion checks the saved snapshot on the device. |
| The lock pipeline and an IPC handler change. | Both are listed for the additional review that the project rules ask for. |

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| A new module, `pause-behavior.js`, for one stored field | Both branches must store the field the same way, four triggers and the pairing server need the rule, and the rule must work without `electron-store`. | Putting it in `store.js` would mean adding it to every partial store mock in the trigger tests, and would make the pairing server's contract tests load `electron-store`. |
| An owner argument on `lockOrchestration.cancel()`, which is lock logic | A Pauseable trigger must drop its own lock at pause start and must never drop a Not-pausable trigger's lock. The triggers' own `weArmed` flags cannot tell those apart. | Deciding in `main.js` would put untested logic there, and the triggers would still call a cancel that can hit another trigger's lock. |
| Two new test files for modules that had none | FR-019 asks for automated tests of both modes on each of the four Mac triggers. Idle-timer and App-detection had no tests. | Leaving them untested would leave two of the four triggers uncovered. |
| A pause handler on three modules that had none | FR-004 and FR-012 ask for the trigger to stop at once, and the handler clears the module's `weArmed` flag at the same time. | Waiting for the next poll is up to 10 seconds late and leaves a stale `weArmed` flag behind. |
| The same Mac change is made on two branches | The task card places the companion work on `android-companion`, and that branch's Mac app must be able to set and enforce the mode. | Making only the snapshot change there would leave a setting that the Mac app on that branch stores but does not enforce. |

## Phase 0 and Phase 1 outputs

- [research.md](./research.md): every pause check in the Mac app mapped, and ten research questions resolved with no open clarification.
- [data-model.md](./data-model.md)
- [contracts/trigger-pause-behavior.md](./contracts/trigger-pause-behavior.md)
- [contracts/snapshot-pause-behavior.md](./contracts/snapshot-pause-behavior.md)
- [quickstart.md](./quickstart.md)
