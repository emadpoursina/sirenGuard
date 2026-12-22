# Quickstart: YouTube & Instagram Distraction Controls

**Feature**: `specs/004-youtube-instagram-controls` | **Branch**: `youtube-instagram-controls`

A runnable validation guide. The shapes are in [data-model.md](./data-model.md), the module contracts in [contracts/channel-rules.md](./contracts/channel-rules.md) and [contracts/distraction-rules.md](./contracts/distraction-rules.md); this file only proves they work end to end.

## Prerequisites

- macOS, Bun 1.3+ (`bun --version`), this worktree on `youtube-instagram-controls`.
- The gitignored `config.js` must exist in the worktree (not in git; the same prerequisite spec 003 documented):

  ```bash
  cp /Users/emad/Projects/playground/sirenGuard/config.js ./
  ```

- Chrome (or Brave), and the Siren Guard extension loaded unpacked: `chrome://extensions` → Developer mode → Load unpacked → `siren-guard-extension/`.
- Two YouTube channels to sacrifice: one you can identify by handle (`@name`) and one by its `/channel/UC…` URL.

## Automated validation

```bash
bun run test
```

Expected: **0 fail**. Baseline before the feature is **224 pass / 0 fail across 21 files** plus **21 pass / 0 fail** in `test/04-lock-orchestration-pipeline.test.js` — all of those stay green, none deleted or weakened (SC-006). New coverage added by this feature:

