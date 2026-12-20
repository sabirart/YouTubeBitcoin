// Central configuration. Everything can be overridden with environment variables.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpuCount, pickDownloadProfile, pickInfoParallel, usableMemoryBytes } from './profile.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..'); // server/
const dataDir = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));

/** Fixed ID of the Chrome extension (set by the "key" in its manifest.json). Only this exact extension may talk to the app. */
export const EXTENSION_ID = 'bhaamcioecehpdpaolngegpiaachghdp';

const hosted = !['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST || '127.0.0.1');
const LOCAL_NAMES = ['127.0.0.1', 'localhost', '[::1]'];
const port = Number(process.env.PORT) || 3001;
const memory = usableMemoryBytes();
const profile = pickDownloadProfile(memory, cpuCount());
const num = (v: string | undefined, fallback: number): number => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : fallback; };

export const config = {
  hosted,
  desktop: process.env.DESKTOP_APP === '1', // running inside the YouTubeBitcoin desktop app
  // How many yt-dlp lookups may run at the same time for ONE video. Each is heavy (~150 MB), so a small hosted
  // server (512 MB) runs them one after another and a PC races as many as its RAM allows (1 under 4 GB, 2 under 8 GB, else 3).
  infoParallel: Number(process.env.INFO_PARALLEL) || (hosted ? 1 : pickInfoParallel(memory)),
  // Parallel connections per download (yt-dlp --concurrent-fragments): 8 on strong PCs, 4 on weak PCs and hosted servers.
  fragments: Math.min(16, Math.round(num(process.env.DL_FRAGMENTS, hosted ? 4 : profile.fragments))),
  weakMachine: profile.weak,
  // Limits that only apply to a hosted server (a PC is the owner's own and has no such limits).
  limits: {
    maxFilesizeMb: hosted ? num(process.env.MAX_FILESIZE_MB, 500) : 0,
    maxDurationSec: hosted ? Math.round(num(process.env.MAX_DURATION_MIN, 60) * 60) : 0,
    playlistMax: hosted ? Math.min(100, Math.round(num(process.env.PLAYLIST_MAX, 25))) : 100,
    minFreeDiskMb: hosted ? num(process.env.MIN_FREE_DISK_MB, 1024) : 0,
  },
  infoMaxAttempts: Number(process.env.INFO_MAX_ATTEMPTS) || (hosted ? 3 : 99),
  port,
  host: process.env.HOST || '127.0.0.1', // localhost only by default
  dataDir,
  downloadsDir: path.join(dataDir, 'downloads'),
  binDir: path.resolve(process.env.BIN_DIR || path.join(ROOT, 'bin')), // desktop app keeps the download engine in the user's profile
  nodePath: process.env.NODE_BINARY || '', // Node used by yt-dlp for YouTube's JavaScript challenges (desktop app ships its own)
  assetsDir: path.resolve(process.env.ASSETS_DIR || path.join(ROOT, 'assets')), // the desktop installer keeps these next to the bundled server
  webDist: path.resolve(process.env.WEB_DIST || path.join(ROOT, '..', 'web', 'dist')),
  ttlMinutes: Number(process.env.FILE_TTL_MINUTES) || 60,
  maxConcurrent: Math.min(10, Math.max(1, Number(process.env.MAX_CONCURRENT) || profile.maxConcurrent)),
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
    'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3001,http://127.0.0.1:3001').split(',').map((v) => v.trim()).filter(Boolean),
  // The one Chrome extension that may send downloads to the app on this computer (never needed on a hosted server).
  extensionOrigins: hosted ? [] as string[] : [`chrome-extension://${EXTENSION_ID}`],
  // Optional secret that unlocks the detailed /api/health on a hosted server (the public answer is just { ok: true }).
  healthToken: process.env.HEALTH_TOKEN || '',
};

/** Host header values a local server answers to (DNS-rebinding protection): this computer's names with the real port. */
export function allowedHosts(): Set<string> {
  const ports = new Set<number>([port]);
  for (const o of config.corsOrigins) {
    try { const u = new URL(o); if (LOCAL_NAMES.includes(u.hostname)) ports.add(Number(u.port) || (u.protocol === 'https:' ? 443 : 80)); } catch { /* ignore */ }
  }
  const out = new Set<string>();
  for (const p of ports) for (const n of LOCAL_NAMES) out.add(`${n}:${p}`);
  return out;
}
