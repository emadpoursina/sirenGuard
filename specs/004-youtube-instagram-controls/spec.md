# Feature Specification: YouTube & Instagram Distraction Controls (Feed Hiding, Shorts Blocking, Channel Blocklist)

**Feature Branch**: `youtube-instagram-controls` (Mac desktop app + Chrome extension; created from `master`)

**Created**: 2026-12-20

**Status**: Draft

**Input**: User description (task card, verbatim):

```text
Goal: Add YouTube and Instagram distraction-hiding controls plus a YouTube channel blocklist to the Siren Guard Chrome extension and expose them in desktop Settings.

Done when:
- Desktop Settings has a YouTube section with five independent toggles: Hide Home feed, Hide recommended in sidebar, Hide end screen feed, Hide end screen card, Hide Shorts.
- Desktop Settings has an Instagram section with three independent toggles: Following only, Hide Reels tab, Hide Explore tab.
- All eight toggles are enabled by default.
- Each YouTube toggle hides its named surface when enabled and restores it when disabled; Hide Shorts covers all Shorts surfaces: Shorts tab/sidebar entry, Shorts shelves on Home/Subscriptions, Shorts links, and Shorts player.
- YouTube Settings has a Blocked channels list where channels can be added by handle or channel URL and removed; the list persists across Siren Guard, browser, and extension restarts.
- Videos and Shorts from blocked channels are hidden on YouTube Home, Subscriptions, search results, sidebar recommendations, and end screens/shelves.
- Opening a blocked channel page or a video/Shorts belonging to a blocked channel is blocked and does not play; removing the channel restores access.
- With Following only enabled, visiting Instagram's home route opens the chronological following feed instead of the algorithmic feed.
- With Hide Reels tab or Hide Explore tab enabled, the matching Instagram navigation button is hidden; when disabled, it shows as usual.
- Toggle states persist across Siren Guard, browser, and extension restarts.
- Existing website-trigger and page-content scanning behavior and tests still pass.

In scope:
- YouTube: Hide Home feed, Hide recommended in sidebar, Hide end screen feed, Hide end screen card, Hide Shorts.
- Instagram: Following only, Hide Reels tab, Hide Explore tab.
- YouTube blocked channels: add/remove by handle or channel URL, persistence, hiding blocked-channel content across feeds/search/recommendations/Shorts, and blocking blocked-channel pages and video/Shorts playback.
- Desktop Settings persistence and extension enforcement of enabled controls and blocked channels.

Out of scope:
- Hermes project registration or kanban card creation.
- Depending on or modifying Unhook.
- Changing existing website-trigger blocking or page-content scanning semantics.

Constraints:
- Target `master` in `/Users/emad/Projects/playground/sirenGuard` (the feature branch/worktree is already created from master).
- Desktop Settings UI lives under `renderer/sections/`; extension lives under `siren-guard-extension/`.
- Extension communication must stay loopback-only; preserve existing trigger and scanning tests.

Context:
- Existing settings backend: `store.js`, `website-server.js`; extension files: `siren-guard-extension/manifest.json`, `content.js`, `background.js`.
- Siren Guard is a macOS Electron menu-bar app with a Manifest V3 Chrome extension.
- Channel blocking requires resolving channel handles/URLs to channel identity across YouTube feed cards, channel pages, and video/Shorts playback.
```

## Clarifications

### Session 2026-12-20

Recorded in skip mode (no operator questions were asked): each answer is the recommended option for the question the clarification stage would have asked. The first six were recorded when the spec was drafted; they restated points already consistent with the requirements, stories, and assumptions. The last four are the clarify stage's own pass over the completed spec; they close still-open points and are integrated below into FR-006, FR-009, FR-014, User Story 3 and User Story 4, Edge Cases, and SC-009.

