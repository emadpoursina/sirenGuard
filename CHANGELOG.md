# Changelog

## [Unreleased]
### Fixed
- YouTube **Hide Shorts** now also hides the channel page's **Shorts** tab (`yt-tab-shape[tab-title="Shorts"]`) and whole Shorts cards on a channel's Shorts tab (`/@handle/shorts`), instead of leaving the tab visible and an empty card slot behind. The `/shorts/<id>` player on the main site stays hidden as before.
- Android companion now asks for the **Notifications** permission when monitoring starts (Android 13+), lists it as a required row on the status screen, and re-posts the monitoring notification immediately once allowed so its icon appears in the notification shade/status bar. Previously a fresh install never requested `POST_NOTIFICATIONS`, so the foreground-service notification was permanently blocked.
- Status screen no longer stays on “Monitoring is off” after Start monitoring: the runtime flag is set before the foreground service binds.
- Flagged Android apps that were stored with `name` instead of `displayName` keep their human label on the pairing snapshot.
- Reminder Skip no longer stays disabled forever when an overlay `VideoView` never fires completion: Skip also unlocks after `minWatchSec` for videos, not only when the clip ends.

### Changed
- The desktop reminder overlay is hardened: every display secretly draws a required Continue click count of 1–10 (never shown on screen), the Continue button jumps to a new random spot after each click, the overlay cannot be dismissed early while the clicks are incomplete (Esc, Cmd+W, Cmd+M, close/minimize controls, full-screen exit, switching apps or Spaces and the Hide menu command all leave it up and covering the screen), and a repeating ~880 Hz beep sounds for as long as the overlay is up, stopping when it closes. The overlay is a borderless window on every Space rather than a native full-screen window, so switching apps or Spaces no longer leaves it behind. Nothing is stored and no setting is added.

### Added
- YouTube **Blocked channels** list alongside the **Allowed channels** whitelist: every channel is still disallowed unless allowlisted, and a channel on the blocklist is blocked even if it is also allowlisted (the blocklist wins). Adds a second list in Settings → YouTube with the same handle/channel-URL validation, dedup and alias learning, synced through `/sites` as `distraction.blockedChannels`.
- Instagram **Hide Explore tab** now also redirects `https://www.instagram.com/explore` to `https://www.instagram.com/?variant=following` instead of only hiding the navigation button, enforced both at navigation-commit time in the service worker and in the Instagram content module (extension version `0.2.4`).
- YouTube and Instagram distraction controls in Settings: five YouTube toggles (**Hide Home feed**, **Hide recommended in sidebar**, **Hide end screen feed**, **Hide end screen card**, **Hide Shorts**) and three Instagram toggles (**Following only**, **Hide Reels tab**, **Hide Explore tab**), all enabled by default and each hiding exactly its own surface, plus an **Allowed channels** whitelist in the YouTube section that accepts a handle or any channel URL form, rejects invalid input with inline feedback and keeps one entry per channel. Every channel is disallowed unless it is on the allowlist; the list starts with `@Fireship`, `@JadiMirmirani` and `@NetworkChuck`. Enforcement runs in the browser extension on `youtube.com`/`instagram.com` only: attribute-based hiding (no inline-style clobbering), non-allowed channel content hidden across Home, Subscriptions, search, the watch sidebar and end screens with toggle-independent page blocking and no playback, and Instagram's chronological following feed held against its own feed switcher. Settings reach the browser over the existing loopback `GET /sites` sync (additive `distraction` section carrying `allowedChannels`) within about a minute, and the loopback `POST /channel-alias` pairs a visited channel page's handle with its `/channel/UC…` id so both forms merge into one allowlist entry. No new extension permission, no new host entry and no new dependency; the existing website-trigger, page-content and loopback tests are untouched and stay green.
- Settings → Reminder → **Breathing window (seconds)**: a whole number of seconds from 1 to 30 (default 5), saved immediately like the caption; anything outside the range is refused and the field keeps its last valid value. The value rides the existing v1 pairing snapshot as `reminder.breathingWindowSec` (normalized on the wire, `schemaVersion` stays 1; an older Mac simply omits it and the phone defaults to 5).
- Android companion: the pause confirmation wait now scales like the Mac's — one second per pause-minute (5/10/15/20/30 minutes → 5/10/15/20/30 seconds, capped at 30) — while Quit monitoring keeps its full 30-second wait. Every relapse during the five-minute re-entry block (flagged app **or** matching Chrome page) silently runs the synced breathing window first: leaving the app or the page during the window prevents the overlay, still being there at expiry shows it and the existing relapse flow applies unchanged. PR note: two pre-existing relapse assertions were rewritten to this window contract per research.md decision 8 (`ReEntryBlockTest` "relapse on the same identity …" and `ConsequenceWiringTest` "a website relapse during the block …") — same scenarios, new pinned behavior, nothing deleted or weakened.
- Each trigger has a **Pause behavior** setting in Settings → Triggers with two
  modes: **Pauseable** (stops while a pause is active) and **Not pausable**
  (keeps monitoring and can fire while paused). Every trigger defaults to Not
  pausable, so starting a pause stops no trigger until one is set to Pauseable.
