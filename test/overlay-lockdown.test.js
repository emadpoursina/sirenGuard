import { test, expect } from 'bun:test';

const { shouldBlockOverlayKey } = require('../overlay-lockdown.js');

// ---------------------------------------------------------------------------
// US2: the escape-action key matrix (contracts/reminder-hardening-modules.md §2)
// ---------------------------------------------------------------------------

test('every listed escape action is blocked on keydown', () => {
  const blocked = [
    // Escape, any modifiers (FR-006)
    { type: 'keyDown', key: 'Escape' },
    { type: 'keyDown', key: 'Escape', meta: true },
    { type: 'keyDown', key: 'Escape', control: true, shift: true, alt: true },
    { type: 'rawKeyDown', key: 'Escape' },
    { type: 'keyDown', keyCode: 27 },
    // Cmd+W — any shift, auto-repeat (FR-006)
    { type: 'keyDown', key: 'w', meta: true },
    { type: 'keyDown', key: 'W', meta: true, shift: true },
    { type: 'keyDown', key: 'w', meta: true, autoRepeat: true },
    { type: 'rawKeyDown', key: 'w', meta: true },
    // Cmd+M (FR-006)
    { type: 'keyDown', key: 'm', meta: true },
    { type: 'keyDown', key: 'M', meta: true, shift: true },
    // Cmd+H — defense in depth for the Hide route
    { type: 'keyDown', key: 'h', meta: true },
    { type: 'keyDown', key: 'H', meta: true, shift: true },
    // Cmd+Ctrl+F — the fullscreen-exit route (FR-006)
    { type: 'keyDown', key: 'f', meta: true, control: true },
    { type: 'keyDown', key: 'F', meta: true, control: true, shift: true },
  ];

  for (const input of blocked) {
    expect(shouldBlockOverlayKey(input)).toBe(true);
  }
});

test('ordinary input passes through', () => {
  const passed = [
    // Plain letters, Enter, Tab, Space
    { type: 'keyDown', key: 'a' },
    { type: 'keyDown', key: 'w' },
    { type: 'keyDown', key: 'm' },
    { type: 'keyDown', key: 'h' },
    { type: 'keyDown', key: 'f' },
    { type: 'keyDown', key: 'Enter' },
    { type: 'keyDown', key: 'Tab' },
    { type: 'keyDown', key: ' ' },
    { type: 'rawKeyDown', key: 'Enter' },
    // Cmd+F is browser Find; Ctrl+F alone is not the fullscreen route
    { type: 'keyDown', key: 'f', meta: true },
    { type: 'keyDown', key: 'f', control: true },
    // Cmd+Q stays with the existing quit friction, not this classifier
    { type: 'keyDown', key: 'q', meta: true },
    // Modifier-only and unrelated keys
    { type: 'keyDown', key: 'Meta' },
    { type: 'keyDown', key: 'Shift' },
    // Every keyUp / non-keydown type passes, whatever the key
    { type: 'keyUp', key: 'Escape' },
    { type: 'keyUp', key: 'w', meta: true },
    { type: 'rawKeyUp', key: 'Escape' },
    { type: 'keyUp', key: 'f', meta: true, control: true },
    { type: 'mouseDown', x: 10, y: 10 },
  ];

  for (const input of passed) {
    expect(shouldBlockOverlayKey(input)).toBe(false);
  }
});

test('malformed input is not blocked', () => {
  expect(shouldBlockOverlayKey(null)).toBe(false);
  expect(shouldBlockOverlayKey(undefined)).toBe(false);
  expect(shouldBlockOverlayKey({})).toBe(false);
  expect(shouldBlockOverlayKey('Escape')).toBe(false);
});
