import { test, expect, mock, beforeEach } from 'bun:test';

mock.restore();

let lastInstance = null;

class StoreStub {
  constructor(opts = {}) {
    this._data = {};
    this.path =
      '/Users/test/Library/Application Support/siren-guard/config.json';
    if (opts.defaults) {
      for (const k of Object.keys(opts.defaults)) {
        this._data[k] = opts.defaults[k];
      }
    }
    lastInstance = this;
  }
  get(key) {
    return this._data[key];
  }
  set(key, val) {
    this._data[key] = val;
  }
  clear() {
    this._data = {};
  }
}

await mock.module('electron-store', () => ({ default: StoreStub }));

const store = await import('../store.js');

const initialSnapshot = lastInstance
  ? JSON.parse(JSON.stringify(lastInstance._data))
  : {};

function restoreDefaults() {
  lastInstance._data = JSON.parse(JSON.stringify(initialSnapshot));
}

function setRawTriggers(value) {
  lastInstance._data.triggers = value;
}

beforeEach(() => {
  restoreDefaults();
});

test('getStorePath returns a non-empty string path', () => {
  const p = store.getStorePath();
  expect(typeof p).toBe('string');
  expect(p.length).toBeGreaterThan(0);
  expect(p.endsWith('config.json')).toBe(true);
});

test('defaultTriggersArray returns all triggers with required fields', () => {
  const arr = store.defaultTriggersArray();
  expect(Array.isArray(arr)).toBe(true);
  expect(arr.length).toBe(4);
  expect(arr.find((t) => t.id === 'extension-guard')).toBeDefined();
  const idle = arr.find((t) => t.id === 'idle');
  const appDetection = arr.find((t) => t.id === 'app-detection');
  const websiteDetection = arr.find((t) => t.id === 'website-detection');
  expect(idle).toBeDefined();
  expect(idle.name).toBe('Idle-timer');
  expect(typeof idle.enabled).toBe('boolean');
  expect(typeof idle.thresholdSec).toBe('number');
  expect(appDetection).toBeDefined();
  expect(appDetection.name).toBe('App-detection');
  expect(typeof appDetection.enabled).toBe('boolean');
  expect(typeof appDetection.delaySec).toBe('number');
  expect(Array.isArray(appDetection.flaggedApps)).toBe(true);
  expect(websiteDetection).toBeDefined();
  expect(websiteDetection.name).toBe('Website-detection');
  expect(typeof websiteDetection.enabled).toBe('boolean');
  expect(typeof websiteDetection.delaySec).toBe('number');
  expect(Array.isArray(websiteDetection.targets)).toBe(true);
});

test('getTriggerConfig returns the default array shape', () => {
  const triggers = store.getTriggerConfig();
  expect(Array.isArray(triggers)).toBe(true);
  expect(triggers[0].id).toBe('idle');
  expect(triggers[1].id).toBe('app-detection');
  expect(triggers[2].id).toBe('website-detection');
});

test('setTriggerConfig ignores non-array input (guard)', () => {
  const before = store.getTriggerConfig();
  store.setTriggerConfig('not-an-array');
  store.setTriggerConfig({ id: 'idle' });
  store.setTriggerConfig(null);
  const after = store.getTriggerConfig();
  expect(after).toEqual(before);
});

test('getTriggerById returns matching trigger and undefined for unknown', () => {
  expect(store.getTriggerById('idle').id).toBe('idle');
  expect(store.getTriggerById('app-detection').id).toBe('app-detection');
  expect(store.getTriggerById('does-not-exist')).toBeUndefined();
});

test('getTriggerById returns undefined when triggers is not an array', () => {
  setRawTriggers('bad-shape');
  expect(store.getTriggerById('idle')).toBeUndefined();
});

test('setTriggerById merges partial and preserves untouched fields', () => {
  store.setTriggerById('idle', { enabled: true, thresholdSec: 120 });
  const idle = store.getTriggerById('idle');
  expect(idle.enabled).toBe(true);
  expect(idle.thresholdSec).toBe(120);
  expect(idle.name).toBe('Idle-timer');
  expect(idle.id).toBe('idle');
});

test('getFlaggedApps returns [] when app-detection has no flaggedApps', () => {
  store.setTriggerConfig([
    {
      id: 'idle',
      name: 'Idle-timer',
      enabled: false,
      thresholdSec: 300,
    },
    {
      id: 'app-detection',
      name: 'App-detection',
      enabled: false,
      delaySec: 10,
    },
  ]);
  expect(store.getFlaggedApps()).toEqual([]);
});

