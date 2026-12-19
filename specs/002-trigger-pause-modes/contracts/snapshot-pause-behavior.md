# Contract: Pause behavior in the pairing snapshot

**Applies to**: `pairing-server.js` on the Mac (branch `android-companion` only) and the companion's `Snapshot` model.

This is an addition to the v1 pairing contract, `specs/001-android-companion/contracts/lan-pairing-http.md` on the `android-companion` branch: `GET /v1/snapshot`. That file does not exist on `trigger-pause-modes`. It adds two optional fields and changes nothing else. The data rules are in [../data-model.md](../data-model.md).

## `GET /v1/snapshot` (version 1, extended)

| Field | Type | Required | Sent by | Value |
|-------|------|----------|---------|-------|
| `appDetectionPauseBehavior` | string | No | A Mac app with this feature, always | `pauseable` or `not-pausable` |
| `websiteDetectionPauseBehavior` | string | No | A Mac app with this feature, always | `pauseable` or `not-pausable` |

- `schemaVersion` stays `1`. The companion refuses any other value, so this feature must not raise it.
- Each field comes from the `pauseBehavior` of the matching Mac trigger, after the reading rule in [trigger-pause-behavior.md](./trigger-pause-behavior.md). The Mac therefore sends `not-pausable` when its stored value is missing or unrecognized.
- Idle-timer and Extension guard are not sent. The phone does not evaluate them.
- Authentication, the other fields and the media endpoint are unchanged.

**Example**: App-detection set to Pauseable on the Mac.

```json
{
  "schemaVersion": 1,
  "syncedAt": "2026-12-18T10:00:00.000Z",
  "appDetectionEnabled": true,
  "websiteDetectionEnabled": true,
  "appDetectionPauseBehavior": "pauseable",
  "websiteDetectionPauseBehavior": "not-pausable",
  "appDelaySec": 10,
  "websiteDelaySec": 10
}
```

**Example**: a Mac app without this feature. The two fields are absent.

```json
{
  "schemaVersion": 1,
  "appDetectionEnabled": true,
  "websiteDetectionEnabled": true,
  "appDelaySec": 10,
  "websiteDelaySec": 10
}
```

## How the companion reads a field

| Snapshot text | Companion mode | During a pause on the phone |
|---------------|----------------|------------------------------|
| `"not-pausable"` | `NOT_PAUSABLE` | The detector keeps running and can fire. |
| `"pauseable"` | `PAUSEABLE` | The detector stops. Its pending delay is discarded. |
| Field absent, `null`, or any other text | `PAUSEABLE` | The detector stops. |

A missing or unknown field is treated as Pauseable because it comes from a Mac app that cannot send the choice, and a pause stopped every detector before this feature (FR-017).

## What each side must accept

| Mac app | Companion | Result |
|---------|-----------|--------|
| With this feature | With this feature | The companion enforces the mode of each trigger from its latest successful sync. |
| Without this feature | With this feature | The sync succeeds. Both detectors stop during a phone pause. |
| With this feature | Without this feature | The sync succeeds. The older companion ignores the two fields and stops both detectors during a pause. |
| Without this feature | Without this feature | Unchanged. |

## Enforcement on the companion

| Rule | Requirement |
|------|-------------|
| While a phone pause is active, a detector whose mode is `PAUSEABLE` does not fire and drops its pending delay. | FR-015 |
| While a phone pause is active, a detector whose mode is `NOT_PAUSABLE` fires after its normal delay with the normal consequence. | FR-015 |
| Stopping one detector does not stop or reset the other. | FR-015 |
| The mode from the latest saved snapshot applies at the next detection event, also during a pause. | FR-016 |
| When the Mac cannot be reached, the last saved snapshot stays in use. | FR-016 |
| The saved snapshot keeps the two fields, so the mode survives a companion restart. | SC-004 |

## Companion model

| Name | Kind | Rules |
|------|------|-------|
| `PauseBehavior` | enum | `PAUSEABLE`, `NOT_PAUSABLE`. `fromSnapshot(text)` follows the table above. |
| `Snapshot.appDetectionPauseBehavior` | field | Defaults to `PAUSEABLE`. |
| `Snapshot.websiteDetectionPauseBehavior` | field | Defaults to `PAUSEABLE`. |
| `Snapshot.appStoppedByPause(paused)` | function | True when `paused` and the app mode is `PAUSEABLE`. |
| `Snapshot.websiteStoppedByPause(paused)` | function | True when `paused` and the website mode is `PAUSEABLE`. |
