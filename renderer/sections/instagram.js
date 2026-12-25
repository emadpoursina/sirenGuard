// Settings → Instagram: three independent toggles (FR-002, FR-009,
// FR-010). Plain settings — no friction flow, no pause interaction. Same
// registerSection / settings:changed pattern as the YouTube section.
function initInstagramSection() {
  const body = document.querySelector('#section-instagram .section-body');
  if (!body) return;

  // Exact display names from contracts/distraction-rules.md §1.
  const TOGGLES = [
    {
      key: 'followingOnly',
      label: 'Following only',
      hint: 'The home page opens the chronological following feed and keeps showing it.',
    },
    {
      key: 'hideReelsTab',
      label: 'Hide Reels tab',
      hint: 'Hides the Reels navigation button. Typing the address still works.',
    },
    {
      key: 'hideExploreTab',
      label: 'Hide Explore tab',
      hint: 'Hides the Explore navigation button and redirects /explore to the following feed.',
    },
  ];

  body.innerHTML = TOGGLES.map(
    (toggle) => `
    <div class="toggle-row">
      <label class="switch">
        <input id="ig-toggle-${toggle.key}" type="checkbox" />
        <span class="switch-track"></span>
      </label>
      <div class="toggle-meta">
        <span class="toggle-label">${toggle.label}</span>
        <span class="muted">${toggle.hint}</span>
      </div>
    </div>`
  ).join('');

  const checkboxes = {};
  for (const toggle of TOGGLES) {
    checkboxes[toggle.key] = document.getElementById(
      `ig-toggle-${toggle.key}`
    );
  }

  let syncing = false;

  function syncFromSettings(settings) {
    syncing = true;
    const raw =
      settings && settings.distractionControls
        ? settings.distractionControls
        : {};
    const instagram =
      raw && typeof raw.instagram === 'object' && raw.instagram
        ? raw.instagram
        : {};
    for (const toggle of TOGGLES) {
      const checkbox = checkboxes[toggle.key];
      if (checkbox) {
        // Absent key reads back as the default: on (FR-003).
        checkbox.checked = instagram[toggle.key] !== false;
      }
    }
    syncing = false;
  }

  for (const toggle of TOGGLES) {
    const checkbox = checkboxes[toggle.key];
    if (!checkbox) continue;
    checkbox.addEventListener('change', async () => {
      if (syncing) return;
      await window.dashboard.updateSettings({
        distractionControls: { instagram: { [toggle.key]: checkbox.checked } },
      });
    });
  }

  window.dashboard.registerSection('instagram', syncFromSettings);
  syncFromSettings(window.dashboard.getSettings());
}
