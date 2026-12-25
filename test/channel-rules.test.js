import { test, expect } from 'bun:test';
import {
  parseChannelEntry,
  tokensFromHref,
  defaultAllowedChannels,
  defaultBlockedChannels,
  normalizeAllowedChannels,
  normalizeBlockedChannels,
  learnChannelAlias,
  buildChannelIndex,
  indexHas,
  extractAliasPair,
} from '../siren-guard-extension/channel-rules.js';

// Every row of contracts/channel-rules.md (FR-006, FR-007, FR-008,
// SC-003, SC-009). Validity is judged by FORM only.

const UC_ID = 'UCabcdefghijklmnopqrstuv';
const UC_TOKEN = `UC:${UC_ID}`;

function entry(id, label = id, aliases = []) {
  return { id, label, aliases };
}

test('§1: a bare handle is accepted, lowercased, with the trimmed input as label', () => {
  expect(parseChannelEntry('@name')).toEqual({
    id: '@name',
    label: '@name',
    aliases: [],
  });
  expect(parseChannelEntry('@Name')).toEqual({
    id: '@name',
    label: '@Name',
    aliases: [],
  });
  expect(parseChannelEntry('   @Name   ')).toEqual({
    id: '@name',
    label: '@Name',
    aliases: [],
  });
  expect(parseChannelEntry('@a.b_c-d9')).toEqual({
    id: '@a.b_c-d9',
    label: '@a.b_c-d9',
    aliases: [],
  });
});

test('§1: all four channel-URL forms are accepted in any scheme/www form', () => {
  const handleForms = [
    'youtube.com/@name',
    'www.youtube.com/@name',
    'https://www.youtube.com/@name',
    'http://youtube.com/@name/',
    '//www.youtube.com/@name',
    'https://youtube.com/@name/',
  ];
  for (const input of handleForms) {
    expect(parseChannelEntry(input)?.id).toBe('@name');
    expect(parseChannelEntry(input)?.label).toBe(input);
  }

  const channelForms = [
    `youtube.com/channel/${UC_ID}`,
    `www.youtube.com/channel/${UC_ID}`,
    `https://www.youtube.com/channel/${UC_ID}`,
    `http://youtube.com/channel/${UC_ID}/`,
  ];
  for (const input of channelForms) {
    expect(parseChannelEntry(input)?.id).toBe(UC_TOKEN);
  }

  expect(parseChannelEntry('youtube.com/c/name')?.id).toBe('C:name');
  expect(parseChannelEntry('https://youtube.com/c/name')?.id).toBe('C:name');
  expect(parseChannelEntry('youtube.com/user/name')?.id).toBe('USER:name');
  expect(parseChannelEntry('https://youtube.com/user/name')?.id).toBe(
    'USER:name'
  );
});

test('§1: query and fragment are ignored on a channel URL', () => {
  expect(parseChannelEntry(`https://www.youtube.com/@name?si=abc#x`)?.id).toBe(
    '@name'
  );
  expect(
    parseChannelEntry(`https://www.youtube.com/channel/${UC_ID}?si=abc`)?.id
  ).toBe(UC_TOKEN);
  expect(parseChannelEntry('@name?si=abc')?.id).toBe('@name');
});

test('§1: handle length bounds are enforced (1..60)', () => {
  expect(parseChannelEntry(`@${'a'.repeat(60)}`)?.id).toBe(
    `@${'a'.repeat(60)}`
  );
  expect(parseChannelEntry(`@${'a'.repeat(61)}`)).toBeNull();
  expect(parseChannelEntry('@')).toBeNull();
});

test('§1: a too-short channel id is not a channel-id path', () => {
  expect(parseChannelEntry('youtube.com/channel/UCabc')).toBeNull();
  expect(parseChannelEntry('youtube.com/channel/notucid')).toBeNull();
});