- Q: What exactly are the "end screen feed" and the "end screen card"? → A: The end screen card is the overlay shown on top of the video as it ends — the next-video thumbnails/cards, subscribe prompts, and links drawn over the finishing video. The end screen feed is the recommendations shown around and after the video ends — the panel/grid of next-up videos. Each toggle hides only its own surface.
- Q: What does "blocked" look like when the operator opens a blocked channel page or one of its videos/Shorts? → A: The page shows a simple blocked state in place of the content and the video never starts playing; nothing from the blocked channel is shown. The exact visual presentation is a plan-level choice, and removing the channel from the list restores the page as usual.
- Q: Which sites do the controls cover? → A: The main desktop web sites — youtube.com and instagram.com — as browsed in the desktop browsers the extension runs in (Chrome/Brave). music.youtube.com, m.youtube.com, YouTube Kids/TV, YouTube embeds on other sites, Instagram's phone apps, and other Meta properties are out of scope.
- Q: Are the eight toggles connected to the friction gate or the pause system? → A: No. They are plain settings: no friction flow is needed to turn one off, and a monitoring pause does not suspend them. Only the existing trigger toggles keep their friction and pause behavior.
- Q: Do Hide Reels tab / Hide Explore tab also stop the operator from typing a reels or explore address directly? → A: No — they hide the matching navigation buttons only, exactly as the card asks. Stronger blocking of direct address navigation is a follow-up.
- Q: What happens on an existing installation after upgrading? → A: The eight toggles appear already on and the Blocked channels list starts empty — the new settings keys simply do not exist yet, so defaults apply with no migration step and no change to existing data.
- Q: With Following only enabled, if the operator uses Instagram's own feed switcher to move to the algorithmic feed, does the control hold? → A: Yes — while the toggle is on, the chronological following feed is what the home route shows: the algorithmic feed is not displayed, and switching to it leaves the following feed in place; turning the toggle off restores both feeds as usual.
- Q: What happens when the operator adds a well-formed handle that matches no channel — a typo, or a handle nobody has? → A: The entry is accepted; validity is judged by form (handle or channel URL), not by whether a channel can be matched at add time. It hides nothing because no content resolves to it, stays in the list, and is removed like any other entry.
- Q: When the operator searches for a blocked channel by name, is the channel's own row in the results hidden along with its videos and Shorts? → A: No — only the channel's videos and Shorts, including their thumbnails, are hidden; the channel's own result row may still appear, and opening it is blocked like the channel page. Hiding the row itself is a follow-up.
- Q: How large a Blocked channels list must remain usable, in numbers? → A: At least 500 entries: enforcement keeps working across every listed surface without user-perceptible delay, and the Settings list keeps scrolling and accepting add/remove without lag (SC-009).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - YouTube's feeds and recommendations vanish, one toggle at a time (Priority: P1)

The operator opens Siren Guard's Settings and finds a new YouTube section with five independent toggles: Hide Home feed, Hide recommended in sidebar, Hide end screen feed, Hide end screen card, and Hide Shorts — all on by default. With Hide Home feed on, YouTube's home page shows no recommended feed. With Hide recommended in sidebar on, a watch page shows no recommended videos beside the player. With Hide end screen feed on, the recommendations panel that appears when a video ends does not appear. With Hide end screen card on, the overlay cards drawn over the finishing video — next-video thumbnails, subscribe prompts, links — do not appear. Each toggle works alone: turning one off brings back exactly its own surface and changes nothing else, with no reinstalling or restarting of anything.

**Why this priority**: Hiding the feeds and recommendations is the heart of the YouTube half of the card. It removes the pull-to-scroll surfaces directly, and every toggle in the section is independently demonstrable.

**Independent Test**: With the other four toggles off, turn on Hide Home feed and open YouTube's home page: no recommended feed appears. Turn it off and reload: the feed is back. Repeat the same one-toggle experiment for the sidebar on a watch page, and for the end-screen feed and end-screen cards by letting a video play to its end.

**Acceptance Scenarios**:

1. **Given** Hide Home feed is enabled, **When** the operator opens YouTube's home page, **Then** the home feed's recommendations are not shown, while the page's header, search, and navigation remain usable.
2. **Given** Hide Home feed is disabled, **When** the operator opens YouTube's home page, **Then** the home feed shows its recommendations as usual.
3. **Given** Hide recommended in sidebar is enabled, **When** the operator opens a watch page, **Then** no recommended videos appear in the page's sidebar.
4. **Given** Hide recommended in sidebar is disabled, **When** the operator opens a watch page, **Then** the sidebar shows its recommendations as usual.
5. **Given** Hide end screen feed is enabled, **When** a video plays to its end, **Then** the end-of-video recommendations panel/grid is not shown.
6. **Given** Hide end screen feed is disabled, **When** a video plays to its end, **Then** the end-of-video recommendations panel/grid shows as usual.
7. **Given** Hide end screen card is enabled, **When** a video plays to its end, **Then** no overlay cards are drawn over the finishing video — no next-video thumbnails, subscribe prompts, or links.
8. **Given** Hide end screen card is disabled, **When** a video plays to its end, **Then** the end-screen overlay cards show as usual.
9. **Given** a fresh Siren Guard installation (or a full settings reset), **When** the operator first opens Settings, **Then** all five YouTube toggles are on.
10. **Given** any one of the five toggles is flipped, **When** the change reaches the browser, **Then** only that toggle's surface hides or restores; the other four surfaces still follow their own toggles.

---

### User Story 2 - Shorts disappear from every surface (Priority: P1)

Hide Shorts is one toggle but covers every Shorts surface on YouTube. With it on, the Shorts entry in the left navigation is gone; the Shorts shelves on the Home feed and the Subscriptions feed are gone; links pointing at Shorts are not shown wherever they appear; and opening a Shorts address shows no playable Shorts player — the Short never plays. There is no remaining route to Shorts content. With the toggle off, every one of these surfaces returns exactly as it was before the feature.

