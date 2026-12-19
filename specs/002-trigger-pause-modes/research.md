# Research: Trigger Pause Modes (Pauseable / Not pausable)

**Feature**: `specs/002-trigger-pause-modes` | **Date**: 2026-12-18
**Branches**: `trigger-pause-modes` (Mac app, based on `master`) and `android-companion` (companion and the Mac's snapshot sender)

## 0. Research tasks and status

| # | Task | Status |
|---|------|--------|
| R1 | Map every place the Mac app enforces a pause today | Resolved, section 1 |
| R2 | Choose the stored shape of a trigger's pause behavior | Resolved, section 2 |
| R3 | Decide where the shared vocabulary lives so both branches store it the same way | Resolved, section 3 |
| R4 | Decide how each of the four triggers applies its own mode | Resolved, sections 4 and 6 to 9 |
| R5 | Decide which armed locks a pause may cancel (FR-009) | Resolved, section 5 |
| R6 | Verify that page-content scanning follows Website-detection (FR-008) | Resolved, section 9 |
| R7 | Design the snapshot change without raising `schemaVersion` (FR-014, FR-017) | Resolved, section 11 |
| R8 | Design the companion's enforcement and its testability (FR-015, FR-016) | Resolved, sections 12 and 13 |
| R9 | Work out how the work splits across two diverged branches | Resolved, section 14 |
| R10 | Establish test commands and baselines (FR-019) | Resolved, section 15 |

No `NEEDS CLARIFICATION` remains.

## 1. Where a pause is enforced today (Mac, `master` at `5e503ec`)

A pause is a deadline in `pausedUntil`. Every check below reads the same global answer from `isMonitoringPaused()`.

| Location | What it does today |
|----------|--------------------|
| `store.js:271-300` | `getPausedUntil`, `isMonitoringPaused`, `startPause`, `clearPause`. Unchanged by this feature. |
| `main.js:273-280` `onPauseStarted` | Calls `websiteDetectionTrigger.onPauseStarted()`, then `lockOrchestration.cancel()` with no owner, so any armed lock still in its cancel window is dropped. |
| `main.js:282-288` `onPauseEnded` | Calls `websiteDetectionTrigger.onPauseEnded()` and `extensionGuard.onPauseEnded()`. |
| `main.js:260-271`, `581-582` | Schedules the end of a pause, also for a pause that was running when the app last quit. |
| `idle-trigger.js:31-39` | `tick()` returns early while paused and cancels its own armed lock. Polls every 5 s. |
| `app-detection-trigger.js:55-64` | Same pattern. It also forgets `flaggedSinceMs`, which is its running delay. Polls every 5 s. |
| `website-detection-trigger.js:103-110` | `onSiteMatch` remembers the site in `pausedSite`, drops the pending arm and cancels its armed lock. |
| `website-detection-trigger.js:159-180` | `onPauseStarted` drops a pending arm and remembers the open site. `onPauseEnded` replays that site. |
| `extension-guard.js:103-108` | `tick()` clears `runningSince` and disarms while paused. Polls every 10 s. |
| `extension-guard.js:150-153` | `onPauseEnded` restarts the grace period. |
| `lock-orchestration.js:208-222` | `cancel()` drops whichever flow is in its cancel window. It does not look at `currentTriggerKind`. |

Findings that shape the design:

- Four trigger modules own the "am I stopped by a pause" decision, and three of them also keep a `weArmed` flag that says a lock in the pipeline is theirs.
- `lock-orchestration.js` already records the owner of the armed flow in `currentTriggerKind`: `manual`, `idle`, `app`, `website` or `extension-guard`.
- `main.js` cannot be unit tested because it needs `electron` at import. Logic that must be tested belongs in the modules it wires together.
- Nothing in `renderer/` reads the pause state. The pause indicators are `main.js:212-247` (menu bar) and `StatusActivity.kt:152-168` (phone). FR-018 needs no change to either.

## 2. Stored shape of the pause behavior

- **Decision**: Each trigger entry in the stored `triggers` array gets a field `pauseBehavior` with one of two string values, `"pauseable"` or `"not-pausable"`. The default is `"not-pausable"`. A missing or unrecognized value is read as `"not-pausable"` at the time it is read. Nothing is written to the config file at startup for this field.
- **Rationale**:
  - A string with two named values satisfies FR-013 directly: anything that is not exactly `"pauseable"` is Not pausable, and reading it cannot throw.
  - The task card and the spec leave room for more modes later ("Out of Scope: more than two pause modes"). A string can grow; a Boolean cannot.
  - Kebab-case values match the existing trigger ids (`app-detection`, `extension-guard`), and the camelCase key matches neighboring fields (`contentEnabled`, `delaySec`).
  - Reading the default at access time covers three cases with one rule: a fresh install, an upgraded install with no stored value, and a value written by hand or by a newer version (FR-002, FR-013). The app then starts normally.
- **Alternatives considered**:
  - A Boolean such as `pausable: true`. Rejected: `Boolean("sometimes")` is `true`, so an unrecognized value would silently become Pauseable, the opposite of FR-013. It also cannot grow.
  - Writing `"not-pausable"` into every trigger at startup from `migrateTriggersSchema()`. Rejected: it adds a startup write and a migration test for no behavior gain, and it would overwrite a value written by a newer app version before the operator ever sees it.
  - A separate top-level map from trigger id to pause behavior. Rejected: FR-011 says the choice is stored with the trigger's other settings, and `updateSettings` already merges triggers by id.

## 3. Where the shared vocabulary lives

- **Decision**: A new small module, `pause-behavior.js`, with no dependencies. It exports the two values, `normalizePauseBehavior(value)`, `isStoppedByPause(trigger, monitoringPaused)` and `pauseBehaviorChanges(beforeTriggers, afterTriggers)`. `store.js` uses it for the trigger defaults. The triggers, `main.js` and `pairing-server.js` import from it directly. The same file lands on both branches.
- **Rationale**:
  - Both branches edit `store.js`, and the task notes ask for the same stored shape on both. One file that defines the vocabulary is the simplest way to guarantee that.
  - `pairing-server.js` deliberately avoids loading `electron-store` in its contract tests (see the comment at `pairing-server.js:10-11`). A pure module lets it normalize the value without touching the store.
  - The trigger tests replace `store.js` with partial objects (`mock.module('../store.js', () => ({ ... }))`). Functions that live in `store.js` would have to be added to every one of those mocks. A pure module needs no mock.
- **Alternatives considered**:
  - Defining the constants and the helpers in `store.js`. Rejected for the two reasons above. The coding standard that persistence lives in `store.js` is still met: the value is persisted only through the existing `triggers` array and its accessors.

## 4. How a trigger applies its own mode

- **Decision**: Each trigger module decides for itself, in two places.
  1. In its evaluation, the global pause check becomes `isStoppedByPause(config, isMonitoringPaused())`. For a trigger that is Not pausable this is always false, so the rest of the evaluation is not touched.
  2. In a pause handler. Every trigger module exposes `onPauseStarted()`, which returns at once unless the trigger is stopped by a pause at that moment. When it is stopped, the handler drops the trigger's pending detection and its own armed lock immediately. `website-detection-trigger.js` and `extension-guard.js` keep their existing `onPauseEnded()`, which also decides by the trigger's own mode or remembered state.
- **Rationale**:
  - With the default of Not pausable, most triggers must run through a pause exactly as if there were no pause. Gating at the existing check keeps that path byte for byte the same (FR-005, FR-010).
  - The handler is needed for "at once" in FR-004 and FR-012. Idle-timer and App-detection only notice a pause on their next poll, up to 5 seconds later, and the Extension guard up to 10 seconds later.
  - The handler also clears the trigger's `weArmed` flag immediately. That matters for section 5.
  - The existing poll-time checks stay in place as a safety net for the case after a relaunch into a running pause, when no pause-start handler has run.
- **Alternatives considered**:
  - A coordinator module in front of the triggers that tracks which triggers are stopped and tells them on each change. Rejected: it needs its own state, and that state must be rebuilt after a relaunch into a running pause. Triggers that decide for themselves need no such state, because `main.js` already calls the pause handlers on every pause start and end.
  - Relying on the next poll only. Rejected: it is not "at once", and the stale `weArmed` problem in section 5 is not avoided.

## 5. Which armed locks a pause may cancel (FR-009, US5 scenarios 1 and 2)

- **Decision**: `lockOrchestration.cancel()` takes an optional `owner`. With an owner it cancels only a flow that is in its cancel window and whose `currentTriggerKind` equals the owner. Every trigger cancels with its own kind: `cancel({ owner: 'idle' })`, `'app'`, `'website'`, `'extension-guard'`. Without an owner it keeps canceling any flow, which the floating button's Cancel still needs.
- **Rationale**:
  - `lock-orchestration.js` is the only place that knows which trigger owns the armed flow. A Pauseable trigger must be able to drop its own lock when a pause starts (US5 scenario 2), and must not be able to drop a lock that a Not-pausable trigger started (FR-009).
  - The `weArmed` flags in the triggers are not reliable owners. A flag stays `true` after the trigger's flow has finished until the trigger's next evaluation. If the pause-start code trusted those flags, this sequence would break FR-005:
    1. The Pauseable Website-detection trigger fires and its flow completes. Its `weArmed` is still `true`.
    2. The Not-pausable App-detection trigger arms a new lock.
    3. A pause starts. Website-detection sees `weArmed` and cancels, which drops the App-detection lock.
  - Checking the owner inside `cancel()` fixes this for every caller at once, with a two-line change.
- **Alternatives considered**:
  - A predicate in `main.js` that maps the lock's trigger kind to a trigger id and asks whether that trigger is Pauseable. Rejected: `main.js` cannot be unit tested, and the triggers would still call a cancel that can hit someone else's flow.
  - Have the triggers reset `weArmed` without canceling, and cancel only from `main.js`. Rejected: it leaves the poll-time safety net able to cancel the wrong flow.

## 6. Pause start

- **Decision**: `main.js` `onPauseStarted()` calls `onPauseStarted()` on all four triggers, then `lockOrchestration.cancel({ owner: 'manual' })`.
- **Rationale**: Each trigger drops its own pending detection and its own armed lock. The manual lock is still dropped at pause start, as the spec's assumptions require. The pause then schedules its end and refreshes the menu bar exactly as today.
- **Alternatives considered**: Keeping the owner-less `cancel()` in `main.js`. Rejected: it would cancel the lock of a Not-pausable trigger, which FR-009 forbids.

## 7. Pause end (FR-007, FR-010, US5 scenario 4)

- **Decision**: `main.js` `onPauseEnded()` is unchanged. The two handlers it calls become mode aware.
  - Website-detection replays the remembered site only if it remembered one, which only happens while it was stopped. Its guard changes from `isMonitoringPaused()` to the trigger-aware check, so the replay also works when it is called for a mode change during a pause (section 8).
  - The Extension guard restarts its grace period only when its own mode is Pauseable. Heartbeats keep being recorded in `recordHeartbeat` whatever the mode, because `website-server.js` calls it without checking the pause.
- **Rationale**: Idle-timer and App-detection keep their running delay and flags during a pause only if they were never stopped. Since nothing calls their handler and their evaluation is not gated, a delay that is running when the pause ends keeps its original start (US5 scenario 3).
- **Alternatives considered**: Calling `onPauseEnded()` on Idle-timer and App-detection too. Rejected: they have nothing to replay. Their next poll evaluates normally.

## 8. Changing the mode during a pause (FR-012, US5 scenarios 5 and 6)

- **Decision**: `pause-behavior.js` exports `pauseBehaviorChanges(beforeTriggers, afterTriggers)`, which returns the triggers whose normalized pause behavior differs between two copies of the trigger list. `main.js` keeps a copy of the triggers before `updateSettings()` in the `settings:update` and `settings:reset` handlers, then calls the function. While a pause is active, each changed trigger gets `onPauseStarted()` if it is now Pauseable, or `onPauseEnded()` if it is now Not pausable.
- **Rationale**:
  - The comparison uses the normalized values, so saving an unrelated field does not count as a change when an unrecognized stored value is rewritten to `"not-pausable"`.
  - Reusing the two existing handlers means a mode change during a pause behaves exactly like a pause start or end for that one trigger. Website-detection then remembers the open site and replays it later, and its own armed lock is dropped by the owner-checked cancel.
  - Without an active pause the function's result is ignored, which gives US1 scenario 4: monitoring is unaffected until a pause starts.
- **Alternatives considered**: Letting each trigger notice the new mode on its own. Rejected: Website-detection is event driven and has no poll, so it would not notice until the browser sent its next report.

## 9. Website-detection and page-content scanning (FR-007, FR-008)

- **Decision**: The paused branch in `onSiteMatch`, and the body of `onPauseStarted`, run only when the Website-detection trigger is stopped by a pause. No separate handling for page content.
- **Rationale**: A page that matches by its content is reported by the extension through the same `/site-match` request as an address match (`siren-guard-extension/background.js:344-345` resolves either kind of match, then `sendMatch` at line 230 posts one request). `website-server.js:136-155` passes both to `onSiteMatch`. One gate therefore covers both, which is what the spec asks planning to verify.
- **Consequences that follow from the spec's edge cases**:
  - A Not-pausable Website-detection trigger evaluates reports live during a pause and never remembers a site for replay, because the remembering code is inside the stopped branch.
  - A page that matches by content is ignored during a pause when the trigger is Pauseable. The extension keeps scanning in the browser; the app ignores the reports.

## 10. Settings window control (FR-003, US1)

- **Decision**: Each of the four trigger rows in `renderer/sections/triggers.js` gets a `Pause behavior` select with two options: `Not pausable — keeps monitoring while paused` and `Pauseable — stops while paused`. The select is saved through the existing `persistTriggers()` path, like the delay fields. An unrecognized stored value is shown as Not pausable.
- **Rationale**:
  - The existing content-sensitivity control is a labeled select with an explanation in each option text, so this matches the window.
  - `persistTriggers()` and `window.dashboard.updateSettings()` already save at once and show the Saved indicator. No friction gate is involved, which is the clarified answer for changing the mode.
  - `settings-preload.js` and the IPC channel names do not change. The `pauseBehavior` field rides inside `triggers`, which the `settings:get`, `settings:changed` and `settings:update` payloads already carry.
- **Alternatives considered**:
  - Two radio buttons with helper text under each. Rejected: it adds markup and CSS for the same result, and the window is only 400 px wide.
  - Sending the allowed values from the main process through `settings:get-meta`. Rejected: two string constants do not justify an IPC change. The values are fixed in the contract instead.

## 11. Snapshot contract (FR-014, FR-017)

- **Decision**: `GET /v1/snapshot` on the `android-companion` branch gains two optional fields, `appDetectionPauseBehavior` and `websiteDetectionPauseBehavior`. Each is `"pauseable"` or `"not-pausable"`. `schemaVersion` stays `1`.
- **Rationale**:
  - The companion rejects any snapshot whose `schemaVersion` is not exactly `1` (`PairingClient.kt:69-74`, `SnapshotStore.kt:22, 32`). An additive optional field is the only change the phone accepts from either side.
  - The flat names follow the existing fields `appDetectionEnabled`, `websiteDetectionEnabled`, `appDelaySec` and `websiteDelaySec`.
  - A Mac app with this feature always sends both fields, with a normalized value, so the same word means the same thing on both devices.
  - A companion without this feature reads a snapshot with the new fields without error, because `Snapshot.fromJson` only looks at the keys it knows. It keeps stopping every trigger during a pause, which is US4 scenario 8.
- **Alternatives considered**:
  - Raising `schemaVersion` to `2`. Rejected: every installed companion would refuse the snapshot.
  - A nested object or a `triggers` array in the snapshot. Rejected: the contract is flat, and a nested object makes "one field present, the other absent" awkward.
  - Adding the fields to `website-server.js` for the browser extension. Not needed: the extension has no pause behavior of its own.

## 12. Enforcement on the companion (FR-015, FR-016)

- **Decision**:
  - A new Kotlin enum `PauseBehavior` (`PAUSEABLE`, `NOT_PAUSABLE`) with `fromSnapshot(value)`. Only the exact text `"not-pausable"` maps to `NOT_PAUSABLE`. A missing, null or unknown value maps to `PAUSEABLE`.
  - `Snapshot` gets `appDetectionPauseBehavior` and `websiteDetectionPauseBehavior`, both defaulting to `PAUSEABLE`, plus two helpers that answer whether a detector is stopped while a pause is active. `toJson()` writes both fields, so the stored snapshot keeps them across an app restart.
  - `MonitorRuntime` reads the snapshot before deciding, in both `onForegroundPackage` and `onChromeUrl`. A detector that is stopped by the pause drops its own pending delay and returns. A detector that is not stopped continues on the existing path.
- **Rationale**:
  - FR-017 says settings without a pause behavior come from a Mac app without this feature, and the phone must then treat every trigger as Pauseable. Before this feature a pause stopped every trigger, so this also keeps the phone's behavior unchanged for an older Mac app.
  - An unknown value is treated like a missing one. The companion cannot guess what a future value means, and stopping during a pause is what it did before.
  - This differs from the Mac rule on purpose. On the Mac a missing value means the operator has not chosen yet, so the trigger gets the default, Not pausable (FR-002). On the phone a missing value means the Mac app is too old to send it (FR-017). The spec lists these as two different cases.
  - `MonitorRuntime` already re-reads the snapshot file on every event, and a sync replaces that file atomically. A newly synced mode therefore applies at the next event without any extra notification (FR-016), and a failed sync leaves the file alone.
- **One ordering detail**: today `onForegroundPackage` returns while paused before it reports that Chrome has left the foreground. With per-trigger modes that return must come after the report. Otherwise, when the app detector is stopped and the website detector is not, leaving Chrome would no longer cancel the pending website delay.
- **Alternatives considered**:
  - Stop both detectors when either one is stopped. Rejected: it breaks FR-015 for the detector that is Not pausable.
  - A push from the runtime to the detectors when a sync lands. Rejected: reading the current snapshot per event already gives the same result with no new state.

## 13. Testing the companion logic

- **Decision**: The parsing rule lives in the `PauseBehavior` enum and the two helpers live on `Snapshot`. Both are plain Kotlin, so JVM unit tests cover them together with `ConsequenceController`. The JSON binding in `Snapshot.fromJson` and `toJson` is checked on the device in `quickstart.md`.
- **Rationale**: Android unit tests run against a stubbed `android.jar`, in which `org.json` methods return defaults. That is why the companion's existing tests avoid JSON. Adding a real JSON library for tests would be a new dependency, which the project rules do not allow without approval.
- **Alternatives considered**: A JSON library or Robolectric under `testImplementation`. Rejected for the rule above.

## 14. Delivery across two branches

- **Decision**: The Mac-side change is made on both branches, and the companion-side change only on `android-companion`.
  - **Workstream D** (worktree `.speckit-worktrees/sirenGuard/trigger-pause-modes`, branch `trigger-pause-modes`): the Mac app in full, plus README and CHANGELOG.
  - **Workstream C** (worktree `.speckit-worktrees/sirenGuard/android-companion`, branch `android-companion`): the same Mac-side change, then the snapshot fields in `pairing-server.js`, then the companion.
- **Rationale**:
  - `pairing-server.js` exists only on `android-companion`, so the snapshot change can only land there.
  - The Mac app on `android-companion` must offer the control too. Otherwise its snapshot would always carry the default, and User Story 4 could not be checked from that branch without editing `config.json` by hand.
  - The Mac app on that branch must also enforce the mode. A setting that the Mac stores and shows but does not enforce would contradict FR-005 on that branch.
  - The two workstreams share the contract files in this feature directory, so they can be built in either order.
- **What is the same on both branches** (checked with `git diff --quiet master..android-companion`):
  - Byte-identical and edited by this feature: `idle-trigger.js`, `app-detection-trigger.js`, `extension-guard.js`, `test/extension-guard.test.js`, `renderer/settings.js`, `renderer/settings.css`.
  - Identical in the parts this feature edits: the `cancel()` function in `lock-orchestration.js`, and the three pause handlers in `website-detection-trigger.js`. The rest of those two files differs.
  - Different and edited by this feature: `store.js`, `main.js`, `renderer/sections/triggers.js`, `test/00-store.test.js`, `test/04-lock-orchestration-pipeline.test.js`, `test/website-detection-trigger.test.js`.
- **Consequences for merging**:
  - Identical edits to the same lines merge without a conflict. New files that are identical on both branches merge as well.
  - The `settings:update` handler in `main.js` already differs between the branches, so it will conflict at merge time whichever way this feature is written. The resolution is to keep both the `syncPairingServer()` call and the new mode-change call.
  - New tests go in new files wherever the two branches would otherwise append different tests to the same end of file. That is why the store-level tests for this feature go in the new `test/pause-behavior.test.js` and not at the end of `test/00-store.test.js`, where the `android-companion` branch already added its pairing tests.
- **Alternatives considered**:
  - Snapshot fields only on `android-companion`, with no control and no enforcement in that branch's Mac app. Rejected for the reasons above.
  - Merging `master` into `android-companion` first. Not part of this feature: it brings in seven unrelated commits and is a decision for the operator.

## 15. Test commands and baselines (FR-019)

| Suite | Command | Baseline on 2026-12-18 |
|-------|---------|------------------------|
| Mac, `trigger-pause-modes` | `bun install` once, `cp config.example.js config.js`, then `bun run test` | 143 pass, 0 fail (132 in 15 files, then 11 in the pipeline file). Needs both setup steps: the worktree has no `node_modules`, and without `config.js` the run fails with "Cannot find module './config'" from `website-server.js`. |
| Mac, `android-companion` | `bun run test` | 153 pass, 0 fail (145 in 14 files, then 8 in the pipeline file) |
| Companion | `cd android && ./gradlew :app:testDebugUnitTest` | 36 tests, 0 failures |

- `test/04-lock-orchestration-pipeline.test.js` runs as a second command because it replaces the store module in the require cache. New test files are picked up by the first command automatically.
- **Existing tests that rely on every trigger being stopped by a pause**, and what FR-019 allows for each:

| Test | Change allowed |
|------|----------------|
| `test/website-detection-trigger.test.js`: "does not arm while monitoring is paused", "arms after the pause ends when still on the flagged site", "does not arm after the pause when the site was left during it", "starting a pause stops a pending arm and replays the site afterwards" | Name the behavior: give the test trigger `pauseBehavior: 'pauseable'`. |
| `test/extension-guard.test.js`: "disabled or paused guard never triggers" | Name the behavior for the paused half. |
| `test/00-store.test.js` pause tests, `test/friction-gate.test.js` countdown tests | None. They do not depend on triggers. |
| Companion `ConsequenceWiringTest`: "pause cancels a pending fire for both detectors" | None. It tests `resetDelay()`, which still cancels both. |

- There is no test file for `idle-trigger.js` or `app-detection-trigger.js` today. FR-019 asks for both modes on each of the four triggers, so this feature adds `test/idle-trigger.test.js` and `test/app-detection-trigger.test.js`.
- `main.js` has no unit tests. Its wiring for this feature is checked by hand in `quickstart.md`.

## 16. Constitution and documentation

- `.specify/memory/constitution.md` is the unfilled template, as the spec notes. The gates in `plan.md` come from the project's real rules: `.specs-fire/standards/constitution.md`, `.specs-fire/standards/coding-standards.md`, `.specs-fire/standards/tech-stack.md` and `.cursor/rules/ai-rules.mdc`.
- Two of those rule files are out of date in a way that matters here. The testing standard says there is no automated test suite, and the AI rules list a mobile version as out of scope. The `bun test` suite exists, and the companion was approved as feature `001-android-companion`. This plan follows the code as it is.
- The README section "Pausing monitoring" describes one pause rule for every trigger. It needs the new setting, and the CHANGELOG needs an entry that says a pause no longer stops any trigger until one is set to Pauseable.
- The contract `specs/001-android-companion/contracts/lan-pairing-http.md` on `android-companion` shows the snapshot without the two new fields. It gains them with Workstream C.
