# Tasks: Harden Reminder Overlay (Random Continue Clicks, Moving Button, Lockdown, Beep)

**Input**: Design documents from `/specs/003-harden-reminder-overlay/` (worktree `/Users/emad/Projects/playground/.speckit-worktrees/sirenGuard/harden-reminder-overlay`, branch `harden-reminder-overlay`)

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/reminder-overlay-ipc.md, contracts/reminder-hardening-modules.md, quickstart.md — all present.

**Tests**: Included. FR-012 and SC-006 in spec.md explicitly require new automated tests covering the drawn count range, the close-only-at-required-clicks rule, the button's per-display and per-click movement including left/right, the beep's start and stop with the overlay's lifetime, and the blocking of every listed escape action. The two new test files require the new modules directly — no Electron, no DOM, no audio device (rng and timers injected).

**Organization**: Tasks are grouped by user story (US1 P1, US2 P1, US3 P2, US4 P2, US5 P3, in that order). One workstream — the desktop app in this worktree; the Android companion is out of scope.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (US1–US5)
- File paths are relative to the worktree root
- Function names, constants and export names are fixed in contracts/reminder-hardening-modules.md and contracts/reminder-overlay-ipc.md. Do not rename them
- No IPC channel, payload or preload file changes (contracts/reminder-overlay-ipc.md records the unchanged surface); the drawn count never crosses the IPC boundary (FR-001)

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Record the pre-feature baseline the whole suite must stay green against (quickstart.md §Prerequisites, research.md §7)

- [X] T001 Prepare the worktree and record its baseline: confirm the gitignored `config.js` is present in the worktree root (if a fresh checkout lacks it, `cp /Users/emad/Projects/playground/sirenGuard/config.js ./` — it stays untracked) and run `bun run test` — expect 198 pass across the 19 existing files in the script's first command plus 21 pass in `test/04-lock-orchestration-pipeline.test.js` (the script's second command), 219 total, 0 fail; this is the suite SC-006 requires to stay green, none deleted or weakened

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The shared dual-mode hardening module and its delivery path. Blocks the renderer stories (US1, US3, US4); US2 needs neither file and may start alongside this phase once Setup is done.

**⚠️ CRITICAL**: `renderer/reminder/harden.js` must exist and be loaded by `renderer/reminder/index.html` before any renderer story can be wired.

- [X] T002 Create `renderer/reminder/harden.js` (new): a dependency-free dual-mode module — it attaches its API to `window.ReminderHarden` when loaded as a classic `<script>` and assigns `module.exports` when a `module` object exists (bun test), one implementation serving both homes (plan.md Complexity Tracking; the renderer has no bundler and `nodeIntegration: false`) — defining exactly the constants of contracts/reminder-hardening-modules.md: `REQUIRED_CLICKS_MIN` = 1, `REQUIRED_CLICKS_MAX` = 10, `POSITION_MARGIN_PX` = 48, `BEEP_FREQUENCY_HZ` = 880, `BEEP_DURATION_MS` = 180, `BEEP_INTERVAL_MS` = 1000, `BEEP_GAIN` = 0.4; no behavior yet — the stories add the functions
- [X] T003 Edit `renderer/reminder/index.html`: add `<script src="harden.js"></script>` immediately before the existing `<script src="reminder.js"></script>` so the page consumes the global (depends on T002)

**Checkpoint**: The module exists with the contract constants and the page loads it; the Phase 1 baseline still green.

---

## Phase 3: User Story 1 - A reminder takes a random number of Continue clicks (Priority: P1) 🎯 MVP

**Goal**: Each reminder display secretly draws a required Continue click count of 1–10 inclusive; the overlay closes only after that many active-button clicks, and today's consequence-then-lock flow proceeds unchanged (FR-001, FR-002, FR-003, FR-011).

**Independent Test**: Trigger Manual Click → Lock, let the countdown end, then click Continue and keep counting: the overlay stays open after some clicks and always closes by the tenth; across several reminders the number varies and nothing on screen shows it (quickstart scenario 2).

