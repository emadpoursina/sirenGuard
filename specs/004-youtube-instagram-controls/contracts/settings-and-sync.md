# Contract: Settings storage and loopback sync (`/sites`, `/channel-alias`, messages)

**Feature**: `specs/004-youtube-instagram-controls` | **Date**: 2026-12-20

This contract is the feature's persistence and transport boundary: the store keys the renderer writes, the additive `GET /sites` section the extension reads, the one new loopback endpoint, and the runtime messages between `background.js` and the content modules. Everything here is enforced by `test/00-store.test.js` and `test/website-server.test.js` (extended, no existing assertion touched — FR-013, SC-006).

## 1. Store keys (`store.js`)

Two new defaults join the `electron-store` defaults object (the `flaggedAndroidApps` precedent — new keys with defaults need no migration):

```js
distractionControls: defaultDistractionControls(),  // from distraction-rules.js; all eight toggles true
blockedChannels: [],                                 // normalized entries (contracts/channel-rules.md)
```

| Function | Signature | Rule |
|----------|-----------|------|
| `getDistractionControls()` | → `{ youtube: {…}, instagram: {…} }` | Always the full eight keys after `normalizeDistractionControls` (missing → default `true`; non-boolean → `Boolean()`; unknown keys/site dropped). |
| `setDistractionControls(partial)` | `partial: same shape (may omit sites/keys)` | Deep-merges per site, per key, coercing to boolean; never removes keys. |
| `getBlockedChannels()` | → entry[] | `normalizeBlockedChannels(store.get('blockedChannels'))`. |
| `setBlockedChannels(list)` | `list: raw[]` | Stores the normalized list (invalid entries dropped, token-deduplicated). |
| `getDistractionRules()` | → payload | `{ toggles: getDistractionControls(), blockedChannels: getBlockedChannels() }` — what `/sites` serves. |
| `learnChannelAlias(pair)` | `pair: { handle?, channelId? }` (each slot any valid channel token — four URL forms, T052) | Merges/extends per [channel-rules.md](./channel-rules.md) §4; no-op on invalid or non-blocked pairs. |

`getAllSettings()` includes `distractionControls` and `blockedChannels`; `updateSettings(partial)` handles `partial.distractionControls` and `partial.blockedChannels` via the setters above. `resetSettings()` (`store.clear()`) returns both to defaults — all eight on, list empty (FR-003, story 5.6). The renderer uses the existing `window.sirenGuardSettings.updateSettings` partial and the existing `settings:changed` broadcast — **no IPC channel is added, changed or removed**.

## 2. `GET /sites` — additive `distraction` section

Response (existing keys unchanged, one new key):

```json
{
  "targets": [ …unchanged… ],
  "port": 45217,
  "content": null,
  "distraction": {
    "toggles": {
      "youtube":  { "hideHomeFeed": true, "hideSidebarRecommendations": true,
                    "hideEndScreenFeed": true, "hideEndScreenCard": true,
                    "hideShorts": true },
      "instagram": { "followingOnly": true, "hideReelsTab": true, "hideExploreTab": true }
    },
    "blockedChannels": [
      { "id": "@name", "label": "@Name", "aliases": ["UC:UCxxxxxxxx"] }
    ]
  }
}
```

Rules: served on the same loopback-only server with the same CORS handling as today; `distraction` is always present (never null — defaults fill it); the section is derived via `getDistractionRules()`. A 500-entry list is served as ~500 small objects — within the existing 60 s poll cadence's budget on loopback (SC-009).

## 3. `POST /channel-alias` — new loopback endpoint

Request body (same JSON-body reader/caps as the existing POST handlers):

```json
{ "handle": "@name", "channelId": "UC:UCxxxxxxxx" }
```

| Aspect | Rule |
|--------|------|
| Validation | Both fields optional strings; forms re-validated by `learnChannelAlias` (any two distinct valid channel tokens merge — `@handle`, `UC:UC…`, `C:name`, `USER:name`, T052 — and a pair with fewer than two valid distinct tokens is a no-op `{ ok: true }` — never an error). |
| Effect | Store merge per [channel-rules.md](./channel-rules.md) §4; the merged list reaches the browser on the next `/sites` poll (≤60 s — SC-007 cadence). |
| Response | `{ ok: true }` (200); unreachable-app POSTs already fail silently in `background.js`. |
| Security posture | Loopback-bound like every existing endpoint; no new network permission anywhere (FR-013); nothing but a token pair is ever sent — no page content, no browsing history. |

## 4. Extension runtime messages (`background.js` ↔ content modules)

| Message | Direction | Reply | Rule |
|---------|-----------|-------|------|
| `siren-guard:get-distraction-controls` | content → background | `{ controls: payload \| null }` | Mirrors `get-content-rules`: reply from the service-worker cache; if no payload has ever loaded, trigger one fetch then reply (possibly `null`). |
| `siren-guard:rules-changed` | background → tabs | — | **Reused unchanged.** Sent whenever the cached payload's JSON key differs from the last applied one (the `applyContentRules` pattern, generalized). `content.js` keeps its existing handler; the new modules add their own listener and re-request controls. |
| `siren-guard:content-result`, `siren-guard:get-content-result`, `siren-guard:get-content-rules` | — | — | Unchanged in semantics and shape. |

## 5. `siren-guard-extension/manifest.json` — content script list

`content_scripts[0].js` becomes (order is load order; the pure modules must precede the site modules that use them, exactly as `content-match.js` precedes `content.js`):

```json
["content-match.js", "channel-rules.js", "distraction-rules.js",
 "youtube-controls.js", "instagram-controls.js", "content.js"]
```

No other manifest change: no new permissions, no new host entries, no new web-accessible resources (FR-013). `background.js` adds the two pure modules to `importScripts`. Each site module no-ops immediately off its hostnames, so the all-pages match pattern is unchanged and cheap.

## 6. Renderer additions (`renderer/settings.html`, `renderer/settings.js`)

Two new section shells (`#section-youtube` "YouTube", `#section-instagram` "Instagram") between Triggers and Reminder, plus script tags in load order:

```html
<script src="../siren-guard-extension/channel-rules.js"></script>  <!-- classic script; defines the same
     parseChannelEntry the extension uses; dual-mode guard keeps it inert as a plain script -->
<script src="sections/youtube.js"></script>
<script src="sections/instagram.js"></script>
```

`renderer/settings.js` calls `initYouTubeSection()` and `initInstagramSection()` beside the existing `init…Section()` calls. Both sections read/write via `window.dashboard.updateSettings` and re-render from `settings:changed` — the established `registerSection` pattern (spec finding). No new preload API, no new IPC.
