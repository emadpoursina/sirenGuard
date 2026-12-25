# sirenGuard

macOS menu-bar utility with a floating lock button.

## Website target patterns

Flagged websites accept a hostname, an optional subdomain wildcard, and an optional path:

- `youtube.com` — any page on youtube.com
- `*.youtube.com` or `*youtube.com` — youtube.com and its subdomains
- `youtube.com/shorts` — only `/shorts` and pages under it
- `*youtube.com/shorts` — only Shorts on youtube.com and its subdomains
- `youtube.com/shorts*` — wildcard path match

## After a trigger

The consequence (close the matched tab then quit the browser that reported
it / quit the flagged app / re-entry block) starts as soon as the lock
pipeline starts.
The reminder overlay still waits for Continue before the Mac locks the
session. Flagged apps and sites stay blocked for 15 minutes; opening them
again during that window skips the cancel delay.

The overlay no longer closes on one click: each reminder secretly draws a
required number of Continue clicks between 1 and 10 — the count is never
shown — and the Continue button jumps to a new random spot on the overlay
after every click, so each one takes deliberate aim. Until those clicks are
done the overlay cannot be dismissed early: Esc, Cmd+W, Cmd+M, the window's
close/minimize controls, leaving full-screen, switching apps or Spaces, and
the app's Hide command all leave it up, in front and covering the screen. The
overlay is a borderless window on every Space rather than a native full-screen
window, so switching apps or Spaces brings the overlay with you instead of
leaving it behind.

While the reminder is up, a short beep sounds about once per second — from
the moment the overlay appears until it closes on the final required click.
None of this is stored and there is no new setting; the count range, the
button's bounds and the beep are fixed behaviors of the overlay itself.

## Pausing monitoring

Tray → **Pause Monitoring** → 5 / 10 / 15 / 20 / 30 minutes. It needs the
confirmation phrase (Settings → Reminder). The wait before you can confirm is
one second per minute of pause (5 minutes → 5s, 30 minutes → 30s). Cmd+Q,
Dock Quit, and tray Quit do not exit the app; use pause, or Force Quit if you
really need the process gone.

Each trigger has its own **Pause behavior** choice in Settings → Triggers:
**Not pausable — keeps monitoring while paused** or **Pauseable — stops while
paused**. Every trigger defaults to **Not pausable**, so starting a pause stops
no trigger until you set one to Pauseable. A Pauseable trigger stops as soon as
the pause starts and resumes (with a fresh delay) when the pause ends.

## Breathing window

Settings → Reminder → **Breathing window (seconds)** controls how long the
phone gives a relapse to breathe: a whole number of seconds from 1 to 30
(default 5), saved immediately like the caption; anything outside that range
is refused and the field keeps its last valid value. The companion reads it
from the pairing snapshot and, on a relapse during the five-minute re-entry
block (flagged app or matching Chrome page), waits that many seconds
silently before the reminder overlay appears — leaving the app, or closing /
navigating away from the page during the window, prevents the overlay. The
phone's pause confirmation wait scales the same way the Mac's does (one
second per pause-minute, capped at 30 — see *Pausing monitoring*).

## Page-content scanning

Settings → Triggers → Website-detection → **Scan page content** also locks
when a page's text matches your keywords. The extension scans each page in the
browser and reports only "matched / not matched" to the app.

How a page is scored:

- A keyword counts if it is in the title, meta description or `h1` (double
  points), or appears at least 3 times in the page text. A passing mention in
  an article, footer or menu is ignored.
- Each keyword counts once, however often it appears: **strong** = 3,
  **weak** = 1. Weak keywords only add points.
- Each exclude word found subtracts 2.
- A page matches only with **at least two different strong keywords** and a
  score of 6 (high sensitivity), 8 (medium) or 12 (low).
- With **Match adult-content labels** on, a page with the RTA label or
  `<meta name="rating" content="adult">` matches on its own.
- Sites in **Never scan these sites** (and their subdomains) are skipped.

Pages *about* the topic, such as an encyclopedia article on pornography, are
dense with the same words and will match; allowlist those sites if needed.
A sex-education article with only "sex" repeated does not.

Keywords match whole words (`sex` does not match `Sussex`), phrases match
across whitespace, and `*` matches the rest of a word (`nud*`). Put ambiguous
words like `adult` in as weak, and add booking words such as `per night` or
`check-in` as exclude words.

The match still has to hold for the trigger's delay before the lock arms.
After updating the extension, reload tabs that were already open.

## YouTube & Instagram distraction controls