### Tests for User Story 1 (written first, failing before implementation)

- [X] T004 [P] [US1] Write `test/reminder-harden.test.js` (new) and watch it fail: require `../renderer/reminder/harden.js`; with an injected `rng` cover — the drawn count is always an integer in "1–10 inclusive" (FR-001); every value in 1–10 appears across enough draws with no fixed repeating sequence (SC-001); `createClickRequirement(rng)` draws once at creation and `registerClick()` returns `false` for every click before the drawn one and `true` only on the completing click, so a requirement is always completable, never stuck (SC-002, SC-007); the requirement exposes no other member — no getter reveals the drawn or remaining count (data-model §1); the module's constants equal the contract values (contracts/reminder-hardening-modules.md)

### Implementation for User Story 1

- [X] T005 [US1] Implement `drawRequiredClicks(rng = Math.random)` and `createClickRequirement(rng = Math.random)` in `renderer/reminder/harden.js` per contracts/reminder-hardening-modules.md: uniform over `REQUIRED_CLICKS_MIN`–`REQUIRED_CLICKS_MAX` ("`requiredClicks` | integer 1–10 inclusive | Drawn uniformly at random once per reminder display"); the requirement draws once at creation, `registerClick()` decrements the remaining count and returns `true` only on the click that completes it, and no other member exists (FR-001, FR-002). Depends on T004, T002
- [X] T006 [US1] Wire the requirement into `renderer/reminder/reminder.js`: in the `window.reminderOverlay.onShow` handler create a fresh requirement via `window.ReminderHarden.createClickRequirement()` beside the existing resets (`completed = false`, `minWatchMet = false`, …) — one draw per display; in the `continueBtn` click handler — keeping its `if (!continueBtn.disabled)` guard so clicks on the disabled/hidden button during the countdown never register (FR-009) — call `registerClick()`: `true` ⇒ `finishOnce()` exactly as today; `false` ⇒ return without completing so the overlay stays open. `finishOnce()`'s `window.reminderOverlay.complete()` invoke and everything after it are unchanged (FR-003; contracts/reminder-overlay-ipc.md §2). Depends on T005

**Checkpoint**: The count varies over 1–10 across displays, the overlay closes only at the drawn clicks, and the consequence-then-lock flow is unchanged; quickstart scenario 2 passes on a real run.

---

## Phase 4: User Story 2 - The overlay stays put until the clicks are done (Priority: P1)

**Goal**: While the overlay is active with the drawn clicks unmet, Esc, Cmd+W, Cmd+M, window close/minimize controls, full-screen exit, the app's Hide menu command and any other hide route leave the overlay full-screen and in front; completing the clicks returns the Mac to normal (FR-006, FR-007).

**Independent Test**: With a reminder up and the clicks incomplete, press Esc, Cmd+W, Cmd+M, look for close/minimize controls (none — frameless), press Cmd+Ctrl+F, open the app menu → Hide, switch apps and Spaces: after each attempt the overlay still covers the screen and the previous window has not returned (quickstart scenario 1). Works independently of the click count.

### Tests for User Story 2 (written first, failing before implementation)