| File | Proves |
|------|--------|
| `test/channel-rules.test.js` (new) | Entry acceptance: handle and all four channel-URL forms; rejection of video URLs, bare words, empty input, foreign hosts; dedup by handle and by `@`-URL; handle-vs-`UC` merge into a single entry via `learnChannelAlias`; alias extension on one-sided matches; well-formed unmatched handles accepted and removable; `tokensFromHref` across every link form; O(1) index membership at 500 entries (FR-006, SC-003, SC-009). |
| `test/distraction-rules.test.js` (new) | Eight-toggle defaults and normalization; route classifiers; per-surface hiding with only its own toggle on (independence — SC-001); the full Hide Shorts set (nav row, shelf row, link row, player-route decision — SC-002); blocked-content hiding across the five surfaces and the search result-row exception; blocked-page / no-player decisions for channel, watch and Shorts routes, including with every toggle off; Instagram following-only decision, Reels/Explore button rows (SC-004); scope gates. |
| `test/00-store.test.js` (extended) | New keys default on/empty; persistence through `getAllSettings`/`updateSettings`; full reset returns defaults; `setBlockedChannels` normalization; `learnChannelAlias` merge persists (FR-003, FR-005, SC-005's storage half). |
| `test/website-server.test.js` (extended) | `GET /sites` serves the additive `distraction` section beside unchanged `targets`/`content`; `POST /channel-alias` forwards to the store merge (FR-011, FR-013, SC-006's server half). |

The DOM glue (`youtube-controls.js`, `instagram-controls.js`, the `background.js` wiring, the renderer sections) is thin by design and not unit-testable without a browser — the scenarios below cover each of it on a real run.

## Manual validation

Run the app and open Settings:

```bash
bun start
```

Two new sections appear between Triggers and Reminder: **YouTube** (five toggles + a Blocked channels list) and **Instagram** (three toggles) — all eight on by default (SC-001). Changes reach the open browser within the existing sync cadence (≤60 s); a page refresh applies them to already-rendered pages (SC-007).

### 1. YouTube toggles, one at a time (SC-001) — *User Story 1*

For each of the five toggles: turn all others off, turn it on, wait for sync (or reload the YouTube tab), verify, turn it off, verify the surface returns alone:

1. **Hide Home feed** — `youtube.com` shows no recommendation grid; header, search and navigation still work. Off → the grid is back.
2. **Hide recommended in sidebar** — a watch page shows no recommendations beside the player. Off → they return.
3. **Hide end screen feed** — let a video play to its end: no end-of-video recommendations panel/grid appears. Off → it shows.
4. **Hide end screen card** — at the end of a video, no overlay cards (next-video thumbnails, subscribe prompts, links) are drawn on the video. Off → they show. *(Live verification of the card/feed selector split — research §5. With both on, the end screen is gone entirely; with one on, the other surface alone remains visible.)*
5. **Hide Shorts** — see scenario 2. Off → every Shorts surface returns.

### 2. The full Shorts set (SC-002) — *User Story 2*

With only **Hide Shorts** on:

1. Left navigation: no Shorts entry.
2. Home and Subscriptions (their feed toggles off): no Shorts shelf.
3. Search results: no Shorts shelf/section.
4. Any page: no link pointing at Shorts is shown.
5. Paste a Shorts address: no playable player; the Short does not play, nothing plays audibly in the background.
6. Turn it off: every surface above is back exactly as before.
7. Mid-session: start playing a Short, then turn Hide Shorts on — once the change arrives, the player is hidden and paused.

### 3. Blocked channels (SC-003) — *User Story 3*

With all eight toggles off (channel blocking is independent — edge case):

1. Add `@handle`: the channel's videos/Shorts vanish from Home, Subscriptions, search results, sidebar recommendations, and end screens/shelves. Its channel page opens to a "Blocked by Siren Guard" state; pasting one of its video or Shorts addresses is blocked with no playback.
2. Add the same channel by its URL form → still one list entry (immediately for `youtube.com/@…`; for `/channel/UC…` after the browser has once visited that channel page — the alias round-trip).
3. Enter a video URL, a bare word, and an empty box → inline invalid feedback, nothing added.
4. Enter a well-formed handle nobody owns → accepted, hides nothing, removable.
5. Remove the channel → its content reappears everywhere and its pages open and play again.
6. **Persistence matrix**: with toggles mixed and one channel blocked — quit/relaunch Siren Guard; quit/relaunch the browser; remove and re-add the extension. After each step the Settings state and the browser enforcement are unchanged (SC-005).
7. **Scale (SC-009)**: paste in ~500 entries — the list scrolls and accepts add/remove without lag, and hiding/blocking on every listed surface shows no user-perceptible delay.

### 4. Instagram (SC-004) — *User Story 4*

1. With only **Following only** on, open `instagram.com`: the chronological following feed opens. Use Instagram's own switcher to try the algorithmic feed: the following feed stays. Off → the home route behaves as usual.
2. **Hide Reels tab** on → the Reels button is gone; off → it returns. Typing `/reels` directly still navigates (by design — out of scope).
3. **Hide Explore tab** on → the Explore button is gone; off → it returns.

### 5. Nothing else broke (SC-006, SC-007) — *User Stories 5–6*

1. `bun run test` green (above) — trigger, scanning and loopback suites included.
2. Visit a site flagged in Website-detection: the trigger fires with today's delay and consequence.
3. Open a page matching the content keywords with scanning on: the scan reports as today; page text never leaves the browser.
4. With the extension's config `DESKTOP_APP_URL` pointed at the app, quit Siren Guard and browse: the last-synced toggles and blocked list keep enforcing; relaunch the app — Settings changes made meanwhile apply on the next sync.
5. Check the extension still needs no new permissions (`chrome://extensions` → Siren Guard): permissions are exactly `tabs`, `webNavigation`, `alarms` and the loopback host entries.
6. Incognito without the extension allowed: controls do not apply there (today's limitation, unchanged).

## Expected outcome

All scenarios pass ⇒ Settings exposes the eight independent toggles (all on by default) and a persistent Blocked channels list; the extension hides each named YouTube/Instagram surface, hides and blocks blocked channels across all five surfaces with no playback, holds the following feed, and delivers changes live over loopback only — with today's trigger, scanning and loopback behavior and tests untouched.
