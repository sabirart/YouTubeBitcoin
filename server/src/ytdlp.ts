// Everything that talks to yt-dlp / ffmpeg: binary management, metadata, args, error mapping.
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DIR_NAME, NIGHTLY_REPO, STABLE_REPO, installRelease, isNewerVersion, latestTag, pickAsset, type InstallResult } from './bin.js';
import { config } from './config.js';
import { log } from './log.js';
import { gpSize, isAudio, type Format, type Job, type PlaylistInfo, type Quality, type VideoInfo } from './types.js';

export class YtError extends Error {
  statusCode = 422;
  constructor(message: string, public code: string, public retryable: boolean, public detail = '') { super(message); }
}

export const tools = {
  ytdlp: 'yt-dlp',
  version: '',
  ffmpeg: null as string | null,
  managed: false,
  dirBuild: false,   // the official folder build (Windows): fast to start, updated by this app instead of by yt-dlp itself
  jsRuntime: false,
  cookiesProblem: '', // why COOKIES_FILE is not being used (shown to the site owner and in /api/health)
  cookies: '', // writable copy of the cookies file (yt-dlp rewrites it on exit; secret-file mounts are read-only)
};

/* ------------------------------ process helpers ------------------------------ */

/** Kill a process and its children (yt-dlp.exe on Windows spawns a child; ffmpeg is a grandchild). */
export function killTree(p: ChildProcess): void {
  if (!p.pid || p.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try { process.kill(-p.pid, 'SIGTERM'); } catch { try { p.kill('SIGTERM'); } catch { /* gone */ } }
}

/** yt-dlp processes running right now (an update of the folder build waits until there are none). */
let liveYtDlp = 0;
const idleWaiters: Array<() => void> = [];
function trackYtDlp(p: ChildProcess): void {
  liveYtDlp++;
  let ended = false;
  const end = () => { if (ended) return; ended = true; liveYtDlp--; if (liveYtDlp === 0) idleWaiters.splice(0).forEach((w) => w()); };
  p.once('close', end); p.once('error', end);
}
/** Resolves when no yt-dlp process is running (or after `ms`). */
function noYtDlpRunning(ms: number): Promise<void> {
  if (liveYtDlp === 0) return Promise.resolve();
  return new Promise((resolve) => { const t = setTimeout(done, ms); function done() { clearTimeout(t); resolve(); } idleWaiters.push(done); });
}

function exec(cmd: string, args: string[], timeoutMs = 30_000): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '', stderr = '', settled = false;
    const done = (code: number | null) => { if (!settled) { settled = true; clearTimeout(t); resolve({ code, stdout, stderr }); } };
    let p: ChildProcess;
    try {
      p = spawn(cmd, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      if (cmd === tools.ytdlp) trackYtDlp(p);
    } catch (e) { stderr = String(e); resolve({ code: -1, stdout, stderr }); return; }
    const t = setTimeout(() => { killTree(p); stderr += '\ntimed out'; done(-2); }, timeoutMs);
    p.stdout?.setEncoding('utf8').on('data', (d: string) => { stdout += d; });
    p.stderr?.setEncoding('utf8').on('data', (d: string) => { stderr = (stderr + d).slice(-20_000); });
    p.on('error', (e) => { stderr += String(e); done(-1); });
    p.on('close', (code) => done(code));
  });
}

/* ------------------------------ binaries ------------------------------ */

async function readVersion(cmd: string): Promise<string> {
  const r = await exec(cmd, ['--version'], 20_000);
  return r.code === 0 ? r.stdout.trim() : '';
}

/**
 * Version of our own managed yt-dlp binary. Starting yt-dlp.exe only to read its version takes seconds on Windows
 * (it unpacks itself and the virus scanner looks at it), so the answer is remembered next to the binary and reused
 * as long as the file has the same size and modification time. (The folder build also includes the modification time
 * of its _internal folder, which is brand new whenever the folder is replaced.)
 */
const versionCacheFile = () => path.join(config.binDir, 'yt-dlp.version.json');
function signature(bin: string): string {
  try {
    const st = fs.statSync(bin);
    let sig = `${st.size}:${Math.round(st.mtimeMs)}`;
    const internal = path.join(path.dirname(bin), '_internal');
    if (fs.existsSync(internal)) sig += `:${Math.round(fs.statSync(internal).mtimeMs)}`;
    return sig;
  } catch { return ''; }
}
async function readManagedVersion(bin: string): Promise<string> {
  const sig = signature(bin);
  if (!sig) return '';
  try {
    const c = JSON.parse(fs.readFileSync(versionCacheFile(), 'utf8')) as { sig?: string; version?: string };
    if (c.sig === sig && c.version) return c.version;
  } catch { /* no cache yet */ }
  const v = await readVersion(bin);
  if (v) writeVersionCache(bin, v);
  return v;
}
function writeVersionCache(bin: string, version: string): void {
  const sig = signature(bin);
  if (!sig) return;
  try { fs.writeFileSync(versionCacheFile(), JSON.stringify({ sig, version })); } catch { /* read-only folder: just slower next time */ }
}

