import { test, expect } from 'bun:test';
import {
  defaultDistractionControls,
  normalizeDistractionControls,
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
  decideInstagramPage,
} from '../siren-guard-extension/distraction-rules.js';
import {
  buildChannelIndex,
  defaultAllowedChannels,
} from '../siren-guard-extension/channel-rules.js';

// Contracts: contracts/distraction-rules.md §1–§4 (FR-001–FR-003, FR-012,
// SC-001, SC-004).

const YOUTUBE_KEYS = [
  'hideHomeFeed',
  'hideSidebarRecommendations',
  'hideEndScreenFeed',
  'hideEndScreenCard',
  'hideShorts',
];
const INSTAGRAM_KEYS = ['followingOnly', 'hideReelsTab', 'hideExploreTab'];

function controls(overrides = {}) {
  const base = defaultDistractionControls();
  return {
    youtube: { ...base.youtube, ...(overrides.youtube || {}) },
    instagram: { ...base.instagram, ...(overrides.instagram || {}) },
  };
}

test('defaultDistractionControls returns the eight keys, all true', () => {
  const defaults = defaultDistractionControls();
  expect(Object.keys(defaults).sort()).toEqual(['instagram', 'youtube']);
  expect(Object.keys(defaults.youtube).sort()).toEqual(
    [...YOUTUBE_KEYS].sort()
  );
  expect(Object.keys(defaults.instagram).sort()).toEqual(
    [...INSTAGRAM_KEYS].sort()
  );
  for (const key of YOUTUBE_KEYS) {
    expect(defaults.youtube[key]).toBe(true);
  }
  for (const key of INSTAGRAM_KEYS) {
    expect(defaults.instagram[key]).toBe(true);
  }
});

test('normalizeDistractionControls: null/non-object/missing site read back as defaults', () => {
  const defaults = defaultDistractionControls();
  expect(normalizeDistractionControls(null)).toEqual(defaults);
  expect(normalizeDistractionControls(undefined)).toEqual(defaults);
  expect(normalizeDistractionControls('nope')).toEqual(defaults);
  expect(normalizeDistractionControls(42)).toEqual(defaults);
  expect(normalizeDistractionControls({})).toEqual(defaults);
  expect(normalizeDistractionControls({ facebook: { hideHomeFeed: false } })).toEqual(
    defaults
  );
});

test('normalizeDistractionControls: missing key falls back to the default (true)', () => {
  const result = normalizeDistractionControls({ youtube: { hideShorts: false } });
  expect(result.youtube.hideShorts).toBe(false);
  for (const key of YOUTUBE_KEYS.filter((k) => k !== 'hideShorts')) {
    expect(result.youtube[key]).toBe(true);
  }
  expect(result.instagram).toEqual(defaultDistractionControls().instagram);
});

test('normalizeDistractionControls: non-boolean values coerce with Boolean()', () => {
  expect(
    normalizeDistractionControls({ youtube: { hideShorts: 0 } }).youtube
      .hideShorts
  ).toBe(false);
  expect(
    normalizeDistractionControls({ youtube: { hideShorts: 1 } }).youtube
      .hideShorts
  ).toBe(true);
  expect(
    normalizeDistractionControls({ youtube: { hideShorts: 'yes' } }).youtube
      .hideShorts
  ).toBe(true);
  expect(
    normalizeDistractionControls({ instagram: { hideReelsTab: '' } }).instagram
      .hideReelsTab
  ).toBe(false);
});

test('normalizeDistractionControls: unknown keys and sites are dropped', () => {
  const result = normalizeDistractionControls({
    youtube: { hideShorts: false, bogusKey: false },
    bogusSite: { hideHomeFeed: false },
  });
  expect(result.youtube.bogusKey).toBeUndefined();
  expect(result.bogusSite).toBeUndefined();
  expect(Object.keys(result.youtube).length).toBe(5);
  expect(Object.keys(result.instagram).length).toBe(3);
});

test('classifyYouTubeRoute follows the contract path table', () => {
  expect(classifyYouTubeRoute('/')).toBe('home');
  expect(classifyYouTubeRoute('')).toBe('home');
  expect(classifyYouTubeRoute('/watch')).toBe('watch');
  expect(classifyYouTubeRoute('/watch?v=abc123')).toBe('watch');
  expect(classifyYouTubeRoute('/shorts')).toBe('shorts');
  expect(classifyYouTubeRoute('/shorts/abc123')).toBe('shorts');
  expect(classifyYouTubeRoute('/@somehandle')).toBe('channel');
  expect(classifyYouTubeRoute('/channel/UCabcdefghijklmnopqrstuv')).toBe(
    'channel'
  );
  expect(classifyYouTubeRoute('/c/legacyname')).toBe('channel');
  expect(classifyYouTubeRoute('/user/legacyname')).toBe('channel');
  expect(classifyYouTubeRoute('/results')).toBe('search');
  expect(classifyYouTubeRoute('/results?search_query=cats')).toBe('search');
  expect(classifyYouTubeRoute('/feed/subscriptions')).toBe('other');
  expect(classifyYouTubeRoute('/watching')).toBe('other');
  expect(classifyYouTubeRoute(null)).toBe('other');
  expect(classifyYouTubeRoute(undefined)).toBe('other');
  expect(classifyYouTubeRoute(123)).toBe('other');
});

test('classifyInstagramRoute follows the contract path table', () => {
  expect(classifyInstagramRoute('/')).toBe('home');
  expect(classifyInstagramRoute('')).toBe('home');
  expect(classifyInstagramRoute('/reels')).toBe('reels');
  expect(classifyInstagramRoute('/reels/')).toBe('reels');
  expect(classifyInstagramRoute('/explore')).toBe('explore');
  expect(classifyInstagramRoute('/explore/tags/cats')).toBe('explore');
  expect(classifyInstagramRoute('/p/abc')).toBe('other');
  expect(classifyInstagramRoute(null)).toBe('other');
});

