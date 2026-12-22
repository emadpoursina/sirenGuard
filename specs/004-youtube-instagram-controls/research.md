# Research: YouTube & Instagram Distraction Controls

**Feature**: `specs/004-youtube-instagram-controls` | **Date**: 2026-12-20
**Branch**: `youtube-instagram-controls` (worktree `.speckit-worktrees/sirenGuard/youtube-instagram-controls`, created from `master` at `ba0969c`)

## 0. Research tasks and status

| # | Task | Status |
|---|------|--------|
| R1 | Where the eight toggles and the blocked-channels list live, and how they reach the browser | Resolved, §1 |
| R2 | The channel-identity model: entry forms, canonical tokens, dedup/single-entry, and alias learning without new network permissions | Resolved, §2 |
| R3 | What "blocked" looks like on a channel page / watch page / Short, and how playback is stopped | Resolved, §3 |
| R4 | The YouTube hiding architecture: attribute-based hiding, restore semantics, SPA/late-loading pages, and the best-effort selector strategy | Resolved, §4 |
| R5 | Disambiguating "end screen feed" vs "end screen card" in the player DOM | Resolved, §5 |
| R6 | Instagram: holding the chronological following feed on the home route, and hiding the two navigation buttons | Resolved, §6 |
| R7 | Making the DOM behavior unit-testable in the project's pure-module `bun test` style, with no new dependencies | Resolved, §7 |
| R8 | MV3 lifecycle: re-sync after browser/extension restart, live delivery while browsing, behavior when the desktop app is unreachable | Resolved, §8 |
| R9 | Test baseline and worktree prerequisites | Resolved, §9 |

No `NEEDS CLARIFICATION` remains. The spec's Clarifications and Assumptions already fix the operator-facing answers (end-screen naming split, form-based entry validity, main-site-only scope, plain-settings semantics, button-only hiding for Reels/Explore, upgrade defaults); this file resolves the engineering choices underneath them.

## 1. Where the settings live and how they reach the browser

