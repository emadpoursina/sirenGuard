const path = require('path');
const fs = require('fs');
const os = require('os');
const { exec } = require('child_process');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  nativeImage,
  shell,
  powerMonitor,
} = require('electron');
const {
  getButtonPosition,
  setButtonPosition,
  getLaunchAtLogin,
  setLaunchAtLogin,
  migrateTriggersSchema,
  getAllSettings,
  updateSettings,
  resetSettings,
  getStartMinimized,
  getStorePath,
  getReminderMediaDir,
  ensureReminderMediaDir,
  setReminder,
  setTriggerById,
  getTriggerById,
  getTriggerConfig,
  PAUSE_OPTIONS_MIN,
  getPausedUntil,
  startPause,
  clearPause,
  getPairingLanEnabled,
  getPairingLanPort,
  getWebsiteServerPort,
  regeneratePairingSecret,
} = require('./store');
const { pauseBehaviorChanges } = require('./pause-behavior');
const lockOrchestration = require('./lock-orchestration');
const idleTrigger = require('./idle-trigger');
const appDetectionTrigger = require('./app-detection-trigger');
const websiteDetectionTrigger = require('./website-detection-trigger');
const websiteServer = require('./website-server');
const pairingServer = require('./pairing-server');
const frictionGate = require('./friction-gate');
const quitGuard = require('./quit-guard');
const reminderOverlay = require('./reminder-overlay');
const extensionGuard = require('./extension-guard');

const WINDOW_WIDTH = 64;
const WINDOW_HEIGHT = 64;

const SETTINGS_WIDTH = 880;
const SETTINGS_HEIGHT = 680;
const SETTINGS_MIN_WIDTH = 720;
const SETTINGS_MIN_HEIGHT = 500;
const RUNNING_APPS_NAME_QUERY =
  'tell application "System Events" to get name of every process whose background only is false';
const RUNNING_APPS_BUNDLE_QUERY =
  'tell application "System Events" to get bundle identifier of every process whose background only is false';

const DEFAULT_BUTTON_POSITION = { x: 100, y: 100 };
const PAUSE_TICK_MS = 30 * 1000;

let tray = null;
let floatingWindow = null;
let settingsWindow = null;
let jsDragActive = false;
let pauseEndTimer = null;
let pauseTickTimer = null;

function createFloatingWindow() {
  const position = getButtonPosition();

  floatingWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    x: position.x,
    y: position.y,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  floatingWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  floatingWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  lockOrchestration.attach(floatingWindow.webContents);

  floatingWindow.on('moved', () => {
    if (jsDragActive) {
      jsDragActive = false;
      return;
    }
    if (!floatingWindow) return;
    const [x, y] = floatingWindow.getPosition();
    setButtonPosition({ x, y });
  });

  if (getStartMinimized()) {
    floatingWindow.hide();
  }
}

function showFloatingWindow() {
  if (floatingWindow && !floatingWindow.isDestroyed()) {
    floatingWindow.show();
  }
}

function runAppleScript(script) {
  return new Promise((resolve) => {
    exec(`osascript -e '${script}'`, (err, stdout) => {
      if (err) {
        resolve(null);
        return;
      }
      resolve(stdout.trim());
    });
  });
}

async function getRunningApps() {
  const [namesCsv, bundlesCsv] = await Promise.all([
    runAppleScript(RUNNING_APPS_NAME_QUERY),
    runAppleScript(RUNNING_APPS_BUNDLE_QUERY),
  ]);

  if (!namesCsv && !bundlesCsv) {
    return [];
  }

  const names = namesCsv ? namesCsv.split(', ') : [];
  const bundles = bundlesCsv ? bundlesCsv.split(', ') : [];
  const count = Math.max(names.length, bundles.length);
  const apps = [];
  for (let i = 0; i < count; i++) {
    apps.push({
      name: names[i] || null,
      bundleId: bundles[i] || null,
    });
  }
  return apps;
}

function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: SETTINGS_WIDTH,
    height: SETTINGS_HEIGHT,
    minWidth: SETTINGS_MIN_WIDTH,
    minHeight: SETTINGS_MIN_HEIGHT,
    center: true,
    resizable: true,
    minimizable: true,
    maximizable: false,
    show: false,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, 'settings-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  settingsWindow.loadFile(path.join(__dirname, 'renderer', 'settings.html'));
  settingsWindow.once('ready-to-show', () => {
    settingsWindow.show();
  });

  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
}

function applyLaunchAtLogin(enabled) {
  if (!app.isPackaged) {
    return false;
  }

  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      openAsHidden: true,
    });
    setLaunchAtLogin(enabled);
    return true;
  } catch {
    return false;
  }
}