test('scope gates: only the main sites match (FR-012)', () => {
  expect(isYouTubeHostname('youtube.com')).toBe(true);
  expect(isYouTubeHostname('www.youtube.com')).toBe(true);
  expect(isYouTubeHostname('YOUTUBE.COM')).toBe(true);
  expect(isYouTubeHostname('music.youtube.com')).toBe(false);
  expect(isYouTubeHostname('m.youtube.com')).toBe(false);
  expect(isYouTubeHostname('kids.youtube.com')).toBe(false);
  expect(isYouTubeHostname('example.com')).toBe(false);
  expect(isYouTubeHostname('')).toBe(false);
  expect(isYouTubeHostname(null)).toBe(false);

  expect(isInstagramHostname('instagram.com')).toBe(true);
  expect(isInstagramHostname('www.instagram.com')).toBe(true);
  expect(isInstagramHostname('m.instagram.com')).toBe(false);
  expect(isInstagramHostname('instagr.am')).toBe(false);
  expect(isInstagramHostname(null)).toBe(false);
});

test('SC-001: each feed surface hides with ONLY its own toggle on, on its own route', () => {
  // Home feed: own toggle on, route home.
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'home-feed' },
      route: 'home',
      controls: controls({ youtube: { hideHomeFeed: true } }),
    })
  ).toBe(true);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'home-feed' },
      route: 'watch',
      controls: controls({ youtube: { hideHomeFeed: true } }),
    })
  ).toBe(false);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'home-feed' },
      route: 'home',
      controls: controls({ youtube: { hideHomeFeed: false } }),
    })
  ).toBe(false);

  // Sidebar recommendations: own toggle on, route watch.
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'sidebar' },
      route: 'watch',
      controls: controls({ youtube: { hideSidebarRecommendations: true } }),
    })
  ).toBe(true);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'sidebar' },
      route: 'home',
      controls: controls({ youtube: { hideSidebarRecommendations: true } }),
    })
  ).toBe(false);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'sidebar' },
      route: 'watch',
      controls: controls({ youtube: { hideSidebarRecommendations: false } }),
    })
  ).toBe(false);

  // End screen feed: own toggle on, route watch.
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'end-screen-feed' },
      route: 'watch',
      controls: controls({ youtube: { hideEndScreenFeed: true } }),
    })
  ).toBe(true);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'end-screen-feed' },
      route: 'home',
      controls: controls({ youtube: { hideEndScreenFeed: true } }),
    })
  ).toBe(false);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'end-screen-feed' },
      route: 'watch',
      controls: controls({ youtube: { hideEndScreenFeed: false } }),
    })
  ).toBe(false);

  // End screen card: own toggle on, route watch — and independent of the
  // end-screen FEED toggle (the two surfaces stay separate).
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'end-screen-card' },
      route: 'watch',
      controls: controls({ youtube: { hideEndScreenCard: true } }),
    })
  ).toBe(true);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'end-screen-card' },
      route: 'watch',
      controls: controls({
        youtube: { hideEndScreenCard: false, hideEndScreenFeed: true },
      }),
    })
  ).toBe(false);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'end-screen-feed' },
      route: 'watch',
      controls: controls({
        youtube: { hideEndScreenFeed: false, hideEndScreenCard: true },
      }),
    })
  ).toBe(false);
});

test('shouldHideForSurface degrades to the neutral decision on bad input', () => {
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'home-feed' },
      route: 'home',
      controls: null,
    })
  ).toBe(false);
  expect(
    shouldHideForSurface({
      descriptor: null,
      route: 'home',
      controls: controls(),
    })
  ).toBe(false);
  expect(shouldHideForSurface()).toBe(false);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'unknown-surface' },
      route: 'home',
      controls: controls(),
    })
  ).toBe(false);
});

test('the selector table exposes the four feed surfaces as separate row sets', () => {
  expect(Array.isArray(SURFACE_SELECTORS)).toBe(true);
  expect(SURFACE_SELECTORS.length).toBeGreaterThan(0);
  for (const row of SURFACE_SELECTORS) {
    expect(typeof row.selector).toBe('string');
    expect(typeof row.surface).toBe('string');
    expect(typeof row.kind).toBe('string');
    expect(row.selector.length).toBeGreaterThan(0);
  }
  const kinds = new Set(SURFACE_SELECTORS.map((row) => row.kind));
  for (const kind of ['home-feed', 'sidebar', 'end-screen-feed', 'end-screen-card']) {
    expect(kinds.has(kind)).toBe(true);
  }
  // The two end-screen surfaces must have their own rows (research §5).
  const feedRows = SURFACE_SELECTORS.filter((r) => r.kind === 'end-screen-feed');
  const cardRows = SURFACE_SELECTORS.filter((r) => r.kind === 'end-screen-card');
  expect(feedRows.length).toBeGreaterThan(0);
  expect(cardRows.length).toBeGreaterThan(0);
  expect(feedRows.map((r) => r.selector)).not.toEqual(
    cardRows.map((r) => r.selector)
  );
  // Card rows target the on-video overlay elements (research §5).
  expect(cardRows.some((r) => r.selector.includes('ytp-'))).toBe(true);
});

// --- User story 2: the full Hide Shorts set (SC-002, FR-004) ---

function shortsControls(hideShorts) {
  return controls({
    youtube: {
      hideHomeFeed: false,
      hideSidebarRecommendations: false,
      hideEndScreenFeed: false,
      hideEndScreenCard: false,
      hideShorts,
    },
  });
}

function feedTogglesOnly() {
  return controls({
    youtube: {
      hideHomeFeed: true,
      hideSidebarRecommendations: true,
      hideEndScreenFeed: true,
      hideEndScreenCard: true,
      hideShorts: false,
    },
  });
}

