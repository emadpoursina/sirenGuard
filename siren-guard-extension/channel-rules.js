// Channel identity for the YouTube allowlist: entry parsing, page-link
// tokenization, token dedup, alias learning and the runtime index.
//
// Shared by the extension (background + content scripts) and the desktop app
// (store.js, Settings renderer), so it must stay dependency-free and work as
// a plain browser script — the `content-match.js` dual-mode pattern:
// `module.exports` when required, globals when script-loaded.
//
// Validity is judged by FORM only: no existence check, no network, no I/O.
// A well-formed handle nobody owns is accepted as an allowlist entry.
//
// Every channel is disallowed unless it is on this list. The seeded defaults
// are the operator's starting allowlist; labels keep the casing they were
// entered with while ids are the canonical lowercased tokens.

const DEFAULT_ALLOWED_CHANNEL_INPUTS = [
  '@Fireship',
  '@JadiMirmirani',
  '@NetworkChuck',
];

const HANDLE_PATH_RE = /^@([A-Za-z0-9._-]{1,60})$/;
const HANDLE_TOKEN_RE = /^@[A-Za-z0-9._-]{1,60}$/;
const CHANNEL_ID_PATH_RE = /^UC[A-Za-z0-9_-]{10,60}$/;
const CHANNEL_ID_TOKEN_RE = /^UC:UC[A-Za-z0-9_-]{10,60}$/;
const CUSTOM_TOKEN_RE = /^(?:C|USER):[^\s/?#]{1,100}$/;
const SEGMENT_RE = /^[^\s/?#]{1,100}$/;

// Splits any URL-ish string into a lowercased host and the raw path.
// Scheme (any), `//`, query and fragment are irrelevant to tokenization.
function splitHostPath(raw) {
  let rest = String(raw);
  rest = rest.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  rest = rest.replace(/^\/\//, '');
  const slash = rest.indexOf('/');
  if (slash === -1) {
    return { host: rest.toLowerCase(), path: '' };
  }
  return { host: rest.slice(0, slash).toLowerCase(), path: rest.slice(slash) };
}

// Reads the channel token out of a path: `/@name`, `/channel/UC…`,
// `/c/name`, `/user/name`. Anything else — `/watch`, `/shorts/…`,
// `/results`, a bare segment — is not a channel form.
function tokenFromPath(path) {
  const clean = String(path || '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '');
  if (!clean) {
    return null;
  }
  const segments = clean.split('/').filter(Boolean);
  if (segments.length === 0) {
    return null;
  }
  const head = segments[0];
  if (head.charAt(0) === '@') {
    const match = HANDLE_PATH_RE.exec(head);
    return match ? `@${match[1].toLowerCase()}` : null;
  }
  if (segments.length < 2) {
    return null;
  }
  const value = segments[1];
  if (head === 'channel') {
    return CHANNEL_ID_PATH_RE.test(value) ? `UC:${value}` : null;
  }
  if (head === 'c') {
    return SEGMENT_RE.test(value) ? `C:${value}` : null;
  }
  if (head === 'user') {
    return SEGMENT_RE.test(value) ? `USER:${value}` : null;
  }
  return null;
}

// Validates an already-canonical token (`@name`, `UC:UC…`, `C:name`,
// `USER:name`). Returns the canonical form or null.
function canonicalToken(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const token = value.trim();
  if (!token) {
    return null;
  }
  if (HANDLE_TOKEN_RE.test(token)) {
    return token.charAt(0) === '@'
      ? `@${token.slice(1).toLowerCase()}`
      : token;
  }
  if (CHANNEL_ID_TOKEN_RE.test(token) || CUSTOM_TOKEN_RE.test(token)) {
    return token;
  }
  return null;
}

// Accepts a single string (a handle or a channel URL) and returns
// `{ id, label, aliases: [] }`, or null when the input is not a channel
// handle or channel URL. `id` is the canonical token, `label` the
// operator's original trimmed input, `aliases` starts empty.
function parseChannelEntry(input) {
  if (typeof input !== 'string') {
    return null;
  }
  const label = input.trim();
  if (!label) {
    return null;
  }
  const base = label.split(/[?#]/)[0].replace(/\/+$/, '');
  if (!base) {
    return null;
  }

  // Bare handle (`@name`, `@Name`, `@name/videos` — no host required).
  if (base.charAt(0) === '@') {
    const match = HANDLE_PATH_RE.exec(base.split('/')[0]);
    if (!match) {
      return null;
    }
    return { id: `@${match[1].toLowerCase()}`, label, aliases: [] };
  }

  // Channel URL: exactly the main site's host, any scheme/www form.
  const { host, path } = splitHostPath(base);
  if (host !== 'youtube.com' && host !== 'www.youtube.com') {
    return null;
  }
  const id = tokenFromPath(path);
  if (!id) {
    return null;
  }
  return { id, label, aliases: [] };
}

// Reads the channel token out of any URL/href a page exposes — relative,
// absolute (any host, page links are page data not operator input) or a
// bare `@name`. Anything else is null.
function tokensFromHref(href) {
  if (typeof href !== 'string') {
    return null;
  }
  const trimmed = href.trim();
  if (!trimmed) {
    return null;
  }
  const base = trimmed.split(/[?#]/)[0].replace(/\/+$/, '');
  if (!base) {
    return null;
  }
  if (base.charAt(0) === '@') {
    const match = HANDLE_PATH_RE.exec(base.split('/')[0]);
    return match ? `@${match[1].toLowerCase()}` : null;
  }
  const { path } = splitHostPath(base);
  return tokenFromPath(path);
}

// Coerces one raw list item into an entry, or null when it is invalid.
// Accepts a raw input string (`@name`, a channel URL) or a stored entry
// object (`{ id, label, aliases }` whose `id` is already a token).
function coerceEntry(item) {
  if (typeof item === 'string') {
    const parsed = parseChannelEntry(item);
    return parsed ? { id: parsed.id, label: parsed.label, aliases: [] } : null;
  }
  if (!item || typeof item !== 'object') {
    return null;
  }
  const id = canonicalToken(item.id) || parseChannelEntry(item.id)?.id;
  if (!id) {
    return null;
  }
  const label =
    typeof item.label === 'string' && item.label.trim()
      ? item.label.trim()
      : id;
  const aliases = [];
  if (Array.isArray(item.aliases)) {
    for (const raw of item.aliases) {
      const token = canonicalToken(raw);
      if (token && token !== id && !aliases.includes(token)) {
        aliases.push(token);
      }
    }
  }
  return { id, label, aliases };
}

function addAlias(entry, token) {
  if (!token || token === entry.id || entry.aliases.includes(token)) {
    return false;
  }
  entry.aliases.push(token);
  return true;
}

// The seeded allowlist: fresh normalized entries for the operator's starting
// channels. Everything not on this list is disallowed by default.
function defaultAllowedChannels() {
  return normalizeAllowedChannels(DEFAULT_ALLOWED_CHANNEL_INPUTS);
}

// The seeded blocklist: empty. Channels added here are blocked even when
// they also appear on the allowlist (blocklist takes precedence).
function defaultBlockedChannels() {
  return [];
}

// Validates every item through the entry rules (dropping invalids),
// deduplicates by token across `id`s AND `aliases`, keeps the earliest
// entry's label and unions aliases on collision. Output is always a plain
// array of `{ id, label, aliases }` with unique tokens.
function normalizeAllowedChannels(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out = [];
  const owner = new Map();
  for (const item of raw) {
    const entry = coerceEntry(item);
    if (!entry) {
      continue;
    }
    let target = null;
    for (const token of [entry.id, ...entry.aliases]) {
      if (owner.has(token)) {
        target = owner.get(token);
        break;
      }
    }
    if (!target) {
      target = entry;
      out.push(entry);
    } else {
      addAlias(target, entry.id);
      for (const alias of entry.aliases) {
        addAlias(target, alias);
      }
    }
    for (const token of [target.id, ...target.aliases]) {
      owner.set(token, target);
    }
    for (const token of [entry.id, ...entry.aliases]) {
      owner.set(token, target);
    }
  }
  return out.map((entry) => ({
    id: entry.id,
    label: entry.label,
    aliases: [...entry.aliases],
  }));
}

// The blocklist uses the exact same entry / dedup rules as the allowlist;
// aliases are merged the same way so one channel stays one entry.
function normalizeBlockedChannels(raw) {
  return normalizeAllowedChannels(raw);
}

// Pure merge used by the store (which persists the result). `pair` carries
// TWO distinct valid channel tokens in ANY forms — `@handle`, `UC:UC…`,
// `C:name`, `USER:name` — so a `/c/name` ↔ `@handle`, `/user/name` ↔
// `/channel/UC…` or `/c/name` ↔ `/user/name` pair collapses to one list
// entry exactly like handle-vs-channel-id (one channel one entry across all
// four URL forms). The historic `{ handle, channelId }` key names are the
// wire format (content → background → POST /channel-alias → store) and each
// slot now holds any valid token; a pair with fewer than two valid distinct
// tokens, or with no allowlist match, is a no-op.
function learnChannelAlias(entries, pair) {
  const list = Array.isArray(entries) ? entries : [];
  const first = canonicalToken(pair && pair.handle);
  const second = canonicalToken(pair && pair.channelId);
  if (!first || !second || first === second) {
    return { entries: list, changed: false };
  }

  const next = list.map((entry) => ({
    id: entry.id,
    label: entry.label,
    aliases: Array.isArray(entry.aliases) ? [...entry.aliases] : [],
  }));
  const indexOf = (token) =>
    next.findIndex(
      (entry) => entry.id === token || entry.aliases.includes(token)
    );
  const firstIndex = indexOf(first);
  const secondIndex = indexOf(second);

  if (firstIndex === -1 && secondIndex === -1) {
    return { entries: list, changed: false };
  }
  if (firstIndex !== -1 && firstIndex === secondIndex) {
    // Both tokens already sit on one entry — nothing to learn.
    return { entries: list, changed: false };
  }
  if (firstIndex !== -1 && secondIndex !== -1) {
    // Two allowlist entries connected by this pair collapse into one.
    const survivorIndex = Math.min(firstIndex, secondIndex);
    const otherIndex = Math.max(firstIndex, secondIndex);
    const survivor = next[survivorIndex];
    const other = next[otherIndex];
    addAlias(survivor, other.id);
    for (const alias of other.aliases) {
      addAlias(survivor, alias);
    }
    next.splice(otherIndex, 1);
    return { entries: next, changed: true };
  }

  // Exactly one token is on the allowlist: record the other form on that
  // entry so both forms match.
  const index = firstIndex !== -1 ? firstIndex : secondIndex;
  const entry = next[index];
  const otherToken = firstIndex !== -1 ? second : first;
  const changed = addAlias(entry, otherToken);
  return { entries: changed ? next : list, changed };
}

// Precomputes `{ tokens: Set }` from every entry's `id` and aliases.
function buildChannelIndex(entries) {
  const tokens = new Set();
  if (Array.isArray(entries)) {
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      const id = canonicalToken(entry.id);
      if (id) {
        tokens.add(id);
      }
      if (Array.isArray(entry.aliases)) {
        for (const raw of entry.aliases) {
          const token = canonicalToken(raw);
          if (token) {
            tokens.add(token);
          }
        }
      }
    }
  }
  return { tokens };
}

// O(1) membership probe. A missing index or token never matches.
function indexHas(index, token) {
  if (!index || !index.tokens || typeof index.tokens.has !== 'function') {
    return false;
  }
  if (typeof token !== 'string' || !token) {
    return false;
  }
  return index.tokens.has(token);
}

// The page-side learner: a channel page's own URL plus its canonical link
// pair up into TWO distinct valid channel tokens in ANY forms — `@handle`,
// `UC:UC…`, `C:name`, `USER:name` — so one channel collapses to one list
// entry across all four URL forms (FR-006). The returned keys keep the
// historic `{ handle, channelId }` names because that object travels
// unchanged through the content module → background → POST /channel-alias
// → store; the `handle` slot prefers the `@` form and the `channelId` slot
// the `UC:` form, and the remaining token fills the other slot. Fewer than
// two distinct valid tokens (same token twice, one side missing, a
// non-channel URL such as `/watch` or `/shorts/…`) → null.
function extractAliasPair({ url, canonicalHref } = {}) {
  const candidates = [];
  for (const value of [tokensFromHref(url), tokensFromHref(canonicalHref)]) {
    if (value && candidates.indexOf(value) === -1) {
      candidates.push(value);
    }
  }
  if (candidates.length < 2) {
    return null;
  }
  let handleIndex = candidates.findIndex((token) => token.charAt(0) === '@');
  let channelIdIndex = candidates.findIndex((token) =>
    token.startsWith('UC:')
  );
  if (handleIndex === -1 && channelIdIndex === -1) {
    handleIndex = 0;
    channelIdIndex = 1;
  } else if (handleIndex === -1) {
    handleIndex = channelIdIndex === 0 ? 1 : 0;
  } else if (channelIdIndex === -1) {
    channelIdIndex = handleIndex === 0 ? 1 : 0;
  }
  return {
    handle: candidates[handleIndex],
    channelId: candidates[channelIdIndex],
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parseChannelEntry,
    tokensFromHref,
    canonicalToken,
    defaultAllowedChannels,
    defaultBlockedChannels,
    normalizeAllowedChannels,
    normalizeBlockedChannels,
    learnChannelAlias,
    buildChannelIndex,
    indexHas,
    extractAliasPair,
  };
}
