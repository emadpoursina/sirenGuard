# Contract: Breathing window in the pairing snapshot

**Applies to**: `pairing-server.js` on the Mac (branch `pause-friction-breathing-window`, merging to `master`) and the companion's `Snapshot`/`ReminderCopy` models (branch `android-companion`). The two branches stem from the same `master` (`ba0969c`) and the field is spelled identically on both.

This is an addition to the v1 pairing contract, `GET /v1/snapshot`, in the tradition of `specs/002-trigger-pause-modes/contracts/snapshot-pause-behavior.md`. It adds one optional nested field and changes nothing else. The data rules are in [../data-model.md](../data-model.md) §1–§3.

## `GET /v1/snapshot` (version 1, extended)

| Field | Type | Required | Sent by | Value |
|-------|------|----------|---------|-------|
| `reminder.breathingWindowSec` | integer | No | A Mac app with this feature, always | Whole seconds 1–30, normalized from the Mac store before sending |

- `schemaVersion` stays `1`. The companion refuses any other value, so this feature must not raise it (and does not need to: the field is optional-and-defaulting).
- The field rides the existing `reminder` object beside `caption` and `minWatchSec`. Authentication, every other field, the media endpoint and both pause-behavior fields are unchanged.
- The Mac normalizes with the same rule it stores by (`normalizeBreathingWindowSec` in `store.js`), so the wire never carries 0, 31, a fraction, or a non-number even if the config file was hand-edited.

**Example**: a Mac with the breathing window set to 12.

```json
{
  "schemaVersion": 1,
  "syncedAt": "2026-12-20T10:00:00.000Z",
  "appDetectionEnabled": true,
  "websiteDetectionEnabled": true,
  "reminder": {
    "caption": "Why are you breaking the loop?",
    "minWatchSec": 10,
    "breathingWindowSec": 12,
    "mediaKind": "none"
  }
}
```

**Example**: a Mac app without this feature. The field is absent.

```json
{
  "schemaVersion": 1,
  "appDetectionEnabled": true,
  "reminder": { "caption": "", "minWatchSec": 10, "mediaKind": "none" }
}
```

## How the companion reads the field

| Synced `reminder.breathingWindowSec` | Companion uses | Why |
|---------------------------------------|----------------|-----|
| Field absent / `null` | `5` seconds | An older Mac cannot send it; the feature default applies and the sync succeeds (FR-008, SC-006). |
| Whole number 1–30 | that value | The configured window (FR-009). |
| Whole number below 1 (0, negatives) | `1` | Clamped to the nearest bound (FR-008). |
| Whole number above 30 | `30` | Clamped to the nearest bound (FR-008). |
| Not a whole number (e.g. `2.5`) | `1` | The spec's edge-case table; a real Mac never sends one (see [../research.md](../research.md) decision 4). |

The reading rule is a pure function (`ReminderCopy` companion) so it is JVM-unit-testable even though `org.json` is stubbed in JVM tests; the wire shape itself is pinned on the Mac side by `test/pairing-server.test.js` — the same division of labor `PauseBehaviorTest.kt` documents for the pause-behavior fields.

## What each side must accept

| Mac app | Companion | Result |
|---------|-----------|--------|
| With this feature | With this feature | The phone enforces the synced window on every relapse, from its last successful sync, offline included. |
| Without this feature | With this feature | The sync succeeds; the phone breathes for the 5-second default. |
| With this feature | Without this feature | The sync succeeds; the older phone ignores the unknown key inside `reminder` and behaves as before. |
| Without this feature | Without this feature | Unchanged. |

## Enforcement

| Rule | Requirement |
|------|-------------|
| The Mac includes the field in every snapshot, normalized to a whole 1–30. | FR-007 |
| The phone works from its last successful sync while the Mac is unreachable; the saved snapshot keeps the field across a companion restart (`Snapshot.toJson()` round-trip). | FR-007, SC-004 |
| A changed Mac value applies from the phone's next successful sync; a running window keeps its original length. | SC-004, spec edge case |
| No sync ever fails because of the field, in either direction. | FR-008, SC-006 |
| The phone uses the value only for relapses; first detections keep the configured `appDelaySec`/`websiteDelaySec`. | FR-012 |

## Companion model

| Name | Kind | Rules |
|------|------|-------|
| `ReminderCopy.breathingWindowSec` | field | `Int`, default `5`; always a whole 1–30 after the reading rule. |
| `ReminderCopy` companion reader | pure function | Absent → 5; whole 1–30 → as-is; below 1 or not whole → 1; above 30 → 30. |
| `Snapshot.toJson()` / `fromJson()` | round-trip | The field survives the save/re-read cycle (offline snapshot persistence). |