const asset = pickAsset();
const dirExe = () => path.join(config.binDir, DIR_NAME, 'yt-dlp.exe');
const singleExe = () => path.join(config.binDir, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');

/** Downloads (checksum-verified) and installs yt-dlp into the bin folder; the version cache is filled from the check run. */
async function installManaged(repo = STABLE_REPO, tag?: string): Promise<InstallResult> {
  const r = await installRelease({
    binDir: config.binDir, asset, repo, tag,
    probe: readVersion,
    onBeforeSwap: () => noYtDlpRunning(60_000), // Windows cannot replace files that a running yt-dlp uses
  });
  writeVersionCache(r.exe, r.version);
  return r;
}

/** Locate (or download) yt-dlp and locate ffmpeg. Throws if yt-dlp cannot be provided. */
export async function ensureTools(): Promise<void> {
  fs.mkdirSync(config.binDir, { recursive: true });
  const folder = dirExe(), single = singleExe();

  // Order: YTDLP_PATH, our own managed copy (kept up to date automatically), a fresh download of it, and only
  // then whatever is on the PATH (an old system copy is the most common cause of "YouTube blocked the request").
  const explicit = process.env.YTDLP_PATH;
  if (explicit) {
    const v = await readVersion(explicit);
    if (v) { tools.ytdlp = explicit; tools.version = v; tools.managed = false; }
  }
  // The folder build (fast to start) is preferred; an older single-file copy still works and is replaced in the background.
  if (!tools.version && asset.dir && fs.existsSync(folder)) {
    const v = await readManagedVersion(folder);
    if (v) { tools.ytdlp = folder; tools.version = v; tools.managed = true; tools.dirBuild = true; }
  }
  if (!tools.version && fs.existsSync(single)) {
    const v = await readManagedVersion(single);
    if (v) { tools.ytdlp = single; tools.version = v; tools.managed = true; }
  }
  if (!tools.version) {
    try {
      log('info', 'yt-dlp not found, downloading it', { file: asset.name });
      const r = await installManaged();
      tools.ytdlp = r.exe; tools.version = r.version; tools.managed = true; tools.dirBuild = asset.dir;
    } catch (e) {
      log('warn', 'could not download yt-dlp, trying the one on PATH', { error: (e as Error).message });
    }
  }
  if (!tools.version) {
    const v = await readVersion('yt-dlp');
    if (v) {
      tools.ytdlp = 'yt-dlp'; tools.version = v; tools.managed = false;
      log('warn', 'using yt-dlp from PATH: it will not be updated automatically. Update it yourself if YouTube blocks requests.');
    }
  }
  if (!tools.version) {
    throw new Error('yt-dlp is not installed and could not be downloaded automatically. ' +
      'Install it from https://github.com/yt-dlp/yt-dlp/releases and make sure it is on your PATH, or set YTDLP_PATH.');
  }

  if (process.env.FFMPEG_PATH) tools.ffmpeg = process.env.FFMPEG_PATH;
  else {
    // ffmpeg-static is loaded only when no ffmpeg was handed to us (the installer bundles just ffmpeg.exe and passes FFMPEG_PATH).
    let bundled: unknown = null;
    try { bundled = (await import('ffmpeg-static')).default; } catch { /* not installed */ }
    if (typeof bundled === 'string' && fs.existsSync(bundled)) tools.ffmpeg = bundled;
    else tools.ffmpeg = (await exec('ffmpeg', ['-version'], 10_000)).code === 0 ? 'ffmpeg' : null;
  }
  if (!tools.ffmpeg) log('warn', 'ffmpeg not found: merging and audio conversion will fail');

  // yt-dlp >= 2025.11.12 needs a JavaScript runtime for YouTube; we already have Node.
  tools.jsRuntime = tools.version >= '2025.11.12';
  log('info', 'tools ready', { ytdlp: tools.ytdlp, version: tools.version, ffmpeg: tools.ffmpeg, folderBuild: tools.dirBuild });
}

/**
 * Self-update (works for the standalone binary). Safe to call repeatedly.
 * With `escalate`, a stable build that is already the latest is switched to nightly: YouTube fixes land there first.
 */
export function updateYtDlp(opts: { escalate?: boolean } = {}): Promise<void> {
  if (updating) return updating;
  updating = (async () => {
    const before = tools.version;
    lastUpdate = Date.now();
    let code: number | null = 0;
    if (tools.dirBuild || (asset.dir && tools.managed)) {
      // The folder build cannot update itself: look for a newer release and install it (checksum-verified).
      try {
        let changed = await updateManagedBuild(config.ytdlpChannel === 'nightly' ? NIGHTLY_REPO : STABLE_REPO);
        if (opts.escalate && !changed && config.ytdlpChannel !== 'nightly') changed = await updateManagedBuild(NIGHTLY_REPO);
      } catch (e) { code = 1; log('warn', 'yt-dlp update failed', { error: (e as Error).message }); }
    } else {
      let r = await exec(tools.ytdlp, ['--update-to', config.ytdlpChannel], 180_000);
      let after = (await readVersion(tools.ytdlp)) || before;
      if (opts.escalate && after === before && config.ytdlpChannel !== 'nightly') {
        r = await exec(tools.ytdlp, ['--update-to', 'nightly'], 180_000);
        after = (await readVersion(tools.ytdlp)) || before;
      }
      code = r.code;
      tools.version = after;
      if (tools.managed) await readManagedVersion(tools.ytdlp); // refreshes the remembered version for the new binary
    }
    tools.jsRuntime = tools.version >= '2025.11.12';
    markUpdateChecked();
    log('info', 'yt-dlp update check finished', { before, after: tools.version, code });
  })().finally(() => { updating = null; });
  return updating;
}

/** Installs the newest release of `repo` when it is newer than the running one. Returns true when something was installed. */
async function updateManagedBuild(repo: string): Promise<boolean> {
  const tag = await latestTag(repo);
  // A legacy single-file yt-dlp.exe has no folder yet: switch to the folder build whatever the version is.
  const migrating = !tools.dirBuild;
  if (!migrating && !isNewerVersion(tag, tools.version)) return false;
  const r = await installManaged(repo, tag);
  tools.ytdlp = r.exe; tools.version = r.version; tools.managed = true; tools.dirBuild = true;
  if (migrating) { try { fs.rmSync(singleExe(), { force: true }); fs.rmSync(path.join(config.binDir, 'yt-dlp.exe.download'), { force: true }); } catch { /* still in use: harmless */ } }
  log('info', 'yt-dlp installed', { tag: r.tag, version: r.version, sha256: r.sha256, folderBuild: true });
  return true;
}

/** While yt-dlp replaces its own file, nothing may start it: callers wait here first (almost always resolves at once). */
let updating: Promise<void> | null = null;
export const toolsIdle = (): Promise<void> => (updating ? updating.catch(() => undefined) : Promise.resolve());

const updateStamp = () => path.join(config.binDir, '.last-update-check');
function markUpdateChecked(): void { try { fs.writeFileSync(updateStamp(), String(Date.now())); } catch { /* ignore */ } }
/** True when the last update check is older than the update interval (it survives restarts, so a quick app start never waits for it). */
export function updateDue(): boolean {
  try { return Date.now() - fs.statSync(updateStamp()).mtimeMs > config.updateIntervalMs; } catch { return true; }
}
/**
 * Starts yt-dlp once in the background so the first real lookup does not pay for its cold start (the files are read
 * into the system cache, the virus scanner has looked at them). Called by the server only when the app has something
 * to show for it: the desktop window is visible (see /api/warm) or the machine has plenty of RAM.
 */
let warmed = false;
export function warmUp(): void { if (warmed) return; warmed = true; void exec(tools.ytdlp, ['--version'], 30_000); }

/**
 * YouTube player client that last worked. `null` = yt-dlp's own default, which its maintainers keep current.
 * android_vr is deliberately NOT in the list: it answers fast (so it won the race) but only offers ~360p and its
 * media URLs have been rejected with HTTP 403 at download time.
 */
let ytClient: string | null = null;
const CLIENT_VARIANTS: Array<string | null> = [null, 'default,web_safari', 'tv', 'web_embedded'];
let lastUpdate = 0;

/** Switch to the next player client (used after a "blocked" error) and forget cached extractions. */
let lastRotate = 0;
export function rotateClient(): void {
  // Several downloads can fail with the same block at the same moment: only the first one moves on to the next client,
  // otherwise two simultaneous failures would skip a client that was never tried.
  if (Date.now() - lastRotate < 3000) return;
  lastRotate = Date.now();
  const i = CLIENT_VARIANTS.indexOf(ytClient);
  ytClient = CLIENT_VARIANTS[(i + 1) % CLIENT_VARIANTS.length];
  rawCache.clear();
  log('info', 'switching YouTube client', { client: ytClient ?? 'default' });
}
export function dropCachedInfo(id: string): void { rawCache.delete(id); cache.delete(id); }

function commonArgs(client: string | null = ytClient): string[] {
  // Kept short on purpose: the app itself retries failed downloads right away (with a fresh lookup), so yt-dlp must not
  // sit in silent internal retries for minutes while the queue says "Preparing".
  const a = ['--no-colors', '--socket-timeout', '10', '--retries', '3', '--fragment-retries', '5', '--extractor-retries', '1',
    '--retry-sleep', 'http:linear=1:3:1', '--retry-sleep', 'fragment:linear=1:3:1'];
  if (tools.ffmpeg) a.push('--ffmpeg-location', tools.ffmpeg);
  if (tools.jsRuntime) a.push('--js-runtimes', `node:${config.nodePath || process.execPath}`, '--remote-components', 'ejs:github');
  if (config.proxyUrl) a.push('--proxy', config.proxyUrl);
  if (tools.cookies) a.push('--cookies', tools.cookies);
  else if (config.cookiesFromBrowser) a.push('--cookies-from-browser', config.cookiesFromBrowser);
  // Translated subtitle lists are never used; skipping them trims the lookup.
  a.push('--extractor-args', `youtube:skip=translated_subs${client ? `;player_client=${client}` : ''}`);
  return a;
}

/* ------------------------------ errors ------------------------------ */

const errorLines = (stderr: string) => stderr.split(/\r?\n/).filter((l) => /^ERROR/i.test(l)).join('\n') || stderr;

const RULES: Array<[RegExp, string, string, boolean]> = [
  [/larger than max-filesize/i, 'toolarge', 'Too large for this server. The desktop app has no limit.', false],
  [/(does not look like a netscape|failed to load cookies|invalid cookies? file)/i, 'cookies', 'YouTube cookies file is invalid.', false],
  [/(cookies are no longer valid|have likely been rotated)/i, 'cookies', 'YouTube cookies expired.', false],
  [/confirm you.re not a bot/i, 'bot', 'YouTube bot check blocked this.', true],
  [/(page needs to be reloaded|please reload|needs to be reloaded)/i, 'reload', 'YouTube blocked the request. Try again.', true],
  [/(content isn.t available|not available on this app|try again later)/i, 'reload', 'YouTube blocked the request. Try again.', true],
  [/(http error 403|403: forbidden)/i, 'forbidden', 'YouTube blocked the request. Try again.', true],
  [/private video/i, 'private', 'This video is private.', false],
  [/(confirm your age|age-restricted|age restricted|inappropriate for some users)/i, 'age', 'This video is age-restricted.', false],
  [/(not available in your country|blocked it in your country|geo.?restrict|who has blocked it)/i, 'region', 'Blocked in your region.', false],
  [/(members-only|join this channel)/i, 'members', 'Members-only video.', false],
  [/(live event will begin|premieres in|this live event)/i, 'live', 'This live hasn’t started yet.', false],
  [/(video unavailable|has been removed|no longer available|account.*terminated|this video is not available|video is unavailable)/i, 'removed', 'Video unavailable.', false],
  [/(not a valid url|unsupported url|invalid url)/i, 'invalid', 'Invalid YouTube link.', false],
  [/requested format is not available/i, 'format', 'Quality not available.', false],
  [/(http error 429|too many requests)/i, 'ratelimit', 'Too many requests.', true],
  [/(no progress|getaddrinfo|timed out|timeout|connection reset|connection aborted|network is unreachable|temporary failure|urlopen error|unable to download (webpage|api|video data)|remote end closed|incomplete read|ssl|eof occurred|no address associated)/i, 'network', 'Network error.', true],
];

/** Codes where another YouTube player client (and a fresh extraction) is worth trying. */
export const BLOCK_CODES = new Set(['reload', 'forbidden']);

export function explainError(full: string): YtError {
  // Classify by the ERROR lines only: warnings often contain phrases like "try again later" and caused false matches.
  const stderr = errorLines(full);
  const tail = stderr.trim().split(/\r?\n/).slice(-6).join(' | ').slice(-600);
  for (const [re, code, msg, retry] of RULES) {
    if (!re.test(stderr)) continue;
    return new YtError(msg, code, retry, tail);
  }
  const last = stderr.split(/\r?\n/).reverse().find((l) => /error/i.test(l)) ?? stderr.trim().split(/\r?\n/).pop() ?? '';
  const clean = last.replace(/^ERROR:\s*/i, '').replace(/\[[^\]]+\]\s*[\w-]{6,}:\s*/, '').trim().slice(0, 48);
  return new YtError(clean ? `Download failed: ${clean}` : 'Download failed.', 'unknown', true, tail);

}

