# Quickstart: Trigger Pause Modes

**Feature**: `specs/002-trigger-pause-modes` | **Date**: 2026-12-18

Two workstreams, each checked in its own worktree. They share the contracts in this folder and can be checked in either order.

| Workstream | Worktree | Branch | Covers |
|------------|----------|--------|--------|
| D, desktop | `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/trigger-pause-modes` | `trigger-pause-modes` | User Stories 1, 2, 3 and 5 on the Mac |
| C, companion | `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion` | `android-companion` | The same Mac checks, plus User Story 4 |

Field names and values are fixed in [contracts/trigger-pause-behavior.md](./contracts/trigger-pause-behavior.md) and [contracts/snapshot-pause-behavior.md](./contracts/snapshot-pause-behavior.md).

## Prerequisites

- macOS with Bun 1.3.9 or later.
- In the desktop worktree only: `bun install` has not been run there yet, and there is no `config.js`.
  ```bash
  bun install
  cp config.example.js config.js
  ```
- For Workstream C: JDK 17 and the Android SDK, as for feature `001-android-companion`. That worktree already has its dependencies, `config.js` and `android/local.properties`.
- A browser with the Siren Guard extension loaded from `siren-guard-extension/`, for the Website-detection and Extension guard checks.
- One Android phone with the companion installed, for Workstream C only.

**The app under test uses your real settings.** `bun start` reads and writes the same `config.json` as your installed Siren Guard. Before the hand checks, open Settings → About & Data and reveal the config file, then keep a copy of it.

## Automated checks

### Desktop (both workstreams)

```bash
bun run test
```

The script runs every test file except the lock pipeline file, then runs `test/04-lock-orchestration-pipeline.test.js` on its own.

| Worktree | Result before this feature | Result to expect after it |
|----------|----------------------------|---------------------------|
| `trigger-pause-modes` | 143 pass, 0 fail | All pass, 0 fail. The first run also lists `test/pause-behavior.test.js`, `test/idle-trigger.test.js` and `test/app-detection-trigger.test.js`. |
| `android-companion` | 153 pass, 0 fail | All pass, 0 fail, and the three files above. |

What the new and extended tests prove, so that a failure can be traced to a requirement:

| File | Proves |
|------|--------|
| `test/pause-behavior.test.js` | FR-002, FR-013 and the stored shape. An unrecognized value reads as Not pausable and nothing throws. The change detection used after a save. |
| `test/idle-trigger.test.js` | Both modes for Idle-timer (US2 scenarios 1 and 2). |
| `test/app-detection-trigger.test.js` | Both modes for App-detection, and a delay that keeps its original start across a pause (US2 scenarios 3, 4 and 9, US5 scenario 3). |
| `test/website-detection-trigger.test.js` | Both modes for Website-detection, and the mode change during a pause (US2 scenarios 5, 6, 9 and 10, US5 scenarios 5 and 6). |
| `test/extension-guard.test.js` | Both modes for the Extension guard, and the grace period rule (US2 scenarios 7 and 8, US5 scenario 4). |
| `test/04-lock-orchestration-pipeline.test.js` | A trigger can cancel only a lock it armed. The floating button's Cancel still cancels any lock (FR-009). |
| `test/pairing-server.test.js` (Workstream C) | The snapshot carries both pause behavior fields with a normalized value, and `schemaVersion` is still 1 (FR-014). |

### Companion (Workstream C)

```bash
cd android
./gradlew :app:testDebugUnitTest
```

Expect `BUILD SUCCESSFUL`. Before this feature the run has 36 tests and 0 failures. After it, the reports in `android/app/build/reports/tests/testDebugUnitTest/index.html` also list `PauseBehaviorTest` and `PauseModeWiringTest`. They prove the snapshot reading rule in FR-017 and that one stopped detector leaves the other's delay alone (FR-015).

The unit tests cannot read JSON, because the test runtime stubs `org.json`. The two hand checks marked "JSON" below cover that part.

## Hand checks on the Mac

Run `bun start` in the worktree being checked. Only one Siren Guard may run at a time, because both use the same local port.

Preparation for the pause checks:

1. Settings → Trigger Button: set the cancel window to 2 seconds.
2. Set every delay you use to 2 or 3 seconds, so each check takes a short time.
3. Start a pause from the menu bar with **Pause Monitoring → 5 minutes**. It needs the confirmation phrase and a 5 second wait.

### User Story 1: the control

| Step | Expected |
|------|----------|
| 1. Settings → About & Data → **Reset all settings to default**. Then open Settings → Triggers. | Idle-timer, App-detection, Website-detection and Extension guard each show **Pause behavior** set to "Not pausable — keeps monitoring while paused". Manual Click → Lock has no such control. |
| 2. Open the App-detection list. | It has exactly two options, and each option's text says what the trigger does during a pause. |
| 3. Choose Pauseable. | "Saved" appears at once. No confirmation window opens. |
| 4. Close and reopen Settings. | App-detection still shows "Pauseable — stops while paused". |
| 5. With no pause running, switch each trigger back and forth once. | Monitoring does not change. No reminder or lock appears. |

