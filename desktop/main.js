const { app, BrowserWindow, shell, dialog } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { autoUpdater } = require('electron-updater');

const PORT = 47813;
const SITE = require('./site.json').origin.replace(/\/+$/, '');
const URL_ = `http://127.0.0.1:${PORT}`;
let server, win, quitting = false;

function startServer() {
  const res = process.resourcesPath;
  const out = fs.openSync(path.join(app.getPath('userData'), 'server.log'), 'w');
  server = spawn(path.join(res, 'node.exe'), [path.join(res, 'server', 'dist', 'index.js')], {
    windowsHide: true,
    stdio: ['ignore', out, out],
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(PORT), CORS_ORIGINS: `${URL_},${SITE}`,
      DATA_DIR: path.join(app.getPath('userData'), 'data'), SAVE_DIR: app.getPath('downloads') },
  });
  server.on('exit', () => {
    server = null;
    if (quitting) return;
    dialog.showErrorBox('YouTube Downloader stopped', `See ${path.join(app.getPath('userData'), 'server.log')}`);
    app.quit();
  });
}

async function openWindow() {
  win = new BrowserWindow({ width: 1200, height: 800, autoHideMenuBar: true });
  const external = (url) => { if (/^https?:/.test(url)) shell.openExternal(url); };
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(URL_ + '/')) { e.preventDefault(); external(url); }
  });
  await win.loadURL('data:text/html,<body style="font-family:sans-serif">Starting…');
  // First start can be slow: the server updates the download engine before listening.
  while (server && !win.isDestroyed()) {
    try { if ((await fetch(URL_ + '/api/health')).ok) return void win.loadURL(URL_); } catch { /* not ready */ }
    await new Promise((r) => setTimeout(r, 500));
  }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    app.setAsDefaultProtocolClient('youtubedownloader');
    startServer();
    openWindow();
    autoUpdater.checkForUpdatesAndNotify().catch(() => {});
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    quitting = true;
    if (server) spawnSync('taskkill', ['/pid', String(server.pid), '/t', '/f'], { windowsHide: true });
  });
}