**Why this priority**: Shorts are the strongest pull-to-scroll surface on YouTube, and the card calls out their coverage explicitly — all surfaces, including the player itself. Like the feed hiding, it is independently demonstrable with a single toggle.

**Independent Test**: Turn every other toggle off and Hide Shorts on. Check YouTube's navigation (no Shorts entry), the Home and Subscriptions feeds with the other toggles off (no Shorts shelves), a page that would show Shorts links (they are not shown), and paste a Shorts address into the address bar (no playable player). Turn Hide Shorts off and repeat: every surface is back.

**Acceptance Scenarios**:

1. **Given** Hide Shorts is enabled, **When** the operator looks at YouTube's navigation, **Then** the Shorts tab/sidebar entry is not shown.
2. **Given** Hide Shorts is enabled and Hide Home feed is disabled, **When** the operator opens the Home feed, **Then** no Shorts shelf appears in it.
3. **Given** Hide Shorts is enabled, **When** the operator opens the Subscriptions feed, **Then** no Shorts shelf appears in it.
4. **Given** Hide Shorts is enabled, **When** any page would show a Shorts shelf or section (for example in search results), **Then** that shelf or section is not shown.
5. **Given** Hide Shorts is enabled, **When** any page would show a link pointing at Shorts content, **Then** that link is not shown.
6. **Given** Hide Shorts is enabled, **When** the operator opens a Shorts address, **Then** no playable Shorts player appears and the Short does not play.
7. **Given** Hide Shorts is disabled, **When** the operator uses YouTube, **Then** every Shorts surface — tab/sidebar entry, shelves, links, and the Shorts player — behaves as usual.
8. **Given** a fresh installation, **When** Settings is first opened, **Then** Hide Shorts is on.

---

### User Story 3 - Blocked channels: the list and its enforcement (Priority: P1)

Inside the YouTube section of Settings there is a Blocked channels list. The operator adds a channel by typing its handle (for example `@name`) or its channel URL (any of the `youtube.com/@name`, `/channel/…`, `/c/…`, or `/user/…` forms), and removes an entry with a Remove button. The list survives Siren Guard restarts, browser restarts, and extension restarts. While a channel is blocked, its videos and Shorts vanish from the YouTube Home feed, the Subscriptions feed, search results, the watch-page sidebar recommendations, and end screens/shelves. Opening the blocked channel's page shows a blocked state, and opening one of its videos or Shorts — even by pasting the address — is blocked with no playback. Removing the channel from the list restores everything: its content reappears across YouTube and its pages open and play as usual.

**Why this priority**: The channel blocklist is the strongest enforcement in the card — it hides a channel everywhere and stops its playback outright — and it is the part with persistent data and its own Settings UI. It stands on its own even if every other toggle were off.

**Independent Test**: With all eight toggles off, add a channel by handle: its videos disappear from Home, Subscriptions, search results, sidebar recommendations, and end screens, its page opens to a blocked state, and pasting one of its video addresses is blocked without playback. Add the same channel by URL: still one list entry. Remove it: everything is back. Restart Siren Guard, the browser, and the extension in between: the list and its enforcement are unchanged.

**Acceptance Scenarios**:

1. **Given** the operator enters a channel handle in the Blocked channels list, **When** they submit it, **Then** the channel is added to the list and its content is blocked everywhere the rules apply.
2. **Given** the operator enters a channel URL in any of YouTube's channel URL forms, **When** they submit it, **Then** the channel is added and blocked the same as by handle.
3. **Given** a blocked channel, **When** the operator opens the Home feed or the Subscriptions feed (with the feed-hiding toggles off so the feeds themselves are visible), **Then** videos and Shorts from that channel are not shown.
4. **Given** a blocked channel, **When** the operator searches on YouTube, **Then** that channel's videos and Shorts are not in the results.
5. **Given** a blocked channel, **When** the operator watches a video, **Then** that channel's videos and Shorts do not appear in the sidebar recommendations or in end screens/shelves.
6. **Given** a blocked channel, **When** the operator opens the channel's page, **Then** the page is blocked and the channel's content is not shown.
7. **Given** a blocked channel, **When** the operator opens a video or a Short belonging to that channel, including by pasting its address, **Then** the page is blocked and the video does not play.
8. **Given** the operator removes a channel from the list, **When** the removal is saved, **Then** the channel's content is no longer hidden anywhere and its pages open and play as usual.
9. **Given** the same channel is entered a second time in a different form (for example first by handle, then by URL), **When** the second entry is submitted, **Then** the list still contains a single entry for that channel.
10. **Given** the operator enters something that is not a channel handle or channel URL, **When** they submit it, **Then** nothing is added to the list and the operator is shown that the entry was invalid.
11. **Given** channels are in the list, **When** Siren Guard restarts, the browser restarts, and the extension is removed and re-added, **Then** the list and its enforcement are unchanged.
12. **Given** the operator enters a well-formed handle that matches no channel (for example a typo), **When** they submit it, **Then** the entry is added to the list and hides nothing, and it can be removed like any other entry.

