import { test, expect } from 'bun:test';

// T054 (pr-review Critical EV-1): automated Settings-UI exposure proof for
// FR-001 (YouTube) and FR-002 (Instagram). Static/parse assertions over the
// real renderer sources — same style as the T049 source guards in
// distraction-rules.test.js — no jsdom, no new dependency, existing
// assertions untouched.
//
// Proves: section shells between Triggers and Reminder, the exact five
// YouTube + three Instagram toggle labels writing through
// `window.dashboard.updateSettings`, the Allowed channels block living
// inside `#section-youtube` (shared `parseChannelEntry`, whole
// `allowedChannels` persistence), the script load order in settings.html,
// and the init calls from renderer/settings.js.

const fs = require('node:fs');
const path = require('node:path');

const rendererDir = path.join(__dirname, '..', 'renderer');
const settingsHtml = fs.readFileSync(
  path.join(rendererDir, 'settings.html'),
  'utf8'
);
const youtubeSource = fs.readFileSync(
  path.join(rendererDir, 'sections', 'youtube.js'),
  'utf8'
);
const instagramSource = fs.readFileSync(
  path.join(rendererDir, 'sections', 'instagram.js'),
  'utf8'
);
const settingsSource = fs.readFileSync(
  path.join(rendererDir, 'settings.js'),
  'utf8'
);

const YOUTUBE_TOGGLES = [
  ['hideHomeFeed', 'Hide Home feed'],
  ['hideSidebarRecommendations', 'Hide recommended in sidebar'],
  ['hideEndScreenFeed', 'Hide end screen feed'],
  ['hideEndScreenCard', 'Hide end screen card'],
  ['hideShorts', 'Hide Shorts'],
];
const INSTAGRAM_TOGGLES = [
  ['followingOnly', 'Following only'],
  ['hideReelsTab', 'Hide Reels tab'],
  ['hideExploreTab', 'Hide Explore tab'],
];

// Parse the `const TOGGLES = [ … ]` literal out of a section source and
// return [{ key, label, hint }] in declaration order.
function parseToggles(source, file) {
  const marker = 'const TOGGLES = [';
  const start = source.indexOf(marker);
  expect(start, `${file} should declare const TOGGLES = [`).toBeGreaterThanOrEqual(0);
  expect(
    source.indexOf(marker, start + 1),
    `${file} should declare TOGGLES exactly once`
  ).toBe(-1);
  const end = source.indexOf('];', start);
  expect(end, `${file} TOGGLES array should terminate`).toBeGreaterThan(start);
  const literal = source.slice(start + marker.length, end);
  const objects = literal.match(/\{[^{}]*\}/g) || [];
  return objects.map((chunk) => {
    const key = chunk.match(/key:\s*'([^']+)'/);
    const label = chunk.match(/label:\s*'([^']+)'/);
    const hint = chunk.match(/hint:\s*'([^']+)'/);
    return {
      key: key ? key[1] : null,
      label: label ? label[1] : null,
      hint: hint ? hint[1] : null,
    };
  });
}

// --- FR-001/FR-002: section shells sit between Triggers and Reminder ---

test('T054: settings.html exposes #section-youtube and #section-instagram between Triggers and Reminder', () => {
  const shell = (id) => `id="${id}"`;
  for (const id of ['section-triggers', 'section-youtube', 'section-instagram', 'section-reminder']) {
    expect(settingsHtml, `settings.html should carry ${shell(id)}`).toContain(shell(id));
  }
  const order = [
    settingsHtml.indexOf(shell('section-triggers')),
    settingsHtml.indexOf(shell('section-youtube')),
    settingsHtml.indexOf(shell('section-instagram')),
    settingsHtml.indexOf(shell('section-reminder')),
  ];
  for (const index of order) {
    expect(index).toBeGreaterThan(-1);
  }
  // Strict document order: triggers < youtube < instagram < reminder.
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(new Set(order).size).toBe(order.length);
  // Each shell is a dashboard-section with a section-body the init reads.
  expect(settingsHtml).toContain('class="dashboard-section" id="section-youtube"');
  expect(settingsHtml).toContain('class="dashboard-section" id="section-instagram"');
});

