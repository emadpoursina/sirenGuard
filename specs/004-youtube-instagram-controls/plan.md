# Implementation Plan: YouTube & Instagram Distraction Controls

**Branch**: `youtube-instagram-controls` | **Date**: 2026-12-20 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-youtube-instagram-controls/spec.md`

## Summary

Siren Guard gains distraction-hiding controls for YouTube and Instagram plus a YouTube channel blocklist. Desktop Settings gets a **YouTube** section — five independent toggles (Hide Home feed, Hide recommended in sidebar, Hide end screen feed, Hide end screen card, Hide Shorts) and a Blocked channels list — and an **Instagram** section with three (Following only, Hide Reels tab, Hide Explore tab); all eight default on. All enforcement happens in the MV3 extension on `youtube.com` and `instagram.com`; the app only stores the settings and syncs them to the browser over the existing loopback `/sites` channel, exactly the split today's website-target and content rules use.

Five pieces deliver it:

- **Settings backend** — two new `store.js` keys (`distractionControls`, `blockedChannels`), all-default-on with no migration; served additively as a `distraction` section of `GET /sites`.
- **Channel identity** (`siren-guard-extension/channel-rules.js`, new, pure, dual-mode) — entry parsing (handle + all four channel-URL forms, form-based validity), token dedup, page-link tokenization, in-browser alias learning (`POST /channel-alias`, loopback) so the same channel entered differently is one entry and every surface attributes content to it, and an O(1) runtime index for ≥500 entries.
- **Surface decisions** (`siren-guard-extension/distraction-rules.js`, new, pure, dual-mode) — the toggle schema, route classifiers, a single editable selector table, per-surface hide decisions, blocked-page/no-player decisions.
- **Thin DOM modules** (`siren-guard-extension/youtube-controls.js`, `instagram-controls.js`, new) — hostname-gated, attribute-based hiding (`[data-siren-guard-hidden]`), blocked-state presentation with playback pause, SPA/late-render watching, best-effort degradation.
- **Settings UI** — `renderer/sections/youtube.js` (five toggles + blocked-channels list with invalid-entry feedback) and `renderer/sections/instagram.js` (three toggles), wired through the existing `window.dashboard.updateSettings`/`settings:changed` pattern; no new IPC.

Existing behavior is untouched: website triggers, page-content scanning, the loopback server's existing endpoints, their tests, and the manifest's permissions (FR-013). No new dependencies.

## Design

The rules behind each change are in [research.md](./research.md) and the shapes in [data-model.md](./data-model.md). This section lists what changes where, so `tasks.md` can be written from it.

### Shared pure modules (new)

| File | Change |
|------|--------|
| `siren-guard-extension/channel-rules.js` (new) | Dual-mode module (globals as a classic script, `module.exports` when required — the `content-match.js` pattern; `store.js` already requires from this directory). Owns channel identity per [contracts/channel-rules.md](./contracts/channel-rules.md): `parseChannelEntry` (handle + `/@`, `/channel/UC…`, `/c/`, `/user/` URL forms; form-based validity; everything else `null`), `tokensFromHref`, `normalizeBlockedChannels` (token dedup), `learnChannelAlias` (merge/extend), `buildChannelIndex` + `indexHas` (O(1) Set probes), `extractAliasPair` (channel page URL + canonical link → `{handle, channelId}`). |
| `siren-guard-extension/distraction-rules.js` (new) | Dual-mode module per [contracts/distraction-rules.md](./contracts/distraction-rules.md): `defaultDistractionControls`/`normalizeDistractionControls` (eight boolean keys, missing → on), `classifyYouTubeRoute`/`classifyInstagramRoute`, the exported `SURFACE_SELECTORS` table (one row set per named surface, end-screen card/feed rows kept separate, all Shorts rows), per-surface element decisions, `decideYouTubePage` (`blocked-page`/`no-shorts-player`/`none`) and `decideInstagramPage` (`force-following`/`none`). No I/O, no timers, no throws. |

### Settings backend (desktop app)

| File | Change |
|------|--------|
| `store.js` | Defaults gain `distractionControls: defaultDistractionControls()` (all eight on) and `blockedChannels: []` — no migration (electron-store merges defaults; upgrade/reset edge cases fall out). New getters/setters per [contracts/settings-and-sync.md](./contracts/settings-and-sync.md) §1: `getDistractionControls`/`setDistractionControls` (deep per-site merge, boolean coercion), `getBlockedChannels`/`setBlockedChannels` (normalized + deduped), `getDistractionRules` (the `/sites` payload), `learnChannelAlias` (persists `learnChannelAlias` merges). `getAllSettings`/`updateSettings` grow the two partial keys. |
| `website-server.js` | `GET /sites` adds the additive `distraction` section from `getDistractionRules()` — `targets`, `port`, `content` byte-identical. New `POST /channel-alias` (loopback, existing JSON reader/caps, `{ok:true}` always, merge delegated to the store). No other endpoint changes. |

### Extension

| File | Change |
|------|--------|
| `siren-guard-extension/manifest.json` | `content_scripts[0].js` becomes `["content-match.js", "channel-rules.js", "distraction-rules.js", "youtube-controls.js", "instagram-controls.js", "content.js"]`. **No permission/host change.** |
| `siren-guard-extension/background.js` | `importScripts` gains the two pure modules. `fetchTargets` parses `data.distraction` into cache with JSON-key change detection (the `applyContentRules` pattern generalized); a change pushes the existing `siren-guard:rules-changed` to all tabs via the existing notify path. New message handler `siren-guard:get-distraction-controls` (reply from cache; fetch-once-then-reply if never loaded — mirrors `get-content-rules`). New gated `postJson('/channel-alias', pair)` — sent only when a learned pair touches a blocked token. Everything else (targets, content rules, heartbeat, close-tab watch) untouched. |
| `siren-guard-extension/youtube-controls.js` (new) | Thin DOM glue, gated to `youtube.com`/`www.youtube.com`: on load and on `rules-changed`, request controls, build the channel index, inject once `[data-siren-guard-hidden]{display:none!important}`, then `apply()` per pass — walk `SURFACE_SELECTORS`, extract descriptors, call the decisions, set/remove the attribute; `decideYouTubePage` drives blocked-page presentation (hide the route's content, pause every `video`, insert the inline-styled "Blocked by Siren Guard" notice) and the no-Shorts-player state; channel-page routes run `extractAliasPair` and the gated alias POST. SPA watching per the `content.js` conventions: 1 s `location.href` poll + debounced (≈500 ms) `MutationObserver`. Every pass in try/catch — drift degrades to "surface not hidden". |
| `siren-guard-extension/instagram-controls.js` (new) | Thin DOM glue, gated to `instagram.com`/`www.instagram.com`: same attribute/poll/observer/degradation machinery; on the home route with `followingOnly`, actuate the Following entry, hide the For-you entry, and re-assert on mutation; `hideReelsTab`/`hideExploreTab` hide the `/reels`/`/explore` navigation anchors. Direct address navigation untouched. |

### Settings UI (renderer)

| File | Change |
|------|--------|
| `renderer/settings.html` | Two section shells (`#section-youtube`, `#section-instagram`) between Triggers and Reminder, plus script tags in order: `../siren-guard-extension/channel-rules.js` (dual-mode, inert as a classic script), `sections/youtube.js`, `sections/instagram.js`. |
| `renderer/sections/youtube.js` (new) | `initYouTubeSection()` on the `general.js`/`triggers.js` pattern: five `toggle-row` switches writing `distractionControls.youtube` via `window.dashboard.updateSettings`; a Blocked channels block on the `renderSimpleList` pattern — text input + Add (Enter or click) validating through the shared `parseChannelEntry`, invalid input shows inline feedback and adds nothing, entries list with Remove buttons and a count, persisting `blockedChannels` whole. Re-renders from `settings:changed` via `window.dashboard.registerSection`. Plain settings: no friction flow, no pause interaction. |
| `renderer/sections/instagram.js` (new) | `initInstagramSection()`: three `toggle-row` switches writing `distractionControls.instagram`. Same register/refresh pattern. |
| `renderer/settings.js` | Two init calls beside the existing ones. |
| `renderer/settings.css` | No new rules expected (existing `toggle-row`/`flagged`/`add-row`/`muted` classes cover the layout); only touched if the invalid-entry feedback needs one. |

