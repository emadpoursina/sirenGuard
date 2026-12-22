// Settings → YouTube: the five independent Hide toggles plus the Blocked
// channels list (FR-001, FR-002, FR-005, FR-006). Plain settings — no
// friction flow, no pause interaction (spec assumption). Reads and writes
// through the existing `window.dashboard.updateSettings` partial and
// re-renders from `settings:changed` via `registerSection`.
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
        Enter a handle (<code>@name</code>) or a channel URL
        (<code>/@name</code>, <code>/channel/UC…</code>, <code>/c/name</code>,
        <code>/user/name</code>). Enforcement happens in the browser
        extension; changes reach an open browser within about a minute.
      </p>
    </div>
  `;

  const checkboxes = {};
  for (const toggle of TOGGLES) {
    checkboxes[toggle.key] = document.getElementById(
      `yt-toggle-${toggle.key}`
    );
  }
  const list = document.getElementById('blocked-channels-list');
  const count = document.getElementById('blocked-channels-count');
  const input = document.getElementById('blocked-channel-input');
  const addButton = document.getElementById('blocked-channel-add');
  const feedback = document.getElementById('blocked-channel-feedback');

  let blockedChannels = [];
  let syncing = false;

  function renderBlockedChannels() {
    list.innerHTML = '';
    blockedChannels.forEach((entry, index) => {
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
        blockedChannels.splice(index, 1);
        renderBlockedChannels();
        await persistBlockedChannels();
      });
      li.appendChild(removeButton);

      list.appendChild(li);
    });
    count.textContent = String(blockedChannels.length);
  }

  async function persistBlockedChannels() {
    await window.dashboard.updateSettings({ blockedChannels });
  }

  async function addBlockedChannel() {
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
    if (blockedChannels.some((channel) => channel.id === entry.id)) {
      feedback.textContent = `${entry.label} is already blocked.`;
      input.value = '';
      return;
    }
    feedback.textContent = '';
    input.value = '';
    blockedChannels.push(entry);
    renderBlockedChannels();
    await persistBlockedChannels();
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
    blockedChannels = Array.isArray(settings?.blockedChannels)
      ? settings.blockedChannels.map((entry) => ({ ...entry }))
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
    addBlockedChannel();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      addBlockedChannel();
    }
  });

  window.dashboard.registerSection('youtube', syncFromSettings);
  syncFromSettings(window.dashboard.getSettings());
}
