// Settings → YouTube: the five independent Hide toggles plus the Allowed
// channels list (every other channel is disallowed by default) and the
// Blocked channels list (explicit blocks that win over the allowlist).
// Plain settings — no friction flow, no pause interaction (spec
// assumption). Reads and writes through the existing
// `window.dashboard.updateSettings` partial and re-renders from
// `settings:changed` via `registerSection`.
function initYouTubeSection() {
  const body = document.querySelector('#section-youtube .section-body');
  if (!body) return;

  // Exact display names from contracts/distraction-rules.md §1.
  const TOGGLES = [
    {
      key: 'hideHomeFeed',
      label: 'Hide Home feed',
      hint: 'Removes the recommendation grid from the home page. Header, search and navigation stay usable.',
    },
    {
      key: 'hideSidebarRecommendations',
      label: 'Hide recommended in sidebar',
      hint: 'Removes the recommended videos beside the player on watch pages.',
    },
    {
      key: 'hideEndScreenFeed',
      hint: 'Removes the end-of-video recommendations panel around the finished video.',
      label: 'Hide end screen feed',
    },
    {
      key: 'hideEndScreenCard',
      label: 'Hide end screen card',
      hint: 'Removes the overlay cards drawn on the finishing video (next video, subscribe).',
    },
    {
      key: 'hideShorts',
      label: 'Hide Shorts',
      hint: 'Hides every Shorts surface: the tab, shelves, links and the Shorts player.',
    },
  ];

  body.innerHTML = `
    ${TOGGLES.map(
      (toggle) => `
    <div class="toggle-row">
      <label class="switch">
        <input id="yt-toggle-${toggle.key}" type="checkbox" />
        <span class="switch-track"></span>
      </label>
      <div class="toggle-meta">
        <span class="toggle-label">${toggle.label}</span>
        <span class="muted">${toggle.hint}</span>
      </div>
    </div>`
    ).join('')}
    <div class="flagged" id="allowed-channels-block">
      <div class="flagged-head">
        <span class="field-label">Allowed channels</span>
        <span id="allowed-channels-count" class="muted">0</span>
      </div>
      <ul id="allowed-channels-list" class="flagged-list"></ul>
      <div class="add-row">
        <input id="allowed-channel-input" type="text" placeholder="@handle or youtube.com/channel/UC…" />
        <button id="allowed-channel-add" type="button">Add</button>
      </div>
      <p class="muted" id="allowed-channel-feedback"></p>
      <p class="muted">
        Every other YouTube channel is blocked by default. Enter a handle
        (<code>@name</code>) or a channel URL (<code>/@name</code>,
        <code>/channel/UC…</code>, <code>/c/name</code>,
        <code>/user/name</code>). Enforcement happens in the browser
        extension; changes reach an open browser within about a minute.
      </p>
    </div>
    <div class="flagged" id="blocked-channels-block">
      <div class="flagged-head">
        <span class="field-label">Blocked channels</span>
        <span id="blocked-channels-count" class="muted">0</span>
      </div>
      <ul id="blocked-channels-list" class="flagged-list"></ul>
      <div class="add-row">
        <input id="blocked-channel-input" type="text" placeholder="@handle or youtube.com/channel/UC…" />
        <button id="blocked-channel-add" type="button">Add</button>
      </div>
      <p class="muted" id="blocked-channel-feedback"></p>
      <p class="muted">
        Channels on this block list are blocked even if they are also on the
        allowed list. Enter a handle or channel URL to block it everywhere.
      </p>
    </div>
  `;

  const checkboxes = {};
  for (const toggle of TOGGLES) {
    checkboxes[toggle.key] = document.getElementById(
      `yt-toggle-${toggle.key}`
    );
  }
  const list = document.getElementById('allowed-channels-list');
  const count = document.getElementById('allowed-channels-count');
  const input = document.getElementById('allowed-channel-input');
  const addButton = document.getElementById('allowed-channel-add');
  const feedback = document.getElementById('allowed-channel-feedback');
  const blockedList = document.getElementById('blocked-channels-list');
  const blockedCount = document.getElementById('blocked-channels-count');
  const blockedInput = document.getElementById('blocked-channel-input');
  const blockedAddButton = document.getElementById('blocked-channel-add');
  const blockedFeedback = document.getElementById('blocked-channel-feedback');

  let allowedChannels = [];
  let blockedChannels = [];
  let syncing = false;

  function channelMatches(entry, candidate) {
    if (!entry || !candidate) return false;
    if (entry.id === candidate.id) return true;
    const aliases = Array.isArray(entry.aliases) ? entry.aliases : [];
    if (aliases.includes(candidate.id)) return true;
    const candidateAliases = Array.isArray(candidate.aliases)
      ? candidate.aliases
      : [];
    return candidateAliases.includes(entry.id);
  }

  function removeMatchingChannel(channelList, entry) {
    const index = channelList.findIndex((channel) =>
      channelMatches(channel, entry)
    );
    if (index !== -1) {
      channelList.splice(index, 1);
      return true;
    }
    return false;
  }

  function renderChannelList(listElement, countElement, channels, onRemove) {
    listElement.innerHTML = '';
    channels.forEach((entry, index) => {
      const li = document.createElement('li');

      const label = document.createElement('div');
      label.className = 'app-label';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'app-name';
      nameSpan.textContent = entry.label || entry.id || '(unknown)';
      label.appendChild(nameSpan);

      if (entry.id && entry.id !== entry.label) {
        const idSpan = document.createElement('span');
        idSpan.className = 'app-bundle';
        idSpan.textContent = entry.id;
        label.appendChild(idSpan);
      }

      li.appendChild(label);

      const removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.textContent = 'Remove';
      removeButton.addEventListener('click', async () => {
        await onRemove(index);
      });
      li.appendChild(removeButton);

      listElement.appendChild(li);
    });
    countElement.textContent = String(channels.length);
  }

  function renderAllowedChannels() {
    renderChannelList(list, count, allowedChannels, async (index) => {
      allowedChannels.splice(index, 1);
      renderAllowedChannels();
      await persistAllowedChannels();
    });
  }

  function renderBlockedChannels() {
    renderChannelList(
      blockedList,
      blockedCount,
      blockedChannels,
      async (index) => {
        blockedChannels.splice(index, 1);
        renderBlockedChannels();
        await persistBlockedChannels();
      }
    );
  }

  async function persistAllowedChannels() {
    await window.dashboard.updateSettings({ allowedChannels });
  }

  async function persistBlockedChannels() {
    await window.dashboard.updateSettings({ blockedChannels });
  }

  async function addAllowedChannel() {
    const value = input.value;
    // One source of truth: the same channel-rules.js the extension ships.
    const entry =
      typeof parseChannelEntry === 'function'
        ? parseChannelEntry(value)
        : null;
    if (!entry) {
      feedback.textContent =
        'Not a valid channel — enter a handle like @name or a youtube.com channel URL.';
      return;
    }
    if (allowedChannels.some((channel) => channelMatches(channel, entry))) {
      feedback.textContent = `${entry.label} is already allowed.`;
      input.value = '';
      return;
    }
    feedback.textContent = '';
    input.value = '';
    allowedChannels.push(entry);
    renderAllowedChannels();
    const movedFromBlocked = removeMatchingChannel(blockedChannels, entry);
    if (movedFromBlocked) {
      renderBlockedChannels();
    }
    await persistAllowedChannels();
    if (movedFromBlocked) {
      await persistBlockedChannels();
    }
  }

  async function addBlockedChannel() {
    const value = blockedInput.value;
    const entry =
      typeof parseChannelEntry === 'function'
        ? parseChannelEntry(value)
        : null;
    if (!entry) {
      blockedFeedback.textContent =
        'Not a valid channel — enter a handle like @name or a youtube.com channel URL.';
      return;
    }
    if (blockedChannels.some((channel) => channelMatches(channel, entry))) {
      blockedFeedback.textContent = `${entry.label} is already blocked.`;
      blockedInput.value = '';
      return;
    }
    blockedFeedback.textContent = '';
    blockedInput.value = '';
    blockedChannels.push(entry);
    renderBlockedChannels();
    const movedFromAllowed = removeMatchingChannel(allowedChannels, entry);
    if (movedFromAllowed) {
      renderAllowedChannels();
    }
    await persistBlockedChannels();
    if (movedFromAllowed) {
      await persistAllowedChannels();
    }
  }

  function syncFromSettings(settings) {
    syncing = true;
    const raw =
      settings && settings.distractionControls
        ? settings.distractionControls
        : {};
    const youtube =
      raw && typeof raw.youtube === 'object' && raw.youtube
        ? raw.youtube
        : {};
    for (const toggle of TOGGLES) {
      const checkbox = checkboxes[toggle.key];
      if (checkbox) {
        // Absent key reads back as the default: on (FR-003).
        checkbox.checked = youtube[toggle.key] !== false;
      }
    }
    allowedChannels = Array.isArray(settings?.allowedChannels)
      ? settings.allowedChannels.map((entry) => ({ ...entry }))
      : typeof defaultAllowedChannels === 'function'
        ? defaultAllowedChannels()
        : [];
    renderAllowedChannels();
    blockedChannels = Array.isArray(settings?.blockedChannels)
      ? settings.blockedChannels.map((entry) => ({ ...entry }))
      : typeof defaultBlockedChannels === 'function'
        ? defaultBlockedChannels()
        : [];
    renderBlockedChannels();
    syncing = false;
  }

  for (const toggle of TOGGLES) {
    const checkbox = checkboxes[toggle.key];
    if (!checkbox) continue;
    checkbox.addEventListener('change', async () => {
      if (syncing) return;
      await window.dashboard.updateSettings({
        distractionControls: { youtube: { [toggle.key]: checkbox.checked } },
      });
    });
  }

  addButton.addEventListener('click', () => {
    addAllowedChannel();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addAllowedChannel();
    }
  });
  blockedAddButton.addEventListener('click', () => {
    addBlockedChannel();
  });
  blockedInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addBlockedChannel();
    }
  });

  window.dashboard.registerSection('youtube', syncFromSettings);
  syncFromSettings(window.dashboard.getSettings());
}
