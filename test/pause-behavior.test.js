import { test, expect, mock, afterAll } from 'bun:test';

// Bun may load this file in any order relative to the other test files, so
// this file owns its store.js evaluation for its own duration: clear any
// lingering module mocks, bind our own electron-store stub (the same shape
// as the one in test/00-store.test.js) and re-evaluate store.js under it. In
// afterAll the require cache is handed back empty, so the next file that
// imports store.js gets a fresh evaluation against the mock it registers
// itself. The registered electron-store mock stays in place, so any later
// fresh evaluation binds this stub instead of the real electron-store and
// never touches a real settings file.
mock.restore();

const storePath = require.resolve('../store.js');

let lastInstance = null;

class StoreStub {
  constructor(opts = {}) {
    this._defaults = opts.defaults
      ? JSON.parse(JSON.stringify(opts.defaults))
      : {};
    this._data = JSON.parse(JSON.stringify(this._defaults));
    this.path =
      '/Users/test/Library/Application Support/siren-guard/config.json';
    lastInstance = this;
  }
  get(key) {
    return this._data[key];
  }
  set(key, val) {
    this._data[key] = val;
  }
  clear() {
    // electron-store's clear() leaves the defaults in place, so a settings
    // reset serves the default triggers again.
    this._data = JSON.parse(JSON.stringify(this._defaults));
  }
}

await mock.module('electron-store', () => ({ default: StoreStub }));
delete require.cache[storePath];
const store = await import('../store.js');
const {
  PAUSEABLE,
  NOT_PAUSABLE,
  PAUSE_BEHAVIORS,
  normalizePauseBehavior,
  isStoppedByPause,
  pauseBehaviorChanges,
} = await import('../pause-behavior.js');

afterAll(() => {
  delete require.cache[storePath];
});

// Writes a raw value into the store, bypassing setTriggerConfig's array
// guard, the same way test/00-store.test.js does.
function setRawTriggers(value) {
  lastInstance._data.triggers = value;
}

test('pause-behavior exports the two fixed values', () => {
  expect(PAUSEABLE).toBe('pauseable');
  expect(NOT_PAUSABLE).toBe('not-pausable');
  expect(PAUSE_BEHAVIORS).toEqual(['pauseable', 'not-pausable']);
});

test('normalizePauseBehavior reads pauseable only for that exact text', () => {
  expect(normalizePauseBehavior('pauseable')).toBe('pauseable');
  const others = [
    'not-pausable',
    '',
    'PAUSEABLE',
    'Pauseable',
    'pauseable ',
    ' pauseable',
    null,
    undefined,
    0,
    42,
    true,
    {},
    [],
  ];
  for (const value of others) {
    expect(normalizePauseBehavior(value)).toBe('not-pausable');
  }
});

test('reading an unrecognized value never throws and does not affect other triggers', () => {
  store.setTriggerConfig(store.defaultTriggersArray());
  const before = JSON.parse(JSON.stringify(store.getTriggerConfig()));
  const weird = { ...before[1], pauseBehavior: 'sometimes' };
  let result;
  expect(() => {
    result = isStoppedByPause(weird, true);
  }).not.toThrow();
  expect(result).toBe(false);
  expect(JSON.parse(JSON.stringify(store.getTriggerConfig()))).toEqual(before);
  expect(normalizePauseBehavior(weird.pauseBehavior)).toBe('not-pausable');
});

test('isStoppedByPause is true only for pauseable while a pause is active', () => {
  expect(isStoppedByPause({ pauseBehavior: 'pauseable' }, true)).toBe(true);
  expect(isStoppedByPause({ pauseBehavior: 'pauseable' }, false)).toBe(false);
  expect(isStoppedByPause({ pauseBehavior: 'not-pausable' }, true)).toBe(false);
  expect(isStoppedByPause({ pauseBehavior: 'not-pausable' }, false)).toBe(
    false
  );
  // A missing value reads as not-pausable (FR-002, FR-013).
  expect(isStoppedByPause({}, true)).toBe(false);
  expect(isStoppedByPause(undefined, true)).toBe(false);
  expect(isStoppedByPause({ pauseBehavior: 'yes' }, true)).toBe(false);
});