test('SC-002: a Shorts nav row hides iff hideShorts, on any route', () => {
  for (const route of ['home', 'watch', 'shorts', 'channel', 'search', 'other']) {
    expect(
      shouldHideForSurface({
        descriptor: { kind: 'shorts-nav', href: '/shorts' },
        route,
        controls: shortsControls(true),
      })
    ).toBe(true);
    expect(
      shouldHideForSurface({
        descriptor: { kind: 'shorts-nav', href: '/shorts' },
        route,
        controls: shortsControls(false),
      })
    ).toBe(false);
  }
});

test('SC-002: a Home shelf row with hideHomeFeed OFF hides iff hideShorts', () => {
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-shelf', href: '/shorts' },
      route: 'home',
      controls: shortsControls(true),
    })
  ).toBe(true);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-shelf', href: '/shorts' },
      route: 'home',
      controls: shortsControls(false),
    })
  ).toBe(false);
});

test('SC-002: a Shorts shelf on Subscriptions (route other) hides iff hideShorts', () => {
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-shelf', href: '/shorts' },
      route: 'other',
      controls: shortsControls(true),
    })
  ).toBe(true);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-shelf', href: '/shorts' },
      route: 'other',
      controls: shortsControls(false),
    })
  ).toBe(false);
});

test('SC-002: a link row pointing at /shorts/ hides iff hideShorts', () => {
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-link', href: 'https://www.youtube.com/shorts/abc123' },
      route: 'search',
      controls: shortsControls(true),
    })
  ).toBe(true);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-link', href: 'https://www.youtube.com/shorts/abc123' },
      route: 'search',
      controls: shortsControls(false),
    })
  ).toBe(false);
});

test('SC-002: Shorts rows are independent of the four feed toggles', () => {
  // All four feed toggles ON, hideShorts OFF → no Shorts row hides.
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-shelf' },
      route: 'home',
      controls: feedTogglesOnly(),
    })
  ).toBe(false);
  // All four feed toggles OFF, hideShorts ON → every Shorts row hides.
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-shelf' },
      route: 'home',
      controls: shortsControls(true),
    })
  ).toBe(true);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'shorts-nav' },
      route: 'home',
      controls: shortsControls(true),
    })
  ).toBe(true);
  // ...and the feed rows stay visible with hideShorts ON but their own off.
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'home-feed' },
      route: 'home',
      controls: shortsControls(true),
    })
  ).toBe(false);
});

test('the selector table carries the Shorts rows (nav, shelf, link, player)', () => {
  const kinds = new Set(SURFACE_SELECTORS.map((row) => row.kind));
  for (const kind of ['shorts-nav', 'shorts-shelf', 'shorts-link']) {
    expect(kinds.has(kind)).toBe(true);
  }
  // Guide/mini-guide entries point at /shorts; link rows target anchors.
  expect(
    SURFACE_SELECTORS.some(
      (row) => row.kind === 'shorts-nav' && row.selector.includes('shorts')
    )
  ).toBe(true);
  expect(
    SURFACE_SELECTORS.some(
      (row) => row.kind === 'shorts-link' && row.selector.includes('shorts/')
    )
  ).toBe(true);
});

test('decideYouTubePage: a Shorts address with hideShorts on shows no player', () => {
  expect(
    decideYouTubePage({
      route: 'shorts',
      tokens: [],
      controls: shortsControls(true),
      index: null,
    }).action
  ).toBe('no-shorts-player');
  expect(
    decideYouTubePage({
      route: 'shorts',
      tokens: [],
      controls: shortsControls(false),
      index: null,
    }).action
  ).toBe('none');
});

test('decideYouTubePage: the Shorts branch only fires on the shorts route', () => {
  for (const route of ['home', 'watch', 'channel', 'search', 'other']) {
    expect(
      decideYouTubePage({
        route,
        tokens: [],
        controls: shortsControls(true),
        index: null,
      }).action
    ).toBe('none');
  }
  // Neutral inputs degrade to the neutral decision (contract §6.2).
  expect(
    decideYouTubePage({ route: 'shorts', controls: null, index: null }).action
  ).toBe('none');
  expect(decideYouTubePage().action).toBe('none');
});

// --- User story 3: allowlist hiding and page decisions (SC-003) ---

const ALLOWED = '@allowedchannel';
const ALLOWED_UC = 'UC:UCallowedchannel012345';
const DISALLOWED = '@blockedchannel';
const DISALLOWED_UC = 'UC:UCblockedchannel012345';
const allowedIndex = () =>
  buildChannelIndex([
    { id: ALLOWED, label: ALLOWED, aliases: [ALLOWED_UC] },
  ]);

function allTogglesOff() {
  return controls({
    youtube: {
      hideHomeFeed: false,
      hideSidebarRecommendations: false,
      hideEndScreenFeed: false,
      hideEndScreenCard: false,
      hideShorts: false,
    },
    instagram: { followingOnly: false, hideReelsTab: false, hideExploreTab: false },
  });
}

test('shouldHideDisallowedItem: a channel not on the allowlist is hidden', () => {
  const descriptor = {
    kind: 'home-item',
    href: `https://www.youtube.com/${DISALLOWED}`,
    hrefs: [`https://www.youtube.com/${DISALLOWED}`, '/watch?v=abc'],
  };
  expect(shouldHideDisallowedItem({ descriptor, index: allowedIndex() })).toBe(
    true
  );
  expect(
    shouldHideDisallowedItem({
      descriptor: { kind: 'home-item', href: `https://www.youtube.com/${ALLOWED}` },
      index: allowedIndex(),
    })
  ).toBe(false);
  // Toggle state is irrelevant — channel allowlisting is toggle-independent.
  expect(
    shouldHideDisallowedItem({
      descriptor,
      index: allowedIndex(),
      controls: allTogglesOff(),
    })
  ).toBe(true);
});

