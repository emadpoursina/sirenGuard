importScripts(
  'hostname-match.js',
  'content-match.js',
  'channel-rules.js',
  'distraction-rules.js',
  'config.js'
);

const SYNC_INTERVAL_MS = 60_000;
const CLOSE_TAB_ERROR_RETRY_MS = 5000;
// The desktop app treats a running browser with no recent heartbeat as
// "extension disabled". MV3 service workers get suspended, so the alarm
// (30s is Chrome's minimum) wakes us up even when the interval cannot run.
const HEARTBEAT_INTERVAL_MS = 20_000;
const HEARTBEAT_MIN_GAP_MS = 5_000;
const HEARTBEAT_ALARM = 'siren-guard-heartbeat';

let closeTabWatchStarted = false;

let baseUrl = '';
try {
  if (!DESKTOP_APP_URL || typeof DESKTOP_APP_URL !== 'string') {
    throw new Error('missing DESKTOP_APP_URL');
  }
  const parsed = new URL(DESKTOP_APP_URL);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('invalid protocol');
  }
  baseUrl = parsed.origin;
} catch {
  console.error(
    'siren-guard: set DESKTOP_APP_URL in siren-guard-extension/config.js (e.g. http://127.0.0.1:45217)'
  );
}

let targets = [];
// Rules for the page-content trigger; null when it is off in the app.
let contentRules = null;
let contentRulesKey = 'null';
// The distraction payload (`{ toggles, allowedChannels, blockedChannels }`);
// null until the first successful fetch. The extension stores nothing
// durably — this cache re-syncs from `/sites` exactly like `targets` does.
let distractionRules = null;
let distractionRulesKey = 'null';
// Runtime indexes over the channel tokens, rebuilt on every payload change.
// The blocklist index wins over the allowlist index at enforcement.
let distractionIndex = buildChannelIndex([]);
let distractionBlockedIndex = buildChannelIndex([]);
let rulesLoaded = false;
// tabId -> { url, hostname, matched } as last reported by content.js.
const contentMatches = new Map();
let matchedHostname = null;
let matchedTarget = null;
let syncTimer = null;

function isMatched(url) {
  return findMatchingTarget(url, targets) !== null;
}

async function fetchTargets() {
  if (!baseUrl) {
    return;
  }

  try {
    const res = await fetch(`${baseUrl}/sites`);
    if (!res.ok) {
      console.error(
        `siren-guard: desktop app returned ${res.status} at ${baseUrl}`
      );
      return;
    }
    const data = await res.json();
    if (Array.isArray(data.targets)) {
      targets = data.targets.map((t) => String(t));
    }
    applyContentRules(data.content);
    applyDistractionRules(data.distraction);
    rulesLoaded = true;
  } catch {
    console.error(
      `siren-guard: cannot reach desktop app at ${baseUrl} — is Siren Guard running?`
    );
  }
}

function applyContentRules(raw) {
  const next = raw && typeof raw === 'object' ? normalizeContentRules(raw) : null;
  const key = JSON.stringify(next);
  if (key === contentRulesKey) {
    return;
  }
  contentRules = next;
  contentRulesKey = key;
  if (!next) {
    contentMatches.clear();
  }
  notifyTabsRulesChanged();
}

// Parses the additive `distraction` section into the cache with the same
// JSON-key change detection `applyContentRules` uses; a changed payload
// pushes `siren-guard:rules-changed` through the existing notify path and
// rebuilds the O(1) channel index.
function applyDistractionRules(raw) {
  const next =
    raw && typeof raw === 'object'
      ? {
          toggles: normalizeDistractionControls(raw.toggles),
          allowedChannels: normalizeAllowedChannels(
            Array.isArray(raw.allowedChannels)
              ? raw.allowedChannels
              : defaultAllowedChannels()
          ),
          blockedChannels: normalizeBlockedChannels(
            Array.isArray(raw.blockedChannels) ? raw.blockedChannels : []
          ),
        }
      : null;
  const key = JSON.stringify(next);
  if (key === distractionRulesKey) {
    return;
  }
  distractionRules = next;
  distractionRulesKey = key;
  distractionIndex = buildChannelIndex(next ? next.allowedChannels : []);
  distractionBlockedIndex = buildChannelIndex(
    next ? next.blockedChannels : []
  );
  notifyTabsRulesChanged();
}

async function notifyTabsRulesChanged() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }
  for (const tab of tabs) {
    chrome.tabs
      .sendMessage(tab.id, { type: 'siren-guard:rules-changed' })
      .catch(() => {});
  }
}

function stripHash(url) {
  return typeof url === 'string' ? url.split('#')[0] : '';
}