---

### User Story 4 - Instagram: the following feed, without Reels or Explore (Priority: P2)

Settings gains an Instagram section with three independent toggles, all on by default. With Following only on, opening Instagram's home route lands the operator in the chronological following feed — posts from accounts they follow, newest first — instead of the algorithmic feed. And it stays that way while the toggle is on: switching to the algorithmic feed with Instagram's own feed switcher does not show it — the following feed remains. With Hide Reels tab on, the Reels button is gone from Instagram's navigation; with Hide Explore tab on, the Explore button is gone. Turning any toggle off restores exactly its own behavior.

**Why this priority**: The Instagram controls are a complete, valuable slice on their own, but the card's emphasis and enforcement weight sit with YouTube, so the Instagram section ranks below the three P1 stories.

**Independent Test**: With the other two toggles off, turn on Following only and open Instagram's home route: the chronological following feed opens. Switch to the algorithmic feed with Instagram's own feed switcher: the following feed remains. Turn on Hide Reels tab: the Reels navigation button disappears. Turn on Hide Explore tab: the Explore button disappears. Turn each off, one at a time: each behavior returns alone.

**Acceptance Scenarios**:

1. **Given** Following only is enabled, **When** the operator visits Instagram's home route, **Then** the chronological following feed opens instead of the algorithmic feed.
2. **Given** Following only is disabled, **When** the operator visits Instagram's home route, **Then** the algorithmic feed opens as usual.
3. **Given** Following only is enabled, **When** the operator uses Instagram's own feed switcher to move to the algorithmic feed on the home route, **Then** the chronological following feed remains shown and the algorithmic feed is not displayed.
4. **Given** Hide Reels tab is enabled, **When** the operator looks at Instagram's navigation, **Then** the Reels navigation button is not shown.
5. **Given** Hide Reels tab is disabled, **When** the operator looks at Instagram's navigation, **Then** the Reels navigation button shows as usual.
6. **Given** Hide Explore tab is enabled, **When** the operator looks at Instagram's navigation, **Then** the Explore navigation button is not shown.
7. **Given** Hide Explore tab is disabled, **When** the operator looks at Instagram's navigation, **Then** the Explore navigation button shows as usual.
8. **Given** a fresh installation, **When** Settings is first opened, **Then** all three Instagram toggles are on.
9. **Given** any one of the three toggles is flipped, **When** the change reaches the browser, **Then** only that toggle's behavior changes; the other two behave per their own toggles.

---

### User Story 5 - The controls persist and arrive without reinstalling anything (Priority: P2)

Whatever state the operator leaves the toggles and the Blocked channels list in, that state survives every kind of restart: quitting and relaunching Siren Guard, quitting and relaunching the browser, and removing and re-adding the extension. And when the operator flips a toggle or edits the list while the browser is open, the change reaches the browser through the settings-sync path Siren Guard already uses — no reinstalling, no restarting of the browser or the extension, at most a page refresh. If Siren Guard is not running, the browser keeps enforcing the last settings it received until the app is reachable again.

**Why this priority**: Persistence and live delivery are what make the controls dependable day to day, but they support the four behavior stories rather than standing alone, so they rank below the enforcement slices.

**Independent Test**: Set the toggles to a mixed state and block one channel. Quit and relaunch Siren Guard, then quit and relaunch the browser, then remove and re-add the extension: after each step the toggles and list are unchanged and enforcement continues. Then, with everything running, flip Hide Shorts off while YouTube is open in the browser: the Shorts surfaces come back without reinstalling anything.

**Acceptance Scenarios**:

1. **Given** toggles in a mixed state and a non-empty Blocked channels list, **When** Siren Guard is quit and relaunched, **Then** Settings shows the same state and the browser enforcement is unchanged.
2. **Given** the same state, **When** the browser is quit and relaunched, **Then** the enforcement in the browser is unchanged.
3. **Given** the same state, **When** the extension is removed and re-added (or the browser restarts it), **Then** it picks up the same settings and enforces them again.
4. **Given** the browser is open and the extension is running, **When** the operator flips a toggle or edits the Blocked channels list in Settings, **Then** the change reaches the browser through the existing settings-sync path, without reinstalling or restarting the browser or the extension, and the matching surface hides or restores (at most a page refresh).
5. **Given** Siren Guard is not running, **When** the operator browses YouTube or Instagram, **Then** the last-synced settings keep applying, and changes made in Settings while the app was closed take effect once the app is running and synced again.
6. **Given** a full settings reset from the About & Data section, **When** Settings reopens, **Then** all eight toggles are back to their defaults (on) and the Blocked channels list is empty.