### User Story 2: a pause stops only the Pauseable triggers

Run each row twice: once with the trigger set to Pauseable and once with Not pausable.

| Trigger | While the pause is running | Expected when Pauseable | Expected when Not pausable |
|---------|----------------------------|-------------------------|----------------------------|
| Idle-timer | Leave the Mac idle past the threshold. | No reminder and no lock. | The reminder appears, then the Mac locks. |
| App-detection | Keep a flagged app in front past its delay. | Nothing happens. | The reminder appears after the delay. The app is quit and the Mac locks. |
| Website-detection | Keep a flagged website open past its delay. Repeat with a page that matches only by its content. | Nothing happens, for the address match and for the content match. | The reminder appears after the delay. The tab is closed, the browser is quit and the Mac locks. |
| Extension guard | Quit the Siren Guard extension in the browser, or turn off "Allow in Incognito", and wait past the grace period. | The browser is not quit. | The browser is quit after the grace period. |

Then check the end of the pause:

| Step | Expected |
|------|----------|
| End the pause with **Resume Monitoring Now** while the flagged website is still open and the Extension guard's browser is still running without check-ins. | Website-detection fires after its normal delay. The Extension guard starts a fresh grace period, so the browser is not quit at once. |
| Before the step above, close the flagged website during the pause. | Website-detection does not fire for it after the pause. |
| Turn a Pauseable trigger off during a pause, then on again. | It stays stopped until the pause ends. |

### User Story 3: the choice is kept

| Step | Expected |
|------|----------|
| 1. Set Website-detection to Pauseable. Force Quit Siren Guard, then run `bun start` again. | Website-detection still shows Pauseable. A new pause stops it. |
| 2. Start a 10 minute pause, Force Quit the app, and run `bun start` again. | The menu bar shows the time left from the original end time. Pauseable triggers stay stopped until then. |
| 3. Choose **Reset all settings to default**. | Every trigger shows Not pausable again. |

### User Story 5: transitions

| Step | Expected |
|------|----------|
| 1. Set App-detection to Not pausable. Put a flagged app in front and wait for the reminder's cancel countdown. Start a pause during the countdown. | The countdown is not cancelled. The reminder, the quit and the lock complete. |
| 2. Set App-detection to Pauseable and repeat step 1. | The countdown is cancelled when the pause starts. |
| 3. Set App-detection to Not pausable and put a flagged app in front. Wait one second of its three second delay, then end the pause. | The reminder appears two seconds later, at the time it would have appeared without the pause. It appears once. |
| 4. During a pause, with App-detection on Not pausable and a flagged app in front, switch it to Pauseable. | The running delay is dropped and nothing fires. After the pause it fires after a full delay. |
| 5. During a pause, with App-detection on Pauseable and a flagged app in front, switch it to Not pausable. | The reminder appears after one full delay, while the pause is still running. |

## Hand checks with the companion (Workstream C)

These extend the checks in `specs/001-android-companion/quickstart.md` on the `android-companion` branch.

Preparation: enable LAN pairing on the Mac, pair the phone, and grant Usage Access, Accessibility and Display over other apps. Use a Mac build from the `android-companion` worktree, because only that build serves the snapshot.

| # | Step | Expected |
|---|------|----------|
| 1 | On the Mac, set App-detection to Pauseable and Website-detection to Not pausable. On the phone, tap **Refresh from Mac**. | "Last synced" updates and no error is shown. |
| 2 | Pause monitoring on the phone for 5 minutes. Keep a flagged app in the foreground past its delay. | No overlay appears. |
| 3 | In the same pause, open a matching page in Chrome past the website delay. | The overlay appears after the normal delay. Then Home, then the five minute block. Opening the page again during the block shows the overlay at once. |
| 4 | Keep the flagged app in the foreground and resume monitoring on the phone. | The overlay appears after one full app delay. |
| 5 | During a phone pause, change App-detection to Not pausable on the Mac and refresh the phone. Keep the flagged app in the foreground. | The overlay appears after one full delay, during the pause. |
| 6 | Turn the Mac off, or leave its network. Pause on the phone and repeat steps 2 and 3. | The phone keeps using the modes from its last successful sync. |
| 7 (JSON) | Restart the companion, then repeat step 2. | App-detection is still stopped during the pause. This shows the saved snapshot kept the mode. |
| 8 | If a build without this feature is available, pair it with the current build on the other device. | The sync succeeds and no error is shown. With an older Mac app both detectors stop during a phone pause. With an older companion both detectors also stop. |

## Not checked here

- The exact wording of the pause indicators. It is unchanged and covered by FR-018.
- The timing measurements in SC-001 to SC-003. The automated tests check each case once, with short delays.
- The merge of the two branches. `plan.md` lists the places where it needs a manual resolution.