test('shouldHideDisallowedItem: the seeded allowlist lets its channels through and hides others', () => {
  const index = buildChannelIndex(defaultAllowedChannels());
  for (const handle of ['@fireship', '@jadimirmirani', '@networkchuck']) {
    expect(
      shouldHideDisallowedItem({
        descriptor: {
          kind: 'home-item',
          href: `https://www.youtube.com/${handle}`,
        },
        index,
      }),
      `${handle} is allowed by default`
    ).toBe(false);
  }
  expect(
    shouldHideDisallowedItem({
      descriptor: { kind: 'home-item', href: 'https://www.youtube.com/@someoneelse' },
      index,
    })
  ).toBe(true);
});

test('shouldHideDisallowedItem: the channel-id alias form attributes too', () => {
  expect(
    shouldHideDisallowedItem({
      descriptor: {
        kind: 'sidebar-item',
        href: `https://www.youtube.com/channel/${ALLOWED_UC.slice(3)}`,
      },
      index: allowedIndex(),
    })
  ).toBe(false);
  expect(
    shouldHideDisallowedItem({
      descriptor: {
        kind: 'sidebar-item',
        href: `https://www.youtube.com/channel/${DISALLOWED_UC.slice(3)}`,
      },
      index: allowedIndex(),
    })
  ).toBe(true);
});

test('SC-003: disallowed items hide on home, search, watch sidebar/end screen and shelves', () => {
  const index = allowedIndex();
  const href = `https://www.youtube.com/${DISALLOWED}`;
  const allowedHref = `https://www.youtube.com/${ALLOWED}`;
  const surfaces = [
    { kind: 'home-item', route: 'home' },
    { kind: 'search-video', route: 'search' },
    { kind: 'sidebar-item', route: 'watch' },
    { kind: 'end-screen-item', route: 'watch' },
    { kind: 'shelf-item', route: 'other' },
    { kind: 'shorts-item', route: 'shorts' },
  ];
  for (const surface of surfaces) {
    expect(
      shouldHideDisallowedItem({
        descriptor: { kind: surface.kind, href },
        index,
      }),
      `${surface.kind} should hide a disallowed item`
    ).toBe(true);
    expect(
      shouldHideDisallowedItem({
        descriptor: { kind: surface.kind, href: allowedHref },
        index,
      }),
      `${surface.kind} should keep an allowed item`
    ).toBe(false);
  }
});

test('SC-003 search edge case: the channel own result row never hides', () => {
  expect(
    shouldHideDisallowedItem({
      descriptor: {
        kind: 'search-channel-result',
        href: `https://www.youtube.com/${DISALLOWED}`,
      },
      index: allowedIndex(),
    })
  ).toBe(false);
  // ...while a video result for the same disallowed channel does hide.
  expect(
    shouldHideDisallowedItem({
      descriptor: {
        kind: 'search-video',
        href: `https://www.youtube.com/${DISALLOWED}`,
      },
      index: allowedIndex(),
    })
  ).toBe(true);
});

test('shouldHideDisallowedItem degrades to false on bad input', () => {
  expect(shouldHideDisallowedItem()).toBe(false);
  expect(
    shouldHideDisallowedItem({ descriptor: null, index: allowedIndex() })
  ).toBe(false);
  // Never synced: missing index enforces nothing.
  expect(
    shouldHideDisallowedItem({
      descriptor: { kind: 'home-item', href: `https://www.youtube.com/${DISALLOWED}` },
      index: null,
    })
  ).toBe(false);
  // Unattributable items (no channel token) stay visible.
  expect(
    shouldHideDisallowedItem({
      descriptor: { kind: 'home-item', href: '/watch?v=abc' },
      index: allowedIndex(),
    })
  ).toBe(false);
});

test('decideYouTubePage: a disallowed channel route opens blocked, with every toggle off', () => {
  expect(
    decideYouTubePage({
      route: 'channel',
      tokens: ['@blockedchannel'],
      controls: allTogglesOff(),
      index: allowedIndex(),
    })
  ).toEqual({ action: 'blocked-page', reason: 'disallowed-channel' });
  expect(
    decideYouTubePage({
      route: 'channel',
      tokens: ['@allowedchannel'],
      controls: allTogglesOff(),
      index: allowedIndex(),
    }).action
  ).toBe('none');
  expect(
    decideYouTubePage({
      route: 'channel',
      tokens: [],
      controls: allTogglesOff(),
      index: allowedIndex(),
    }).action
  ).toBe('none');
  // An explicit empty allowlist disallows every attributed channel.
  expect(
    decideYouTubePage({
      route: 'channel',
      tokens: ['@allowedchannel'],
      controls: allTogglesOff(),
      index: buildChannelIndex([]),
    }).action
  ).toBe('blocked-page');
});

test('decideYouTubePage: a disallowed owner blocks the watch route with no playback', () => {
  expect(
    decideYouTubePage({
      route: 'watch',
      tokens: [DISALLOWED_UC],
      controls: allTogglesOff(),
      index: allowedIndex(),
    }).action
  ).toBe('blocked-page');
  expect(
    decideYouTubePage({
      route: 'watch',
      tokens: [DISALLOWED],
      controls: allTogglesOff(),
      index: allowedIndex(),
    }).action
  ).toBe('blocked-page');
  // The alias token counts as the allowed owner.
  expect(
    decideYouTubePage({
      route: 'watch',
      tokens: [ALLOWED_UC],
      controls: allTogglesOff(),
      index: allowedIndex(),
    }).action
  ).toBe('none');
  expect(
    decideYouTubePage({
      route: 'watch',
      tokens: [ALLOWED],
      controls: allTogglesOff(),
      index: allowedIndex(),
    }).action
  ).toBe('none');
});