---

### User Story 6 - Everything else keeps working (Priority: P3)

The new controls change nothing about what Siren Guard already does. The website-detection trigger still fires on flagged sites with its delay and consequences; the page-content scanner still scores pages in the browser and reports only the result; the extension's communication with the desktop app still runs over the loopback channel only. The existing automated tests for all of that keep passing, none deleted or weakened, and the new controls get their own automated tests.

**Why this priority**: Nothing here is new behavior; it is the guarantee that the feature breaks nothing. It is verified mostly by the existing test suite plus a pass over the ordinary trigger flows, so it ranks last.

**Independent Test**: Run the existing automated test suite and confirm it passes. Then exercise the ordinary flows: visit a flagged site (the trigger fires as before), open a page whose text matches the content keywords (the scan fires as before), and confirm the extension's traffic to the desktop app still goes only over loopback.

**Acceptance Scenarios**:

1. **Given** the website-detection trigger is configured and enabled, **When** the operator visits a flagged site, **Then** the trigger fires with today's delay and consequences.
2. **Given** page-content scanning is configured and enabled, **When** the operator opens a page whose content matches the keyword rules, **Then** the scan reports the match as today, and the page text never leaves the browser.
3. **Given** the extension is running, **When** it communicates with the desktop app, **Then** every request goes over the existing loopback channel only, and no new network permission is required.
4. **Given** the existing automated tests for triggers, scanning, and the loopback server, **When** the suite runs, **Then** they all pass, none deleted or weakened.
5. **Given** the new controls, **When** the new automated tests run, **Then** they cover the eight toggles' defaults and independence, persistence of toggles and the blocked list, add/reject/deduplicate/remove of channels, hiding of blocked content across the five surfaces, blocking of blocked pages and playback, the Hide Shorts surface set, and the three Instagram behaviors.

---

### Edge Cases

