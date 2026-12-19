import { test, expect, beforeEach } from 'bun:test';
import { createExtensionGuard } from '../extension-guard.js';

let clock;
let running;
let paused;
let config;
let lockCalls;
let lock;

function makeGuard() {
  return createExtensionGuard({
    now: () => clock,
    isBrowserRunning: async () => running,
    getConfig: () => config,
    isPaused: () => paused,
    lockOrchestration: lock,
  });
}

beforeEach(() => {
  clock = 1_000_000;
  running = true;
  paused = false;
  config = {
    enabled: true,
    graceSec: 90,
    browsers: [{ name: 'Google Chrome', bundleId: 'com.google.Chrome' }],
  };
  lockCalls = { arm: [], cancel: 0, armed: false, owners: [] };
  lock = {
    arm: (opts) => {
      lockCalls.arm.push(opts);
      lockCalls.armed = true;
    },
    cancel: (arg) => {
      lockCalls.cancel += 1;
      lockCalls.owners.push(arg && arg.owner);
      lockCalls.armed = false;
    },
    isArmed: () => lockCalls.armed,
  };
});

async function advance(guard, ms, step = 10_000) {
  for (let t = 0; t < ms; t += step) {
    clock += step;
    await guard.tick();
  }
}

test('no heartbeat after the grace period quits the browser', async () => {
  const guard = makeGuard();
  await guard.tick();
  await advance(guard, 80_000);
  expect(lockCalls.arm.length).toBe(0);
  await advance(guard, 20_000);
  expect(lockCalls.arm.length).toBe(1);
  expect(lockCalls.arm[0].triggerKind).toBe('extension-guard');
  expect(lockCalls.arm[0].context.app.bundleId).toBe('com.google.Chrome');
});

test('regular heartbeats keep the browser alive', async () => {
  const guard = makeGuard();
  await guard.tick();
  for (let i = 0; i < 30; i++) {
    guard.recordHeartbeat({ incognitoAllowed: true });
    await advance(guard, 30_000);
  }
  expect(lockCalls.arm.length).toBe(0);
});

test('heartbeats stopping (extension disabled) triggers after grace', async () => {
  const guard = makeGuard();
  await guard.tick();
  guard.recordHeartbeat({ incognitoAllowed: true });
  await advance(guard, 300_000);
  expect(lockCalls.arm.length).toBe(1);
});

test('incognito not allowed counts as unprotected', async () => {
  const guard = makeGuard();
  await guard.tick();
  for (let i = 0; i < 5; i++) {
    guard.recordHeartbeat({ incognitoAllowed: false });
    await advance(guard, 30_000);
  }
  expect(lockCalls.arm.length).toBe(1);
});

test('browser not running never triggers', async () => {
  running = false;
  const guard = makeGuard();
  await advance(guard, 600_000);
  expect(lockCalls.arm.length).toBe(0);
});

test('disabled or paused guard never triggers', async () => {
  config.enabled = false;
  let guard = makeGuard();
  await advance(guard, 600_000);
  expect(lockCalls.arm.length).toBe(0);

  config.enabled = true;
  config.pauseBehavior = 'pauseable'; // the paused half names the behavior
  paused = true;
  guard = makeGuard();
  await advance(guard, 600_000);
  expect(lockCalls.arm.length).toBe(0);
});

test('a long gap between ticks (sleep) restarts the grace period', async () => {
  const guard = makeGuard();
  await guard.tick();
  guard.recordHeartbeat({ incognitoAllowed: true });
  await advance(guard, 30_000);
  clock += 2 * 60 * 60_000; // Mac slept for two hours
  await guard.tick();
  expect(lockCalls.arm.length).toBe(0);
  guard.recordHeartbeat({ incognitoAllowed: true });
  await advance(guard, 30_000);
  expect(lockCalls.arm.length).toBe(0);
});

test('grace period is clamped to 45..300 seconds', async () => {
  config.graceSec = 100_000;
  const guard = makeGuard();
  await guard.tick();
  await advance(guard, 310_000);
  expect(lockCalls.arm.length).toBe(1);
});

test('re-arms after a cancelled lock once the grace period passes again', async () => {
  const guard = makeGuard();
  await guard.tick();
  await advance(guard, 100_000);
  expect(lockCalls.arm.length).toBe(1);
  lock.cancel();
  await advance(guard, 100_000);
  expect(lockCalls.arm.length).toBe(2);
});

test('not-pausable guard fires after its grace period while a pause is active (US2 scenario 8)', async () => {
  config.pauseBehavior = 'not-pausable';
  paused = true;
  const guard = makeGuard();
  await guard.tick();
  await advance(guard, 80_000);
  expect(lockCalls.arm.length).toBe(0);
  await advance(guard, 20_000);
  expect(lockCalls.arm.length).toBe(1);
  expect(lockCalls.arm[0].triggerKind).toBe('extension-guard');
});

test('onPauseStarted disarms a pauseable guard’s lock with its own owner', async () => {
  config.pauseBehavior = 'pauseable';
  const guard = makeGuard();
  await guard.tick();
  await advance(guard, 100_000);
  expect(lockCalls.arm.length).toBe(1);
  expect(lockCalls.armed).toBe(true);

  paused = true;
  guard.onPauseStarted();
  expect(lockCalls.cancel).toBe(1);
  expect(lockCalls.owners).toEqual(['extension-guard']);
  expect(lockCalls.armed).toBe(false);
});

test('onPauseStarted leaves a not-pausable guard’s lock alone (FR-009)', async () => {
  config.pauseBehavior = 'not-pausable';
  const guard = makeGuard();
  await guard.tick();
  await advance(guard, 100_000);
  expect(lockCalls.arm.length).toBe(1);

  paused = true;
  guard.onPauseStarted();
  expect(lockCalls.cancel).toBe(0);
  expect(lockCalls.armed).toBe(true);
});

test('onPauseEnded does not restart the grace period of a not-pausable guard (US5 scenario 4)', async () => {
  config.pauseBehavior = 'not-pausable';
  const guard = makeGuard();
  await guard.tick(); // grace period starts at t0
  paused = true;
  await advance(guard, 80_000); // still evaluating: not pausable
  expect(lockCalls.arm.length).toBe(0);
  paused = false;
  guard.onPauseEnded();
  await advance(guard, 10_000); // t0+90: fires on the original schedule
  expect(lockCalls.arm.length).toBe(1);
});

test('a pauseable guard gets a fresh grace period after the pause (FR-007)', async () => {
  config.pauseBehavior = 'pauseable';
  const guard = makeGuard();
  await guard.tick(); // t0: runningSince starts
  paused = true;
  guard.onPauseStarted(); // stops the guard and clears runningSince
  await advance(guard, 80_000);
  expect(lockCalls.arm.length).toBe(0);

  paused = false;
  guard.onPauseEnded(); // restarts the grace period
  await guard.tick(); // runningSince set again after the pause
  await advance(guard, 80_000);
  expect(lockCalls.arm.length).toBe(0); // the fresh window is not over yet
  await advance(guard, 20_000);
  expect(lockCalls.arm.length).toBe(1);
});

test('the module exports both pause handlers at module level', async () => {
  const mod = await import('../extension-guard.js');
  expect(typeof mod.onPauseStarted).toBe('function');
  expect(typeof mod.onPauseEnded).toBe('function');
});