### Tests

| File | Change |
|------|--------|
| `test/channel-rules.test.js` (new) | Every [channel-rules.md](./contracts/channel-rules.md) row: acceptance/dedup/rejection/alias-merge/index at 500 entries (FR-006, SC-003, SC-009). |
| `test/distraction-rules.test.js` (new) | Toggle defaults/normalization, classifiers, per-surface independence (SC-001), the Shorts set (SC-002), five-surface blocked hiding + search row exception, blocked-page/no-player decisions, Instagram behaviors (SC-004), scope gates. |
| `test/00-store.test.js` | New tests only: key defaults, persistence via `getAllSettings`/`updateSettings`, reset → defaults, list normalization, `learnChannelAlias` merge. |
| `test/website-server.test.js` | New tests only: `/sites` serves `distraction` beside unchanged `targets`/`content`; `/channel-alias` forwards to the store (mock extended). |
| All other suites | Untouched and must stay green (SC-006) — baseline 224 + 21 pass recorded in [research.md](./research.md) §9. |

### Documentation

| File | Change |
|------|--------|
| `README.md` | Settings walkthrough gains the YouTube and Instagram sections: the eight toggles, the blocked-channels list (handle/URL forms), that enforcement lives in the extension and syncs over loopback within ~a minute. |
| `CHANGELOG.md` | Entry under Unreleased for the feature. |