function getLaunchAtLoginState() {
  if (!app.isPackaged) {
    return getLaunchAtLogin();
  }

  try {
    return app.getLoginItemSettings().openAtLogin;
  } catch {
    return getLaunchAtLogin();
  }
}

function formatRemaining(until) {
  const mins = Math.max(1, Math.ceil((until - Date.now()) / 60000));
  return `${mins} min`;
}

function buildPauseMenuItems() {
  const pausedUntil = getPausedUntil();
  if (pausedUntil) {
    return [
      {
        label: `Monitoring paused — resumes in ${formatRemaining(pausedUntil)}`,
        enabled: false,
      },
      {
        label: 'Resume Monitoring Now',
        click: () => {
          clearPause();
          onPauseEnded();
        },
      },
    ];
  }
  return [
    {
      label: 'Pause Monitoring',
      submenu: PAUSE_OPTIONS_MIN.map((minutes) => ({
        label: `${minutes} minutes`,
        click: () => {
          frictionGate.requestFriction('pause-monitoring', { minutes });
        },
      })),
    },
  ];
}

function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(buildTrayMenu());
  const pausedUntil = getPausedUntil();
  tray.setTitle(pausedUntil ? `⏸ ${formatRemaining(pausedUntil)}` : '');
}

function clearPauseTimers() {
  if (pauseEndTimer) {
    clearTimeout(pauseEndTimer);
    pauseEndTimer = null;
  }
  if (pauseTickTimer) {
    clearInterval(pauseTickTimer);
    pauseTickTimer = null;
  }
}

function schedulePauseEnd() {
  clearPauseTimers();
  const pausedUntil = getPausedUntil();
  if (!pausedUntil) {
    return;
  }
  pauseEndTimer = setTimeout(() => {
    pauseEndTimer = null;
    onPauseEnded();
  }, Math.max(0, pausedUntil - Date.now()) + 250);
  pauseTickTimer = setInterval(refreshTray, PAUSE_TICK_MS);
}

function onPauseStarted() {
  idleTrigger.onPauseStarted();
  appDetectionTrigger.onPauseStarted();
  websiteDetectionTrigger.onPauseStarted();
  extensionGuard.onPauseStarted();
  // Drop any lock still in its cancel window; later phases cannot be
  // cancelled. Only a lock this pause armed (owner 'manual') may be dropped.
  lockOrchestration.cancel({ owner: 'manual' });
  schedulePauseEnd();
  refreshTray();
  broadcastSettingsChanged();
}

function onPauseEnded() {
  clearPauseTimers();
  websiteDetectionTrigger.onPauseEnded();
  extensionGuard.onPauseEnded();
  refreshTray();
  broadcastSettingsChanged();
}

// The modules behind each trigger's pause handlers, by stored trigger id.
const pauseHandlersByTriggerId = {
  idle: idleTrigger,
  'app-detection': appDetectionTrigger,
  'website-detection': websiteDetectionTrigger,
  'extension-guard': extensionGuard,
};

// Runs after the save in settings:update and settings:reset. While a pause is
// active, a trigger that just became Pauseable stops at once and one that just
// became Not pausable evaluates again (FR-012). With no pause active nothing
// needs applying; the stored value alone takes effect at the next pause.
function applyPauseBehaviorChanges(before) {
  if (!getPausedUntil()) {
    return;
  }
  const changes = pauseBehaviorChanges(before, getTriggerConfig());
  changes.forEach(({ id, nowPauseable }) => {
    const handlers = pauseHandlersByTriggerId[id];
    if (!handlers) {
      return;
    }
    if (nowPauseable) {
      if (typeof handlers.onPauseStarted === 'function') {
        handlers.onPauseStarted();
      }
    } else if (typeof handlers.onPauseEnded === 'function') {
      handlers.onPauseEnded();
    }
  });
}

function disableLaunchAtLogin() {
  applyLaunchAtLogin(false);
  refreshTray();
  broadcastSettingsChanged();
}

function buildTrayMenu() {
  const launchAtLogin = getLaunchAtLoginState();

  return Menu.buildFromTemplate([
    {
      label: 'Settings…',
      click: () => {
        createSettingsWindow();
      },
    },
    { type: 'separator' },
    ...buildPauseMenuItems(),
    { type: 'separator' },
    {
      label: 'Launch at Login',
      type: 'checkbox',
      checked: launchAtLogin,
      enabled: app.isPackaged,
      click: (menuItem) => {
        if (!menuItem.checked) {
          // Turning it off is an escape hatch, so it goes through the gate.
          menuItem.checked = true;
          frictionGate.requestFriction('disable-launch-at-login');
          return;
        }
        const applied = applyLaunchAtLogin(true);
        if (!applied) {
          menuItem.checked = getLaunchAtLoginState();
        }
        refreshTray();
        broadcastSettingsChanged();
      },
    },
  ]);
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const icon = nativeImage.createFromPath(iconPath);

  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Siren Guard');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', () => {
    showFloatingWindow();
  });
}