// The worker can be suspended and lose contentMatches; ask the page again.
async function contentMatchForTab(tab) {
  if (!contentRules) {
    return null;
  }
  let entry = contentMatches.get(tab.id);
  if (!entry) {
    try {
      const reply = await chrome.tabs.sendMessage(tab.id, {
        type: 'siren-guard:get-content-result',
      });
      if (reply && typeof reply.url === 'string') {
        entry = {
          url: reply.url,
          hostname: new URL(reply.url).hostname,
          matched: Boolean(reply.matched),
        };
        contentMatches.set(tab.id, entry);
      }
    } catch {
      return null;
    }
  }
  if (!entry || !entry.matched || stripHash(entry.url) !== stripHash(tab.url)) {
    return null;
  }
  return entry.hostname;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'siren-guard:get-content-rules') {
    const reply = () => sendResponse({ rules: contentRules });
    if (rulesLoaded) {
      reply();
    } else {
      fetchTargets().then(reply, reply);
    }
    return true;
  }
  if (message?.type === 'siren-guard:get-distraction-controls') {
    // Mirrors get-content-rules: reply from the service-worker cache; a
    // worker that has never fetched triggers one fetch first (possibly
    // replying null — a never-synced extension enforces nothing).
    const reply = () => sendResponse({ controls: distractionRules });
    if (rulesLoaded) {
      reply();
    } else {
      fetchTargets().then(reply, reply);
    }
    return true;
  }
  if (message?.type === 'siren-guard:learn-channel-alias') {
    // Gated alias learning (contracts/channel-rules.md §6): the pair —
    // two distinct channel tokens in any of the four URL forms (T052) —
    // only travels to the app when it touches a token on the cached
    // allowlist — no traffic for ordinary browsing. An unreachable app
    // makes this POST fail silently, exactly like every other one.
    const pair = message.pair;
    if (pair && typeof pair === 'object') {
      const handle = typeof pair.handle === 'string' ? pair.handle : null;
      const channelId =
        typeof pair.channelId === 'string' ? pair.channelId : null;
      const touchesListed = [handle, channelId].some(
        (token) =>
          token &&
          (indexHas(distractionIndex, token) ||
            indexHas(distractionBlockedIndex, token))
      );
      if (touchesListed) {
        postJson('/channel-alias', {
          handle: handle || undefined,
          channelId: channelId || undefined,
        });
      }
    }
    return false;
  }
  if (message?.type === 'siren-guard:content-result') {
    const tabId = sender.tab?.id;
    if (tabId === undefined || sender.frameId !== 0) {
      return false;
    }
    let hostname = '';
    try {
      hostname = new URL(message.url).hostname;
    } catch {
      return false;
    }
    contentMatches.set(tabId, {
      url: message.url,
      hostname,
      matched: Boolean(message.matched) && Boolean(contentRules),
    });
    if (sender.tab.active) {
      evaluateActiveTab();
    }
    return false;
  }
  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  contentMatches.delete(tabId);
});

async function postJson(path, body) {
  if (!baseUrl) {
    return;
  }

  try {
    await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    console.error(
      `siren-guard: cannot reach desktop app at ${baseUrl} — is Siren Guard running?`
    );
  }
}

let lastHeartbeatAt = 0;

function browserName() {
  const brands = self.navigator?.userAgentData?.brands || [];
  const named = brands.find(
    (b) => !/not.?a.?brand/i.test(b.brand) && b.brand !== 'Chromium'
  );
  return named?.brand || 'Chromium';
}

async function sendHeartbeat(force = false) {
  if (!baseUrl) {
    return;
  }
  const now = Date.now();
  if (!force && now - lastHeartbeatAt < HEARTBEAT_MIN_GAP_MS) {
    return;
  }
  lastHeartbeatAt = now;
  let incognitoAllowed = false;
  try {
    incognitoAllowed = await chrome.extension.isAllowedIncognitoAccess();
  } catch {
    incognitoAllowed = false;
  }
  await postJson('/heartbeat', {
    incognitoAllowed,
    browser: browserName(),
    timestamp: now,
  });
}

function ensureHeartbeatAlarm() {
  chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 0.5 });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === HEARTBEAT_ALARM) {
    sendHeartbeat(true);
  }
});

async function sendMatch(hostname, url, target) {
  await postJson('/site-match', {
    hostname,
    url,
    target: target || undefined,
    browser: browserName(),
    timestamp: Date.now(),
  });
}

async function sendLeave(hostname, url) {
  await postJson('/site-leave', {
    hostname: hostname || undefined,
    url: url || undefined,
    timestamp: Date.now(),
  });
}