- [X] T007 [P] [US2] Write `test/overlay-lockdown.test.js` (new) and watch it fail: require `../overlay-lockdown.js`; cover the full matrix of contracts/reminder-hardening-modules.md §2 — blocked: `Escape` (any modifiers), `Cmd+W` (`meta` + `w`, with shift and auto-repeat variants), `Cmd+M`, `Cmd+H`, `Cmd+Ctrl+F` (`meta` + `control` + `f`); passed: plain letters, Enter, Tab, Space, `Cmd+F` (Find), `Ctrl+F`, and every `keyUp`/non-keydown type (SC-004's input half, FR-006)

### Implementation for User Story 2

- [X] T008 [US2] Create `overlay-lockdown.js` at the repository root (beside `quit-guard.js` and the other main-process modules): pure CommonJS, no `electron` import, exporting `shouldBlockOverlayKey(input)` — returns `true` exactly for the blocked matrix above, applied only to keydowns (`keyDown`/`rawKeyDown`, including auto-repeats); "The 'overlay is active' condition is not this function's concern". Depends on T007
- [X] T009 [US2] Edit `reminder-overlay.js`: add the module-private `overlayActive` flag — "`true` from just before `reminderWindow.show()` on each display; `false` in `hideReminder()` *before* hiding (the one legitimate hide), and in `destroyReminderWindow()`" (data-model §3) — set it in `sendPayload` before `reminderWindow.show()`, clear it in `hideReminder()` before hiding and in `destroyReminderWindow()`, and export `isOverlayActive()`. Wire the window-level guards while active (contracts/reminder-overlay-ipc.md §4): `reminderWindow.webContents` `before-input-event` → `event.preventDefault()` when `shouldBlockOverlayKey(input)` (require `./overlay-lockdown`); `close` → `event.preventDefault()`; `leave-full-screen` → `setFullScreen(true)` + `focus()`; `hide` → `show()` + `focus()` (the safety net for any hide route the menu guard missed). `show`, `hideReminder`, `destroyReminderWindow` keep their signatures and semantics; `registerIpc` is unchanged. Depends on T008
- [X] T010 [US2] Edit `main.js` `installAppMenu()`: replace the `{ role: 'hide' }` item in the app-name submenu with a custom item with the same rendered label (`Hide ${app.name}`) and `keyEquivalent: 'h'` whose click returns early when `reminderOverlay.isOverlayActive()` and otherwise calls `app.hide()` as today; leave `{ role: 'hideOthers' }` and `{ role: 'unhide' }` as roles — neither hides or closes a Siren Guard window (spec Assumptions, the flagged extension). Depends on T009 (the new export)

**Checkpoint**: The lockdown matrix passes on a real run; every guard is inert once the overlay completes.

---

## Phase 5: User Story 3 - The Continue button moves to a random spot every time (Priority: P2)

**Goal**: The Continue button appears at a random fully-visible spot when it becomes active, jumps to a new differing random spot after every non-completing click, and over many placements spans the whole overlay — left, right, up, down — with today's label, size and appearance (FR-004, FR-005).

**Independent Test**: Note where Continue sits after the countdown, click it — it has moved; click again — moved again; over several displays placements reach both halves and the button is always fully visible (quickstart scenario 3).

### Tests for User Story 3 (written first, failing before implementation)

- [X] T011 [P] [US3] Extend `test/reminder-harden.test.js` and watch the new tests fail: `randomButtonPosition({ viewportWidth, viewportHeight, buttonWidth, buttonHeight, margin = POSITION_MARGIN_PX, previous = null }, rng)` — placements are integers inside "`left ∈ [48, viewportWidth − buttonWidth − 48]`, `top ∈ [48, viewportHeight − buttonHeight − 48]` (POSITION_MARGIN_PX = 48)" (data-model §2), never negative, never past the viewport; every placement differs from `previous` on at least one axis — including the adversarial constant-rng case that exhausts the bounded redraws and must hit the 1 px nudge; a viewport too small for the margins clamps to a single valid spot or centers, never a negative coordinate; across many draws the placements span both the left and the right half and the top and the bottom half (SC-003)

### Implementation for User Story 3

- [X] T012 [P] [US3] Implement `randomButtonPosition(opts, rng = Math.random)` in `renderer/reminder/harden.js` per contracts/reminder-hardening-modules.md: uniform integer draws over `left ∈ [margin, viewportWidth − buttonWidth − margin]`, `top ∈ [margin, viewportHeight − buttonHeight − margin]` with `margin = POSITION_MARGIN_PX`; if the draw equals `previous` on both axes, redraw up to a bounded 20 attempts, then nudge 1 px inside the bounds (wrapping to the range's minimum at its maximum), so a placement always differs from its predecessor whenever more than one position exists; a degenerate viewport clamps or centers. Depends on T011
- [X] T013 [P] [US3] Edit `renderer/reminder/style.css`: `#continue-btn` gains `position: fixed;` and a modest `z-index` so it can be placed anywhere over the dimmed overlay; every existing size/appearance rule stays and the footer keeps the countdown text where it is (plan.md Design). No dependency on T012 (different file) — can land any time in this phase
- [X] T014 [US3] Wire the placements into `renderer/reminder/reminder.js`: keep a module-scope `lastPlacement` that persists across displays; in `updateContinueState()` place the button on the transition to `canContinue` (guard so redundant calls while already active do not re-randomize): unhide the button, measure it with `getBoundingClientRect()`, draw via `window.ReminderHarden.randomButtonPosition({ viewportWidth: window.innerWidth, viewportHeight: window.innerHeight, buttonWidth, buttonHeight, previous: lastPlacement })` and set `style.left`/`style.top` — so a display's first placement also differs from the previous display's last (US3 scenario 1); in the click handler's non-completing branch from T006, redraw a new random placement passing the just-clicked position as `previous`, and record it in `lastPlacement` (US3 scenario 2). Depends on T012, T013, T006 (same file, after it)

**Checkpoint**: The button moves on every non-completing click, always fully visible, spanning both halves over displays; quickstart scenario 3 passes on a real run.

---

## Phase 6: User Story 4 - A beep sounds the whole time the reminder is up (Priority: P2)

**Goal**: A repeating 880 Hz beep sounds from the moment the overlay appears — countdown included — through every Continue click, and stops the instant the overlay closes; nothing sounds afterward, and the system's volume and mute state are never touched (FR-008).

**Independent Test**: Make a reminder appear and listen: the beep starts with the overlay, keeps sounding through the countdown and the clicks, and stops the moment the required clicks complete — nothing during the lock screen or after; with the system muted the reminder still works and nothing unmutes it (quickstart scenario 4).

### Tests for User Story 4 (written first, failing before implementation)

- [X] T015 [P] [US4] Extend `test/reminder-harden.test.js` and watch the new tests fail: `createBeepController(deps = {})` with injected `playTone`/`setInterval`/`clearInterval` spies — `start()` plays a tone immediately, then one every `BEEP_INTERVAL_MS` (1000 ms); `start()` is idempotent, so a stray double-start cannot stack two beep trains; `stop()` clears the single interval and no tone can sound afterward; `stop()` then `start()` sounds again cleanly (SC-005)

### Implementation for User Story 4

- [X] T016 [P] [US4] Implement `createBeepController(deps = {})` and the default tone player in `renderer/reminder/harden.js` per contracts/reminder-hardening-modules.md: `deps.playTone`, `deps.setInterval`, `deps.clearInterval` all injectable with the Web Audio player and globals as defaults; the tone player creates its `AudioContext` lazily, plays a sine oscillator at `BEEP_FREQUENCY_HZ` (880) for `BEEP_DURATION_MS` (180) with a `BEEP_GAIN` (0.4) envelope, attempts `resume()` when the context is not `running` (output change mid-reminder), and wraps every call in try/catch — muted or absent audio is silent and never affects the reminder (US4 scenario 5). "frequency | 880 Hz (sine) | Fixed… No setting, no toggle" (data-model §4); the system volume and mute state are never read or changed. Depends on T015
- [X] T017 [US4] Wire the beep's lifetime into `renderer/reminder/reminder.js`: create the controller once at module scope via `window.ReminderHarden.createBeepController()`, call `start()` in the `onShow` handler beside the fresh requirement (the overlay's first visible moment, countdown included — FR-008), and call `stop()` in `finishOnce()` before `window.reminderOverlay.complete()` — the completing click, so no beep continues past the overlay's close (SC-005). Depends on T016, T014 (same file, after it)

**Checkpoint**: The beep lives exactly as long as the overlay on a real run, including the mute/headphones edge cases; quickstart scenario 4 passes.

---

## Phase 7: User Story 5 - Everything else about the reminder still works (Priority: P3)

**Goal**: The hardening changes only dismissal and attention: media, caption, min-watch gating (with the early video unlock), trigger consequences and the lock flow behave exactly as today, and the existing automated tests stay green (FR-009, FR-010, FR-012).

**Independent Test**: Run the existing automated reminder and consequence suites and confirm they pass; then watch one full reminder end to end — media, caption, countdown, Continue, consequence, lock — all as before, just with more clicks and a beep on the way out (quickstart scenario 5).

- [X] T018 [P] [US5] Run `bun run test` and record the result against the T001 baseline: every pre-existing file green — `test/reminder-overlay-logic.test.js`, `test/04-lock-orchestration-pipeline.test.js`, `test/05-idle-consequence-action.test.js`, `test/11-app-consequence-action.test.js`, `test/website-consequence-action.test.js` and the rest of the suite — plus the two new files, 0 fail; confirm via `git status` / `git diff` that no existing test file was edited, deleted or weakened, and that `renderer/reminder/reminder.js` kept the `!continueBtn.disabled` guard, the `canContinue` video-early unlock and the `completed` flag semantics (SC-006, FR-009)
- [X] T019 [P] [US5] Regression-check one full reminder on a real run (`bun start`, Manual Click → Lock) per quickstart scenario 5: the configured media (image, video or fallback) displays with the caption beneath it; the countdown runs with Continue inactive and pre-activation clicks never count; a video that ends early still unlocks Continue early; the trigger's consequence runs while the overlay is up and the Mac locks right after the overlay closes; `Cmd+Q` still shows today's quit friction, unchanged. Independent of T018 (one automated, one manual) — can run in parallel
  - Status: **done — real run in this worktree** (production Siren Guard stopped first; `bun start` with Electron `--remote-debugging-port=9401` plus a main-process probe hook injected via `NODE_OPTIONS --require` — test scaffolding only; lock side-effect commands were intercepted and never executed). Verified: video media displayed with caption "Don't" beneath it and Continue disabled through the countdown; 3 clicks dispatched during the countdown never counted (button stayed inactive, countdown kept running, display then completed on its own random count); a video seeked near its end unlocked Continue 0.6–1.7 s after show vs the 10 s min-watch; with Calculator temporarily flagged in the app-detection trigger (config restored afterwards) the flagged app was killed 33 ms after the overlay showed — while the overlay was up; the lock commands fired right after every overlay close (12/12 displays, timestamps after completion); quit attempts during the overlay were blocked and allowed afterwards (quit friction unchanged). `bun run test` stayed 245 pass / 0 fail throughout. Residual human-only: watching media/caption once by eye, listening for the audible beep, and pressing real keys — System Events UI scripting is denied in this environment.

**Checkpoint**: All five stories hold together; today's content behavior is intact end to end.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Documentation, the additional review the project rules require, and the quickstart hand checks.

- [X] T020 [P] Update README.md: the "After a trigger" description gains two short paragraphs — the overlay now needs a random 1–10 Continue clicks with the button moving to a new spot on every click, it cannot be dismissed early (Esc, Cmd+W, Cmd+M, close/minimize, full-screen exit and the Hide menu command all leave it up), and a beep sounds for as long as it is up (plan.md Documentation table)
- [X] T021 [P] Add a CHANGELOG.md entry under "Unreleased" stating the hardening — random 1–10 Continue clicks, the moving button, the lockdown, the repeating beep — and noting that nothing is stored and no setting is added (plan.md Documentation table)
- [X] T022 Give the security-sensitive changes the additional review the project rules ask for (`.specs-fire/standards/constitution.md`; plan.md Constitution Check): the window guards in `reminder-overlay.js`, the guarded Hide item in `main.js`, and the renderer completion gate in `renderer/reminder/reminder.js` all touch the lock flow — confirm every guard is inert when `overlayActive` is false, `destroy()` at quit still bypasses the close guard, `reminder-preload.js`, `lock-orchestration.js` and `store.js` are unchanged, no new dependency was added, and no IPC channel or payload changed
  - Review result (2026-12-19, implement pass): **PASS** on every point. (1) All five guards (`close`, `leave-full-screen`, `hide`, `before-input-event`, Hide menu item) are one-line `if (overlayActive …)` / `if (isOverlayActive()) return` checks — inert when false; `hideReminder()` clears the flag *before* hiding, so the hide net never fights the completion path. (2) `destroy()` emits no `close`, so `destroyReminderWindow()` at `will-quit` bypasses the guard as today; additionally an isolated Electron probe (no app code, own userData) proved that a prevented window `close` stalls `app.quit()` and that `before-quit`'s `event.defaultPrevented` is readable — so `main.js` now releases the lockdown in `before-quit` only when quit is not prevented, keeping terminal kill / friction-approved quit working (quit-guard.js itself unchanged; an aborted quit leaves the lockdown fully intact). (3) `git diff` shows `reminder-preload.js`, `lock-orchestration.js`, `store.js`, `quit-guard.js` untouched and no existing test file modified. (4) `package.json` / `bun.lock` unchanged — zero new dependencies. (5) `registerIpc`, `buildPayload`, the `reminder:show` payload and the `reminder:complete` invoke are byte-for-byte unchanged; `isOverlayActive()` is a purely additive export; the drawn count exists only as renderer state. Renderer gate: `!continueBtn.disabled` guard, `canContinue` video-early unlock and `completed` semantics all retained (FR-009).
- [X] T023 Run the hand checks in specs/003-harden-reminder-overlay/quickstart.md on a real run (`bun start`, Manual Click → Lock): scenario 1 the lockdown matrix (SC-004), scenario 2 the random click count over at least 10 displays (SC-001, SC-002, SC-007), scenario 3 the moving button reaching both halves (SC-003), scenario 4 the beep's lifetime including the optional mute and headphones checks (SC-005), scenario 5 the nothing-else-broke pass (SC-006)
  - Status: **done — real run in this worktree** (same setup as T019; final full run 36 pass / 0 fail, plus a 7 pass / 0 fail consequence run). Scenario 1: close / hide / menu-Hide / quit / leave-full-screen guards all held while the overlay was active and were inert when inactive; Escape blocked at `before-input-event` (probe: `sendInputEvent` Escape not delivered, plain `a` delivered); frameless = no close/minimize controls; the CDP key matrix is inconclusive for synthetic input (CDP dispatch bypasses `before-input-event` — documented in the run log; `test/overlay-lockdown.test.js` remains the classification authority). Scenario 2: 12 displays, required counts `[6,10,7,6,10,4,10,6,1,4,10,9]` — 6 distinct values, all 1–10, the overlay closed only at the drawn count, and nothing on screen exposes it. Scenario 3: 83 placements, all integer, in-bounds, fully visible, always moving, spanning left+right and top+bottom. Scenario 4: 880 Hz sine tones at ~1/s recorded on 12/12 displays, live from show, none after the completing click, silent between overlays. Scenario 5: `bun run test` 245 pass / 0 fail (no existing test touched) + the T019 regression above. The real run surfaced and fixed two fullscreen gaps in `reminder-overlay.js` (show-time `setFullScreen` ensure — the constructor option alone left an 800×600 window twice; and `leave-full-screen` re-entry retries — macOS dropped a single in-handler `setFullScreen(true)` once), both within FR-006 scope; `node --check` clean, suite green after. Residual human-only: audible beep listening, physical key presses/shortcuts (Esc, Cmd+W/M/H, Cmd+Ctrl+F, Cmd+Q), and menu-bar / Spaces / Cmd+Tab behavior — no Accessibility permission for UI scripting in this environment.

---

## Phase 9: Round 2 — UAT finding (switching apps or Spaces)

**Finding**: operator UAT passed the click count, moving button, beep and staying put on one Space, but switching Spaces moved the desktop out from under the native full-screen overlay. Root cause: macOS native full-screen (`fullscreen: true`) puts the window on its own Space, and `setVisibleOnAllWorkspaces` has no effect on a native full-screen window. **Supersedes** round-1 T009's `leave-full-screen` re-entry guard and show-time `setFullScreen` ensure (and T023's two fullscreen fixes); the `overlayActive` flag, `isOverlayActive()` export, `close`/`hide`/`before-input-event` guards and Hide-menu guard remain.

