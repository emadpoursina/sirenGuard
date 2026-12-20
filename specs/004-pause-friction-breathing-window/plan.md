# Implementation Plan: Android Pause Friction Scaling and Relapse Breathing Window

**Branch**: `pause-friction-breathing-window` (Mac desktop, from `master` `ba0969c`) + `android-companion` (phone, worktree `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/android-companion`) | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/004-pause-friction-breathing-window/spec.md`

## Summary

Two independent changes, one per platform.

On the phone, the pause confirmation wait stops being a flat 30 seconds: a pause of N minutes waits N seconds — one wait-second per pause-minute, capped at 30, exactly the rule the Mac's `friction-gate.js` already enforces — while every non-pause gate (quit monitoring) keeps the full 30-second wait.

Also on the phone, a relapse — the same flagged app or matching Chrome page detected while its five-minute re-entry block is active — no longer slams the reminder overlay over the screen instantly. It silently runs a breathing window first (whole seconds 1–30, default 5, configured on the Mac and synced in the pairing snapshot). Leaving the app or the page during the window cancels everything; still there at expiry, the overlay appears and today's relapse flow applies unchanged. The window is a pending fire: the existing leave/pause/stop callbacks cancel it, a Pauseable pause discards it, a Not-pausable one lets it expire.

On the Mac, the only addition is the setting — Settings → Reminder gains a "Breathing window (seconds)" field, saved immediately like the caption, refusing anything but a whole 1–30 — and the snapshot field that carries it. The Mac's own pause friction, reminder and re-entry behavior are untouched.

Four pieces deliver it:

- **Mac setting + wire field** — `store.js` (default 5, never stores out-of-range), `renderer/sections/reminder.js` (the field, immediate save, refuse invalid), `pairing-server.js` (`reminder.breathingWindowSec` in the v1 snapshot).
- **Phone pause scaling** — `ui/FrictionGate.kt` (pure `countdownSecForPause`, a defaulted `countdownSec` parameter) + one line in `ui/StatusActivity.kt`.
- **Phone breathing window** — `consequence/BreathingWindow.kt` (new, passive wall-clock state machine in the `DelayThenFire` style) wired into `consequence/ConsequenceController.kt`'s relapse branch; `detection/MonitorRuntime.kt` passes the synced seconds.
- **Phone snapshot model** — `snapshot/SnapshotModels.kt` (`ReminderCopy.breathingWindowSec`, default 5, pure reading rule, `toJson` round-trip).

Rules and shapes: [research.md](./research.md) (decisions), [data-model.md](./data-model.md) (entities + state machine), [contracts/snapshot-breathing-window.md](./contracts/snapshot-breathing-window.md) (wire), [contracts/companion-pause-wait-and-breathing-window.md](./contracts/companion-pause-wait-and-breathing-window.md) (module contracts).

## Design

### Mac desktop — branch `pause-friction-breathing-window` (this worktree)

| File | Change |
|------|--------|
| `store.js` | `defaultReminder()` gains `breathingWindowSec: 5`. New exported pure `normalizeBreathingWindowSec(value, fallback)` — whole 1–30 → value, anything else → fallback. `setReminder()` runs it after the merge, so an invalid partial keeps the previous valid value and nothing outside 1–30 is ever stored (FR-005, FR-006). `resetSettings()` already clears the store → the default 5 returns with no extra code. |
| `renderer/sections/reminder.js` | New field below the confirmation phrase: `<input id="reminder-breathing-window" type="number" min="1" max="30" step="1">` labeled "Breathing window (seconds)". `syncFromSettings` sets it from `settings.reminder.breathingWindowSec`. On `change`: whole 1–30 → `window.dashboard.updateSettings({ reminder: { breathingWindowSec } })` (immediate save; the shared saved indicator already fires in `renderer/settings.js`); anything else → inline error text, the field reverts to the last valid value, nothing sent (US2/AC2–AC3). |
| `pairing-server.js` | `buildSnapshot()` adds `breathingWindowSec` to the nested `reminder` object, normalized through the store helper — the wire always carries a whole 1–30 even from a hand-edited config (FR-007). `schemaVersion` stays `1`; no other field, route or auth behavior moves. |
| `README.md` | The reminder-settings section gains the new field, its range and default, and one line on what the phone does with it. |
| `CHANGELOG.md` | Unreleased entry: the breathing-window setting, the snapshot field, and the phone-side behavior summary. |

Unchanged on purpose: `friction-gate.js` (the Mac's own scaling is the reference, FR-017), `pause-behavior.js`, `re-entry-block.js`, `reminder-overlay.js`, `main.js`/IPC (the existing `updateSettings` partial path already carries reminder fields), and all Android sources on this branch — the phone work happens on `android-companion`.

### Android companion — branch `android-companion` (worktree `…/.speckit-worktrees/sirenGuard/android-companion`)

| File | Change |
|------|--------|
| `android/app/src/main/java/com/sirenguard/companion/ui/FrictionGate.kt` | New pure `countdownSecForPause(minutes: Int): Int` — positive → `min(COUNTDOWN_SEC, minutes)`, else `COUNTDOWN_SEC` (FR-001–FR-004, mirroring the desktop rule). `request()` gains `countdownSec: Int = COUNTDOWN_SEC`; the countdown `TextView` and the unlock runnable use it. Phrase check and unlock mechanism untouched (US1/AC7). |
| `android/app/src/main/java/com/sirenguard/companion/ui/StatusActivity.kt` | `showPausePicker()` passes `FrictionGate.countdownSecForPause(minutes)` into `FrictionGate.request(...)`. The quit call site stays byte-identical (default 30, US1/AC8). |
| `android/app/src/main/java/com/sirenguard/companion/consequence/BreathingWindow.kt` (new) | Passive per-identity wall-clock window, `DelayThenFire`-shaped: `onRelapse(identityKey, nowMs, windowSec)` arms at the first observation, never restarts/extends on continued presence, returns true only at expiry (then resets); a different identity re-arms; `reset()` cancels. Pure JVM state, no Android imports. |
| `android/app/src/main/java/com/sirenguard/companion/consequence/ConsequenceController.kt` | Fields `appBreath`/`siteBreath`. `observe()` gains `breathingWindowSec: Int = 5`. Relapse branch: if `block.overlayVisible` → return false (one-overlay rule, no window arms); else reset that detector's `DelayThenFire` and return `breath.onRelapse(...)` instead of firing immediately (FR-009). Non-relapse branch: reset that detector's window, then today's delay-then-fire. `onAppLeftForeground`/`onSiteLeftForeground`/`resetDelay`/`reset` also reset the windows — the existing cancellation paths carry FR-010 and FR-015 (Pauseable discards; Not-pausable keeps observing, so its window can expire mid-pause). `completeEpisode`, `ReEntryBlock`, the five-minute duration: untouched (FR-016). |
| `android/app/src/main/java/com/sirenguard/companion/detection/MonitorRuntime.kt` | The two `consequence.observe(...)` call sites pass `snapshot.reminder.breathingWindowSec`. Nothing else: `fire()`, the overlay, the Home fallback and the no-permission toast stay as today. |
| `android/app/src/main/java/com/sirenguard/companion/snapshot/SnapshotModels.kt` | `ReminderCopy` gains `breathingWindowSec: Int = 5`, a pure companion reader (`absent → 5`; whole 1–30 → as-is; below 1 or not whole → 1; above 30 → 30 — FR-008), `fromJson` wiring (raw double so org.json cannot truncate a fraction), and `toJson` writes the field so the saved offline snapshot round-trips it across restarts. |

Unchanged on purpose: `PauseController.kt` (the pause itself), `DelayThenFire.kt`, `ReEntryBlock.kt`, `ReminderOverlay.kt`, `SnapshotStore.kt`, `UsageMonitor.kt`, `ChromeAccessibilityService.kt`, `WebsiteMonitor.kt`.

### Tests

**Desktop** (`bun run test` in this worktree):

| File | Change |
|------|--------|
| `test/00-store.test.js` | New cases: default 5; valid set persists and reads back; 0 / 45 / 2.5 / `'abc'` / `null` refused keeping the last valid value; `resetSettings` → 5. The existing electron-store stub keeps tests off the real config file. |
| `test/pairing-server.test.js` | Extend the snapshot assertions: `reminder.breathingWindowSec` present and equal to the store value; default 5 when the reminder lacks it; normalized when the (injected) store value is out of range — this file pins the wire contract of [contracts/snapshot-breathing-window.md](./contracts/snapshot-breathing-window.md). |
| `test/friction-gate.test.js`, `test/pause-behavior.test.js`, `test/re-entry-block.test.js`, `test/reminder-*.test.js`, rest of suite | Untouched and must stay green — the Mac's own friction, pause, re-entry and overlay behavior do not change (FR-017, US5/AC6). |

**Android** (`./gradlew test` in `…/android-companion/android`):

| File | Change |
|------|--------|
| `…/ui/FrictionGateCountdownTest.kt` (new) | 5/10/15/20/30 → matching seconds; a value above 30 → 30; 0/negative → 30; `COUNTDOWN_SEC` default stays 30 (FR-001–FR-004, SC-001/SC-002). |
| `…/consequence/BreathingWindowTest.kt` (new) | Arm on first relapse; continued presence neither restarts nor extends (FR-013); expiry fires and resets; a different identity re-arms; `reset()` cancels; expiry granularity is wall-clock, not tick-count. |
| `…/consequence/ConsequenceWiringTest.kt` | Update `a website relapse during the block fires immediately` to the new contract: the +500 ms relapse observation returns false (silent window armed) and a later observation past the configured window returns true — same scenario, same boundary, new pinned behavior (FR-009; see research.md decision 8). Add: app relapse arms then fires; leave-during-window cancels with no block restart; relapse while overlay showing neither arms nor fires; Pauseable discard vs Not-pausable expiry during pause (FR-015). |
| `…/consequence/ReEntryBlockTest.kt` | Update `relapse on the same identity shows the overlay immediately` the same way (block primitives `isRelapse`/`isBlocked`/expiry assertions unchanged — FR-016). |
| `…/snapshot/` new `ReminderCopyBreathingWindowTest.kt` | The reading rule table (missing → 5, 1–30 → as-is, below 1 / fractional → 1, above 30 → 30) and the data-class default; `toJson` includes the field. |
| `DelayThenFireTest`, `PauseModeWiringTest`, `ReminderSkipGateTest`, `PauseBehaviorTest`, `HostnameMatchTest` | Untouched and must stay green (FR-018, SC-007). |

### Documentation

| File | Change |
|------|--------|
| `README.md` (both branches carry the product README; edited on the desktop branch) | New reminder setting + one paragraph on the phone's scaled pause wait and relapse breathing window, cross-referencing the setting. |
| `CHANGELOG.md` | Unreleased entries for the desktop setting/snapshot field and the companion behavior. |

## Technical Context

**Language/Version**: Desktop — JavaScript, CommonJS, ES2020+, Electron 43 renderer + main; tested with Bun. Phone — Kotlin, minSdk per `android/app/build.gradle.kts`, JUnit 4.13.2 JVM tests.

**Primary Dependencies**: `electron` ^43, `electron-store` ^11 (desktop, existing); Android SDK/Gradle wrapper (phone, existing). **Nothing added on either side.**

**Storage**: Desktop — the existing electron-store `reminder` object gains one integer. Phone — the existing app-private `snapshot.json` gains one field via the `Snapshot.toJson()` round-trip; the breathing window and pause wait themselves are in-memory only.

**Testing**: `bun run test` (desktop, `bun:test` with `mock.module`); `./gradlew test` (phone JVM unit tests); on-device UAT via `adb install -r` on the USB-connected phone (`R5CT50ZANQZ`). The fresh worktree needs the gitignored machine-local `config.js` copied in first (see [quickstart.md](./quickstart.md) prerequisites; baseline verified green: 224 + 21 pass, 0 fail).

**Target Platform**: macOS 12+ (Electron desktop) and the paired Android phone (companion app).

**Project Type**: Desktop app + Android companion, paired over LAN HTTP (`GET /v1/snapshot`), one repo, two long-lived branches.

**Performance Goals**: The breathing window adds one integer comparison per detection poll (1 s cadence); the overlay appears within ≤1 s of expiry — the same granularity as the existing delay-then-fire timers. The Mac field adds one JSON integer per snapshot.

**Constraints**: No new dependencies. `schemaVersion` stays 1. Mac behavior unchanged beyond the setting (FR-017). Five-minute block, overlay content, min-watch, one-overlay rule, permission fallback unchanged (FR-016). Offline snapshot behavior preserved (FR-007). No countdown or indicator on the phone during the window (FR-014). The window is not editable on the phone.

**Scale/Scope**: 5 edited source files + 2 doc files (desktop); 1 new + 4 edited Kotlin files (phone); 2 extended + 2 rewritten-assertion test files (desktop) and 3 new + 2 updated test files (phone). Two branches, one wire field defined identically on both.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template, so it defines no gates. As in features 002 and 003, the gates come from the project's own rules: `.specs-fire/standards/constitution.md`, `coding-standards.md`, `tech-stack.md`, `testing-standards.md`.

| Gate | Before research | After design |
|------|-----------------|--------------|
| No new external dependency without approval | PASS. None planned. | PASS. Zero packages added on either platform. |
| Plain CommonJS on the desktop; Kotlin on the phone, matching surrounding style | PASS | PASS. One store helper, one renderer field handler, one pure Kotlin class — no patterns the codebase does not already use. |
| Surgical edits; persistence isolated in `store.js` (desktop) | PASS | PASS. One integer into the existing `reminder` object through the existing `setReminder`/`updateSettings` paths. |
| Security-sensitive changes (lock logic, IPC handlers) get additional review | PASS | PASS, flagged for review: `pairing-server.js` (a LAN-served payload) — but the change is one normalized integer inside an existing authenticated route; no handler, route or auth logic is touched. The phone's `SnapshotModels.kt` parse follows the tolerant-reader precedent. |
| Breaking IPC/contract changes documented; breaking ones noted in the PR | PASS | PASS. The snapshot change is additive and optional-and-defaulting, documented in [contracts/snapshot-breathing-window.md](./contracts/snapshot-breathing-window.md); no preload/IPC channel changes. The two rewritten relapse test assertions are noted in research.md decision 8 and belong in the PR description. |
| Conventional Commits on feature branches, PR review, no self-merge | PASS | PASS. Desktop on `pause-friction-breathing-window`, phone on `android-companion`. |
| Tests never lock the real screen or write the real settings file | PASS | PASS. Store tests keep the electron-store stub; phone tests stay pure-JVM with injected `nowMs`. |
| README kept up to date | PASS | PASS. README + CHANGELOG are in the Design tables. |
| Research → plan → execute for 2+ file changes | PASS. This plan is that step. | PASS |

**Gate result**: PASS. No gate is violated; Complexity Tracking needs no justification entries.

## Project Structure

### Documentation (this feature)

```text
specs/004-pause-friction-breathing-window/
├── plan.md                                             # This file
├── research.md                                         # Phase 0 output
├── data-model.md                                       # Phase 1 output
├── contracts/
│   ├── snapshot-breathing-window.md                    # Wire contract (Mac ↔ phone)
│   └── companion-pause-wait-and-breathing-window.md    # Phone module contracts
├── quickstart.md                                       # Validation guide
└── checklists/requirements.md                          # (from /speckit.checklist)
```

### Source code

Two working trees, both from `master` `ba0969c` — the wire field is the only definition duplicated on both branches.

```text
# Desktop — …/.speckit-worktrees/sirenGuard/pause-friction-breathing-window
store.js                          # + breathingWindowSec default/normalize
renderer/sections/reminder.js     # + the settings field
pairing-server.js                 # + snapshot reminder.breathingWindowSec
test/00-store.test.js             # + setting cases
test/pairing-server.test.js       # + wire cases

# Phone — …/.speckit-worktrees/sirenGuard/android-companion
android/app/src/main/java/com/sirenguard/companion/
├── ui/FrictionGate.kt            # + countdownSecForPause, countdownSec param
├── ui/StatusActivity.kt          # pause call passes the scaled wait
├── consequence/BreathingWindow.kt        # NEW
├── consequence/ConsequenceController.kt # relapse branch → window
├── detection/MonitorRuntime.kt   # passes synced windowSec
└── snapshot/SnapshotModels.kt   # + ReminderCopy.breathingWindowSec
android/app/src/test/java/com/sirenguard/companion/
├── ui/FrictionGateCountdownTest.kt              # NEW
├── consequence/BreathingWindowTest.kt           # NEW
├── consequence/ConsequenceWiringTest.kt        # relapse assertion → window
├── consequence/ReEntryBlockTest.kt              # relapse assertion → window
└── snapshot/ReminderCopyBreathingWindowTest.kt  # NEW
```

**Structure Decision**: the repo is a single project (Electron desktop at the root, Kotlin companion under `android/`) with two long-lived branches carrying the two platforms' work — the arrangement features 001 and 002 already established; this feature follows it rather than introducing a new layout.

## Complexity Tracking

No constitution violations to justify.