test('getFlaggedApps returns [] when app-detection trigger is missing', () => {
  store.setTriggerConfig([
    { id: 'idle', name: 'Idle-timer', enabled: false, thresholdSec: 300 },
  ]);
  expect(store.getFlaggedApps()).toEqual([]);
});

test('updateSettings merges triggers: updates existing by id, appends new', () => {
  store.updateSettings({
    triggers: [
      { id: 'idle', enabled: true, thresholdSec: 99 },
      { id: 'new-trigger', name: 'New', enabled: false },
    ],
  });
  const result = store.getTriggerConfig();
  expect(result.length).toBe(5);
  const idle = result.find((t) => t.id === 'idle');
  expect(idle.enabled).toBe(true);
  expect(idle.thresholdSec).toBe(99);
  expect(idle.name).toBe('Idle-timer');
  const appDetection = result.find((t) => t.id === 'app-detection');
  expect(appDetection).toBeDefined();
  expect(appDetection.delaySec).toBe(10);
  const newTrigger = result.find((t) => t.id === 'new-trigger');
  expect(newTrigger).toBeDefined();
  expect(newTrigger.name).toBe('New');
});

test('updateSettings ignores non-object partial without throwing', () => {
  const before = store.getTriggerConfig();
  store.updateSettings(null);
  store.updateSettings('string');
  store.updateSettings(undefined);
  expect(store.getTriggerConfig()).toEqual(before);
});

test('migrateTriggersSchema is a no-op when triggers already includes website-detection', () => {
  const before = store.getTriggerConfig();
  store.migrateTriggersSchema();
  expect(store.getTriggerConfig()).toEqual(before);
});

test('migrateTriggersSchema appends website-detection when missing from array', () => {
  store.setTriggerConfig([
    {
      id: 'idle',
      name: 'Idle-timer',
      enabled: false,
      thresholdSec: 300,
    },
    {
      id: 'app-detection',
      name: 'App-detection',
      enabled: false,
      delaySec: 10,
      flaggedApps: [],
    },
  ]);
  store.migrateTriggersSchema();
  const triggers = store.getTriggerConfig();
  expect(triggers.length).toBe(4);
  const website = triggers.find((t) => t.id === 'website-detection');
  expect(website).toBeDefined();
  expect(website.targets).toEqual([]);
  expect(triggers.find((t) => t.id === 'extension-guard').enabled).toBe(false);
  store.migrateTriggersSchema();
  expect(store.getTriggerConfig().length).toBe(4);
});

test('migrateTriggersSchema adds content rules to an older website-detection entry', () => {
  store.setTriggerConfig([
    { id: 'idle', name: 'Idle-timer', enabled: false, thresholdSec: 300 },
    {
      id: 'website-detection',
      name: 'Website-detection',
      enabled: true,
      delaySec: 10,
      targets: ['x.com'],
    },
    { id: 'extension-guard', name: 'Extension-guard', enabled: false },
  ]);
  store.migrateTriggersSchema();
  const website = store.getWebsiteDetectionTrigger();
  expect(website.targets).toEqual(['x.com']);
  expect(website.contentEnabled).toBe(false);
  expect(website.content.adultSignals).toBe(true);
  expect(website.content.keywords).toEqual([]);
  expect(store.getWebsiteContentRules()).toBeNull();
});

test('getWebsiteContentRules returns normalized rules only when both switches are on', () => {
  store.setWebsiteDetectionTrigger({
    enabled: true,
    contentEnabled: true,
    content: { sensitivity: 'high', keywords: [' Porn '] },
  });
  expect(store.getWebsiteContentRules()).toEqual({
    adultSignals: true,
    sensitivity: 'high',
    keywords: [{ term: 'porn', weight: 'weak' }],
    excludeWords: [],
    allowlist: [],
  });
  store.setWebsiteDetectionTrigger({ enabled: false });
  expect(store.getWebsiteContentRules()).toBeNull();
});

test('getWebsiteTargets returns [] when website-detection is missing', () => {
  store.setTriggerConfig([
    { id: 'idle', name: 'Idle-timer', enabled: false, thresholdSec: 300 },
    {
      id: 'app-detection',
      name: 'App-detection',
      enabled: false,
      delaySec: 10,
      flaggedApps: [],
    },
  ]);
  expect(store.getWebsiteTargets()).toEqual([]);
});

test('setWebsiteTargets persists targets on website-detection trigger', () => {
  store.setWebsiteTargets(['*.youtube.com', 'instagram.com']);
  expect(store.getWebsiteTargets()).toEqual(['*.youtube.com', 'instagram.com']);
});