test('decideYouTubePage: disallowed Shorts are blocked even with every toggle off', () => {
  expect(
    decideYouTubePage({
      route: 'shorts',
      tokens: ['@blockedchannel'],
      controls: allTogglesOff(),
      index: allowedIndex(),
    }).action
  ).toBe('blocked-page');
  // Disallowed wins over hideShorts when both apply.
  expect(
    decideYouTubePage({
      route: 'shorts',
      tokens: ['@blockedchannel'],
      controls: controls(),
      index: allowedIndex(),
    }).action
  ).toBe('blocked-page');
  expect(
    decideYouTubePage({
      route: 'shorts',
      tokens: ['@allowedchannel'],
      controls: allTogglesOff(),
      index: allowedIndex(),
    }).action
  ).toBe('none');
});

test('decideYouTubePage: other routes and a missing index stay neutral', () => {
  for (const route of ['home', 'search', 'other']) {
    expect(
      decideYouTubePage({
        route,
        tokens: ['@blockedchannel'],
        controls: allTogglesOff(),
        index: allowedIndex(),
      }).action
    ).toBe('none');
  }
  // Never synced: the extension enforces nothing.
  expect(
    decideYouTubePage({
      route: 'channel',
      tokens: ['@blockedchannel'],
      controls: allTogglesOff(),
      index: null,
    }).action
  ).toBe('none');
});

// --- User story 4: Instagram (SC-004, FR-009, FR-010) ---

function instagramControls(followingOnly, hideReelsTab, hideExploreTab) {
  return controls({
    youtube: {
      hideHomeFeed: false,
      hideSidebarRecommendations: false,
      hideEndScreenFeed: false,
      hideEndScreenCard: false,
      hideShorts: false,
    },
    instagram: { followingOnly, hideReelsTab, hideExploreTab },
  });
}

test('decideInstagramPage: home + Following only forces the following feed', () => {
  expect(
    decideInstagramPage({
      route: 'home',
      controls: instagramControls(true, false, false),
      switcherState: { algorithmicShown: false },
    }).action
  ).toBe('force-following');
  // Re-assert while the algorithmic feed tries to show itself.
  expect(
    decideInstagramPage({
      route: 'home',
      controls: instagramControls(true, false, false),
      switcherState: { algorithmicShown: true },
    }).action
  ).toBe('force-following');
});

test('decideInstagramPage: with Following only off, both feeds behave as usual', () => {
  expect(
    decideInstagramPage({
      route: 'home',
      controls: instagramControls(false, false, false),
      switcherState: { algorithmicShown: true },
    }).action
  ).toBe('none');
  expect(
    decideInstagramPage({
      route: 'home',
      controls: null,
      switcherState: null,
    }).action
  ).toBe('none');
  expect(decideInstagramPage().action).toBe('none');
});

test('decideInstagramPage: the decision only fires on the home route', () => {
  for (const route of ['reels', 'explore', 'other']) {
    expect(
      decideInstagramPage({
        route,
        controls: instagramControls(true, false, false),
        switcherState: null,
      }).action
    ).toBe('none');
  }
});

test('SC-004: Reels/Explore nav rows hide iff their own toggle, on any route', () => {
  for (const route of ['home', 'reels', 'explore', 'other']) {
    expect(
      shouldHideForSurface({
        descriptor: { kind: 'instagram-reels-tab', href: '/reels' },
        route,
        controls: instagramControls(false, true, false),
      })
    ).toBe(true);
    expect(
      shouldHideForSurface({
        descriptor: { kind: 'instagram-reels-tab', href: '/reels' },
        route,
        controls: instagramControls(false, false, false),
      })
    ).toBe(false);
    expect(
      shouldHideForSurface({
        descriptor: { kind: 'instagram-explore-tab', href: '/explore' },
        route,
        controls: instagramControls(false, false, true),
      })
    ).toBe(true);
    expect(
      shouldHideForSurface({
        descriptor: { kind: 'instagram-explore-tab', href: '/explore' },
        route,
        controls: instagramControls(false, false, false),
      })
    ).toBe(false);
  }
  // Each button is independent of the other toggle and of Following only.
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'instagram-reels-tab' },
      route: 'home',
      controls: instagramControls(true, false, true),
    })
  ).toBe(false);
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'instagram-explore-tab' },
      route: 'home',
      controls: instagramControls(true, true, false),
    })
  ).toBe(false);
});

test('the selector table carries the two Instagram nav rows by stable href prefix', () => {
  const reelsRows = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'instagram-reels-tab'
  );
  const exploreRows = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'instagram-explore-tab'
  );
  expect(reelsRows.length).toBeGreaterThan(0);
  expect(exploreRows.length).toBeGreaterThan(0);
  expect(reelsRows.some((row) => row.selector.includes('/reels'))).toBe(true);
  expect(exploreRows.some((row) => row.selector.includes('/explore'))).toBe(
    true
  );
});

test('scope gates are mutually exclusive: no host matches both sites', () => {
  for (const host of [
    'youtube.com',
    'www.youtube.com',
    'music.youtube.com',
    'm.youtube.com',
    'instagram.com',
    'www.instagram.com',
    'example.com',
  ]) {
    expect(isYouTubeHostname(host) && isInstagramHostname(host)).toBe(false);
  }
  // The main sites each match exactly their own gate.
  expect(isYouTubeHostname('youtube.com')).toBe(true);
  expect(isInstagramHostname('instagram.com')).toBe(true);
});

// --- Phase 10 (Convergence, iteration 2): live-DOM selector refresh ---
// New assertions only (SC-006): every pre-existing assertion above is
// untouched. Selector rows re-derived against the live YouTube DOM
// (2026-12-21) for T047 (end-screen feed) and T048 (Hide Shorts).

test('T047: end-screen feed rows target the live end-of-video wall', () => {
  const feedRows = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'end-screen-feed'
  );
  const selectors = feedRows.map((row) => row.selector);
  // The wall observed at video end (research §5 candidates refreshed).
  expect(selectors).toContain('.ytp-fullscreen-grid');
  expect(selectors).toContain('.ytp-fullscreen-grid-stills-container');
  expect(selectors).toContain('a.ytp-suggestion-set.ytp-modern-videowall-still');
  expect(selectors).toContain('ytd-watch-end-screen-renderer');
  // The dead legacy feed rows are gone from the FEED row set
  // (`ytd-end-screen-element-renderer` remains only as a blocked-item row).
  expect(selectors).not.toContain('ytd-endscreen-renderer');
  expect(selectors).not.toContain('ytd-end-screen-element-renderer');
});