- [X] T024 [US2] Replace native full-screen in `reminder-overlay.js` with a frameless, transparent borderless window covering the primary display's full bounds (menu bar and Dock areas included), `fullscreenable: false`, `minimizable/maximizable/movable: false`, `roundedCorners/hasShadow: false`, `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, `setAlwaysOnTop(true, 'screen-saver', 1)`; on each show cover the primary display and claim activation (`app.focus({ steal: true })` + `focus()`) before sending `reminder:show`; on `blur` while active schedule two bounded refocus attempts (40 ms + 350 ms); remove the `leave-full-screen`/`enter-full-screen` retry timers. Keep `overlayActive`, `show`/`hideReminder`/`destroyReminderWindow` signatures, `close`/`hide`/`before-input-event` guards.
- [X] T025 [US2] Update the feature docs for the round-2 window mode: `spec.md` (US2 narrative & AC6, edge cases, FR-007, baseline finding + round-2 finding), `research.md` (escape-route table, round-2 decision), `plan.md` (design, target platform, diagram, risks), `data-model.md` §3, `contracts/reminder-overlay-ipc.md` §4, `quickstart.md` scenario 1, `README.md`, `CHANGELOG.md`.
- [X] T026 [US2] Re-run the real-app validation on the round-2 window (hooked worktree app, lock commands intercepted, operator config backed up and restored byte-for-byte): mode A **38 pass / 0 fail** — including overlay bounds equal to primary display bounds (1920×1080, full frame including menu bar/Dock), `isFullScreen() === false`, `isSimpleFullScreen() === false`, `isFullScreenable() === false`, `isVisibleOnAllWorkspaces() === true`, `isAlwaysOnTop() === true`, window-server layer **1001**, `setFullScreen(true)` refused over 2 s, viewport 1920×1080 on 12/12 displays, focused & app-active on show 12/12, app-switch probe (Calculator became frontmost at ~91 ms, overlay reclaimed focus by ~152 ms, final frontmost Electron/Siren Guard, overlay focused, bounds unchanged), `sendInputEvent` Escape + Cmd+Ctrl+F blocked and plain `a` delivered, close/hide/menu-Hide/quit guards and all inertness probes pass, 880 Hz beep and click counts/placements/video early-unlock/media/caption/lock-after-close intact; preclick **8 pass / 0 fail**; mode B **8 pass / 0 fail** including `B/overlay-covers-focused-and-active-when-shown` when triggered while Calculator was frontmost (consequence killed Calculator, 8 clicks completed, beep stopped, lock after close). Evidence artifacts refreshed for the new head.
- [X] T027 [US2] Update the operator UAT report (`specs/003-harden-reminder-overlay/evidence/uat-report.html`, gitignored) for the round-2 retest: scenario 1 steps/expectations for `Cmd+Ctrl+F`, app switch and Space switch; what changed section; evidence snapshot; new localStorage key so progress is fresh.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup; blocks the renderer stories (US1, US3, US4). US2 touches none of these files and may start as soon as Setup is done
- **User Stories (Phases 3–7)**: US1, US3, US4 depend on Foundational; US2 depends only on Setup
  - Recommended order is sequential by priority: US1 → US2 → US3 → US4 → US5
  - US1 and US2 are file-disjoint and can proceed in parallel with two workers