async function pollCloseTabOnce() {
  if (!baseUrl) {
    return;
  }

  const res = await fetch(`${baseUrl}/close-tab`);
  if (!res.ok) {
    throw new Error(`close-tab status ${res.status}`);
  }
  const data = await res.json();
  if (!data.close || (!data.hostname && !data.target)) {
    return;
  }
  const tabs = await chrome.tabs.query({});
  const ids = [];
  for (const tab of tabs) {
    if (!tab?.id || !tab.url || tab.url.startsWith('chrome://')) {
      continue;
    }
    let hostname;
    try {
      hostname = new URL(tab.url).hostname;
    } catch {
      continue;
    }
    const matchesTarget = data.target
      ? urlMatchesTarget(tab.url, data.target)
      : false;
    const matchesHostname =
      Boolean(data.hostname) &&
      (hostname === data.hostname || isMatched(tab.url));
    if (matchesTarget || (!data.target && matchesHostname)) {
      ids.push(tab.id);
      contentMatches.delete(tab.id);
      if (matchedHostname === hostname) {
        matchedHostname = null;
        matchedTarget = null;
      }
    }
  }
  if (ids.length > 0) {
    await chrome.tabs.remove(ids);
  }
}

async function runCloseTabWatch() {
  while (baseUrl) {
    try {
      await pollCloseTabOnce();
    } catch {
      await new Promise((resolve) => {
        setTimeout(resolve, CLOSE_TAB_ERROR_RETRY_MS);
      });
    }
  }
}

async function evaluateActiveTab() {
  sendHeartbeat();
  evaluateChain = evaluateChain
    .then(() => evaluateActiveTabInner())
    .catch(() => {});
  await evaluateChain;
}

let evaluateChain = Promise.resolve();

async function evaluateActiveTabInner() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab) {
    return;
  }
  if (!tab.url || tab.url === 'about:blank') {
    return;
  }
  if (
    tab.url.startsWith('chrome://') ||
    tab.url.startsWith('chrome-extension://') ||
    tab.url.startsWith('edge://')
  ) {
    if (matchedHostname) {
      await sendLeave(matchedHostname, '');
      matchedHostname = null;
      matchedTarget = null;
    }
    return;
  }

  let hostname;
  try {
    hostname = new URL(tab.url).hostname;
  } catch {
    return;
  }

  const target =
    findMatchingTarget(tab.url, targets) ?? (await contentMatchForTab(tab));
  const nowMatched = target !== null;
  if (
    nowMatched &&
    (matchedHostname !== hostname || matchedTarget !== target)
  ) {
    if (matchedHostname && matchedHostname !== hostname) {
      await sendLeave(matchedHostname, tab.url);
    }
    matchedHostname = hostname;
    matchedTarget = target;
    await sendMatch(hostname, tab.url, target);
    return;
  }

  if (!nowMatched && matchedHostname) {
    await sendLeave(matchedHostname, tab.url);
    matchedHostname = null;
    matchedTarget = null;
  }
}

function startSyncTimer() {
  if (syncTimer) {
    return;
  }
  syncTimer = setInterval(() => {
    fetchTargets();
  }, SYNC_INTERVAL_MS);
}

function stopSyncTimer() {
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  await fetchTargets();
  startSyncTimer();
  await evaluateActiveTab();
});

chrome.runtime.onStartup.addListener(async () => {
  await fetchTargets();
  startSyncTimer();
  await evaluateActiveTab();
});

chrome.tabs.onActivated.addListener(() => {
  evaluateActiveTab();
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === 'complete') {
    evaluateActiveTab();
  }
});

// Early Explore redirect (Instagram blockers): while Hide Explore tab is on,
// send `/explore…` navigations to the following feed as soon as the
// navigation commits, without waiting for the content script at
// document_idle. The content module keeps the same redirect for SPA route
// changes after load.
function maybeRedirectInstagramExplore(details) {
  try {
    const rules = distractionRules;
    const instagram =
      rules && rules.toggles && rules.toggles.instagram
        ? rules.toggles.instagram
        : null;
    if (!instagram || instagram.hideExploreTab !== true) {
      return;
    }
    if (typeof details.tabId !== 'number' || details.tabId < 0) {
      return;
    }
    const url = new URL(details.url);
    if (!isInstagramHostname(url.hostname)) {
      return;
    }
    if (classifyInstagramRoute(url.pathname) !== 'explore') {
      return;
    }
    chrome.tabs.update(details.tabId, {
      url: INSTAGRAM_EXPLORE_REDIRECT_URL,
    });
  } catch {
    // A malformed URL or unavailable tab simply keeps normal navigation.
  }
}

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId === 0) {
    maybeRedirectInstagramExplore(details);
    evaluateActiveTab();
  }
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (details.frameId === 0) {
    maybeRedirectInstagramExplore(details);
    evaluateActiveTab();
  }
});

fetchTargets();
startSyncTimer();
ensureHeartbeatAlarm();
sendHeartbeat(true);
setInterval(() => {
  sendHeartbeat(true);
}, HEARTBEAT_INTERVAL_MS);
if (!closeTabWatchStarted) {
  closeTabWatchStarted = true;
  runCloseTabWatch();
}
