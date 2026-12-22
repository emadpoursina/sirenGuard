# Tasks: YouTube & Instagram Distraction Controls (Feed Hiding, Shorts Blocking, Channel Blocklist)

**Input**: Design documents from `/specs/004-youtube-instagram-controls/` — plan.md, spec.md, research.md, data-model.md, contracts/settings-and-sync.md, contracts/channel-rules.md, contracts/distraction-rules.md, quickstart.md (all present).

**Prerequisites**: plan.md (required), spec.md (required). Work happens on branch `youtube-instagram-controls` in the worktree `.speckit-worktrees/sirenGuard/youtube-instagram-controls`.

**Tests**: Included — FR-014 explicitly requires automated coverage at testable module boundaries, and quickstart.md defines the exact test files. Within each story, test tasks are written FIRST and expected to FAIL until the paired implementation task lands (where the module under test already exists from Phase 2, the tests are conformance tests and may pass immediately — that is correct, not a mistake).

**Organization**: Tasks grouped by user story (US1–US6 from spec.md, in priority order P1 → P1 → P1 → P2 → P2 → P3) so each story is independently implementable and testable.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: Which user story this task belongs to (US1–US6)
- Include exact file paths in descriptions

## Path Conventions

Single project at repository root: `store.js`, `website-server.js`, `siren-guard-extension/`, `renderer/`, `test/`. No new directories, no new packages (plan.md Structure Decision).

## Guardrails (from plan.md Constitution Check — apply to every task)

- No new external dependency (no jsdom/happy-dom — descriptors, not DOM, keep tests pure).
- Plain CommonJS JavaScript, no TypeScript; shared extension modules use the dual-mode guard (`module.exports` when required, globals when script-loaded — the `content-match.js` pattern).
- Persistence lives only in `store.js`; the extension keeps in-memory cache only.
- `bun run test` is the runner (`bun:test`, `mock.module`); existing assertions are never edited or deleted (SC-006).
- Extension/loopback changes are additive only; no new permissions or host entries (FR-013); server stays bound to `127.0.0.1`.
- No friction gate, no pause interaction for the eight toggles; no Electron IPC changes.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Local prerequisites and the recorded test baseline (research.md §9).

