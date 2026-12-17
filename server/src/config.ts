// Central configuration. Everything can be overridden with environment variables.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..'); // server/
const dataDir = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));

const hosted = !['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST || '127.0.0.1');

export const config = {
  hosted,
  desktop: process.env.DESKTOP_APP === '1', // running inside the YouTubeBitcoin desktop app
  // How many yt-dlp lookups may run at the same time for ONE video. Each is heavy (~150 MB), so a small hosted
  // server (512 MB) runs them one after another; a local PC races a few for speed.
  infoParallel: Number(process.env.INFO_PARALLEL) || (hosted ? 1 : 3),
  infoMaxAttempts: Number(process.env.INFO_MAX_ATTEMPTS) || (hosted ? 3 : 99),
  port: Number(process.env.PORT) || 3001,
  host: process.env.HOST || '127.0.0.1', // localhost only by default
  dataDir,
  downloadsDir: path.join(dataDir, 'downloads'),
  binDir: path.resolve(process.env.BIN_DIR || path.join(ROOT, 'bin')), // desktop app keeps the download engine in the user's profile
  nodePath: process.env.NODE_BINARY || '', // Node used by yt-dlp for YouTube's JavaScript challenges (desktop app ships its own)
  assetsDir: path.join(ROOT, 'assets'),
  webDist: path.resolve(ROOT, '..', 'web', 'dist'),
  ttlMinutes: Number(process.env.FILE_TTL_MINUTES) || 60,
  maxConcurrent: Math.min(10, Math.max(1, Number(process.env.MAX_CONCURRENT) || 3)),
  maxPerClient: Math.min(300, Math.max(1, Number(process.env.MAX_PER_CLIENT) || 100)),
  maxJobs: 500,
  // Finished files are copied straight into this folder by the server (no browser download, so download managers
  // like IDM never get involved). Only used when the server is bound to this computer; SAVE_TO_FOLDER=0 turns it off.
  saveDir: path.resolve(process.env.SAVE_DIR || path.join(os.homedir(), 'Downloads')),
  saveToFolder: process.env.SAVE_TO_FOLDER !== '0' && ['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST || '127.0.0.1'),
  trustProxy: process.env.TRUST_PROXY === '1',
  metaCacheMs: 10 * 60 * 1000,
  updateIntervalMs: 12 * 60 * 60 * 1000,
  autoUpdate: process.env.AUTO_UPDATE !== '0',
  ytdlpChannel: process.env.YTDLP_CHANNEL === 'nightly' ? 'nightly' : 'stable',
  cookiesFile: process.env.COOKIES_FILE || '',
  // Route yt-dlp through a proxy (e.g. a residential proxy) when YouTube blocks the host's address: http://user:pass@host:port
  proxyUrl: process.env.PROXY_URL || '',
  cookiesFromBrowser: process.env.COOKIES_FROM_BROWSER || '', // e.g. "chrome" or "firefox"
  useAria2c: process.env.USE_ARIA2C === '1',
  corsOrigins: (process.env.CORS_ORIGINS ||
    'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3001,http://127.0.0.1:3001').split(','),
};