/* ------------------------------ metadata ------------------------------ */

interface RawFormat {
  format_id: string; ext: string; vcodec?: string | null; acodec?: string | null;
  height?: number | null; width?: number | null; filesize?: number | null; filesize_approx?: number | null;
  tbr?: number | null; abr?: number | null; format_note?: string | null;
  fps?: number | null; dynamic_range?: string | null; has_drm?: boolean | null;
}
interface RawInfo {
  id: string; title?: string; channel?: string; uploader?: string; duration?: number | null;
  upload_date?: string | null; view_count?: number | null; thumbnail?: string | null;
  formats?: RawFormat[];
  is_live?: boolean; live_status?: string;
}

const hasV = (f: RawFormat) => !!f.vcodec && f.vcodec !== 'none' && !!f.height;
const hasA = (f: RawFormat) => !!f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none');
const isAvc = (f: RawFormat) => !!f.vcodec && f.vcodec.startsWith('avc1');
const rate = (f: RawFormat) => f.tbr ?? f.abr ?? 0;
const best = (l: RawFormat[]) => [...l].sort((a, b) => rate(b) - rate(a))[0];
const sizeOf = (f: RawFormat | undefined, dur: number): number | null =>
  !f ? null : f.filesize ?? f.filesize_approx ?? (f.tbr && dur ? Math.round((f.tbr * 1000 / 8) * dur) : null);
const add = (a: number | null, b: number | null) => (a === null ? null : a + (b ?? 0));

/* ---- quality keys: ONE number per quality (the label number = short side), plus frame-rate / HDR flags ---- */

const STANDARD_TIERS = [144, 240, 360, 480, 720, 1080, 1440, 2160, 4320];

/** "1080", "1080-hfr", "2160-hfr-hdr". The same string is used by the dropdown, the API and the jobs. */
export const qualityKey = (q: { res: number; hfr: boolean; hdr: boolean }): string => `${q.res}${q.hfr ? '-hfr' : ''}${q.hdr ? '-hdr' : ''}`;

/** Shortest side of the frame: 1080 for 1920x1080 and also for a vertical 1080x1920. */
const shortSide = (f: RawFormat): number => {
  const h = f.height ?? 0, w = f.width ?? 0;
  return w && h ? Math.min(w, h) : h || w;
};

/**
 * The label number of a stream. YouTube's own label (format_note "1080p60") wins because it also covers wide films
 * (1920x804 is "1080p"); without it the label comes from the short side, snapped to a standard tier
 * (never the long side, which would turn a vertical 1080p into "1920p").
 */