test('T047: the end-screen feed and card row sets stay disjoint (contract §3)', () => {
  const feed = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'end-screen-feed'
  ).map((row) => row.selector);
  const card = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'end-screen-card'
  ).map((row) => row.selector);
  // Card rows still target the on-video overlay elements (research §5).
  expect(card).toContain('.ytp-endscreen-content');
  expect(card).toContain('.ytp-ce-element');
  expect(card).toContain('.ytp-endscreen-embeds');
  expect(feed.length).toBeGreaterThan(0);
  expect(card.length).toBeGreaterThan(0);
  for (const selector of feed) {
    expect(card).not.toContain(selector);
  }
  for (const selector of card) {
    expect(feed).not.toContain(selector);
  }
});

test('T047: every refreshed feed row hides iff hideEndScreenFeed alone', () => {
  const feedRows = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'end-screen-feed'
  );
  expect(feedRows.length).toBeGreaterThan(0);
  for (const row of feedRows) {
    expect(row.surface).toBe('end-screen-feed');
    // Own toggle on (card toggle off) → hidden on watch; own toggle off
    // (card toggle on) → visible: the two surfaces stay independent.
    expect(
      shouldHideForSurface({
        descriptor: { kind: row.kind },
        route: 'watch',
        controls: controls({
          youtube: { hideEndScreenFeed: true, hideEndScreenCard: false },
        }),
      }),
      `${row.selector} should hide with hideEndScreenFeed on`
    ).toBe(true);
    expect(
      shouldHideForSurface({
        descriptor: { kind: row.kind },
        route: 'watch',
        controls: controls({
          youtube: { hideEndScreenFeed: false, hideEndScreenCard: true },
        }),
      }),
      `${row.selector} should stay visible with hideEndScreenCard on`
    ).toBe(false);
    expect(
      shouldHideForSurface({
        descriptor: { kind: row.kind },
        route: 'home',
        controls: controls({ youtube: { hideEndScreenFeed: true } }),
      }),
      `${row.selector} should not hide off the watch route`
    ).toBe(false);
  }
});

test('T048: the Shorts nav rows cover the href-less guide endpoint', () => {
  const navRows = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'shorts-nav'
  ).map((row) => row.selector);
  // The guide/mini-guide Shorts anchor renders with NO href attribute —
  // only `title`/`aria-label` identify it (live markup, 2026-12-21).
  expect(
    navRows.some(
      (selector) =>
        selector.includes('ytd-guide-entry-renderer') &&
        selector.includes('title="Shorts"')
    )
  ).toBe(true);
  expect(
    navRows.some(
      (selector) =>
        selector.includes('ytd-mini-guide-entry-renderer') &&
        selector.includes('title="Shorts"')
    )
  ).toBe(true);
  expect(navRows.some((selector) => selector.includes('aria-label="Shorts"'))).toBe(
    true
  );
  // The href-based rows stay as candidates for markup that still links.
  expect(navRows.some((selector) => selector.includes('a[href^="/shorts"]'))).toBe(
    true
  );
  // Channel-page tab bars (live markup, 2026-12-23): `<yt-tab-shape
  // tab-title="Shorts">` has no anchor/href and must hide with hideShorts.
  expect(navRows.some((selector) => selector.includes('yt-tab-shape'))).toBe(
    true
  );
});

test('T056: the Shorts link rows cover whole cards and the channel Shorts tab', () => {
  const linkRows = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'shorts-link'
  ).map((row) => row.selector);
  // Channel Shorts tab `/@handle/shorts` renders Shorts inside
  // `ytd-rich-item-renderer` cards; hiding only the inner anchor leaves the
  // card slot visible. Hide the owning card wrapper.
  expect(
    linkRows.some((selector) =>
      selector.startsWith('ytd-rich-item-renderer:has(a[href^="/shorts/"])')
    )
  ).toBe(true);
  // The channel tab itself is not an anchor: `tab-title="Shorts"`.
  const navRows = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'shorts-nav'
  ).map((row) => row.selector);
  expect(navRows).toContain('yt-tab-shape[tab-title="Shorts" i]');
  // The channel route keeps the neutral page decision; hideShorts acts via
  // the selector rows (links/player/cards) so allowed channel pages stay
  // visible except for Shorts themselves.
  expect(
    decideYouTubePage({
      route: 'channel',
      tokens: [ALLOWED],
      controls: shortsControls(true),
      index: null,
    }).action
  ).toBe('none');
});

test('T048: the /shorts player rows cover the visible reel renderer', () => {
  const playerRows = SURFACE_SELECTORS.filter(
    (row) => row.kind === 'shorts-player'
  ).map((row) => row.selector);
  // Live markup on `/shorts`: `ytd-reel-video-renderer` and
  // `#shorts-player` exist; the old `ytd-reel-video-player-*` /
  // `ytd-reel-player-overlay-renderer` rows match 0 elements (kept as
  // drift fallbacks).
  expect(playerRows).toContain('ytd-reel-video-renderer');
  expect(playerRows).toContain('#shorts-player');
});

test('T048: a shorts-nav descriptor without any href still hides iff hideShorts', () => {
  // The href-less guide endpoint extracts no href — the decision must not
  // depend on one (kind alone identifies the surface, contract §4).
  for (const route of ['home', 'watch', 'shorts', 'channel', 'search', 'other']) {
    expect(
      shouldHideForSurface({
        descriptor: { kind: 'shorts-nav' },
        route,
        controls: shortsControls(true),
      }),
      `href-less shorts-nav should hide on ${route}`
    ).toBe(true);
    expect(
      shouldHideForSurface({
        descriptor: { kind: 'shorts-nav' },
        route,
        controls: shortsControls(false),
      }),
      `href-less shorts-nav should stay on ${route} with hideShorts off`
    ).toBe(false);
  }
});

