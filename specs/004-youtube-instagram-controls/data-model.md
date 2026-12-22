# Data Model: YouTube & Instagram Distraction Controls

**Feature**: `specs/004-youtube-instagram-controls` | **Date**: 2026-12-20

Two persisted settings keys are added to `electron-store` via `store.js`; everything else is derived, in-memory state. The entities below are the contract the modules implement and the tests enforce. Field names in backticks are the exact wire/storage names used by [contracts/channel-rules.md](./contracts/channel-rules.md) and [contracts/distraction-rules.md](./contracts/distraction-rules.md).

## 1. Distraction controls (the eight toggles)

Persisted as store key **`distractionControls`**, shape:

```json
{
  "youtube": {
    "hideHomeFeed": true,
    "hideSidebarRecommendations": true,
    "hideEndScreenFeed": true,
    "hideEndScreenCard": true,
    "hideShorts": true
  },
  "instagram": {
    "followingOnly": true,
    "hideReelsTab": true,
    "hideExploreTab": true
  }
}
```

| Field | Type | Rule |
|-------|------|------|
| each of the eight keys | boolean | `true` on fresh install, on existing-install upgrade (key absent → default applies), and after a full settings reset (FR-003). `normalizeDistractionControls` coerces each to a real boolean, drops unknown keys, and restores missing keys to their defaults — a half-written or hand-edited payload always reads back as the full eight. |
| `youtube.hideHomeFeed` | boolean | Hides the Home feed's recommendations (header, search, navigation stay usable — story 1.1). The feed's own Shorts shelf goes with it (edge case: the shelf lives inside the feed). |
| `youtube.hideSidebarRecommendations` | boolean | Hides the watch page's sidebar recommendations only (stories 1.3/1.4). |
| `youtube.hideEndScreenFeed` | boolean | Hides the recommendations panel/grid around/after a video ends (stories 1.5/1.6). |
| `youtube.hideEndScreenCard` | boolean | Hides the overlay cards drawn on the finishing video (stories 1.7/1.8). Independent of the feed panel above. |
| `youtube.hideShorts` | boolean | Covers *all* Shorts surfaces: tab/sidebar entry, shelves (Home/Subscriptions/search/anywhere), links pointing at Shorts, and the player — opening a Shorts address shows no playable Short (FR-004). |
| `instagram.followingOnly` | boolean | Home route opens the chronological following feed; the algorithmic feed is not shown there while on, and Instagram's own switcher cannot leave the following feed (FR-009). |
| `instagram.hideReelsTab` / `instagram.hideExploreTab` | boolean | Hide the matching navigation button only; direct address navigation is untouched (FR-010, out of scope). |

Invariants: the eight toggles are independent — flipping one changes exactly its own surface (FR-003, story 1.10); they are plain settings with no friction gate and no pause interaction (spec assumption); persistence is the store's alone (`updateSettings({ distractionControls })` deep-merges per site with Boolean coercion).

**State transitions** (per surface, driven by re-apply passes):

```text
[rendered] --toggle on / blocked---> [data-siren-guard-hidden]  (hidden)
[hidden]   --toggle off / unblocked---> [rendered]              (attribute removed)
[playing Short] --Hide Shorts arrives---> [hidden + video paused]  (edge case)
[blocked page open] --channel removed + reload/settings refresh---> [normal page]
```

## 2. Blocked channel entry

Persisted as store key **`blockedChannels`**: an array of entries

```json
{ "id": "@name", "label": "@Name", "aliases": ["UC:UCxxxxxxxx"] }
```

| Field | Type | Rule |
|-------|------|------|
| `id` | string | The entry's canonical token — one of `@handle` (lowercased), `UC:UC…`, `C:name`, `USER:name`. Produced by `parseChannelEntry`; two entries never share an `id` (`normalizeBlockedChannels` deduplicates). |
| `label` | string | The operator's original trimmed input, for display in Settings. A legacy `/channel/UC…` URL yields a sensible label (`UC…`), satisfying the no-handle edge case. |
| `aliases` | string[] | Other tokens learned in-browser to belong to the same channel (entity 3). Starts empty; grows only through alias learning; never contains the entry's own `id`. |

Entry lifecycle: **absent → present** (accepted by form — handle or any channel-URL form, deduplicated against existing `id`s and `aliases`; a well-formed handle matching no channel is accepted and inert, story 3.12) → **present → absent** (Remove button; everything it hides returns, FR-008). An invalid input (video URL, bare word, empty) never becomes an entry and is reported inline (story 3.10). No cap in v1; ≥500 entries must stay usable (SC-009).

