const path = require('path');
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const { getReminderMediaDir } = require('./store');
const { shouldBlockOverlayKey } = require('./overlay-lockdown');

// Borderless, screen-sized window instead of macOS native full-screen.
// Native full-screen (setFullScreen(true)) moves the window onto its own
// Space, so switching apps or Spaces leaves the overlay behind, and
// setVisibleOnAllWorkspaces has no effect on a native full-screen window
// (UAT finding, round 2). This window stays on every Space, above other
// apps' full-screen Spaces, at screen-saver level.
const OVERLAY_LEVEL = 'screen-saver';
const REFOCUS_DELAY_MS = 40;

let reminderWindow = null;
let pendingResolve = null;
let ipcRegistered = false;
// True while a reminder display is up — from just before show() reveals the
// window until hideReminder()/destroyReminderWindow() clear it. Gates every
// lockdown guard in this module and the app-menu Hide item (data-model §3).
let overlayActive = false;

function isOverlayActive() {
  return overlayActive;
}

function registerIpc() {
  if (ipcRegistered) {
    return;
  }
  ipcRegistered = true;

  ipcMain.handle('reminder:complete', () => {
    hideReminder();
    if (pendingResolve) {
      const resolve = pendingResolve;
      pendingResolve = null;
      resolve();
    }
    return { ok: true };
  });
}

function coverDisplay(win) {
  // Cover the primary display's full frame — menu bar and Dock areas
  // included — the display the overlay covers today.
  const { bounds } = screen.getPrimaryDisplay();
  const current = win.getBounds();
  if (
    current.x !== bounds.x ||
    current.y !== bounds.y ||
    current.width !== bounds.width ||
    current.height !== bounds.height
  ) {
    win.setBounds(bounds);
  }
}

function activate(win) {
  // The app runs with its Dock icon hidden (accessory); steal activation so
  // keys go to the overlay rather than whichever app was in front when the
  // reminder fired or after a Cmd+Tab / Space switch.
  app.focus({ steal: true });
  win.focus();
}

function createReminderWindow() {
  const display = screen.getPrimaryDisplay();
  reminderWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    movable: false,
    fullscreenable: false,
    roundedCorners: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'reminder-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const win = reminderWindow;

  const reassertOverlay = () => {
    if (!overlayActive || win.isDestroyed()) {
      return;
    }
    coverDisplay(win);
    activate(win);
  };

  let refocusTimers = [];
  const scheduleRefocus = () => {
    if (!overlayActive || win.isDestroyed() || refocusTimers.length > 0) {
      return;
    }
    // macOS finishes the app-switch transition after blur fires; refocus a
    // beat later, then verify once more in case the steal landed while the
    // other app was still activating.
    for (const delay of [REFOCUS_DELAY_MS, 350]) {
      const timer = setTimeout(() => {
        refocusTimers = refocusTimers.filter((t) => t !== timer);
        reassertOverlay();
      }, delay);
      if (timer && typeof timer.unref === 'function') {
        timer.unref();
      }
      refocusTimers.push(timer);
    }
  };

  // Lockdown guards while the overlay is active (FR-006, contract §4).
  // Every one of them is inert while overlayActive is false — including on
  // the completion path, which clears the flag before the window hides.
  win.on('close', (event) => {
    if (overlayActive) {
      event.preventDefault();
    }
  });
  win.on('blur', () => {
    scheduleRefocus();
  });
  win.on('hide', () => {
    // Safety net for any hide route the menu guard missed; the one
    // legitimate hide (hideReminder) clears the flag first.
    if (overlayActive && !win.isDestroyed()) {
      win.show();
      reassertOverlay();
    }
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (overlayActive && shouldBlockOverlayKey(input)) {
      event.preventDefault();
    }
  });

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setAlwaysOnTop(true, OVERLAY_LEVEL, 1);
  win.loadFile(path.join(__dirname, 'renderer', 'reminder', 'index.html'));
}

function buildPayload(payload = {}) {
  const mediaDir = payload.mediaDir || getReminderMediaDir();
  let mediaUrl = null;
  if (payload.mediaPath) {
    const safeName = path.basename(payload.mediaPath);
    mediaUrl = `file://${path.join(mediaDir, safeName)}`;
  }
  return {
    mediaType: payload.mediaType || null,
    mediaUrl,
    caption: payload.caption || '',
    minWatchSec: Number(payload.minWatchSec) || 10,
  };
}

function show(payload) {
  registerIpc();

  return new Promise((resolve) => {
    pendingResolve = resolve;

    if (!reminderWindow || reminderWindow.isDestroyed()) {
      createReminderWindow();
    }

    const sendPayload = () => {
      if (!reminderWindow || reminderWindow.isDestroyed()) {
        overlayActive = false;
        resolve();
        pendingResolve = null;
        return;
      }
      overlayActive = true;
      coverDisplay(reminderWindow);
      reminderWindow.show();
      activate(reminderWindow);
      reminderWindow.webContents.send('reminder:show', buildPayload(payload));
    };

    if (reminderWindow.webContents.isLoading()) {
      reminderWindow.once('ready-to-show', sendPayload);
    } else {
      sendPayload();
    }
  });
}

function hideReminder() {
  // The one legitimate hide: clear the flag first so the window's own hide
  // guard never fights the completion path (data-model §3).
  overlayActive = false;
  if (reminderWindow && !reminderWindow.isDestroyed()) {
    reminderWindow.hide();
  }
}

function destroyReminderWindow() {
  overlayActive = false;
  if (reminderWindow && !reminderWindow.isDestroyed()) {
    reminderWindow.destroy();
  }
  reminderWindow = null;
  pendingResolve = null;
}

module.exports = {
  show,
  hideReminder,
  destroyReminderWindow,
  isOverlayActive,
};
