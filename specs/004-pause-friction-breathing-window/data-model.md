# Data Model: Android Pause Friction Scaling and Relapse Breathing Window

**Feature**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

Five entities carry the feature: one persisted Mac setting, one wire field, one phone-side copy of it, one pure pause-wait rule, and one ephemeral phone state machine. Nothing existing changes shape; every addition is optional-or-defaulting so old snapshots and old installs keep working.

## 1. Breathing window setting (Mac, persisted)

Persisted by `store.js` inside the existing `reminder` object (electron-store `config.json`). See [research.md](./research.md) decision 1–2.

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `reminder.breathingWindowSec` | integer | `5` | Whole seconds only. Accepted range 1–30 inclusive (FR-005, FR-006). |

**Validation** — `store.js` exports `normalizeBreathingWindowSec(value, fallback)`:

| Input `value` | Stored result |
|---------------|---------------|
| Whole number 1–30 | `value` |
| Anything else (0, 45, 2.5, `'abc'`, `null`, missing) | `fallback` (the previous valid value; `5` when none exists yet) |

- `defaultReminder()` includes `breathingWindowSec: 5`, so a fresh install, an upgrading install (store merge), and `resetSettings()` (`store.clear()`) all read 5 (US2/AC1, AC5).
- `setReminder()` runs the normalizer, so no value outside 1–30 is ever stored (FR-006) — the renderer refusal is the UX, this is the invariant.
- Persistence, restart survival and reset ride the existing electron-store paths unchanged.

**State transitions (setting)**: `unset → 5` on first read; `5 ⇄ n` (1–30) on each valid immediate save; `n → 5` on settings reset. Invalid entries are non-transitions (the field keeps its value).

## 2. Snapshot wire field (Mac → phone, `GET /v1/snapshot`)

Full contract: [contracts/snapshot-breathing-window.md](./contracts/snapshot-breathing-window.md).

| Field | Type | Required | Value |
|-------|------|----------|-------|
| `reminder.breathingWindowSec` | integer | No — sent by a Mac with this feature, always | Whole seconds, 1–30 (normalized from the store before sending) |

- `schemaVersion` stays `1` (research.md decision 3).
- `buildSnapshot()` in `pairing-server.js` normalizes through the same store helper, so a hand-edited store still yields an in-range wire value.
- The field joins `reminder.caption` and `reminder.minWatchSec` in the existing nested object; no other snapshot field moves.

## 3. Companion copy of the field (phone, persisted snapshot)

Lives in `SnapshotModels.kt → ReminderCopy` (data-class default plus a pure, JVM-testable reader — the `PauseBehavior`/`normalizeDelay` pattern).

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `ReminderCopy.breathingWindowSec` | `Int` | `5` | Always a whole 1–30 after the reading rule below |

**Reading rule** — `ReminderCopy` companion, `breathingWindowFrom(raw: Double?): Int` (FR-008, spec edge case):

| Synced raw value | Phone uses |
|------------------|------------|
| Field absent / `null` | `5` (older Mac; sync succeeds) |
| Whole number 1–30 | that value |
| Whole number below 1 (incl. 0, negatives) | `1` |
| Whole number above 30 | `30` |
| Not a whole number (e.g. `2.5`) | `1` (spec edge-case table; a real Mac never sends one — research.md decision 4) |

- `fromJson` calls the pure reader (it takes the raw double and checks wholeness itself, so org.json cannot silently truncate `2.5 → 2`).
- `toJson` writes the field back: `SnapshotStore.saveSnapshotJson()` re-serializes through `Snapshot.toJson()`, so the synced value survives a companion restart and offline use (SC-004; the pause-behavior precedent).
- An older phone ignores the unknown key inside `reminder` (its `fromJson` reads only known keys) — sync succeeds both directions.

## 4. Pause confirmation wait (phone, ephemeral)

A pure rule, not state: `FrictionGate.countdownSecForPause(minutes: Int): Int` (FR-001–FR-004, research.md decision 5).

