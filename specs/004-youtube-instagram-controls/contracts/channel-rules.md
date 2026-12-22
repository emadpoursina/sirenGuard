# Contract: Channel rules (`siren-guard-extension/channel-rules.js`)

**Feature**: `specs/004-youtube-instagram-controls` | **Date**: 2026-12-20

`channel-rules.js` is the blocklist's testable boundary: dependency-free, dual-mode (globals when script-loaded, `module.exports` when required — the `content-match.js` pattern). It is consumed by the Settings renderer (entry validation), `store.js` (persistence, alias merge), `background.js` (payload pass-through) and the YouTube content module (attribution, alias extraction). Every rule below is enforced by `test/channel-rules.test.js` and the extended `test/00-store.test.js` (FR-006, FR-007, FR-008, SC-003, SC-009).

## 1. `parseChannelEntry(input)` → entry | null

Accepts a single string and returns `{ id, label, aliases: [] }` or `null`. Validity is judged by **form only** (FR-006): no existence check, so a well-formed handle nobody owns is accepted.

| Input | Result |
|-------|--------|
| `@name`, `@Name` | entry `@name` (handle lowercased), label = original trimmed input |
| `youtube.com/@name`, `www.youtube.com/@name`, `https://www.youtube.com/@name`, `http://youtube.com/@name/` (any scheme/www, trailing slash) | entry `@name`, label = original |
| `youtube.com/channel/UC…` (any scheme/www form, `/channel/` path) | entry `UC:UC…`, label = original (a sensible label for the no-handle edge case) |
| `youtube.com/c/name` | entry `C:name` |
| `youtube.com/user/name` | entry `USER:name` |
| channel URL with query/fragment (`…/@name?si=…#x`) | accepted; query/fragment ignored |
| `@` + handle characters: letters, digits, `.`, `_`, `-` (≥1, ≤60) | accepted handle form |
| bare word (`name`), empty/whitespace | `null` |
| video/Shorts/watch URL (`youtube.com/watch?v=…`, `youtube.com/shorts/…`) | `null` (edge case) |
| any other host (`music.youtube.com/…`, `m.youtube.com/…`, `example.com/@x`) | `null` |
| non-string, null, object | `null` |

Handle characters are deliberately permissive (form-based validity): `[A-Za-z0-9._-]{1,60}` after the `@`. Channel-id path must match `UC` + base64-ish `[A-Za-z0-9_-]{10,60}` to be accepted as `UC:`.

## 2. `tokensFromHref(href)` → token | null

Reads the channel token out of any URL/href a page exposes — the one attribution primitive for feed cards, search results, sidebar items, end-screen cards, Shorts items, guide links, watch-page owner links and the address bar:

- path `/@name` → `@name`; path `/channel/UC…` → `UC:UC…`; path `/c/name` → `C:name`; path `/user/name` → `USER:name`
- bare `@name` (not a URL) → `@name` — the same parse as §1's handle form
- relative hrefs (`/@name`, `/channel/UC…`) resolve without a host; absolute hrefs on any host with a matching path shape are tokenized (page links are trusted as page data, not as operator input)
- anything else → `null`

## 3. `normalizeBlockedChannels(raw)` → entry[]

Validates each item through `parseChannelEntry` (dropping invalids), deduplicates by token across `id`s **and** `aliases`, keeps the earliest entry's `label` and unions `aliases` on collision. Output is always a plain array of `{ id, label, aliases }` with unique tokens — the storage shape of [data-model.md](./data-model.md) §2. `setBlockedChannels` stores exactly this.

## 4. `learnChannelAlias(entries, pair)` → { entries, changed }

Pure merge used by `store.js` (which persists the result). `pair = { handle?, channelId? }` — the two historic key names, each slot holding **any** valid channel token (`@name`, `UC:UC…`, `C:name`, `USER:name`), so a `/c/name` ↔ `@handle`, `/user/name` ↔ `/channel/UC…` or `/c/name` ↔ `/user/name` pair merges exactly like handle-vs-channel-id (one channel, one entry, all four URL forms — T052). Both slots are validated as token forms; a pair with fewer than two valid distinct tokens is a no-op (`changed: false`).

| Case | Result |
|------|--------|
| both tokens match *different* entries (by `id` or `alias`) | merge into the first entry: its `aliases` ∪= the other entry's `id` and `aliases`; the other entry is removed — **a single list entry remains** (story 3.9) |
| exactly one token matches an entry | that entry's `aliases` gains the other token (if not already present) — enforcement extends to the other form |
| neither token matches anything | no-op — aliases of unblocked channels are never stored |

The survivor keeps its original `label`. `changed` tells the store whether to write.

## 5. `buildChannelIndex(entries)` → index

Precomputes `{ tokens: Set<string> }` from every entry's `id` and `aliases`; `indexHas(index, token)` is an O(1) membership test. The content module rebuilds the index on every payload change. A 500-entry index is a 500-element `Set` — building and probing are bounded and non-blocking (SC-009).

## 6. `extractAliasPair({ url, canonicalHref })` → pair | null

The page-side learner: given a channel page's own URL (e.g. `…/@name`) and its `<link rel="canonical">` href (e.g. `…/channel/UC…`), returns `{ handle, channelId }` when the two tokenize to **two distinct valid channel tokens in any forms** — `@handle`, `UC:UC…`, `C:name`, `USER:name` (T052); the `handle` slot prefers the `@` form, the `channelId` slot the `UC:` form, and the remaining token fills the other slot. Fewer than two distinct tokens (one side missing, the same token twice, a non-channel URL such as `/watch` or `/shorts/…`) → `null`. The YouTube content module calls it only on channel-page routes and POSTs the pair **only when `indexHas` matches either token** — no traffic for ordinary browsing (research §2).

## Invariants the tests enforce

1. Same-channel-same-form and handle-vs-`@`-URL submissions collapse to one entry at add time (§3).
2. Handle-vs-`/channel/UC…` collapses via one alias round-trip (§4) — and so does every other pair of the four URL forms (`/c/` ↔ `@`, `/user/` ↔ `/channel/UC…`, `/c/` ↔ `/user/`, T052) — the store keeps a single entry after `learnChannelAlias`.
3. Every FR-006 input row above maps to its stated result, including all four URL forms and every rejection.
4. A well-formed unmatched handle parses, lists, and removes like any entry (stories 3.12 / 3.10).
5. Index membership: 500 entries built once, every token found in O(1), no token of an unlisted channel matches.
