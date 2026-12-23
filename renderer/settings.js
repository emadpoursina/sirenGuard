const savedIndicator = document.getElementById('saved-indicator');
const SECTION_STORAGE_KEY = 'sirenGuard.settingsSection';

let currentSettings = null;
let savedTimeout = null;
const sectionHandlers = new Map();

function showSaved() {
  savedIndicator.hidden = false;
  if (savedTimeout) {
    clearTimeout(savedTimeout);
  }
  savedTimeout = setTimeout(() => {
    savedIndicator.hidden = true;
    savedTimeout = null;
  }, 1500);
}

async function updateSettings(partial) {
  currentSettings = await window.sirenGuardSettings.updateSettings(partial);
  showSaved();
  return currentSettings;
}

function notifySections(settings) {
  sectionHandlers.forEach((handler) => {
    handler(settings);
  });
}

function initSettingsNavigation() {
  const navButtons = Array.from(
    document.querySelectorAll('.nav-item[data-section]')
  );
  const sections = Array.from(
    document.querySelectorAll('.dashboard-section')
  );
  const content = document.getElementById('settings-content');
  if (!navButtons.length || !sections.length) return;

  function activateSection(sectionId, persist = true) {
    const target = sections.find((section) => section.id === sectionId);
    if (!target) return;

    sections.forEach((section) => {
      const active = section === target;
      section.classList.toggle('active', active);
      section.hidden = !active;
    });

    navButtons.forEach((button) => {
      const active = button.dataset.section === sectionId;
      button.classList.toggle('active', active);
      if (active) {
        button.setAttribute('aria-current', 'page');
      } else {
        button.removeAttribute('aria-current');
      }
    });

    if (content) {
      content.scrollTop = 0;
    }

    if (persist) {
      try {
        localStorage.setItem(SECTION_STORAGE_KEY, sectionId);
      } catch {
        // Storage unavailable; selection still works for this session.
      }
    }
  }

  navButtons.forEach((button) => {
    button.addEventListener('click', () => {
      activateSection(button.dataset.section);
    });
  });

  let savedSection = null;
  try {
    savedSection = localStorage.getItem(SECTION_STORAGE_KEY);
  } catch {
    savedSection = null;
  }
  activateSection(savedSection || 'section-general', false);
}

window.dashboard = {
  getSettings: () => currentSettings,
  updateSettings,
  registerSection: (id, handler) => {
    sectionHandlers.set(id, handler);
  },
};

document.addEventListener('DOMContentLoaded', async () => {
  currentSettings = await window.sirenGuardSettings.getSettings();

  window.sirenGuardSettings.onSettingsChanged((settings) => {
    currentSettings = settings;
    notifySections(settings);
  });

  initSettingsNavigation();
  initGeneralSection();
  initButtonSection();
  initTriggersSection();
  initYouTubeSection();
  initInstagramSection();
  initReminderSection();
  initAboutSection();
});
