// The two pause-behavior modes and the one rule that uses them.
//
// This module has no dependencies on purpose: the same file is loaded by the
// main process, by the pairing server (which must not pull in electron-store
// for its contract tests) and by the test suite on both branches, so a stored
// pause behavior means the same thing everywhere.

const PAUSEABLE = 'pauseable';
const NOT_PAUSABLE = 'not-pausable';
const PAUSE_BEHAVIORS = [PAUSEABLE, NOT_PAUSABLE];

// Reading rule: a stored pauseBehavior counts as "pauseable" only for that
// exact text. Every other value, including a missing field, reads as
// "not-pausable". Never throws (FR-002, FR-013).
function normalizePauseBehavior(value) {
  try {
    return value === PAUSEABLE ? PAUSEABLE : NOT_PAUSABLE;
  } catch {
    return NOT_PAUSABLE;
  }
}

// True only when a pause is active and this trigger's own mode is pauseable.
// The on/off switch is checked by the callers before this (FR-006).
function isStoppedByPause(trigger, pauseActive) {
  if (!pauseActive) {
    return false;
  }
  try {
    return normalizePauseBehavior(trigger?.pauseBehavior) === PAUSEABLE;
  } catch {
    return false;
  }
}

function normalizedAt(triggers, id) {
  const match = triggers.find((entry) => entry && entry.id === id);
  return normalizePauseBehavior(match ? match.pauseBehavior : undefined);
}

// One { id, nowPauseable } entry for each trigger whose normalized pause
// behavior differs between the two lists; an empty array when nothing changed.
// main.js uses this after a save to apply a mode change during a pause.
function pauseBehaviorChanges(beforeTriggers, afterTriggers) {
  try {
    const before = Array.isArray(beforeTriggers) ? beforeTriggers : [];
    const after = Array.isArray(afterTriggers) ? afterTriggers : [];

    const ids = [];
    after.forEach((entry) => {
      if (entry && entry.id && !ids.includes(entry.id)) {
        ids.push(entry.id);
      }
    });
    before.forEach((entry) => {
      if (entry && entry.id && !ids.includes(entry.id)) {
        ids.push(entry.id);
      }
    });

    const changes = [];
    ids.forEach((id) => {
      const was = normalizedAt(before, id);
      const now = normalizedAt(after, id);
      if (was !== now) {
        changes.push({ id, nowPauseable: now === PAUSEABLE });
      }
    });
    return changes;
  } catch {
    return [];
  }
}

module.exports = {
  PAUSEABLE,
  NOT_PAUSABLE,
  PAUSE_BEHAVIORS,
  normalizePauseBehavior,
  isStoppedByPause,
  pauseBehaviorChanges,
};