function tierOf(f: RawFormat): number {
  const m = /^(\d{3,4})p/.exec(f.format_note ?? '');
  if (m) return Number(m[1]);
  const s = shortSide(f);
  let t = 0;
  for (const x of STANDARD_TIERS) if (x <= s * 1.05) t = x;
  return t || s;
}
const isHfr = (f: RawFormat) => (f.fps ?? 0) > 30;
const isHdr = (f: RawFormat) => (f.dynamic_range ? f.dynamic_range !== 'SDR' : /HDR/i.test(f.format_note ?? ''));

const cache = new Map<string, { at: number; ttl: number; info: VideoInfo }>();
const inflight = new Map<string, Promise<VideoInfo>>();
const lastClient = new Map<string, string | null>(); // which player client produced each video's list
const LIMITED_TTL = 45_000; // a suspiciously short format list is cached only briefly so a retry really retries

/** True when yt-dlp warned that formats are missing (JS challenge solver failed) or only a few low formats came back. */
function looksLimited(qualities: Quality[], warnings: string): boolean {
  if (/challenge solving failed|formats may be missing|only images are available|nsig extraction failed/i.test(warnings)) return true;
  return qualities.length > 0 && qualities.length <= 3 && Math.max(...qualities.map((q) => q.res)) <= 360;
}

export function buildVideoInfo(raw: RawInfo, id: string, warnings = ''): VideoInfo {
  if (raw.is_live || raw.live_status === 'is_live') {
    throw new YtError('Live streams aren’t supported.', 'live', false);
  }
  const dur = raw.duration ?? 0;
  // Premium-bitrate and DRM streams cannot be downloaded without an account: never offer them.
  const formats = (raw.formats ?? []).filter((f) => !f.has_drm && !/premium/i.test(f.format_note ?? ''));
  const video = formats.filter(hasV);
  const audio = formats.filter(hasA);
  const bestM4a = best(audio.filter((f) => f.ext === 'm4a'));
  const bestWebmA = best(audio.filter((f) => f.ext === 'webm'));
  const bestAnyA = best(audio);
  const audioMp4 = sizeOf(bestM4a ?? bestAnyA, dur);
  const audioWebm = sizeOf(bestWebmA ?? bestAnyA, dur);

  // One entry per (label number, high-fps?, HDR?): 1080p, 1080p60 and 2160p60 HDR are different choices.
  const groups = new Map<string, { res: number; hfr: boolean; hdr: boolean; fmts: RawFormat[] }>();
  for (const f of video) {
    const g0 = { res: tierOf(f), hfr: isHfr(f), hdr: isHdr(f) };
    const key = qualityKey(g0);
    const g = groups.get(key) ?? { ...g0, fmts: [] };
    g.fmts.push(f);
    groups.set(key, g);
  }

  const qualities: Quality[] = [...groups.values()]
    .filter((g) => g.res >= 144)
    .sort((a, b) => a.res - b.res || Number(a.hfr) - Number(b.hfr) || Number(a.hdr) - Number(b.hdr))
    .map((g) => {
      // The size estimate follows the stream yt-dlp will really pick for that choice (not just the biggest one).
      const avc = best(g.fmts.filter(isAvc));
      const vp = best(g.fmts.filter((f) => f.ext === 'webm'));
      const any = best(g.fmts);
      const fps = Math.round(Math.max(0, ...g.fmts.map((f) => f.fps ?? 0))) || null;
      const maxW = Math.max(0, ...g.fmts.map((f) => f.width ?? 0)) || null;
      const maxH = Math.max(0, ...g.fmts.map((f) => f.height ?? 0)) || null;
      const dim = (f?: RawFormat): [number | null, number | null] => [f?.width ?? null, f?.height ?? null];
      return {
        dims: { mp4: dim(avc), mp4best: dim(avc ?? any), webm: dim(vp) },
        key: qualityKey(g), res: g.res, hfr: g.hfr, hdr: g.hdr, fps,
        label: `${g.res}p${g.hfr && fps ? fps : ''}${g.hdr ? ' HDR' : ''}`,
        badge: g.res >= 4320 ? '8K' : g.res >= 2160 ? '4K' : g.res === 1440 ? '2K' : null,
        maxW, maxH,
        has: { avc: !!avc, webm: !!vp },
        sizes: {
          mp4: avc ? add(sizeOf(avc, dur), audioMp4) : null,
          mp4best: add(sizeOf(avc ?? any, dur), audioMp4),
          webm: vp ? add(sizeOf(vp, dur), audioWebm) : null,
        },
      };
    });

  const dq = defaultQuality(qualities);
  const thumb = raw.thumbnail && /(^|\.)ytimg\.com$/.test(new URL(raw.thumbnail).hostname)
    ? raw.thumbnail : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  return {
    type: 'video',
    url: `https://www.youtube.com/watch?v=${id}`,
    videoId: id,
    title: raw.title || 'Untitled',
    channel: raw.channel || raw.uploader || 'Unknown channel',
    duration: raw.duration ?? null,
    uploadDate: raw.upload_date ?? null,
    viewCount: raw.view_count ?? null,
    thumbnail: thumb,
    detailed: true,
    limited: looksLimited(qualities, warnings),
    qualities,
    // A video that only comes as one combined stream (a short, throttled format list) still has sound: MP3 / M4A are made from it.
    audio: { m4a: sizeOf(bestM4a ?? bestAnyA, dur), available: audio.length > 0 || formats.some((f) => !!f.acodec && f.acodec !== 'none') },
    defaultKey: dq ? dq.key : null,
  };
}

/** Default choice: the best resolution up to 1080p, in the plain variant (no HDR, normal frame rate) when there is one. */
export function defaultQuality(qs: Quality[]): Quality | null {
  if (!qs.length) return null;
  const le = qs.filter((q) => q.res <= 1080);
  const pool = le.length ? le : qs;
  const top = le.length ? Math.max(...pool.map((q) => q.res)) : Math.min(...pool.map((q) => q.res));
  return pool.filter((q) => q.res === top).sort((a, b) => Number(a.hdr) - Number(b.hdr) || Number(a.hfr) - Number(b.hfr))[0];
}

/** Qualities that exist for a download format (MP4 = H.264 only; WebM only where a WebM stream exists). */
export function qualitiesFor(info: VideoInfo, format: Format): Quality[] {
  if (isAudio(format)) return [];
  if (format === 'mp4') return info.qualities.filter((q) => q.has.avc);
  if (format === 'webm') return info.qualities.filter((q) => q.has.webm);
  return info.qualities;
}

/**
 * Picks the quality for a request: the exact one if it exists, otherwise the best resolution at or below the
 * requested label number (or the lowest one when everything is higher), preferring the same HDR / frame-rate flags.
 * res = null means the smart default (best up to 1080p).
 */