- **Decision**: Two new keys in `store.js`'s `electron-store` defaults, following the exact path `flaggedAndroidApps` took:
  - `distractionControls: defaultDistractionControls()` — `{ youtube: { hideHomeFeed, hideSidebarRecommendations, hideEndScreenFeed, hideEndScreenCard, hideShorts }, instagram: { followingOnly, hideReelsTab, hideExploreTab } }`, all eight `true` by default. New keys default on existing installations with no migration step (electron-store merges defaults; the spec's upgrade edge case is satisfied structurally), and `resetSettings()` (`store.clear()`) returns the same defaults.
  - `blockedChannels: []` — a list of normalized entries (§2), persisted and removable.
  - Delivery rides the existing loopback sync: `website-server.js` `GET /sites` grows an additive `distraction` section (`{ toggles, blockedChannels }`) beside the unchanged `targets`/`content`; `background.js` already polls `/sites` every 60 s and pushes `siren-guard:rules-changed` to every tab, so the extension caches the payload, detects changes by key comparison (the `applyContentRules` pattern), and notifies tabs; the new content modules re-request settings on that message. A new `chrome.runtime` message `siren-guard:get-distraction-controls` mirrors `siren-guard:get-content-rules` (reply from cache; fetch first if never loaded).
- **Rationale**:
  - The app never touches pages directly (spec assumption); today's split — store in the app, enforcement in the extension — is preserved wholesale.
  - `/sites` is already the one settings channel the extension has; adding a section is additive, keeps the loopback-only constraint intact with zero new host permissions, and inherits the 60 s cadence plus the MV3 alarm re-sync for free (R8).
  - Existing `/sites` tests assert `targets`, `port` and `content` — an extra JSON key does not touch them (FR-013, SC-006).
  - IPC is untouched: the renderer writes through the existing `settings:update` partial and receives the existing `settings:changed` broadcast.
- **Alternatives considered**:
  - A new `/distraction` endpoint. Rejected: a second polling path in `background.js` (state, error handling, alarm) for no gain; `/sites` is already "everything the extension enforces".
  - `chrome.storage` as the source of truth written by the app via native messaging. Rejected: new transport, new permission, and a second persistence location to keep consistent with the store — the spec requires persistence across Siren Guard/browser/extension restarts, which the store-plus-poll design already gives.
  - Storing toggles inside the `triggers` array. Rejected: the toggles are explicitly *not* triggers (no friction, no pause semantics); mixing them into `persistTriggers` in the renderer would entangle them with the trigger UI and friction flow.

## 2. Channel identity model (the blocklist's core)

- **Decision**: A new dependency-free, dual-mode module `siren-guard-extension/channel-rules.js` (plain browser script, `module.exports` guard — the `content-match.js` pattern, which `store.js` already requires as precedent) owns everything about channel identity:
  - **Entry parsing** — `parseChannelEntry(input)` accepts exactly the spec's forms: a handle (`@name`), or a channel URL whose host is `youtube.com`/`www.youtube.com` in any of the `/@name`, `/channel/UC…`, `/c/name`, `/user/name` path forms (scheme and `www.` optional, trailing slash/query ignored). Anything else — a video/watch/Shorts URL, a bare word, an empty box, a `music.`/`m.` host — returns `null` and the Settings UI shows inline invalid feedback (FR-006, story 3.10). Validity is by form only: a well-formed handle nobody owns is accepted, hides nothing, and is removable like any entry (story 3.12).
  - **Canonical tokens** — each accepted entry reduces to one token: `@name` (lowercased handle), `UC:UC…` (channel-id path), `C:name`, `USER:name`. `/c/` and `/user/` keep their own kinds: legacy names cannot be textually mapped to handles or UC ids, so they stay distinct tokens until a page pairs them (below). The token is the entry's `id`; the operator's original trimmed input is kept as a display `label`.
  - **Dedup** — `normalizeBlockedChannels(raw)` validates each entry, drops invalid ones, and deduplicates by token, so adding the same channel by handle and by `youtube.com/@name` URL collapses to one list entry immediately (FR-006, story 3.9's common case).
  - **Page-side tokenization** — `tokensFromHref(href)` reads the channel token out of any link/URL the page exposes (`/@handle`, `/channel/UC…`, `/c/…`, `/user/…`), giving feed cards, search results, sidebar recommendations, end-screen items and Shorts one uniform attribution primitive (FR-007).
  - **Runtime index** — `buildChannelIndex(entries)` precomputes a `Set` of blocked tokens (the entry `id` plus each entry's `aliases`), so enforcement against a 500-entry list is O(1) per element (SC-009).
  - **Alias learning** — channel pages pair their tokens naturally: the visited URL carries `/@name` while the page's `<link rel="canonical">` carries `/channel/UC…`. The YouTube content module extracts such pairs and the extension POSTs them to the app on a new loopback endpoint `POST /channel-alias` (`{handle?, channelId?}`), but only when the pair touches a currently-blocked token (no traffic for ordinary browsing). `store.learnChannelAlias()` then (a) merges two blocked entries connected by the alias into a single entry (union of aliases, first label kept — closing story 3.9's hard case), or (b) records the alias on the one matching blocked entry, extending enforcement to the other form of the same channel. The next `/sites` poll (≤60 s, SC-007's cadence) delivers the merged list.
- **Rationale**:
  - The spec constrains resolution to "ordinary page loads plus the existing loopback channel" and no new network permissions. Reading pairs off pages the operator already visits is exactly that: no fetch to YouTube, no API key, nothing leaves the machine except the loopback alias POST.
  - Token-attribution is the only mechanism that works uniformly across all five named surfaces, because every one of them (feed card, search result, sidebar item, end-screen card, Shorts item, channel page, watch page owner) exposes the owner as a link/href today.
  - Until a hard-case pair is learned, the two entries still each enforce correctly by their own token — degradation is graceful, never a wrong un-block.
- **Alternatives considered**:
  - YouTube Data API lookup at add time (handle → channelId). Rejected: an API key in source control (forbidden by the security policy), a new outbound network dependency, and it would make "well-formed but unmatched" entries impossible — the spec requires accepting them.
  - Desktop-side page fetch of the channel URL to scrape the UC id. Rejected: non-loopback network behavior the card forbids, plus fragile scraping in the main process.
  - Extension-side eager fetch of every added handle. Rejected: new active traffic to YouTube and still needs a loopback write-back; passive learning gets the same map from pages the operator actually opens.
  - No alias learning at all (tokens only). Rejected: FR-006's "the same channel entered in different forms MUST yield a single list entry" would permanently fail for handle-vs-`/channel/UC…`, and UC-form blocking would not cover handle-form links.
  - Depending on or modifying Unhook. Rejected: out of scope by the card.

## 3. Blocked pages and stopped playback

- **Decision**: A blocked channel page, watch page or Short is handled entirely in the DOM by the YouTube content module, driven by a pure decision from the rules module: hide the page's content container (watch: the player and its columns; channel page: the browse contents), pause every `video` element so nothing keeps playing audibly, and insert one fixed-position notice — "Blocked by Siren Guard" with inline styles (independent of YouTube's CSS). Nothing from the channel is rendered; the video never starts. Removing the channel and reloading the page restores it (enforcement is stateless per page load and per settings refresh).
- **Rationale**:
  - The spec's clarified answer: "a simple blocked state in place of the content and the video never starts playing; the exact visual is a plan-level choice". A DOM replacement with a minimal notice is the simplest presentation that satisfies "blocked and does not play" (FR-008) without new permissions.
  - Pausing `video` elements covers the already-playing case (Hide Shorts arriving mid-session has the same requirement, edge case), and re-application on settings change re-asserts it.
- **Alternatives considered**:
  - `declarativeNetRequest`/`webRequest` blocking of the navigation. Rejected: new permissions and a redirect-based presentation (an extension error page) that fights YouTube's SPA routing; the card's loopback-only spirit and FR-012's no-new-permissions rule favor DOM enforcement. (Blocking *playback* is a content decision, not a network decision.)
  - Redirecting to an extension-owned blocked page (`web_accessible_resources`). Rejected: changes the tab's URL/history, breaking "removing the channel restores the page" cleanly and adding manifest surface for a cosmetic gain.
  - Killing the tab. Rejected: that is the website-trigger's close-tab consequence, not a distraction control; the operator may lose unrelated work.

## 4. YouTube hiding architecture

- **Decision**:
  - **Attribute-based hiding**: the content module injects one style rule once — `[data-siren-guard-hidden]{display:none!important}` — and hides an element by setting that attribute; unhiding is removing it. Our attribute never touches the page's own inline styles, so restore is exact and idempotent (FR-003's per-surface independence, story 1.10).
  - **Selector tables, not scattered selectors**: every named surface maps to a small ordered candidate list in one table (`SURFACE_SELECTORS`) inside the rules module — e.g. Home feed → the home browse's rich-grid contents; sidebar → `#related` and its secondary-results container; Shorts shelf → reel-shelf renderers; Shorts link → anchors whose `href` contains `/shorts/`; Shorts nav → guide/mini-guide entries pointing at `/shorts`; Shorts player → the reel-video renderers on the `/shorts/` route. The DOM glue walks the table; the decisions are pure (R7).
  - **Best-effort with graceful degradation**: every application pass is wrapped in try/catch; a missing/renamed selector simply hides nothing, never throws, and never affects the other controls (spec edge case: markup redesign). A renamed surface reappearing until the table is updated is the accepted degradation.
  - **SPA and late-loading**: YouTube is a single-page app. The module keeps the `content.js` conventions: a 1 s `location.href` poll catches route changes, a debounced `MutationObserver` (≈500 ms) catches late-rendered and virtualized items, and a full `apply()` recomputes every surface from current settings + current DOM, so toggles flipped mid-session take effect on the next pass (FR-011) and a Short already playing is hidden/paused when Hide Shorts arrives (edge case).
  - **Scope gate**: the module runs only on `youtube.com`/`www.youtube.com` (exact hostname match after `www.` stripping — `music.`/`m.` are different hostnames and are naturally excluded, FR-012).
- **Rationale**:
  - One attribute + one style rule is the cheapest mechanism that is also *reversible without knowledge of the original state* — required because toggles flip both ways and pages re-render.
  - Re-application from scratch each pass makes correctness independent of DOM history: no bookkeeping of what was hidden why; independence of the eight toggles and channel blocking falls out of the per-surface decision functions.
  - The 500-entry requirement (SC-009) is met by construction: per pass the cost is (number of table selectors × candidate elements) + O(1) token lookups; no per-entry scans anywhere.
- **Alternatives considered**:
  - Inline `style.display = 'none'` mutation. Rejected: clobbers the page's own inline styles and makes exact restore impossible after YouTube's own mutations.
  - CSS injection per toggle (a rule per surface instead of an attribute). Workable, but the *selection* is still DOM-driven (blocked cards depend on token matching, not selectors), so a single attribute keeps one hiding mechanism instead of two.
  - `MutationObserver` with no debounce. Rejected: YouTube mutates constantly; every mutation pass would waste CPU — the debounced, never-postponed-indefinitely pattern from `content.js` (`scheduleScan`) is the house style.

## 5. "End screen feed" vs "end screen card"

- **Decision**: Split per the spec's Clarification, mapped to the player/watch DOM:
  - **End screen card** (toggle `hideEndScreenCard`): the overlay elements drawn *on top of the finishing video* — next-video thumbnails/cards, subscribe prompts, links. Candidate selectors: the player's end-screen container and its card elements (`.ytp-endscreen-content`, `.ytp-ce-element`, `.ytp-endscreen-embeds`). Hiding it removes the overlay only; the video keeps finishing normally.
  - **End screen feed** (toggle `hideEndScreenFeed`): the recommendations panel/grid shown *around and after the video ends* — the next-up wall (in fullscreen/theater and on the watch layout's end state), not the on-video overlay. Candidates: the end-state recommendation wall inside the player plus the watch page's up-next section as it appears at video end. The quickstart includes a live verification step (play a video to its end with each toggle alone, then both) because this surface is the card's one naming ambiguity; the candidate list lives in the same editable selector table.
  - Together the two toggles can remove the end screen entirely; either alone leaves the other visible (FR-003 independence).
- **Rationale**: The clarified definitions are about *where the surface sits* (over the video vs around/after it), and the player DOM has exactly those two homes; the selector table records one row per home so the split survives markup drift independently.
- **Alternatives considered**:
  - One combined "hide end screens" toggle. Rejected: the card names five independent toggles; merging two of them violates FR-001/FR-003.
  - Autoplay-based implementation (pause/stop at end). Rejected: it changes playback behavior the card never asked to change; hiding is display-only.

## 6. Instagram: the following feed, Reels and Explore

- **Decision**: A dedicated `instagram-controls.js` content module gated to `instagram.com`/`www.instagram.com`:
  - **Following only**: on the home route (path `/`), find the feed switcher (the tab list holding the "For you" and "Following" entries — located by tab role and entry text, not coordinates), hide the "For you" entry, and actuate "Following" (programmatic click on load and re-assertion whenever a mutation shows the algorithmic feed again). While the toggle is on, the home route therefore keeps showing the chronological following feed, and Instagram's own switcher cannot leave it (FR-009, story 4.3).
  - **Hide Reels tab / Hide Explore tab**: hide the navigation anchors pointing at the Reels and Explore routes (`a[href^="/reels"]`, `a[href^="/explore"]` in the side/bottom navigation). Typing the address directly still works — button-only hiding is the card's explicit scope.
  - Same attribute-based hiding, URL poll, debounced observer, try/catch degradation and per-pass recompute as YouTube (§4). The switcher heuristic matches by role and text (English labels first, matching the operator's own UI language); if the switcher is not found, the module degrades silently.
- **Rationale**:
  - Instagram's home route renders both feeds behind the switcher in the same page; forcing the tab is the only mechanism that (a) opens the following feed on arrival and (b) *holds* it when the operator uses the switcher — exactly the clarified FR-009. Hiding the "For you" entry makes the held state visually consistent.
  - The nav anchors are stable hrefs; button-hiding by `href` prefix survives icon/label changes and needs no per-locale text matching (unlike the switcher).
- **Alternatives considered**:
  - URL rewriting (`history.replaceState` to a following-only route). Rejected: there is no distinct public route for the following feed on desktop web; manipulating history fights Instagram's router and can break its own state.
  - Blocking feed data via `webRequest`. Rejected: new permissions and over-broad network interference for a display concern.
  - Hiding the whole app shell on the home route. Rejected: the card asks for the following feed to *open*, not for Instagram to blank out.

## 7. Testability: pure decisions, thin DOM

- **Decision**: The same split the extension already uses (`content-match.js` pure + `content.js` thin), applied to this feature:
  - `siren-guard-extension/distraction-rules.js` (new, pure, dual-mode): `defaultDistractionControls()`, `normalizeDistractionControls(raw)` (Boolean coercion per key, unknown keys dropped, missing keys → defaults), route classifiers (`classifyYouTubeRoute(pathname)` → `home|watch|shorts|channel|search|other`, `classifyInstagramRoute` similarly), and the per-surface decision functions. Decisions take *descriptors*, not live elements: `decideYouTubePage({ route, ownerTokens, controls, index })` → `{ action: 'none' | 'blocked-page' | 'no-shorts-player', … }`, and `hiddenElementsForSurface(...)`-style functions that consume arrays of `{ selector, classes, href, … }` descriptors and return which are hidden and why (toggle vs blocked channel). The selector table is exported data.
  - `youtube-controls.js` / `instagram-controls.js` (new, thin DOM): hostname gate, rules fetch, descriptor extraction from real elements, attribute application, notice insertion, video pause, alias extraction, polling/observing. No logic that a test needs lives here — mirroring `content.js`, which is also only glue.
  - `test/channel-rules.test.js` and `test/distraction-rules.test.js` (new) cover every FR-014 item at these boundaries: defaults and independence of the eight toggles; entry add-by-handle/add-by-URL/reject/accept-unmatched/dedup/remove; token attribution; alias merge (single-entry guarantee) and index matching at 500-entry scale; five-surface blocked-content hiding; blocked-page and no-playback decisions; the full Hide Shorts surface set; the three Instagram behaviors. `test/00-store.test.js` gains the store keys (defaults, persistence, reset, normalization, alias merge) and `test/website-server.test.js` gains the `/sites` `distraction` section and `/channel-alias` forwarding — both by *adding* tests only, keeping every existing assertion untouched (SC-006).
- **Rationale**:
  - FR-014 demands automated coverage "at testable module boundaries in the project's existing test style" — the existing style is `bun:test` over dependency-free CommonJS modules with stubbed externals. Descriptor-consuming decisions give the DOM behavior a pure boundary without adding a DOM emulation dependency (jsdom/happy-dom would violate the no-new-dependencies rule).
  - The dual-mode guard (`module.exports` when required, globals when script-loaded) is the established `content-match.js` pattern; `store.js` already requires a file from `siren-guard-extension/`, so sharing `channel-rules.js` with the app side needs no new mechanism.
- **Alternatives considered**:
  - jsdom/happy-dom for real-DOM tests. Rejected: new external dependency without approval, and heavier than the problem.
  - Testing selectors by fetching live pages in CI. Rejected: network-dependent, non-hermetic, and markup drift would make it flaky — the selector table's *application* is verified manually in the quickstart instead.
  - Duplicating validation regexes in the renderer. Rejected: two copies drift; the renderer loads the same `channel-rules.js` as a classic `<script>` (settings.html) — the no-bundler way to keep one source of truth.

## 8. MV3 lifecycle, live delivery, unreachable app

- **Decision**: No new lifecycle machinery — reuse what exists: `background.js` polls `/sites` every 60 s and on `onInstalled`/`onStartup` (and the alarm wakes the suspended worker); change detection by JSON key comparison; a changed payload pushes `siren-guard:rules-changed` to all tabs. The new content modules treat that message as "re-request controls and re-apply". Consequences:
  - Extension removed and re-added / browser restarted → `onInstalled`/`onStartup` re-fetch (story 5.3).
  - Siren Guard restarted → same store, same `/sites` (story 5.1).
  - Toggle/list flipped while browsing → ≤60 s to the browser, then a page re-apply with no reinstall (SC-007); at most a refresh for already-rendered route states is needed in the worst case.
  - Desktop app unreachable → the extension keeps enforcing its cached payload exactly as it keeps `targets` today (story 5.5); a content module that has *never* seen a payload enforces nothing (same as `targets = []` today).
  - `/channel-alias` POSTs fail silently when the app is down; alias merging simply waits (degradation, never a wrong un-block).
- **Rationale**: The spec demands persistence and live delivery "through the settings-sync path Siren Guard already uses" — the poll/push cycle is that path, and it is already MV3-suspension-safe.
- **Alternatives considered**: WebSocket push from the app. Rejected: new server surface and connection lifecycle for a cadence the spec already accepts (~a minute). Server-sent events: same objection.

## 9. Test baseline and prerequisites

- **Decision**: Baseline verified in this worktree: after copying the gitignored `config.js` from the main checkout (the same prerequisite spec 003 documented), `bun run test` is green — **224 pass / 0 fail across 21 files plus 21 pass / 0 fail in `test/04-lock-orchestration-pipeline.test.js`**. All existing website-trigger, page-content, hostname-match, extension-guard, store and website-server tests stay green and untouched by this feature; new coverage is added beside them.
- **Rationale**: FR-013/SC-006's "none deleted or weakened" needs a recorded starting line.
- **Alternatives considered**: none — this is verification, not a choice.

## Summary of file-level consequences

| Decision | Files it creates/changes |
|----------|-------------------------|
| §1 store keys + `/sites` section | `store.js`, `website-server.js`, `renderer/sections/youtube.js`, `renderer/sections/instagram.js`, `renderer/settings.html`, `renderer/settings.js`, `test/00-store.test.js`, `test/website-server.test.js` |
| §2 channel identity | `siren-guard-extension/channel-rules.js` (new), `store.js`, `website-server.js` (`POST /channel-alias`), `siren-guard-extension/background.js`, `siren-guard-extension/youtube-controls.js` |
| §3 blocked pages | `siren-guard-extension/youtube-controls.js`, `siren-guard-extension/distraction-rules.js` (new) |
| §4–§5 YouTube surfaces | `siren-guard-extension/distraction-rules.js`, `siren-guard-extension/youtube-controls.js`, `siren-guard-extension/manifest.json` (script list) |
| §6 Instagram behaviors | `siren-guard-extension/instagram-controls.js` (new), `siren-guard-extension/manifest.json` |
| §7 tests | `test/channel-rules.test.js`, `test/distraction-rules.test.js` (new) + the two extended suites |
| §8 sync lifecycle | `siren-guard-extension/background.js` |