- Android companion (Kotlin, sideload only) under `android/`: pairs with the Mac by LAN IP/hostname + 32-character code, keeps the last snapshot offline, detects flagged Android packages through Usage Access and Chrome URLs through Accessibility, then shows the reminder overlay, sends Home and starts a five-minute re-entry block. Pause (5/10/15/20/30 minutes) and Quit use the snapshot confirmation phrase plus the 30-second countdown. No Device Admin, cloud, Firefox or Play Store.
- Mac Android LAN pairing: Settings → General shows/regenerates the pairing code, toggles the separate LAN listen and lists IPv4 hints. The listen defaults to port **45118** and requires `Authorization: Bearer <pairingSecret>`; the browser extension keeps using the loopback service at `127.0.0.1:45117`.
- Settings → Triggers → Flagged Android apps stores Android package identities separately from macOS bundle IDs. `bun test` covers the pairing server 401/200 contract and the loopback regression; Android JVM tests cover hostname-match parity, delay-then-fire and the five-minute block clock cap.

## [0.3.5] - 2026-12-11
### Fixed
- Website triggers quit the browser the extension reports (Brave, Chrome, Edge, and others), instead of a hardcoded Chrome/Brave list.

## [0.3.4] - 2026-12-11
### Fixed
- Website triggers also quit Brave Browser, not only Google Chrome.

## [0.3.3] - 2026-12-11
### Fixed
- Website triggers close the matched Chrome tab before quitting Chrome, so the tab is gone and session restore cannot bring it back.
- Chrome (and other flagged apps) are force-quit with `lsappinfo`/`killall` instead of AppleScript, which needs Automation permission the reminder overlay was covering.
- The Mac locks the session (loginwindow) instead of starting a screensaver that mouse movement dismisses.

## [0.3.2] - 2026-12-11
### Changed
- Browser extension talks to the desktop app at `http://127.0.0.1:45217` instead of a Caddy `*.localhost` hostname.

## [0.3.1] - 2026-12-11
### Fixed
- Quit and re-entry block start when the trigger fires, not after Continue on the reminder.

## [0.3.0] - 2026-12-11
### Changed
- After every trigger, the Mac locks once the reminder and consequence finish.
- Website triggers quit Google Chrome instead of closing only the matched tab.
- Re-entry block after a fall is 15 minutes (was 5).
- Pause Monitoring friction wait scales with the pause: one second per minute, capped at 30s. Quit and other gates stay at 30s.
- Graceful quit is blocked (Cmd+Q, Dock Quit, tray Quit). Pause Monitoring is the intended break. Force Quit or a terminal kill still stops the process.

### Added
- Spec Kit enrollment (`specify init` with Pi integration) so `/speckit-orchestrate` can run in this repo.
- Page-content scanning for the Website-detection trigger (off by default). The extension scores each page against your keywords and locks when it matches; the page text stays in the browser. To limit false matches, one keyword is never enough (at least two different strong keywords plus a score threshold), body keywords count only when repeated 3+ times, keywords are whole-word, title/description/h1 hits count double, exclude words lower the score, and allowlisted sites are skipped. Adult-content self-labels (RTA label, `rating="adult"` meta) match on their own. Turning scanning off goes through the friction gate.
- Browser extension: content script on all http(s) pages. Reload open tabs after updating the extension.

## [0.2.0] - 2026-12-04
### Added
- Tray "Pause Monitoring" for 5, 10, 15, 20 or 30 minutes, behind the friction gate. The menu bar shows the time left and "Resume Monitoring Now" ends it early. Pauses longer than 30 minutes are rejected, including ones written into `config.json` by hand. A flagged site that is still open when the pause ends triggers again.
- Extension guard trigger (off by default): if Google Chrome runs without a heartbeat from the Siren Guard extension for the grace period (45–300s, default 90s), Chrome goes through the lock pipeline and is quit. A missing "Allow in Incognito" counts as unprotected. The Triggers section shows the extension's last check-in.
- Browser extension 0.2.0 sends a heartbeat every 20s, with a 30s `chrome.alarms` wake-up (new `alarms` permission).

### Changed
- Turning off Launch at Login (tray or Settings) now goes through the friction gate.

## [0.1.1] - 2026-11-20
### Removed
- Tray "Override for 1 hour" action and the 1-hour trigger suspension (`overrideUntil`)

## [0.1.0] - 2026-07-03
### Added
- Initial Siren Guard macOS menu-bar app with floating lock button, triggers, and dashboard settings
