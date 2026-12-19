import { test, expect, mock, beforeEach, afterEach } from 'bun:test';

// Both pause modes for the App-detection trigger (US2 scenarios 3 and 4), a
// delay that keeps its original start across a pause (US2 scenario 9, US5
// scenario 3) and the pause handler. The osascript queries are stubbed so no
// real system command runs.

let frontmost;
let paused = false;
let config;
let appBlocked = false;
const lockCalls = { arm: 0, cancel: 0, armed: false, owners: [] };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Bun's mock.module('child_process') does not intercept the CJS
// require('child_process') at the top of app-detection-trigger.js, so the exec
// used here is patched on the module object itself before the trigger is
// loaded and restored afterwards.
const childProcess = require('child_process');
const realExec = childProcess.exec;

function patchedExec(cmd, cb) {
  if (cmd.includes('get bundle identifier of first process')) {
    cb(null, frontmost.bundleId ? `${frontmost.bundleId}\n` : '\n');
    return;
  }
  if (cmd.includes('get name of first process')) {
    cb(null, frontmost.name ? `${frontmost.name}\n` : '\n');
    return;
  }
  cb(new Error(`unexpected command: ${cmd}`));
}

function applyMocks() {
  childProcess.exec = patchedExec;
  mock.module('../store.js', () => ({
    getAppDetectionTrigger: () => config,
    isMonitoringPaused: () => paused,
  }));
  mock.module('../app-consequence-action.js', () => ({
    isAppBlocked: () => appBlocked,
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
  const triggerPath = require.resolve('../app-detection-trigger.js');
  delete require.cache[triggerPath];
  return import('../app-detection-trigger.js');
}

beforeEach(async () => {
  mock.restore();
  applyMocks();
  frontmost = { name: 'Notes', bundleId: 'com.apple.Notes' };
  paused = false;
  appBlocked = false;
  config = {
    enabled: true,
    delaySec: 0.05,
    flaggedApps: [{ name: 'Notes', bundleId: 'com.apple.Notes' }],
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

test('not-pausable app trigger fires with its normal delay while a pause is active', async () => {
  paused = true;
  config.pauseBehavior = 'not-pausable';
  const trigger = await loadTrigger();
  await trigger.tick();
  await sleep(80);
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
  expect(lockCalls.lastArm.triggerKind).toBe('app');
});

test('pauseable app trigger does not fire while a pause is active', async () => {
  paused = true;
  config.pauseBehavior = 'pauseable';
  const trigger = await loadTrigger();
  await trigger.tick();
  await sleep(80);
  await trigger.tick();
  await sleep(80);
  await trigger.tick();
  expect(lockCalls.arm).toBe(0);
});

test('app trigger fires as usual when no pause is active', async () => {
  config.pauseBehavior = 'pauseable';
  const trigger = await loadTrigger();
  await trigger.tick();
  await sleep(80);
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
});

test('a delay keeps its original start across a pause for a not-pausable trigger (US5 scenario 3)', async () => {
  config.delaySec = 0.3;
  config.pauseBehavior = 'not-pausable';
  const trigger = await loadTrigger();

  await trigger.tick(); // delay starts here
  await sleep(150);
  paused = true;
  await trigger.tick(); // still evaluating: not pausable
  await sleep(110);
  paused = false; // pause ends at ~260ms of the 300ms delay
  await trigger.tick();
  expect(lockCalls.arm).toBe(0); // not yet: the original start is kept

  await sleep(90);
  await trigger.tick(); // ~350ms: fires at the time originally expected
  expect(lockCalls.arm).toBe(1);
});

test('onPauseStarted drops a pauseable trigger’s delay and cancels its own lock', async () => {
  config.delaySec = 0.05;
  config.pauseBehavior = 'pauseable';
  const trigger = await loadTrigger();

  await trigger.tick();
  await sleep(80);
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
  expect(lockCalls.armed).toBe(true);

  paused = true;
  trigger.onPauseStarted();
  expect(lockCalls.cancel).toBe(1);
  expect(lockCalls.owners).toEqual(['app']);
  expect(lockCalls.armed).toBe(false);

  // The running delay was dropped: after the pause the full delay runs again.
  paused = false;
  await trigger.tick();
  await sleep(20);
  await trigger.tick();
  expect(lockCalls.arm).toBe(1); // still the old arm: delay restarted
  await sleep(60);
  await trigger.tick();
  expect(lockCalls.arm).toBe(2);
});

test('onPauseStarted leaves a not-pausable trigger’s delay and lock alone', async () => {
  config.delaySec = 0.2;
  config.pauseBehavior = 'not-pausable';
  const trigger = await loadTrigger();

  await trigger.tick();
  await sleep(60);
  paused = true;
  trigger.onPauseStarted();
  expect(lockCalls.cancel).toBe(0);

  // The delay keeps its original start and still fires during the pause.
  await sleep(180);
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
});

test('a disabled trigger never fires, whatever its pause behavior (FR-006)', async () => {
  config.enabled = false;
  config.pauseBehavior = 'not-pausable';
  const trigger = await loadTrigger();
  await trigger.tick();
  await sleep(80);
  await trigger.tick();
  expect(lockCalls.arm).toBe(0);
});

test('a relaunch into a running pause starts pauseable triggers stopped and not-pausable ones running (US3 scenario 3)', async () => {
  // Constructed with the pause already active and no onPauseStarted() call.
  paused = true;

  config.pauseBehavior = 'pauseable';
  let trigger = await loadTrigger();
  await trigger.tick();
  await sleep(80);
  await trigger.tick();
  expect(lockCalls.arm).toBe(0);

  config.pauseBehavior = 'not-pausable';
  trigger = await loadTrigger();
  await trigger.tick();
  await sleep(80);
  await trigger.tick();
  expect(lockCalls.arm).toBe(1);
});
