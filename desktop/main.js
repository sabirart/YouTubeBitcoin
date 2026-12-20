// YouTubeBitcoin desktop app: starts the bundled local server and shows it in its own window.
// Downloads run on this computer (the user's own internet connection) and are saved to the Downloads folder.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { RotatingLog } = require('./logger');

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
let enginePort = 0, windowShown = false, warmSent = false;

/** Once the window is on screen AND the engine answers, tell the engine to start yt-dlp once in the background (its first lookup is then quick). */
function warmEngine() {
  if (warmSent || !windowShown || !enginePort) return;
  warmSent = true;
  try {
    const req = http.request({ host: '127.0.0.1', port: enginePort, path: '/api/warm', method: 'POST', timeout: 3000 }, (res) => res.resume());
    req.on('error', () => { /* optional */ }); req.on('timeout', () => req.destroy());
    req.end();
  } catch { /* optional */ }
}

const resourcesDir = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
const serverDir = path.join(resourcesDir, 'server');
// Installed app: the whole server is ONE bundled file (server/index.mjs) and ffmpeg.exe sits in bin\. From source: the compiled server.
const serverEntry = app.isPackaged ? path.join(serverDir, 'index.mjs') : path.join(serverDir, 'dist', 'index.js');
const DIR_BUILD = 'yt-dlp-dir'; // the official folder build of yt-dlp (starts at once; the single yt-dlp.exe unpacks itself on every start)
// The download engine needs very little memory of its own (yt-dlp and ffmpeg run as separate programs).
const ENGINE_HEAP_MB = 128;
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

/**
 * Put the yt-dlp folder build that ships inside the installer into the user's profile, so the first start works without
 * internet and is fast. An older copy-only install (single yt-dlp.exe) gets the folder build too; it then keeps itself
 * up to date (the engine checks the published checksum of every download).
 */
async function seedBundledTools(userData) {
  try {
    const bundled = path.join(resourcesDir, 'bin', DIR_BUILD);
    const binDir = path.join(userData, 'bin');
    const target = path.join(binDir, DIR_BUILD);
    if (!fs.existsSync(path.join(bundled, 'yt-dlp.exe')) || fs.existsSync(path.join(target, 'yt-dlp.exe'))) return;
    await fs.promises.mkdir(binDir, { recursive: true });
    const staging = target + '.seed';
    await fs.promises.rm(staging, { recursive: true, force: true });
    await fs.promises.cp(bundled, staging, { recursive: true });
    await fs.promises.rename(staging, target);
    // The old single-file copy is no longer needed.
    await fs.promises.rm(path.join(binDir, 'yt-dlp.exe'), { force: true }).catch(() => undefined);
  } catch { /* the engine downloads it itself if this fails */ }
}

async function startServer() {
  const entry = serverEntry;
  if (!fs.existsSync(entry)) throw new Error('The app files are damaged. Please uninstall YouTubeBitcoin and install it again.');
  // Port 3001 first (the Chrome extension and the website look there).
  const port = await freePort();
  const userData = app.getPath('userData');
  if (app.isPackaged) await seedBundledTools(userData);
  server = spawn(nodeExe, [`--max-old-space-size=${ENGINE_HEAP_MB}`, entry], {
    cwd: serverDir,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'], // the 4th channel lets the engine ask this app to open Explorer
    env: {
      ...process.env,
      ...(app.isPackaged ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: path.join(userData, 'data'),
      BIN_DIR: path.join(userData, 'bin'),
      ...(app.isPackaged ? {
        FFMPEG_PATH: path.join(resourcesDir, 'bin', 'ffmpeg.exe'),
        ASSETS_DIR: path.join(serverDir, 'assets'),
        WEB_DIST: path.join(resourcesDir, 'web', 'dist'),
      } : {}),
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
  // server.log is capped: at 2 MB it moves to server.log.1 (and .2); older text is deleted.
  const out = new RotatingLog(logFile);
  server.stdout.pipe(out, { end: false }); server.stderr.pipe(out, { end: false });
  // Without this handler a failed start (e.g. missing file) becomes an ugly "JavaScript error in the main process" box.
  // "Show in folder": Windows only brings Explorer to the front when the request comes from the app the user is working in,
  // so the engine asks us (not Explorer directly from the background, which opens it minimised).
  server.on('message', (msg) => {
    if (msg && msg.type === 'reveal' && typeof msg.file === 'string' && path.isAbsolute(msg.file) && fs.existsSync(msg.file)) shell.showItemInFolder(msg.file);
  });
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
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, preload: path.join(__dirname, 'preload.js') },
  });
  win.webContents.setUserAgent(win.webContents.getUserAgent() + ' ' + UA_TAG);
  win.on('maximize', () => win.webContents.send('win-max', true));
  win.on('unmaximize', () => win.webContents.send('win-max', false));
  // Always open maximised, fitted to the screen.
  win.once('ready-to-show', () => { win.maximize(); win.show(); windowShown = true; warmEngine(); });
  win.loadURL(SPLASH);
  // Links to other sites open in the normal browser, never inside the app window.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, legacyUrl) => { const url = e.url || legacyUrl; if (!url.startsWith('http://127.0.0.1:') && !url.startsWith('data:')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); } });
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
      enginePort = port; warmEngine();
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