- **Polish (Phase 8)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: After Foundational — no dependencies on other stories
- **User Story 2 (P1)**: After Setup — fully independent of US1 in code (test/overlay-lockdown.test.js, overlay-lockdown.js, reminder-overlay.js, main.js); within the story: T007 → T008 → T009 → T010
- **User Story 3 (P2)**: After US1 — it extends the same `renderer/reminder/harden.js`, the same `test/reminder-harden.test.js` and the same click-handler branch in `renderer/reminder/reminder.js` that T006 added
- **User Story 4 (P2)**: After US3 — same three files; T017 lands after T014 because both edit `renderer/reminder/reminder.js` (different functions, same file)
- **User Story 5 (P3)**: After US1–US4 — it verifies all of them together

### Within Each User Story

- Tests are written FIRST and must FAIL before implementation
- Module functions (harden.js, overlay-lockdown.js) before the wiring that consumes them (reminder.js, reminder-overlay.js, main.js)
- The reminder.js wiring tasks are strictly ordered across stories: T006 → T014 → T017 (same file)
- Story complete and suite green before moving to the next priority

### Parallel Opportunities

- T004 (US1 tests) runs in parallel with T007 (US2 tests) — different new test files
- The whole of US1 (T004–T006) runs in parallel with the whole of US2 (T007–T010) — disjoint files
- Within US3: T012 (harden.js) and T013 (style.css) run in parallel after T011
- Within US5: T018 (automated suite) and T019 (manual run) run in parallel
- Within Polish: T020 (README.md) and T021 (CHANGELOG.md) run in parallel
- US3 and US4 must NOT run in parallel with each other or with US1 — they share `renderer/reminder/harden.js`, `renderer/reminder/reminder.js` and `test/reminder-harden.test.js`