test('§1: video, Shorts, watch and search URLs are rejected', () => {
  expect(parseChannelEntry('youtube.com/watch?v=abc123')).toBeNull();
  expect(parseChannelEntry('https://www.youtube.com/watch?v=abc123')).toBeNull();
  expect(parseChannelEntry('youtube.com/shorts/abc123')).toBeNull();
  expect(parseChannelEntry('https://youtube.com/shorts/abc123')).toBeNull();
  expect(parseChannelEntry('youtube.com/results?search_query=cats')).toBeNull();
  expect(parseChannelEntry('/watch?v=abc123')).toBeNull();
});

test('§1: bare words, empty input and non-strings are rejected', () => {
  expect(parseChannelEntry('name')).toBeNull();
  expect(parseChannelEntry('some channel')).toBeNull();
  expect(parseChannelEntry('')).toBeNull();
  expect(parseChannelEntry('    ')).toBeNull();
  expect(parseChannelEntry(null)).toBeNull();
  expect(parseChannelEntry(undefined)).toBeNull();
  expect(parseChannelEntry(42)).toBeNull();
  expect(parseChannelEntry({ id: '@name' })).toBeNull();
  expect(parseChannelEntry(['@name'])).toBeNull();
});

test('§1: any other host is rejected (music., m., example.com)', () => {
  expect(parseChannelEntry('music.youtube.com/@name')).toBeNull();
  expect(parseChannelEntry('https://music.youtube.com/@name')).toBeNull();
  expect(parseChannelEntry('m.youtube.com/@name')).toBeNull();
  expect(parseChannelEntry('https://m.youtube.com/channel/' + UC_ID)).toBeNull();
  expect(parseChannelEntry('example.com/@name')).toBeNull();
  expect(parseChannelEntry('https://www.youtube.com.evil.example/@name')).toBeNull();
  expect(parseChannelEntry('www.youtube.com/@name/extra/@name')).not.toBeNull();
});

test('§1: form-based validity accepts a well-formed handle nobody owns', () => {
  // No existence check: accepted, inert, removable like any entry.
  expect(parseChannelEntry('@nobody-owns-this-handle')).toEqual({
    id: '@nobody-owns-this-handle',
    label: '@nobody-owns-this-handle',
    aliases: [],
  });
});

test('§2: tokensFromHref reads every link form', () => {
  expect(tokensFromHref('/@name')).toBe('@name');
  expect(tokensFromHref('https://www.youtube.com/@name')).toBe('@name');
  expect(tokensFromHref('//www.youtube.com/@name')).toBe('@name');
  expect(tokensFromHref(`/channel/${UC_ID}`)).toBe(UC_TOKEN);
  expect(tokensFromHref(`https://youtube.com/channel/${UC_ID}`)).toBe(UC_TOKEN);
  expect(tokensFromHref('/c/name')).toBe('C:name');
  expect(tokensFromHref('/user/name')).toBe('USER:name');
  expect(tokensFromHref('@name')).toBe('@name');
  expect(tokensFromHref('@Name')).toBe('@name');
  expect(tokensFromHref('/@name?si=1#x')).toBe('@name');
  // Absolute hrefs on any host are tokenized — page links are page data.
  expect(tokensFromHref('https://example.com/@name')).toBe('@name');
  expect(tokensFromHref('https://www.youtube.com/channel-name/@name')).toBeNull();
});

test('§2: non-channel hrefs yield null', () => {
  expect(tokensFromHref('/watch?v=abc')).toBeNull();
  expect(tokensFromHref('https://www.youtube.com/watch?v=abc')).toBeNull();
  expect(tokensFromHref('/shorts/abc123')).toBeNull();
  expect(tokensFromHref('/results')).toBeNull();
  expect(tokensFromHref('')).toBeNull();
  expect(tokensFromHref(null)).toBeNull();
  expect(tokensFromHref(42)).toBeNull();
  expect(tokensFromHref('https://www.youtube.com')).toBeNull();
});