Settings → **YouTube** has five independent toggles — **Hide Home feed**,
**Hide recommended in sidebar**, **Hide end screen feed**, **Hide end screen
card**, **Hide Shorts** — and Settings → **Instagram** has three more:
**Following only**, **Hide Reels tab**, **Hide Explore tab**. All eight start
**on**, and each one hides only its own surface: turning a toggle off restores
that surface alone.

The YouTube section also holds the **Allowed channels** list. Every channel is
blocked by default; only the channels on this allowlist are allowed. The list
starts with `@Fireship`, `@JadiMirmirani` and `@NetworkChuck`. Add a channel
by handle (`@name`) or by any channel URL form (`youtube.com/@name`,
`/channel/UC…`, `/c/name`, `/user/name`, any scheme, query ignored). A video
URL, a bare word or an empty box is rejected with inline feedback and never
added; the same channel entered twice stays one entry, and visiting that
channel page once in the browser pairs its handle with its `/channel/UC…` id
so the two forms merge into a single entry. Removing a channel blocks it
everywhere again.

The YouTube section also holds a **Blocked channels** list. Channels on this
blocklist are blocked even when they are also on the allowlist. Adding a
channel to one list removes it from the other.

Enforcement lives entirely in the browser extension, on `youtube.com` and
`instagram.com` only. Hidden surfaces get a `data-siren-guard-hidden`
attribute (never the page's own inline styles, so restore is exact). Any
channel not on the allowlist, and any channel on the blocklist, has its
videos and Shorts hidden from Home, Subscriptions, search, the watch sidebar
and end screens — independent of all eight toggles — and its channel page,
videos and Shorts open to a **Blocked by Siren Guard** notice with no
playback. Allowed channels keep their content and play normally. **Following
only** holds Instagram's chronological following feed against its own feed
switcher, and **Hide Explore tab** also redirects `/explore` to
`https://www.instagram.com/?variant=following`.

The extension keeps no settings of its own: changes reach an open browser
through the existing loopback sync within about a minute (at most a page
refresh), and with the app unreachable the last-synced settings keep
enforcing. No new extension permission and no new dependency were added.

**Known limitation — disallowed channels on the end-screen wall.** The
end-of-video recommendations wall (`a.ytp-suggestion-set…` stills) exposes
only a `/watch?v=` link and a plain-text author byline per card — no
channel link, `aria-label` or `data-*` owner (verified against the live
DOM, 2026-12-21) — so a disallowed channel's video shown there cannot be
attributed to it and stays visible while the wall itself hides through
**Hide end screen feed**. Per-item attribution on that wall needs a
follow-up channel-identity source (page data / video-id→channel map, or an
operator-accepted author-text match) and is deliberately not guessed with a
video-id heuristic; the operator accepted this as non-blocking. Every other
surface — feed cards, search results, sidebar, shelves, Shorts items and
end-screen overlay cards — attributes per card as specified.

`bun run test` covers the toggle schema, route classifiers, per-surface
independence, the full Shorts set, allowlist hiding and page decisions,
channel entry parsing/dedup/alias merging, and the `/sites` +
`/channel-alias` contracts.

## Extension guard

The browser extension can always be turned off in `chrome://extensions`, so
the app checks for it instead. Turn on **Extension guard** in Settings →
Triggers: if Chrome runs without the extension checking in for the grace
period, Chrome is quit. In `chrome://extensions` → Siren Guard → Details,
turn on **Allow in Incognito**, or the guard treats Chrome as unprotected.
After updating the extension, click its reload button in `chrome://extensions`.

## Setup

```bash
bun install
```

## Run

```bash
bun start
```

## Android companion

The sideloadable companion lives in `android/` and pulls the Mac's flagged
Android apps, website patterns, delays and reminder copy over the home LAN.
After a successful pull it keeps working offline from the last snapshot.

- On the Mac: Settings → General → **Android LAN pairing**. Turn it on, then
  enter the shown Mac IPv4 address, port **45118**, and the 32-character code
  on the phone.
- The browser extension is unchanged: it still talks only to the local
  service at `127.0.0.1:45117`. The LAN pairing listen is a separate server
  and rejects every request without the bearer pairing code.
- Android apps are a separate list from macOS bundle IDs: Settings → Triggers
  → **Flagged Android apps** takes a display name and an Android package name
  (`com.google.android.youtube`).

Build and sideload the debug APK:

```bash
cd android
./gradlew :app:assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Grant Usage Access (app detection), Accessibility (Chrome-only URL detection),
display over other apps (reminder overlay) and Notifications (the ongoing
monitoring notification icon; Android 13+ prompts when monitoring starts) on the
phone's status screen.
No Device Admin, no Play Store, no cloud, and no Firefox support in v1.