// T049: the pause site is gated on actually-hidden route content
// (source-level regression guard — same pattern as pairing-server.test.js).
const fs = require('node:fs');
const path = require('node:path');

test('T049: pauseAllVideos fires only for a route whose containers were hidden', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'siren-guard-extension', 'youtube-controls.js'),
    'utf8'
  );
  // Gating: pause iff blocked/no-player AND at least one container matched.
  expect(source).toContain('(blocked || noPlayer) && hiddenContainers > 0');
  expect(source).toContain('if (shouldPause)');
  // Exactly one call site — the gated one (the declaration does not match).
  expect(source.split('pauseAllVideos();').length - 1).toBe(1);
  // Instrumentation: route + action + payload presence at the pause site.
  expect(source).toContain('[siren-guard] pause-state');
  expect(source).toContain('Boolean(payload)');
  // The live `/shorts` containers are wired into the page-level hide set.
  expect(source).toContain("'ytd-reel-video-renderer'");
});

// --- Phase 11 convergence: critic criticals C1 (T051) and C3 (T053) ---

// T053: owner-token derivation — which page sources may identify THIS
// page's owner — and the disallowed-Shorts decision those tokens feed.
test('T053: derivePageOwnerTokens takes path, bylines and canonical per route', () => {
  // Channel route: path + owner bylines + canonical all count (deduped).
  expect(
    derivePageOwnerTokens({
      route: 'channel',
      pathname: '/@name',
      ownerHrefs: ['/channel/UCblockedchannel012345'],
      canonicalHref: '/@name',
    })
  ).toEqual(['@name', DISALLOWED_UC]);

  // Watch route: bylines only — `/watch?v=` is not a channel form and the
  // canonical link is consulted only on channel/shorts routes.
  expect(
    derivePageOwnerTokens({
      route: 'watch',
      pathname: '/watch?v=abc',
      ownerHrefs: ['/@owner', '/watch?v=abc', '/hashtag/shorts'],
      canonicalHref: 'https://www.youtube.com/watch?v=abc',
    })
  ).toEqual(['@owner']);

  // Shorts route (the T053 gap): `/shorts/<id>` path and canonical both
  // tokenize to nothing, so the owner must come from the rendered reel DOM
  // — the live byline href is `/@name/shorts` and still yields `@name`.
  expect(
    derivePageOwnerTokens({
      route: 'shorts',
      pathname: '/shorts/abc123',
      ownerHrefs: [
        '/@bbcearth/shorts',
        '/hashtag/shorts/shorts',
        '/shorts/abc123',
      ],
      canonicalHref: 'https://www.youtube.com/shorts/abc123',
    })
  ).toEqual(['@bbcearth']);

  // No owner byline rendered → no tokens: the page stays unattributed
  // (documents exactly why the owner rows had to be re-derived).
  expect(
    derivePageOwnerTokens({
      route: 'shorts',
      pathname: '/shorts/abc123',
      ownerHrefs: [],
      canonicalHref: 'https://www.youtube.com/shorts/abc123',
    })
  ).toEqual([]);

  // Malformed input never throws (degradation policy).
  expect(derivePageOwnerTokens()).toEqual([]);
  expect(derivePageOwnerTokens(null)).toEqual([]);
  expect(derivePageOwnerTokens({ ownerHrefs: null })).toEqual([]);
});

test("T053: a disallowed channel's Short page blocks with every toggle off", () => {
  // Owner derived from the rendered Short DOM (path + canonical yield
  // nothing) → blocked-page with all eight toggles off: no playback.
  const tokens = derivePageOwnerTokens({
    route: 'shorts',
    pathname: '/shorts/abc123',
    ownerHrefs: [`${DISALLOWED}/shorts`],
    canonicalHref: 'https://www.youtube.com/shorts/abc123',
  });
  expect(tokens).toEqual([DISALLOWED]);
  expect(
    decideYouTubePage({
      route: 'shorts',
      tokens,
      controls: allTogglesOff(),
      index: allowedIndex(),
    })
  ).toEqual({ action: 'blocked-page', reason: 'disallowed-channel' });

  // An allowed channel's Short stays playable with every toggle off.
  const allowedTokens = derivePageOwnerTokens({
    route: 'shorts',
    pathname: '/shorts/abc123',
    ownerHrefs: ['/@allowedchannel/shorts'],
    canonicalHref: 'https://www.youtube.com/shorts/abc123',
  });
  expect(
    decideYouTubePage({
      route: 'shorts',
      tokens: allowedTokens,
      controls: allTogglesOff(),
      index: allowedIndex(),
    })
  ).toEqual({ action: 'none', reason: null });
});

test('T053: the live Shorts owner rows and the reel fallback are wired into the glue', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'siren-guard-extension', 'youtube-controls.js'),
    'utf8'
  );
  // Live owner row (2026-12-21): the channel bar inside the visible reel
  // (`yt-reel-player-overlay-view-model` → `yt-reel-channel-bar-view-model`,
  // href `/@name/shorts`).
  expect(source).toContain(`'ytd-reel-video-renderer a[href^="/@"]'`);
  expect(source).toContain(`'yt-reel-channel-bar-view-model a[href^="/@"]'`);
  // The dead polymer rows stay only as documented drift fallbacks.
  expect(source).toContain(`'ytd-reel-video-metadata a[href]'`);
  expect(source).toContain(`'ytd-reel-player-overlay-renderer a[href^="/@"]'`);
  // Owner derivation runs through the pure module, with a scan of the
  // visible reel as the fallback when the rows matched nothing.
  expect(source).toContain('derivePageOwnerTokens');
  expect(source).toContain(`querySelector('ytd-reel-video-renderer')`);
});