test('pauseBehaviorChanges reports each trigger whose mode changed', () => {
  const before = [
    { id: 'idle', pauseBehavior: 'not-pausable' },
    { id: 'app-detection', pauseBehavior: 'not-pausable' },
    { id: 'website-detection', pauseBehavior: 'pauseable' },
  ];
  const after = [
    { id: 'idle', pauseBehavior: 'pauseable' },
    { id: 'app-detection', pauseBehavior: 'not-pausable' },
    { id: 'website-detection', pauseBehavior: 'not-pausable' },
  ];
  expect(pauseBehaviorChanges(before, after)).toEqual([
    { id: 'idle', nowPauseable: true },
    { id: 'website-detection', nowPauseable: false },
  ]);
});

test('pauseBehaviorChanges returns an empty array when nothing changed', () => {
  const triggers = [
    { id: 'idle', pauseBehavior: 'not-pausable' },
    { id: 'app-detection', pauseBehavior: 'pauseable' },
  ];
  expect(pauseBehaviorChanges(triggers, triggers)).toEqual([]);
  expect(pauseBehaviorChanges([], [])).toEqual([]);
  expect(pauseBehaviorChanges(undefined, undefined)).toEqual([]);
});

test('pauseBehaviorChanges compares normalized values, not raw text', () => {
  const before = [{ id: 'idle', pauseBehavior: 'sometimes' }];
  const after = [{ id: 'idle', pauseBehavior: 'not-pausable' }];
  expect(pauseBehaviorChanges(before, after)).toEqual([]);
  expect(pauseBehaviorChanges(before, [{ id: 'idle' }])).toEqual([]);
  expect(
    pauseBehaviorChanges(after, [{ id: 'idle', pauseBehavior: 'pauseable' }])
  ).toEqual([{ id: 'idle', nowPauseable: true }]);
});

test('every trigger store.js builds defaults to not-pausable', () => {
  const defaults = store.defaultTriggersArray();
  expect(defaults.length).toBe(4);
  for (const trigger of defaults) {
    expect(trigger.pauseBehavior).toBe('not-pausable');
  }
  expect(store.defaultExtensionGuardTrigger().pauseBehavior).toBe(
    'not-pausable'
  );
});

test('migrateTriggersSchema builds every new trigger with not-pausable', () => {
  store.setTriggerConfig([
    { id: 'idle', name: 'Idle-timer', enabled: true, thresholdSec: 300 },
    {
      id: 'app-detection',
      name: 'App-detection',
      enabled: true,
      delaySec: 10,
      flaggedApps: [],
    },
  ]);
  store.migrateTriggersSchema();
  let triggers = store.getTriggerConfig();
  expect(triggers.length).toBe(4);
  // The entries it builds carry the default; carried entries are never
  // rewritten at startup and read as not-pausable (FR-002, FR-013).
  expect(
    triggers.find((t) => t.id === 'website-detection').pauseBehavior
  ).toBe('not-pausable');
  expect(
    triggers.find((t) => t.id === 'extension-guard').pauseBehavior
  ).toBe('not-pausable');
  for (const trigger of triggers) {
    expect(normalizePauseBehavior(trigger.pauseBehavior)).toBe('not-pausable');
    expect(isStoppedByPause(trigger, true)).toBe(false);
  }

  // The legacy object shape converts with the same default.
  setRawTriggers({
    idle: { enabled: true, thresholdSec: 120 },
    appDetection: { enabled: false },
  });
  store.migrateTriggersSchema();
  triggers = store.getTriggerConfig();
  expect(triggers.length).toBe(2);
  for (const trigger of triggers) {
    expect(trigger.pauseBehavior).toBe('not-pausable');
  }
});

