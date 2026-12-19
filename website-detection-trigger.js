const lockOrchestration = require('./lock-orchestration');
const {
  getWebsiteDetectionTrigger,
  isMonitoringPaused,
  RE_ENTRY_BLOCK_SEC,
} = require('./store');
const { isStoppedByPause } = require('./pause-behavior');
const {
  createReEntryBlockRegistry,
  hostnameKey,
} = require('./re-entry-block');
const {
  hostnameMatches,
  normalizeWebsiteTarget,
  urlMatchesTarget,
} = require('./siren-guard-extension/hostname-match');

const blockRegistry = createReEntryBlockRegistry(RE_ENTRY_BLOCK_SEC);

function registerSiteBlock(site) {
  const key = normalizeWebsiteTarget(site) || hostnameKey(site);
  if (key) {
    blockRegistry.add(key);
  }
}

function findBlockedTarget(url, hostname, now = Date.now()) {
  return blockRegistry.find((key) => {
    if (url) {
      return urlMatchesTarget(url, key);
    }
    return hostnameMatches(hostname, key);
  }, now);
}

function isSiteBlocked(url, hostname, now = Date.now()) {
  if (typeof hostname === 'number') {
    now = hostname;
    hostname = undefined;
  }
  return findBlockedTarget(url, hostname, now) !== null;
}

let weArmed = false;
let matchedSinceMs = null;
let matchedHostname = null;
let matchedTarget = null;
let matchedUrl = null;
let matchedBrowser = null;
let armDelayTimer = null;
// Site the browser reported while monitoring was paused. The extension only
// reports changes, so we replay it when the pause ends.
let pausedSite = null;

function clearArmDelayTimer() {
  if (armDelayTimer) {
    clearTimeout(armDelayTimer);
    armDelayTimer = null;
  }
}

function cancelArmedState() {
  if (weArmed) {
    lockOrchestration.cancel({ owner: 'website' });
    weArmed = false;
  }
}

function resetMatchState() {
  matchedSinceMs = null;
  matchedHostname = null;
  matchedTarget = null;
  matchedUrl = null;
  matchedBrowser = null;
  clearArmDelayTimer();
}

function scheduleArm(delaySec) {
  clearArmDelayTimer();
  armDelayTimer = setTimeout(() => {
    armDelayTimer = null;
    if (
      matchedSinceMs !== null &&
      !weArmed &&
      !lockOrchestration.isArmed()
    ) {
      lockOrchestration.arm({
        triggerKind: 'website',
        context: websiteContext(matchedHostname, matchedTarget, matchedBrowser),
      });
      weArmed = true;
    }
  }, delaySec * 1000);
}

function websiteContext(hostname, target, browser) {
  const context = { hostname, target };
  if (browser) {
    context.browser = browser;
  }
  return context;
}

function onSiteMatch(hostname, url, target, browser) {
  const config = getWebsiteDetectionTrigger();
  if (isStoppedByPause(config, isMonitoringPaused())) {
    pausedSite = { hostname, url, target, browser };
    resetMatchState();
    cancelArmedState();
    return;
  }
  pausedSite = null;
  if (!config || !config.enabled) {
    resetMatchState();
    cancelArmedState();
    return;
  }

  const blockedTarget = findBlockedTarget(url, hostname);
  if (blockedTarget) {
    resetMatchState();
    if (!weArmed && !lockOrchestration.isArmed()) {
      lockOrchestration.arm({
        suppressCancel: true,
        triggerKind: 'website',
        context: websiteContext(hostname, blockedTarget, browser),
      });
      weArmed = true;
    }
    return;
  }

  const delaySec = Number(config.delaySec);
  if (!Number.isFinite(delaySec) || delaySec <= 0) {
    return;
  }

  if (matchedSinceMs === null) {
    matchedHostname = hostname;
    matchedTarget = target;
    matchedUrl = url;
    matchedBrowser = browser;
    matchedSinceMs = Date.now();
    scheduleArm(delaySec);
    return;
  }

  matchedHostname = hostname;
  matchedTarget = target;
  matchedUrl = url;
  matchedBrowser = browser;
}

function onSiteLeave() {
  pausedSite = null;
  resetMatchState();
  cancelArmedState();
}

// Called by main.js when a pause starts, and when the mode changes to
// Pauseable during a pause. Returns at once unless this trigger is stopped by
// the pause, so a Not-pausable trigger's pending arm and lock are untouched.
function onPauseStarted() {
  const config = getWebsiteDetectionTrigger();
  if (!isStoppedByPause(config, isMonitoringPaused())) {
    return;
  }
  // Stop a pending arm and remember the open site so it re-triggers later.
  if (matchedSinceMs !== null && matchedHostname) {
    pausedSite = {
      hostname: matchedHostname,
      url: matchedUrl,
      target: matchedTarget,
      browser: matchedBrowser,
    };
  }
  resetMatchState();
  cancelArmedState();
}

// Called by main.js when a pause ends, and when the mode changes to Not
// pausable during a pause: the remembered site is reported again unless this
// trigger would still be stopped right now.
function onPauseEnded() {
  if (!pausedSite || isStoppedByPause(getWebsiteDetectionTrigger(), isMonitoringPaused())) {
    return;
  }
  const { hostname, url, target, browser } = pausedSite;
  pausedSite = null;
  onSiteMatch(hostname, url, target, browser);
}

function start() {
  // Event-driven; no background polling required.
}

function stop() {
  pausedSite = null;
  resetMatchState();
  cancelArmedState();
}

module.exports = {
  start,
  stop,
  onSiteMatch,
  onSiteLeave,
  onPauseStarted,
  onPauseEnded,
  registerSiteBlock,
  isSiteBlocked,
};
