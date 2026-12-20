# Contract: Hardening modules (`harden.js`, `overlay-lockdown.js`)

**Feature**: `specs/003-harden-reminder-overlay` | **Date**: 2026-12-19

These two modules are the feature's testable boundary: every rule below is enforced by `test/reminder-harden.test.js` and `test/overlay-lockdown.test.js`. Both are plain CommonJS with no dependencies; `harden.js` additionally attaches the same API to `window.ReminderHarden` when loaded as a classic `<script>` (dual-mode), which is how the renderer — no bundler, `nodeIntegration: false` — consumes it.

## 1. `renderer/reminder/harden.js`

### Constants (all fixed; no setting, no toggle)

| Name | Value |
|------|-------|
| `REQUIRED_CLICKS_MIN` / `REQUIRED_CLICKS_MAX` | 1 / 10 (inclusive) |
| `POSITION_MARGIN_PX` | 48 |
| `BEEP_FREQUENCY_HZ` | 880 |
| `BEEP_DURATION_MS` | 180 |
| `BEEP_INTERVAL_MS` | 1000 |
| `BEEP_GAIN` | 0.4 |

### `drawRequiredClicks(rng = Math.random)` → integer

Uniform over 1–10 inclusive: every value in range across enough draws, no fixed repeating sequence, independent of every other call (FR-001, SC-001).

### `createClickRequirement(rng = Math.random)` → `{ registerClick() → boolean }`

Draws once at creation (one reminder display = one requirement). `registerClick()` decrements the remaining count and returns `true` only on the click that completes it (FR-002, SC-002); earlier clicks return `false`. No other member exists — the requirement never exposes the drawn or remaining count (FR-001, story 1).

### `randomButtonPosition({ viewportWidth, viewportHeight, buttonWidth, buttonHeight, margin = POSITION_MARGIN_PX, previous = null }, rng = Math.random)` → `{ left, top }`

Integer pixels, uniform over `left ∈ [margin, viewportWidth − buttonWidth − margin]`, `top ∈ [margin, viewportHeight − buttonHeight − margin]`; always fully visible (never negative, never past the viewport; a too-small viewport clamps to one valid spot or centers). If the draw equals `previous` on both axes, redraw (bounded), then nudge 1 px inside the bounds — so a placement always differs from its predecessor whenever more than one position exists (FR-005, SC-003). The caller supplies `previous` across displays as well as across clicks (story 3.1).

### `createBeepController(deps = {})` → `{ start(), stop() }`

`deps.playTone` (default: the Web Audio player below), `deps.setInterval`/`deps.clearInterval` (default: globals) — all injectable, so cadence and lifetime are unit-testable.

- `start()`: idempotent. Plays a tone immediately, then one every `BEEP_INTERVAL_MS`. Called in the `reminder:show` handler — the overlay's first visible moment, countdown included (FR-008).
- `stop()`: clears the interval; no tone can sound afterward. Called in `finishOnce()` before `reminder:complete` — the completing click — and the process ending also ends it (SC-005).

Default tone player: lazy `AudioContext`; sine oscillator at `BEEP_FREQUENCY_HZ` for `BEEP_DURATION_MS` with a `BEEP_GAIN` envelope; `resume()` attempted when the context is not `running` (output change mid-reminder); every call in try/catch — muted or absent audio is silent and never affects the reminder (story 4.5). The system volume and mute state are never touched.

## 2. `overlay-lockdown.js` (main process, pure, no `electron` import)

### `shouldBlockOverlayKey(input)` → boolean

`input` is Electron's `before-input-event` payload. Returns `true` — the wiring then calls `event.preventDefault()` — exactly for keydowns (`keyDown`/`rawKeyDown`, including auto-repeats):

| Input | Blocked |
|-------|---------|
| `Escape` (any modifiers) | yes — FR-006 |
| `Cmd+W` (`meta` + `w`, any shift) | yes — FR-006 |
| `Cmd+M` | yes — FR-006 |
| `Cmd+H` | yes — defense in depth for the Hide route (the menu guard is primary) |
| `Cmd+Ctrl+F` (`meta` + `control` + `f`) | yes — fullscreen-exit route |
| Everything else — plain letters, Enter, Tab, Space, `Cmd+F` (Find), `Ctrl+F`, any `keyUp` | no |

The "overlay is active" condition is **not** this function's concern: `reminder-overlay.js` applies the filter only while `overlayActive` is true, so the classifier stays pure and the activation rule stays in the one module that owns the overlay's lifetime. The function's matrix — every listed escape action vs. ordinary input — is what makes FR-012's escape-action coverage automated.
