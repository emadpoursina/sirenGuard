// Distraction-control decisions for YouTube and Instagram: the toggle
// schema, the route classifiers and (added by the user-story phases) the
// selector table plus the per-surface / per-page decisions.
//
// Shared by the extension (background + content scripts), so it must stay
// dependency-free and work as a plain browser script — the `content-match.js`
// dual-mode pattern (`module.exports` when required, globals when
// script-loaded). It performs no I/O, keeps no timers and never throws:
// `null`/`undefined` inputs yield the neutral decision, so a drifted page
// degrades to "surface not hidden", never a broken page.

// The channel-token primitive lives in channel-rules.js, which the manifest
// and importScripts always load first. Reaching it keeps one implementation
// of every path rule (the renderer loads channel-rules.js as a classic
// script too); in Node the sibling module is required directly.
let channelRulesModule = null;
try {
  if (
    typeof require === 'function' &&
    typeof module !== 'undefined' &&
    module.exports
  ) {
    channelRulesModule = require('./channel-rules');
  }
} catch {
  channelRulesModule = null;
}

function channelTokenFromHref(href) {
  if (channelRulesModule) {
    return channelRulesModule.tokensFromHref(href);
  }
  if (typeof tokensFromHref === 'function') {
    return tokensFromHref(href);
  }
  return null;
}

function channelIndexHas(index, token) {
  if (channelRulesModule) {
    return channelRulesModule.indexHas(index, token);
  }
  if (typeof indexHas === 'function') {
    return indexHas(index, token);
  }
  return false;
}

const DISTRACTION_SITES = {
  youtube: [
    'hideHomeFeed',
    'hideSidebarRecommendations',
    'hideEndScreenFeed',
    'hideEndScreenCard',
    'hideShorts',
  ],
  instagram: ['followingOnly', 'hideReelsTab', 'hideExploreTab'],
};

function defaultDistractionControls() {
  const controls = {};
  for (const site of Object.keys(DISTRACTION_SITES)) {
    controls[site] = {};
    for (const key of DISTRACTION_SITES[site]) {
      controls[site][key] = true;
    }
  }
  return controls;
}

// The full eight keys with real booleans: missing key/site → default true,
// non-boolean → `Boolean()`, unknown keys/sites dropped, `null`/non-object
// → defaults. A half-written or hand-edited payload always reads back whole.
function normalizeDistractionControls(raw) {
  const base = defaultDistractionControls();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const controls = {};
  for (const site of Object.keys(DISTRACTION_SITES)) {
    const siteRaw = raw[site];
    const siteObject = siteRaw && typeof siteRaw === 'object' ? siteRaw : {};
    controls[site] = {};
    for (const key of DISTRACTION_SITES[site]) {
      controls[site][key] =
        key in siteObject ? Boolean(siteObject[key]) : base[site][key];
    }
  }
  return controls;
}

// Exact hostname gate (FR-012): the main site only, after `www.` stripping.
// `music.youtube.com` / `m.youtube.com` / `www.instagram.com` style hosts
// resolve to their own name and never match.
function stripWww(hostname) {
  if (typeof hostname !== 'string') {
    return '';
  }
  return hostname.trim().toLowerCase().replace(/^www\./, '');
}

function isYouTubeHostname(hostname) {
  return stripWww(hostname) === 'youtube.com';
}

function isInstagramHostname(hostname) {
  return stripWww(hostname) === 'instagram.com';
}