## Technical Context

**Language/Version**: JavaScript, CommonJS, ES2020+; extension files are plain browser scripts (dual-mode `module.exports` guard for the shared ones); renderer scripts are classic `<script>` files. Run by Electron, tested with Bun.

**Primary Dependencies**: `electron` ^43.0.0, `electron-store` ^11.0.2 — both already in use; **nothing added**. No jsdom/happy-dom: pure descriptor-consuming decisions keep the DOM behavior testable without a DOM.

**Storage**: Two new `electron-store` keys (`distractionControls`, `blockedChannels`) — defaults-on, no migration. The extension stores nothing durably; its cache re-syncs via `/sites`. No files, no network storage.

**Testing**: `bun run test` (`bun:test`, `mock.module`). New: two pure-module test files. Extended additively: `00-store`, `website-server`. The DOM glue and renderer sections are exercised by the quickstart's manual scenarios (the `content.js` trade).

**Target Platform**: macOS 12+ desktop app (Electron) + its MV3 extension in Chrome/Brave on the same machine, `youtube.com` and `instagram.com` desktop web only (FR-012).

**Project Type**: Desktop app (Electron menu-bar utility) with a companion browser extension.

**Performance Goals**: Enforcement passes cost (selector-table rows × candidate elements) with O(1) token probes — a 500-entry blocklist adds no perceptible delay on any listed surface; Settings list add/remove stays lag-free (SC-009). Mutation passes debounced ≈500 ms; URL poll 1 s (existing house values). `/sites` payload grows by the list size (≤ a few tens of KB at 500 entries) inside the existing 60 s loopback poll.

**Constraints**: Loopback-only communication; no new extension permissions or host entries (FR-013). Existing website-trigger and page-content behavior, and all their tests, unchanged. No dependence on or modification of Unhook. No friction gate and no pause interaction for the eight toggles. No cap on the list in v1. DOM hiding is best-effort and must degrade gracefully.

**Scale/Scope**: 6 new source files (4 extension + 2 renderer sections), 2 new test files, 8 edited files (store, server, manifest, background, settings html/js, 2 test suites, docs) + `settings.css` possibly untouched.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

`.specify/memory/constitution.md` is the unfilled template, so it defines no gates (the spec itself records this). As in features 002 and 003, the gates below come from the project's own rules: `.specs-fire/standards/constitution.md`, `coding-standards.md`, `tech-stack.md`, `testing-standards.md`.

| Gate | Before research | After design |
|------|-----------------|--------------|
| No new external dependency without approval | PASS. None planned. | PASS. Pure JS modules only; no jsdom (descriptors instead — Complexity Tracking). |
| Plain CommonJS JavaScript, no TypeScript | PASS | PASS. Dual-mode guard on the two shared modules is the established `content-match.js` pattern, not a new mechanism. |
| Surgical edits matching surrounding style | PASS | PASS. Store setters follow the `flaggedAndroidApps` path; `/sites` change is additive; renderer sections follow `general.js`/`triggers.js`. |
| Persistence isolated in `store.js` | PASS | PASS. Both keys live only in the store; the extension keeps in-memory cache only. |
| Bun is the package manager and test runner | PASS | PASS. `bun run test`; new/extended tests in the existing style. |
| Security-sensitive changes (loopback server, IPC) get additional review | PASS | PASS, flagged: `website-server.js` grows one additive section + one new validated loopback endpoint; renderer IPC surface unchanged (contracts/settings-and-sync.md documents both). |
| IPC contract changes documented; breaking ones noted | PASS | PASS. No Electron IPC change at all; the extension-facing `/sites` and `/channel-alias` contracts are documented. |
| Tests never lock the real screen or write the real settings file | PASS | PASS. Store stubbed as today; pure modules need no Electron. |
| Conventional Commits on a feature branch | PASS | PASS. All work lands on `youtube-instagram-controls` (feature worktree from `master`). |
| README kept up to date | PASS | PASS. README + CHANGELOG in the Design tables. |
| Research, then plan, then execute for changes touching 2+ files | PASS. This plan is that step. | PASS |
| Extension/loopback servers change only additively; loopback binding never widens | PASS | PASS. Existing endpoints and their tests byte-identical; the server still binds `127.0.0.1` only; no new permission anywhere. |

