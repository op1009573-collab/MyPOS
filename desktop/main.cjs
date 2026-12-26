const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const defaultConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')
);

const userSettingsPath = () => path.join(app.getPath('userData'), 'settings.json');
const iconPath = path.join(__dirname, 'build', 'icon.png');

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function readConfiguredUrl() {
  if (process.env.NCFH_APP_URL && isValidHttpUrl(process.env.NCFH_APP_URL)) {
    return process.env.NCFH_APP_URL.trim();
  }
  try {
    const raw = fs.readFileSync(userSettingsPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed.appUrl && isValidHttpUrl(parsed.appUrl)) {
      return parsed.appUrl.trim();
    }
  } catch {
    // Fall back to bundled default config
  }
  return defaultConfig.appUrl;
}

function writeConfiguredUrl(url) {
  const dir = path.dirname(userSettingsPath());
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(userSettingsPath(), JSON.stringify({ appUrl: url }, null, 2), 'utf8');
}

function getOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

let mainWindow = null;
let lastError = '';

function loadApp(win) {
  const targetUrl = readConfiguredUrl();
  lastError = '';
  win.loadURL(targetUrl).catch((err) => {
    lastError = err && err.message ? err.message : 'Unable to reach the POS server.';
    win.loadFile(path.join(__dirname, 'fallback.html'));
  });
}

function buildMenu(win) {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Print Receipt / Page',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            if (win && !win.isDestroyed()) {
              win.webContents.print({ silent: false, printBackground: true });
            }
          },
        },
        {
          label: 'Open Server Settings',
          click: () => {
            if (win && !win.isDestroyed()) {
              lastError = '';
              win.loadFile(path.join(__dirname, 'fallback.html'));
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Reset Server URL to Default',
          click: () => {
            try {
              if (fs.existsSync(userSettingsPath())) fs.unlinkSync(userSettingsPath());
            } catch {
              // ignore
            }
            loadApp(win);
          },
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Reload',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (win && !win.isDestroyed()) loadApp(win);
          },
        },
        {
          label: 'Back',
          accelerator: 'Alt+Left',
          click: () => {
            if (win && !win.isDestroyed() && win.webContents.canGoBack()) {
              win.webContents.goBack();
            }
          },
        },
        {
          label: 'Forward',
          accelerator: 'Alt+Right',
          click: () => {
            if (win && !win.isDestroyed() && win.webContents.canGoForward()) {
              win.webContents.goForward();
            }
          },
        },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Fullscreen (POS Mode)' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: defaultConfig.appName || 'No Choice Food Hub POS',
    icon: iconPath,
    backgroundColor: '#f8fafc',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  buildMenu(mainWindow);

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.maximize();
      mainWindow.show();
    }
  });

  // Allow native receipt PNG downloads with Save As pre-filled in Windows Downloads folder.
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const filename = item.getFilename() || 'Receipt.png';
    const downloadsDir = app.getPath('downloads');
    item.setSaveDialogOptions({
      title: 'Save Receipt',
      defaultPath: path.join(downloadsDir, filename),
    });
  });

  // Keep navigation locked to the configured POS origin; open external http(s) links in Windows browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const allowedOrigin = getOrigin(readConfiguredUrl());
    if (isValidHttpUrl(url)) {
      if (getOrigin(url) === allowedOrigin) {
        return { action: 'allow' };
      }
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://')) return;
    const allowedOrigin = getOrigin(readConfiguredUrl());
    if (isValidHttpUrl(url) && getOrigin(url) !== allowedOrigin) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // Ignore aborted sub-loads
    if (validatedURL && validatedURL.startsWith('file://')) return;
    lastError = `${errorDescription || 'Connection failed'} (code ${errorCode})`;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadFile(path.join(__dirname, 'fallback.html'));
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  loadApp(mainWindow);
}

ipcMain.handle('ncfh:get-state', () => ({
  appUrl: readConfiguredUrl(),
  defaultUrl: defaultConfig.appUrl,
  lastError,
}));

ipcMain.handle('ncfh:save-url', (_event, url) => {
  const trimmed = typeof url === 'string' ? url.trim() : '';
  if (!isValidHttpUrl(trimmed)) {
    return { ok: false, error: 'Please enter a valid http:// or https:// URL.' };
  }
  writeConfiguredUrl(trimmed);
  if (mainWindow && !mainWindow.isDestroyed()) {
    loadApp(mainWindow);
  }
  return { ok: true };
});

ipcMain.handle('ncfh:retry', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    loadApp(mainWindow);
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  process.on('uncaughtException', (err) => {
    dialog.showErrorBox('No Choice Food Hub POS Error', err.message || String(err));
  });
}
