# Contract: Distraction rules (`siren-guard-extension/distraction-rules.js`)

**Feature**: `specs/004-youtube-instagram-controls` | **Date**: 2026-12-20

`distraction-rules.js` is the feature's decision boundary for everything except channel identity ([channel-rules.md](./channel-rules.md)): the toggle schema, the route classifiers, the per-surface hiding decisions, and the page-level blocked/no-player decisions. Dependency-free, dual-mode (globals + `module.exports`). Every rule below is enforced by `test/distraction-rules.test.js` (FR-001–FR-010, FR-012, SC-001–SC-004, SC-009).

The thin DOM modules (`youtube-controls.js`, `instagram-controls.js`) extract *descriptors* from live elements and apply the returned actions; they contain no testable logic of their own (the `content-match.js`/`content.js` split — research §7).

## 1. Toggle schema

`defaultDistractionControls()` → the eight-key nested shape of [data-model.md](./data-model.md) §1, all `true`.

`normalizeDistractionControls(raw)` → the full eight keys with real booleans: missing key/site → default `true`; non-boolean → `Boolean()`; unknown keys/sites dropped; `null`/non-object input → defaults. Used by the store (`setDistractionControls`), by `background.js` (payload validation) and by the content modules (defensive re-parse of the cached payload).

Display-name mapping used by the Settings sections:

| Key | Settings label |
|-----|---------------|
| `youtube.hideHomeFeed` | Hide Home feed |
| `youtube.hideSidebarRecommendations` | Hide recommended in sidebar |
| `youtube.hideEndScreenFeed` | Hide end screen feed |
| `youtube.hideEndScreenCard` | Hide end screen card |
| `youtube.hideShorts` | Hide Shorts |
| `instagram.followingOnly` | Following only |
| `instagram.hideReelsTab` | Hide Reels tab |
| `instagram.hideExploreTab` | Hide Explore tab |

## 2. Route classifiers

`classifyYouTubeRoute(pathname)` → `'home' | 'watch' | 'shorts' | 'channel' | 'search' | 'other'`:

| Path | Route |
|------|-------|
| `/` or `` | `home` |
| `/watch` (with `v=` query) | `watch` |
| `/shorts/…`, `/shorts` | `shorts` |
| `/@…`, `/channel/…`, `/c/…`, `/user/…` | `channel` |
| `/results` | `search` |
| everything else | `other` |

`classifyInstagramRoute(pathname)` → `'home' | 'reels' | 'explore' | 'other'` (`/` → home, `/reels…` → reels, `/explore…` → explore).

Both are pure path functions; the URL poll in the DOM glue re-classifies on every SPA route change.

## 3. Selector table

`SURFACE_SELECTORS` is exported data: for each named surface, an ordered candidate list of `{ selector, surface, kind }` rows (selector string; which toggle/surface it serves; descriptor kind for extraction). Requirements:

- One row set per named surface; the Shorts set has rows for the tab/sidebar entry, shelves, links and the player route.
- The end-screen rows keep the two clarified surfaces separate: **card** rows target the on-video overlay container/elements; **feed** rows target the end-state recommendations panel/wall and the watch page's end-of-video up-next cluster (research §5).
- Adding/renaming a selector never requires a code change elsewhere — the table is the only place markup knowledge lives (degradation policy: a drifted selector hides nothing, throws nothing).

## 4. Descriptor decisions (element level)

Descriptors are plain objects extracted by the DOM glue: `{ kind, href?, classes?, text? }` where `href` is the element's (or its channel-link descendant's) resolved href. The decisions:

| Function | Rule |
|----------|------|
| `shouldHideForSurface({ descriptor, route, controls, index })` → boolean | **Home feed**: hide iff `route === 'home'` and `hideHomeFeed`. **Sidebar**: iff `route === 'watch'` and `hideSidebarRecommendations`. **End screen feed / card**: iff `route === 'watch'` and the matching toggle. **Shorts shelf / link / nav**: iff `hideShorts` (any route) — a shelf on Home is controlled by `hideShorts` when `hideHomeFeed` is off, and goes with the feed when it is on (edge case; the feed's own pass already hides the whole grid). **Shorts player** handled at page level (§5). |
| `shouldHideBlockedItem({ descriptor, index })` → boolean | iff any channel token found in the descriptor's hrefs is in the index — applies on `home`, `search`, `watch` (sidebar + end-screen items) and shelf rows across routes (FR-007). On `search`, items of the **video-result kinds** hide; the channel's own result-row kind never hides here (its *page* is blocked on open instead) — the spec's search edge case. |
| Combined per element: hide iff either function says hide. | Toggle-hiding and blocked-hiding are independent overlays; both flip off when a re-apply pass finds them no longer applicable (restore = remove `data-siren-guard-hidden`). |

Per-surface independence (FR-003) is structural: each decision reads exactly its own toggle (plus, for blocked items, the index) and no other toggle's surface appears in another toggle's rows.

## 5. Page-level decisions

| Function | Rule |
|----------|------|
| `decideYouTubePage({ route, tokens, controls, index })` → `{ action, reason }` | `route === 'channel'` and a route token in the index → `{ action: 'blocked-page' }` (FR-008, story 3.6). `route === 'watch'` and the page's owner token(s) in the index → `{ action: 'blocked-page' }` — the video must never start (story 3.7). `route === 'shorts'` and (a route token in the index **or** `hideShorts`) → `{ action: 'blocked-page' }` / `{ action: 'no-shorts-player' }` respectively — in both cases no playable player (FR-004, story 2.6; blocked-channel Shorts are blocked with every toggle off — edge case). Otherwise `{ action: 'none' }`. |
| `decideInstagramPage({ route, controls, switcherState })` → `{ action }` | `route === 'home'` and `followingOnly` → `{ action: 'force-following' }` — click/hold the Following entry, hide the For-you entry; when the switcher reports the algorithmic feed shown, re-assert. `followingOnly` off → `{ action: 'none' }` (both feeds behave as usual — FR-009). |

`derivePageOwnerTokens({ route, pathname, ownerHrefs, canonicalHref })` → `string[]` decides **which page sources may identify this page's owner** (T053): the route's own `pathname` for `channel` routes only (`/watch?v=` and `/shorts/<id>` are not channel forms), every owner byline href the DOM glue found (the glue scopes those rows per route), and the `canonicalHref` for `channel`/`shorts` routes. Non-channel hrefs are dropped by `tokensFromHref`, duplicates collapse, order is preserved. A canonical `/shorts/<id>` therefore yields nothing and a blocked Short's owner token comes from the rendered reel DOM — the glue falls back to scanning the visible `ytd-reel-video-renderer` for a channel-form href before this function runs (FR-008, US3 AC7).

Blocked-page presentation (both decisions): the DOM glue hides the route's content container, pauses every `video` element, and inserts one fixed, inline-styled notice "Blocked by Siren Guard" (research §3). Removal + reload (or a settings refresh) restores the page (story 3.8).

## 6. Scope and degradation invariants (FR-012)

1. Every decision above is reachable only for `youtube.com`/`www.youtube.com` and `instagram.com`/`www.instagram.com` (hostname gate in the DOM glue, exact match after `www.` stripping; `music.`/`m.` are different hosts and never match).
2. Nothing in this module performs I/O, keeps timers, or throws on malformed input — `null`/`undefined` inputs yield the neutral decision (`'none'`/`false`), so a drifted page degrades to "surface not hidden", never a broken page (spec edge case).
3. No decision depends on account state, sign-in, Incognito availability, or the pause system (spec assumptions) — the module takes only route, descriptors, toggles and the channel index.