async function syncPairingServer() {
  if (!getPairingLanEnabled()) {
    pairingServer.stop();
    return;
  }
  try {
    await pairingServer.start();
  } catch (err) {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `siren-guard: pairing-server port ${getPairingLanPort()} is already in use`
      );
      return;
    }
    console.error('siren-guard: pairing-server failed to start', err.message);
  }
}

function broadcastSettingsChanged() {
  const settings = getAllSettings();
  [floatingWindow, settingsWindow].forEach((win) => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('settings:changed', settings);
    }
  });
}

function registerIpcHandlers() {
  ipcMain.handle('arm', () => {
    lockOrchestration.arm({ triggerKind: 'manual' });
  });

  ipcMain.handle('cancel', () => {
    lockOrchestration.cancel();
  });

  ipcMain.handle('save-position', (_event, position) => {
    setButtonPosition(position);
  });

  ipcMain.handle('set-position', (_event, position) => {
    if (!position || typeof position !== 'object') {
      return;
    }
    const x = Math.round(Number(position.x));
    const y = Math.round(Number(position.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return;
    }
    jsDragActive = true;
    if (floatingWindow && !floatingWindow.isDestroyed()) {
      floatingWindow.setPosition(x, y);
    }
    setButtonPosition({ x, y });
  });

  ipcMain.handle('get-position', () => {
    return getButtonPosition();
  });

  ipcMain.handle('get-running-apps', async () => {
    return getRunningApps();
  });

  ipcMain.handle('settings:get', () => {
    return {
      ...getAllSettings(),
      launchAtLogin: getLaunchAtLoginState(),
    };
  });

  ipcMain.handle('settings:update', async (_event, partial) => {
    const before = getTriggerConfig();
    updateSettings(partial);
    applyPauseBehaviorChanges(before);
    await syncPairingServer();
    broadcastSettingsChanged();
    return getAllSettings();
  });

  ipcMain.handle('button:reset-position', () => {
    setButtonPosition(DEFAULT_BUTTON_POSITION);
    if (floatingWindow && !floatingWindow.isDestroyed()) {
      floatingWindow.setPosition(
        DEFAULT_BUTTON_POSITION.x,
        DEFAULT_BUTTON_POSITION.y
      );
    }
    broadcastSettingsChanged();
    return getAllSettings();
  });

  ipcMain.handle('settings:reset', async () => {
    const before = getTriggerConfig();
    resetSettings();
    migrateTriggersSchema();
    applyPauseBehaviorChanges(before);
    await syncPairingServer();
    if (floatingWindow && !floatingWindow.isDestroyed()) {
      const position = getButtonPosition();
      floatingWindow.setPosition(position.x, position.y);
    }
    if (tray) {
      tray.setContextMenu(buildTrayMenu());
    }
    broadcastSettingsChanged();
    return getAllSettings();
  });

  ipcMain.handle('settings:set-launch-at-login', async (_event, enabled) => {
    if (!enabled && app.isPackaged && getLaunchAtLoginState()) {
      const confirmed = await frictionGate.requestFriction(
        'disable-launch-at-login'
      );
      return { applied: confirmed, launchAtLogin: getLaunchAtLoginState() };
    }
    const applied = applyLaunchAtLogin(Boolean(enabled));
    if (!applied && !app.isPackaged) {
      return { applied: false, launchAtLogin: getLaunchAtLogin() };
    }
    if (tray) {
      tray.setContextMenu(buildTrayMenu());
    }
    broadcastSettingsChanged();
    return { applied: true, launchAtLogin: getLaunchAtLoginState() };
  });

  ipcMain.handle('settings:regenerate-pairing-secret', () => {
    regeneratePairingSecret();
    broadcastSettingsChanged();
    return getAllSettings();
  });

  ipcMain.handle('pairing:network-info', () => {
    const addresses = [];
    const interfaces = os.networkInterfaces();
    for (const [name, entries] of Object.entries(interfaces)) {
      for (const entry of entries || []) {
        if (entry.family === 'IPv4' && !entry.internal) {
          addresses.push({ name, address: entry.address });
        }
      }
    }
    return {
      addresses,
      port: getPairingLanPort(),
      extensionPort: getWebsiteServerPort(),
    };
  });

  ipcMain.handle('settings:get-meta', () => {
    return {
      version: app.getVersion(),
      configPath: getStorePath(),
      isPackaged: app.isPackaged,
    };
  });

  ipcMain.handle('extension-guard:status', () => {
    return extensionGuard.getStatus();
  });

  ipcMain.handle('settings:reveal-config', () => {
    shell.showItemInFolder(getStorePath());
  });

  ipcMain.handle('friction:request', async (_event, payload) => {
    const kind = payload?.kind;
    const data = payload?.payload || {};
    if (!kind) {
      return false;
    }
    return frictionGate.requestFriction(kind, data);
  });

  ipcMain.handle('reminder:upload', async (_event, payload) => {
    const mimeType = payload?.mimeType;
    const data = payload?.data;
    const durationSec = Number(payload?.durationSec);

    if (!mimeType || !data) {
      return { ok: false, error: 'invalid payload' };
    }
    if (mimeType.startsWith('video/') && durationSec > 30) {
      return { ok: false, error: 'video too long' };
    }

    const allowed = new Set(['image/png', 'image/jpeg', 'video/mp4']);
    if (!allowed.has(mimeType)) {
      return { ok: false, error: 'unsupported type' };
    }

    const buffer = Buffer.from(data);
    if (buffer.length > 50 * 1024 * 1024) {
      return { ok: false, error: 'file too large' };
    }

    const ext =
      mimeType === 'image/png'
        ? 'png'
        : mimeType === 'image/jpeg'
          ? 'jpg'
          : 'mp4';
    const dir = ensureReminderMediaDir();
    const filename = `reminder-${Date.now()}.${ext}`;
    const fullPath = path.join(dir, filename);
    fs.writeFileSync(fullPath, buffer);

    const mediaType = mimeType.startsWith('video/') ? 'video' : 'image';
    setReminder({ mediaType, mediaPath: filename });
    broadcastSettingsChanged();
    return { ok: true, mediaType, mediaPath: filename };
  });

  ipcMain.handle('reminder:get-preview', (_event, filename) => {
    if (!filename || typeof filename !== 'string') {
      return null;
    }
    const safeName = path.basename(filename);
    const fullPath = path.join(getReminderMediaDir(), safeName);
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    return `file://${fullPath}`;
  });
}

function installAppMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          // Custom item in place of { role: 'hide' }: a role's behavior
          // cannot be intercepted, and Cmd+H would hide every Siren Guard
          // window under an active overlay (FR-006's flagged extension).
          // Same rendered label and key equivalent; no-ops while the
          // overlay is up, hides as before otherwise.
          {
            label: `Hide ${app.name}`,
            accelerator: 'Cmd+H',
            click: () => {
              if (reminderOverlay.isOverlayActive()) {
                return;
              }
              app.hide();
            },
          },
          { role: 'hideOthers' },
          { role: 'unhide' },
        ],
      },
      { role: 'editMenu' },
    ])
  );
}

