import { test, expect } from 'bun:test';

const harden = require('../renderer/reminder/harden.js');

// Returns rng values in order, cycling (deterministic injected randomness).
function seededRng(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

// ---------------------------------------------------------------------------
// Contract constants (contracts/reminder-hardening-modules.md §1)
// ---------------------------------------------------------------------------

test('module exposes exactly the contract constants', () => {
  expect(harden.REQUIRED_CLICKS_MIN).toBe(1);
  expect(harden.REQUIRED_CLICKS_MAX).toBe(10);
  expect(harden.POSITION_MARGIN_PX).toBe(48);
  expect(harden.BEEP_FREQUENCY_HZ).toBe(880);
  expect(harden.BEEP_DURATION_MS).toBe(180);
  expect(harden.BEEP_INTERVAL_MS).toBe(1000);
  expect(harden.BEEP_GAIN).toBe(0.4);
});

// ---------------------------------------------------------------------------
// US1: the drawn required click count (FR-001, SC-001)
// ---------------------------------------------------------------------------

test('drawRequiredClicks always returns an integer within 1-10 inclusive', () => {
  // Adversarial rng values: across and beyond the unit interval.
  const samples = [
    0,
    0.0999,
    0.1,
    0.5,
    0.9,
    0.9999999999999999,
    1,
    1.5,
    -0.5,
    Number.NaN,
  ];
  for (const value of samples) {
    const drawn = harden.drawRequiredClicks(() => value);
    expect(Number.isInteger(drawn)).toBe(true);
    expect(drawn).toBeGreaterThanOrEqual(1);
    expect(drawn).toBeLessThanOrEqual(10);
  }
});

test('drawRequiredClicks maps the unit range uniformly onto 1-10', () => {
  const rng = seededRng([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]);
  const drawn = Array.from({ length: 10 }, () =>
    harden.drawRequiredClicks(rng)
  );
  expect(drawn).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('across many draws every value in 1-10 appears with no fixed repeating sequence', () => {
  const drawn = Array.from({ length: 1000 }, () =>
    harden.drawRequiredClicks()
  );

  for (const n of drawn) {
    expect(Number.isInteger(n)).toBe(true);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(10);
  }

  // Whole range appears (SC-001).
  expect(new Set(drawn).size).toBe(10);

  // No fixed repeating sequence: the run is not periodic with any cycle
  // length 1-10 (a constant or cycling draw would be).
  for (let cycle = 1; cycle <= 10; cycle += 1) {
    let periodic = true;
    for (let i = cycle; i < drawn.length; i += 1) {
      if (drawn[i] !== drawn[i % cycle]) {
        periodic = false;
        break;
      }
    }
    expect(periodic).toBe(false);
  }
});

// ---------------------------------------------------------------------------
// US1: the click requirement (FR-002, FR-011, SC-002, SC-007)
// ---------------------------------------------------------------------------

test('createClickRequirement draws exactly once, at creation', () => {
  let calls = 0;
  const requirement = harden.createClickRequirement(() => {
    calls += 1;
    return 0.5;
  });
  expect(calls).toBe(1);
  requirement.registerClick();
  requirement.registerClick();
  // Clicks never redraw the count (one display = one draw).
  expect(calls).toBe(1);
});

test('registerClick returns false before the drawn count and true only on the completing click', () => {
  for (let required = 1; required <= 10; required += 1) {
    // (required - 1) / 10 maps onto the drawn value `required`.
    const requirement = harden.createClickRequirement(
      () => (required - 1) / 10
    );
    const results = [];
    for (let i = 0; i < required + 3; i += 1) {
      results.push(requirement.registerClick());
    }
    // Every click before the drawn count fails to complete.
    expect(results.slice(0, required - 1)).toEqual(
      Array(required - 1).fill(false)
    );
    // The drawn count completes it — every display is completable (FR-011).
    expect(results[required - 1]).toBe(true);
    // Exactly one completing click in the whole run (SC-007).
    expect(results.filter((r) => r === true).length).toBe(1);
  }
});

test('the requirement exposes no member besides registerClick (no count getter)', () => {
  const requirement = harden.createClickRequirement(() => 0);
  expect(Object.getOwnPropertyNames(requirement)).toEqual(['registerClick']);
  expect(typeof requirement.registerClick).toBe('function');
  // Nothing on the requirement carries a drawn or remaining count.
  for (const key of Object.getOwnPropertyNames(requirement)) {
    if (key === 'registerClick') continue;
    expect(typeof requirement[key]).not.toBe('number');
  }
});

// ---------------------------------------------------------------------------
// US3: the moving button placements (FR-004, FR-005, SC-003)
// ---------------------------------------------------------------------------

const VIEWPORT = {
  viewportWidth: 1440,
  viewportHeight: 900,
  buttonWidth: 100,
  buttonHeight: 40,
};
// With the 48 px default margin: left ∈ [48, 1292], top ∈ [48, 812].
const MIN_LEFT = 48;
const MAX_LEFT = 1440 - 100 - 48; // 1292
const MIN_TOP = 48;
const MAX_TOP = 900 - 40 - 48; // 812

test('placements are integers inside the 48 px-margin bounds, fully visible', () => {
  for (let i = 0; i < 500; i += 1) {
    const placement = harden.randomButtonPosition({ ...VIEWPORT });
    expect(Number.isInteger(placement.left)).toBe(true);
    expect(Number.isInteger(placement.top)).toBe(true);
    expect(placement.left).toBeGreaterThanOrEqual(MIN_LEFT);
    expect(placement.left).toBeLessThanOrEqual(MAX_LEFT);
    expect(placement.top).toBeGreaterThanOrEqual(MIN_TOP);
    expect(placement.top).toBeLessThanOrEqual(MAX_TOP);
    // Never past the viewport edge (the whole button stays on screen).
    expect(placement.left + VIEWPORT.buttonWidth).toBeLessThanOrEqual(
      VIEWPORT.viewportWidth
    );
    expect(placement.top + VIEWPORT.buttonHeight).toBeLessThanOrEqual(
      VIEWPORT.viewportHeight
    );
  }
});

test('an explicit margin overrides the default', () => {
  const placement = harden.randomButtonPosition(
    { ...VIEWPORT, margin: 10, previous: null },
    () => 0
  );
  expect(placement.left).toBe(10);
  expect(placement.top).toBe(10);
});

test('every chained placement differs from the previous one on at least one axis', () => {
  let previous = null;
  for (let i = 0; i < 300; i += 1) {
    const placement = harden.randomButtonPosition({ ...VIEWPORT, previous });
    if (previous) {
      expect(
        placement.left !== previous.left || placement.top !== previous.top
      ).toBe(true);
      expect(placement.left).toBeGreaterThanOrEqual(MIN_LEFT);
      expect(placement.left).toBeLessThanOrEqual(MAX_LEFT);
      expect(placement.top).toBeGreaterThanOrEqual(MIN_TOP);
      expect(placement.top).toBeLessThanOrEqual(MAX_TOP);
    }
    previous = placement;
  }
});

test('an adversarial constant rng still lands on a differing, in-bounds spot', () => {
  // rng 0.5 always redraws the same raw spot (left 670, top 430): the
  // bounded redraws are exhausted and the 1 px nudge must kick in.
  const previous = { left: 670, top: 430 };
  const placement = harden.randomButtonPosition(
    { ...VIEWPORT, previous },
    () => 0.5
  );
  // Differs from previous on at least one axis…
  expect(
    placement.left !== previous.left || placement.top !== previous.top
  ).toBe(true);
  expect(placement.left).toBe(671); // …via the 1 px nudge inside the bounds
  expect(placement.top).toBe(430);
  expect(placement.left).toBeGreaterThanOrEqual(MIN_LEFT);
  expect(placement.left).toBeLessThanOrEqual(MAX_LEFT);
});

test('the 1 px nudge wraps to the range minimum at its maximum', () => {
  // rng ~1 always redraws the top-right corner (left 1292, top 812).
  const previous = { left: MAX_LEFT, top: MAX_TOP };
  const placement = harden.randomButtonPosition(
    { ...VIEWPORT, previous },
    () => 0.9999999
  );
  expect(placement.left).toBe(MIN_LEFT); // wrapped, still in bounds
  expect(placement.top).toBe(MAX_TOP); // left changed first; top untouched
  expect(
    placement.left !== previous.left || placement.top !== previous.top
  ).toBe(true);
});

test('a viewport too small for the margins centers the button, never negative', () => {
  // 120x80 viewport, 100x60 button: no room for 48 px margins → center.
  const placement = harden.randomButtonPosition({
    viewportWidth: 120,
    viewportHeight: 80,
    buttonWidth: 100,
    buttonHeight: 60,
  });
  expect(placement.left).toBe(10);
  expect(placement.top).toBe(10);
  expect(placement.left).toBeGreaterThanOrEqual(0);
  expect(placement.top).toBeGreaterThanOrEqual(0);
  expect(placement.left + 100).toBeLessThanOrEqual(120);
  expect(placement.top + 60).toBeLessThanOrEqual(80);
});

test('a button larger than the viewport clamps to 0, never negative', () => {
  const placement = harden.randomButtonPosition({
    viewportWidth: 80,
    viewportHeight: 50,
    buttonWidth: 100,
    buttonHeight: 60,
  });
  expect(placement.left).toBe(0);
  expect(placement.top).toBe(0);
});

test('a degenerate axis centers while the healthy axis still randomizes', () => {
  const placement = harden.randomButtonPosition(
    {
      viewportWidth: 1440,
      viewportHeight: 80,
      buttonWidth: 100,
      buttonHeight: 60,
    },
    () => 0
  );
  expect(placement.top).toBe(10); // (80 - 60) / 2
  expect(placement.left).toBe(48); // rng 0 → the left range's minimum
  expect(placement.left).toBeGreaterThanOrEqual(MIN_LEFT);
  expect(placement.left).toBeLessThanOrEqual(MAX_LEFT);
});

test('placements span both halves of the overlay, left/right and top/bottom', () => {
  let previous = null;
  const lefts = [];
  const tops = [];
  for (let i = 0; i < 500; i += 1) {
    const placement = harden.randomButtonPosition({ ...VIEWPORT, previous });
    lefts.push(placement.left);
    tops.push(placement.top);
    previous = placement;
  }

  const midX = VIEWPORT.viewportWidth / 2;
  const midY = VIEWPORT.viewportHeight / 2;
  expect(lefts.some((left) => left < midX)).toBe(true);
  expect(lefts.some((left) => left >= midX)).toBe(true);
  expect(tops.some((top) => top < midY)).toBe(true);
  expect(tops.some((top) => top >= midY)).toBe(true);

  // Consecutive placements really move — on the left/right axis in
  // particular (the card's explicit ask) and on the vertical axis too.
  let leftMoved = false;
  let topMoved = false;
  for (let i = 1; i < lefts.length; i += 1) {
    if (lefts[i] !== lefts[i - 1]) leftMoved = true;
    if (tops[i] !== tops[i - 1]) topMoved = true;
  }
  expect(leftMoved).toBe(true);
  expect(topMoved).toBe(true);
});

// ---------------------------------------------------------------------------
// US4: the beep controller (FR-008, SC-005)
// ---------------------------------------------------------------------------

function beepHarness() {
  const tones = [];
  const intervals = [];
  const cleared = [];
  const controller = harden.createBeepController({
    playTone: () => {
      tones.push('tone');
    },
    setInterval: (fn, ms) => {
      intervals.push({ fn, ms });
      return intervals.length;
    },
    clearInterval: (id) => {
      cleared.push(id);
    },
  });
  return { controller, tones, intervals, cleared };
}

test('start plays a tone immediately, then one every BEEP_INTERVAL_MS', () => {
  const harness = beepHarness();
  harness.controller.start();
  expect(harness.tones.length).toBe(1);
  expect(harness.intervals.length).toBe(1);
  expect(harness.intervals[0].ms).toBe(harden.BEEP_INTERVAL_MS);
  expect(harness.intervals[0].ms).toBe(1000);

  harness.intervals[0].fn();
  expect(harness.tones.length).toBe(2);
  harness.intervals[0].fn();
  expect(harness.tones.length).toBe(3);
});

test('start is idempotent — a stray double-start cannot stack beep trains', () => {
  const harness = beepHarness();
  harness.controller.start();
  harness.controller.start();
  harness.controller.start();
  expect(harness.intervals.length).toBe(1);
  expect(harness.tones.length).toBe(1);
  harness.intervals[0].fn();
  expect(harness.tones.length).toBe(2);
});

test('stop clears the single interval and no tone can sound afterward', () => {
  const harness = beepHarness();
  harness.controller.start();
  harness.intervals[0].fn();
  expect(harness.tones.length).toBe(2);

  harness.controller.stop();
  expect(harness.cleared).toEqual([1]); // the one registered interval

  const before = harness.tones.length;
  // Even if a scheduler still fired the stale callback, nothing sounds.
  harness.intervals[0].fn();
  expect(harness.tones.length).toBe(before);
});

test('stop then start sounds again cleanly', () => {
  const harness = beepHarness();
  harness.controller.start();
  harness.controller.stop();
  harness.controller.start();

  expect(harness.tones.length).toBe(2); // one immediate tone per start
  expect(harness.intervals.length).toBe(2);
  expect(harness.cleared).toEqual([1]);
  harness.intervals[1].fn();
  expect(harness.tones.length).toBe(3);
});

test('stop without start is a no-op', () => {
  const harness = beepHarness();
  harness.controller.stop();
  expect(harness.cleared).toEqual([]);
  expect(harness.intervals.length).toBe(0);
  expect(harness.tones.length).toBe(0);
});

test('the controller shape and its default deps never throw', () => {
  const controller = harden.createBeepController();
  expect(typeof controller.start).toBe('function');
  expect(typeof controller.stop).toBe('function');
  // Default deps: the Web Audio player (absent under bun — must stay silent
  // and best-effort) and the global timers. Started then stopped at once so
  // no real interval outlives the test (story 4.5: muted/absent audio never
  // affects the reminder).
  controller.start();
  controller.stop();
});

test('the default tone player emits an 880 Hz / 180 ms / gain 0.4 sine, best-effort', () => {
  const events = [];
  const oscillators = [];
  let resumeCalls = 0;

  class FakeOscillator {
    constructor() {
      this.type = '';
      this.frequency = { value: 0 };
      this.onended = null;
    }
    connect() {}
    disconnect() {}
    start(at) {
      events.push({ kind: 'start', at });
    }
    stop(at) {
      events.push({ kind: 'stop', at });
    }
  }
  class FakeGainNode {
    constructor() {
      this.gain = {
        setValueAtTime: (value, at) => events.push({ kind: 'set', value, at }),
        exponentialRampToValueAtTime: (value, at) =>
          events.push({ kind: 'ramp', value, at }),
      };
    }
    connect() {}
    disconnect() {}
  }
  class FakeAudioContext {
    constructor() {
      this.currentTime = 5;
      this.state = 'interrupted'; // forces the resume() attempt
      this.destination = {};
    }
    createOscillator() {
      const oscillator = new FakeOscillator();
      oscillators.push(oscillator);
      return oscillator;
    }
    createGain() {
      return new FakeGainNode();
    }
    resume() {
      resumeCalls += 1;
      return Promise.resolve();
    }
  }

  const original = globalThis.AudioContext;
  try {
    // First: a constructor that throws (no audio device) stays silent and
    // never throws — and leaves the context cache unset for the next part.
    class ThrowingAudioContext {
      constructor() {
        throw new Error('no audio device');
      }
    }
    globalThis.AudioContext = ThrowingAudioContext;
    expect(() => harden.playTone()).not.toThrow();

    // Then: a real (fake) context receives the contract's tone.
    globalThis.AudioContext = FakeAudioContext;
    harden.playTone();

    const starts = events.filter((e) => e.kind === 'start');
    const stops = events.filter((e) => e.kind === 'stop');
    expect(starts.length).toBe(1);
    expect(stops.length).toBe(1);
    expect(starts[0].at).toBe(5);
    expect(stops[0].at).toBe(5 + harden.BEEP_DURATION_MS / 1000); // +0.18 s
    expect(resumeCalls).toBe(1); // interrupted context gets a resume attempt
    expect(oscillators[0].type).toBe('sine');
    expect(oscillators[0].frequency.value).toBe(harden.BEEP_FREQUENCY_HZ); // 880
    // The envelope reaches the fixed gain and fades back out.
    expect(
      events.some((e) => e.kind === 'ramp' && e.value === harden.BEEP_GAIN)
    ).toBe(true);
    expect(events.some((e) => e.kind === 'ramp' && e.value < 0.001)).toBe(true);

    // A second tone reuses the same lazily-created context.
    harden.playTone();
    expect(oscillators.length).toBe(2);
    expect(resumeCalls).toBe(2); // still not running → resume again
  } finally {
    if (original === undefined) {
      delete globalThis.AudioContext;
    } else {
      globalThis.AudioContext = original;
    }
  }
});
