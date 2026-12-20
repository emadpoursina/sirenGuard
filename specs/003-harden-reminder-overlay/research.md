# Research: Harden Reminder Overlay

**Feature**: `specs/003-harden-reminder-overlay` | **Date**: 2026-12-19
**Branch**: `harden-reminder-overlay` (Mac app, based on `master` at `33b9c95`)

## 0. Research tasks and status

| # | Task | Status |
|---|------|--------|
| R1 | Decide where the required click count is drawn and where it lives | Resolved, section 1 |
| R2 | Fix the position bounds and the movement rule (the card's first open decision) | Resolved, section 2 |
| R3 | Choose the beep's mechanism, tone and volume (the card's second open decision) | Resolved, section 3 |
| R4 | Map every escape route the lockdown must close, and the mechanism for each | Resolved, section 4 |
| R5 | Keep the new behavior testable without a bundler and without Electron | Resolved, section 5 |
| R6 | Verify the existing reminder, consequence and lock pipeline stays byte-for-byte compatible | Resolved, section 6 |
| R7 | Establish the test baseline, including the worktree's missing `config.js` | Resolved, section 7 |

No `NEEDS CLARIFICATION` remains. The spec's Clarifications and Assumptions already fix the operator-facing answers (position margin ~48 px, beep ~800–1000 Hz repeating ~1/s, never reveal the count, block the Hide menu command too); this file resolves the engineering choices underneath them.

## 1. Where the click count is drawn

- **Decision**: The count is drawn in the overlay's renderer, inside the `reminder:show` handler, once per display, by a new module `renderer/reminder/harden.js` (`createClickRequirement(rng)` → an object whose `registerClick()` returns whether the requirement is now met). The drawn number never leaves the renderer: no IPC channel carries it, no payload field holds it, nothing stores it.
- **Rationale**:
  - The renderer already owns dismissal gating (the `canContinue` rule, the countdown, the video-ended unlock in `renderer/reminder/reminder.js`), so "click #n completes" is the same gate with a counter in front of it. The main-process `reminder:complete` handler, `hideReminder()`, the promise resolve and everything after it stay untouched (FR-003).
  - Keeping the number off the wire satisfies "MUST NOT be revealed to the operator" (FR-001) structurally: there is nothing to leak into devtools-visible IPC traffic, and no getter exposes the remaining count.
  - A fresh draw per display comes free: `createClickRequirement()` is called on every `reminder:show`, so independence (FR-001, scenario 1.4) is the module's default behavior.
- **Alternatives considered**:
  - Drawing in the main process and sending the count in the `reminder:show` payload. Rejected: it changes the IPC contract (the project rule is that IPC contract changes are documented and breaking ones flagged), puts the number on a wire the operator can inspect, and buys nothing the renderer cannot do itself.
  - Drawing in `lock-orchestration.js` and passing it through `show(payload)`. Rejected for the same reason, plus it would drag a purely presentational concern into the pipeline module the consequence tests mock.

## 2. Position bounds and the movement rule

- **Decision**: `randomButtonPosition({ viewportWidth, viewportHeight, buttonWidth, buttonHeight, margin = 48, previous }, rng)` in `renderer/reminder/harden.js` returns integer `{ left, top }` drawn uniformly from
  - `left ∈ [margin, viewportWidth − buttonWidth − margin]`
  - `top ∈ [margin, viewportHeight − buttonHeight − margin]`
  with `margin = 48` (POSITION_MARGIN_PX), rounded to whole pixels. The renderer measures the button with `getBoundingClientRect()` after unhiding it and positions it with `style.left/top` under a new `position: fixed` rule; its label, size and appearance rules are untouched (FR-005). The button keeps working left/right/up/down movement because both ranges span nearly the whole screen (FR-005, story 3.3).
  - **Different-from-previous guarantee**: if the draw equals `previous` (both axes), redraw, up to a bounded 20 attempts; if a pathological injected `rng` still returns the same spot, nudge one axis by 1 px inside the bounds (`left + 1`, wrapping to `minX` at `maxX`; then `top`). So whenever the usable area offers more than one position — true on any real screen — a placement always differs from the one it replaced (SC-003). The renderer passes the *last* placement of the *previous* display as `previous` for the first activation of a display, which satisfies story 3.1's "different from the position it held on the previous reminder display".
  - **Degenerate viewport fallback**: if `viewportWidth < buttonWidth + 2×margin` (no real Mac screen), the range clamps to a single valid spot or centers the button; never a negative coordinate, never a cut-off button (FR-005).
- **Rationale**:
  - The spec's Clarification fixes "anywhere in the overlay's on-screen area … roughly 48 px from every screen edge". Uniform draws over both full axes are the simplest reading and give the required left/right/top/bottom spread.
  - `position: fixed` takes the button out of the centered footer flow while the footer keeps the countdown text where it is today. The overlay's own `padding: 48px` coincides with the margin, so the visual inset matches.