test('getAllSettings includes websiteServerPort', () => {
  const all = store.getAllSettings();
  expect(all).toHaveProperty('websiteServerPort');
  expect(typeof all.websiteServerPort).toBe('number');
});

test('migrateTriggersSchema converts legacy object shape to array', () => {
  setRawTriggers({
    idle: { enabled: true, thresholdSec: 120 },
    appDetection: {
      enabled: true,
      delaySec: 5,
      flaggedApps: [{ name: 'X', bundleId: 'com.x' }],
    },
  });
  store.migrateTriggersSchema();
  const triggers = store.getTriggerConfig();
  expect(Array.isArray(triggers)).toBe(true);
  expect(triggers.length).toBe(2);
  expect(triggers[0].id).toBe('idle');
  expect(triggers[0].enabled).toBe(true);
  expect(triggers[0].thresholdSec).toBe(120);
  expect(triggers[0].name).toBe('Idle-timer');
  expect(triggers[1].id).toBe('app-detection');
  expect(triggers[1].enabled).toBe(true);
  expect(triggers[1].delaySec).toBe(5);
  expect(triggers[1].flaggedApps).toEqual([{ name: 'X', bundleId: 'com.x' }]);
});

test('migrateTriggersSchema applies defaults for falsy legacy fields', () => {
  setRawTriggers({
    idle: {},
    appDetection: { flaggedApps: 'not-an-array' },
  });
  store.migrateTriggersSchema();
  const triggers = store.getTriggerConfig();
  expect(triggers[0].enabled).toBe(false);
  expect(triggers[0].thresholdSec).toBe(300);
  expect(triggers[1].enabled).toBe(false);
  expect(triggers[1].delaySec).toBe(10);
  expect(Array.isArray(triggers[1].flaggedApps)).toBe(true);
  expect(triggers[1].flaggedApps).toEqual([]);
});

test('migrateTriggersSchema resets to defaults for object without idle/appDetection', () => {
  setRawTriggers({ foo: 'bar' });
  store.migrateTriggersSchema();
  const triggers = store.getTriggerConfig();
  expect(Array.isArray(triggers)).toBe(true);
  expect(triggers.length).toBe(4);
  expect(triggers[0].id).toBe('idle');
  expect(triggers[1].id).toBe('app-detection');
  expect(triggers[2].id).toBe('website-detection');
});

test('migrateTriggersSchema resets to defaults for non-object shape', () => {
  setRawTriggers('bad-string');
  store.migrateTriggersSchema();
  let triggers = store.getTriggerConfig();
  expect(Array.isArray(triggers)).toBe(true);
  expect(triggers.length).toBe(4);

  setRawTriggers(null);
  store.migrateTriggersSchema();
  triggers = store.getTriggerConfig();
  expect(Array.isArray(triggers)).toBe(true);
  expect(triggers.length).toBe(4);
});

test('getAllSettings returns object with all expected keys', () => {
  const all = store.getAllSettings();
  expect(all).toBeDefined();
  expect(all).toHaveProperty('buttonPosition');
  expect(all).toHaveProperty('launchAtLogin');
  expect(all).toHaveProperty('startMinimized');
  expect(all).toHaveProperty('cancelWindowSeconds');
  expect(all).toHaveProperty('buttonOpacity');
  expect(all).toHaveProperty('buttonColor');
  expect(all).toHaveProperty('triggers');
  expect(Array.isArray(all.triggers)).toBe(true);
});

test('resetSettings clears the store so triggers become undefined', () => {
  store.resetSettings();
  expect(store.getTriggerConfig()).toBeUndefined();
  expect(store.getButtonColor()).toBeUndefined();
});

test('default reminder and safeApp shapes match break-the-loop spec', () => {
  const reminder = store.getReminder();
  expect(reminder.mediaType).toBeNull();
  expect(reminder.mediaPath).toBeNull();
  expect(reminder.caption).toBe('');
  expect(reminder.minWatchSec).toBe(store.MIN_WATCH_SEC);

  const safeApp = store.getSafeApp();
  expect(safeApp.name).toBeNull();
  expect(safeApp.bundleId).toBeNull();
  expect(store.getConfirmationPhrase()).toBe('');
  expect(store.getOverrideLog()).toEqual([]);
});

test('duration constants export fixed defaults in seconds', () => {
  expect(store.RE_ENTRY_BLOCK_SEC).toBe(900);
  expect(store.ESCALATION_WINDOW_SEC).toBe(900);
  expect(store.MIN_WATCH_SEC).toBe(10);
});

