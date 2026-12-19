# Contract: Trigger pause behavior (Mac app)

**Applies to**: `store.js`, `pause-behavior.js`, the four trigger modules, `lock-orchestration.js`, `main.js` and `renderer/sections/triggers.js`, on both `trigger-pause-modes` and `android-companion`.

The data rules are in [../data-model.md](../data-model.md). This file fixes the names that code and tests must agree on.

## Stored field

Every entry in the stored `triggers` array has `pauseBehavior`.

| Value | Meaning while a pause is active |
|-------|---------------------------------|
| `"pauseable"` | The trigger stops and cannot fire. |
| `"not-pausable"` | The trigger evaluates and fires as usual. This is the default. |

```json
{
  "id": "app-detection",
  "name": "App-detection",
  "enabled": true,
  "delaySec": 10,
  "flaggedApps": [],
  "pauseBehavior": "pauseable"
}
```

**Reading rule**: `pauseBehavior` counts as `"pauseable"` only when the stored text is exactly `"pauseable"`. Every other value, including a missing field, reads as `"not-pausable"`.

## `pause-behavior.js`

A module with no dependencies. The same file on both branches.

| Export | Type | Result |
|--------|------|--------|
| `PAUSEABLE` | string | `"pauseable"` |
| `NOT_PAUSABLE` | string | `"not-pausable"` |
| `PAUSE_BEHAVIORS` | string[] | `["pauseable", "not-pausable"]` |
| `normalizePauseBehavior(value)` | function | `PAUSEABLE` for `"pauseable"`, otherwise `NOT_PAUSABLE`. Never throws. |
| `isStoppedByPause(trigger, pauseActive)` | function | `true` only when `pauseActive` is true and the trigger's pause behavior is `pauseable`. |
| `pauseBehaviorChanges(beforeTriggers, afterTriggers)` | function | One `{ id, nowPauseable }` entry for each trigger whose normalized pause behavior differs between the two lists. An empty array when nothing changed. |

## Settings IPC

The channels and `settings-preload.js` do not change. The `triggers` array inside these payloads gains `pauseBehavior` on each entry. This is an addition; nothing is removed or renamed.

| Channel | Direction | Change |
|---------|-----------|--------|
| `settings:get` | renderer ← main | Each trigger in `triggers` carries `pauseBehavior`. |
| `settings:changed` | renderer ← main | Same. Sent after every save, as today. |
| `settings:update` | renderer → main | The renderer sends `triggers` with `pauseBehavior` set from the select. The main process saves it with the rest of the trigger. |

**Saving**

- A change to `pauseBehavior` is saved by the next `settings:update`, with no separate save step.
- It does not open the friction gate. No confirmation phrase and no countdown.
- The response and the following `settings:changed` carry the new value.

**Reaction in the main process**

| Situation | What the main process does after saving |
|-----------|-----------------------------------------|
| No pause is active | Nothing beyond saving. |
| A pause is active and a trigger became Pauseable | Calls that trigger's `onPauseStarted()`. The trigger stops at once. |
| A pause is active and a trigger became Not pausable | Calls that trigger's `onPauseEnded()` if it has one. The trigger evaluates again. |

The same reaction runs after `settings:reset`, which returns every trigger to Not pausable.

## Settings window

Settings → Triggers shows one **Pause behavior** select in each of the four trigger rows: Idle-timer, App-detection, Website-detection and Extension guard. Manual Click → Lock has no such control.

| Element | Text |
|---------|------|
| Label | `Pause behavior` |
| First option, selected by default | `Not pausable — keeps monitoring while paused` (value `not-pausable`) |
| Second option | `Pauseable — stops while paused` (value `pauseable`) |

- The select is available whether the trigger is on or off.
- An unrecognized stored value is displayed as Not pausable.
- Closing and reopening Settings shows the saved value.
- The select uses the existing `.field` label and select styles. No stylesheet change.

## Trigger modules

Each of the four modules exports these functions.

| Function | Exists today | Behavior after this feature |
|----------|--------------|-----------------------------|
| `onPauseStarted()` | Website-detection only. New on the other three. | Returns at once unless the trigger is stopped by a pause at that moment. Otherwise it drops the trigger's pending detection and cancels its own armed lock. |
| `onPauseEnded()` | Website-detection and Extension guard. Not added to the other two. | Website-detection reports a remembered site again, or does nothing. Extension guard restarts its grace period only when its own mode is Pauseable. |
| the evaluation function (`tick`, `onSiteMatch`) | Yes | The global pause check becomes `isStoppedByPause(config, isMonitoringPaused())`. |

The Extension guard keeps its injected dependencies. The default for `isPaused` stays `isMonitoringPaused()`.

## Cancelling a lock

`lockOrchestration.cancel(owner)` takes one optional argument.

| Call | Cancels |
|------|---------|
| `cancel()` | Any flow in its cancel window that may be cancelled. Used by the floating button. |
| `cancel({ owner: kind })` | Only a flow in its cancel window that was armed with `triggerKind: kind`. |

A trigger always passes its own kind: `idle`, `app`, `website` or `extension-guard`. At pause start the main process passes `manual`.

| Requirement | How the contract meets it |
|-------------|---------------------------|
| FR-009: a pause does not cancel a reminder or lock that a Not-pausable trigger started | No caller can cancel a flow owned by a trigger that is still running. |
| US5 scenario 2: a Pauseable trigger's lock in its cancel window is cancelled at pause start | The trigger's `onPauseStarted()` cancels with its own kind. |
| Assumption: a manual lock in its cancel window is still cancelled at pause start | `main.js` cancels with `owner: 'manual'`. |