test('defaultAllowedChannels seeds the three starter channels with canonical ids', () => {
  const defaults = defaultAllowedChannels();
  expect(defaults).toEqual([
    { id: '@fireship', label: '@Fireship', aliases: [] },
    { id: '@jadimirmirani', label: '@JadiMirmirani', aliases: [] },
    { id: '@networkchuck', label: '@NetworkChuck', aliases: [] },
  ]);
  // Fresh copies every call — callers can mutate their list safely.
  const again = defaultAllowedChannels();
  again[0].label = 'changed';
  expect(defaultAllowedChannels()[0].label).toBe('@Fireship');
});

test('§3: normalizeAllowedChannels validates, drops invalids and dedups by token', () => {
  const result = normalizeAllowedChannels([
    entry('@name', 'First label'),
    entry('@Name', 'Second label'),
    'youtube.com/@name',
    entry('@other', '@other'),
    'not a channel',
    '',
    null,
    undefined,
    42,
    { label: 'no id' },
    { id: '@noid', label: 'ok' }, // valid entry without a label of its own
  ]);
  expect(result.map((e) => e.id)).toEqual(['@name', '@other', '@noid']);
  // Earliest label wins on collision.
  expect(result[0].label).toBe('First label');
  expect(result[2].label).toBe('ok');
  for (const e of result) {
    expect(Array.isArray(e.aliases)).toBe(true);
    expect(e.aliases).not.toContain(e.id);
  }
});

test('§3: dedup also runs across aliases, unioning them', () => {
  const result = normalizeAllowedChannels([
    entry('@name', 'handle entry'),
    entry(UC_TOKEN, 'channel entry', ['@name']),
  ]);
  expect(result.length).toBe(1);
  expect(result[0].id).toBe('@name');
  expect(result[0].label).toBe('handle entry');
  expect(result[0].aliases).toContain(UC_TOKEN);
});

test('§3: non-array input reads back as an empty list', () => {
  expect(normalizeAllowedChannels(null)).toEqual([]);
  expect(normalizeAllowedChannels(undefined)).toEqual([]);
  expect(normalizeAllowedChannels('@name')).toEqual([]);
  expect(normalizeAllowedChannels({ id: '@name' })).toEqual([]);
});

test('§4: two allowlist entries connected by a pair merge into ONE entry', () => {
  const entries = [
    entry('@name', 'First label'),
    entry(UC_TOKEN, 'Second label', ['@otheralias']),
  ];
  const result = learnChannelAlias(entries, {
    handle: '@name',
    channelId: UC_TOKEN,
  });
  expect(result.changed).toBe(true);
  expect(result.entries.length).toBe(1);
  const survivor = result.entries[0];
  expect(survivor.id).toBe('@name');
  expect(survivor.label).toBe('First label'); // survivor keeps its label
  expect(survivor.aliases).toContain(UC_TOKEN);
  expect(survivor.aliases).toContain('@otheralias');
  expect(survivor.aliases).not.toContain('@name');
  // The input list is untouched — the store persists only on `changed`.
  expect(entries.length).toBe(2);
});

test('§4: a one-sided match records the other token on the allowlisted entry', () => {
  const result = learnChannelAlias([entry('@name', '@name')], {
    handle: '@name',
    channelId: UC_TOKEN,
  });
  expect(result.changed).toBe(true);
  expect(result.entries.length).toBe(1);
  expect(result.entries[0].id).toBe('@name');
  expect(result.entries[0].aliases).toEqual([UC_TOKEN]);

  // ...and the other way round: only the channel-id form is allowed.
  const reverse = learnChannelAlias([entry(UC_TOKEN, UC_TOKEN)], {
    handle: '@name',
    channelId: UC_TOKEN,
  });
  expect(reverse.changed).toBe(true);
  expect(reverse.entries[0].aliases).toEqual(['@name']);
});

test('§4: neither token allowlisted is a no-op — unlisted aliases are never stored', () => {
  const entries = [entry('@name', '@name')];
  const result = learnChannelAlias(entries, {
    handle: '@other',
    channelId: UC_TOKEN,
  });
  expect(result.changed).toBe(false);
  expect(result.entries).toEqual(entries);
  expect(result.entries[0].aliases).toEqual([]);
});