- **Alternatives considered**:
  - Moving the button within a fixed set of anchor points (corners/edges). Rejected: the spec says "anywhere", and anchors would create predictable lanes.
  - Transform-based movement (`translate`). Equivalent, but `left/top` keeps the contract testable in plain integers; rejected only for taste, not substance.
  - Rejecting-only-at-zero-difference (no nudge). Rejected alone because a deterministic injected rng in tests would loop forever; the bounded redraw plus nudge makes the guarantee absolute without a busy-wait risk.

## 3. Beep mechanism, tone and volume

- **Decision**: A repeating beep is produced in the overlay renderer by `createBeepController(deps)` in `renderer/reminder/harden.js`, on top of the Web Audio API: a sine oscillator at **880 Hz** (inside the clarified 800–1000 Hz band) for **180 ms** with a fixed gain envelope of **0.4** (a moderate, app-level volume), fired immediately on `start()` and then every **1000 ms**. `start()` runs in the `reminder:show` handler (the overlay's first visible moment) and `stop()` in `finishOnce()` right before the `reminder:complete` IPC (FR-008, scenarios 4.1–4.4). The controller keeps a single interval; `start()` is idempotent, so a stray double-start cannot stack two beep trains.
  - The default tone player is best-effort by construction: the `AudioContext` is created lazily, every call is wrapped in try/catch, and an interrupted context (headphones unplugged, `state !== 'running'`) gets a `resume()` attempt before each tone (edge case: output changes mid-reminder). A muted or absent output therefore never breaks the reminder (story 4.5), and nothing ever touches the system volume or mute state — the app only asks its own renderer to emit sound.
  - Timing is injectable (`setInterval`/`clearInterval`/tone function via `deps`), so the cadence, the start/stop instants and the "no beep after stop" rule are unit-testable (FR-012) without an audio device.
- **Rationale**:
  - Web Audio is the only mechanism in this codebase that controls frequency and level directly: `shell.beep()` plays the *system alert* sound, whose pitch and loudness follow the user's Sound settings, so it can meet neither "roughly 800–1000 Hz" nor "moderate, fixed volume". Electron's `sound` module only plays named macOS system sounds with no level control either.
  - No file asset is needed: a 180 ms 880 Hz sine is three lines of oscillator code, so nothing is added to `assets/` and the packaged app gains no resources.
  - Autoplay is not an obstacle: Electron's default autoplay policy is `no-user-gesture-required`, which this app already relies on — today's overlay autoplays its reminder video the same way (`renderer/reminder/reminder.js` `video.autoplay = true`), so an `AudioContext` started on show works under identical conditions.
  - "Repeating about once per second" is the spec's own reading of "continuous" (Clarifications, Q2), so a 1 s interval with a 180 ms tone is the literal requirement; one unbroken tone was explicitly not chosen.
- **Alternatives considered**:
  - `shell.beep()` on a main-process interval. Rejected: no control of tone or volume; a "fixed volume" claim would be false.
  - A shipped `.wav`/`.aiff` asset played by an `Audio` element. Rejected: adds a binary asset and still needs the same repeating-interval logic; the oscillator does it with zero assets.
  - A continuous unbroken tone. Rejected: the Clarification reads "continuous" as a continuously repeating beep, which is also the less grating option.

## 4. Escape routes and the lockdown mechanism for each

At planning the overlay window was frameless, transparent, `fullscreen: true`, `alwaysOnTop` ('screen-saver'), with `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`, no close/minimize controls and no menu Close role. UAT round 2 found that native full-screen (`fullscreen: true` / `setFullScreen(true)`) puts the window on its own macOS Space, so switching apps or Spaces leaves the overlay behind and `setVisibleOnAllWorkspaces` has no effect on it; the window is now a borderless, full-display, `fullscreenable: false` window on every Space (see the round-2 decision below). The routes below close each named gap (FR-006, story 2).

| Route | Today | Mechanism |
|-------|-------|-----------|
| Esc | No handler anywhere (but a fullscreen Chromium page can react to Esc) | `webContents` `before-input-event` in the main process: `event.preventDefault()` while the overlay is active, via `shouldBlockOverlayKey(input)` from a new pure module `overlay-lockdown.js` |
| Cmd+W | No Close role exists, so nothing handles it — but nothing defends it either | Same `before-input-event` filter (`meta` + `w`) |
| Cmd+M | No Minimize role; `minimizable` unset | Same filter (`meta` + `m`); the window also gets no minimize affordance to add |
| Window close/minimize controls | Frameless: none exist | Guard `reminderWindow.on('close')` → `preventDefault()` while active (defends any programmatic `close()` a future surface might add; `destroy()` — the quit-time teardown — bypasses it, as today) |
| Full-screen exit (Cmd+Ctrl+F, menu, gesture) | `fullscreen: true` set once at creation; an exit would shrink the overlay | Block `meta + control + f` in the input filter; `fullscreenable: false` and no native full-screen mode mean there is no full-screen state or Space to exit, and the window always covers the primary display's full bounds. The round-1 `leave-full-screen` re-entry retries were removed in round 2 |
| Switching apps or Spaces | Native full-screen put the overlay on its own Space; switching Spaces or apps left it behind and exposed the desktop | Borderless window covering the primary display's full frame, `setAlwaysOnTop(true, 'screen-saver', 1)`, `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` (these take effect because the window is not native full-screen), and `blur` → bounded refocus (`app.focus({ steal: true })` + `focus()`, 40 ms + 350 ms) while active so the other app cannot keep keyboard focus |
| The app's own Hide menu command | `installAppMenu` has `{ role: 'hide' }` (Cmd+H) → `app.hide()` hides every Siren Guard window | The role becomes a guarded custom item with the same label and `keyEquivalent: 'h'` whose click checks `reminderOverlay.isOverlayActive()` and no-ops (leaves `app.hide()` untouched when no overlay is up). `role: 'hideOthers'` and `role: 'unhide'` are left as roles: neither hides or closes a Siren Guard window |
| Any other hide route (safety net) | — | `reminderWindow.on('hide')` while active → `show()` + `focus()`. The one legitimate hide (`hideReminder()` on completion) clears the active flag *before* hiding, so the net never fights the real dismissal path. The app's Dock icon is already hidden (`app.dock.hide()`), so there is no Dock Hide menu to defend |

- **Decision (why not `kiosk: true`, round 1)**: kiosk mode was rejected because Electron's macOS `SetKiosk` sets `DisableForceQuit` / `DisableSessionTermination` and enters native full-screen itself — both over-broad for this card (force-quit/logout are out of scope) and it keeps the native full-screen Space problem.
- **Decision (round 2, after UAT)**: replace native full-screen with a borderless, transparent, screen-sized window covering the primary display's `bounds` (menu bar and Dock areas included), created with `fullscreenable: false`, `minimizable: false`, `maximizable: false`, `movable: false`, `roundedCorners: false`, `hasShadow: false`; configured with `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` and `setAlwaysOnTop(true, 'screen-saver', 1)` (NSWindow level 1001, verified through the window server during validation). On show the window is placed on the primary display and activated (`app.focus({ steal: true })` then `win.focus()`); a `blur` handler schedules two bounded refocus attempts (40 ms and 350 ms) while the overlay is active. The native full-screen ensure/retry timers are gone, so the round-1 warning about a ~1 s windowed recovery gap disappears. macOS still draws Mission Control and Space-switch animations and force-quit/logout remain possible (out of scope), but the overlay stays on every Space and above other apps, so switching exposes nothing usable.
- **Decision (where the active flag lives)**: `reminder-overlay.js` owns `overlayActive` — set true in `sendPayload` before `show()`, false in `hideReminder()`/`destroyReminderWindow()` — and exports `isOverlayActive()`. That module is already the single authority on the overlay's lifetime (`show`/`hideReminder`/`destroyReminderWindow`), `lock-orchestration.js` and `main.js` already require it, and the pipeline test mocks it wholesale, so a new export breaks no mock.
- **Decision (keyboard filtering in main, not in the page)**: `before-input-event` runs in the main process before page handlers see the key, so one filter covers Esc, the Cmd-combos, auto-repeated holds ("nothing accumulates", edge case) and any future renderer script, and it is the only keyboard choke point that survives a renderer reload. The pure classifier `shouldBlockOverlayKey(input)` blocks exactly: `escape`; `meta+w`; `meta+m`; `meta+h`; `meta+control+f` (macOS fullscreen toggle — plain Cmd+F is browser Find and is left alone). Everything else passes: the operator's clicks, Enter, Tab, and every key the overlay does not use.
- **Alternatives considered**:
  - Renderer `keydown` listeners. Rejected: page-level, easy to miss a route, and untestable from `bun`.
  - `globalShortcut` registrations. Rejected: they would swallow Cmd+W/M/H system-wide for *other* apps' windows too; `before-input-event` scopes the block to the overlay window only.
  - Removing the menu entirely while active. Rejected: swapping menus mid-reminder flickers and still leaves Cmd+H to macOS; the guarded item answers the same click with one boolean check.

## 5. Testability without a bundler and without Electron

- **Decision**: three changes make the behavior testable under `bun test` with no new tooling:
  1. All renderer-side hardening logic (count draw, click requirement, placement, beep controller, constants) lives in `renderer/reminder/harden.js`, written once in a dual-mode pattern: it attaches its API to `window.ReminderHarden` when loaded as a classic `<script>` (the renderer has no bundler and `nodeIntegration: false`) and also assigns `module.exports` when a `module` object exists, so `bun test` can `require` the same file. This is the only pattern that gives one implementation both homes.
  2. All randomness and timing is injectable: every hardening function takes an optional `rng` (default `Math.random`), and `createBeepController` takes `{ playTone, setInterval, clearInterval }` (defaults: the Web Audio tone and the globals). Deterministic tests inject a seeded sequence or spies.
  3. The keyboard lockdown classifier lives in `overlay-lockdown.js`, a dependency-free module beside `reminder-overlay.js`, so the blocked/passing key matrix is a pure unit test.
- **Rationale**: the existing renderer test (`test/reminder-overlay-logic.test.js`) re-implements its logic inside the test file — a duplication that would drift the moment the real logic gets this much more interesting, and FR-012 asks for automated coverage of exactly these rules. The one-implementation dual-mode file removes the drift. The pattern is new to the codebase; it is recorded in the plan's Complexity Tracking.
- **What stays untested automatically, and why that is acceptable**: the Electron wirings (`before-input-event`, `close`/`hide`/`blur` guards, the menu item's click, the renderer DOM glue in `reminder.js`) need a live `BrowserWindow`/DOM, which `bun test` cannot provide; each guard is a small check that reads a tested pure function or a boolean, the same trade feature 002 made for `main.js` wiring. The quickstart's manual matrix walks every listed escape action on a real run, and the real-app validation harness probes the window bounds/level/all-Spaces flag, native-fullscreen refusal, blur refocus and window-server layer; physical Cmd+Tab/Space switching remains an operator UAT check.
- **Alternatives considered**:
  - Duplicating the logic into test files (the `reminder-overlay-logic.test.js` precedent). Rejected: FR-012 wants the shipped rules covered; duplicated rules test a copy.
  - Adding a bundler or test DOM (`jsdom`). Rejected: violates "no new dependencies without approval".

## 6. Existing behavior stays byte-for-byte compatible

- The `reminder:show` payload (`mediaType`, `mediaUrl`, `caption`, `minWatchSec`) and the `reminder:complete` invoke are unchanged, so `reminder-preload.js` — the project's documented IPC surface — does not change at all. Only *when* the renderer sends `complete` changes: after the drawn count instead of after one click.
- `lock-orchestration.js` is untouched. `test/04-lock-orchestration-pipeline.test.js` mocks `reminder-overlay.js` with `{ show }`; adding `isOverlayActive` to the real module cannot break that mock, and the pipeline's sequencing (consequence already running, lock after the overlay resolves) is exactly the flow FR-003 preserves.
- The min-watch gate in `renderer/reminder/reminder.js` is untouched: the button stays disabled/hidden until `canContinue`, a video that ends early still unlocks it, and clicks on the disabled/hidden button never reach `registerClick` (FR-009, story 5.2/5.3).
- The drawn count, the placement and the beep are per-display in-memory state; `store.js`, `electron-store` and the config schema are untouched — nothing is stored, no migration (spec assumption). Settings UI, media upload and caption semantics are untouched (out of scope).
- The consequence modules, the trigger modules and their tests are untouched. `destroyReminderWindow()` on `will-quit` still tears the window down; force-quit/logout/power-off stay possible (out of scope), and the existing quit friction (`quit-guard.js`) still intercepts Cmd+Q — while the overlay is up the beep simply ends with the process (spec edge case).

## 7. Test baseline

- `bun run test` on this worktree initially reported 4 failures — all `Cannot find module './config'`, because `config.js` is gitignored (`.gitignore`) and exists only in the main checkout at `/Users/emad/Projects/playground/sirenGuard/config.js`. Copying it into the worktree (it stays untracked) gives a fully green baseline: **198 pass** across 19 files plus **21 pass** in `test/04-lock-orchestration-pipeline.test.js`, 0 fail.
- The quickstart records this as a prerequisite for any fresh worktree, so the implement stage does not mistake an environment gap for a regression. With `config.js` present, the suite the feature must keep green is: `reminder-overlay-logic`, `04-lock-orchestration-pipeline`, `05-idle-consequence-action`, `11-app-consequence-action`, `website-consequence-action`, and the rest of the 19 files.
- New test files planned by this feature: `test/reminder-harden.test.js` (count range and coverage, close-only-at-required-clicks, placement bounds/difference/span, beep cadence and lifetime) and `test/overlay-lockdown.test.js` (the blocked/passing key matrix). No existing test is edited or deleted.
