// Thin DOM glue for Instagram (FR-009, FR-010, FR-012).
//
// Gated to instagram.com / www.instagram.com. Same machinery as
// youtube-controls.js: hostname gate, one injected style rule, descriptor
// extraction over SURFACE_SELECTORS, attribute-based hiding with exact
// restore, a 1 s URL poll plus a debounced MutationObserver, and a
// try/catch around every pass so markup drift degrades silently.
//
// Its own job is Following only: on the home route it actuates Instagram's
// own feed switcher (located by tab role + entry text, never coordinates),
// hides the "For you" entry and re-asserts on every pass while the toggle
// is on — so the switcher cannot leave the chronological following feed.
(() => {
  if (
    typeof isInstagramHostname !== 'function' ||
    !isInstagramHostname(location.hostname)
  ) {
    return;
  }
  if (window.__sirenGuardInstagramControlsLoaded) {
    return;
  }
  window.__sirenGuardInstagramControlsLoaded = true;

  const HIDDEN_ATTR = 'data-siren-guard-hidden';
  const STYLE_ID = 'siren-guard-hidden-style';
  const URL_CHECK_MS = 1000;
  const OBSERVER_DEBOUNCE_MS = 500;

  const SWITCHER_SELECTORS = [
    '[role="tablist"] [role="tab"]',
    '[role="tab"]',
  ];
  // English labels first; a localized UI simply is not recognized and the
  // module degrades silently (research §6).
  const FOLLOWING_LABELS = ['following'];
  const FOR_YOU_LABELS = ['for you', 'foryou', 'for-you'];

  let controls = null;
  let lastUrl = location.href;
  let applyTimer = null;
  let observer = null;
  let hiddenElements = new Set();
  let redirecting = false;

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

  function queryAll(selector) {
    try {
      return document.querySelectorAll(selector);
    } catch {
      return [];
    }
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
      // An unreadable element simply yields no hrefs.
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

  function normalizeLabel(tab) {
    return String(tab.textContent || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  function findSwitcherTabs() {
    for (const selector of SWITCHER_SELECTORS) {
      const tabs = queryAll(selector);
      if (tabs.length > 0) {
        return Array.from(tabs);
      }
    }
    return [];
  }

  function findTabByLabels(tabs, labels) {
    for (const tab of tabs) {
      const label = normalizeLabel(tab);
      if (labels.indexOf(label) !== -1) {
        return tab;
      }
    }
    return null;
  }

  function readSwitcherState() {
    const tabs = findSwitcherTabs();
    if (tabs.length === 0) {
      return null;
    }
    const forYouTab = findTabByLabels(tabs, FOR_YOU_LABELS);
    return {
      algorithmicShown: Boolean(
        forYouTab && forYouTab.getAttribute('aria-selected') === 'true'
      ),
    };
  }

  // Following only: actuate the Following entry, hide the For-you entry,
  // and re-assert whenever a pass finds the algorithmic feed selected
  // again. If the switcher cannot be located, nothing happens.
  function applyFollowingOnly(decision) {
    const force = Boolean(decision && decision.action === 'force-following');
    const tabs = findSwitcherTabs();

    if (force) {
      const forYouTab = findTabByLabels(tabs, FOR_YOU_LABELS);
      if (forYouTab) {
        setHidden(forYouTab, true);
      }
      const followingTab = findTabByLabels(tabs, FOLLOWING_LABELS);
      if (followingTab) {
        const selected = followingTab.getAttribute('aria-selected') === 'true';
        if (!selected) {
          try {
            followingTab.click();
          } catch {
            // Degrades to the state Instagram is already showing.
          }
        }
      }
      return;
    }

    // Toggle off: restore exactly the tabs this module hid.
    for (const tab of queryAll(`[role="tab"][${HIDDEN_ATTR}]`)) {
      setHidden(tab, false);
    }
  }

  function apply() {
    try {
      const route = classifyInstagramRoute(location.pathname);
      const nextHidden = new Set();

      // Same OR-across-rows combination as the YouTube module: a row set
      // may match one element twice, and hiding is "either says hide".
      for (const row of SURFACE_SELECTORS) {
        for (const element of queryAll(row.selector)) {
          try {
            const descriptor = extractDescriptor(element, row);
            const hideToggle = shouldHideForSurface({
              descriptor,
              route,
              controls,
              index: null,
            });
            if (hideToggle) {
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

      // Page-level decisions run last: Following-only owns the switcher
      // entries, and Hide Explore redirects the explore route to the
      // following feed home URL.
      const decision =
        typeof decideInstagramPage === 'function'
          ? decideInstagramPage({
              route,
              controls,
              switcherState: readSwitcherState(),
            })
          : { action: 'none' };
      if (decision.action === 'redirect-following' && decision.url) {
        if (!redirecting && location.href !== decision.url) {
          redirecting = true;
          try {
            window.location.replace(decision.url);
          } catch {
            redirecting = false;
          }
        }
        return;
      }
      applyFollowingOnly(decision);
    } catch {
      // Degrades to "nothing hidden" — never a broken page.
    }
  }

  // A pending pass is never pushed back (content.js convention).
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
      const payload =
        reply && reply.controls && typeof reply.controls === 'object'
          ? reply.controls
          : null;
      controls = payload ? normalizeDistractionControls(payload.toggles) : null;
    } catch {
      controls = null;
    }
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