// --- FR-001: the five YouTube toggles, exact labels, exact write path ---

test('T054: the YouTube section declares exactly the five toggles with the exact contract labels', () => {
  const toggles = parseToggles(youtubeSource, 'sections/youtube.js');
  expect(toggles.length).toBe(YOUTUBE_TOGGLES.length);
  toggles.forEach((toggle, index) => {
    expect(toggle.key, `toggle ${index} key`).toBe(YOUTUBE_TOGGLES[index][0]);
    expect(toggle.label, `toggle ${index} label`).toBe(YOUTUBE_TOGGLES[index][1]);
    expect(toggle.hint, `toggle ${index} hint should be present`).toBeTruthy();
  });
  // No stray label anywhere else in the file.
  for (const [, label] of YOUTUBE_TOGGLES) {
    const occurrences = youtubeSource.split(label).length - 1;
    expect(occurrences, `"${label}" should appear exactly once`).toBe(1);
  }
});

test('T054: YouTube toggles write distractionControls.youtube.<key> through window.dashboard.updateSettings', () => {
  expect(youtubeSource).toContain(
    'distractionControls: { youtube: { [toggle.key]: checkbox.checked } },'
  );
  expect(youtubeSource).toContain('window.dashboard.updateSettings({');
  expect(youtubeSource).toContain("window.dashboard.registerSection('youtube', syncFromSettings)");
  // Every declared key flows through the dynamic `[toggle.key]` write.
  expect(youtubeSource).toContain('checkbox.addEventListener(\'change\'');
  // Absent key reads back as the default: on (FR-003).
  expect(youtubeSource).toContain('youtube[toggle.key] !== false');
});

// --- FR-002: the three Instagram toggles, exact labels, exact write path ---

test('T054: the Instagram section declares exactly the three toggles with the exact contract labels', () => {
  const toggles = parseToggles(instagramSource, 'sections/instagram.js');
  expect(toggles.length).toBe(INSTAGRAM_TOGGLES.length);
  toggles.forEach((toggle, index) => {
    expect(toggle.key, `toggle ${index} key`).toBe(INSTAGRAM_TOGGLES[index][0]);
    expect(toggle.label, `toggle ${index} label`).toBe(INSTAGRAM_TOGGLES[index][1]);
    expect(toggle.hint, `toggle ${index} hint should be present`).toBeTruthy();
  });
  for (const [, label] of INSTAGRAM_TOGGLES) {
    const occurrences = instagramSource.split(label).length - 1;
    expect(occurrences, `"${label}" should appear exactly once`).toBe(1);
  }
  // The exact labels never leak into the other site's section.
  for (const [, label] of YOUTUBE_TOGGLES) {
    expect(instagramSource).not.toContain(label);
  }
});

test('T054: Instagram toggles write distractionControls.instagram.<key> through window.dashboard.updateSettings', () => {
  expect(instagramSource).toContain(
    'distractionControls: { instagram: { [toggle.key]: checkbox.checked } },'
  );
  expect(instagramSource).toContain('window.dashboard.updateSettings({');
  expect(instagramSource).toContain(
    "window.dashboard.registerSection('instagram', syncFromSettings)"
  );
  expect(instagramSource).toContain("checkbox.addEventListener('change'");
  expect(instagramSource).toContain('instagram[toggle.key] !== false');
});

// --- FR-005/FR-006: Allowed channels block lives inside #section-youtube ---

test('T054: the Allowed channels block renders inside #section-youtube, not Instagram', () => {
  // The YouTube init targets the YouTube shell's body.
  expect(youtubeSource).toContain("document.querySelector('#section-youtube .section-body')");
  // The block markup: head + count, list, text input, Add button.
  expect(youtubeSource).toContain('id="allowed-channels-block"');
  expect(youtubeSource).toContain('id="allowed-channels-count"');
  expect(youtubeSource).toContain('id="allowed-channels-list"');
  expect(youtubeSource).toContain('>Allowed channels</span>');
  expect(youtubeSource).toContain(
    '<input id="allowed-channel-input" type="text"'
  );
  expect(youtubeSource).toContain('<button id="allowed-channel-add" type="button">Add</button>');
  // Remove button created per row.
  expect(youtubeSource).toContain("removeButton.textContent = 'Remove';");
  // Shared validation: the one source of truth, channel-rules.js.
  expect(youtubeSource).toContain('parseChannelEntry');
  expect(youtubeSource).toContain('typeof parseChannelEntry === \'function\'');
  // Persisted whole, not per-key.
  expect(youtubeSource).toContain('await window.dashboard.updateSettings({ allowedChannels });');
  // Default allowlist fallback comes from channel-rules.js.
  expect(youtubeSource).toContain('defaultAllowedChannels');
  // The list lives in the YouTube section only.
  expect(instagramSource.toLowerCase()).not.toContain('allowed');
  expect(instagramSource).not.toContain('parseChannelEntry');
});