test('migrateTriggersSchema preserves a stored pause behavior', () => {
  store.setTriggerConfig([
    { id: 'idle', name: 'Idle-timer', enabled: false, thresholdSec: 300 },
    {
      id: 'website-detection',
      name: 'Website-detection',
      enabled: true,
      delaySec: 10,
      targets: ['example.com'],
      pauseBehavior: 'pauseable',
    },
  ]);
  store.migrateTriggersSchema();
  const website = store.getWebsiteDetectionTrigger();
  expect(website.pauseBehavior).toBe('pauseable');
  expect(website.contentEnabled).toBe(false);
});

test('updateSettings persists a pauseBehavior merged by id and it reads back', () => {
  store.setTriggerConfig(store.defaultTriggersArray());
  store.updateSettings({
    triggers: [{ id: 'app-detection', pauseBehavior: 'pauseable' }],
  });
  // FR-003, FR-019 "saving": the value is stored with the trigger's other
  // settings and reads back on the next get.
  expect(store.getTriggerById('app-detection').pauseBehavior).toBe('pauseable');
  expect(store.getTriggerById('idle').pauseBehavior).toBe('not-pausable');
  const all = store.getTriggerConfig();
  expect(all.find((t) => t.id === 'app-detection').pauseBehavior).toBe(
    'pauseable'
  );

  store.updateSettings({
    triggers: [{ id: 'app-detection', pauseBehavior: 'not-pausable' }],
  });
  expect(store.getTriggerById('app-detection').pauseBehavior).toBe(
    'not-pausable'
  );
  // A save that does not touch the mode leaves it alone.
  store.updateSettings({
    triggers: [{ id: 'app-detection', delaySec: 5 }],
  });
  expect(store.getTriggerById('app-detection').pauseBehavior).toBe(
    'not-pausable'
  );
  expect(store.getTriggerById('app-detection').delaySec).toBe(5);
});

test('resetSettings returns every trigger to not-pausable (US3 scenario 4)', () => {
  store.setTriggerConfig(store.defaultTriggersArray().map((t) => ({
    ...t,
    pauseBehavior: 'pauseable',
  })));
  expect(store.getTriggerById('idle').pauseBehavior).toBe('pauseable');

  store.resetSettings();
  // The store's defaults are defaultTriggersArray(), so every trigger reads
  // back as not-pausable (FR-011, "defaultTriggersArray() and
  // defaultExtensionGuardTrigger() include pauseBehavior: 'not-pausable'").
  const triggers = store.getTriggerConfig();
  expect(triggers.length).toBe(4);
  for (const trigger of triggers) {
    expect(trigger.pauseBehavior).toBe('not-pausable');
  }
  expect(store.defaultExtensionGuardTrigger().pauseBehavior).toBe(
    'not-pausable'
  );
});

test('starting, ending and resuming a pause never modify the triggers array (FR-011, US3 scenarios 1-3)', () => {
  const triggers = store.defaultTriggersArray().map((t) => ({
    ...t,
    pauseBehavior: t.id === 'app-detection' ? 'pauseable' : 'not-pausable',
  }));
  store.setTriggerConfig(triggers);
  const before = JSON.parse(JSON.stringify(store.getTriggerConfig()));

  const until = store.startPause(5);
  expect(until).toBeGreaterThan(Date.now());
  expect(store.isMonitoringPaused()).toBe(true);
  // The value changes only through the settings window. Starting, ending or
  // resuming from a pause never writes to triggers.
  expect(JSON.parse(JSON.stringify(store.getTriggerConfig()))).toEqual(before);

  store.clearPause();
  expect(store.isMonitoringPaused()).toBe(false);
  expect(JSON.parse(JSON.stringify(store.getTriggerConfig()))).toEqual(before);

  // A second pause behaves the same: the stored mode is untouched.
  store.startPause(10);
  expect(JSON.parse(JSON.stringify(store.getTriggerConfig()))).toEqual(before);
  expect(store.getTriggerById('app-detection').pauseBehavior).toBe('pauseable');
  store.clearPause();
});
