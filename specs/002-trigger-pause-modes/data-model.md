# Data Model: Trigger Pause Modes

**Feature**: `specs/002-trigger-pause-modes` | **Date**: 2026-12-18
**Scope**: Mac app (both branches) and the Android companion (`android-companion` branch)

This feature adds one stored value, one rule for cancelling a lock, and two optional snapshot fields. The pause itself, the triggers' existing fields and the companion's pause window are unchanged.

## Trigger (Mac, stored)

One entry in the `triggers` array of `electron-store`. Managed only through `store.js` (`getTriggerConfig`, `getTriggerById`, `setTriggerById`, `updateSettings`).

| Field | Type | Rules |
|-------|------|--------|
| `id` | string | `idle`, `app-detection`, `website-detection` or `extension-guard` |
| `name` | string | Display name |
| `enabled` | boolean | When false the trigger never fires, whatever its pause behavior (FR-006) |
| `pauseBehavior` | string | **New.** `pauseable` or `not-pausable`. Default `not-pausable` (FR-001, FR-002) |
| other fields | | Unchanged: `thresholdSec`, `delaySec`, `flaggedApps`, `targets`, `contentEnabled`, `content`, `graceSec`, `browsers` |

**Validation rules**

| Rule | Requirement |
|------|-------------|
| Reading `pauseBehavior` returns `pauseable` only for that exact text. Anything else, including a missing value, reads as `not-pausable`. | FR-002, FR-013 |
| Reading an unrecognized value must not throw, and must not affect other triggers. | FR-013 |
| `defaultTriggersArray()` and `defaultExtensionGuardTrigger()` include `pauseBehavior: 'not-pausable'`, so a fresh install and a settings reset both start at Not pausable. `resetSettings()` calls `clear()`, which restores these defaults. | FR-002, US3 scenario 4 |
| Every trigger object that `store.js` builds in `migrateTriggersSchema()` carries `pauseBehavior: 'not-pausable'`. | FR-002 |
| The value changes only through the settings window. Starting, ending or resuming from a pause never writes to `triggers`. | FR-011 |
| The value is stored in the Mac's own settings. It is never edited on the phone. | Spec, Out of Scope |

## PauseBehavior (value)

| Value | Meaning while a pause is active | Menu label in Settings → Triggers |
|-------|---------------------------------|------------------------------------|
| `pauseable` | The trigger stops evaluating and cannot fire. | Pauseable — stops while paused |
| `not-pausable` | The trigger evaluates and fires as if there were no pause. Default. | Not pausable — keeps monitoring while paused |

The same two texts are used in the stored settings and in the snapshot, so one word means the same thing on the Mac and on the phone.

**The one rule that uses it**

```text
stoppedByPause(trigger, pauseActive) = pauseActive AND normalizePauseBehavior(trigger.pauseBehavior) == "pauseable"
```

- `pauseActive` is `isMonitoringPaused()` on the Mac and `PauseController.isPaused()` on the phone.
- A trigger that is turned off does not evaluate at all. The on/off switch is checked first.

**Two different defaults, on purpose**

| Where | Value missing or not recognized | Read as | Why |
|-------|---------------------------------|---------|-----|
| Mac, stored setting | `pauseBehavior` absent or unknown | Not pausable | The operator has not chosen yet (FR-002, FR-013) |
| Phone, snapshot field | Field absent or unknown | Pauseable | The Mac app is too old to send the choice, and before this feature a pause stopped every trigger (FR-017) |

## PauseWindow (Mac)

Unchanged. Shown here because the rule above depends on it.

| Field | Type | Rules |
|-------|------|--------|
| `pausedUntil` | number or null | Set by `startPause(minutes)` for 5, 10, 15, 20 or 30 minutes. Cleared by `clearPause()` or when read after it has expired. |
| `PAUSE_OPTIONS_MIN` | number[] | `[5, 10, 15, 20, 30]` |
| `MAX_PAUSE_MS` | number | 30 minutes. A stored deadline further out is dropped. |

A pause is never set through `updateSettings` and is never synchronized between the Mac and the phone (FR-018).

## Trigger pause state (Mac, runtime only)

Each of the four trigger modules keeps its own state. Nothing is stored.

```text
                 pause starts, or mode changes to pauseable during a pause
    running ───────────────────────────────────────────────────────────► stopped
       ▲                                                                    │
       │  pause ends, or mode changes to not-pausable during a pause       │
       └────────────────────────────────────────────────────────────────────┘
```

| Event | Trigger is Pauseable | Trigger is Not pausable |
|-------|----------------------|-------------------------|
| Pause starts (`onPauseStarted`) | running → stopped | No effect |
| Pause is active, mode changes to Pauseable (`onPauseStarted`) | running → stopped | This is the change |
| Pause is active, mode changes to Not pausable (`onPauseEnded`) | This is the change | stopped → running |
| Pause ends (`onPauseEnded`) | stopped → running | No effect |
| Trigger turned off | Does not evaluate. State is unchanged. | Does not evaluate. State is unchanged. |
| App relaunched into a running pause | Starts stopped at its first evaluation. It has no armed lock and no pending detection. | Runs normally. |

**What "stopped" drops for each trigger (FR-004, FR-012)**

| Trigger | Pending detection dropped | Armed lock in the cancel window |
|---------|---------------------------|---------------------------------|
| Idle-timer | Nothing to drop. The idle time comes from macOS. | Its own lock is cancelled with `owner: 'idle'` |
| App-detection | `flaggedSinceMs` (the running delay) | Its own lock is cancelled with `owner: 'app'` |
| Website-detection | `matchedSinceMs` and the arm delay timer | Its own lock is cancelled with `owner: 'website'`. The open site is remembered. |
| Extension guard | `runningSince` | Its own lock is cancelled with `owner: 'extension-guard'` |