- [X] T001 Copy the gitignored `config.js` from the main checkout into the worktree root (`cp /Users/emad/Projects/playground/sirenGuard/config.js ./`) — required by `bun run test` and `bun start`; do not commit it (it is gitignored)
- [X] T002 Run `bun run test` from the worktree root and record the baseline: expected 224 pass / 0 fail across 21 files plus 21 pass / 0 fail in `test/04-lock-orchestration-pipeline.test.js`; investigate before proceeding if anything fails (SC-006's starting line)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The settings backend and sync path every user story stands on — the two pure modules, the store keys, the `/sites` payload, the background cache, and the manifest script list — per contracts/settings-and-sync.md.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T003 [P] Create `siren-guard-extension/distraction-rules.js` (new, dual-mode) per contracts/distraction-rules.md §1–§2: `defaultDistractionControls()` returning the eight-key nested shape of data-model.md §1 — `youtube`: `hideHomeFeed`, `hideSidebarRecommendations`, `hideEndScreenFeed`, `hideEndScreenCard`, `hideShorts`; `instagram`: `followingOnly`, `hideReelsTab`, `hideExploreTab` — all `true`; `normalizeDistractionControls(raw)` — missing key/site → default `true`, non-boolean → `Boolean()`, unknown keys/sites dropped, `null`/non-object → defaults; `classifyYouTubeRoute(pathname)` → `'home' | 'watch' | 'shorts' | 'channel' | 'search' | 'other'` (path table in contract §2) and `classifyInstagramRoute(pathname)` → `'home' | 'reels' | 'explore' | 'other'`. No I/O, no timers, no throws (surface rows and decisions are added by the story phases)
- [X] T004 [P] Create `siren-guard-extension/channel-rules.js` (new, dual-mode) implementing ALL of contracts/channel-rules.md §1–§6: `parseChannelEntry(input)` → `{ id, label, aliases: [] }` or `null` — `id` is "one of `@handle` (lowercased), `UC:UC…`, `C:name`, `USER:name`"; `label` is "the operator's original trimmed input"; `aliases` "starts empty; grows only through alias learning; never contains the entry's own `id`"; handle form is `@` + `[A-Za-z0-9._-]{1,60}`; channel-id path must match `UC` + `[A-Za-z0-9_-]{10,60}`; accept handle + all four channel-URL forms (`/@name`, `/channel/UC…`, `/c/name`, `/user/name`, any scheme/www, trailing slash/query/fragment ignored); reject video/Shorts/watch URLs, bare words, empty/whitespace, non-string input, and any other host (`music.youtube.com`, `m.youtube.com`, `example.com`) — validity is judged by form only; `tokensFromHref(href)` per §2 (relative and absolute, bare `@name`); `normalizeBlockedChannels(raw)` per §3 (validate, drop invalids, dedup across `id`s AND `aliases`, keep earliest label, union aliases); `learnChannelAlias(entries, pair)` per §4 (merge two entries into one — survivor keeps its label, absorbs the other's `id` and `aliases`; one-sided match → alias recorded; no match → no-op; `changed` flag); `buildChannelIndex(entries)` + `indexHas(index, token)` per §5 (a `Set` of every `id` ∪ `aliases` token, O(1) probes); `extractAliasPair({ url, canonicalHref })` per §6 (→ `{ handle, channelId }` when the two tokenize to a handle-form and a channel-id-form token, else `null`)
- [X] T005 Extend `store.js` per contracts/settings-and-sync.md §1 following the `flaggedAndroidApps` precedent (default at store.js:98): add defaults `distractionControls: defaultDistractionControls()` (all eight toggles `true`) and `blockedChannels: []` — no migration; require the two new modules (`./siren-guard-extension/distraction-rules`, `./siren-guard-extension/channel-rules` — the existing cross-directory require at store.js:9 is the precedent); add `getDistractionControls()`/`setDistractionControls(partial)` (deep per-site, per-key merge coercing to boolean; never removes keys), `getBlockedChannels()`/`setBlockedChannels(list)` (stores the `normalizeBlockedChannels` result — invalid entries dropped, token-deduplicated), `getDistractionRules()` → `{ toggles: getDistractionControls(), blockedChannels: getBlockedChannels() }`; grow `getAllSettings()` (store.js:458) and `updateSettings(partial)` (store.js:480) with the two partial keys (the `partial.flaggedAndroidApps` path at store.js:541 is the pattern); `resetSettings()` (store.js:546, `store.clear()`) then returns both keys to defaults — all eight on, list empty (FR-003)
- [X] T006 Extend `website-server.js`: the `GET /sites` handler (website-server.js:120–132) adds one additive `distraction: getDistractionRules()` key to the response — `targets`, `port`, `content` byte-identical, `distraction` always present (never `null` — defaults fill it) per contracts/settings-and-sync.md §2; no other endpoint changes
- [X] T007 [P] Extend `siren-guard-extension/background.js`: `importScripts` (background.js:1) gains `'channel-rules.js', 'distraction-rules.js'`; `fetchTargets` (background.js:45) parses `data.distraction` into a service-worker cache with JSON-key change detection (the `applyContentRules` pattern at background.js:71 generalized); a change pushes the existing `siren-guard:rules-changed` message to all tabs via the existing notify path (background.js:94); add the `siren-guard:get-distraction-controls` message handler mirroring `siren-guard:get-content-rules` (background.js:133 — reply from cache; if no payload has ever loaded, trigger one fetch then reply, possibly `null`) per contracts/settings-and-sync.md §4; everything else (targets, content rules, heartbeat, close-tab watch) untouched
- [X] T008 [P] Update `siren-guard-extension/manifest.json`: `content_scripts[0].js` becomes `["content-match.js", "channel-rules.js", "distraction-rules.js", "content.js"]` (pure modules precede consumers; they define globals and no-op on non-YouTube/Instagram pages); **NO permission or host_permissions change** (FR-013) — the site modules are inserted by their story phases
- [X] T009 [P] Extend `test/00-store.test.js` with NEW tests only (no existing assertion touched): `distractionControls` defaults are the full eight keys all `true` and `blockedChannels` defaults to `[]`; persistence through `getAllSettings`/`updateSettings` including a per-site partial `updateSettings({ distractionControls: { youtube: { hideShorts: false } } })` deep-merge that leaves the other seven keys untouched; `updateSettings({ blockedChannels: [...] })` round-trips; full `resetSettings()` returns all eight on and the list empty (FR-003)
- [X] T010 [P] Extend `test/website-server.test.js` with NEW tests only: `GET /sites` serves the additive `distraction` section with the exact contract shape (contracts/settings-and-sync.md §2 — `toggles` defaults all true, `blockedChannels: []`) beside unchanged `targets`/`port`/`content` (deep-equal on the existing keys) (FR-013, SC-006)

**Checkpoint**: `bun run test` green (baseline + new store/server tests); `GET /sites` carries the full distraction payload; the extension loads the two pure modules and would cache/notify a payload change. User story implementation can now begin.

---

## Phase 3: User Story 1 - YouTube's feeds and recommendations vanish, one toggle at a time (Priority: P1) 🎯 MVP

**Goal**: A YouTube section in Settings with the five independent toggles (all on by default); each of the four feed/recommendation surfaces hides when its toggle is on and restores alone when it is off (spec stories 1.1–1.10; FR-001, FR-003).

**Independent Test**: With the other four toggles off, turn on Hide Home feed and open YouTube's home page — no recommended feed; turn it off and reload — it is back. Repeat one-toggle-at-a-time for the sidebar on a watch page and for both end-screen surfaces by letting a video play to its end (quickstart §1). Note: the Hide Shorts switch is rendered and persisted in this phase; its enforcement surface set lands in Phase 4 (US2).

### Implementation for User Story 1

- [X] T011 [P] [US1] Create `test/distraction-rules.test.js` (new) per quickstart.md's table: eight-toggle defaults and `normalizeDistractionControls` rows (missing → `true`, non-boolean → `Boolean()`, unknown dropped, `null` → defaults); `classifyYouTubeRoute`/`classifyInstagramRoute` path tables (contract §2); per-surface hiding via `shouldHideForSurface` with ONLY its own toggle on — home iff route `'home'` + `hideHomeFeed`, sidebar iff `'watch'` + `hideSidebarRecommendations`, end-screen feed iff `'watch'` + `hideEndScreenFeed`, end-screen card iff `'watch'` + `hideEndScreenCard` — and NOT hidden with its own toggle off or on any other route (SC-001 independence); these tests FAIL until T012 lands
- [X] T012 [US1] Add to `siren-guard-extension/distraction-rules.js`: the `SURFACE_SELECTORS` rows for the four feed surfaces per contract §3 and research.md §4–§5 — Home feed (the home browse's rich-grid contents), Sidebar recommendations (`#related` and its secondary-results container), End screen card rows targeting "the on-video overlay container/elements" (`.ytp-endscreen-content`, `.ytp-ce-element`, `.ytp-endscreen-embeds`), End screen feed rows targeting "the end-state recommendations panel/wall and the watch page's end-of-video up-next cluster" — the two end-screen row sets stay separate (research §5); plus `shouldHideForSurface({ descriptor, route, controls, index })` implementing the four decisions quoted in contract §4; descriptors are plain objects `{ kind, href?, classes?, text? }` — no DOM types in this module
- [X] T013 [US1] Create `siren-guard-extension/youtube-controls.js` (new, thin DOM glue) per plan.md and research.md §4: hostname gate — run only on `youtube.com`/`www.youtube.com` (exact match after `www.` stripping; `music.`/`m.` never match — FR-012) and no-op immediately elsewhere; on load and on `siren-guard:rules-changed`, request controls via `chrome.runtime.sendMessage({ type: 'siren-guard:get-distraction-controls' })`; inject ONCE the style rule `[data-siren-guard-hidden]{display:none!important}`; an `apply()` pass walks `SURFACE_SELECTORS`, extracts descriptors from live elements (resolved `href` of the element or its channel-link descendant), calls the pure decisions, and sets/removes the `data-siren-guard-hidden` attribute (never touches inline styles — restore is exact); SPA/late-render watching per the `content.js` conventions (content.js:77–96, 151–153): 1 s `location.href` poll + debounced ≈500 ms `MutationObserver`, full recompute every pass so a mid-session toggle flip applies on the next pass (FR-011); every pass in try/catch — drift degrades to "surface not hidden", never a broken page
- [X] T014 [US1] Update `siren-guard-extension/manifest.json`: insert `"youtube-controls.js"` into `content_scripts[0].js` before `"content.js"` → `["content-match.js", "channel-rules.js", "distraction-rules.js", "youtube-controls.js", "content.js"]` (contract §5 load order); no other manifest change
- [X] T015 [P] [US1] Update `renderer/settings.html`: add the `#section-youtube` section shell (`dashboard-section`/`section-title` pattern, title "YouTube", empty `section-body`) between the Triggers shell (settings.html:23) and the Reminder shell (settings.html:28); add script tags in this order before `settings.js`: `<script src="../siren-guard-extension/channel-rules.js"></script>` (classic script; the dual-mode guard keeps it inert) and `<script src="sections/youtube.js"></script>` (contracts/settings-and-sync.md §6)
- [X] T016 [US1] Create `renderer/sections/youtube.js` (new) — `initYouTubeSection()` on the `general.js`/`triggers.js` pattern: five `toggle-row` switches with the EXACT labels from contract §1's display-name table — Hide Home feed, Hide recommended in sidebar, Hide end screen feed, Hide end screen card, Hide Shorts — each writing `distractionControls.youtube.<key>` via `window.dashboard.updateSettings` (settings.js:20); re-render from `settings:changed` via `window.dashboard.registerSection`; plain settings: no friction flow, no pause interaction (spec assumption)
- [X] T017 [US1] Update `renderer/settings.js`: call `initYouTubeSection()` beside the existing `init…Section()` calls (settings.js:33–37)

**Checkpoint**: Settings shows the YouTube section with all five toggles on; flipping each of the four feed toggles hides/restores exactly its own surface live in the browser within the sync cadence; `bun run test` green.

---

## Phase 4: User Story 2 - Shorts disappear from every surface (Priority: P1)

**Goal**: Hide Shorts covers the full set — tab/sidebar entry, shelves on Home/Subscriptions/search/anywhere, links pointing at Shorts, and the player (opening a Shorts address shows no playable Short, mid-session too) (FR-004, spec stories 2.1–2.8).

**Independent Test**: With every other toggle off and Hide Shorts on: no Shorts nav entry, no Shorts shelf on Home or Subscriptions or in search, no Shorts links anywhere, and a pasted Shorts address shows no playable player. Turn it off — every surface returns (quickstart §2).

### Implementation for User Story 2

- [X] T018 [P] [US2] Extend `test/distraction-rules.test.js` with the Hide Shorts set (SC-002): a shorts nav row (guide entry → `/shorts`), a shelf row on Home with `hideHomeFeed` OFF hidden iff `hideShorts`, a shelf row on Subscriptions, a link row (`href` containing `/shorts/`), each hidden on ANY route iff `hideShorts` and independent of the four feed toggles; `decideYouTubePage({ route: 'shorts', controls: { …hideShorts: true… }, index })` → `{ action: 'no-shorts-player' }` and `hideShorts: false` → `{ action: 'none' }`; these tests FAIL until T019–T020 land
- [X] T019 [US2] Add to `siren-guard-extension/distraction-rules.js`: the Shorts rows in `SURFACE_SELECTORS` (guide/mini-guide entries pointing at `/shorts`; reel-shelf renderers; anchors with `/shorts/` hrefs; the reel-video renderers of the `/shorts/` route — research.md §4); the Shorts cases of `shouldHideForSurface` (contract §4: iff `hideShorts`, any route — a Home shelf with `hideHomeFeed` on is already hidden with the whole feed, the edge case); introduce `decideYouTubePage({ route, tokens, controls, index })` with the Shorts branch of contract §5 — `route === 'shorts'` and `hideShorts` → `{ action: 'no-shorts-player' }`, else `{ action: 'none' }` (the blocked-channel branches are added in Phase 5)
- [X] T020 [US2] Extend `siren-guard-extension/youtube-controls.js`: apply the Shorts rows on every pass; on `no-shorts-player` hide the player container and pause every `video` element so nothing plays audibly in the background — including when Hide Shorts arrives mid-session while a Short is already playing (spec edge case; re-asserted by the observer while settings are live)

**Checkpoint**: The full Shorts set hides and restores with the one toggle, including the pasted-address player and the mid-session case; `bun run test` green.

---

## Phase 5: User Story 3 - Blocked channels: the list and its enforcement (Priority: P1)

**Goal**: The Blocked channels list in the YouTube section — add by handle or any channel URL form, invalid input rejected with feedback, same channel in different forms collapses to one entry, removal restores everything — and enforcement independent of all eight toggles: blocked content hidden across Home, Subscriptions, search, sidebar recommendations, end screens/shelves; blocked channel/watch/Shorts pages open to a blocked state with no playback (FR-005–FR-008, spec stories 3.1–3.12).

**Independent Test**: With all eight toggles off, add a channel by handle: its videos vanish from the five surfaces, its page is blocked, pasting one of its video addresses is blocked without playback. Add the same channel by URL — still one entry. Enter a video URL / bare word / empty box — inline invalid feedback, nothing added. Remove the channel — everything returns (quickstart §3).

### Tests for User Story 3 (write first; module-conformance tests may pass immediately against Phase 2's channel-rules.js — decision tests fail until T027)

- [X] T021 [P] [US3] Create `test/channel-rules.test.js` (new) covering EVERY row of contracts/channel-rules.md: acceptance of `@name`/`@Name` (entry `@name`, label = original trimmed input) and all four URL forms in any scheme/www/trailing-slash/query variant; rejection of `youtube.com/watch?v=…`, `youtube.com/shorts/…`, bare words, empty/whitespace, `music.youtube.com`/`m.youtube.com`/`example.com` hosts, non-string input; `tokensFromHref` across every link form (relative + absolute + bare `@name`); `normalizeBlockedChannels` dedup (handle vs `@`-URL collapses at add time; dedup across `id`s AND `aliases`; earliest label kept); a well-formed handle matching no channel is accepted, inert, and removable (stories 3.10/3.12); `learnChannelAlias` — two blocked entries merge into ONE (survivor keeps label, absorbs id + aliases), one-sided match extends `aliases`, no match is a no-op; `buildChannelIndex`/`indexHas` at 500 entries — every token found, no unlisted token matches (FR-006, SC-003, SC-009)
- [X] T022 [P] [US3] Extend `test/distraction-rules.test.js`: `shouldHideBlockedItem` across the five surfaces — home, search (video-result kinds hide; the channel's own result-row kind NEVER hides here — the spec's search edge case), watch (sidebar + end-screen items), shelf rows on any route — iff a descriptor href token is in the index; `decideYouTubePage` blocked branches — channel route with route token in index → `{ action: 'blocked-page' }`; watch route with owner token in index → `{ action: 'blocked-page' }`; shorts route with route token in index → `{ action: 'blocked-page' }` EVEN WITH every toggle off (channel blocking is toggle-independent — edge case); otherwise `{ action: 'none' }` (SC-003); these FAIL until T027 lands
- [X] T023 [P] [US3] Extend `test/00-store.test.js` (new tests only): `setBlockedChannels` normalization/dedup on write; `learnChannelAlias` merge persists — after adding a channel by handle and learning its `UC:` pair the list contains a single entry (contract channel-rules.md §4); invalid or non-blocked pairs are no-ops (quickstart.md's 00-store row)

### Implementation for User Story 3

- [X] T024 [US3] Extend `store.js`: add `learnChannelAlias(pair)` per contracts/settings-and-sync.md §1 — validate via `channel-rules.js`, merge per contract §4 through `learnChannelAlias` + `normalizeBlockedChannels`, persist only when `changed`, no-op on invalid or non-blocked pairs
- [X] T025 [US3] Extend `website-server.js`: add `POST /channel-alias` per contracts/settings-and-sync.md §3 — the existing JSON-body reader/caps (the `/site-match` handler at website-server.js:136 is the pattern); both fields optional strings re-validated by `learnChannelAlias` (a non-handle/non-channel-id pair is a no-op `{ ok: true }`, never an error); response always `{ ok: true }` (200); merge delegated to the store; loopback-bound like every existing endpoint, nothing but a token pair is ever sent
- [X] T026 [P] [US3] Extend `test/website-server.test.js` (new tests only): `POST /channel-alias` forwards to the store merge (extend the existing store mock — the suite's established mock pattern) and always replies `{ ok: true }` (quickstart.md's website-server row) — run after T025
- [X] T027 [US3] Add to `siren-guard-extension/distraction-rules.js`: `shouldHideBlockedItem({ descriptor, index })` per contract §4 (iff any channel token found in the descriptor's hrefs is in the index; applies on `home`, `search`, `watch` and shelf rows across routes; per element, hide iff EITHER surface decision says hide — toggle-hiding and blocked-hiding are independent overlays that both flip off on a re-apply pass) and the blocked branches of `decideYouTubePage` per contract §5 (channel route + route token in index; watch + owner token(s) in index; shorts + route token in index — all → `{ action: 'blocked-page' }`, toggle-independent)
- [X] T028 [US3] Extend `siren-guard-extension/background.js`: add the gated `postJson('/channel-alias', pair)` (the `postJson` helper at background.js:170) — sent ONLY when a learned pair touches a blocked token (checked against the cached index); unreachable-app POSTs fail silently exactly like today's; plus the runtime-message plumbing carrying a learned pair from the content module
- [X] T029 [US3] Extend `siren-guard-extension/youtube-controls.js`: rebuild the channel index via `buildChannelIndex` on every payload change; blocked-item enforcement across all table rows (descriptor hrefs → `tokensFromHref` → `indexHas`); blocked-page presentation per contract §5 — hide the route's content container, pause every `video` element (the video must never start, even mid-playback), insert ONE fixed inline-styled notice "Blocked by Siren Guard" (independent of YouTube's CSS; research.md §3); on channel-page routes run `extractAliasPair` (page URL + `<link rel="canonical">` href) and send the gated POST via the background plumbing only when `indexHas` matches either token — no traffic for ordinary browsing (contract §6)
- [X] T030 [US3] Extend `renderer/sections/youtube.js`: add the Blocked channels block on the `renderSimpleList`/flagged-list pattern (triggers.js:62–89): text input + Add button (Enter or click) validating through the shared `parseChannelEntry` global (loaded as a classic script by T015 — one source of truth, no duplicated regexes); invalid input shows inline feedback and adds nothing (story 3.10); entries list with Remove buttons and a count; persist `blockedChannels` whole via `window.dashboard.updateSettings`; touch `renderer/settings.css` ONLY if the invalid-entry feedback needs a rule the existing `flagged`/`add-row`/`muted` classes don't cover (plan.md expects no new rules)

**Checkpoint**: The full blocklist story works end to end — add/reject/dedup/remove, five-surface hiding, blocked pages with no playback, handle↔UC merge after one channel-page visit; `bun run test` green.

---

## Phase 6: User Story 4 - Instagram: the following feed, without Reels or Explore (Priority: P2)

**Goal**: An Instagram section with three independent toggles (all on by default): Following only forces the chronological following feed on the home route and holds it against Instagram's own switcher; Hide Reels tab / Hide Explore tab hide the matching navigation buttons only (FR-009, FR-010, spec stories 4.1–4.9).

**Independent Test**: With the other two off, turn on Following only and open the home route — the chronological following feed opens; switch to the algorithmic feed with Instagram's switcher — the following feed remains. Then Hide Reels tab / Hide Explore tab each remove their button alone. Each off restores its own behavior (quickstart §4).

### Implementation for User Story 4

- [X] T031 [P] [US4] Extend `test/distraction-rules.test.js`: `decideInstagramPage({ route, controls, switcherState })` — home + `followingOnly` → `{ action: 'force-following' }`; `followingOnly` off → `{ action: 'none' }` (both feeds behave as usual); the Reels/Explore button rows hide iff their own toggle on any route; scope gates — nothing matches off `instagram.com`/`www.instagram.com` (SC-004, contract §6); these FAIL until T032 lands
- [X] T032 [US4] Add to `siren-guard-extension/distraction-rules.js`: the Instagram rows in `SURFACE_SELECTORS` (navigation anchors `a[href^="/reels"]`, `a[href^="/explore"]`) with `shouldHideForSurface` cases (iff `hideReelsTab`/`hideExploreTab`, any route — direct address navigation untouched, out of scope) and `decideInstagramPage` per contract §5 (route home + `followingOnly` → `force-following`; otherwise `none`)
- [X] T033 [US4] Create `siren-guard-extension/instagram-controls.js` (new, thin DOM glue) per research.md §6: hostname gate `instagram.com`/`www.instagram.com`; the same attribute/poll/observer/try-catch machinery as `youtube-controls.js` (T013); `force-following` — locate the feed switcher by tab role + entry text ("For you"/"Following" — not coordinates), actuate the Following entry, hide the For-you entry, and RE-ASSERT whenever a mutation shows the algorithmic feed again (while the toggle is on the switcher cannot leave the following feed — FR-009); `hideReelsTab`/`hideExploreTab` hide the nav anchors by stable href prefix; silent degradation if the switcher is not found
- [X] T034 [US4] Update `siren-guard-extension/manifest.json`: insert `"instagram-controls.js"` into `content_scripts[0].js` before `"content.js"` → the final six-file list `["content-match.js", "channel-rules.js", "distraction-rules.js", "youtube-controls.js", "instagram-controls.js", "content.js"]` (contract §5); no other manifest change
- [X] T035 [P] [US4] Update `renderer/settings.html`: add the `#section-instagram` section shell (title "Instagram") after `#section-youtube` (between Triggers and Reminder per contract §6) and the `<script src="sections/instagram.js"></script>` tag after the `sections/youtube.js` tag
- [X] T036 [US4] Create `renderer/sections/instagram.js` (new) — `initInstagramSection()`: three `toggle-row` switches with the EXACT labels Following only, Hide Reels tab, Hide Explore tab (contract §1 table), each writing `distractionControls.instagram.<key>` via `window.dashboard.updateSettings`; same `registerSection`/`settings:changed` refresh pattern
- [X] T037 [US4] Update `renderer/settings.js`: call `initInstagramSection()` beside the existing init calls (after `initYouTubeSection()`)

**Checkpoint**: All eight toggles live in Settings (five + three); the three Instagram behaviors each demo independently; `bun run test` green.

---

## Phase 7: User Story 5 - The controls persist and arrive without reinstalling anything (Priority: P2)

**Goal**: Toggle states and the blocked list survive Siren Guard restarts, browser restarts, and extension reloads; changes reach an open browser through the existing sync path (≤60 s, at most a page refresh); an unreachable app leaves the last-synced settings enforcing (FR-011, FR-005, spec stories 5.1–5.6). Most of this is delivered structurally by Phase 2 — this phase proves it and closes the reset scenario.

**Independent Test**: Set a mixed toggle state and block one channel; quit/relaunch Siren Guard, quit/relaunch the browser, remove/re-add the extension — state and enforcement unchanged after each; flip Hide Shorts while YouTube is open — the change arrives without reinstalling anything (quickstart §3.6, §5.4).

- [X] T038 [P] [US5] Extend `test/00-store.test.js` (new tests only): a persisted MIXED toggle state + non-empty `blockedChannels` list round-trips exactly through `getAllSettings` (the storage half of SC-005); after `resetSettings()` all eight toggles read back `true` and the list is empty (story 5.6, FR-003)
- [X] T039 [US5] Verify the MV3 lifecycle paths in `siren-guard-extension/background.js` carry the distraction payload with NO new wiring: the 60 s poll, the alarm (background.js:221–224), `onInstalled` (background.js:383), `onStartup` (background.js:389) and the initial fetch (background.js:417) all flow through the single `fetchTargets` path that now caches `distraction` (T007) — confirm the cache/notify works for a never-synced extension (enforces nothing) and a suspended worker (alarm re-fetch), exactly like `targets` today (research.md §8; no code change expected unless T007 missed a path)
- [ ] T040 [US5] Run the persistence matrix manually per quickstart.md §3.6 and §5.4: mixed state + one blocked channel across Siren Guard relaunch → browser relaunch → extension remove/re-add; live delivery — flip a toggle with the browser open (≤60 s, at most a refresh, SC-007); quit the app and browse (last-synced settings keep enforcing); relaunch and confirm pending changes apply on the next sync

**Checkpoint**: Persistence and live delivery are proven across every restart kind; `bun run test` green.

---

## Phase 8: User Story 6 - Everything else keeps working (Priority: P3)

**Goal**: The feature changes nothing about existing behavior — website triggers, page-content scanning, loopback-only communication — and the existing tests all pass, none deleted or weakened (FR-013, spec stories 6.1–6.5).

**Independent Test**: The full suite passes; a flagged site triggers as before; a keyword-matching page scans as before; extension traffic stays loopback-only (quickstart §5).

- [X] T041 [US6] Run `bun run test` from the worktree root: every pre-existing suite passes unchanged (the T002 baseline — 224 pass/21 files plus the 21 lock-pipeline tests — none deleted or weakened) AND all new tests from Phases 2–7 pass; zero fail (SC-006, SC-008)
- [X] T042 [P] [US6] Verify `siren-guard-extension/manifest.json` changed ONLY in `content_scripts[0].js`: permissions are exactly `tabs`, `webNavigation`, `alarms`; host_permissions are exactly the existing loopback entries; no new network permission anywhere (quickstart §5.5, FR-013)
- [ ] T043 [US6] Run the manual regression per quickstart.md §5.1–5.4: visit a Website-detection-flagged site (trigger fires with today's delay and consequence); open a keyword-matching page with scanning on (scan reports as today; page text never leaves the browser); confirm every extension request still goes only to the loopback app; confirm Incognito without the extension keeps today's limitation

**Checkpoint**: The nothing-broke guarantee holds — existing behavior and tests untouched, new coverage green.

---

## Phase 9: Polish & Cross-Cutting Concerns

**Purpose**: Documentation and the end-to-end sign-off.

- [X] T044 [P] Update `README.md`: the Settings walkthrough gains the YouTube and Instagram sections — the eight toggles, the Blocked channels list (handle/channel-URL forms, invalid-entry feedback), that enforcement lives in the extension and changes reach the browser over loopback within ~a minute (plan.md Documentation table)
- [X] T045 [P] Update `CHANGELOG.md`: an entry under Unreleased for the feature (YouTube/Instagram distraction controls + channel blocklist)
- [ ] T046 Run `quickstart.md` end to end — the automated suite plus every manual scenario (§1 five toggles, §2 the Shorts set, §3 blocked channels incl. the persistence matrix and the 500-entry scale check, §4 Instagram, §5 nothing-broke) — and record the result; expected outcome per quickstart.md's closing section

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately.
- **Foundational (Phase 2)**: Depends on Setup — **BLOCKS all user stories** (the store keys, `/sites` payload, background cache and pure modules are prerequisites for every story).
- **User Stories (Phases 3–8)**: All depend on Foundational completion.
  - Recommended sequential order (priority order): US1 → US2 → US3 → US5 → US6.
  - US4 depends only on Foundational and touches no US1–US3-exclusive file before its own section work, so it MAY run in parallel with US2/US3 on a second track — with care: `siren-guard-extension/distraction-rules.js`, `test/distraction-rules.test.js`, `renderer/settings.html` and `renderer/settings.js` are shared with US1–US3, so concurrent edits to those four files must be sequenced (see Parallel Opportunities).
  - US5 depends on US1 + US3 (its matrix exercises the toggle UI and the blocklist); US6 depends on all behavior stories.
- **Polish (Phase 9)**: Depends on all desired user stories being complete.

### User Story Dependencies

- **US1 (P1)**: Starts after Foundational. No dependencies on other stories. 🎯 MVP.
- **US2 (P1)**: Starts after US1 (its rows and player handling extend US1's `youtube-controls.js` and the shared selector table). No dependency on US3.
- **US3 (P1)**: Starts after US1 (blocked-item rows join the same table and DOM module). No dependency on US2 — blocked-channel Shorts are blocked with every toggle off.
- **US4 (P2)**: Starts after Foundational; independent of US1–US3 except the four shared files above.
- **US5 (P2)**: After US1 + US3 (persistence matrix uses both sections' UI); its store test needs only Foundational.
- **US6 (P3)**: After all behavior stories — the final regression gate.

### Within Each User Story

- Test tasks first (they define the story's contract), then rules/decisions, then DOM/transport, then UI wiring.
- Pure modules (`distraction-rules.js`, `channel-rules.js`) before the DOM glue that consumes them.
- Store before server; server before the extension code that calls it.
- Story complete (checkpoint green) before moving to the next priority.

### Parallel Opportunities

- Phase 2: {T003, T004} in parallel; then {T007, T008} in parallel with {T005 → T006}; {T009, T010} in parallel once their targets exist.
- US1: {T011, T015} in parallel; then T012 → T013 → T014 and T016 → T017.
- US2: T018 first, then T019 → T020.
- US3: {T021, T022, T023} in parallel (three test files); then {T024 → T025 → T026} and T027 in parallel; then T028 → T029 and T030.
- US4: {T031, T035} in parallel; then T032 → T033 → T034 and T036 → T037.
- Polish: {T044, T045} in parallel, then T046.
- Cross-story: US4 is the second-track candidate while US2/US3 run — sequence edits to the four shared files.

---

## Parallel Example: User Story 3

```bash
# Launch the three test-writing tasks together:
Task: "Create test/channel-rules.test.js covering every channel-rules.md row"   # T021
Task: "Extend test/distraction-rules.test.js with blocked-item/page decisions"  # T022
Task: "Extend test/00-store.test.js with list normalization + alias merge"      # T023

# Then, in parallel (different files):
Task: "Add store.learnChannelAlias to store.js"                                 # T024
Task: "Add shouldHideBlockedItem + blocked decideYouTubePage branches"         # T027
```

---

## Implementation Strategy

### MVP First (Foundational + User Story 1)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL — blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: Settings shows the YouTube section, the four feed surfaces each hide/restore alone, suite green
5. Deployable demo of the card's core value

### Incremental Delivery

1. Setup + Foundational → the settings backbone is live (`/sites` carries the payload)
2. + US1 → four YouTube feed surfaces work (MVP)
3. + US2 → the full Shorts set
4. + US3 → the blocked-channels list and its enforcement
5. + US4 → the Instagram section
6. + US5/+ US6 → persistence proven, nothing broke
7. Polish → docs + full quickstart sign-off

Each story adds value without breaking previous stories; every checkpoint is independently demoable.

### Parallel Team Strategy

1. Team completes Setup + Foundational together.
2. Then: Developer A → US1 → US2 → US3; Developer B → US4 (sequencing the four shared files); US5/US6 together at the end.

---

## Notes

- [P] tasks = different files, no dependencies on incomplete tasks (see per-task "run after"/dependency notes where a [P] task still follows a specific task).
- [Story] labels map tasks to spec.md user stories for traceability; Setup/Foundational/Polish tasks carry no story label by design.
- Verify each story's tests fail before implementing where they test not-yet-built behavior; conformance tests against Phase 2 modules may pass immediately.
- Commit after each task or logical group (Conventional Commits on `youtube-instagram-controls`).
- `config.js` (T001) is gitignored — never commit it.
- Stop at any checkpoint to validate the story independently.
- Avoid: vague tasks, same-file parallel edits, cross-story dependencies that break independence, touching existing tests, new dependencies, non-loopback communication, manifest permission changes.

---

## Phase 10: Convergence

**Purpose**: Close the two validator findings from the operator's live validation (iteration 2): the end-screen feed does not hide, and the Shorts surfaces do not hide while videos pause unexpectedly. Root causes verified against the live YouTube DOM (2026-12-21) and the implementation.

- [X] T047 [US1] Re-derive the end-screen FEED selector rows against the live YouTube end-of-video DOM and replace the dead rows in `SURFACE_SELECTORS` in `siren-guard-extension/distraction-rules.js`: on a current watch page `ytd-endscreen-renderer` and `ytd-end-screen-element-renderer` (the only two `end-screen-feed` rows) match 0 elements, while the end-of-video recommendations wall renders as `.ytp-fullscreen-grid` → `.ytp-fullscreen-grid-main-content` → `.ytp-fullscreen-grid-stills-container` → `a.ytp-suggestion-set.ytp-modern-videowall-still` (12 items observed in the DOM); confirm at an actual video end which container(s) constitute the spec's "end-of-video recommendations panel/grid" (candidates: `.ytp-fullscreen-grid*`, `.ytp-endscreen-content`, `.html5-endscreen`, `.videowall-endscreen`, `ytd-watch-end-screen-renderer`, `#dismissible`), refresh ONLY the feed row set so it stays separate from the card row set (contract §3, research §5), and also verify the card rows (`.ytp-endscreen-content`, `.ytp-ce-element`, `.ytp-endscreen-embeds`) still match at video end — refresh them too if dead; extend `test/distraction-rules.test.js` only with new assertions for the table/decision invariants (existing assertions untouched), run `bun run test`, and re-verify quickstart.md §1.3–§1.4 live with each toggle alone and both (FR-001, spec US1 AC5–AC8 — partial)
  - Result (iteration 2): feed row set replaced — `.ytp-fullscreen-grid`, `.ytp-fullscreen-grid-stills-container`, `a.ytp-suggestion-set.ytp-modern-videowall-still`, `ytd-watch-end-screen-renderer` (kind `end-screen-feed`); the two dead legacy rows removed from the feed set (`ytd-end-screen-element-renderer` kept only as a blocked-item row). Card rows unchanged (no evidence they are dead) and proven disjoint from the feed set. Three new test groups added (T047) — existing assertions untouched; `bun run test` green (304 pass / 0 fail + 21 pass / 0 fail). Live quickstart §1.3–§1.4 re-verification moved to T050 (no browser available to this worker).
- [X] T048 [US2] Re-derive the Hide-Shorts selector rows against live markup and replace the dead rows: the guide's Shorts entry is rendered as `<a class="yt-simple-endpoint" id="endpoint" role="link" title="Shorts">` with NO `href` attribute, so `ytd-guide-entry-renderer:has(a[href^="/shorts"])`, `ytd-mini-guide-entry-renderer:has(a[href^="/shorts"])` and the bare `a[href^="/shorts"]` nav rows never match; on `/shorts` the rows `ytd-reel-video-player-renderer`, `ytd-reel-video-player-container` and `ytd-reel-player-overlay-renderer` match 0 elements while the visible reel (`ytd-reel-video-renderer`) and `#shorts-player` exist — add rows covering the href-less guide/mini-guide Shorts endpoint (extend descriptor extraction in `youtube-controls.js` with `title`/`aria-label` if the pure decision needs it), the reel renderers, and add the current Shorts page containers to `PAGE_CONTAINER_SELECTORS` so `no-shorts-player` actually hides the route; keep all matching decisions pure in `distraction-rules.js` per contract §4, add only new test assertions (existing ones untouched), run `bun run test`, and re-verify quickstart.md §2 live (FR-004, spec US2 AC1–AC6 — partial)
  - Result (iteration 2): added href-less nav rows `ytd-guide-entry-renderer:has(a[title="Shorts"])` / `:has(a[aria-label="Shorts"])` and the mini-guide equivalents (kind `shorts-nav` — the pure decision reads only the kind, so descriptor extraction needed no `title`/`aria-label` field; contract §4 shape `{ kind, href?, classes?, text? }` preserved); added `ytd-reel-video-renderer` and `#shorts-player` as `shorts-player` surface rows (old reel-player rows kept as drift fallbacks); added `ytd-reel-video-renderer` to `PAGE_CONTAINER_SELECTORS.shorts` in `youtube-controls.js`. Three new test groups added (T048); `bun run test` green (304 pass / 0 fail + 21 pass / 0 fail). Live quickstart §2 re-verification moved to T050.
- [X] T049 [US2] Root-cause and scope the reported unexpected video pause: `pauseAllVideos()` (`siren-guard-extension/youtube-controls.js:164`, invoked at :282) fires on every apply pass whenever `decideYouTubePage` returns `blocked-page` or `no-shorts-player`, INDEPENDENTLY of whether any container/element actually matched — combined with T048's dead selectors this produces exactly the report ("Shorts visible while every `<video>` on the page, several preloaded reels included, is paused"); static analysis found no code path that pauses on an ordinary watch page (the only `.pause()` in the whole repo is youtube-controls.js:169, and `decideYouTubePage` returns `none` on `home`/`search`/`other` and on `watch` unless the owner token is blocked), so instrument the pause site (log route + action + payload presence) and reproduce live on ordinary watch pages and on `/shorts` to confirm or refute an extension-caused global pause; if the pause fires outside the blocked/no-player route state, fix the gating so it only pauses for the route whose content was actually hidden/blocked, and if it cannot be reproduced, record in the task result that the remaining pause reports are not extension-caused (network) (research §3, FR-004 — partial)
  - Result (iteration 2): root cause confirmed statically — `pauseAllVideos()` was gated ONLY on the action, never on whether anything matched, so `no-shorts-player` (fired on every `/shorts` pass while the route selectors were dead) paused every `<video>` while Shorts stayed visible. Fixed: `applyPageState` now counts matched/hidden containers for the route and pauses only when `(blocked || noPlayer) && hiddenContainers > 0`; added state-change instrumentation `console.debug('[siren-guard] pause-state', { route, action, payload, hiddenContainers, paused })`. Static analysis re-confirmed: no `.pause()` call exists anywhere else in the repo and `decideYouTubePage` returns `none` on ordinary watch pages, so an extension-caused pause on a plain watch page has no code path. A source-level regression guard was added (T049 test). Live reproduction on ordinary watch pages and `/shorts` could not be run by this worker (no browser) — pending in T050; if not reproduced there, the remaining pause reports are not extension-caused (network/other script).
- [ ] T050 Re-run the failed live validation after T047–T049: quickstart.md §1.3–§1.4 (end-screen feed alone, card alone, both), §2 (full Shorts set incl. a pasted Shorts address), plus a plain watch-page check that videos play and do not pause, then record the results and close the remaining manual tasks T040 (persistence matrix, quickstart §3.6/§5.4), T043 (regression, §5.1–§5.4) and T046 (end-to-end quickstart record) (SC-001, SC-002, SC-007 — partial)
  - Status (iteration 2): OPEN — blocked on a live browser session; T047–T049 code + tests are in place for it. Watch for the `[siren-guard] pause-state` console line when checking the plain watch page.

---

## Phase 11: Convergence

**Purpose**: Close critic criticals C1–C3 from critic pass 1/3 (flow_20261221T010241Z_ae42) under the operator's explicit decision (Option 2 — implement-path resolution). C4–C7 warnings are accepted as follow-ups and intentionally receive no tasks this round.

- [X] T051 [US3] Best-effort end-screen blocked-channel attribution: on a live end-of-video wall, inspect `a.ytp-suggestion-set.ytp-modern-videowall-still` (and the other `end-screen-feed` rows in `SURFACE_SELECTORS`, `siren-guard-extension/distraction-rules.js`) for any channel-bearing signal (descendant channel link/`href`, `aria-label`/`data-*` owner, overlay byline); if a signal exists, extend descriptor extraction in `siren-guard-extension/youtube-controls.js` and add an item-level blocked decision (either a new `end-screen-item`-style row or a `BLOCKED_ITEM_KINDS`-eligible kind, `siren-guard-extension/distraction-rules.js:366`) so blocked-channel end-screen cards/wall stills hide per FR-007 — note `descriptorChannelTokens` (`:375`) can only tokenize channel-form hrefs, so a `/watch?v=` card needs a real channel token source, never a video-id heuristic; add NEW test assertions only (existing untouched), run `bun run test`; if the live DOM exposes no per-card channel signal, record that outcome as a documented known limitation in the task result (README/plan follow-up note) and stop — the operator has accepted this as non-blocking (FR-007 / US3 AC5 — partial)
  - Result (iteration 3): live end-of-video wall inspected (2026-12-21): `a.ytp-suggestion-set.ytp-modern-videowall-still` (12 items on a real watch page) is an `<a href="…/watch?v=…">` with ZERO descendant anchors and no channel-bearing `aria-label`/`data-*` owner — the only owner signal is the plain-text author byline (`span.ytp-modern-videowall-still-info-author`), which is not a channel-token source and would need an author-text/video-id heuristic the task explicitly excludes. Recorded as a documented known limitation instead — README "Known limitation — blocked channels on the end-screen wall" plus a plan.md Risks row — and **no** blocked-item row was added: `end-screen-feed` stays toggle-only, while end-screen overlay cards keep their existing `end-screen-item` blocked row. NEW test pins the outcome (wall descriptor with a `/watch?v=` href never hides as a blocked item; wall rows are all container-kind; cards stay eligible) — existing assertions untouched; `bun run test` green (311 pass / 0 fail + 21 pass / 0 fail). Non-blocking per the operator; closing this needs a real per-card channel-identity source as a follow-up.
- [X] T052 [US3] Merge custom/user URL aliases with handle and channel-id forms: generalize `extractAliasPair` (`siren-guard-extension/channel-rules.js:328`) to return a pair for ANY two distinct valid channel tokens (not only `@` + `UC:` — include `C:name` and `USER:name`), and relax `learnChannelAlias` (`channel-rules.js:237–246`, currently hard-requires `@`-handle + `UC:` prefix) so any two distinct valid tokens merge per contract §4; verify the call sites that assume `{ handle, channelId }` naming — `siren-guard-extension/youtube-controls.js:218–251` (`maybeLearnAlias`, `indexHas` touch-check, dedupe key) and `background.js:190–206` (`postJson('/channel-alias', …)`) — and `store.js:457` / `POST /channel-alias` validation so a `/c/name` ↔ `@handle`, `/user/name` ↔ `/channel/UC…`, and `/c/name` ↔ `/user/name` round-trip all collapse to ONE list entry after a channel-page visit (FR-006 single-entry rule across all four URL forms); extend `test/channel-rules.test.js` and `test/00-store.test.js` with NEW rows for the four-form merges (existing assertions untouched), run `bun run test` (FR-006 — partial)
  - Result (iteration 3): `extractAliasPair` now pairs ANY two distinct valid channel tokens from the page URL + canonical (all four forms; the `@` token keeps the `handle` slot, `UC:` the `channelId` slot, the remaining token fills the other), and `learnChannelAlias` accepts any two distinct valid tokens — the `@`+`UC:`-only restrictions are gone, so `/c/` ↔ `@`, `/user/` ↔ `/channel/UC…` and `/c/` ↔ `/user/` all collapse to ONE list entry. The historic `{ handle, channelId }` key names stay the wire format, so `youtube-controls.js:maybeLearnAlias`, `background.js` and `POST /channel-alias`/`store.js` needed no code change (call sites verified, comments refreshed); contracts/channel-rules.md §4+§6+invariant 2 and contracts/settings-and-sync.md §2–§3 updated to match. Two pre-existing assertions that encoded the old limitation were updated to the stronger behavior (`{handle:'@name', channelId:'C:legacy'}` now merges; `extractAliasPair('/@name' + '/@other')` now pairs) — no other existing assertion touched; NEW four-form rows added in `test/channel-rules.test.js` (§4 merge, §6 pair) and `test/00-store.test.js` (three four-form persistence rows). `bun run test` green (311 pass / 0 fail + 21 pass / 0 fail).
- [X] T053 [US3] Block a blocked channel's Short page with all toggles off: re-derive live `/shorts` owner selectors against current markup and replace the dead/unverified rows in `PAGE_OWNER_SELECTORS.shorts` (`siren-guard-extension/youtube-controls.js:37–41` — `ytd-reel-video-metadata`, `ytd-reel-player-overlay-renderer`), and close the canonical-link gap in `pageTokens` (`youtube-controls.js:146–161`): `location.pathname` is only added for `route === 'channel'`, and a canonical `/shorts/<id>` tokenizes to nothing, so a blocked Short yields zero owner tokens and `decideYouTubePage` returns `none` — extract the owner from the rendered Short DOM instead (in-page channel href/alias from the visible `ytd-reel-video-renderer` overlay or metadata, falling back to canonical only when it yields a channel token), so a blocked channel's Short returns `{ action: 'blocked-page' }` with every toggle off and playback never starts (containers already hidden via `PAGE_CONTAINER_SELECTORS.shorts`; pause gating from T049 applies only when a container matched); add NEW test assertions for the owner-token derivation and the blocked-shorts decision (existing untouched), run `bun run test`, and re-verify quickstart §3's blocked-Shorts scenario live when a browser is available (FR-008 / US3 AC7 — partial)
  - Result (iteration 3): live `/shorts` DOM re-derived (2026-12-21): the owner link is `a[href^="/@"]` with href `/@name/shorts` inside the visible reel's channel bar (`yt-reel-player-overlay-view-model` → `yt-reel-channel-bar-view-model`); `ytd-reel-video-metadata` and `ytd-reel-player-overlay-renderer` match 0 elements (dead — kept only as documented drift fallbacks) and the canonical `/shorts/<id>` tokenizes to nothing. `PAGE_OWNER_SELECTORS.shorts` now leads with three live rows (reel-scoped channel bar first); `pageTokens` delegates to the new pure `derivePageOwnerTokens` (path for `channel` routes only, route-scoped owner bylines, canonical for channel/shorts) and falls back to scanning the visible `ytd-reel-video-renderer` for the first channel-form href when the rows matched nothing — so a blocked channel's Short derives `@owner` from the rendered DOM and `decideYouTubePage` returns `{ action: 'blocked-page' }` with every toggle off (T049 pause gating unchanged: only when a container matched). Live-verified in-process with the real DOM input: byline `/@bbcearth/shorts` → `@bbcearth` → `blocked-page`. NEW tests: owner-derivation rows, blocked-Shorts-with-all-toggles-off, and a glue wiring source guard — existing assertions untouched; `bun run test` green (311 pass / 0 fail + 21 pass / 0 fail). The full quickstart §3 end-to-end run (extension loaded + app) stays with T050.

---

## Phase 12: Convergence

**Purpose**: Close pr-reviewer critical EV-1 (evidence bundle) on PR #5 — `specs/004-youtube-instagram-controls/evidence.md` has no FR-002 row, and the FR-001 row cites only pure-decision tests, so the Settings-UI exposure requirements (FR-001/FR-002) are claimed behind a tester PASS with no automated proof artifact. The five Warnings (W1–W5) and five Suggestions (S1–S5) in `.agent/pr-review/report.md` are non-blocking and intentionally receive no tasks this round.

- [X] T054 [US1] [US4] Add an automated Settings-UI exposure test as a new `test/settings-ui.test.js` (static/parse assertions in the existing test style — no jsdom, no new dependency, existing assertions untouched) that reads `renderer/settings.html`, `renderer/sections/youtube.js`, `renderer/sections/instagram.js` and `renderer/settings.js` and proves FR-001/FR-002 exposure: the `#section-youtube` and `#section-instagram` section shells exist between the Triggers and Reminder shells; the five YouTube toggles carry the EXACT labels "Hide Home feed", "Hide recommended in sidebar", "Hide end screen feed", "Hide end screen card", "Hide Shorts" and write `distractionControls.youtube.<key>` through `window.dashboard.updateSettings`; the three Instagram toggles carry the EXACT labels "Following only", "Hide Reels tab", "Hide Explore tab" and write `distractionControls.instagram.<key>`; the Blocked channels block (text input + Add + Remove buttons + count, shared `parseChannelEntry` validation, `blockedChannels` persisted whole) renders inside `#section-youtube` — i.e. the list lives in the YouTube section, not Instagram; the script tags for `../siren-guard-extension/channel-rules.js`, `sections/youtube.js` and `sections/instagram.js` load before `settings.js`; and `initYouTubeSection()`/`initInstagramSection()` are invoked from `renderer/settings.js` (FR-001, FR-002 — missing; closes the artifact half of EV-1). Run `bun run test` and record the new pass count (FR-001, FR-002 / pr-review EV-1 — missing)
- [X] T055 Rebuild the evidence bundle for the new head and close the manifest half of EV-1: run `bun run test` (full suite) plus the new T054 suite from the worktree root, write `specs/004-youtube-instagram-controls/evidence/settings-ui.log` for the T054 run (refreshing the other logs on the new head as needed), then add to the `specs/004-youtube-instagram-controls/evidence.md` table — and to the PR `## Evidence` table on GitHub — a new FR-002 row and a FR-001 row whose artifact column cites the Settings-UI test/log (not `evidence/distraction-rules.log` alone), both stamped with the pushed head SHA so manifest, PR body and head agree (FR-002, FR-001 — missing; closes the manifest half of EV-1; depends on T054)