// --- script/init wiring: channel-rules + sections load before settings.js ---

test('T054: settings.html loads channel-rules.js, youtube.js and instagram.js before settings.js', () => {
  const scripts = [...settingsHtml.matchAll(/<script src="([^"]+)"><\/script>/g)].map(
    (match) => match[1]
  );
  expect(scripts).toContain('../siren-guard-extension/channel-rules.js');
  expect(scripts).toContain('sections/youtube.js');
  expect(scripts).toContain('sections/instagram.js');
  expect(scripts).toContain('settings.js');
  const indexOf = (src) => scripts.indexOf(src);
  const settingsIndex = indexOf('settings.js');
  expect(settingsIndex).toBeGreaterThan(-1);
  expect(indexOf('../siren-guard-extension/channel-rules.js')).toBeLessThan(settingsIndex);
  expect(indexOf('sections/youtube.js')).toBeLessThan(settingsIndex);
  expect(indexOf('sections/instagram.js')).toBeLessThan(settingsIndex);
  // channel-rules must precede the sections that call parseChannelEntry.
  expect(indexOf('../siren-guard-extension/channel-rules.js')).toBeLessThan(indexOf('sections/youtube.js'));
  expect(indexOf('../siren-guard-extension/channel-rules.js')).toBeLessThan(indexOf('sections/instagram.js'));
  // youtube.js before instagram.js, settings.js last among them.
  expect(indexOf('sections/youtube.js')).toBeLessThan(indexOf('sections/instagram.js'));
});

test('T054: settings.js invokes initYouTubeSection and initInstagramSection', () => {
  expect(settingsSource).toContain('initYouTubeSection();');
  expect(settingsSource).toContain('initInstagramSection();');
  // Both inside the DOMContentLoaded handler, before the reminder section.
  const domContentLoaded = settingsSource.indexOf('DOMContentLoaded');
  expect(domContentLoaded).toBeGreaterThan(-1);
  expect(settingsSource.indexOf('initYouTubeSection();')).toBeGreaterThan(domContentLoaded);
  expect(settingsSource.indexOf('initInstagramSection();')).toBeGreaterThan(domContentLoaded);
  expect(settingsSource.indexOf('initYouTubeSection();')).toBeLessThan(
    settingsSource.indexOf('initReminderSection();')
  );
  expect(settingsSource.indexOf('initInstagramSection();')).toBeLessThan(
    settingsSource.indexOf('initReminderSection();')
  );
  // The dashboard bridge the sections write through.
  expect(settingsSource).toContain('window.dashboard = {');
  expect(settingsSource).toContain('updateSettings,');
  expect(settingsSource).toContain('registerSection:');
});

test('T055: the Blocked channels block renders inside #section-youtube and persists', () => {
  expect(youtubeSource).toContain('id="blocked-channels-block"');
  expect(youtubeSource).toContain('id="blocked-channels-count"');
  expect(youtubeSource).toContain('id="blocked-channels-list"');
  expect(youtubeSource).toContain('>Blocked channels</span>');
  expect(youtubeSource).toContain(
    '<input id="blocked-channel-input" type="text"'
  );
  expect(youtubeSource).toContain(
    '<button id="blocked-channel-add" type="button">Add</button>'
  );
  expect(youtubeSource).toContain(
    'await window.dashboard.updateSettings({ blockedChannels });'
  );
  expect(youtubeSource).toContain('defaultBlockedChannels');
});
