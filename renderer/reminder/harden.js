// Hardening logic for the reminder overlay: the secret Continue click count,
// the moving button placements and the beep controller (contracts/reminder-
// hardening-modules.md). Dependency-free by design.
//
// Dual-mode (plan.md Complexity Tracking): the renderer loads this file as a
// classic <script> (no bundler, nodeIntegration: false), where it attaches
// `window.ReminderHarden`; bun tests require the same file as CommonJS.
'use strict';

const ReminderHarden = (function () {
  // All fixed; no setting, no toggle (spec Assumptions).
  const REQUIRED_CLICKS_MIN = 1;
  const REQUIRED_CLICKS_MAX = 10;
  const POSITION_MARGIN_PX = 48;
  const BEEP_FREQUENCY_HZ = 880;
  const BEEP_DURATION_MS = 180;
  const BEEP_INTERVAL_MS = 1000;
  const BEEP_GAIN = 0.4;

  // Bounded redraws before the differ-from-previous nudge (research.md §2).
  const POSITION_REDRAW_ATTEMPTS = 20;

  // Maps any rng value onto [0, 1): finite values clamp to the interval,
  // anything else (NaN) falls back to the range's minimum.
  function unitInterval(value) {
    if (!Number.isFinite(value)) {
      return 0;
    }
    return Math.min(Math.max(value, 0), 1 - Number.EPSILON);
  }

  // Uniform integer in [min, max] from a unit-interval rng draw.
  function randomIntBetween(rng, min, max) {
    if (max <= min) {
      return min;
    }
    return min + Math.floor(unitInterval(rng()) * (max - min + 1));
  }

  // FR-001: one uniform draw over the inclusive range 1-10.
  function drawRequiredClicks(rng = Math.random) {
    return randomIntBetween(rng, REQUIRED_CLICKS_MIN, REQUIRED_CLICKS_MAX);
  }

  // FR-002, SC-002: draws once at creation; registerClick() decrements the
  // remaining count and returns true only on the click that completes it.
  // No other member exists — the count is never exposed (FR-001).
  function createClickRequirement(rng = Math.random) {
    let remaining = drawRequiredClicks(rng);
    return {
      registerClick() {
        if (remaining <= 0) {
          return false;
        }
        remaining -= 1;
        return remaining === 0;
      },
    };
  }

  // FR-005, SC-003: a uniform integer placement inside the margin bounds
  // that always differs from `previous` on at least one axis (bounded
  // redraws, then a 1 px in-bounds nudge) whenever more than one position
  // exists. A viewport too small for the margins centers (never negative).
  function randomButtonPosition(opts = {}, rng = Math.random) {
    const {
      viewportWidth,
      viewportHeight,
      buttonWidth,
      buttonHeight,
      margin = POSITION_MARGIN_PX,
      previous = null,
    } = opts;

    const minX = margin;
    const maxX = viewportWidth - buttonWidth - margin;
    const minY = margin;
    const maxY = viewportHeight - buttonHeight - margin;

    // One axis: a normal draw when the range has room, else the degenerate
    // fallback — center the button, clamped to 0 so it is never negative.
    function drawAxis(min, max, viewport, size) {
      if (max >= min) {
        return randomIntBetween(rng, min, max);
      }
      return Math.max(0, Math.round((viewport - size) / 2));
    }

    let left = drawAxis(minX, maxX, viewportWidth, buttonWidth);
    let top = drawAxis(minY, maxY, viewportHeight, buttonHeight);

    const differsFromPrevious = (candidate) =>
      !previous ||
      candidate.left !== previous.left ||
      candidate.top !== previous.top;

    if (previous && !differsFromPrevious({ left, top })) {
      let attempts = 0;
      while (
        !differsFromPrevious({ left, top }) &&
        attempts < POSITION_REDRAW_ATTEMPTS
      ) {
        left = drawAxis(minX, maxX, viewportWidth, buttonWidth);
        top = drawAxis(minY, maxY, viewportHeight, buttonHeight);
        attempts += 1;
      }
    }

    if (previous && !differsFromPrevious({ left, top })) {
      // The rng is pathological: nudge 1 px inside the bounds, wrapping to
      // the range's minimum at its maximum — so a placement always differs
      // from its predecessor whenever the range offers more than one spot.
      const leftRange = maxX - minX + 1;
      if (leftRange > 1) {
        left = minX + ((left - minX + 1) % leftRange);
      }
      if (
        left === previous.left &&
        top === previous.top &&
        maxY - minY + 1 > 1
      ) {
        top = minY + ((top - minY + 1) % (maxY - minY + 1));
      }
    }

    return { left, top };
  }

  // Default tone player (contract §1): best-effort Web Audio — a lazy
  // AudioContext, a sine at BEEP_FREQUENCY_HZ for BEEP_DURATION_MS with a
  // BEEP_GAIN envelope, a resume() attempt when the context is not running
  // (audio output change mid-reminder). Every call is wrapped: muted or
  // absent audio is silent and never affects the reminder (story 4.5). The
  // system volume and mute state are never read or changed.
  let audioContext = null;

  function playTone() {
    try {
      const AudioContextCtor =
        typeof AudioContext !== 'undefined'
          ? AudioContext
          : typeof webkitAudioContext !== 'undefined'
            ? webkitAudioContext
            : null;
      if (!AudioContextCtor) {
        return;
      }
      if (!audioContext) {
        audioContext = new AudioContextCtor();
      }
      const context = audioContext;
      if (context.state !== 'running') {
        const resumed = context.resume();
        if (resumed && typeof resumed.catch === 'function') {
          resumed.catch(() => {});
        }
      }
      const startAt = context.currentTime;
      const durationSec = BEEP_DURATION_MS / 1000;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = BEEP_FREQUENCY_HZ;
      // Short attack/decay envelope so the tone never clicks.
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(BEEP_GAIN, startAt + 0.01);
      gain.gain.setValueAtTime(
        BEEP_GAIN,
        startAt + Math.max(0.02, durationSec - 0.02)
      );
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + durationSec);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(startAt);
      oscillator.stop(startAt + durationSec);
      oscillator.onended = () => {
        try {
          oscillator.disconnect();
          gain.disconnect();
        } catch {
          // Best-effort teardown.
        }
      };
    } catch {
      // Best-effort: a silent beep never blocks the reminder.
    }
  }

  // FR-008, SC-005: one beep train for the overlay's whole active period.
  // playTone / setInterval / clearInterval are injectable for tests.
  function createBeepController(deps = {}) {
    const tone = typeof deps.playTone === 'function' ? deps.playTone : playTone;
    const schedule =
      typeof deps.setInterval === 'function'
        ? deps.setInterval
        : (fn, ms) => setInterval(fn, ms);
    const unschedule =
      typeof deps.clearInterval === 'function'
        ? deps.clearInterval
        : (id) => clearInterval(id);

    let running = false;
    let timerId = null;

    return {
      start() {
        if (running) {
          return; // idempotent: a stray double-start stacks no train
        }
        running = true;
        tone();
        timerId = schedule(() => {
          if (!running) {
            return; // no tone can sound after stop()
          }
          tone();
        }, BEEP_INTERVAL_MS);
      },
      stop() {
        if (!running) {
          return;
        }
        running = false;
        unschedule(timerId);
        timerId = null;
      },
    };
  }

  return {
    REQUIRED_CLICKS_MIN,
    REQUIRED_CLICKS_MAX,
    POSITION_MARGIN_PX,
    BEEP_FREQUENCY_HZ,
    BEEP_DURATION_MS,
    BEEP_INTERVAL_MS,
    BEEP_GAIN,
    drawRequiredClicks,
    createClickRequirement,
    randomButtonPosition,
    createBeepController,
    playTone,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ReminderHarden;
}
if (typeof window !== 'undefined') {
  window.ReminderHarden = ReminderHarden;
}