export function pickQuality(list: Quality[], want: { res: number | null; hfr: boolean; hdr: boolean }): Quality | null {
  if (!list.length) return null;
  if (want.res === null) return defaultQuality(list);
  const exact = list.find((q) => q.res === want.res && q.hfr === want.hfr && q.hdr === want.hdr);
  if (exact) return exact;
  const le = list.filter((q) => q.res <= want.res!);
  const tierRes = le.length ? Math.max(...le.map((q) => q.res)) : Math.min(...list.map((q) => q.res));
  const score = (q: Quality) => (q.hdr === want.hdr ? 2 : 0) + (q.hfr === want.hfr ? 1 : 0);
  return list.filter((q) => q.res === tierRes).sort((a, b) => score(b) - score(a))[0];
}

/* ------------------------------ fast lookups ------------------------------ */

// Kept as the JSON text, not as an object: a parsed video description is several times bigger in memory than its text,
// and the only use is to write it to disk for yt-dlp (--load-info-json).
const rawCache = new Map<string, { at: number; raw: string }>();
const RAW_CACHE_MAX = config.weakMachine || config.hosted ? 8 : 20;
const quickCache = new Map<string, { at: number; info: VideoInfo }>();
const RAW_TTL = 15 * 60_000; // extracted stream URLs stay valid for hours; 15 min is very safe

/** Raw yt-dlp info for a video if we extracted it recently (lets downloads skip a second extraction). */
export function getCachedRaw(id: string): string | null {
  const h = rawCache.get(id);
  return h && Date.now() - h.at < RAW_TTL ? h.raw : null;
}

const DEFINITIVE = new Set(['private', 'age', 'region', 'members', 'live', 'invalid', 'cookies']);

interface Attempt { promise: Promise<{ code: number | null; stdout: string; stderr: string }>; abort: () => void }
function runInfo(url: string, client: string | null): Attempt {
  const proc = spawnYtDlp([...commonArgs(client), '-J', '--no-playlist', '--', url]); // warnings stay on: they reveal a failed JS challenge solver
  let stdout = '', stderr = '', done = false;
  const promise = new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const finish = (code: number | null) => { if (!done) { done = true; clearTimeout(t); resolve({ code, stdout, stderr }); } };
    const t = setTimeout(() => { killTree(proc); stderr += '\ntimed out'; finish(-2); }, 60_000);
    proc.stdout!.setEncoding('utf8').on('data', (d: string) => { stdout += d; });
    proc.stderr!.setEncoding('utf8').on('data', (d: string) => { stderr = (stderr + d).slice(-20_000); });
    proc.on('error', (e) => { stderr += String(e); finish(-1); });
    proc.on('close', (c) => finish(c));
  });
  return { promise, abort: () => killTree(proc) };
}

/**
 * Extracts video info using several YouTube player clients "hedged": the next client starts as soon as the
 * previous one fails (or after 10 s of waiting), and the first success wins. Fast when one client is slow or blocked.
 */

function extractRaw(url: string, skip: Array<string | null> = []): Promise<{ raw: RawInfo; client: string | null; warnings: string }> {
  return toolsIdle().then(() => extractRawNow(url, skip));
}
function extractRawNow(url: string, skip: Array<string | null> = []): Promise<{ raw: RawInfo; client: string | null; warnings: string }> {
  const first = skip.includes(ytClient) ? CLIENT_VARIANTS.find((v) => !skip.includes(v)) ?? ytClient : ytClient;
  const order = [first, ...CLIENT_VARIANTS.filter((v) => v !== first && !skip.includes(v))].slice(0, config.infoMaxAttempts);
  return new Promise((resolve, reject) => {
    const attempts: Attempt[] = [];
    let next = 0, active = 0, finished = false, firstErr: YtError | null = null;
    let timer: NodeJS.Timeout | undefined;
    const stopAll = () => { finished = true; if (timer) clearTimeout(timer); attempts.forEach((a) => a.abort()); };
    const launch = (): void => {
      if (finished || next >= order.length) return;
      const client = order[next++];
      const at = runInfo(url, client);
      attempts.push(at); active++;
      if (next < order.length) { if (timer) clearTimeout(timer); timer = setTimeout(() => { if (active < config.infoParallel) launch(); }, 3_000); }
      void at.promise.then((r) => {
        active--;
        if (finished) return;
        if (r.code === 0) {
          try { const raw = JSON.parse(r.stdout) as RawInfo; stopAll(); resolve({ raw, client, warnings: r.stderr }); return; }
          catch { /* fall through to failure handling */ }
        }
        const err = explainError(errorLines(r.stderr) || 'unparseable output');
        log('warn', 'info attempt failed', { client: client ?? 'default', code: err.code, detail: err.detail });
        firstErr ??= err;
        if (DEFINITIVE.has(err.code) || err.code === 'network') { stopAll(); reject(err); return; }
        if (next < order.length) launch();
        else if (active === 0) { stopAll(); reject(firstErr); }
      });
    };
    launch();
  });
}

export const hasVideoInfo = (id: string): boolean => { const h = cache.get(id); return !!h && Date.now() - h.at < h.ttl; };

/** Full video metadata (formats, sizes), cached for 10 minutes. `refresh` skips the cache (the Retry button). */
export function getVideoInfo(p: { id: string; url: string }, opts: { refresh?: boolean } = {}): Promise<VideoInfo> {
  if (opts.refresh) { cache.delete(p.id); rawCache.delete(p.id); }
  const hit = cache.get(p.id);
  if (hit && Date.now() - hit.at < hit.ttl) return Promise.resolve(hit.info);
  const running = inflight.get(p.id);
  if (running) return running;

  const job = (async () => {
    const started = Date.now();
    let res: { raw: RawInfo; client: string | null; warnings: string };
    // A Retry (refresh) must not hit the client that just gave a short or failed list again.
    const skip: Array<string | null> = opts.refresh && lastClient.has(p.id) ? [lastClient.get(p.id) ?? null] : [];
    try {
      res = await extractRaw(p.url, skip);
    } catch (e) {
      // Last resort: update yt-dlp (stable, then nightly if stable is already current) and try again.
      const err = e as YtError;
      if (!(err instanceof YtError) || DEFINITIVE.has(err.code) || !tools.managed || Date.now() - lastUpdate < 10 * 60_000) throw e;
      await updateYtDlp({ escalate: true }).catch(() => undefined);
      res = await extractRaw(p.url);
    }
    let info = buildVideoInfo(res.raw, p.id, res.warnings);
    const maxSec = config.limits.maxDurationSec;
    if (maxSec && info.duration && info.duration > maxSec) {
      throw new YtError(`Videos longer than ${Math.round(maxSec / 60)} minutes are only available in the free desktop app.`, 'toolong', false);
    }
    // A suspiciously short list usually means that client was throttled: try one different client and keep the better list.
    if (info.limited) {
      try {
        const alt = await extractRaw(p.url, [res.client]);
        const altInfo = buildVideoInfo(alt.raw, p.id, alt.warnings);
        const top = (i: typeof info) => Math.max(0, ...i.qualities.map((q) => q.res));
        if (altInfo.qualities.length > info.qualities.length || top(altInfo) > top(info)) { info = altInfo; res = alt; }
      } catch { /* keep the short list; the UI offers Retry */ }
    }
    log('info', 'format lookup finished', { id: p.id, seconds: (Date.now() - started) / 1000, client: res.client ?? 'default', limited: info.limited });
    lastClient.set(p.id, res.client);
    if (lastClient.size > 200) lastClient.delete(lastClient.keys().next().value as string);
    if (!info.limited) ytClient = res.client; // never pin a client that only gave a short list
    if (info.limited) log('warn', 'short format list', { id: p.id, qualities: info.qualities.map((q) => q.label).join(',') });
    cache.set(p.id, { at: Date.now(), ttl: info.limited ? LIMITED_TTL : config.metaCacheMs, info });
    if (cache.size > 200) cache.delete(cache.keys().next().value as string);
    rawCache.set(p.id, { at: Date.now(), raw: JSON.stringify(res.raw) });
    if (rawCache.size > RAW_CACHE_MAX) rawCache.delete(rawCache.keys().next().value as string);
    return info;
  })().finally(() => inflight.delete(p.id));
  inflight.set(p.id, job);
  return job;
}