**Gate result**: PASS on both sides. No violation needs the Complexity Tracking table beyond the entries below.

## Project Structure

### Documentation (this feature)

```text
specs/004-youtube-instagram-controls/
├── plan.md                       # This file
├── research.md                   # Phase 0 — R1–R9 resolved
├── data-model.md                 # Phase 1 — five entities
├── quickstart.md                 # Phase 1 — automated + manual validation
├── contracts/
│   ├── settings-and-sync.md     # Store keys, /sites distraction, /channel-alias, messages, manifest
│   ├── channel-rules.md          # parse/tokens/dedup/alias/index contract
│   └── distraction-rules.md      # Toggle schema, classifiers, selector table, decisions
└── spec.md
```

`tasks.md` is created by the tasks stage, not by this command.

### Source Code (repository root)

```text
store.js                                  # distractionControls + blockedChannels keys, getters/setters, alias merge.
website-server.js                         # /sites distraction section; POST /channel-alias.
siren-guard-extension/
├── channel-rules.js                      # New. Pure. Entry parsing, tokens, dedup, alias, index.
├── distraction-rules.js                  # New. Pure. Toggle schema, classifiers, selector table, decisions.
├── youtube-controls.js                   # New. Thin DOM: YouTube surfaces, blocked pages, alias extraction.
├── instagram-controls.js                 # New. Thin DOM: following feed, Reels/Explore buttons.
├── background.js                         # Cache + notify distraction payload; get-distraction-controls reply; alias POST.
└── manifest.json                         # content_scripts js list only.
renderer/
├── settings.html                          # Two section shells + three script tags.
├── settings.js                            # Two init calls.
└── sections/
    ├── youtube.js                        # New. Five toggles + Blocked channels list.
    └── instagram.js                       # New. Three toggles.
test/
├── channel-rules.test.js                 # New.
├── distraction-rules.test.js             # New.
├── 00-store.test.js                      # Extended additively.
├── website-server.test.js                # Extended additively.
└── (all other files untouched)
README.md
CHANGELOG.md
```

**Structure Decision**: No new top-level directory or package. The two pure modules live in `siren-guard-extension/` beside `content-match.js` because three consumers meet there — the extension's scripts, `background.js`'s `importScripts`, and Node (`store.js`, tests) — and the codebase already requires across that boundary (`store.js` → `./siren-guard-extension/content-match`). The thin DOM modules sit beside `content.js`; the renderer sections beside the other sections. Nothing else moves.

```mermaid
flowchart LR
  subgraph app [Desktop app Electron]
    UI[Settings: 8 toggles + blocklist] -->|settings:update| ST[store.js<br/>distractionControls + blockedChannels]
    ST -->|getDistractionRules| SRV[website-server /sites + /channel-alias<br/>loopback 127.0.0.1]
  end
  subgraph ext [Chrome MV3 extension]
    BG[background.js<br/>60s poll + alarm, cache, key-diff] -->|rules-changed| YT[youtube-controls.js] & IG[instagram-controls.js]
    CR[channel-rules index] -.O(1) probes.-> YT
    DR[distraction-rules decisions] -.-> YT & IG
    YT -->|alias pair, only if blocked| SRV
  end
  SRV -->|distraction payload| BG
  YT --> S1[YouTube surfaces + blocked pages]
  IG --> S2[Following feed + nav buttons]
```

## Risks