test('reminder and safeApp accessors round-trip partial updates', () => {
  store.setReminder({ mediaType: 'image', caption: 'Focus' });
  expect(store.getReminder().mediaType).toBe('image');
  expect(store.getReminder().caption).toBe('Focus');
  expect(store.getReminder().minWatchSec).toBe(10);

  store.setSafeApp({ name: 'Notes', bundleId: 'com.apple.Notes' });
  expect(store.getSafeApp().name).toBe('Notes');
  expect(store.getSafeApp().bundleId).toBe('com.apple.Notes');
});

test('appendOverrideLog appends timestamped entries', () => {
  store.appendOverrideLog({ kind: 'disable-trigger', timestamp: 1000 });
  store.appendOverrideLog({ kind: 'quit-app' });
  const log = store.getOverrideLog();
  expect(log.length).toBe(2);
  expect(log[0]).toEqual({ timestamp: 1000, kind: 'disable-trigger' });
  expect(log[1].kind).toBe('quit-app');
  expect(typeof log[1].timestamp).toBe('number');
});

test('getReminderMediaDir resolves under userData', () => {
  const dir = store.getReminderMediaDir('/tmp/siren-test');
  expect(dir).toBe('/tmp/siren-test/reminder-media');
});

test('ensureReminderMediaDir creates directory', () => {
  const mkdirCalls = [];
  const originalMkdir = require('fs').mkdirSync;
  require('fs').mkdirSync = (dir, opts) => {
    mkdirCalls.push({ dir, opts });
  };
  try {
    const dir = store.ensureReminderMediaDir('/tmp/siren-test');
    expect(dir).toBe('/tmp/siren-test/reminder-media');
    expect(mkdirCalls).toEqual([
      { dir: '/tmp/siren-test/reminder-media', opts: { recursive: true } },
    ]);
  } finally {
    require('fs').mkdirSync = originalMkdir;
  }
});

test('updateSettings merges break-the-loop keys', () => {
  store.updateSettings({
    reminder: { mediaType: 'video', mediaPath: 'clip.mp4' },
    safeApp: { name: 'Safari' },
    confirmationPhrase: 'break the loop',
    overrideLog: [{ timestamp: 1, kind: 'override' }],
  });
  const all = store.getAllSettings();
  expect(all.reminder.mediaType).toBe('video');
  expect(all.reminder.mediaPath).toBe('clip.mp4');
  expect(all.safeApp.name).toBe('Safari');
  expect(all.confirmationPhrase).toBe('break the loop');
  expect(all.overrideLog).toEqual([{ timestamp: 1, kind: 'override' }]);
});

test('getAllSettings includes break-the-loop keys', () => {
  const all = store.getAllSettings();
  expect(all).toHaveProperty('reminder');
  expect(all).toHaveProperty('safeApp');
  expect(all).toHaveProperty('confirmationPhrase');
  expect(all).toHaveProperty('overrideLog');
});

test('startPause accepts only the allowed durations', () => {
  const now = 1_000_000;
  expect(store.PAUSE_OPTIONS_MIN).toEqual([5, 10, 15, 20, 30]);
  expect(store.startPause(45, now)).toBeNull();
  expect(store.startPause(0, now)).toBeNull();
  expect(store.startPause('abc', now)).toBeNull();
  expect(store.isMonitoringPaused(now)).toBe(false);
  for (const mins of [5, 10, 15, 20, 30]) {
    expect(store.startPause(mins, now)).toBe(now + mins * 60_000);
  }
});

test('pause expires and is cleared on read', () => {
  const now = 1_000_000;
  store.startPause(5, now);
  expect(store.isMonitoringPaused(now + 4 * 60_000)).toBe(true);
  expect(store.isMonitoringPaused(now + 5 * 60_000)).toBe(false);
  expect(lastInstance._data.pausedUntil).toBeNull();
});

test('a stored pause longer than 30 minutes is rejected', () => {
  const now = Date.now();
  lastInstance._data.pausedUntil = now + 2 * 60 * 60_000;
  expect(store.getPausedUntil(now)).toBeNull();
  expect(store.isMonitoringPaused(now)).toBe(false);
});

test('clearPause resumes monitoring immediately', () => {
  const now = Date.now();
  store.startPause(10, now);
  store.clearPause();
  expect(store.isMonitoringPaused(now)).toBe(false);
});

test('updateSettings cannot set a pause', () => {
  store.updateSettings({ pausedUntil: Date.now() + 10 * 60_000 });
  expect(store.isMonitoringPaused()).toBe(false);
});