/** Whatever is already known about a video, without any network call (null when nothing is cached). */
export function peekInfo(id: string): VideoInfo | null {
  const full = cache.get(id);
  if (full && Date.now() - full.at < full.ttl) return full.info;
  const q = quickCache.get(id);
  if (q && Date.now() - q.at < config.metaCacheMs) return q.info;
  return null;
}

/**
 * Instant lookup through YouTube's public oEmbed endpoint (title, channel, thumbnail in ~200 ms).
 * Falls back to the full yt-dlp lookup when oEmbed can't answer (age-restricted, non-embeddable, offline).
 */
export async function getQuickInfo(p: { id: string; url: string }): Promise<VideoInfo> {
  const full = cache.get(p.id);
  if (full && Date.now() - full.at < full.ttl) return full.info;
  const q = quickCache.get(p.id);
  if (q && Date.now() - q.at < config.metaCacheMs) return q.info;
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(p.url)}`, { signal: AbortSignal.timeout(7000) });
    if (res.status === 404) throw new YtError('Video unavailable.', 'removed', false);
    if (res.ok) {
      const j = (await res.json()) as { title?: string; author_name?: string };
      const info: VideoInfo = {
        type: 'video', url: p.url, videoId: p.id,
        title: (j.title ?? 'Untitled').slice(0, 300), channel: (j.author_name ?? 'YouTube').slice(0, 200),
        duration: null, uploadDate: null, viewCount: null,
        thumbnail: `https://i.ytimg.com/vi/${p.id}/hqdefault.jpg`,
        detailed: false, limited: false, qualities: [], audio: { m4a: null, available: true }, defaultKey: null,
      };
      quickCache.set(p.id, { at: Date.now(), info });
      if (quickCache.size > 300) quickCache.delete(quickCache.keys().next().value as string);
      return info;
    }
  } catch (e) {
    if (e instanceof YtError) throw e;
    /* network problem or timeout: use yt-dlp below */
  }
  return getVideoInfo(p);
}

/** Real resolution of a finished video file (e.g. "1080p"), read from ffmpeg's banner. */
export async function probeResolution(file: string): Promise<string | null> {
  if (!tools.ffmpeg) return null;
  const r = await exec(tools.ffmpeg, ['-hide_banner', '-i', file], 15_000);
  const m = /Video:[^\n]*?(\d{2,5})x(\d{2,5})/.exec(r.stderr);
  if (!m) return null;
  return `${Math.min(Number(m[1]), Number(m[2]))}p`;
}

/* ------------------------------ download args ------------------------------ */

/**
 * yt-dlp format selector + sort order for a video job.
 * - The chosen quality is matched by its real pixel limits (maxW x maxH), frame-rate class and HDR flag, so a vertical
 *   1080x1920 "1080p" and a wide 1920x804 "1080p" both get the stream the dropdown promised.
 * - Without known limits (playlists) the choice is a cap on the SHORT side: `-S res:N` ("res" is yt-dlp's smallest dimension).
 */
export function buildFormatSelector(job: Pick<Job, 'format' | 'res' | 'hfr' | 'hdr' | 'maxW' | 'maxH'>): { f: string; s: string } {
  // Strict: exact size, frame-rate class, HDR flag and codec. No fallback to anything else.
  const exact = job.maxH !== null;
  const D = `${job.maxW ? `[width=${job.maxW}]` : ''}${job.maxH ? `[height=${job.maxH}]` : ''}`;
  const V = exact ? `${job.hfr ? '[fps>30]' : '[fps<=?30]'}${job.hdr ? '[dynamic_range!=SDR]' : '[dynamic_range=?SDR]'}` : '';
  const cap = Math.round(job.res ?? 1080);
  const C = job.format === 'webm' ? '[ext=webm]' : job.format === 'mp4' ? '[vcodec^=avc1]' : '';
  const a = job.format === 'webm' ? 'ba[ext=webm]' : 'ba[ext=m4a]';
  const f = [`bv*${C}${D}${V}+${a}`, ...(job.format === 'webm' ? [] : [`bv*${C}${D}${V}+ba`]), `b${C}${D}${V}`].join('/');
  return { f, s: `res:${cap},vcodec:${job.format === 'webm' ? 'vp9,acodec:opus' : 'h264,acodec:aac'}` };
}

/**
 * The source video for a 3GP file: never more than the picture needs. The frame is 4:3 and a 16:9 video fits its width, so
 * VGA (640x480) only needs a 360p source (640x360); 240p and 144p need their own height. A hard height limit is used (not only a
 * sort), the smallest file among equal heights is preferred, and only if the video has nothing that small is its smallest stream taken.
 */
export function gpSource(res: number | null): { f: string; s: string } {
  const g = gpSize(res);
  const cap = g.res === 480 ? 360 : g.res;
  return { f: `bv*[height<=?${cap}]+ba/b[height<=?${cap}]/wv*+ba/w`, s: `res:${cap},+size` };
}

/**
 * Audio downloads take the audio-only stream. When a short or throttled lookup has none, the fallback is a small combined
 * stream (360p or lower), never the best one: "ba*" / "b" would pick the 720p/1080p combined stream and download 40-50 MB
 * of video for a 3 minute song that ends up as a 5 MB MP3.
 */
export const AUDIO_ONLY_MP3 = 'ba/ba*[height<=?360]/wa*';
export const AUDIO_ONLY_M4A = 'ba[ext=m4a]/ba/ba*[height<=?360]/wa*';

/* ------------------------------ captions (MP4 only, best effort) ------------------------------ */

const SUB_FIRST = ['en', 'ur', 'hi', 'ar']; // wanted manual captions, in this order
const SUB_MAX = 3;                          // a few tracks are enough; more requests only trigger YouTube's rate limit
const ISO3: Record<string, string> = { en: 'eng', ur: 'urd', hi: 'hin', ar: 'ara', es: 'spa', fr: 'fre', de: 'ger', pt: 'por', ru: 'rus', tr: 'tur', id: 'ind', bn: 'ben', pa: 'pan', fa: 'per', zh: 'chi', ja: 'jpn', ko: 'kor', it: 'ita' };