| Request | Countdown |
|---------|-----------|
| Pause for 5 / 10 / 15 / 20 / 30 minutes | 5 / 10 / 15 / 20 / 30 seconds |
| Pause for any positive minutes > 30 | 30 seconds (cap) |
| Anything not a positive number of minutes | 30 seconds (fallback) |
| Every non-pause gate (quit monitoring) | 30 seconds (default parameter, call site unchanged) |

The wait exists only while the confirmation dialog is open; the confirmation-phrase rules and the countdown-unlock mechanism are unchanged (US1/AC7).

## 5. Breathing window (phone, ephemeral runtime state)

One `BreathingWindow` instance per detector (`appBreath`, `siteBreath`) owned by `ConsequenceController`, beside the two `DelayThenFire` timers. Pure wall-clock state, never persisted: after a phone restart there is no block, so the next visit is a first detection (spec edge case).

| Field | Type | Meaning |
|-------|------|---------|
| `identityKey` | `String?` | The relapse identity the window covers (`pkg:…` / `site:…`), `null` when idle |
| `sinceMs` | `Long` | Wall clock of the first relapse observation (the anchor; FR-013) |

**States**: `Idle` → `Armed(key, sinceMs)` → `Expired(fire)` or `Cancelled(→ Idle)`.

**Transitions** (events are the existing observation/leave/reset callbacks; full module contract in [contracts/companion-pause-wait-and-breathing-window.md](./contracts/companion-pause-wait-and-breathing-window.md)):

| # | Event | Guard | Effect |
|---|-------|-------|--------|
| 1 | Relapse observed (`block.isRelapse` true), window idle, no overlay showing | FR-009 | Arm: `Armed(key, nowMs)`; nothing visible (FR-014) |
| 2 | Same identity observed again while armed | — | No restart, no extension (FR-013); fire only when `nowMs − sinceMs ≥ breathingWindowSec·1000` |
| 3 | Window expiry reached with same identity active | FR-011 | `Expired` → `observe` returns fire; overlay + existing relapse flow; window resets |
| 4 | Flagged app left foreground / matching page closed or navigated away | FR-010 | `Cancelled` → `Idle`; no overlay, no Home, no block restart |
| 5 | Different identity observed / block expired | spec edge cases | `Cancelled` → `Idle`; that observation follows the normal delay-then-fire |
| 6 | Episode completes (`completeEpisode`) | — | Both windows reset with the delays (the block restarts from completion as today) |
| 7 | Pause starts, detector Pauseable | FR-015 | `Cancelled` (same path as 4 — the pending fire it replaces is discarded) |
| 8 | Pause starts, detector Not-pausable | FR-015 | Window keeps running; can expire and fire during the pause |
| 9 | Stop monitoring / quit monitoring | FR-015 | `Cancelled` in every case (`ConsequenceController.reset()`) |
| 10 | Overlay already showing when a relapse is observed | spec edge case | No arm, no fire; one overlay at a time (FR-016) |
| 11 | Relapse re-observed after a leave during the same block | FR-013 | Transition 1 again: a fresh window with a new anchor |

Expiry is evaluated at observation time (poll-driven, like every existing timer), so the overlay appears within ≤1 s of the configured expiry — the same granularity today's delays have (research.md decision 7).

## Relationships

```text
Mac store.reminder.breathingWindowSec ──buildSnapshot()──▶ snapshot.reminder.breathingWindowSec
                                                                      │ GET /v1/snapshot (schemaVersion 1)
                                                                      ▼
                                          ReminderCopy.breathingWindowSec (default 5, reading rule)
                                                                      │ MonitorRuntime passes it into
                                                                      ▼
                                          ConsequenceController.observe(…, breathingWindowSec)
                                                                      │ arms/evaluates on relapse
                                                                      ▼
                                          BreathingWindow (app/site) ──expiry──▶ existing fire() → overlay + 5-min block
```

The re-entry block (`ReEntryBlock`), the overlay (`ReminderOverlay`), the delay-then-fire timers, `PauseController` and the desktop `friction-gate.js` are all unchanged in shape and behavior (FR-016, FR-017); the block's five-minute duration appears nowhere in the new state.
