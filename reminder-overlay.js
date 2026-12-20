const path = require('path');
const { BrowserWindow, ipcMain } = require('electron');
const { getReminderMediaDir } = require('./store');
const { shouldBlockOverlayKey } = require('./overlay-lockdown');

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

function createReminderWindow() {
  reminderWindow = new BrowserWindow({
    fullscreen: true,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'reminder-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const win = reminderWindow;

  // Lockdown guards while the overlay is active (FR-006, contract §4).
  // Every one of them is inert while overlayActive is false — including on
  // the completion path, which clears the flag before the window hides.
  let reenterTimers = [];
  const clearReenterTimers = () => {
    reenterTimers.forEach((t) => clearTimeout(t));
    reenterTimers = [];
  };
  const ensureFullScreen = () => {
    if (!overlayActive || win.isDestroyed() || win.isFullScreen()) {
      return;
    }
    win.setFullScreen(true);
    win.focus();
  };
  win.on('close', (event) => {
    if (overlayActive) {
      event.preventDefault();
    }
  });
  win.on('leave-full-screen', () => {
    if (overlayActive && !win.isDestroyed()) {
      // macOS can drop a setFullScreen(true) issued while the exit
      // transition is still in flight (observed on a real run: the
      // in-handler call was ignored and the window stayed out until an
      // external call seconds later), so re-check briefly after the event.
      // Every attempt is inert once fullscreen or once the overlay ends,
      // and enter-full-screen cancels the remaining retries.
      ensureFullScreen();
      clearReenterTimers();
      for (const delay of [400, 1200, 2500, 4000]) {
        const t = setTimeout(ensureFullScreen, delay);
        if (t && typeof t.unref === 'function') {
          t.unref();
        }
        reenterTimers.push(t);
      }
    }
  });
  win.on('enter-full-screen', () => {
    clearReenterTimers();
  });
  win.on('hide', () => {
    // Safety net for any hide route the menu guard missed; the one
    // legitimate hide (hideReminder) clears the flag first.
    if (overlayActive && !win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });
  win.webContents.on('before-input-event', (event, input) => {
    if (overlayActive && shouldBlockOverlayKey(input)) {
      event.preventDefault();
    }
  });

  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setAlwaysOnTop(true, 'screen-saver');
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
      reminderWindow.show();
      reminderWindow.focus();
      // The constructor's fullscreen option does not always engage on the
      // first reveal (observed on fresh launches: the window can come up at
      // its default 800x600), and the lockdown only holds full-screen
      // (FR-006). Ensure it here; any later exit is re-caught by the
      // leave-full-screen guard above.
      if (!reminderWindow.isFullScreen()) {
        reminderWindow.setFullScreen(true);
      }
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