test('pairing defaults are off, on port 45118, with no Android apps', () => {
  expect(store.getPairingLanEnabled()).toBe(false);
  expect(store.getPairingSecret()).toBe('');
  expect(store.getPairingLanPort()).toBe(45118);
  expect(store.getPairingLanPort()).not.toBe(store.getWebsiteServerPort());
  expect(store.getFlaggedAndroidApps()).toEqual([]);
  const all = store.getAllSettings();
  expect(all.pairingLanEnabled).toBe(false);
  expect(all.pairingLanPort).toBe(45118);
  expect(Array.isArray(all.flaggedAndroidApps)).toBe(true);
});

test('enabling LAN pairing generates a 32-hex secret', () => {
  store.setPairingLanEnabled(true);
  expect(store.getPairingLanEnabled()).toBe(true);
  expect(store.getPairingSecret()).toMatch(/^[0-9a-f]{32}$/);
});

test('regeneratePairingSecret replaces the previous 32-hex value', () => {
  store.setPairingLanEnabled(true);
  const first = store.getPairingSecret();
  const second = store.regeneratePairingSecret();
  expect(second).toMatch(/^[0-9a-f]{32}$/);
  expect(second).not.toBe(first);
  expect(store.getPairingSecret()).toBe(second);
  expect(store.getPairingLanEnabled()).toBe(true);
});

test('setPairingLanPort refuses the extension loopback port', () => {
  store.setPairingLanPort(store.getWebsiteServerPort());
  expect(store.getPairingLanPort()).toBe(45118);
  store.setPairingLanPort(46000);
  expect(store.getPairingLanPort()).toBe(46000);
});

test('flaggedAndroidApps keeps only package identities and dedupes', () => {
  store.setFlaggedAndroidApps([
    { displayName: 'YouTube', packageName: 'com.google.android.youtube' },
    { name: 'Safari', bundleId: 'com.apple.Safari' },
    { displayName: 'YouTube duplicate', packageName: 'com.google.android.youtube' },
    { displayName: '', packageName: 'com.reddit.frontpage' },
    { displayName: 'Bad', packageName: 'not a package' },
  ]);
  const apps = store.getFlaggedAndroidApps();
  expect(apps.length).toBe(2);
  expect(apps[0]).toEqual({
    displayName: 'YouTube',
    packageName: 'com.google.android.youtube',
  });
  expect(apps[1]).toEqual({
    displayName: 'com.reddit.frontpage',
    packageName: 'com.reddit.frontpage',
  });
  expect(JSON.stringify(apps)).not.toContain('bundleId');
  expect(JSON.stringify(apps)).not.toContain('com.apple.Safari');
});

test('flaggedAndroidApps accepts name as a displayName alias', () => {
  store.setFlaggedAndroidApps([
    { name: 'YouTube', packageName: 'com.google.android.youtube' },
  ]);
  expect(store.getFlaggedAndroidApps()).toEqual([
    { displayName: 'YouTube', packageName: 'com.google.android.youtube' },
  ]);
});

test('reminder.breathingWindowSec defaults to 5 (FR-005)', () => {
  expect(store.defaultReminder().breathingWindowSec).toBe(5);
  expect(store.getReminder().breathingWindowSec).toBe(5);
});

test('a whole breathing window of 1-30 sets, persists and reads back (FR-005)', () => {
  for (const value of [1, 12, 30]) {
    store.setReminder({ breathingWindowSec: value });
    expect(store.getReminder().breathingWindowSec).toBe(value);
    expect(lastInstance._data.reminder.breathingWindowSec).toBe(value);
  }
});

test('out-of-range or non-integer breathing windows are refused and keep the last valid value (FR-006)', () => {
  store.setReminder({ breathingWindowSec: 12 });
  for (const bad of [0, 45, 2.5, 'abc', null]) {
    store.setReminder({ breathingWindowSec: bad });
    expect(store.getReminder().breathingWindowSec).toBe(12);
    expect(lastInstance._data.reminder.breathingWindowSec).toBe(12);
  }
});

test('resetSettings returns the breathing window to the default 5 (FR-005)', () => {
  store.setReminder({ breathingWindowSec: 12 });
  expect(store.getReminder().breathingWindowSec).toBe(12);
  store.resetSettings();
  expect(store.getReminder().breathingWindowSec).toBe(5);
});

test('updateSettings persists pairing and Android app fields', () => {
  store.updateSettings({
    pairingLanEnabled: true,
    pairingLanPort: 46001,
    flaggedAndroidApps: [
      { displayName: 'TikTok', packageName: 'com.zhiliaoapp.musically' },
    ],
  });
  expect(store.getPairingLanEnabled()).toBe(true);
  expect(store.getPairingSecret()).toMatch(/^[0-9a-f]{32}$/);
  expect(store.getPairingLanPort()).toBe(46001);
  expect(store.getFlaggedAndroidApps()).toEqual([
    { displayName: 'TikTok', packageName: 'com.zhiliaoapp.musically' },
  ]);
});