test('§4: both tokens already on one entry is a no-op', () => {
  const entries = [entry('@name', '@name', [UC_TOKEN])];
  const result = learnChannelAlias(entries, {
    handle: '@name',
    channelId: UC_TOKEN,
  });
  expect(result.changed).toBe(false);
  expect(result.entries).toEqual(entries);
});

test('§4: invalid pairs never change anything', () => {
  const entries = [entry('@name', '@name')];
  const pairs = [
    null,
    undefined,
    {},
    { handle: '@name' },
    { channelId: UC_TOKEN },
    { handle: '@name', channelId: '@name' }, // not two distinct tokens
    { handle: 'not-a-handle', channelId: UC_TOKEN },
    { handle: '@name', channelId: 'UC:tooshort' },
    { handle: 42, channelId: UC_TOKEN },
  ];
  for (const pair of pairs) {
    const result = learnChannelAlias(entries, pair);
    expect(result.changed).toBe(false);
    expect(result.entries).toEqual(entries);
  }
});

// T052: the pair is TWO distinct valid tokens in ANY of the four forms —
// the old `@`+`UC:`-only restriction is gone (FR-006 single entry across
// all four URL forms).
test('T052 §4: any two distinct valid tokens merge — the four URL forms', () => {
  // `/c/name` ↔ `@handle`
  const custom = learnChannelAlias([entry('@name', '@name')], {
    handle: 'C:legacy',
    channelId: '@name',
  });
  expect(custom.changed).toBe(true);
  expect(custom.entries.length).toBe(1);
  expect(custom.entries[0].id).toBe('@name');
  expect(custom.entries[0].aliases).toContain('C:legacy');

  // `/user/name` ↔ `/channel/UC…`
  const user = learnChannelAlias([entry('USER:legacy', 'USER:legacy')], {
    handle: 'USER:legacy',
    channelId: UC_TOKEN,
  });
  expect(user.changed).toBe(true);
  expect(user.entries.length).toBe(1);
  expect(user.entries[0].aliases).toContain(UC_TOKEN);

  // `/c/name` ↔ `/user/name` — two allowlist entries collapse into one.
  const customUser = learnChannelAlias(
    [entry('C:one', 'C:one'), entry('USER:two', 'USER:two')],
    { handle: 'C:one', channelId: 'USER:two' }
  );
  expect(customUser.changed).toBe(true);
  expect(customUser.entries.length).toBe(1);
  expect(customUser.entries[0].id).toBe('C:one');
  expect(customUser.entries[0].aliases).toContain('USER:two');

  // Two distinct handle-form tokens pair too (any two valid tokens).
  const twoHandles = learnChannelAlias([entry('@name', '@name')], {
    handle: '@name',
    channelId: '@other',
  });
  expect(twoHandles.changed).toBe(true);
  expect(twoHandles.entries[0].aliases).toContain('@other');
});

test('§5: the index covers ids and aliases and probes in O(1)', () => {
  const entries = [
    entry('@name', '@name', [UC_TOKEN]),
    entry('C:legacy', 'legacy'),
  ];
  const index = buildChannelIndex(entries);
  expect(indexHas(index, '@name')).toBe(true);
  expect(indexHas(index, UC_TOKEN)).toBe(true);
  expect(indexHas(index, 'C:legacy')).toBe(true);
  expect(indexHas(index, '@other')).toBe(false);
  expect(indexHas(index, '')).toBe(false);
  expect(indexHas(index, null)).toBe(false);
  expect(indexHas(null, '@name')).toBe(false);
  expect(indexHas({}, '@name')).toBe(false);
});

test('§5: a 500-entry index finds every listed token and no unlisted one (SC-009)', () => {
  const entries = [];
  for (let i = 0; i < 500; i += 1) {
    entries.push(entry(`@chan${i}`, `@chan${i}`, [`UC:UC${String(i).padStart(20, 'x')}`]));
  }
  const index = buildChannelIndex(entries);
  expect(index.tokens.size).toBe(1000);
  for (const e of entries) {
    expect(indexHas(index, e.id)).toBe(true);
    for (const alias of e.aliases) {
      expect(indexHas(index, alias)).toBe(true);
    }
  }
  expect(indexHas(index, '@chan500')).toBe(false);
  expect(indexHas(index, '@unlisted')).toBe(false);
  expect(indexHas(index, 'UC:UCunlisted')).toBe(false);
});

