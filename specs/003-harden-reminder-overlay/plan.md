# Implementation Plan: Harden Reminder Overlay

**Branch**: `harden-reminder-overlay` | **Date**: 2026-12-19 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-harden-reminder-overlay/spec.md`

## Summary

Today one reflexive click on the fixed bottom-center Continue button dismisses the reminder overlay. Nothing else defends it: Esc, Cmd+W and Cmd+M have no handlers anywhere, a fullscreen exit would shrink it, and the app's own Hide menu command (Cmd+H) hides every Siren Guard window under it (the window is frameless, so close/minimize controls don't exist; there is no menu Close role; quit friction already intercepts Cmd+Q, and the Dock icon is hidden, so those routes are already closed).

This feature hardens dismissal. Each display secretly draws a required Continue click count of 1–10. The button appears at a random fully-visible spot (48 px edge margin, full-screen span) and jumps to a new differing spot after every non-completing click. While the drawn clicks are unmet, the listed escape actions — plus the Hide menu command and any other hide/close route — leave the overlay untouched. A repeating 880 Hz beep sounds for the overlay's whole active period and stops at its close.

Four pieces deliver it, all inside the existing overlay flow:

- **`renderer/reminder/harden.js`** (new, dependency-free, dual-mode: classic-script global for the renderer, CommonJS export for tests) — the count draw, the click requirement, the placement randomizer, and the beep controller. All randomness and timing injectable.
- **`renderer/reminder/reminder.js`** — wires that module into the existing show/countdown/click flow. Completion still rides the unchanged `reminder:complete` IPC; the drawn number never leaves the renderer.
- **`overlay-lockdown.js`** (new, pure, main process) + **`reminder-overlay.js`** — a key classifier for Esc/Cmd+W/Cmd+M/Cmd+H/Cmd+Ctrl+F applied via `before-input-event` while the overlay is active, a prevented `close`, a re-show on `hide`, a borderless screen-sized window on every Space that reclaims focus on blur (no native full-screen Space — UAT round 2), and the new `isOverlayActive()` export.
- **`main.js`** — the app-menu Hide role becomes a guarded custom item that no-ops while the overlay is up.

No IPC channel, payload, preload file, setting, or stored value changes; the consequence pipeline and lock flow are untouched.

## Design

The rules behind each change are in [research.md](./research.md) and the shapes in [data-model.md](./data-model.md). This section lists what changes where, so `tasks.md` can be written from it.

### Renderer: hardening logic (new module)

| File | Change |
|------|--------|
| `renderer/reminder/harden.js` (new) | Dual-mode module (attaches `window.ReminderHarden` when loaded as a `<script>`, assigns `module.exports` when required by tests). Exports `drawRequiredClicks(rng)`, `createClickRequirement(rng)` (draws 1–10 once, `registerClick()` returns whether the requirement is met), `randomButtonPosition(opts, rng)` (uniform, 48 px margin, bounded redraw + 1 px nudge so a placement always differs from `previous`), `createBeepController(deps)` (tone + 1000 ms interval, idempotent start, clean stop), the default Web Audio tone player (880 Hz sine, 180 ms, gain 0.4, lazy context, try/catch, resume-on-interrupt), and the constants of [contracts/reminder-hardening-modules.md](./contracts/reminder-hardening-modules.md). No dependencies. |

### Renderer: overlay flow

| File | Change |
|------|--------|
| `renderer/reminder/index.html` | One line: `<script src="harden.js"></script>` before `reminder.js`. |
| `renderer/reminder/style.css` | `#continue-btn` gains `position: fixed;` and a modest `z-index` so it can be placed anywhere; every existing size/appearance rule stays. The footer keeps the countdown text where it is. |
| `renderer/reminder/reminder.js` | On `reminder:show`: fresh `createClickRequirement()`, `beep.start()`, and the existing resets. When the button becomes active (`updateContinueState`): first random placement, measured via `getBoundingClientRect()` after unhiding. On an enabled Continue click: `registerClick()` → done ⇒ `finishOnce()`; not done ⇒ new random placement; the button keeps moving until the display completes. `finishOnce()` gains `beep.stop()` before the `reminder:complete` invoke. The disabled/hidden-button guard stays, so pre-activation clicks never register (FR-009). `lastPlacement` persists across displays so a display's first placement also differs from the previous display's last (story 3.1). |

### Main process: lockdown