- What happens when all eight toggles are off? YouTube and Instagram behave exactly as they did before the feature existed; the Settings sections are simply present with everything off.
- What happens when Hide Home feed is on but Hide Shorts is off? The home feed is hidden in full — its Shorts shelf included, because the shelf lives inside the feed. Shorts surfaces elsewhere (navigation entry, Subscriptions shelves, links, the player) still show, because Hide Shorts alone controls them.
- What happens when a Short is already playing and Hide Shorts arrives mid-session (or is turned on while the browser is open)? The player is hidden once the change reaches the browser; nothing needs reinstalling, and no autoplay loop keeps the Short audible in the background.
- What happens when a blocked channel's Short is opened directly while Hide Shorts is off? It is still blocked by the channel rule — channel blocking works independently of all eight toggles.
- What happens when the operator searches for a blocked channel by its name? The channel's own result row may still appear — only its videos and Shorts, including their thumbnails, are hidden — and opening the row is blocked like the channel page; hiding the row itself is a follow-up.
- What happens when a channel is removed while one of its videos sits open in a blocked state? The page becomes accessible again: revisiting or reloading it opens and plays normally.
- What happens when a channel has no handle (a legacy `/channel/UC…` URL)? It is supported through the URL form and appears in the list with a sensible label.
- What happens when the operator enters something that is not a handle or channel URL — a video URL, a plain word, or an empty box? Nothing is added, and the operator is shown that the entry was invalid.
- What happens when the operator enters a well-formed handle that matches no channel — a typo, or a handle nobody has? The entry is accepted (validity is judged by form, not by whether a channel can be matched at add time): it hides nothing because no content resolves to it, and it is removed like any other entry.
- What happens when the same channel is added by handle and later by URL? The list keeps a single entry; the second submission is recognized as the same channel.
- What happens when the Blocked channels list grows large (hundreds of entries; 500 must stay usable per SC-009)? Enforcement and Settings remain usable; the list scrolls, and no artificial cap is imposed in v1.
- What happens when YouTube or Instagram redesigns their pages (markup changes)? Hiding is best-effort: a renamed surface may reappear until the extension's surface rules are updated, but the extension must degrade gracefully — no crash, no broken page, and the other controls keep working.
- What happens when a toggle flips while its surface is open in the browser? The change applies when it arrives (at most a page refresh); no reinstall or restart of the browser or extension is needed.
- What happens when the desktop app is not running while the operator browses? The last-synced settings keep applying; settings changes wait for the app to come back, exactly like today's website targets.
- What happens in an Incognito window where the extension is not allowed? The controls do not apply there — the same limitation today's extension features have, and one the existing Extension guard already surfaces to the operator.
- What happens on an existing installation after upgrading? The eight toggles appear on and the Blocked channels list starts empty, with no migration step and no change to any existing setting.
- What happens when the operator pauses monitoring (a 5–30 minute pause)? The distraction controls keep applying — they are not triggers, so the pause system does not suspend them.
- What happens on YouTube surfaces other than the eight named ones — channel pages, playlists, comments, search suggestions? They are untouched except where a blocked channel or the Hide Shorts link rule explicitly covers their content.
- What happens when the operator uses the site while signed out, or on a fresh browser profile? The controls apply the same way; they do not depend on the account state.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Desktop Settings MUST expose a YouTube section containing five independent toggles named Hide Home feed, Hide recommended in sidebar, Hide end screen feed, Hide end screen card, and Hide Shorts.
- **FR-002**: Desktop Settings MUST expose an Instagram section containing three independent toggles named Following only, Hide Reels tab, and Hide Explore tab. The Blocked channels list MUST live inside the YouTube section.
- **FR-003**: All eight toggles MUST be enabled by default — on fresh installations, on existing installations after upgrade, and after a full settings reset — and every toggle MUST act independently: enabled hides only its named surface, disabled restores only that surface, and no toggle may change another toggle's surface.
- **FR-004**: Hide Shorts MUST cover all Shorts surfaces: the Shorts tab/sidebar entry; Shorts shelves wherever they appear, including the Home and Subscriptions feeds; links pointing at Shorts content; and the Shorts player, such that opening a Shorts address shows no playable Short.
- **FR-005**: Settings MUST provide a Blocked channels list in which channels can be added by handle or by channel URL and removed, and the list — like the eight toggle states — MUST persist across Siren Guard restarts, browser restarts, and extension restarts/reloads.
- **FR-006**: Channel entries MUST be accepted in handle form and in every YouTube channel URL form; an entry that is not a channel handle or channel URL MUST be rejected without being added and with feedback to the operator; the same channel entered in different forms MUST yield a single list entry. Validity is judged by form: a well-formed handle or channel URL MUST be accepted even when no channel can be matched at add time; such an entry hides nothing until content resolves to it and is removed like any other entry.
- **FR-007**: While a channel is blocked, its videos and Shorts MUST be hidden from YouTube's Home feed, Subscriptions feed, search results, watch-page sidebar recommendations, and end screens/shelves.
- **FR-008**: While a channel is blocked, opening the blocked channel's page or a video/Short belonging to it MUST be blocked with no playback; removing the channel from the list MUST restore access to its pages and content everywhere.
- **FR-009**: With Following only enabled, visiting Instagram's home route MUST open the chronological following feed instead of the algorithmic feed, and while the toggle is on the algorithmic feed MUST NOT be shown on the home route — switching to it with Instagram's own feed switcher leaves the chronological following feed in place; with the toggle disabled, both feeds MUST behave as usual.
- **FR-010**: With Hide Reels tab enabled the Reels navigation button MUST be hidden, and with Hide Explore tab enabled the Explore navigation button MUST be hidden; with each disabled, the matching button MUST show as usual.
- **FR-011**: Toggle and blocked-channel changes MUST reach an already-running browser through the existing settings-sync path, without reinstalling or restarting the browser or the extension; if the desktop app is unreachable, the extension MUST keep enforcing the last settings it received.
- **FR-012**: The controls MUST apply only to the main desktop web sites youtube.com and instagram.com; no other site's behavior, and no other YouTube or Instagram property (music, mobile, Kids/TV, embeds elsewhere, phone apps), may change.
- **FR-013**: Existing website-trigger blocking and page-content scanning behavior MUST be preserved unchanged; the extension's communication with the desktop app MUST remain loopback-only with no new network permissions; and the existing automated tests covering them MUST keep passing, none deleted or weakened.
- **FR-014**: New automated tests MUST cover, at testable module boundaries in the project's existing test style: the eight toggles' defaults and independence; persistence of toggle states and the blocked-channels list; adding by handle and by URL, rejecting invalid entries, accepting well-formed entries that match no channel, deduplicating, and removing channels; hiding of blocked-channel content across the five listed surfaces; blocking of blocked-channel pages and playback; the full Hide Shorts surface set; and the three Instagram behaviors.

### Key Entities