// `/` or `` → home; `/watch…` → watch; `/shorts…` → shorts;
// `/@…`, `/channel/…`, `/c/…`, `/user/…` → channel; `/results…` → search;
// everything else → other. Pure path function, never throws.
function classifyYouTubeRoute(pathname) {
  if (typeof pathname !== 'string') {
    return 'other';
  }
  const clean = pathname.split(/[?#]/)[0];
  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) {
    return 'home';
  }
  const head = segments[0];
  if (head === 'watch') {
    return 'watch';
  }
  if (head === 'shorts') {
    return 'shorts';
  }
  if (head === 'results') {
    return 'search';
  }
  if (head.charAt(0) === '@') {
    return 'channel';
  }
  if (head === 'channel' || head === 'c' || head === 'user') {
    return 'channel';
  }
  return 'other';
}

// `/` → home; `/reels…` → reels; `/explore…` → explore; else other.
function classifyInstagramRoute(pathname) {
  if (typeof pathname !== 'string') {
    return 'other';
  }
  const clean = pathname.split(/[?#]/)[0];
  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) {
    return 'home';
  }
  const head = segments[0];
  if (head === 'reels') {
    return 'reels';
  }
  if (head === 'explore') {
    return 'explore';
  }
  return 'other';
}

// The selector table — the only place markup knowledge lives. Ordered
// candidate rows per named surface; a drifted selector hides nothing,
// throws nothing (degradation policy). `surface` names the toggle the row
// serves, `kind` is the descriptor kind the DOM glue extracts. It carries
// the four feed surfaces, the Shorts set, the Instagram nav buttons and
// the per-item rows allowlist attribution runs against.
const SURFACE_SELECTORS = [
  // Home feed: the home browse's rich-grid contents (research §4). The
  // grid's own shelves — including its Shorts shelf — go with the feed.
  {
    selector: 'ytd-rich-grid-renderer #contents',
    surface: 'home-feed',
    kind: 'home-feed',
  },
  {
    selector: 'ytd-browse[page-subtype="home"] ytd-rich-section-renderer',
    surface: 'home-feed',
    kind: 'home-feed',
  },
  // Sidebar recommendations: `#related` and its secondary-results
  // container (research §4).
  { selector: '#related', surface: 'sidebar', kind: 'sidebar' },
  {
    selector: 'ytd-watch-next-secondary-results-renderer',
    surface: 'sidebar',
    kind: 'sidebar',
  },
  // End screen CARD: the overlay container/elements drawn on top of the
  // finishing video (research §5) — kept separate from the feed below.
  { selector: '.ytp-endscreen-content', surface: 'end-screen-card', kind: 'end-screen-card' },
  { selector: '.ytp-ce-element', surface: 'end-screen-card', kind: 'end-screen-card' },
  { selector: '.ytp-endscreen-embeds', surface: 'end-screen-card', kind: 'end-screen-card' },
  // End screen FEED: the end-state recommendations wall shown at video end
  // (research §5) — re-derived against the live end-of-video DOM
  // (2026-12-21): the wall renders as `.ytp-fullscreen-grid` →
  // `.ytp-fullscreen-grid-main-content` → `.ytp-fullscreen-grid-stills-
  // container` → the videowall stills, and the old `ytd-endscreen-renderer`
  // / `ytd-end-screen-element-renderer` rows matched 0 elements. Kept
  // strictly separate from the card rows above (contract §3): none of these
  // selectors may appear in the card set.
  {
    selector: '.ytp-fullscreen-grid',
    surface: 'end-screen-feed',
    kind: 'end-screen-feed',
  },
  {
    selector: '.ytp-fullscreen-grid-stills-container',
    surface: 'end-screen-feed',
    kind: 'end-screen-feed',
  },
  {
    selector: 'a.ytp-suggestion-set.ytp-modern-videowall-still',
    surface: 'end-screen-feed',
    kind: 'end-screen-feed',
  },
  {
    selector: 'ytd-watch-end-screen-renderer',
    surface: 'end-screen-feed',
    kind: 'end-screen-feed',
  },
  // Shorts set (FR-004): the tab/sidebar entry, the shelves wherever they
  // appear, and any anchor pointing at Shorts (research §4). Every row is
  // narrowed to Shorts-only elements, so the decision can safely be
  // "iff hideShorts, any route". Re-derived against live markup
  // (2026-12-21): the guide's Shorts endpoint is an href-LESS anchor
  // (`<a class="yt-simple-endpoint" id="endpoint" role="link"
  // title="Shorts">`), so the `a[href^="/shorts"]` forms below never match
  // the guide/mini-guide entry — the `:has(a[title=…])` rows cover it.
  {
    selector: 'ytd-guide-entry-renderer:has(a[href^="/shorts"])',
    surface: 'shorts',
    kind: 'shorts-nav',
  },
  {
    selector: 'ytd-guide-entry-renderer:has(a[title="Shorts"])',
    surface: 'shorts',
    kind: 'shorts-nav',
  },
  {
    selector: 'ytd-guide-entry-renderer:has(a[aria-label="Shorts"])',
    surface: 'shorts',
    kind: 'shorts-nav',
  },
  {
    selector: 'ytd-mini-guide-entry-renderer:has(a[href^="/shorts"])',
    surface: 'shorts',
    kind: 'shorts-nav',
  },
  {
    selector: 'ytd-mini-guide-entry-renderer:has(a[title="Shorts"])',
    surface: 'shorts',
    kind: 'shorts-nav',
  },
  // Channel-page Shorts tab (re-derived live 2026-12-23): the tab bar
  // renders `<yt-tab-shape ... tab-title="Shorts">` — no anchor/href, so the
  // guide/mini-guide rows above never matched it.
  { selector: 'ytd-mini-guide-entry-renderer:has(a[aria-label="Shorts"])', surface: 'shorts', kind: 'shorts-nav' },
  { selector: 'yt-tab-shape[tab-title="Shorts" i]', surface: 'shorts', kind: 'shorts-nav' },
  { selector: 'tp-yt-paper-tab[tab-title="Shorts" i]', surface: 'shorts', kind: 'shorts-nav' },
  { selector: 'a[href^="/shorts"]', surface: 'shorts', kind: 'shorts-nav' },
  { selector: 'ytd-reel-shelf-renderer', surface: 'shorts', kind: 'shorts-shelf' },
  { selector: 'ytd-rich-shelf-renderer:has(a[href^="/shorts"])', surface: 'shorts', kind: 'shorts-shelf' },
  { selector: 'a[href^="/shorts/"]', surface: 'shorts', kind: 'shorts-link' },
  { selector: 'a[href="/shorts"]', surface: 'shorts', kind: 'shorts-link' },
  // Whole Shorts card wrappers (channel Shorts tab `/@handle/shorts`,
  // search grids and any list): hiding only the inner anchor leaves an
  // empty card slot and its sibling thumbnail/text visible.
  { selector: 'ytd-rich-item-renderer:has(a[href^="/shorts/"])', surface: 'shorts', kind: 'shorts-link' },
  { selector: 'ytd-video-renderer:has(a[href^="/shorts/"])', surface: 'shorts', kind: 'shorts-link' },
  { selector: 'ytd-grid-video-renderer:has(a[href^="/shorts/"])', surface: 'shorts', kind: 'shorts-link' },
  { selector: 'yt-lockup-view-model:has(a[href^="/shorts/"])', surface: 'shorts', kind: 'shorts-link' },
  // The player route (page-level too — decideYouTubePage): reel-video
  // renderers of the /shorts/ route. Re-derived live (2026-12-21): on
  // `/shorts` the visible reel is `ytd-reel-video-renderer` (with
  // `#shorts-player`); `ytd-reel-video-player-renderer`,
  // `ytd-reel-video-player-container` and `ytd-reel-player-overlay-renderer`
  // matched 0 elements and are kept only as drift fallbacks.
  { selector: 'ytd-reel-video-renderer', surface: 'shorts', kind: 'shorts-player' },
  { selector: '#shorts-player', surface: 'shorts', kind: 'shorts-player' },
  { selector: 'ytd-reel-video-player-renderer', surface: 'shorts', kind: 'shorts-player' },
  { selector: 'ytd-reel-video-player-container', surface: 'shorts', kind: 'shorts-player' },
  { selector: 'ytd-reel-player-overlay-renderer', surface: 'shorts', kind: 'shorts-player' },
  // Instagram navigation buttons (FR-010): matched by stable href prefix,
  // so icon/label changes and localization cannot break them. Scoped to
  // navigation first, broad anchor rows as the fallback (research §6).
  {
    selector: 'nav a[href^="/reels"]',
    surface: 'instagram',
    kind: 'instagram-reels-tab',
  },
  {
    selector: '[role="navigation"] a[href^="/reels"]',
    surface: 'instagram',
    kind: 'instagram-reels-tab',
  },
  { selector: 'a[href^="/reels"]', surface: 'instagram', kind: 'instagram-reels-tab' },
  {
    selector: 'nav a[href^="/explore"]',
    surface: 'instagram',
    kind: 'instagram-explore-tab',
  },
  {
    selector: '[role="navigation"] a[href^="/explore"]',
    surface: 'instagram',
    kind: 'instagram-explore-tab',
  },
  { selector: 'a[href^="/explore"]', surface: 'instagram', kind: 'instagram-explore-tab' },
  // Channel attribution rows — ONE card/result at a time, so a single
  // disallowed channel never takes another channel's content with it.
  // The channel's own search result row is included with its exempt kind:
  // it never hides; its page is blocked on open instead (contract §4).
  { selector: 'ytd-rich-item-renderer', surface: 'blocked-item', kind: 'home-item' },
  { selector: 'ytd-video-renderer', surface: 'blocked-item', kind: 'search-video' },
  { selector: 'ytd-channel-renderer', surface: 'blocked-item', kind: 'search-channel-result' },
  { selector: 'ytd-compact-video-renderer', surface: 'blocked-item', kind: 'sidebar-item' },
  { selector: 'ytd-end-screen-element-renderer', surface: 'blocked-item', kind: 'end-screen-item' },
  { selector: '.ytp-ce-element', surface: 'blocked-item', kind: 'end-screen-item' },
  { selector: 'ytd-shelf-item-renderer', surface: 'blocked-item', kind: 'shelf-item' },
  { selector: 'ytd-reel-item-renderer', surface: 'blocked-item', kind: 'shorts-item' },
];

// Per-surface element decision (contract §4). Descriptors are plain
// objects `{ kind, href?, classes?, text? }` — no DOM types here. Each
// decision reads exactly its own toggle, so the eight surfaces are
// independent by construction (FR-003, SC-001). `index` is accepted for
// signature parity with `shouldHideDisallowedItem`; toggle hiding never
// consults it.
function shouldHideForSurface({ descriptor, route, controls, index } = {}) {
  if (!descriptor || typeof descriptor !== 'object') {
    return false;
  }
  const kind = descriptor.kind;
  if (typeof kind !== 'string' || !kind) {
    return false;
  }
  const site =
    controls && typeof controls === 'object' ? controls : {};
  const youtube = site.youtube && typeof site.youtube === 'object' ? site.youtube : {};
  const instagram =
    site.instagram && typeof site.instagram === 'object' ? site.instagram : {};

  switch (kind) {
    case 'home-feed':
      return route === 'home' && youtube.hideHomeFeed === true;
    case 'sidebar':
      return route === 'watch' && youtube.hideSidebarRecommendations === true;
    case 'end-screen-feed':
      return route === 'watch' && youtube.hideEndScreenFeed === true;
    case 'end-screen-card':
      return route === 'watch' && youtube.hideEndScreenCard === true;
    // Shorts surfaces: hidden on ANY route iff hideShorts (contract §4).
    case 'shorts-nav':
    case 'shorts-shelf':
    case 'shorts-link':
    case 'shorts-player':
      return youtube.hideShorts === true;
    // Instagram navigation buttons: hidden on any route iff their own
    // toggle; direct address navigation is untouched (FR-010).
    case 'instagram-reels-tab':
      return instagram.hideReelsTab === true;
    case 'instagram-explore-tab':
      return instagram.hideExploreTab === true;
    default:
      return false;
  }
}

// Where per-item allowlist attribution applies (contract §4). These are
// ITEM rows: container rows (home-feed, sidebar, end-screen-*) stay
// toggle-only, because hiding a whole container on one disallowed card
// would hide an allowed channel's content too. `search-channel-result` is
// deliberately absent — the channel's own search result row never hides;
// its page is blocked on open instead (the spec's search edge case).
const DISALLOWED_ITEM_KINDS = [
  'home-item',
  'search-video',
  'sidebar-item',
  'end-screen-item',
  'shelf-item',
  'shorts-item',
];

function descriptorChannelTokens(descriptor) {
  const tokens = [];
  if (!descriptor || typeof descriptor !== 'object') {
    return tokens;
  }
  const add = (value) => {
    const token = channelTokenFromHref(value);
    if (token && tokens.indexOf(token) === -1) {
      tokens.push(token);
    }
  };
  add(descriptor.href);
  add(descriptor.channelHref);
  if (Array.isArray(descriptor.hrefs)) {
    for (const value of descriptor.hrefs) {
      add(value);
    }
  }
  return tokens;
}

function hasChannelIndex(index) {
  return Boolean(
    index &&
      index.tokens &&
      typeof index.tokens.has === 'function'
  );
}

// Disallowed-content decision (contract §4): every channel is disallowed
// unless it is in the allowlist index, so hide iff the descriptor exposes
// channel token(s) and none of them is allowed — independent of all eight
// toggles. A channel on the blocklist is hidden even when it is also on the
// allowlist (the blocklist wins). Applies to item rows across home, search,
// watch (sidebar + end screens) and shelves on any route. An unattributable
// item (no channel token) stays visible, and a missing index (never synced)
// enforces nothing — both degradation rules keep markup drift from breaking
// the page.
function shouldHideDisallowedItem({ descriptor, index, blockedIndex } = {}) {
  if (!descriptor || typeof descriptor !== 'object') {
    return false;
  }
  const kind = descriptor.kind;
  if (typeof kind !== 'string' || DISALLOWED_ITEM_KINDS.indexOf(kind) === -1) {
    return false;
  }
  const allowReady = hasChannelIndex(index);
  const blockReady = hasChannelIndex(blockedIndex);
  if (!allowReady && !blockReady) {
    return false;
  }
  const tokens = descriptorChannelTokens(descriptor);
  if (tokens.length === 0) {
    return false;
  }
  if (
    blockReady &&
    tokens.some((token) => channelIndexHas(blockedIndex, token))
  ) {
    return true;
  }
  if (!allowReady) {
    return false;
  }
  for (const token of tokens) {
    if (channelIndexHas(index, token)) {
      return false;
    }
  }
  return true;
}

// Which page sources may identify THIS page's owner (contract §5): the
// route's own path — channel routes only, because `/watch?v=` and
// `/shorts/<id>` are not channel forms — the owner bylines the DOM glue
// found (already scoped to the route by its selector rows), and the
// canonical link for channel/shorts routes. A canonical `/shorts/<id>`
// tokenizes to nothing, so a blocked Short's owner token must come from the
// rendered reel DOM (T053). Non-channel hrefs are dropped, duplicates
// collapse, order is preserved. Pure: no DOM, no I/O, never throws.
function derivePageOwnerTokens(options) {
  const { route, pathname, ownerHrefs, canonicalHref } = options || {};
  const currentRoute = typeof route === 'string' ? route : '';
  const tokens = [];
  const add = (value) => {
    const token = channelTokenFromHref(value);
    if (token && tokens.indexOf(token) === -1) {
      tokens.push(token);
    }
  };
  if (currentRoute === 'channel') {
    add(pathname);
  }
  if (Array.isArray(ownerHrefs)) {
    for (const href of ownerHrefs) {
      add(href);
    }
  }
  if (currentRoute === 'channel' || currentRoute === 'shorts') {
    add(canonicalHref);
  }
  return tokens;
}

// Page-level decision (contract §5). The channel branches run first
// because channel blocking is toggle-independent: a blocked channel wins
// even when it is also on the allowlist, and any route owner token(s) not
// on the allowlist are blocked too — even with every toggle off. No
// attributed token (drifted markup) or a missing index (never synced) stays
// neutral.
function decideYouTubePage({ route, tokens, controls, index, blockedIndex } = {}) {
  const currentRoute = typeof route === 'string' ? route : '';
  const list =
    typeof tokens === 'string'
      ? [tokens]
      : Array.isArray(tokens)
        ? tokens.filter((token) => typeof token === 'string' && token)
        : [];
  const blockableRoute =
    currentRoute === 'channel' ||
    currentRoute === 'watch' ||
    currentRoute === 'shorts';

  const blockIndexReady = hasChannelIndex(blockedIndex);
  const blocked =
    blockIndexReady &&
    list.some((token) => channelIndexHas(blockedIndex, token));
  if (blocked && blockableRoute) {
    return { action: 'blocked-page', reason: 'blocked-channel' };
  }

  const indexReady = hasChannelIndex(index);
  const allowed =
    indexReady && list.some((token) => channelIndexHas(index, token));
  const disallowed = indexReady && list.length > 0 && !allowed;
  if (disallowed && blockableRoute) {
    return { action: 'blocked-page', reason: 'disallowed-channel' };
  }

  if (currentRoute === 'shorts') {
    const site =
      controls && typeof controls === 'object' ? controls : {};
    const youtube =
      site.youtube && typeof site.youtube === 'object' ? site.youtube : {};
    if (youtube.hideShorts === true) {
      return { action: 'no-shorts-player', reason: 'hide-shorts' };
    }
  }
  return { action: 'none', reason: null };
}

// The target for the Explore redirect (Instagram blockers). Kept exported so
// the DOM glue never hardcodes the destination itself.
const INSTAGRAM_EXPLORE_REDIRECT_URL =
  'https://www.instagram.com/?variant=following';

// Instagram page-level decision (contract §5). `switcherState` is accepted
// for the DOM glue's re-assertion loop: while Following only is on, every
// pass — including one that just saw Instagram's switcher show the
// algorithmic feed — returns `force-following` (FR-009). With Hide Explore
// tab on, the explore route redirects to the following feed home URL.
function decideInstagramPage({ route, controls, switcherState } = {}) {
  const currentRoute = typeof route === 'string' ? route : '';
  const site = controls && typeof controls === 'object' ? controls : {};
  const instagram =
    site.instagram && typeof site.instagram === 'object' ? site.instagram : {};
  if (currentRoute === 'home' && instagram.followingOnly === true) {
    return { action: 'force-following', reason: 'following-only' };
  }
  if (currentRoute === 'explore' && instagram.hideExploreTab === true) {
    return {
      action: 'redirect-following',
      reason: 'hide-explore-tab',
      url: INSTAGRAM_EXPLORE_REDIRECT_URL,
    };
  }
  return { action: 'none', reason: null };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DISTRACTION_SITES,
    defaultDistractionControls,
    normalizeDistractionControls,
    stripWww,
    isYouTubeHostname,
    isInstagramHostname,
    classifyYouTubeRoute,
    classifyInstagramRoute,
    SURFACE_SELECTORS,
    shouldHideForSurface,
    shouldHideDisallowedItem,
    DISALLOWED_ITEM_KINDS,
    derivePageOwnerTokens,
    decideYouTubePage,
    INSTAGRAM_EXPLORE_REDIRECT_URL,
    decideInstagramPage,
  };
}