| File | Change |
|------|--------|
| `overlay-lockdown.js` (new) | Pure `shouldBlockOverlayKey(input)`: blocks keydown `escape`, `meta+w`, `meta+m`, `meta+h`, `meta+control+f`; passes everything else (Find, Enter, keyUps). No `electron` import — the FR-012 key matrix is a plain unit test. |
| `reminder-overlay.js` | Module-private `overlayActive`: true in `sendPayload` before `show()`, false in `hideReminder()` *before* hiding and in `destroyReminderWindow()`. Borderless window covering the primary display's full bounds, `fullscreenable: false` (no native full-screen Space), `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, `setAlwaysOnTop(true, 'screen-saver', 1)`. Window wiring: `before-input-event` → `preventDefault()` when active and blocked; `close` → `preventDefault()` when active; `hide` → `show()` + reactivate when active (the safety net for any hide route the menu guard missed); `blur` → bounded refocus (40 ms + 350 ms) while active so switching apps/Spaces cannot take keyboard focus or expose another app. Show covers the primary display and claims activation (`app.focus({ steal: true })` + `focus()`) before sending `reminder:show`. New export `isOverlayActive()`. `show`, `hideReminder`, `destroyReminderWindow` keep their signatures and semantics. |
| `main.js` | `installAppMenu`: `{ role: 'hide' }` becomes a custom item with the same label and `keyEquivalent: 'h'` whose click returns early when `reminderOverlay.isOverlayActive()`, else calls `app.hide()` as today. `hideOthers`/`unhide` roles unchanged (neither hides a Siren Guard window). |

Unchanged on purpose: `reminder-preload.js`, `lock-orchestration.js`, `store.js`, all trigger and consequence modules, the settings UI, the reminder upload/caption semantics, and the Android companion.

### Round 2 (UAT): borderless screen-covering window instead of native full-screen