- **Distraction toggle**: One of eight named on/off controls (five in the YouTube section, three in the Instagram section). Independent, enabled by default, persisted, and delivered to the browser through the existing settings sync.
- **Named YouTube surface**: The home feed's recommendations; the watch-page sidebar recommendations; the end-of-video recommendations panel/grid; the overlay cards drawn on the finishing video; and the Shorts surfaces (tab/sidebar entry, shelves, links, player). Each YouTube toggle hides and restores exactly one of these.
- **Named Instagram surface**: The feed that the home route opens (algorithmic vs chronological following), the Reels navigation button, and the Explore navigation button.
- **Blocked channel**: A YouTube channel the operator blocked, identified by the handle or channel URL they entered and resolved to the channel's canonical identity so that every form of the same channel — page links, feed cards, video and Shorts ownership — is recognized as one channel. Persisted and removable.
- **Settings sync**: The existing channel by which the desktop app's settings reach the browser extension over loopback, extended to carry the eight toggle states and the blocked-channels list.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100% of test runs, Settings shows the eight toggles — five under YouTube, three under Instagram — all enabled by default, and flipping any single toggle hides or restores only its own surface.
- **SC-002**: In 100% of test runs with Hide Shorts enabled, no Shorts tab/sidebar entry, no Shorts shelf on Home or Subscriptions (or in search results), no Shorts link, and no playable Shorts player can be found; with Hide Shorts disabled, every Shorts surface returns.
- **SC-003**: For a channel added by handle and for the same channel added by URL, in 100% of test runs its videos and Shorts are hidden across the Home feed, Subscriptions, search results, sidebar recommendations, and end screens/shelves, and opening its page or one of its videos/Shorts is blocked without playback; in 100% of runs after removing the channel, all of its content and pages are accessible again.
- **SC-004**: In 100% of test runs with Following only enabled, visiting Instagram's home route opens the chronological following feed, and with Hide Reels tab / Hide Explore tab enabled the matching navigation button is absent; disabling any of the three restores its own behavior.
- **SC-005**: In 100% of test runs, after a Siren Guard restart, a browser restart, and an extension reload, every toggle state and the blocked-channels list are unchanged and keep being enforced without operator action.
- **SC-006**: 100% of the existing automated tests for website-trigger blocking, page-content scanning, and the loopback settings server pass unchanged — none deleted or weakened — and the extension's communication remains loopback-only with no new network permissions.
- **SC-007**: In 100% of test runs, a toggle or list change made in Settings reaches an already-running browser within the existing settings-sync cadence (about a minute) without reinstalling or restarting the browser or the extension; when the desktop app is unreachable, the last-synced settings keep applying.
- **SC-008**: New automated tests covering the defaults, independence, persistence, blocked-channel add/reject/deduplicate/remove, five-surface hiding, blocked-page behavior, the Hide Shorts surface set, and the Instagram behaviors exist and pass.
- **SC-009**: In 100% of test runs, a Blocked channels list of 500 entries remains fully usable: hiding and blocking enforcement keeps working across every listed surface without user-perceptible delay, and the Settings list scrolls and accepts add/remove without lag.

## Assumptions

Consequences that follow from the task card:

- The controls live in desktop Settings as two new sections — YouTube and Instagram — and the Blocked channels list lives inside the YouTube section, because the card says "YouTube Settings has a Blocked channels list". All enforcement happens inside the browser extension on YouTube and Instagram pages; the desktop app stores the settings and syncs them to the extension. This mirrors the existing split: the app never touches pages directly.
- All eight toggles default to on, and so does their enforcement — a fresh profile with the extension installed gets the full distraction-hiding behavior immediately.
- The card's "hides its named surface when enabled and restores it when disabled" is a strict per-surface rule; nothing beyond the named surfaces changes. YouTube's header, search, watch pages, comments, playlists, and channel pages (other than blocked ones) remain usable, and Instagram pages other than the home route and the two navigation buttons are untouched.
- Channel blocking is independent of all eight toggles: it hides and blocks blocked-channel content even with every toggle off.
- The extension keeps working exactly as today for website triggers and page-content scanning; only additions ride along.

Defaults chosen where the task card is silent. The worker was instructed not to ask questions (`skip`), so these are recorded here for `/speckit.plan` rather than put to the operator:

- **End screen surfaces (the one naming ambiguity worth flagging)**: "Hide end screen feed" hides the recommendations panel/grid shown around and after a video ends; "Hide end screen card" hides the overlay elements drawn on top of the finishing video (next-video thumbnails/cards, subscribe prompts, links). Each toggle covers only its own surface, so the two together can remove the end screen entirely, while either alone leaves the other visible.
- **Blocked-page presentation**: opening a blocked channel page or a blocked video/Short shows a simple blocked state in place of the content and the video never starts playing. The card says "blocked and does not play"; the exact visual (blank page vs a Siren Guard message) is a plan-level choice.
- **Channel identity resolution**: an entry added by handle or channel URL is resolved to the channel's canonical identity, so the same channel entered differently is one entry and every surface (feed cards, search results, sidebar and end-screen recommendations, watch pages, Shorts, the channel page itself) can be attributed to it. Resolution happens in the browser; nothing about the operator's browsing leaves the machine except what already flows over the existing loopback channel, and no new network permissions are added.
- **Site scope**: the desktop web sites youtube.com and instagram.com, browsed in the desktop browsers the extension runs in (Chrome/Brave). music.youtube.com, m.youtube.com, YouTube Kids/TV, YouTube embeds on other sites, and Instagram's phone apps are out of scope. Incognito windows where the extension is not allowed keep today's limitation (and the existing Extension guard already surfaces that state).
- **The eight toggles are plain settings**: no friction gate is needed to turn one off, and monitoring pause does not suspend them. They are not triggers; the pause system, the friction gate, and the trigger toggles keep their existing behavior.
- **Hide Reels tab / Hide Explore tab hide only the navigation buttons**, per the card; they do not block typing a reels or explore address directly. Anything stronger is a follow-up.
- **Existing installations after upgrade** see the eight toggles on with an empty blocked list — new settings keys defaulting requires no migration step — and a full settings reset returns to the same defaults.
- **DOM-based hiding is best-effort**: if YouTube or Instagram renames their markup, a surface may reappear until the extension's surface rules are updated; the extension must degrade gracefully (no crash, other controls unaffected).
- **No cap on the Blocked channels list** in v1; large lists must stay usable.
- **Sync cadence**: changes reach the browser within the existing cadence (about a minute, or the existing push-on-change) without reinstalling anything; at most a page refresh applies them. When the app is unreachable, last-synced settings keep applying, matching today's website-target behavior.
- The card states no priority for the feature; the user-story priorities (P1 to P3) only rank the stories against each other.