/**
 * Which captions to attach: the video's own captions in English / Urdu / Hindi / Arabic when it has them; if it has none of
 * those, its first caption, or else its auto-generated captions in the spoken language. Never more than SUB_MAX.
 */
export function pickCaptionLangs(raw: { subtitles?: Record<string, unknown>; automatic_captions?: Record<string, unknown> }): string[] {
  const manual = Object.keys(raw.subtitles ?? {}).filter((l) => l !== 'live_chat');
  const base = (l: string) => l.split(/[-_]/)[0].toLowerCase();
  const out: string[] = [];
  for (const want of SUB_FIRST) {
    const hit = manual.find((l) => l.toLowerCase() === want) ?? manual.find((l) => base(l) === want);
    if (hit && !out.includes(hit)) out.push(hit);
  }
  if (!out.length && manual.length) out.push(manual[0]);
  if (!out.length) {
    const auto = Object.keys(raw.automatic_captions ?? {}).find((l) => l.endsWith('-orig'));
    if (auto) out.push(auto);
  }
  return out.slice(0, SUB_MAX);
}

/** Downloads the caption files only (no video). Never throws: whatever could be fetched is returned, an error or a rate limit gives []. */
export async function fetchCaptions(dir: string, infoJson: string, langs: string[]): Promise<Array<{ lang: string; file: string }>> {
  if (!langs.length) return [];
  const ctl: { p: ChildProcess | null } = { p: null };
  const run = new Promise<void>((resolve) => {
    const p = spawnYtDlp([
      ...commonArgs(), '--skip-download', '--no-playlist', '--ignore-errors', '--retries', '1', '--sleep-subtitles', '1',
      '--write-subs', '--write-auto-subs', '--sub-langs', langs.join(','), '--sub-format', 'vtt/best',
      '-o', `subtitle:${path.join(dir, 'cap.%(ext)s')}`, '--load-info-json', infoJson,
    ]);
    ctl.p = p;
    p.stdout!.resume(); p.stderr!.resume();
    p.on('error', () => resolve());
    p.on('close', () => resolve());
  });
  const timeout = new Promise<void>((resolve) => setTimeout(() => { if (ctl.p) killTree(ctl.p); resolve(); }, 30_000).unref());
  await Promise.race([run, timeout]);
  const found: Array<{ lang: string; file: string }> = [];
  try {
    for (const name of fs.readdirSync(dir)) {
      const m = /^cap\.(.+)\.vtt$/.exec(name);
      if (m) found.push({ lang: m[1], file: path.join(dir, name) });
    }
  } catch { /* nothing */ }
  return found.sort((a, b) => langs.indexOf(a.lang) - langs.indexOf(b.lang)).slice(0, SUB_MAX);
}

/** ffmpeg arguments that add the caption files to an MP4 as switchable subtitle tracks (the picture and sound are copied as they are). */
export function buildEmbedCaptionArgs(video: string, caps: Array<{ lang: string; file: string }>, out: string): string[] {
  const args = ['-hide_banner', '-nostdin', '-y', '-i', video];
  for (const c of caps) args.push('-i', c.file);
  args.push('-map', '0:v', '-map', '0:a?');
  caps.forEach((_, i) => args.push('-map', String(i + 1)));
  args.push('-c', 'copy', '-c:s', 'mov_text');
  caps.forEach((c, i) => args.push(`-metadata:s:s:${i}`, `language=${ISO3[c.lang.split(/[-_]/)[0].toLowerCase()] ?? 'und'}`));
  args.push('-movflags', '+faststart', '-f', 'mp4', out);
  return args;
}

/** Builds the yt-dlp argument array (never a shell string). */
export function buildDownloadArgs(job: Job, template: string, infoJson?: string): string[] {
  const args = [
    ...commonArgs(),
    '--newline', '--continue', '--no-playlist', '--no-mtime',
    '--concurrent-fragments', String(config.fragments), // 8 on strong PCs, 4 on weak PCs and hosted servers (see profile.ts)
    '--http-chunk-size', '10M', // avoids per-connection throttling on large streams
    '--progress-template', 'download:__P__%(progress)j',
    '-o', template,
  ];
  if (config.limits.maxFilesizeMb) args.push('--max-filesize', `${config.limits.maxFilesizeMb}M`); // hosted servers only
  if (config.useAria2c) args.push('--downloader', 'aria2c', '--downloader-args', 'aria2c:-x 16 -s 16 -k 1M');

  switch (job.format) {
    case 'mp4': case 'mp4best': {
      const { f, s } = buildFormatSelector(job);
      args.push('-f', f, '-S', s, '--merge-output-format', 'mp4', '--remux-video', 'mp4');
      break;
    }
    case 'webm': {
      const { f, s } = buildFormatSelector(job);
      args.push('-f', f, '-S', s, '--merge-output-format', 'webm');
      break;
    }
    case '3gp': {
      // Only a small source is fetched (see gpSource), then converted to 3GP (see build3gpArgs).
      const { f, s } = gpSource(job.res);
      args.push('-f', f, '-S', s, '--merge-output-format', 'mkv');
      break;
    }
    case 'mp3':
      // Audio only: the audio stream alone is fetched, never a video. A chosen bitrate (YouTube's source is ~128-160 kbps, so higher values only make the file bigger).
      args.push('-f', AUDIO_ONLY_MP3, '-x', '--audio-format', 'mp3', '--audio-quality', job.kbps ? `${Math.round(job.kbps)}K` : '0');
      break;
    case 'm4a':
      args.push('-f', AUDIO_ONLY_M4A, '-x', '--audio-format', 'm4a', '--audio-quality', '0');
      break;
  }
  if (infoJson) args.push('--load-info-json', infoJson);
  else args.push('--', job.url);
  return args;
}

/** ffmpeg arguments that turn a downloaded video into a 3GP file: MPEG-4 video in one of the three classic phone frames
 *  (176x144, 320x240, VGA 640x480; the picture is fitted inside the frame with black bars, never stretched) plus AAC audio. */
export function build3gpArgs(src: string, out: string, res: number | null, amr = false): string[] {
  const g = gpSize(res);
  const vf = `scale=${g.w}:${g.h}:force_original_aspect_ratio=decrease,pad=${g.w}:${g.h}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${g.fps}`;
  // Keypad-phone friendly: 144p is H.263 (every 3GP phone plays it), the others MPEG-4 Simple Profile; no B-frames, modest bitrate and frame rate.
  const video = g.res === 144 ? ['-c:v', 'h263'] : ['-c:v', 'mpeg4', '-bf', '0'];
  // Audio: AMR-NB (8 kHz mono, what the oldest phones expect) when this ffmpeg can make it, otherwise low-rate mono AAC. VGA is for newer phones: stereo AAC.
  const audio = g.res === 480 ? ['-c:a', 'aac', '-b:a', `${g.ak}k`, '-ac', '2', '-ar', '44100']
    : amr ? ['-c:a', 'libopencore_amrnb', '-b:a', '12.2k', '-ac', '1', '-ar', '8000']
      : ['-c:a', 'aac', '-b:a', `${g.ak}k`, '-ac', '1', '-ar', '32000'];
  return [
    '-hide_banner', '-nostdin', '-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn',
    '-vf', vf, ...video, '-b:v', `${g.vk}k`, '-maxrate', `${Math.round(g.vk * 1.3)}k`, '-bufsize', `${g.vk * 2}k`, '-pix_fmt', 'yuv420p',
    ...audio, '-movflags', '+faststart', '-f', '3gp', out,
  ];
}

