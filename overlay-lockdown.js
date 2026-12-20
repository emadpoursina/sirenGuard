// Pure key classifier for the reminder-overlay lockdown
// (specs/003-harden-reminder-overlay/contracts/reminder-hardening-modules.md §2).
//
// Main process, plain CommonJS, no electron import — the blocked/passing
// matrix is a plain unit test (test/overlay-lockdown.test.js). The "overlay
// is active" condition is not this function's concern: reminder-overlay.js
// applies the filter only while its overlayActive flag is true.

'use strict';

// Electron's before-input-event keyboard types that represent a key press,
// including auto-repeated holds.
const KEY_DOWN_TYPES = new Set(['keyDown', 'rawKeyDown']);

function shouldBlockOverlayKey(input) {
  if (!input || typeof input !== 'object') {
    return false;
  }
  if (!KEY_DOWN_TYPES.has(input.type)) {
    return false;
  }

  const key = typeof input.key === 'string' ? input.key.toLowerCase() : '';

  // Escape, any modifiers — FR-006.
  if (key === 'escape' || input.keyCode === 27) {
    return true;
  }

  // The remaining blocked routes all need Cmd held.
  if (!input.meta) {
    return false;
  }

  // Cmd+W (close), Cmd+M (minimize), Cmd+H (Hide-route defense in depth) —
  // any shift or extra modifier still carries the same intent.
  if (key === 'w' || key === 'm' || key === 'h') {
    return true;
  }

  // Cmd+Ctrl+F is the macOS fullscreen toggle. Plain Cmd+F is browser Find
  // and Ctrl+F alone is not the fullscreen route — both pass.
  if (input.control && key === 'f') {
    return true;
  }

  return false;
}

module.exports = { shouldBlockOverlayKey };