Findings from checking the current product, for planning:

- Settings UI: `renderer/settings.html` defines section shells; each section is initialized by a file under `renderer/sections/` and registered in `renderer/settings.js`, reading and writing through `window.dashboard.updateSettings`. The new YouTube and Instagram sections follow this exact pattern, which satisfies the card's constraint that the Settings UI lives under `renderer/sections/`. A `settings:changed` broadcast already flows to the renderer (`settings-preload.js`).
- Settings backend: `store.js` (electron-store) holds defaults plus per-key getters/setters aggregated by `getAllSettings`/`updateSettings`; new keys with defaults require no migration (the same path `flaggedAndroidApps` took). New automated store tests should follow `test/00-store.test.js`.
- App-to-extension delivery: `website-server.js` serves `GET /sites` (website targets plus content rules) on loopback 127.0.0.1; `siren-guard-extension/background.js` polls it every 60 s and pushes a `siren-guard:rules-changed` message to tabs when rules change, which `content.js` already handles. The toggle states and the blocked-channels list can ride this existing sync path, which keeps the loopback-only constraint intact. MV3 service-worker suspension is already handled (alarm plus re-fetch), so re-sync after browser or extension restarts comes free.
- Extension surface work: the manifest runs `content-match.js` + `content.js` on all http/https pages at `document_idle`, top frames only. The YouTube/Instagram hiding and blocking decision logic should be pure modules testable the way `siren-guard-extension/content-match.js` is (via `test/content-match.test.js`), so the new rules get unit tests without a browser; window-level behavior stays thin, as today.
- Existing tests to keep green: `test/00-store.test.js`, `test/website-server.test.js`, `test/website-detection-trigger.test.js`, `test/website-consequence-action.test.js`, `test/website-close-tab.test.js`, `test/content-match.test.js`, `test/hostname-match.test.js`, `test/extension-guard.test.js`. The `/sites` response grows a new section, but must keep serving `targets` and `content` unchanged for those suites.
- Channel identity is available in-browser across the surfaces the card names: feed cards, search results, sidebar and end-screen recommendations, watch pages, Shorts, and channel pages each expose the owning channel's identity in the page the extension already runs in, so blocking can resolve in-browser without new host permissions. How an entered handle or URL resolves to the canonical identity (a one-time lookup versus identity read from feed data) is a plan-level choice, constrained to ordinary page loads plus the existing loopback channel.
- No active `.specs-fire` run exists (`state.yaml` lists no active runs, and all prior intents' work items are completed), so no open card overlaps this feature. The work lands on branch `youtube-instagram-controls` in the worktree `.speckit-worktrees/sirenGuard/youtube-instagram-controls`, created from `master`; this spec lives at `specs/004-youtube-instagram-controls` (sequential numbering; 001–003 exist).
- `.specify/memory/constitution.md` is an unfilled template, so it adds no project principles to this spec.

## Out of Scope

- Hermes project registration or kanban card creation
- Depending on or modifying Unhook
- Changing existing website-trigger blocking or page-content scanning semantics
- Android companion behavior
- music.youtube.com, m.youtube.com, YouTube Kids, YouTube TV, and YouTube embeds on other sites
- Instagram phone apps, and any Meta property other than the instagram.com web app
- Blocking direct address-bar navigation to Instagram's reels or explore routes (the toggles hide the navigation buttons only)
- A master on/off switch for all eight toggles, per-schedule or time-based control, or any second-order settings beyond the eight toggles and the Blocked channels list
- Import/export of the Blocked channels list, and wildcard or pattern-based channel blocking (entries are handles and channel URLs only)
- YouTube or Instagram account features (sign-in state, subscription management, reporting, commenting)
- New network permissions or any non-loopback communication