| Risk | Handling |
|------|----------|
| YouTube/Instagram markup drift (spec edge case). | All selectors live in one exported table; every application pass is try/catch; drift degrades to "surface not hidden", never a broken page or a crash; the quickstart re-verifies each surface live. |
| The end-screen card/feed split is the one ambiguous surface pair. | Two independent row sets in the table per the clarified definitions; the quickstart plays a video to its end with each toggle alone and both; both together remove the end screen entirely, either alone leaves the other visible. |
| Handle↔`/channel/UC…` may stay two entries until the operator's browser once visits that channel page. | Token-based enforcement is correct for both forms the whole time (each entry enforces by its own token); the alias POST merges the list on the first channel-page visit; documented as best-effort in research §2 — no wrong un-block is ever possible. |
| Instagram's feed switcher and tab labels move/get localized. | Switcher located by tab role + entry text, re-asserted on every mutation; nav buttons matched by stable `/reels`/`/explore` hrefs; failure degrades silently (research §6). |
| MV3 service-worker suspension loses cache. | Existing alarm + poll + onInstalled/onStartup re-fetch cover it; content modules re-request on `rules-changed` (same as content rules today). |
| `/sites` payload grows with the list (500 entries). | Entries ship as `{id,label,aliases}` only; a few tens of KB per 60 s loopback poll; index build is a Set of ≤ a few thousand strings. |
| The renderer loading `../siren-guard-extension/channel-rules.js` as a classic script is a new path in `settings.html`. | Same file, same no-bundler mechanism as the extension's own scripts; dual-mode guard keeps it inert; quickstart covers the Settings UI; fallback (documented, last resort) is a small duplicate validator in the renderer if `loadFile` ever blocks the relative parent path. |
| Blocked watch pages must never play, even mid-playback. | The blocked-page decision pauses every `video` element and hides the player on arrival and on every subsequent pass; re-asserted by the observer while the settings are live. |
| End-screen wall stills carry no per-card channel identity — live DOM (2026-12-21) shows only a `/watch?v=` href plus a plain-text author byline, no channel link/`aria-label`/`data-*` owner. | Operator accepted as non-blocking (critic C1, FR-007 partial): the wall stays toggle-only via **Hide end screen feed**, and per-item blocked attribution there is a documented follow-up needing a real channel-identity source (page-data/video-id→channel map or an accepted author-text match) — never a video-id heuristic (README "Known limitation — blocked channels on the end-screen wall"). |

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Four new extension files (2 pure + 2 thin) | The pure/thin split is what makes FR-014's automated coverage possible without a DOM dependency; the YouTube/Instagram split keeps two very different DOM jobs from sharing one module. | One `distraction-controls.js` would mix pure decisions with site glue, putting every surface rule out of unit-test reach; testing real DOM needs jsdom (new dependency, forbidden). |
| Alias learning + merge (channel identity beyond one token) | FR-006 requires one list entry for the same channel in different forms and FR-007 requires attribution on every surface; passive page-side learning is the only mechanism that needs no new network permission. | Tokens-only enforcement leaves handle-vs-UC permanently unmergeable; an API/page-fetch lookup breaks the loopback-only constraint and the accept-unmatched-handles rule. |
| `settings.html` script tag into `siren-guard-extension/` | One source of truth for entry validation between the renderer input and the extension/store. | Duplicating the parse regexes in `renderer/sections/youtube.js` drifts from the shipped validator; a bundler/shared package violates the no-bundler/no-deps architecture. |
| Descriptor-based decision API (not live elements) | `bun:test` has no DOM; FR-014 demands the five-surface hiding, blocked pages and the Shorts set covered automatically. | Selector-currency tests against live pages are network-flaky; skipping coverage fails FR-014/SC-008. |
| Reusing `siren-guard:rules-changed` for controls changes | One notify path; `content.js` already handles the message idempotently; no new message plumbing in `background.js`. | A parallel `controls-changed` message duplicates notify + listener machinery for zero behavioral gain. |

## Phase 0 and Phase 1 outputs

- [research.md](./research.md): R1–R9 resolved — store keys and `/sites` delivery, the channel-identity model with alias learning, blocked-page presentation, the attribute-based hiding architecture, the end-screen split, Instagram mechanics, the pure/thin testability split, MV3 lifecycle, and the verified test baseline (224 + 21 pass, plus the worktree `config.js` prerequisite).
- [data-model.md](./data-model.md)
- [contracts/settings-and-sync.md](./contracts/settings-and-sync.md)
- [contracts/channel-rules.md](./contracts/channel-rules.md)
- [contracts/distraction-rules.md](./contracts/distraction-rules.md)
- [quickstart.md](./quickstart.md)