const EIGHT_TOGGLES = [
  'hideHomeFeed',
  'hideSidebarRecommendations',
  'hideEndScreenFeed',
  'hideEndScreenCard',
  'hideShorts',
];
const THREE_TOGGLES = ['followingOnly', 'hideReelsTab', 'hideExploreTab'];
const DEFAULT_ALLOWED = [
  { id: '@fireship', label: '@Fireship', aliases: [] },
  { id: '@jadimirmirani', label: '@JadiMirmirani', aliases: [] },
  { id: '@networkchuck', label: '@NetworkChuck', aliases: [] },
];

test('distractionControls defaults to the full eight keys, all true', () => {
  const controls = store.getDistractionControls();
  expect(Object.keys(controls).sort()).toEqual(['instagram', 'youtube']);
  expect(Object.keys(controls.youtube).sort()).toEqual(
    [...EIGHT_TOGGLES].sort()
  );
  expect(Object.keys(controls.instagram).sort()).toEqual(
    [...THREE_TOGGLES].sort()
  );
  for (const key of EIGHT_TOGGLES) {
    expect(controls.youtube[key]).toBe(true);
  }
  for (const key of THREE_TOGGLES) {
    expect(controls.instagram[key]).toBe(true);
  }
  expect(store.getAllowedChannels()).toEqual(DEFAULT_ALLOWED);
  expect(store.getBlockedChannels()).toEqual([]);
});

test('getAllSettings exposes the distraction keys and a per-site partial updateSettings deep-merges', () => {
  const all = store.getAllSettings();
  expect(all.distractionControls.youtube.hideShorts).toBe(true);
  expect(all.allowedChannels).toEqual(DEFAULT_ALLOWED);
  expect(all.blockedChannels).toEqual([]);

  store.updateSettings({
    distractionControls: { youtube: { hideShorts: false } },
  });
  const after = store.getAllSettings();
  expect(after.distractionControls.youtube.hideShorts).toBe(false);
  // The other seven keys are untouched by the per-site partial merge.
  expect(after.distractionControls.youtube.hideHomeFeed).toBe(true);
  expect(after.distractionControls.youtube.hideSidebarRecommendations).toBe(
    true
  );
  expect(after.distractionControls.youtube.hideEndScreenFeed).toBe(true);
  expect(after.distractionControls.youtube.hideEndScreenCard).toBe(true);
  expect(after.distractionControls.instagram).toEqual({
    followingOnly: true,
    hideReelsTab: true,
    hideExploreTab: true,
  });
  expect(store.getAllSettings().distractionControls.youtube.hideShorts).toBe(
    false
  );
});

test('updateSettings({ allowedChannels }) round-trips through normalization', () => {
  store.updateSettings({
    allowedChannels: [
      { id: '@name', label: '@Name', aliases: [] },
      'youtube.com/@other',
      'not a channel',
    ],
  });
  const list = store.getAllowedChannels();
  expect(list.map((entry) => entry.id)).toEqual(['@name', '@other']);
  expect(store.getAllSettings().allowedChannels).toEqual(list);
});

test('setAllowedChannels normalizes and token-deduplicates on write', () => {
  store.setAllowedChannels([
    { id: '@name', label: '@name', aliases: [] },
    { id: '@Name', label: '@Name', aliases: [] },
    { id: 'C:legacy', label: 'legacy', aliases: ['@name'] },
    { id: '', label: 'nope', aliases: [] },
    null,
    'youtube.com/@name',
  ]);
  const list = store.getAllowedChannels();
  // Every token resolves to the earliest entry: @Name (case) and the
  // youtube.com/@name string collapse into @name, and C:legacy — whose
  // alias collides — is absorbed into that same single entry.
  expect(list).toEqual([
    { id: '@name', label: '@name', aliases: ['C:legacy'] },
  ]);
});

test('an explicit empty allowedChannels list is preserved (blocks every attributed channel)', () => {
  store.updateSettings({ allowedChannels: [] });
  expect(store.getAllowedChannels()).toEqual([]);
  expect(store.getDistractionRules().allowedChannels).toEqual([]);
});

test('missing or corrupt allowedChannels storage falls back to the seeded defaults', () => {
  lastInstance._data.allowedChannels = undefined;
  expect(store.getAllowedChannels()).toEqual(DEFAULT_ALLOWED);
  lastInstance._data.allowedChannels = 'not-an-array';
  expect(store.getAllowedChannels()).toEqual(DEFAULT_ALLOWED);
});