---

## Parallel Example: User Story 2

```bash
# With a second worker, run the whole lockdown story alongside US1:
Task: "Write test/overlay-lockdown.test.js (new)"
Task: "Create overlay-lockdown.js (pure shouldBlockOverlayKey)"
Task: "Edit reminder-overlay.js (overlayActive flag, isOverlayActive, window guards)"
Task: "Edit main.js (guarded Hide menu item)"

# While the first worker runs, in order:
Task: "Write test/reminder-harden.test.js (click requirement)"
Task: "Implement drawRequiredClicks + createClickRequirement in renderer/reminder/harden.js"
Task: "Wire the requirement into renderer/reminder/reminder.js"
```

---

## Implementation Strategy

### MVP First (Setup + Foundational + User Story 1)

1. Complete Phase 1: Setup (baseline recorded)
2. Complete Phase 2: Foundational (harden.js exists and is loaded)
3. Complete Phase 3: User Story 1 (the random 1–10 click requirement, closing only at the drawn count)
4. **STOP and VALIDATE**: quickstart scenario 2 — the count varies across displays and the consequence-then-lock flow is unchanged

US2 is the other P1 and completes the card's core ask — the click requirement alone is bypassable with Esc or Cmd+W, so a demoable hardening ships both P1 stories.

### Incremental Delivery

