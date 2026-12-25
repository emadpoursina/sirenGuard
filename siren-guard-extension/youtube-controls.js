// Thin DOM glue for YouTube (FR-001, FR-011, FR-012).
//
// Gated to youtube.com / www.youtube.com, it requests the distraction
// payload from the background worker, walks the SURFACE_SELECTORS table,
// extracts plain descriptors from live elements and applies or removes the
// `data-siren-guard-hidden` attribute. All decisions live in the pure
// distraction-rules.js / channel-rules.js modules — this file is glue:
// hostname gate, style injection, descriptor extraction, attribute
// application, SPA/late-render watching. Every pass runs in try/catch, so
// markup drift degrades to "surface not hidden", never a broken page.
(() => {
  if (
    typeof isYouTubeHostname !== 'function' ||
    !isYouTubeHostname(location.hostname)
  ) {
    return;
  }
  if (window.__sirenGuardYouTubeControlsLoaded) {
    return;
  }
  window.__sirenGuardYouTubeControlsLoaded = true;

  const HIDDEN_ATTR = 'data-siren-guard-hidden';
  const STYLE_ID = 'siren-guard-hidden-style';
  const URL_CHECK_MS = 1000;
  const OBSERVER_DEBOUNCE_MS = 500;

  // Owner attribution for allowlist page decisions: only the page's own
  // channel links count — never a recommendation link elsewhere on the page.
  // Shorts rows re-derived against the live `/shorts` DOM (2026-12-21,
  // T053): the owner link renders as `a[href^="/@"]` (href `/@name/shorts`)
  // inside the visible reel's channel bar — `yt-reel-player-overlay-view-
  // model` → `yt-reel-channel-bar-view-model` — so the reel-scoped row is
  // first; the two legacy polymer rows (`ytd-reel-video-metadata`,
  // `ytd-reel-player-overlay-renderer`) match 0 elements and stay as drift
  // fallbacks.
  const PAGE_OWNER_SELECTORS = {
    watch: [
      'ytd-watch-metadata ytd-channel-name a[href]',
      'ytd-watch-metadata a[href^="/@"]',
      'ytd-video-owner-renderer a[href]',
      '#owner a[href]',
    ],
    shorts: [
      'ytd-reel-video-renderer a[href^="/@"]',
      'yt-reel-channel-bar-view-model a[href^="/@"]',
      'yt-reel-player-overlay-view-model a[href^="/@"]',
      'ytd-reel-video-metadata a[href]',
      'ytd-reel-video-metadata ytd-channel-name a[href]',
      'ytd-reel-player-overlay-renderer a[href^="/@"]',
    ],
    channel: [],
  };

  // The content containers replaced by a blocked state / no-player state
  // (research §3), and restored when the decision returns to `none`.
  // Re-derived live (2026-12-21): on `/shorts` the visible reel is
  // `ytd-reel-video-renderer` (with `#shorts-player`) — the two
  // `ytd-reel-video-player-*` rows match 0 elements and stay as fallbacks.
  const PAGE_CONTAINER_SELECTORS = {
    watch: ['#primary', '#secondary'],
    channel: ['ytd-browse'],
    shorts: [
      'ytd-reel-video-renderer',
      '#shorts-player',
      'ytd-reel-video-player-container',
      'ytd-reel-video-player-overlay-renderer',
    ],
  };

  let payload = null;
  let controls = null;
  let index = null;
  let blockedIndex = null;
  let lastUrl = location.href;
  let lastAliasPairKey = '';
  let applyTimer = null;
  let observer = null;

  function setHidden(element, hidden) {
    if (hidden) {
      element.setAttribute(HIDDEN_ATTR, '');
    } else {
      element.removeAttribute(HIDDEN_ATTR);
    }
  }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `[${HIDDEN_ATTR}]{display:none!important}`;
    (document.head || document.documentElement).appendChild(style);
  }

  function collectHrefs(element) {
    const hrefs = [];
    const push = (value) => {
      if (typeof value !== 'string') {
        return;
      }
      const href = value.trim();
      if (href && hrefs.indexOf(href) === -1) {
        hrefs.push(href);
      }
    };
    try {
      push(element.getAttribute && element.getAttribute('href'));
      const anchors = element.querySelectorAll
        ? element.querySelectorAll('a[href]')
        : [];
      const limit = Math.min(anchors.length, 25);
      for (let i = 0; i < limit; i += 1) {
        push(anchors[i].getAttribute('href'));
      }
    } catch {
      // Best effort: an element we cannot read simply yields no hrefs.
    }
    return hrefs;
  }

  function extractDescriptor(element, row) {
    const hrefs = collectHrefs(element);
    return {
      kind: row.kind,
      href: hrefs[0] || null,
      hrefs,
      classes: typeof element.className === 'string' ? element.className : '',
      text: String(element.textContent || '').slice(0, 300),
    };
  }

  function queryAll(selector) {
    try {
      return document.querySelectorAll(selector);
    } catch {
      return [];
    }
  }

  // The channel tokens that identify THIS page: its path (channel route),
  // its own owner bylines and its canonical link — never a recommendation.
  // T053: a `/shorts/<id>` path and its canonical link tokenize to nothing
  // (not channel forms), so a Short's owner is attributed from the rendered
  // reel DOM — the owner rows first, then a scan of the visible reel's
  // channel-form hrefs as the drift fallback.
  function pageTokens(route) {
    const ownerHrefs = [];
    let canonicalHref = null;
    try {
      const owners = PAGE_OWNER_SELECTORS[route] || [];
      for (const selector of owners) {
        const link = document.querySelector(selector);
        if (link) {
          const href = link.getAttribute('href');
          if (href) {
            ownerHrefs.push(href);
          }
        }
      }
      if (route === 'channel' || route === 'shorts') {
        const canonical = document.querySelector('link[rel="canonical"]');
        canonicalHref = canonical ? canonical.getAttribute('href') : null;
      }
    } catch {
      // Degrade to "no owner hrefs" — the page is simply not attributed.
    }

    const derive = () =>
      typeof derivePageOwnerTokens === 'function'
        ? derivePageOwnerTokens({
            route,
            pathname: location.pathname,
            ownerHrefs,
            canonicalHref,
          })
        : [];

    let tokens = derive();
    if (route === 'shorts' && tokens.length === 0) {
      // Fallback: the first channel-form href inside the visible reel —
      // covers overlay markup drift the owner rows do not know yet.
      try {
        const reel = document.querySelector('ytd-reel-video-renderer');
        if (reel) {
          const anchors = reel.querySelectorAll('a[href]');
          const limit = Math.min(anchors.length, 25);
          for (let i = 0; i < limit; i += 1) {
            ownerHrefs.push(anchors[i].getAttribute('href'));
          }
          tokens = derive();
        }
      } catch {
        // Keep the empty derivation — the page stays unattributed.
      }
    }
    return tokens;
  }

  function pauseAllVideos() {
    try {
      const videos = document.querySelectorAll('video');
      for (const video of videos) {
        try {
          video.pause();
        } catch {
          // Ignore a player that refuses to pause; the container is hidden.
        }
      }
    } catch {
      // No videos reachable — nothing can be playing audibly.
    }
  }

  function showBlockedNotice() {
    try {
      if (document.getElementById('siren-guard-blocked-notice')) {
        return;
      }
      const notice = document.createElement('div');
      notice.id = 'siren-guard-blocked-notice';
      notice.textContent = 'Blocked by Siren Guard';
      // Inline styles only: independent of the site's own CSS (research §3).
      notice.style.cssText =
        'position:fixed;top:0;left:0;width:100%;z-index:2147483647;' +
        'background:#111;color:#fff;text-align:center;' +
        'font:600 16px/1.5 system-ui,-apple-system,sans-serif;' +
        'padding:14px 18px;box-sizing:border-box;';
      (document.documentElement || document.body).appendChild(notice);
    } catch {
      // Without the notice the page still shows no blocked content.
    }
  }

  function removeBlockedNotice() {
    try {
      const notice = document.getElementById('siren-guard-blocked-notice');
      if (notice) {
        notice.remove();
      }
    } catch {
      // Nothing to remove.
    }
  }

  // Channel pages pair their tokens naturally: the visited URL carries one
  // channel form (`/@name`, `/c/name`, `/user/name`, `/channel/UC…`) while
  // `<link rel="canonical">` carries another, and the pair now covers ANY
  // two distinct forms (T052). The pair is only sent when it touches an
  // allowed token — the background worker re-checks its own cached index
  // before any POST (contract §6).
  function maybeLearnAlias() {
    if (!index || typeof extractAliasPair !== 'function') {
      return;
    }
    try {
      const canonical = document.querySelector('link[rel="canonical"]');
      const pair = extractAliasPair({
        url: location.href,
        canonicalHref: canonical ? canonical.getAttribute('href') : null,
      });
      if (!pair) {
        return;
      }
      const touchesListed =
        (typeof indexHas === 'function' &&
          (indexHas(index, pair.handle) ||
            indexHas(index, pair.channelId) ||
            indexHas(blockedIndex, pair.handle) ||
            indexHas(blockedIndex, pair.channelId))) ||
        false;
      if (!touchesListed) {
        return;
      }
      // One message per page + pair: apply() runs on every mutation, and a
      // merge that already happened is a no-op server-side anyway.
      const key = `${location.href}|${pair.handle}|${pair.channelId}`;
      if (key === lastAliasPairKey) {
        return;
      }
      lastAliasPairKey = key;
      chrome.runtime
        .sendMessage({ type: 'siren-guard:learn-channel-alias', pair })
        .catch(() => {});
    } catch {
      // Best effort: no pair learned, enforcement keeps using both tokens.
    }
  }

  // Pause-site instrumentation (T049): route + action + payload presence,
  // logged once per distinct state so the page console shows exactly when
  // videos pause — and why they do not (an action whose containers never
  // matched). Deliberately state-change-only: apply() runs on every
  // mutation, a per-pass line would flood the console.
  let lastPauseLogKey = '';
  function logPauseState(route, action, hiddenContainers) {
    try {
      const paused =
        (action === 'blocked-page' || action === 'no-shorts-player') &&
        hiddenContainers > 0;
      const key = [
        route,
        action,
        hiddenContainers > 0,
        Boolean(payload),
        paused,
      ].join('|');
      if (key === lastPauseLogKey) {
        return;
      }
      lastPauseLogKey = key;
      console.debug('[siren-guard] pause-state', {
        route,
        action,
        payload: Boolean(payload),
        hiddenContainers,
        paused,
      });
    } catch {
      // Instrumentation must never break the pass.
    }
  }

  function applyPageState(route) {
    let action = 'none';
    try {
      if (typeof decideYouTubePage === 'function') {
        const decision = decideYouTubePage({
          route,
          tokens: pageTokens(route),
          controls,
          index,
          blockedIndex,
        });
        action = (decision && decision.action) || 'none';
      }
    } catch {
      action = 'none';
    }

    const blocked = action === 'blocked-page';
    const noPlayer = action === 'no-shorts-player';

    let hiddenContainers = 0;
    for (const containerRoute of Object.keys(PAGE_CONTAINER_SELECTORS)) {
      const shouldHide =
        (blocked || noPlayer) && containerRoute === route;
      for (const selector of PAGE_CONTAINER_SELECTORS[containerRoute]) {
        for (const element of queryAll(selector)) {
          setHidden(element, shouldHide);
          if (shouldHide) {
            hiddenContainers += 1;
          }
        }
      }
    }

    // T049: pause only when THIS route's content was actually hidden or
    // blocked. An action with zero matched containers (drifted selectors,
    // a route whose markup changed) must not stop playback everywhere on
    // the page — that was the reported "every <video> is paused" failure.
    const shouldPause =
      (blocked || noPlayer) && hiddenContainers > 0;
    if (shouldPause) {
      // Re-asserted on every pass, so Hide Shorts arriving mid-session —
      // even while a Short is already playing — hides the player and stops
      // the audio on the next observer/mutation pass (spec edge case).
      pauseAllVideos();
    }
    logPauseState(route, action, hiddenContainers);

    if (blocked) {
      showBlockedNotice();
    } else {
      removeBlockedNotice();
    }

    if (route === 'channel') {
      maybeLearnAlias();
    }
  }

  // Elements this module hid on the previous pass — anything no longer
  // hidden is restored, so every re-apply pass is exact (FR-003).
  let hiddenElements = new Set();

  function apply() {
    try {
      const route = classifyYouTubeRoute(location.pathname);
      const nextHidden = new Set();

      // A row set may match the same element twice (a container row and a
      // channel-item row); hiding is the OR across every row's decisions —
      // "hide iff either function says hide" (contract §4).
      for (const row of SURFACE_SELECTORS) {
        for (const element of queryAll(row.selector)) {
          try {
            const descriptor = extractDescriptor(element, row);
            const hideToggle = shouldHideForSurface({
              descriptor,
              route,
              controls,
              index,
            });
            const hideDisallowed =
              typeof shouldHideDisallowedItem === 'function' &&
              shouldHideDisallowedItem({ descriptor, index, blockedIndex });
            if (hideToggle || hideDisallowed) {
              nextHidden.add(element);
            }
          } catch {
            // One drifted element hides nothing; the pass continues.
          }
        }
      }

      for (const element of nextHidden) {
        setHidden(element, true);
      }
      for (const element of hiddenElements) {
        if (!nextHidden.has(element)) {
          setHidden(element, false);
        }
      }
      hiddenElements = nextHidden;

      // Page-level state runs last: it owns the route's content containers
      // and the "Blocked by Siren Guard" notice for disallowed channels.
      applyPageState(route);
    } catch {
      // Degrades to "surface not hidden" — never a broken page.
    }
  }

  // A pending pass is never pushed back, so pages that change constantly
  // are still recomputed at least every OBSERVER_DEBOUNCE_MS.
  function scheduleApply(delay = OBSERVER_DEBOUNCE_MS) {
    if (applyTimer) {
      return;
    }
    applyTimer = setTimeout(() => {
      applyTimer = null;
      apply();
    }, delay);
  }

  function applySoon(delay = 0) {
    if (applyTimer) {
      clearTimeout(applyTimer);
      applyTimer = null;
    }
    scheduleApply(delay);
  }

  function startObserving() {
    if (observer || !document.body) {
      return;
    }
    observer = new MutationObserver(() => scheduleApply());
    observer.observe(document.body, { childList: true, subtree: true });
  }

  async function loadControls() {
    try {
      const reply = await chrome.runtime.sendMessage({
        type: 'siren-guard:get-distraction-controls',
      });
      payload =
        reply && reply.controls && typeof reply.controls === 'object'
          ? reply.controls
          : null;
    } catch {
      payload = null;
    }
    if (payload) {
      controls = normalizeDistractionControls(payload.toggles);
      const allowedChannels = Array.isArray(payload.allowedChannels)
        ? payload.allowedChannels
        : typeof defaultAllowedChannels === 'function'
          ? defaultAllowedChannels()
          : [];
      index =
        typeof buildChannelIndex === 'function'
          ? buildChannelIndex(allowedChannels)
          : null;
      const blockedChannels = Array.isArray(payload.blockedChannels)
        ? payload.blockedChannels
        : [];
      blockedIndex =
        typeof buildChannelIndex === 'function'
          ? buildChannelIndex(blockedChannels)
          : null;
    } else {
      // Never synced: enforce nothing (matches today's `targets = []`).
      controls = null;
      index = null;
      blockedIndex = null;
    }
    // A fresh payload may have just allowed or disallowed this channel —
    // allow one new alias message per sync cycle.
    lastAliasPairKey = '';
    apply();
  }

  chrome.runtime.onMessage.addListener((message, _sender, _sendResponse) => {
    if (message?.type === 'siren-guard:rules-changed') {
      loadControls();
      return false;
    }
    return false;
  });

  ensureStyle();
  startObserving();
  loadControls();

  // Single-page apps change the URL without a reload (content.js:151).
  setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      applySoon(0);
    }
  }, URL_CHECK_MS);
})();