test('blockedChannels defaults to empty and round-trips through normalization', () => {
  expect(store.getBlockedChannels()).toEqual([]);
  expect(store.getDistractionRules().blockedChannels).toEqual([]);

  store.updateSettings({
    blockedChannels: [
      { id: '@blocked', label: '@Blocked', aliases: [] },
      'youtube.com/@other',
      'not a channel',
    ],
  });
  const list = store.getBlockedChannels();
  expect(list.map((entry) => entry.id)).toEqual(['@blocked', '@other']);
  expect(store.getAllSettings().blockedChannels).toEqual(list);
  expect(store.getDistractionRules().blockedChannels).toEqual(list);

  // Missing/corrupt storage reads back as an empty list.
  lastInstance._data.blockedChannels = undefined;
  expect(store.getBlockedChannels()).toEqual([]);
  lastInstance._data.blockedChannels = 'not-an-array';
  expect(store.getBlockedChannels()).toEqual([]);
});

test('learnChannelAlias also merges entries on the blocked channels list', () => {
  store.setBlockedChannels([{ id: '@blocked', label: '@blocked', aliases: [] }]);
  const result = store.learnChannelAlias({
    handle: '@blocked',
    channelId: 'UC:UCblockedchannel012345',
  });
  expect(result.changed).toBe(true);
  const list = store.getBlockedChannels();
  expect(list.length).toBe(1);
  expect(list[0].aliases).toEqual(['UC:UCblockedchannel012345']);
});

test('a stored distraction payload reads back whole (missing keys restored)', () => {
  lastInstance._data.distractionControls = {
    youtube: { hideShorts: false, unknownKey: true },
    bogusSite: { hideHomeFeed: false },
  };
  const controls = store.getDistractionControls();
  expect(controls.youtube.hideShorts).toBe(false);
  expect(controls.youtube.hideHomeFeed).toBe(true);
  expect(controls.youtube.unknownKey).toBeUndefined();
  expect(controls.bogusSite).toBeUndefined();
  expect(Object.keys(controls.instagram).length).toBe(3);
});

test('resetSettings returns all eight toggles on and the default allowlist (FR-003)', () => {
  store.updateSettings({
    distractionControls: {
      youtube: { hideShorts: false },
      instagram: { followingOnly: false },
    },
    allowedChannels: [{ id: '@name', label: '@name', aliases: [] }],
    blockedChannels: [{ id: '@blocked', label: '@blocked', aliases: [] }],
  });
  expect(store.getDistractionControls().youtube.hideShorts).toBe(false);
  expect(store.getAllowedChannels().length).toBe(1);
  expect(store.getBlockedChannels().length).toBe(1);

  store.resetSettings();
  const controls = store.getDistractionControls();
  for (const key of EIGHT_TOGGLES) {
    expect(controls.youtube[key]).toBe(true);
  }
  for (const key of THREE_TOGGLES) {
    expect(controls.instagram[key]).toBe(true);
  }
  expect(store.getAllowedChannels()).toEqual(DEFAULT_ALLOWED);
  expect(store.getBlockedChannels()).toEqual([]);
});

test('learnChannelAlias merges a handle/UC pair into one persisted entry', () => {
  store.setAllowedChannels([
    { id: '@name', label: '@name', aliases: [] },
    { id: 'UC:UCabcdefghijklmnopqrstuv', label: 'UC…', aliases: [] },
  ]);
  expect(store.getAllowedChannels().length).toBe(2);

  const result = store.learnChannelAlias({
    handle: '@name',
    channelId: 'UC:UCabcdefghijklmnopqrstuv',
  });
  expect(result.changed).toBe(true);

  const list = store.getAllowedChannels();
  expect(list.length).toBe(1);
  expect(list[0].id).toBe('@name');
  expect(list[0].label).toBe('@name');
  expect(list[0].aliases).toContain('UC:UCabcdefghijklmnopqrstuv');
  // The merged list is what /sites serves.
  expect(store.getDistractionRules().allowedChannels).toEqual(list);
  expect(store.getAllSettings().allowedChannels).toEqual(list);
});

test('learnChannelAlias extends the allowlist to the other form of an allowed channel', () => {
  store.setAllowedChannels([{ id: '@name', label: '@name', aliases: [] }]);
  const result = store.learnChannelAlias({
    handle: '@name',
    channelId: 'UC:UCabcdefghijklmnopqrstuv',
  });
  expect(result.changed).toBe(true);
  const list = store.getAllowedChannels();
  expect(list.length).toBe(1);
  expect(list[0].aliases).toEqual(['UC:UCabcdefghijklmnopqrstuv']);
});

