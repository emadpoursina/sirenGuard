import { test, expect, mock, beforeEach, afterEach } from 'bun:test';

// Both pause modes for the Idle-timer trigger (US2 scenarios 1 and 2), the
// onPauseStarted() handler and the on/off switch (FR-006). The ioreg query
// is stubbed so no real system command runs.

let idleSeconds = 0;
let paused = false;
let config;
const lockCalls = { arm: 0, cancel: 0, armed: false, owners: [] };

// Bun's mock.module('child_process') does not intercept the CJS
// require('child_process') at the top of idle-trigger.js, so the exec used
// here is patched on the module object itself before the trigger is loaded
// and restored afterwards.
const childProcess = require('child_process');
const realExec = childProcess.exec;

function patchedExec(_cmd, cb) {
  cb(null, `    "HIDIdleTime" = ${Math.round(idleSeconds * 1e9)}\n`);
}

function applyMocks() {
  childProcess.exec = patchedExec;
  mock.module('../store.js', () => ({
    getIdleTrigger: () => config,
    isMonitoringPaused: () => paused,
  }));
  mock.module('../lock-orchestration.js', () => ({
    arm: (opts) => {
      lockCalls.arm += 1;
      lockCalls.armed = true;
      lockCalls.lastArm = opts;
    },
    cancel: (arg) => {
      lockCalls.cancel += 1;
      lockCalls.owners.push(arg && arg.owner);
      lockCalls.armed = false;
    },
    isArmed: () => lockCalls.armed,
  }));
}

async function loadTrigger() {
  const triggerPath = require.resolve('../idle-trigger.js');
  delete require.cache[triggerPath];
  return import('../idle-trigger.js');
}

beforeEach(async () => {
  mock.restore();
  applyMocks();
  idleSeconds = 60;
  paused = false;
  config = {
    enabled: true,
    thresholdSec: 10,
    pauseBehavior: 'not-pausable',
  };
  lockCalls.arm = 0;
  lockCalls.cancel = 0;
  lockCalls.armed = false;
  lockCalls.owners = [];
  lockCalls.lastArm = null;
});

afterEach(() => {
  childProcess.exec = realExec;
  mock.restore();
});

test('not-pausable idle trigger fires while a pause is active', async () => {
  paused = true;
  config.pauseBehavior = 'not-pausable';
  const trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
  expect(lockCalls.lastArm.triggerKind).toBe('idle');
});

test('idle trigger with no stored behavior fires while paused (default)', async () => {
  paused = true;
  delete config.pauseBehavior;
  const trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
});

test('pauseable idle trigger does not fire while a pause is active', async () => {
  paused = true;
  config.pauseBehavior = 'pauseable';
  const trigger = await loadTrigger();
  await trigger.tick();
  await trigger.tick();
  expect(lockCalls.arm).toBe(0);
});

test('idle trigger fires as usual when no pause is active', async () => {
  config.pauseBehavior = 'pauseable';
  const trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
});

test('onPauseStarted drops a pauseable trigger’s armed lock with its own owner', async () => {
  config.pauseBehavior = 'pauseable';
  const trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
  expect(lockCalls.armed).toBe(true);

  paused = true;
  trigger.onPauseStarted();
  expect(lockCalls.cancel).toBe(1);
  expect(lockCalls.owners).toEqual(['idle']);
  expect(lockCalls.armed).toBe(false);
});

test('onPauseStarted leaves a not-pausable trigger’s lock alone', async () => {
  config.pauseBehavior = 'not-pausable';
  const trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);

  paused = true;
  trigger.onPauseStarted();
  expect(lockCalls.cancel).toBe(0);
  expect(lockCalls.armed).toBe(true);
});

test('a disabled trigger never fires, whatever its pause behavior (FR-006)', async () => {
  config.enabled = false;
  config.pauseBehavior = 'not-pausable';
  let trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(0);

  paused = true;
  config.pauseBehavior = 'pauseable';
  trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(0);
});

test('a relaunch into a running pause starts pauseable triggers stopped and not-pausable ones running (US3 scenario 3)', async () => {
  // Constructed with the pause already active and no onPauseStarted() call,
  // exactly as after a relaunch: the poll-time check is the safety net.
  paused = true;

  config.pauseBehavior = 'pauseable';
  let trigger = await loadTrigger();
  await trigger.tick();
  await trigger.tick();
  expect(lockCalls.arm).toBe(0);

  config.pauseBehavior = 'not-pausable';
  trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
});

test('a pauseable trigger cancelled at pause start needs a fresh delay after the pause', async () => {
  config.pauseBehavior = 'pauseable';
  const trigger = await loadTrigger();
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);

  paused = true;
  trigger.onPauseStarted();
  expect(lockCalls.cancel).toBe(1);

  // Pause ends; the next poll starts over from a clean state.
  paused = false;
  await trigger.tick();
  expect(lockCalls.arm).toBe(2);
  expect(lockCalls.owners).toEqual(['idle']);
});
