# Quickstart: Harden Reminder Overlay

**Feature**: `specs/003-harden-reminder-overlay` | **Branch**: `harden-reminder-overlay`

A runnable validation guide. The rules and shapes are in [data-model.md](./data-model.md) and the module contracts in [contracts/reminder-hardening-modules.md](./contracts/reminder-hardening-modules.md); this file only proves they work end to end.

## Prerequisites

- macOS, Bun 1.3+ (`bun --version`), and this worktree checked out on `harden-reminder-overlay`.
- **Copy the gitignored `config.js` into the worktree first** — it is not in git and `bun run test` fails with `Cannot find module './config'` without it:

  ```bash
  cp /Users/emad/Projects/playground/sirenGuard/config.js ./
  ```

  (Found during planning; the file stays untracked, like in the main checkout.)

## Automated validation

```bash
bun run test
```

Expected: **0 fail**. Baseline before the feature is 198 pass across 19 files plus 21 pass in `test/04-lock-orchestration-pipeline.test.js` — all of those stay green, none deleted (SC-006's first half). New coverage added by this feature:

| File | Proves |
|------|--------|
| `test/reminder-harden.test.js` (new) | The drawn count is always 1–10 and the whole range appears; a requirement closes only at its drawn clicks, never earlier (SC-002, SC-007); placements stay inside the 48 px-margin bounds, always differ from the previous one, and span left/right and top/bottom halves (SC-003); the beep controller starts on demand, ticks ~1/s, stops clean, and never ticks after stop (SC-005). |
| `test/overlay-lockdown.test.js` (new) | Every listed escape key — Esc, Cmd+W, Cmd+M, Cmd+H, Cmd+Ctrl+F — is classified as blocked; ordinary keys, Find combos and keyUps pass (SC-004's input half). |

The Electron wirings (window guards, menu Hide item, DOM glue, and the round-2 borderless full-display window / blur-refocus mode) are not unit-testable without a live window; the scenarios below cover each of them on a real run, and the real-app validation harness covers the window bounds, screen-saver level, all-Spaces flag, native-fullscreen refusal, app-switch refocus and layer (see `evidence.md`). Physical `Cmd+Tab` / Space-switch keys remain an operator UAT check in scenario 1.

## Manual validation

Run the app:

```bash
bun start
```

Each scenario maps to a spec success criterion. Trigger reminders with the floating button (**Manual Click → Lock**); the cancel window (2 s default) passes, then the overlay appears.

### 1. Lockdown (SC-004) — *User Story 2*

Before the required clicks are done, try each route and check the overlay stays covering the full screen, in front, and the previous window does not return:

1. Press `Esc` — nothing.
2. Press `Cmd+W` — nothing.
3. Press `Cmd+M` — nothing.
4. Look for close/minimize controls — none exist (frameless); unchanged.
5. Press `Cmd+Ctrl+F` — nothing happens: the overlay is not a native full-screen window, never shrinks, and never enters its own Space. Also move the cursor to the top edge: the menu bar stays covered (and even if anything peeks through it exposes no Close/Minimize/Hide-that-works).
6. Open the app menu → **Hide Siren Guard** (or press `Cmd+H`) — the overlay stays; the floating button also stays. After the reminder completes, the same command hides the app as before.
7. Switch apps (`Cmd+Tab`, or bring another app forward) and switch Spaces (`Ctrl+←/→`, or swipe with three fingers): the overlay stays covering the screen, on top on every Space, and takes focus back; the other app or desktop behind it is not usable. The overlay is usable again as soon as you click Continue.

### 2. Random clicks (SC-001, SC-002, SC-007) — *User Story 1*

1. Let the countdown end; the Continue button appears somewhere random.
2. Click it and keep clicking, counting quietly: the overlay stays open until the clicks are done and always closes by the tenth (never on a predictable number).
3. Run at least 10 displays: the required count varies across the 1–10 range with no repeating pattern, and nothing on screen ever shows how many are needed or remain.

### 3. Moving button (SC-003) — *User Story 3*

1. Note where Continue sits on one display and click: it has moved; click again: moved again.
2. Confirm placements over several displays reach both the left and the right half, and top and bottom areas.
3. Confirm every placement keeps the whole button visible, and the button's label, size and look are exactly today's.

### 4. Beep (SC-005) — *User Story 4*

1. From the moment the overlay appears (countdown included) a short ~880 Hz beep sounds about once per second.
2. It keeps sounding through the countdown, between clicks, however long the display lasts.
3. On the completing click it stops instantly — nothing sounds during the lock screen or after.
4. Optional: mute the system, trigger a reminder — the count, movement, lockdown and consequence all still work, and the app has not changed the volume or unmuted anything. Unplug/plug headphones mid-reminder — the beep continues on the current output or falls silent; the reminder is otherwise unaffected.

### 5. Nothing else broke (SC-006) — *User Story 5*

1. `bun run test` is green (above) — media, caption, min-watch gating and the consequence pipeline are covered there.
2. Watch one full reminder with media + caption set: image (or video) shows, caption under it, countdown runs, Continue inactive until it ends; a video that ends early still unlocks Continue early.
3. Confirm the consequence and lock: trigger a real trigger (e.g. open a flagged app or website) — the flagged app/tab closes while the overlay is up, and the Mac locks right after the overlay closes, as today.
4. `Cmd+Q` still shows today's quit friction, unchanged.

## Expected outcome

All scenarios pass ⇒ the overlay is hardened: random 1–10 Continue clicks, a moving fully-visible button, no escape route short of force-quit, and a beep that lives exactly as long as the reminder — with today's media, caption, countdown, consequence and lock behavior intact.