Operator UAT found that switching Spaces left the overlay behind. Root cause: `fullscreen: true` / `setFullScreen(true)` uses macOS native full-screen, which moves the window onto its own Space; `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` is ineffective on a native full-screen window. The window is now a frameless, transparent, full-display borderless window (primary display bounds, menu bar and Dock areas included) with `fullscreenable: false`, `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, `setAlwaysOnTop(true, 'screen-saver', 1)`, and a blur handler that steals activation back while the overlay is active (two bounded attempts, 40 ms and 350 ms). The native full-screen `leave-full-screen` re-entry and retry timers are removed; `Cmd+Ctrl+F` remains blocked by the key classifier and cannot do anything because the window is not fullscreenable. This also removes the round-1 review warning about a ~1 s windowed recovery gap.

### Tests

| File | Change |
|------|--------|
| `test/reminder-harden.test.js` (new) | Requires `../renderer/reminder/harden.js`. Injected rng/spies cover: count always 1–10, whole range appears, closes only at the drawn clicks; placements within bounds, fully visible, always differing from `previous` (constant-rng adversarial case hits the nudge), spanning both halves over many draws; beep controller — tone on start, ~1/s cadence, stops clean, no tick after stop, idempotent start; constants match the contract. |
| `test/overlay-lockdown.test.js` (new) | Requires `../overlay-lockdown.js`: every listed escape key blocked (with shift/auto-repeat variants); ordinary keys, `Cmd+F`, `Ctrl+F`, clicks-n/a and keyUps pass. |
| `test/reminder-overlay-logic.test.js` | Untouched — the min-watch gating it covers is unchanged. |
| `test/04-lock-orchestration-pipeline.test.js` | Untouched — its `mock.module` of `reminder-overlay.js` (`{ show }`) stays valid; the pipeline sequence it pins is exactly what FR-003 preserves. |
| `test/05-idle-consequence-action.test.js`, `test/11-app-consequence-action.test.js`, `test/website-consequence-action.test.js`, rest of suite | Untouched and must stay green. |

### Documentation

| File | Change |
|------|--------|
| `README.md` | "After a trigger" gains two short paragraphs: the overlay now needs a random 1–10 Continue clicks with the button moving each click, cannot be dismissed early (Esc/Cmd+W/Cmd+M/fullscreen exit/app or Space switch/Hide), and beeps for as long as it is up. |
| `CHANGELOG.md` | Entry under Unreleased stating the hardening; notes that nothing is stored and no setting is added. |

## Technical Context

**Language/Version**: JavaScript, CommonJS, ES2020+; renderer scripts are classic `<script>` files (no bundler, `nodeIntegration: false`). Run by Electron, tested with Bun.

**Primary Dependencies**: `electron` ^43.0.0, `electron-store` ^11.0.2 — both already in use; **nothing added**. Web Audio API is Chromium-built-in.

**Storage**: None for this feature. The drawn count, placements and beep are per-display in-memory state; `store.js`, the config schema and the media dir are untouched; no migration (spec assumption).

**Testing**: `bun run test` (`bun:test` with `mock.module`). The two new test files require the new modules directly — no Electron, no DOM, no audio device needed (rng and timers injected).

**Target Platform**: macOS 12+ desktop (the overlay is a borderless screen-covering window on every Space; not a native full-screen window).

**Project Type**: Desktop app (Electron), with an out-of-scope Android companion.

**Performance Goals**: The button's move is a style-only change landing in the same frame as the click. The beep repeats within ±50 ms of its 1 s cadence. The key filter adds one boolean-and-set check per keydown while active. The overlay's show/hide path is unchanged.

**Constraints**: No new dependencies (project rule). No settings or toggles — count range, beep tone/volume, position bounds are fixed (spec). The system volume and mute state are never touched; audio is best-effort (story 4.5). No IPC channel/payload change. Existing reminder media, caption, min-watch and consequence tests stay green, none deleted (FR-012). Force-quit, logout, power-off stay possible; quit friction unchanged.

**Scale/Scope**: 2 new source modules, 5 edited source files (2 of them one-liners), 2 new test files, 2 doc files. The overlay window and its close/continue flow only.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template, so it defines no gates. As in feature 002, the gates below come from the project's own rules: `.specs-fire/standards/constitution.md`, `coding-standards.md`, `tech-stack.md`, `testing-standards.md`.

| Gate | Before research | After design |
|------|----------------|--------------|
| No new external dependency without approval | PASS. None planned. | PASS. Web Audio is built into Chromium; zero packages added. |
| Plain CommonJS JavaScript, no TypeScript | PASS | PASS. Two new `.js` modules; the renderer module uses a `module`-guard so the same file works as a classic script (see Complexity Tracking). |
| Surgical edits matching surrounding style | PASS | PASS. The renderer flow keeps its existing functions; lockdown handlers are one-liners. |
| Persistence isolated in `store.js` | PASS | PASS. Nothing is persisted by this feature. |
| Bun is the package manager and test runner | PASS | PASS. `bun run test` is the only command added to the workflow (existing). |
| Security-sensitive changes (lock logic, IPC handlers) get additional review | PASS | PASS, flagged: `reminder-overlay.js` window guards, `main.js` menu, and the renderer completion gate touch the lock flow; the IPC handler itself is unchanged. |
| IPC contract changes documented; breaking ones noted in the PR | PASS | PASS. No channel or payload changes — recorded in [contracts/reminder-overlay-ipc.md](./contracts/reminder-overlay-ipc.md). |
| Tests never lock the real screen or write the real settings file | PASS | PASS. New tests are pure-module tests with injected rng/timers. |
| Conventional Commits on a feature branch | PASS | PASS. All work lands on `harden-reminder-overlay`. |
| README kept up to date | PASS | PASS. README and CHANGELOG are in the Design tables. |
| Research, then plan, then execute for changes touching 2+ files | PASS. This plan is that step. | PASS |
| The extension/pairing servers stay untouched | PASS | PASS. No server file changes. |

**Gate result**: PASS. No gate is violated; nothing needs the Complexity Tracking justification beyond the entries below.

## Project Structure

### Documentation (this feature)

```text
specs/003-harden-reminder-overlay/
├── plan.md                            # This file
├── research.md                        # Phase 0 — all decisions resolved
├── data-model.md                      # Phase 1 — the four in-memory entities
├── quickstart.md                      # Phase 1 — automated + manual validation
├── contracts/
│   ├── reminder-overlay-ipc.md        # Unchanged IPC surface + module API + lockdown contract
│   └── reminder-hardening-modules.md  # harden.js / overlay-lockdown.js signatures and rules
└── spec.md
```

`tasks.md` is created by the tasks stage, not by this command.

### Source Code (repository root)

```text
overlay-lockdown.js                  # New. Pure shouldBlockOverlayKey(input).
reminder-overlay.js                  # overlayActive flag, window guards, isOverlayActive().
main.js                              # Guarded Hide menu item (replaces the role).
renderer/reminder/
├── harden.js                        # New. Count draw, requirement, placement, beep controller.
├── index.html                       # One script tag.
├── reminder.js                      # Session wiring: draw on show, move on click, beep lifetime.
└── style.css                        # #continue-btn: position fixed (rest unchanged).
test/
├── reminder-harden.test.js          # New
├── overlay-lockdown.test.js         # New
└── (all existing files untouched)
README.md
CHANGELOG.md
```

**Structure Decision**: No new top-level directory or package. The pure key classifier sits at the root beside the other main-process modules (the codebase's convention, e.g. `quit-guard.js`); the hardening logic sits in `renderer/reminder/` beside the page that uses it, because it must load as a classic script there and be requirable by tests from the same file. Nothing else moves.

```mermaid
flowchart LR
  subgraph renderer [Reminder renderer]
    SHOW[reminder:show] --> REQ[createClickRequirement 1-10]
    SHOW --> BEEP[createBeepController start]
    CD[Countdown ends] --> PLACE[randomButtonPosition]
    CLICK[Continue click] -->|not done| PLACE
    CLICK -->|done| STOP[beep.stop + reminder:complete]
  end
  subgraph main [Main process]
    COMPLETE[reminder:complete handler] --> HIDE[hideReminder overlayActive=false]
    WINGUARDS[Esc / Cmd+W / Cmd+M / Cmd+H / Cmd+Ctrl+F<br/>close / hide / blur-refocus] -->|gated by| ACTIVE
    MENU[Hide menu item] -->|no-op while| ACTIVE
    ACTIVE[overlayActive] -->|true while clicks unmet| LOCKDOWN[overlay stays full-screen, front, sounding]
  end
  STOP --> COMPLETE