A lock that has left the cancel window cannot be cancelled, as today. That holds for Pauseable and Not-pausable triggers alike.

**What "running" resumes for each trigger (FR-007, FR-010)**

| Trigger | On resume |
|---------|-----------|
| Idle-timer | The next poll evaluates again. |
| App-detection | The next poll starts a fresh delay. |
| Website-detection | A remembered site is reported again through `onSiteMatch`, which starts a fresh delay. With no remembered site nothing happens, so a delay that was already running keeps its original start. |
| Extension guard | The grace period restarts. With Not pausable it is never restarted, and check-ins keep being recorded. |

## LockFlow (Mac, runtime only)

Owned by `lock-orchestration.js`. One flow can be armed at a time.

| Field | Type | Rules |
|-------|------|--------|
| `phase` | `idle` \| `cancel-window` \| `reminder` \| `action` | Only `cancel-window` can be cancelled |
| `currentTriggerKind` (the owner) | `manual` \| `idle` \| `app` \| `website` \| `extension-guard` | Set by `arm({ triggerKind })`. **Used by this feature to decide who may cancel.** |
| `cancelSuppressed`, `escalated` | boolean | When either is true the flow cannot be cancelled |

**Who may cancel** (the `owner` argument is new)

| Caller | `owner` | Cancels |
|--------|---------|---------|
| Floating button Cancel (`ipcMain.handle('cancel')`) | none | Any cancellable flow in its cancel window |
| Pause start, in `main.js` | `manual` | A manual lock in its cancel window. Unchanged from today. |
| Any trigger, when it is stopped or its condition ends | Its own kind | Only a flow it armed |

A Not-pausable trigger's flow is therefore never cancelled by a pause or by another trigger (FR-009).

## Snapshot (Mac → companion, version 1)

The contract is `specs/001-android-companion/contracts/lan-pairing-http.md`. This feature adds two fields and changes nothing else.

| Field | Type | Required | Rules |
|-------|------|----------|-------|
| `appDetectionPauseBehavior` | string | No. A Mac app with this feature always sends it. | `pauseable` or `not-pausable`. From the App-detection trigger's `pauseBehavior`, normalized. |
| `websiteDetectionPauseBehavior` | string | No. A Mac app with this feature always sends it. | `pauseable` or `not-pausable`. From the Website-detection trigger's `pauseBehavior`, normalized. |
| `schemaVersion` | number | Yes | Stays `1`. The companion refuses any other value. |

Idle-timer and Extension guard do not exist on the phone, so they are not sent.

**Validation rules**

| Rule | Requirement |
|------|-------------|
| The Mac sends a normalized value even when the stored value is missing or unrecognized. | FR-013, FR-014 |
| A snapshot without the two fields is accepted, and both detectors are treated as Pauseable. | FR-017, US4 scenario 7 |
| A snapshot with the two fields is accepted by a companion that does not know them. | FR-017, US4 scenario 8 |
| A failed pull never writes the snapshot file. | FR-016, US4 scenario 6 |

**Examples**

New Mac app, App-detection set to Pauseable:

```json
{
  "schemaVersion": 1,
  "appDetectionEnabled": true,
  "websiteDetectionEnabled": true,
  "appDetectionPauseBehavior": "pauseable",
  "websiteDetectionPauseBehavior": "not-pausable"
}
```

Mac app without this feature. The two fields are absent.

```json
{
  "schemaVersion": 1,
  "appDetectionEnabled": true,
  "websiteDetectionEnabled": true
}
```

## PauseBehavior (companion, Kotlin)

```text
PauseBehavior
  PAUSEABLE     snapshot text "pauseable"     stops during a phone pause
  NOT_PAUSABLE  snapshot text "not-pausable"  keeps running during a phone pause

  fromSnapshot(text): NOT_PAUSABLE only for "not-pausable"; PAUSEABLE for anything else
```

## Snapshot (companion, stored)

The phone's copy of the Mac settings, in the app-private `snapshot.json`. The `Snapshot` data class gains two fields.

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `appDetectionPauseBehavior` | `PauseBehavior` | `PAUSEABLE` | Read from `appDetectionPauseBehavior`. |
| `websiteDetectionPauseBehavior` | `PauseBehavior` | `PAUSEABLE` | Read from `websiteDetectionPauseBehavior`. |

**Validation rules**

| Rule | Requirement |
|------|-------------|
| Both fields are written by `toJson()`, so they survive a companion restart. | FR-015, SC-004 |
| `appStoppedByPause(paused)` is true when `paused` is true and the app mode is `PAUSEABLE`. Same for `websiteStoppedByPause(paused)`. | FR-015 |
| A stopped detector drops only its own pending delay. | FR-015, US4 scenario 2 and 3 |
| The mode in the latest saved snapshot applies at the next detection event. | FR-016, US4 scenario 5 |

## PauseWindow (companion)

Unchanged. `untilEpochMs` lives in the companion's shared preferences and is managed by `PauseController`.

## Relationships

```text
Settings → Triggers (renderer)
   │  updateSettings({ triggers })
   ▼
store.js  triggers[].pauseBehavior
   │                          └──────────────────────────────────┐
   ▼                                                         ▼
idle-trigger, app-detection-trigger,                pairing-server.js (android-companion)
website-detection-trigger, extension-guard          buildSnapshot()
   │  isStoppedByPause(config, isMonitoringPaused())  │
   ▼                                                  ▼
lock-orchestration  (owner-checked cancel)       GET /v1/snapshot
                                                      │
                                                      ▼
                                               companion Snapshot
                                                  │  appStoppedByPause(paused)
                                                  │  websiteStoppedByPause(paused)
                                                  ▼
                                          MonitorRuntime → ConsequenceController
```