test('learnChannelAlias is a no-op for invalid or non-allowlisted pairs', () => {
  store.setAllowedChannels([{ id: '@name', label: '@name', aliases: [] }]);
  const before = JSON.stringify(store.getAllowedChannels());

  expect(store.learnChannelAlias({ handle: '@name' }).changed).toBe(false);
  expect(store.learnChannelAlias(null).changed).toBe(false);
  expect(store.learnChannelAlias({}).changed).toBe(false);
  expect(
    store.learnChannelAlias({
      handle: '@other',
      channelId: 'UC:UCabcdefghijklmnopqrstuv',
    }).changed
  ).toBe(false);
  expect(store.learnChannelAlias({ handle: '@name', channelId: '@name' }).changed).toBe(
    false
  );

  expect(JSON.stringify(store.getAllowedChannels())).toBe(before);
});

// T052: every pair of the four URL forms collapses to ONE persisted entry
// through the store merge — FR-006's single-entry rule beyond handle+UC.
test('T052: learnChannelAlias merges the four URL forms into one persisted entry', () => {
  // `/c/name` ↔ `@handle`
  store.setAllowedChannels([{ id: '@name', label: '@name', aliases: [] }]);
  let result = store.learnChannelAlias({
    handle: 'C:legacy',
    channelId: '@name',
  });
  expect(result.changed).toBe(true);
  let list = store.getAllowedChannels();
  expect(list.length).toBe(1);
  expect(list[0].id).toBe('@name');
  expect(list[0].aliases).toContain('C:legacy');

  // `/user/name` ↔ `/channel/UC…`
  store.setAllowedChannels([
    { id: 'USER:legacy', label: 'USER:legacy', aliases: [] },
  ]);
  result = store.learnChannelAlias({
    handle: 'USER:legacy',
    channelId: 'UC:UCabcdefghijklmnopqrstuv',
  });
  expect(result.changed).toBe(true);
  list = store.getAllowedChannels();
  expect(list.length).toBe(1);
  expect(list[0].id).toBe('USER:legacy');
  expect(list[0].aliases).toContain('UC:UCabcdefghijklmnopqrstuv');

  // `/c/name` ↔ `/user/name`: two allowlist entries collapse into one.
  store.setAllowedChannels([
    { id: 'C:one', label: 'C:one', aliases: [] },
    { id: 'USER:two', label: 'USER:two', aliases: [] },
  ]);
  expect(store.getAllowedChannels().length).toBe(2);
  result = store.learnChannelAlias({ handle: 'C:one', channelId: 'USER:two' });
  expect(result.changed).toBe(true);
  list = store.getAllowedChannels();
  expect(list.length).toBe(1);
  expect(list[0].id).toBe('C:one');
  expect(list[0].aliases).toContain('USER:two');
  // The merged list is what /sites serves.
  expect(store.getDistractionRules().allowedChannels).toEqual(list);
});

test('a mixed toggle state and a non-empty allowlist round-trip exactly (SC-005)', () => {
  const mixed = {
    youtube: {
      hideHomeFeed: false,
      hideSidebarRecommendations: true,
      hideEndScreenFeed: false,
      hideEndScreenCard: true,
      hideShorts: false,
    },
    instagram: {
      followingOnly: true,
      hideReelsTab: false,
      hideExploreTab: true,
    },
  };
  const list = [
    { id: '@name', label: '@name', aliases: ['UC:UCabcdefghijklmnopqrstuv'] },
  ];
  const blocked = [
    { id: '@blocked', label: '@blocked', aliases: [] },
  ];
  store.updateSettings({
    distractionControls: mixed,
    allowedChannels: list,
    blockedChannels: blocked,
  });

  const all = store.getAllSettings();
  expect(all.distractionControls).toEqual(mixed);
  expect(all.allowedChannels).toEqual(list);
  expect(all.blockedChannels).toEqual(blocked);
  // The sync artifact carries the same state (contracts §2).
  expect(store.getDistractionRules()).toEqual({
    toggles: mixed,
    allowedChannels: list,
    blockedChannels: blocked,
  });

  // Full reset returns every toggle to on and the default allowlist (FR-003).
  store.resetSettings();
  const reset = store.getAllSettings();
  for (const key of EIGHT_TOGGLES) {
    expect(reset.distractionControls.youtube[key]).toBe(true);
  }
  for (const key of THREE_TOGGLES) {
    expect(reset.distractionControls.instagram[key]).toBe(true);
  }
  expect(reset.allowedChannels).toEqual(DEFAULT_ALLOWED);
  expect(reset.blockedChannels).toEqual([]);
});