function allowProcessExit() {
  quitGuard.allowQuit();
  app.quit();
}

process.on('SIGINT', allowProcessExit);
process.on('SIGTERM', allowProcessExit);

app.on('before-quit', (event) => {
  quitGuard.interceptBeforeQuit(event);
  if (!event.defaultPrevented) {
    // Quit will proceed: release the overlay lockdown first, so the
    // reminder window's close guard cannot stall the quit sequence. The
    // overlay and its beep end with the process either way.
    reminderOverlay.hideReminder();
  }
});

app.whenReady().then(() => {
  installAppMenu();
  if (app.dock) {
    app.dock.hide();
  }
  frictionGate.registerFrictionIpc(async (action) => {
    await frictionGate.executeFrictionAction(action, {
      setTriggerById,
      getTriggerById,
      broadcastSettingsChanged,
      startPause,
      onPauseStarted,
      disableLaunchAtLogin,
    });
  });
  registerIpcHandlers();
  createFloatingWindow();
  createTray();
  migrateTriggersSchema();
  idleTrigger.start();
  appDetectionTrigger.start();
  websiteDetectionTrigger.start();
  websiteServer.start();
  websiteServer.setHeartbeatHandler(extensionGuard.recordHeartbeat);
  syncPairingServer();
  extensionGuard.start();
  powerMonitor.on('resume', () => extensionGuard.onSystemResume());
  powerMonitor.on('unlock-screen', () => extensionGuard.onSystemResume());
  // A pause that was running when the app last quit keeps its original end time.
  schedulePauseEnd();
  refreshTray();

  if (app.isPackaged && getLaunchAtLogin()) {
    applyLaunchAtLogin(true);
  }

  app.on('activate', () => {
    if (!floatingWindow) {
      createFloatingWindow();
    }
  });
});

app.on('window-all-closed', (event) => {
  event.preventDefault();
});

app.on('will-quit', () => {
  idleTrigger.stop();
  appDetectionTrigger.stop();
  websiteDetectionTrigger.stop();
  websiteServer.stop();
  pairingServer.stop();
  extensionGuard.stop();
  clearPauseTimers();
  reminderOverlay.destroyReminderWindow();
});
