// YouTubeBitcoin desktop app: starts the bundled local server and shows it in its own window.
// Downloads run on this computer (the user's own internet connection) and are saved to the Downloads folder.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const UA_TAG = 'YouTubeBitcoinDesktop/' + app.getVersion();
const SPLASH = 'data:text/html;charset=utf-8,' + encodeURIComponent(
  '<body style="margin:0;height:100vh;display:grid;place-items:center;background:#09090b;color:#eee;font:15px system-ui,sans-serif">' +
  '<div style="position:fixed;top:0;left:0;right:0;height:40px;-webkit-app-region:drag"></div><div style="text-align:center"><div style="font-size:28px;font-weight:700;margin-bottom:10px">YouTubeBitcoin</div>Starting…</div></body>');

// Websites allowed to use this app (comma separated). Change here if the site moves to another address.
const WEBSITES = (process.env.YTB_WEBSITE || 'https://youtubebitcoin.onrender.com').split(',').map((v) => v.trim()).filter(Boolean);

// Top bar colours, the same as the page's dark and light theme.
const BAR = {
  dark: { color: '#09090b', symbolColor: '#f4f4f5' },
  light: { color: '#f4f4f5', symbolColor: '#09090b' },
};

let win = null;
let server = null;
let quitting = false;

const resourcesDir = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
const serverDir = app.isPackaged ? path.join(resourcesDir, 'server') : path.join(resourcesDir, 'server');
// Installed app: the download engine runs on the Electron runtime that is already part of the app
// (ELECTRON_RUN_AS_NODE), so the user never needs Node.js or anything else installed. Developers use their own node.
const nodeExe = app.isPackaged ? process.execPath : (process.env.NODE_BINARY || 'node');

/** First free port in 3001-3005 (the website looks for the app there), otherwise any free port. */
function freePort() {
  return new Promise((resolve) => {
    const candidates = [3001, 3002, 3003, 3004, 3005, 0];
    const tryNext = () => {
      const port = candidates.shift();
      const s = net.createServer();
      s.once('error', () => (candidates.length ? tryNext() : resolve(0)));
      s.once('listening', () => { const p = s.address().port; s.close(() => resolve(p)); });
      s.listen(port, '127.0.0.1');
    };
    tryNext();
  });
}

function healthy(port) {
  return new Promise((resolve) => {
    const r = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 1000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    r.on('error', () => resolve(false));
    r.on('timeout', () => { r.destroy(); resolve(false); });
  });
}

async function waitForServer(port, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (server && server.exitCode !== null) return false;
    if (await healthy(port)) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

/** Put the yt-dlp that ships inside the installer into the user's profile, so the first start works without internet. */
function seedBundledTools(userData) {
  try {
    const bundled = path.join(resourcesDir, 'bin', 'yt-dlp.exe');
    const target = path.join(userData, 'bin', 'yt-dlp.exe');
    if (fs.existsSync(bundled) && !fs.existsSync(target)) {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(bundled, target);
    }
  } catch { /* the engine downloads it itself if this fails */ }
}

async function startServer() {
  const entry = path.join(serverDir, 'dist', 'index.js');
  if (!fs.existsSync(entry)) throw new Error('The app files are damaged. Please uninstall YouTubeBitcoin and install it again.');
  // Port 3001 first (the Chrome extension and the website look there).
  const port = await freePort();
  const userData = app.getPath('userData');
  if (app.isPackaged) seedBundledTools(userData);
  server = spawn(nodeExe, [entry], {
    cwd: serverDir,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ...(app.isPackaged ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: path.join(userData, 'data'),
      BIN_DIR: path.join(userData, 'bin'),
      SAVE_DIR: app.getPath('downloads'),
      SAVE_TO_FOLDER: '1',
      DESKTOP_APP: '1',
      CORS_ORIGINS: [`http://127.0.0.1:${port}`, `http://localhost:${port}`, ...WEBSITES].join(','),
      AUTO_UPDATE: '1',
      NODE_BINARY: nodeExe === 'node' ? '' : nodeExe,
    },
  });
  const logFile = path.join(userData, 'server.log');
  try { fs.mkdirSync(userData, { recursive: true }); } catch { /* ignore */ }
  const out = fs.createWriteStream(logFile, { flags: 'a' });
  server.stdout.pipe(out); server.stderr.pipe(out);
  // Without this handler a failed start (e.g. missing file) becomes an ugly "JavaScript error in the main process" box.
  server.on('error', (err) => {
    if (quitting) return;
    quitting = true;
    dialog.showErrorBox('YouTubeBitcoin', 'The app could not start its download engine.\nPlease reinstall YouTubeBitcoin.\n\nDetails: ' + (err && err.message ? err.message : err));
    app.quit();
  });
  server.on('exit', (code) => {
    if (quitting) return;
    dialog.showErrorBox('YouTubeBitcoin', 'The download engine stopped unexpectedly (code ' + code + ').\nDetails: ' + logFile);
    app.quit();
  });
  return port;
}

const fromWindow = (event) => !!win && event.sender === win.webContents;
ipcMain.on('app-theme', (event, theme) => {
  if (!fromWindow(event)) return;
  try { win.setBackgroundColor((theme === 'light' ? BAR.light : BAR.dark).color); } catch { /* keep the colour */ }
});
// The window has no native title bar: the page draws its own minimise / maximise / close buttons and asks for them here.
ipcMain.on('win-cmd', (event, cmd) => {
  if (!fromWindow(event)) return;
  if (cmd === 'minimize') win.minimize();
  else if (cmd === 'toggle-maximize') (win.isMaximized() ? win.unmaximize() : win.maximize());
  else if (cmd === 'close') win.close();
});
ipcMain.handle('win-is-max', (event) => fromWindow(event) && win.isMaximized());

function createWindow() {
  win = new BrowserWindow({
    width: 1200, height: 820, minWidth: 380, minHeight: 560,
    backgroundColor: BAR.dark.color, title: 'YouTubeBitcoin', show: false,
    // No white Windows title bar: the page draws its own slim, theme-coloured window buttons.
    frame: false,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  win.webContents.setUserAgent(win.webContents.getUserAgent() + ' ' + UA_TAG);
  win.on('maximize', () => win.webContents.send('win-max', true));
  win.on('unmaximize', () => win.webContents.send('win-max', false));
  // Always open maximised, fitted to the screen.
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadURL(SPLASH);
  // Links to other sites open in the normal browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('data:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // The download engine starts at once, in parallel with Electron's own start-up (they used to run one after the other).
  const engine = startServer().then(async (port) => ({ port, ok: await waitForServer(port, 90_000) }));
  engine.catch(() => { /* reported below, once the window exists */ });
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    createWindow();
    try {
      const { port, ok } = await engine;
      if (!ok) throw new Error('The download engine did not start. See ' + path.join(app.getPath('userData'), 'server.log'));
      if (win) win.loadURL('http://127.0.0.1:' + port + '/');
      if (app.isPackaged) {
        try { require('electron-updater').autoUpdater.checkForUpdatesAndNotify(); } catch { /* updates are optional */ }
      }
    } catch (e) {
      dialog.showErrorBox('YouTubeBitcoin', String(e && e.message ? e.message : e));
      app.quit();
    }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    quitting = true;
    if (server && server.exitCode === null) {
      try {
        // Stop the download engine AND the yt-dlp / ffmpeg processes it started. A plain kill() leaves them running on
        // Windows, and they would keep writing to the partial file that "Retry" continues from.
        if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { windowsHide: true });
        else server.kill();
      } catch { /* gone */ }
    }
  });
}