```

## Risks

| Risk | Handling |
|------|----------|
| Window-level guards (`before-input-event`, `close`, `hide`, `blur` refocus) and the menu item have no unit tests — they need a live `BrowserWindow`. | Each is a one-liner reading the `overlayActive` flag or the tested `shouldBlockOverlayKey`; the quickstart's manual matrix walks every listed escape action (SC-004) and the real-app validation probes cover the window bounds, level, all-Spaces flag, native-fullscreen refusal, blur refocus and window-server layer. Same trade 002 made for `main.js` wiring. |
| Switching apps or Spaces transiently activates the other app before the blur guard steals focus back (automated probe measured ~60 ms) while the overlay stays on top throughout. | Accepted: the window covers every Space at screen-saver level (macOS can draw the Space/switch animation itself) and the guard returns focus within the activation transition; physical Cmd+Tab/Space switching remains an operator UAT check. |
| The `hide` re-show safety net could fight a future legitimate hide. | The only legitimate hide (`hideReminder`) clears the flag before hiding; `destroy()` at quit bypasses all guards. |
| The beep's `AudioContext` could be blocked by an autoplay policy. | Electron's default is `no-user-gesture-required`, already relied on by today's autoplaying overlay video; the tone player is best-effort try/catch regardless, and a silent beep never blocks the reminder (story 4.5). |
| The dual-mode `module`-guard pattern is new to the codebase. | Recorded below in Complexity Tracking; the guard is three lines and the only way one implementation serves both a classic script tag and `bun test` with no bundler. |
| The button may land over the media or caption at some placements. | Allowed by the spec ("anywhere in the overlay's on-screen area"); the overlay background is dimmed and the button is z-indexed above, so it stays visible and clickable. |
| A fresh worktree's `bun run test` fails on the gitignored `config.js`. | Documented as a quickstart prerequisite; discovered and verified during planning (baseline green after copying it). |
| Cmd+H label drift: the custom menu item must render like the role it replaces. | Same label text (`Hide ${app.name}`) and key equivalent; verified in the quickstart menu check. |

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Dual-mode guard in `renderer/reminder/harden.js` (new pattern) | The renderer has no bundler and `nodeIntegration: false`, so the page needs a classic-script global; FR-012 requires the *shipped* logic under test, and tests need `module.exports`. One file with a 3-line guard serves both. | Duplicating the logic inside the test file (the `reminder-overlay-logic.test.js` precedent) tests a copy that drifts; adding a bundler or test DOM violates the no-new-dependencies rule. |
| A second new module, `overlay-lockdown.js`, for one function | `main.js` and `reminder-overlay.js` cannot be unit-tested (both need `electron` at import), so the FR-012 escape-key matrix needs a pure, requirable home. | Inlining the classifier in `reminder-overlay.js` would leave every listed escape action untested automatically. |
| Replacing the `hide` menu **role** with a custom item | A role's behavior cannot be intercepted; the overlay-active check must live in a click handler to block the one-key Hide bypass (spec's flagged extension). | Disabling the item wholesale while active changes the menu's look mid-reminder and still needs the same check somewhere. |
| Injected `rng`/timers on every hardening function | Deterministic tests for the count range, the differ-from-previous rule (adversarial constant rng) and the beep cadence; no test-only globals. | Testing `Math.random` outcomes statistically is flaky; untestable timing leaves FR-008 uncovered. |

## Phase 0 and Phase 1 outputs

- [research.md](./research.md): all seven research tasks resolved — count drawn in the renderer, 48 px-margin placement rule with a differ guarantee, Web Audio 880 Hz/180 ms/1 s beep, per-route lockdown mechanisms (kiosk rejected), the dual-mode testability pattern, compatibility verification, and a green test baseline (including the worktree `config.js` prerequisite).
- [data-model.md](./data-model.md)
- [contracts/reminder-overlay-ipc.md](./contracts/reminder-overlay-ipc.md)
- [contracts/reminder-hardening-modules.md](./contracts/reminder-hardening-modules.md)
- [quickstart.md](./quickstart.md)
