# Contract: Reminder overlay IPC and module surface

**Feature**: `specs/003-harden-reminder-overlay` | **Date**: 2026-12-19

The project's rule is that IPC contract changes are documented and breaking ones are flagged in the PR. **This feature changes no IPC channel, no payload and no preload file.** The contract below records the unchanged surface plus the one new main-process module export, so the PR can say "no IPC change" with evidence.

## 1. `reminder:show` (main → renderer, `webContents.send`)

Sent by `reminder-overlay.js` when a display begins, after `reminderWindow.show()`.

| Field | Type | Notes |
|-------|------|-------|
| `mediaType` | `'image' \| 'video' \| null` | Unchanged (built by `buildPayload`). |
| `mediaUrl` | `file://…` URL or `null` | Unchanged. |
| `caption` | string | Unchanged. |
| `minWatchSec` | number (default 10) | Unchanged. |

**Unchanged.** New *renderer* behavior on receipt, invisible to the sender: draw the display's required click count, reset the placement memory, start the beep. The required count is deliberately **not** a payload field: it must never be revealed (FR-001), so it never crosses this boundary.

## 2. `reminder:complete` (renderer → main, `ipcRenderer.invoke`)

Sent by the renderer exactly once per completed display. **Channel, call shape and main-side semantics unchanged** (`reminder-overlay.js` `registerIpc`): the main process hides the window, resolves the `show()` promise, and the lock pipeline continues — consequence already run, then `lockScreen()` (FR-003).

What changes is *when* the renderer may send it: only after the drawn number of active-button clicks, instead of after one. `reminder-preload.js` (the documented `contextBridge` surface: `onShow`, `complete`) is untouched.

## 3. `reminder-overlay.js` module surface (consumed by `main.js` and `lock-orchestration.js`)

| Export | Change | Contract |
|--------|--------|----------|
| `show(payload)` → Promise | Unchanged | Resolves when the display completes (now: after the required clicks), or immediately if the window is destroyed mid-display (existing safety path). |
| `hideReminder()` | Unchanged behavior | Hides the window. Now also clears the active flag *before* hiding, so the window's own hide guard never fights the legitimate dismissal. |
| `destroyReminderWindow()` | Unchanged | Quit-time teardown; `destroy()` bypasses the close guard, as today. |
| `isOverlayActive()` → boolean | **New** | `true` from just before `show()` reveals the window until the completing `hideReminder()`. Gates the app-menu Hide item in `main.js` and every window-level lockdown guard in this module. |

`lock-orchestration.js` keeps consuming only `show`; the pipeline test's `mock.module` of this module stays valid.

## 4. Lockdown behavior while `isOverlayActive()` is true

The externally observable contract of the hardened window (SC-004):

- Keydowns classified by `overlay-lockdown.js` — `Escape`, `Cmd+W`, `Cmd+M`, `Cmd+H`, `Cmd+Ctrl+F` — are swallowed before the page sees them; auto-repeats and holds accumulate nothing. All other input (clicks, Enter, Tab, Find…) passes normally.
- The window cannot be closed: `close` is prevented (`destroy()` at quit still works).
- The window covers the whole primary display without native full-screen (round 2): created `fullscreenable: false` with bounds equal to the primary display's full bounds (menu bar and Dock areas included), `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })` and `setAlwaysOnTop(true, 'screen-saver', 1)`. It is not a native full-screen window, so there is no full-screen mode or Space to exit; `setFullScreen(true)` is refused and the bounds never shrink.
- Switching apps or Spaces does not take the screen or focus: the window is present on every Space (including other apps' full-screen Spaces) at screen-saver level +1, and a `blur` while active schedules two bounded refocus attempts (40 ms and 350 ms) that call `app.focus({ steal: true })` then `win.focus()`. On each show the overlay is placed on the primary display and activated the same way before `reminder:show` is sent.
- The window cannot stay hidden: a `hide` immediately re-shows and reactivates (the completion path is exempt because it clears the flag first).
- The app-menu **Hide Siren Guard** command (Cmd+H) no-ops instead of calling `app.hide()`. `hideOthers`/`unhide` roles are unchanged: neither hides or closes a Siren Guard window.
- When the flag is false, every guard above is inert and behavior is today's; the window stays hidden between displays and only covers/activates again when a display begins.

Out of contract by design: force-quit, logout and power-off still end the process, and the existing quit friction still intercepts Cmd+Q (spec: out of scope to block). macOS still draws its own Mission Control / Space-switch animations; the overlay and focus return during the transition (real-app probe observed ~60 ms with another app transiently frontmost before activation was reclaimed).