// T051 (critic C1): the end-of-video wall exposes NO per-card channel
// signal — live DOM 2026-12-21: each still is an <a> to `/watch?v=…` with
// zero descendant anchors; its only owner signal is the plain-text author
// byline (`span.ytp-modern-videowall-still-info-author`), which is not a
// channel token source. Per-item disallowed attribution on the wall is an
// operator-accepted known limitation (README + plan Risks); pinned here so
// any future change is deliberate.
test('T051: end-screen wall stills expose no channel token (documented limitation)', () => {
  const wallDescriptor = {
    kind: 'end-screen-feed',
    href: 'https://www.youtube.com/watch?v=abc123',
    hrefs: ['https://www.youtube.com/watch?v=abc123'],
    classes: 'ytp-modern-videowall-still ytp-suggestion-set',
    text: '25:3310 Days in VIETNAM Suitcase Monkey5.3M • 5y',
  };
  // No channel-form href anywhere in the descriptor → never hides as a
  // disallowed item, even with a non-empty allowlist index.
  expect(
    shouldHideDisallowedItem({ descriptor: wallDescriptor, index: allowedIndex() })
  ).toBe(false);
  // The wall row set stays toggle-only: its rows are container rows, never
  // DISALLOWED_ITEM_KINDS-eligible item rows (contract §4).
  expect(DISALLOWED_ITEM_KINDS).not.toContain('end-screen-feed');
  const wallRows = SURFACE_SELECTORS.filter(
    (row) => row.surface === 'end-screen-feed'
  );
  expect(wallRows.length).toBeGreaterThan(0);
  expect(wallRows.every((row) => row.kind === 'end-screen-feed')).toBe(true);
  // The wall itself still hides through its own toggle on the watch route.
  expect(
    shouldHideForSurface({
      descriptor: { kind: 'end-screen-feed' },
      route: 'watch',
      controls: controls({ youtube: { hideEndScreenFeed: true } }),
    })
  ).toBe(true);
  // End-screen overlay CARDS keep their item-level disallowed decision.
  expect(DISALLOWED_ITEM_KINDS).toContain('end-screen-item');
  expect(
    shouldHideDisallowedItem({
      descriptor: {
        kind: 'end-screen-item',
        hrefs: [`https://www.youtube.com/${DISALLOWED}`],
      },
      index: allowedIndex(),
    })
  ).toBe(true);
});

// --- Blocklist overlay + Instagram Explore redirect ---

const BLOCKED = '@blockedchannel';
const blockedIndex = () =>
  buildChannelIndex([{ id: BLOCKED, label: BLOCKED, aliases: [DISALLOWED_UC] }]);

test('blocklist wins over the allowlist for item hiding', () => {
  const descriptor = {
    kind: 'home-item',
    href: `https://www.youtube.com/${ALLOWED}`,
  };
  // The channel is on the allowlist, but also on the blocklist → hide.
  expect(
    shouldHideDisallowedItem({
      descriptor,
      index: allowedIndex(),
      blockedIndex: buildChannelIndex([
        { id: ALLOWED, label: ALLOWED, aliases: [] },
      ]),
    })
  ).toBe(true);
  // A blocklisted token hides even when another token is allowed.
  expect(
    shouldHideDisallowedItem({
      descriptor: {
        kind: 'home-item',
        hrefs: [
          `https://www.youtube.com/${ALLOWED}`,
          `https://www.youtube.com/${BLOCKED}`,
        ],
      },
      index: allowedIndex(),
      blockedIndex: blockedIndex(),
    })
  ).toBe(true);
  // Non-matching blocklist entries do not hide an allowed channel.
  expect(
    shouldHideDisallowedItem({
      descriptor,
      index: allowedIndex(),
      blockedIndex: blockedIndex(),
    })
  ).toBe(false);
});

test('blocklist blocks a channel page/video even when it is also allowed', () => {
  const both = buildChannelIndex([{ id: ALLOWED, label: ALLOWED, aliases: [] }]);
  for (const route of ['channel', 'watch', 'shorts']) {
    expect(
      decideYouTubePage({
        route,
        tokens: [ALLOWED],
        controls: allTogglesOff(),
        index: allowedIndex(),
        blockedIndex: both,
      })
    ).toEqual({ action: 'blocked-page', reason: 'blocked-channel' });
  }
  // Other routes stay neutral for a blocklisted token (only channel/watch/
  // shorts pages carry a channel owner worth blocking).
  expect(
    decideYouTubePage({
      route: 'home',
      tokens: [ALLOWED],
      controls: allTogglesOff(),
      index: allowedIndex(),
      blockedIndex: both,
    }).action
  ).toBe('none');
});

test('decideInstagramPage: Hide Explore redirects /explore to the following feed', () => {
  expect(
    decideInstagramPage({
      route: 'explore',
      controls: instagramControls(false, false, true),
      switcherState: null,
    })
  ).toEqual({
    action: 'redirect-following',
    reason: 'hide-explore-tab',
    url: 'https://www.instagram.com/?variant=following',
  });
  // Toggle off: /explore is not redirected.
  expect(
    decideInstagramPage({
      route: 'explore',
      controls: instagramControls(false, false, false),
      switcherState: null,
    }).action
  ).toBe('none');
  // Other routes are unaffected by the Explore toggle.
  for (const route of ['home', 'reels', 'other']) {
    expect(
      decideInstagramPage({
        route,
        controls: instagramControls(false, false, true),
        switcherState: null,
      }).action
    ).toBe('none');
  }
});

test('instagram-controls wires the Explore redirect through location.replace', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'siren-guard-extension', 'instagram-controls.js'),
    'utf8'
  );
  expect(source).toContain("decision.action === 'redirect-following'");
  expect(source).toContain('window.location.replace(decision.url)');
});