test('§6: extractAliasPair pairs a channel URL with its canonical link', () => {
  expect(
    extractAliasPair({
      url: `https://www.youtube.com/@name`,
      canonicalHref: `https://www.youtube.com/channel/${UC_ID}`,
    })
  ).toEqual({ handle: '@name', channelId: UC_TOKEN });
  // Order of the two inputs does not matter.
  expect(
    extractAliasPair({
      url: `https://www.youtube.com/channel/${UC_ID}`,
      canonicalHref: `https://www.youtube.com/@name`,
    })
  ).toEqual({ handle: '@name', channelId: UC_TOKEN });
  expect(
    extractAliasPair({
      url: '/@name',
      canonicalHref: `/channel/${UC_ID}`,
    })
  ).toEqual({ handle: '@name', channelId: UC_TOKEN });
});

test('§6: extractAliasPair returns null without two distinct valid tokens', () => {
  expect(extractAliasPair()).toBeNull();
  expect(extractAliasPair({})).toBeNull();
  expect(
    extractAliasPair({
      url: `/channel/${UC_ID}`,
      canonicalHref: `/channel/${UC_ID}`,
    })
  ).toBeNull();
  expect(
    extractAliasPair({ url: '/watch?v=abc', canonicalHref: null })
  ).toBeNull();
  expect(
    extractAliasPair({ url: null, canonicalHref: '/c/legacy' })
  ).toBeNull();
  expect(
    extractAliasPair({ url: '/shorts/abc123', canonicalHref: '/shorts/abc123' })
  ).toBeNull();
});

// T052: ANY two distinct valid channel tokens pair — `/c/`, `/user/`,
// `/channel/` and `@handle` mix freely (FR-006, four URL forms).
test('T052 §6: extractAliasPair pairs any two distinct forms', () => {
  // `/c/name` ↔ `@handle` — `@` keeps the historic `handle` slot.
  expect(
    extractAliasPair({ url: '/c/legacy', canonicalHref: '/@name' })
  ).toEqual({ handle: '@name', channelId: 'C:legacy' });
  // `/user/name` ↔ `/channel/UC…` — `UC:` keeps the `channelId` slot.
  expect(
    extractAliasPair({
      url: '/user/legacy',
      canonicalHref: `/channel/${UC_ID}`,
    })
  ).toEqual({ handle: 'USER:legacy', channelId: UC_TOKEN });
  // `/c/name` ↔ `/user/name` — neither classic form; url first, canonical
  // second.
  expect(
    extractAliasPair({ url: '/c/one', canonicalHref: '/user/two' })
  ).toEqual({ handle: 'C:one', channelId: 'USER:two' });
  // `/@handle` ↔ `/channel/UC…` with the inputs swapped still favours the
  // classic slots.
  expect(
    extractAliasPair({
      url: `/channel/${UC_ID}`,
      canonicalHref: '/@name',
    })
  ).toEqual({ handle: '@name', channelId: UC_TOKEN });
  // Two distinct handle-form tokens pair as well.
  expect(
    extractAliasPair({ url: '/@name', canonicalHref: '/@other' })
  ).toEqual({ handle: '@name', channelId: '@other' });
});

test('defaultBlockedChannels is empty and normalizeBlockedChannels mirrors allowlist normalization', () => {
  expect(defaultBlockedChannels()).toEqual([]);
  const list = normalizeBlockedChannels([
    '@blocked',
    'youtube.com/@Blocked',
    'not a channel',
    { id: 'C:legacy', label: 'legacy', aliases: [] },
  ]);
  expect(list).toEqual([
    { id: '@blocked', label: '@blocked', aliases: [] },
    { id: 'C:legacy', label: 'legacy', aliases: [] },
  ]);
});
