# Quickstart: Android Pause Friction Scaling and Relapse Breathing Window

**Feature**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

How to prove the feature works end-to-end: the automated suites on both platforms first, then the manual walkthroughs (the Mac setting, the phone's scaled waits, and the breathing window on a real relapse). Implementation details live in [plan.md](./plan.md); rules and shapes in [data-model.md](../data-model.md) and the [contracts](./contracts/).

## Prerequisites

- **Desktop worktree**: `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/pause-friction-breathing-window` (branch `pause-friction-breathing-window`). Bun installed (`bun` on PATH).
- **Machine-local `config.js`**: a fresh worktree has no `config.js` (it is gitignored), and 4 test files fail to import `./config` without it. Copy it from the main checkout before running anything: `cp /Users/emad/Projects/playground/sirenGuard/config.js ./config.js` (or from `config.example.js`, adjusting the port). Verified baseline after the copy: 224 + 21 pass, 0 fail.
- **Android worktree**: `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion` (branch `android-companion`). JDK + Android SDK for `./gradlew`; `adb` on PATH.
- **The operator's phone** connected over USB-C (`adb devices` shows `R5CT50ZANQZ`), paired with the Mac app (Settings → Pairing / the phone's Pairing screen), with Usage Access + Chrome accessibility + Display-over-other-apps permissions granted.
- A flagged app and a flagged Chrome page configured on the Mac (Settings → Triggers / Android apps list), and reminder media or at least a caption set.

## 1. Automated suites (run both, all must pass)

### Desktop (Mac setting + snapshot sync)

```bash
cd /Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/pause-friction-breathing-window
bun run test
```

Expected: the full suite passes, including the new/extended cases —

- `test/00-store.test.js`: `reminder.breathingWindowSec` defaults to 5; a whole 1–30 saves; 0 / 45 / 2.5 / non-numbers are refused and keep the last valid value; reset returns 5.
- `test/pairing-server.test.js`: `buildSnapshot()` always includes `reminder.breathingWindowSec` (default 5, synced value carried, out-of-range store values normalized) — the wire contract of [contracts/snapshot-breathing-window.md](./contracts/snapshot-breathing-window.md).
- Untouched and green: `friction-gate.test.js` (the Mac rule is unchanged — FR-017), `pause-behavior.test.js`, `re-entry-block.test.js`, `reminder-*` tests, the rest of the suite.

### Android companion (JVM unit tests)

```bash
cd /Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion/android
./gradlew test
```

Expected: the whole unit-test suite passes, including —

- `FrictionGateCountdownTest` (new): 5/10/15/20/30 minutes → 5/10/15/20/30 s; cap above 30; invalid → 30; quit default 30 ([contracts/companion-pause-wait-and-breathing-window.md](./contracts/companion-pause-wait-and-breathing-window.md) §1).
- `BreathingWindowTest` (new) + the updated `ConsequenceWiringTest` / `ReEntryBlockTest`: relapse arms silently, expiry fires, leave cancels, no restart/extension, fresh window on return, Pauseable discards / Not-pausable continues (contract §2–§4).
- `ReminderCopy` breathing-window reading rule: missing → 5, 1–30 → as-is, below 1 or fractional → 1, above 30 → 30.
- Untouched and green: `DelayThenFireTest`, `PauseModeWiringTest`, `ReminderSkipGateTest`, `PauseBehaviorTest`, `HostnameMatchTest`.

## 2. Manual: the Mac setting (US2, no relapse needed)

1. `bun start` the Mac app → Settings → Reminder. Below the caption/phrase fields: **Breathing window (seconds)** showing `5` on a fresh config.
2. Enter `12` → the saved indicator appears immediately (no save button). Leave and reopen Settings → still 12. Quit and relaunch the app → still 12.
3. Enter `0`, then `45`, then `2.5` → each refused: the field keeps `12` and shows the inline error.
4. Reset settings → the field is back at `5`.
5. On the phone, tap **Refresh from Mac** → the sync succeeds; the value is now in the phone's snapshot (verified by the relapse test below).

## 3. Manual: scaled pause waits on the phone (US1)

1. Build and install: `./gradlew assembleDebug && adb install -r app/build/outputs/apk/debug/app-debug.apk`.
2. On the phone's status screen tap **Pause monitoring** and choose **5 minutes** → the dialog's countdown starts at **5**; with a Mac phrase set, the phrase is still required; Confirm unlocks after 5 s.
3. Cancel, then repeat for 10, 15, 20, 30 minutes → countdowns 10, 15, 20, 30.
4. Tap **Quit monitoring** → its countdown still starts at **30** (unchanged).
5. Confirm a pause → the pause indicator and Resume work exactly as before.

## 4. Manual: the breathing window on a real relapse (US3/US4)

With the breathing window synced at 10 s (step 2.2):

1. Open the flagged app long enough to trigger the reminder normally (no block active → the usual delay-then-fire, overlay as today). Skip it → Home, five-minute block running.
2. **Leave-prevents**: re-open the same flagged app → **nothing appears** (silent window). Press Home within the 10 s → no overlay ever appears; the block just keeps running.
3. **Expiry-fires**: re-open the same flagged app and stay → the overlay appears when the window expires (within ~1 s of 10 s), with the usual media/caption, skip gate, Home, and the block restarting.
4. **Chrome**: repeat 2–3 with the matching page: re-open it (silent), close the tab or navigate away inside 10 s (no overlay), then stay on it (overlay at expiry, existing flow).
5. Optional pause check: start the window (step 2), then pause monitoring — with the app detector Pauseable no overlay appears; a Not-pausable website window can still expire and show the overlay during the pause.

## 5. Compatibility spot-checks (FR-008, SC-006)

- Sync from a Mac build without the field (or temporarily delete `reminder.breathingWindowSec` from the phone's saved `snapshot.json` before restart) → the phone relapses with the 5-second default and the sync succeeds.
- Change the window on the Mac while a window is running on the phone → the running window keeps its original length; the new value applies after the phone's next successful refresh.

## Expected outcome

All suites green on both platforms, the setting round-trips and refuses out-of-range entries, the phone's waits match the pause minutes with quit still at 30, and every relapse breathes silently first — leaving prevents the overlay, staying fires it, and everything downstream (overlay content, skip gate, Home, five-minute block) behaves exactly as before.