1. Setup + Foundational → foundation ready
2. Add User Story 1 → the random click count (MVP)
3. Add User Story 2 → the lockdown; the two P1 halves of the card now hold together
4. Add User Story 3 → the moving button
5. Add User Story 4 → the beep
6. Add User Story 5 → the no-regressions guarantee
7. Polish → README, CHANGELOG, additional review, quickstart hand checks

### Parallel Team Strategy

With two developers:

1. Both complete Setup; Foundational lands first on `harden-reminder-overlay`
2. Once Foundational exists:
   - Developer A: US1 → US3 → US4 (the renderer hardening chain, strictly ordered — shared files)
   - Developer B: US2 (the main-process lockdown, fully disjoint)
3. Both converge on US5 (T018 automated, T019 manual, in parallel), then Polish

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] labels map tasks to user stories for traceability
- Conventional Commits on `harden-reminder-overlay`; commit after each task or logical group
- No new dependencies; the constants, function names and exports are fixed by the contracts — do not rename them
- No IPC channel, payload or preload change; the drawn count never leaves the renderer (FR-001)
- No existing test is edited or deleted (FR-012, SC-006); the T001 baseline is the suite that must stay green
- Nothing is stored and no setting is added; the count range, beep tone/volume and position bounds are fixed (spec Assumptions)
- The untestable-without-Electron wirings (window guards, menu item, DOM glue) are one-liners reading the tested pure modules or the `overlayActive` flag; the quickstart manual matrix covers each (plan.md Risks)
- Stop at any checkpoint to validate the story independently
- Avoid: vague tasks, same-file conflicts between parallel tasks, cross-story dependencies that break independence