let amrChecked: boolean | null = null;
/** True when the bundled ffmpeg can encode AMR-NB audio (checked once). */
export async function ffmpegHasAmr(): Promise<boolean> {
  if (amrChecked !== null) return amrChecked;
  if (!tools.ffmpeg) return false;
  const r = await exec(tools.ffmpeg, ['-hide_banner', '-encoders'], 15_000);
  amrChecked = r.code === 0 && /libopencore_amrnb/.test(r.stdout);
  return amrChecked;
}

/** Runs ffmpeg (used for the 3GP conversion). Resolves with its exit code and the end of its messages. */
export function spawnFfmpeg(args: string[], onStart: (p: ChildProcess) => void): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    if (!tools.ffmpeg) { resolve({ code: -1, stderr: 'ffmpeg not found' }); return; }
    const p = spawn(tools.ffmpeg, args, { windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'ignore', 'pipe'] });
    onStart(p);
    let stderr = '';
    p.stderr!.setEncoding('utf8');
    p.stderr!.on('data', (c: string) => { stderr = (stderr + c).slice(-4000); });
    p.on('error', (e) => resolve({ code: -1, stderr: String(e) }));
    p.on('close', (code) => resolve({ code, stderr }));
  });
}

export function spawnYtDlp(args: string[]): ChildProcess {
  const p = spawn(tools.ytdlp, args, {
    windowsHide: true,
    detached: process.platform !== 'win32', // own process group so we can kill ffmpeg too
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  trackYtDlp(p);
  return p;
}

/* ------------------------------ playlists ------------------------------ */

export const PLAYLIST_MAX = 100;   // hosted servers use config.limits.playlistMax (25)
const plCache = new Map<string, { at: number; info: PlaylistInfo }>();

interface RawPlaylist {
  title?: string; channel?: string; uploader?: string; playlist_count?: number;
  entries?: Array<{ id?: string; title?: string; duration?: number | null; availability?: string | null } | null>;
}

/** Turns yt-dlp's flat playlist JSON into our shape. Skips deleted/private entries. */
export function normalizePlaylist(raw: RawPlaylist, listId: string, url: string, max = PLAYLIST_MAX): PlaylistInfo {
  const entries = (raw.entries ?? [])
    .filter((e): e is NonNullable<typeof e> => !!e && typeof e.id === 'string' && /^[\w-]{11}$/.test(e.id))
    .filter((e) => !/^\[(deleted|private) video\]$/i.test(e.title ?? '') && !['private', 'needs_auth', 'premium_only'].includes(e.availability ?? ''))
    .slice(0, max)
    .map((e) => ({ id: e.id as string, title: (e.title ?? 'Video').slice(0, 300), duration: typeof e.duration === 'number' ? Math.round(e.duration) : null }));
  return {
    type: 'playlist', url, listId,
    title: (raw.title ?? 'Playlist').slice(0, 300),
    channel: (raw.channel ?? raw.uploader ?? 'YouTube').slice(0, 200),
    count: entries.length,
    total: Math.max(raw.playlist_count ?? 0, entries.length),
    thumbnail: entries[0] ? `https://i.ytimg.com/vi/${entries[0].id}/hqdefault.jpg` : '',
    entries,
  };
}

export async function getPlaylistInfo(p: { id: string; url: string }): Promise<PlaylistInfo> {
  const hit = plCache.get(p.id);
  if (hit && Date.now() - hit.at < config.metaCacheMs) return hit.info;
  const max = config.limits.playlistMax;
  // The client is passed in, never written to the shared variable while a request is waiting: another lookup running at
  // the same time would otherwise use a client that was only being tried here.
  const run = (client: string | null) => exec(tools.ytdlp, [...commonArgs(client), '-J', '--flat-playlist', '--playlist-end', String(max), '--no-warnings', '--', p.url], 120_000);
  await toolsIdle();
  let r = await run(ytClient);
  if (r.code !== 0) {
    let err = explainError(r.stderr);
    for (const v of CLIENT_VARIANTS) {
      if (!((err.retryable || err.code === 'removed')) || v === ytClient) continue;
      r = await run(v);
      if (r.code === 0) { ytClient = v; break; }
      err = explainError(r.stderr);
    }
    if (r.code !== 0) throw err;
  }
  let raw: RawPlaylist;
  try { raw = JSON.parse(r.stdout) as RawPlaylist; } catch { throw new YtError('Couldn’t read playlist.', 'parse', true); }
  const info = normalizePlaylist(raw, p.id, p.url, max);
  if (info.count === 0) throw new YtError('Playlist is empty or private.', 'private', false);
  plCache.set(p.id, { at: Date.now(), info });
  if (plCache.size > 50) plCache.delete(plCache.keys().next().value as string);
  return info;
}

/** True when `text` looks like an exported Netscape cookies.txt with YouTube/Google cookies in it. */
export function looksLikeCookies(text: string): boolean {
  let rows = 0;
  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/^#HttpOnly_/, '');
    if (!l.trim() || l.startsWith('#')) continue;
    const f = l.split('\t');
    if (f.length >= 7 && /(youtube|google)\.com$/i.test(f[0].replace(/^\./, ''))) rows++;
  }
  return rows > 0;
}

/** Copies COOKIES_FILE to a writable place (hosts such as Render mount secret files read-only) after checking it. */
export function prepareCookies(): void {
  tools.cookiesProblem = '';
  if (!config.cookiesFile) return;
  try {
    const text = fs.readFileSync(config.cookiesFile, 'utf8');
    if (!looksLikeCookies(text)) {
      tools.cookiesProblem = 'The cookies file on the server is not valid: it must be exported YouTube cookies (starting with “# Netscape HTTP Cookie File”), not other text.';
      log('warn', 'COOKIES_FILE is not a valid cookies.txt; ignoring it', {});
      return;
    }
    const dest = path.join(config.dataDir, 'cookies.txt');
    fs.mkdirSync(config.dataDir, { recursive: true });
    try { fs.rmSync(dest, { force: true }); } catch { /* ignore */ }
    fs.writeFileSync(dest, text, { mode: 0o600 }); // the source may be read-only; yt-dlp needs to write its copy back
    tools.cookies = dest;
    log('info', 'YouTube cookies loaded');
  } catch (e) {
    tools.cookiesProblem = 'The cookies file is missing or unreadable on the server.';
    log('warn', 'COOKIES_FILE is set but could not be read; continuing without cookies', { error: (e as Error).message });
  }
}