## 3. Channel alias (learned identity equivalence)

```json
{ "handle": "@name", "channelId": "UC:UCxxxxxxxx" }
```

| Field | Type | Rule |
|-------|------|------|
| `handle` / `channelId` | string tokens | One handle-form token paired with one channel-id token, extracted on the operator's machine from YouTube pages already open (a channel page's URL + canonical link). POSTed to the app over loopback (`/channel-alias`) **only when the pair touches a blocked token**. |

Application rules (`learnChannelAlias`): if both tokens are blocked *entries* → merge into one entry (survivor keeps the earlier `label`, absorbs the other's `id` into `aliases`, unions `aliases`; single list entry — story 3.9's hard case). If exactly one token matches a blocked entry (by `id` or `alias`) → record the other token on that entry's `aliases`. Otherwise → discard (aliases of unblocked channels are not stored). Persisted; delivered to the browser on the next `/sites` poll.

## 4. Distraction rules payload (the sync artifact)

What `GET /sites` serves as its additive **`distraction`** section — derived, never edited directly:

```json
{
  "toggles": { "youtube": { …entity 1… }, "instagram": { …entity 1… } },
  "blockedChannels": [ …entity 2 entries, id+label+aliases, capped to list size… ]
}
```

Rules: additive beside unchanged `targets`/`content`/`port` (FR-013); served from the store on every poll; consumed by `background.js` (cache + JSON-key change detection + tab notify) and cached in the service worker. The extension's runtime view of it is the **channel index** — a `Set` of every blocked token (`id`s ∪ `aliases`), rebuilt on each payload change, giving O(1) attribution checks (SC-009).

State: fresh extension → fetch on load/`onInstalled`/`onStartup`; suspended worker → alarm re-fetch (existing machinery); unreachable app → cached payload keeps enforcing (story 5.5); never-synced extension → enforces nothing (matches today's `targets = []` behavior).

## 5. Named surfaces (what hiding means, per site)

Not persisted — the fixed vocabulary the decisions and tests are written against.

**YouTube** (site `youtube.com`/`www.youtube.com` only):

| Surface | Toggle | Meaning of "hidden" |
|---------|--------|---------------------|
| Home feed | `hideHomeFeed` | The home browse's recommendation grid is not shown; header/search/nav remain (stories 1.1–1.2) |
| Sidebar recommendations | `hideSidebarRecommendations` | No recommended videos beside the player on watch pages (1.3–1.4) |
| End screen feed | `hideEndScreenFeed` | The end-of-video recommendations panel/grid is not shown (1.5–1.6) |
| End screen card | `hideEndScreenCard` | No overlay cards on the finishing video — no next-video thumbnails, subscribe prompts, links (1.7–1.8) |
| Shorts set | `hideShorts` | No Shorts tab/sidebar entry; no Shorts shelf anywhere (Home, Subscriptions, search, any section); no Shorts link shown; a Shorts address shows no playable player (FR-004) |

**Blocked-channel enforcement** (independent of all eight toggles — edge case): videos/Shorts of a blocked channel are hidden on Home, Subscriptions, search results (the channel's own result row may remain; opening it is blocked), sidebar recommendations, end screens/shelves (FR-007); the channel page and any of its videos/Shorts open to a blocked state with no playback (FR-008).

**Instagram** (site `instagram.com`/`www.instagram.com` only):

| Surface | Toggle | Meaning |
|---------|--------|---------|
| Home feed | `followingOnly` | The home route shows the chronological following feed and keeps showing it (FR-009) |
| Reels button | `hideReelsTab` | The Reels navigation button is not shown (4.4–4.5) |
| Explore button | `hideExploreTab` | The Explore navigation button is not shown (4.6–4.7) |

Degradation invariant (both sites): a surface whose markup drifted is simply not hidden; nothing throws, no page breaks, other controls unaffected (spec edge case).

## Relationships

```text
distractionControls (store) ──normalize──> distraction.toggles (/sites payload)
blockedChannels (store) ──normalize + learned aliases──> distraction.blockedChannels (payload)
payload ──poll──> background cache ──rules-changed──> content modules ──re-apply──> Named surfaces
YouTube page ──token pair──> alias ──POST /channel-alias──> store merge ──next poll──> payload (single entry)
blockedChannels entry ──buildChannelIndex──> token Set ──O(1)──> every attribution decision
```

Entity 1 and entity 2 are the only persisted state; entities 3–5 are derived and rebuilt from them, so persistence across Siren Guard / browser / extension restarts (FR-005, SC-005) reduces to the store plus the existing re-sync.
