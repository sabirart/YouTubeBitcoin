// Download manager: one job per requested download, owned by an anonymous browser client.
// Handles scheduling (global concurrency limit), progress, merge phase, automatic retries,
// cancellation, file serving and cleanup.
import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { config } from './config.js';
import { log } from './log.js';
import { loadJobs, saveJobs } from './store.js';
import { HttpError, sanitizeFilename } from './validate.js';
import { openFile, revealFile } from './os.js';
import {
  BLOCK_CODES, YtError, buildDownloadArgs, dropCachedInfo, explainError, getCachedRaw, getPlaylistInfo, getQuickInfo, hasVideoInfo, getVideoInfo, killTree, peekInfo, pickQuality, probeResolution,
  qualitiesFor, rotateClient, spawnYtDlp, toolsIdle,
} from './ytdlp.js';
import { isAudio, type Format, type Job, type Quality, type Status, type VideoInfo } from './types.js';

const ACTIVE: Status[] = ['fetching', 'downloading', 'merging'];
const MEDIA = new Set(['mp4', 'webm', 'mkv', 'mp3', 'm4a', 'opus', 'ogg', 'mov']);
// Every failure is retried automatically; only how often differs. The counter restarts whenever a try made progress,
// so a download that keeps moving is never given up, while one that cannot start is not retried forever.
const MAX_RETRIES = 5;
const NETWORK_RETRIES = 10;                 // no internet for a moment: keep trying a little longer
const CONFIRM_RETRIES = 1;                  // private / removed / age-restricted...: one fresh look to be sure, then stop
const SHORT_RETRIES = 2;                    // "quality not available": a fresh format list sometimes has it
const CONFIRM_CODES = new Set(['private', 'age', 'region', 'members', 'live', 'invalid', 'cookies', 'removed']);
const SOFT_CODES = new Set(['network', 'stall', 'ratelimit']);   // connection hiccups: the saved lookup is still good, so the retry reuses it
const retryDelay = (n: number): number => Math.min(6000, 800 * n);   // 0.8s, 1.6s, 2.4s ... up to 6s
const PREPARE_TIMEOUT_MS = 40_000;          // the lookup before a download may not keep the row on "Preparing" longer than this
const STALL_MS = 40_000;                    // a running yt-dlp that reports no progress for this long is restarted
const STALE_MS = 24 * 60 * 60 * 1000;
const LOADING_TITLE = 'Loading title…';
const INTERRUPTED = 'Download interrupted. Press retry to continue.'; // only found in state files written by older versions
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Runtime { abort: null | 'cancel' | 'shutdown' | 'pause'; proc: ChildProcess | null; lastEmit: number }

/** res = the quality's label number (short side); hfr/hdr pick the 60 fps / HDR variant; kbps is the MP3 bitrate. */
export interface NewDownload {
  ownerId: string; url: string; videoId: string; format: Format;
  res: number | null; hfr: boolean; hdr: boolean; kbps: number | null;
  /** Extension requests: queue at once and match the closest available quality when the format list is known. */
  fit?: 'wish' | 'quality' | null;
  /** false = leave the finished file in the app (no copy into the Downloads folder). Default true. */
  autoSave?: boolean;
}
/** What the browser sees: no owner id, no file-system path (`saved` only says whether a copy is in the Downloads folder). */
export type PublicJob = Omit<Job, 'ownerId' | 'savedPath'> & { saved: boolean };

const DEFAULT_KBPS = 192;
const mp3Size = (duration: number | null, kbps: number): number | null => (duration ? Math.round(duration * kbps * 125) : null);
const PENDING: Status[] = ['queued', 'paused', ...ACTIVE];

/** Fills in fields that older state.json files do not have (before quality keys existed, `height` was the filter). */
function normalizeJob(j: Job & { height?: number | null }): Job {
  j.res ??= j.height ?? null;
  j.hfr ??= false;
  j.hdr ??= false;
  j.maxW ??= null;
  j.maxH ??= j.height ?? null;
  j.kbps ??= null;
  j.savedPath ??= null;
  j.autoSave ??= true;
  j.fit ??= null;
  delete j.height;
  return j;
}

/** What the browser sees (no owner id, no internals). */
export function publicJob(j: Job): PublicJob {
  const { ownerId: _o, savedPath, ...rest } = j;
  void _o;
  return { ...rest, saved: savedPath !== null };
}

export class DownloadManager extends EventEmitter {
  jobs: Job[] = [];
  private rt = new Map<string, Runtime>();
  private timers = new Set<NodeJS.Timeout>();
  private cleanupTimer?: NodeJS.Timeout;
  private fileTimer?: NodeJS.Timeout;
  private hydrating = new Map<string, Promise<void>>(); // jobs whose title is still being looked up
  private lastCode = new Map<string, string>();            // why each job's last try failed (decides how its retry starts)

  /* ---------------------------- lifecycle ---------------------------- */

  init(): void {
    fs.mkdirSync(config.downloadsDir, { recursive: true });
    // Anything that was running when the app stopped simply continues: it goes back to the queue and picks up from the
    // partial files that are still on disk (older versions marked such downloads as failed).
    this.jobs = loadJobs().map(normalizeJob).map((j) => {
      if (ACTIVE.includes(j.status) || (j.status === 'failed' && j.error === INTERRUPTED)) this.markInterrupted(j);
      else if (j.status === 'queued') j.error = null;
      j.retryAt = null;
      if (j.status === 'completed') j.fileAvailable = this.hasFile(j);
      return j;
    });
    this.setMaxListeners(500);
    this.cleanupTimer = setInterval(() => this.cleanup(), 60_000);
    // Files the person deletes (or restores) in Explorer are noticed within seconds.
    this.fileTimer = setInterval(() => this.checkFiles(), 10_000);
    this.fileTimer.unref();
    this.cleanup();
    this.sweepOrphans();
    this.schedule();
  }

  activeCount(): number { return this.jobs.filter((j) => ACTIVE.includes(j.status)).length; }

  async shutdown(): Promise<void> {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    if (this.fileTimer) clearInterval(this.fileTimer);
    for (const t of this.timers) clearTimeout(t);
    for (const rt of this.rt.values()) { rt.abort = 'shutdown'; if (rt.proc) killTree(rt.proc); }
    for (const j of this.jobs) if (ACTIVE.includes(j.status)) this.markInterrupted(j);
    await sleep(300);
    this.persist(true);
  }

  /* ---------------------------- helpers ---------------------------- */

  private persist(immediate = false): void { saveJobs(() => this.jobs, immediate); }

  /** Puts a download that was cut off (app closed, PC restarted) back in the queue; it continues where it stopped. */
  private markInterrupted(j: Job): void {
    j.status = 'queued'; j.error = null; j.phase = null; j.speed = null; j.eta = null; j.retryAt = null; j.attempts = 0;
  }

  private touch(job: Job, immediate = false): void {
    const rt = this.rt.get(job.id);
    const now = Date.now();
    if (!immediate && rt && now - rt.lastEmit < 200) return;
    if (rt) rt.lastEmit = now;
    this.emit('event', { owner: job.ownerId, type: 'job', data: publicJob(job) });
    this.persist();
  }
  private setStatus(job: Job, status: Status): void { job.status = status; this.touch(job, true); }

  forOwner(ownerId: string): PublicJob[] {
    return this.jobs.filter((j) => j.ownerId === ownerId).map(publicJob);
  }
  /** Returns the job only if it belongs to this client. */
  get(id: string, ownerId: string): Job | undefined {
    return this.jobs.find((j) => j.id === id && j.ownerId === ownerId);
  }

  private dirOf(id: string): string { return path.join(config.downloadsDir, id); }
  private listDir(id: string): string[] {
    try { return fs.readdirSync(this.dirOf(id)); } catch { return []; }
  }
  /** Final media file: exactly "<id>.<ext>" (intermediate "<id>.f137.mp4" parts are ignored). */
  private mainFile(job: Job): string | null {
    let bestP: string | null = null, bestS = -1;
    for (const n of this.listDir(job.id)) {
      const parts = n.split('.');
      if (parts.length !== 2 || parts[0] !== job.id || !MEDIA.has(parts[1].toLowerCase())) continue;
      const p = path.join(this.dirOf(job.id), n);
      const s = fs.statSync(p).size;
      if (s > bestS) { bestP = p; bestS = s; }
    }
    return bestP;
  }
  /** True while the finished file exists: the copy in the Downloads folder or the temporary one. */
  private hasFile(j: Job): boolean {
    return (j.savedPath !== null && fs.existsSync(j.savedPath)) || this.mainFile(j) !== null;
  }
  /** The file to hand out: the copy in the Downloads folder if it is still there, otherwise the temporary one. */
  servePath(job: Job): string | null {
    if (job.savedPath && fs.existsSync(job.savedPath)) return job.savedPath;
    return this.filePath(job);
  }
  /** Resolved path of a servable temporary file, guarded against path traversal. */
  filePath(job: Job): string | null {
    const p = this.mainFile(job);
    if (!p) return null;
    const root = path.resolve(config.downloadsDir) + path.sep;
    const real = path.resolve(p);
    return real.startsWith(root) ? real : null;
  }
  private rmDir(id: string): void { try { fs.rmSync(this.dirOf(id), { recursive: true, force: true }); } catch { /* locked */ } }
  private async settle(id: string): Promise<void> {
    for (let i = 0; i < 50 && this.rt.has(id); i++) await sleep(100);
  }

  /* ---------------------------- public actions ---------------------------- */

  /**
   * Starts one download. The requested quality is resolved against the real format list first (so "1080" on a vertical
   * video really means 1080x1920), and the duplicate check compares what will actually be downloaded.
   * `duplicate` is true when the same video + format + resolved quality is already queued or running.
   */
  async add(req: NewDownload): Promise<{ job: PublicJob; duplicate: boolean }> {
    const audio = isAudio(req.format);
    let res: number | null = null, hfr = false, hdr = false, maxW: number | null = null, maxH: number | null = null;
    let kbps: number | null = null, label: string, est: number | null = null;
    let pending = false;
    // The job must appear in the queue at once, so nothing below waits for the network: it uses whatever is already
    // cached, and the rest (title, exact quality) is filled in by the background steps after the job exists.
    let info: VideoInfo | null = peekInfo(req.videoId);
    if (audio) {
      kbps = req.format === 'mp3' ? req.kbps ?? DEFAULT_KBPS : null;
      label = req.format === 'mp3' ? 'MP3' : 'M4A';
      est = req.format === 'mp3' ? (info?.duration ? mp3Size(info.duration, kbps as number) : null) : info?.audio.m4a ?? null;
    } else if (req.res !== null && !req.fit && hasVideoInfo(req.videoId)) {
      // The page already loaded the full format list (a cache hit, so this is instant): resolve the exact quality now.
      try { info = await getVideoInfo({ id: req.videoId, url: req.url }); }
      catch (e) { if (e instanceof YtError && e.retryable) e.statusCode = 503; throw e; }
      const list = qualitiesFor(info, req.format);
      const q = pickQuality(list.filter((x) => x.res === req.res), { res: req.res, hfr: req.hfr, hdr: req.hdr });
      if (!q) throw new HttpError(422, 'That quality isn’t available in this format. Reload and choose another.');
      res = q.res; hfr = q.hfr; hdr = q.hdr; [maxW, maxH] = q.dims?.[req.format as 'mp4' | 'mp4best' | 'webm'] ?? [q.maxW, q.maxH];
      label = q.label;
      est = q.sizes[req.format as 'mp4' | 'mp4best' | 'webm'];
    } else {
      // Queued before the quality list is known: matched when the download starts.
      pending = true;
      res = req.res; hfr = req.hfr; hdr = req.hdr; label = res ? `${res}p` : 'Best';
    }

    const mine = this.jobs.filter((j) => j.ownerId === req.ownerId);
    const dup = mine.find((j) => PENDING.includes(j.status) && j.videoId === req.videoId && j.format === req.format &&
      j.res === res && j.hfr === hfr && j.hdr === hdr && j.kbps === kbps);
    if (dup) return { job: publicJob(dup), duplicate: true };
    if (mine.filter((j) => PENDING.includes(j.status)).length >= config.maxPerClient) {
      throw new HttpError(429, `Too many pending downloads.`);
    }
    if (this.jobs.length >= config.maxJobs) {
      throw new HttpError(503, 'Server busy. Try later.');
    }

    const job: Job = {
      id: randomUUID(), ownerId: req.ownerId,
      pending, url: req.url, videoId: req.videoId, title: info?.title ?? LOADING_TITLE, channel: info?.channel ?? '',
      thumbnail: info?.thumbnail ?? `https://i.ytimg.com/vi/${req.videoId}/hqdefault.jpg`, duration: info?.duration ?? null,
      format: req.format, res, hfr, hdr, maxW, maxH, kbps, qualityLabel: label,
      status: 'queued', phase: null, progress: 0, speed: null, eta: null, downloaded: 0, total: null, estSize: est,
      error: null, attempts: 0, retryAt: null, fileName: null, fileSize: null, fileAvailable: false,
      savedPath: null, autoSave: req.autoSave !== false, fit: pending ? req.fit ?? null : null,
      createdAt: Date.now(), completedAt: null,
    };
    this.jobs.push(job);
    this.touch(job, true);   // the browser shows it right now
    this.schedule();
    if (!info) this.hydrate(job);
    // Start the format lookup now, so it is already done (or well under way) when the download gets its turn.
    if (!hasVideoInfo(req.videoId)) void getVideoInfo({ id: req.videoId, url: req.url }).catch(() => undefined);
    return { job: publicJob(job), duplicate: false };
  }

  /** Looks the title up after the job is already in the queue (about 200 ms through oEmbed) and updates the row. */
  private hydrate(job: Job): void {
    const p = (async () => {
      try {
        const info = await getQuickInfo({ id: job.videoId, url: job.url });
        if (!this.jobs.includes(job)) return;
        job.title = info.title; job.channel = info.channel; job.duration = info.duration ?? job.duration;
        if (job.estSize === null && isAudio(job.format)) {
          job.estSize = job.format === 'mp3' ? (info.duration ? mp3Size(info.duration, job.kbps ?? DEFAULT_KBPS) : null) : info.audio.m4a;
        }
        this.touch(job, true);
      } catch {
        // The download itself reports a real problem (private, removed...). Only make sure the row never keeps the placeholder.
        if (job.title === LOADING_TITLE) { job.title = `YouTube video ${job.videoId}`; this.touch(job, true); }
      }
    })().finally(() => this.hydrating.delete(job.id));
    this.hydrating.set(job.id, p);
  }

  /**
   * Adds every video of a playlist as its own download (they run a few at a time). The formats of each video are not
   * known up front, so the chosen resolution is a cap ("up to 1080p") applied to the short side of each video.
   */
  async addPlaylist(req: { ownerId: string; listId: string; url: string; format: Format; res: number | null; kbps: number | null }): Promise<{ jobs: PublicJob[]; duplicates: number }> {
    const pl = await getPlaylistInfo({ id: req.listId, url: req.url });
    const audio = isAudio(req.format);
    const res = audio ? null : req.res ?? 1080;
    const kbps = req.format === 'mp3' ? req.kbps ?? DEFAULT_KBPS : null;
    const label = audio ? req.format.toUpperCase() : `Up to ${res}p`;
    const pending = (j: Job) => j.ownerId === req.ownerId && PENDING.includes(j.status);
    const room = config.maxPerClient - this.jobs.filter(pending).length;
    if (room <= 0) throw new HttpError(429, 'Too many pending downloads.');
    if (this.jobs.length + Math.min(room, pl.entries.length) > config.maxJobs) throw new HttpError(503, 'Server busy. Try later.');

    const out: PublicJob[] = [];
    let duplicates = 0;
    for (const e of pl.entries.slice(0, room)) {
      const dup = this.jobs.find((j) => pending(j) && j.videoId === e.id && j.format === req.format && j.res === res &&
        !j.hfr && !j.hdr && j.maxH === null && j.kbps === kbps);
      if (dup) { out.push(publicJob(dup)); duplicates++; continue; }
      const job: Job = {
        id: randomUUID(), ownerId: req.ownerId,
        url: `https://www.youtube.com/watch?v=${e.id}`, videoId: e.id, title: e.title, channel: pl.channel,
        thumbnail: `https://i.ytimg.com/vi/${e.id}/hqdefault.jpg`, duration: e.duration,
        format: req.format, res, hfr: false, hdr: false, maxW: null, maxH: null, kbps, qualityLabel: label,
        status: 'queued', phase: null, progress: 0, speed: null, eta: null, downloaded: 0, total: null,
        estSize: req.format === 'mp3' ? mp3Size(e.duration, kbps as number) : null,
        error: null, attempts: 0, retryAt: null, fileName: null, fileSize: null, fileAvailable: false,
        savedPath: null, autoSave: true,
        createdAt: Date.now(), completedAt: null,
      };
      this.jobs.push(job);
      this.touch(job, true);
      out.push(publicJob(job));
    }
    this.schedule();
    return { jobs: out, duplicates };
  }

  /** Cancels a running download or dismisses a finished/failed one. Everything is deleted. */
  async remove(id: string, ownerId: string): Promise<void> {
    const j = this.get(id, ownerId);
    if (!j) return;
    const rt = this.rt.get(id);
    if (rt) { rt.abort = 'cancel'; if (rt.proc) killTree(rt.proc); }
    this.jobs = this.jobs.filter((x) => x.id !== id);
    this.emit('event', { owner: ownerId, type: 'removed', data: { id } });
    this.persist();
    await this.settle(id);
    this.rmDir(id);
    this.schedule();
  }

  /** Stops every unfinished download of this client. Partial files are kept, so Resume continues where it stopped. */
  pauseAll(ownerId: string): number {
    let n = 0;
    for (const j of this.jobs) {
      if (j.ownerId !== ownerId || !(j.status === 'queued' || ACTIVE.includes(j.status))) continue;
      const rt = this.rt.get(j.id);
      if (rt) { rt.abort = 'pause'; if (rt.proc) killTree(rt.proc); }
      j.speed = null; j.eta = null; j.phase = null; j.retryAt = null; j.error = null;
      this.setStatus(j, 'paused');
      n++;
    }
    return n;
  }

  resumeAll(ownerId: string): number {
    let n = 0;
    for (const j of this.jobs) {
      if (j.ownerId !== ownerId || j.status !== 'paused') continue;
      j.error = null; j.attempts = 0;
      this.setStatus(j, 'queued');
      n++;
    }
    this.schedule();
    return n;
  }

  /** Removes this client's finished and failed downloads (and their files). */
  async clearFinished(ownerId: string): Promise<number> {
    const gone = this.jobs.filter((j) => j.ownerId === ownerId && (j.status === 'completed' || j.status === 'failed'));
    if (!gone.length) return 0;
    const ids = new Set(gone.map((j) => j.id));
    this.jobs = this.jobs.filter((j) => !ids.has(j.id));
    for (const j of gone) { this.emit('event', { owner: ownerId, type: 'removed', data: { id: j.id } }); this.rmDir(j.id); }
    this.persist();
    return gone.length;
  }

  /**
   * Retry for a failed download (app closed, server or internet problem, anything else). Partial files stay on disk, so the
   * download continues where it stopped; with nothing downloaded yet it simply starts again.
   */
  retry(id: string, ownerId: string): Job {
    const j = this.get(id, ownerId);
    if (!j) throw new HttpError(404, 'Download not found.');
    if (j.status !== 'failed') throw new HttpError(409, 'This download can’t be retried.');
    const partial = this.listDir(id).some((n) => n !== 'info.json');
    if (!partial) { j.progress = 0; j.downloaded = 0; j.total = null; }
    j.error = null; j.attempts = 0; j.retryAt = null; j.speed = null; j.eta = null; j.phase = null;
    this.setStatus(j, 'queued');
    this.schedule();
    return j;
  }

  /** The finished file is gone from the PC: download the same video again from scratch. */
  redownload(id: string, ownerId: string): Job {
    const j = this.get(id, ownerId);
    if (!j) throw new HttpError(404, 'Download not found.');
    if (j.status !== 'completed') throw new HttpError(409, 'This download can’t be started again.');
    if (this.hasFile(j)) throw new HttpError(409, 'The file is still there.');
    this.rmDir(id);
    j.savedPath = null; j.fileAvailable = false; j.fileName = null; j.fileSize = null; j.completedAt = null;
    j.progress = 0; j.downloaded = 0; j.total = null; j.speed = null; j.eta = null; j.phase = null;
    j.error = null; j.attempts = 0; j.retryAt = null;
    this.setStatus(j, 'queued');
    this.schedule();
    return j;
  }

  /** Path of a finished file on this computer, or an error that makes the queue offer "download again". */
  private localFile(id: string, ownerId: string): string {
    const j = this.get(id, ownerId);
    if (!j || j.status !== 'completed') throw new HttpError(404, 'Download not found.');
    if (!config.saveToFolder) throw new HttpError(409, 'Only the desktop app can open files on your computer.');
    const p = this.servePath(j);
    if (!p) {
      if (j.fileAvailable) { j.fileAvailable = false; this.touch(j, true); }
      throw new HttpError(404, 'The file is no longer on this computer.');
    }
    if (!j.fileAvailable) { j.fileAvailable = true; this.touch(j, true); }
    return p;
  }
  /** Plays the file with the default player of the computer. */
  play(id: string, ownerId: string): void { openFile(this.localFile(id, ownerId)); }
  /** Opens the folder of the file and selects it. */
  reveal(id: string, ownerId: string): void { revealFile(this.localFile(id, ownerId)); }

  /** Copies the finished file into the Downloads folder (once) and drops the temporary copy. */
  async saveToFolder(job: Job, notify = true): Promise<{ name: string; folder: string }> {
    if (!config.saveToFolder) throw new HttpError(409, 'Saving to a folder is turned off.');
    if (job.savedPath && fs.existsSync(job.savedPath)) return { name: path.basename(job.savedPath), folder: path.dirname(job.savedPath) };
    const src = this.filePath(job);
    if (!src) throw new HttpError(404, 'File expired.');
    const base = (job.fileName ?? `${job.title}${path.extname(src)}`).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const ext = path.extname(base), stem = base.slice(0, base.length - ext.length);
    fs.mkdirSync(config.saveDir, { recursive: true });
    for (let n = 0; n < 1000; n++) {
      const name = n === 0 ? base : `${stem} (${n})${ext}`;
      const dest = path.join(config.saveDir, name);
      try {
        await fs.promises.copyFile(src, dest, fs.constants.COPYFILE_EXCL);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'EEXIST') continue;
        throw new HttpError(500, 'Couldn’t write to the Downloads folder.');
      }
      job.savedPath = dest; job.fileAvailable = true;
      this.rmDir(job.id); // the copy in Downloads is the file now
      if (notify) this.touch(job, true);
      return { name, folder: config.saveDir };
    }
    throw new HttpError(500, 'Couldn’t pick a free file name.');
  }

  /** Notices files the person deleted (or put back) outside the app, so the queue can offer "download again". */
  checkFiles(): void {
    let changed = false;
    for (const j of this.jobs) {
      if (j.status !== 'completed' || !j.savedPath) continue;
      const here = this.hasFile(j);
      if (here === j.fileAvailable) continue;
      j.fileAvailable = here;
      this.emit('event', { owner: j.ownerId, type: 'job', data: publicJob(j) });
      changed = true;
    }
    if (changed) this.persist();
  }

  /* ---------------------------- scheduler ---------------------------- */

  private schedule(): void {
    let slots = config.maxConcurrent - this.activeCount();
    for (const j of this.jobs) {
      if (slots <= 0) break;
      if (j.status !== 'queued' || this.rt.has(j.id)) continue;
      if (j.retryAt && j.retryAt > Date.now()) continue;
      slots--;
      void this.run(j);
    }
  }

  /**
   * One try of a download. The slow part (the YouTube lookup) is shared and hedged across player clients, the result is
   * handed to yt-dlp as a file (so it never looks the video up a second time) and a lookup that hangs is abandoned
   * after PREPARE_TIMEOUT_MS instead of leaving the row on "Preparing". A failure goes to fail(), which retries.
   */
  private async run(job: Job): Promise<void> {
    const rt: Runtime = { abort: null, proc: null, lastEmit: 0 };
    this.rt.set(job.id, rt);
    job.error = null; job.retryAt = null; job.phase = 'download';
    this.setStatus(job, 'fetching');
    const bytesBefore = job.downloaded;
    try {
      const dir = this.dirOf(job.id);
      fs.mkdirSync(dir, { recursive: true });
      // A retry never trusts the earlier lookup (its stream links may be what failed) and asks the other YouTube clients.
      const fresh = job.attempts > 0 && !SOFT_CODES.has(this.lastCode.get(job.id) ?? '');
      // Every other later retry skips the saved lookup and lets yt-dlp do its own: a last resort when the saved one keeps failing.
      const direct = job.attempts >= 2 && job.attempts % 2 === 0 && !job.pending;
      let infoJson: string | undefined;
      if (!direct) {
        const info = await this.prepare(job, fresh);
        if (rt.abort) return;
        if (job.pending) this.resolvePending(job, info);
        const raw = getCachedRaw(job.videoId);
        if (raw) { infoJson = path.join(dir, 'info.json'); fs.writeFileSync(infoJson, JSON.stringify(raw)); }
      }
      await toolsIdle(); // never start yt-dlp while it is replacing its own file
      if (rt.abort) return;
      const args = buildDownloadArgs(job, path.join(dir, `${job.id}.%(ext)s`), infoJson);
      this.setStatus(job, 'downloading');
      const res = await this.spawnJob(job, rt, args);
      if (rt.abort) return;
      if (res.code === 0) await this.finalize(job);
      else {
        if (job.downloaded - bytesBefore > 256 * 1024) job.attempts = 0; // it was moving: this is not a stuck download
        this.fail(job, explainError(res.stderr));
      }
    } catch (e) {
      if (rt.abort) return;
      this.fail(job, e instanceof YtError ? e : explainError(String((e as Error).message)));
    } finally {
      if (this.rt.get(job.id) === rt) this.rt.delete(job.id);
      this.schedule();
    }
  }

  /** The video's format list, from the cache when it is there. Gives up after PREPARE_TIMEOUT_MS (the lookup itself keeps running for the next try). */
  private async prepare(job: Job, fresh: boolean): Promise<VideoInfo> {
    if (fresh) dropCachedInfo(job.videoId);
    let timer: NodeJS.Timeout | undefined;
    const slow = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new YtError('Taking too long. No progress.', 'stall', true)), PREPARE_TIMEOUT_MS);
    });
    try {
      return await Promise.race([getVideoInfo({ id: job.videoId, url: job.url }, { refresh: fresh }), slow]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Matches a job that was queued before the format list was known against the real qualities. */
  private resolvePending(job: Job, info: VideoInfo): void {
    job.title = info.title; job.channel = info.channel; job.duration = info.duration ?? job.duration;
    const want = { res: job.res, hfr: job.hfr, hdr: job.hdr };
    let q: Quality | null;
    if (job.fit === 'quality') {
      // A resolution picked in the extension's dropdown: the closest one overall; the file format follows what exists for it.
      q = pickQuality(info.qualities, want);
      if (q) job.format = job.format === 'webm' && q.has.webm ? 'webm' : q.has.avc ? 'mp4' : 'mp4best';
    } else if (job.fit === 'wish') {
      // The extension's toolbar button: the chosen format if the video has it, otherwise the first format it does have.
      let list = qualitiesFor(info, job.format);
      if (!list.length) {
        for (const f of ['mp4', 'mp4best', 'webm'] as Format[]) { list = qualitiesFor(info, f); if (list.length) { job.format = f; break; } }
      }
      q = pickQuality(list, want);
    } else {
      const all = qualitiesFor(info, job.format);
      q = pickQuality(job.res === null ? all : all.filter((x) => x.res === job.res), want);
      if (!q) throw new YtError(`${job.res}p isn’t available in this format. Choose another quality.`, 'format', false);
    }
    if (!q) throw new YtError('No streams are available for this video.', 'format', false);
    const key = job.format as 'mp4' | 'mp4best' | 'webm';
    [job.maxW, job.maxH] = q.dims?.[key] ?? [q.maxW, q.maxH];
    job.res = q.res; job.hfr = q.hfr; job.hdr = q.hdr; job.qualityLabel = q.label;
    job.estSize = q.sizes[key]; job.pending = false;
  }

  private spawnJob(job: Job, rt: Runtime, args: string[]): Promise<{ code: number | null; stderr: string }> {
    return new Promise((resolve) => {
      const proc = spawnYtDlp(args);
      rt.proc = proc;
      let stderr = '', buf = '';
      const streams = new Map<string, { d: number; t: number | null }>();

      const onProgress = (p: Record<string, unknown>) => {
        if (rt.abort || job.status === 'merging') return;
        const key = String(p.filename ?? 'x');
        const d = Number(p.downloaded_bytes) || 0;
        const t = Number(p.total_bytes) || Number(p.total_bytes_estimate) || null;
        streams.set(key, { d, t: p.status === 'finished' ? d : t });
        let sumD = 0, sumT = 0;
        for (const v of streams.values()) { sumD += v.d; sumT += v.t ?? v.d; }
        const total = Math.max(job.estSize ?? 0, sumT);
        job.downloaded = Math.max(job.downloaded, sumD);
        job.total = total || null;
        if (total > 0) job.progress = Math.max(job.progress, Math.min(99.5, (sumD / total) * 100));
        const speed = Number(p.speed) || null;
        job.speed = speed;
        job.eta = speed && total ? Math.max(0, Math.round((total - sumD) / speed)) : null;
        this.touch(job);
      };

      const onLine = (line: string) => {
        if (line.startsWith('__P__')) {
          try { onProgress(JSON.parse(line.slice(5))); } catch { /* partial line */ }
          return;
        }
        if (/^\[(Merger|ExtractAudio|VideoConvertor|VideoRemuxer|Fixup\w*)\]/.test(line) && job.status === 'downloading') {
          job.phase = 'merge'; job.speed = null; job.eta = null;
          this.setStatus(job, 'merging');
        }
      };

      // Watchdog: yt-dlp prints a progress line many times a second while it works. If nothing arrives for STALL_MS
      // (and it is not merging, which is silent by nature), it is stuck: stop it so the retry can start fresh.
      let lastSign = Date.now(), stalled = false;
      const watchdog = setInterval(() => {
        if (job.status === 'merging') { lastSign = Date.now(); return; }
        if (Date.now() - lastSign > STALL_MS && !stalled) { stalled = true; killTree(proc); }
      }, 4000);
      watchdog.unref();

      proc.stdout!.setEncoding('utf8');
      proc.stdout!.on('data', (c: string) => {
        lastSign = Date.now();
        buf += c;
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); }
      });
      proc.stderr!.setEncoding('utf8');
      proc.stderr!.on('data', (c: string) => { stderr = (stderr + c).slice(-8000); });
      proc.on('error', (e) => { clearInterval(watchdog); rt.proc = null; resolve({ code: -1, stderr: String(e) }); });
      proc.on('close', (code) => {
        clearInterval(watchdog); rt.proc = null;
        resolve({ code: stalled ? -3 : code, stderr: stalled ? `${stderr}\nERROR: timed out, no progress` : stderr });
      });
    });
  }

  private async finalize(job: Job): Promise<void> {
    const file = this.mainFile(job);
    if (!file) { this.fail(job, new YtError('File missing.', 'nofile', true)); return; }
    await this.hydrating.get(job.id); // the title names the file, so wait for it if it is still being looked up
    if (job.title === LOADING_TITLE) job.title = `YouTube video ${job.videoId}`;
    const ext = path.extname(file).slice(1);
    const want = job.format === 'mp4best' ? 'mp4' : job.format;
    if (ext !== want) { this.fail(job, new YtError(`Couldn’t produce a ${want.toUpperCase()} file.`, 'format', false)); return; }
    const size = fs.statSync(file).size;
    // Playlist jobs only know a cap ("Up to 1080p"): name the file after what was really downloaded.
    if (!isAudio(job.format) && job.maxH === null) job.qualityLabel = (await probeResolution(file)) ?? job.qualityLabel;
    job.fileName = `${sanitizeFilename(job.title)} [${job.qualityLabel}].${ext}`;
    job.fileSize = size; job.downloaded = size; job.total = size; job.progress = 100;
    job.speed = null; job.eta = null; job.phase = null; job.error = null;
    job.completedAt = Date.now(); job.fileAvailable = true;
    // Remove leftovers (.part, .f137.mp4, ...).
    for (const n of this.listDir(job.id)) {
      const p = path.join(this.dirOf(job.id), n);
      if (p !== file) { try { fs.rmSync(p, { force: true }); } catch { /* ignore */ } }
    }
    // Desktop app: put the file into the Downloads folder right now, whether or not a browser tab is open.
    if (config.saveToFolder && job.autoSave) {
      try { await this.saveToFolder(job, false); }
      catch (e) { log('warn', 'could not copy the finished file to the Downloads folder', { id: job.id, error: (e as Error).message }); }
    }
    this.setStatus(job, 'completed');
    log('info', 'download completed', { id: job.id, title: job.title, size, seconds: Math.round((Date.now() - job.createdAt) / 1000) });
  }

  /** How many automatic retries a failure gets. */
  private retriesFor(err: YtError): number {
    if (CONFIRM_CODES.has(err.code)) return CONFIRM_RETRIES;
    if (err.code === 'format') return SHORT_RETRIES;
    return err.code === 'network' || err.code === 'stall' ? NETWORK_RETRIES : MAX_RETRIES;
  }

  /** Any failure is retried automatically after a short pause; the row says so in a few words. Only when the tries run out does it show an error. */
  private fail(job: Job, err: YtError): void {
    job.speed = null; job.eta = null; job.phase = null;
    const max = this.retriesFor(err);
    this.lastCode.set(job.id, err.code);
    if (job.attempts < max) {
      job.attempts++;
      // A blocked player client would fail the same way again: switch to another one (the next try also looks the video up afresh).
      if (BLOCK_CODES.has(err.code) || err.code === 'bot') rotateClient();
      const delay = retryDelay(job.attempts);
      job.retryAt = Date.now() + delay;
      job.error = `Retrying (${job.attempts}/${max})…`;
      this.setStatus(job, 'queued');
      log('info', 'download failed, retrying', { id: job.id, code: err.code, attempt: job.attempts, of: max, detail: err.detail });
      const t = setTimeout(() => { this.timers.delete(t); this.schedule(); }, delay + 50);
      this.timers.add(t);
    } else {
      job.error = err.message;
      this.setStatus(job, 'failed');
      log('warn', 'download failed', { id: job.id, code: err.code, message: err.message, detail: err.detail });
    }
  }

  /* ---------------------------- housekeeping ---------------------------- */

  /** Delete finished files once their TTL has passed, and drop stale failed jobs. */
  cleanup(): void {
    const ttl = config.ttlMinutes * 60_000;
    const now = Date.now();
    let changed = false;
    for (const j of this.jobs) {
      // Only temporary copies expire; a file saved in the Downloads folder is the person's own.
      if (j.status === 'completed' && j.fileAvailable && !j.savedPath && j.completedAt && now - j.completedAt > ttl) {
        this.rmDir(j.id);
        j.fileAvailable = false;
        this.emit('event', { owner: j.ownerId, type: 'job', data: publicJob(j) });
        changed = true;
      }
    }
    // Failed downloads and expired temporary files are dropped after a day; a deleted saved file stays so it can be downloaded again.
    const stale = this.jobs.filter((j) => (j.status === 'failed' || (j.status === 'completed' && !j.fileAvailable && !j.savedPath)) && now - j.createdAt > STALE_MS);
    for (const j of stale) {
      this.jobs = this.jobs.filter((x) => x.id !== j.id);
      this.emit('event', { owner: j.ownerId, type: 'removed', data: { id: j.id } });
      this.rmDir(j.id);
      changed = true;
    }
    if (changed) this.persist();
  }

  private sweepOrphans(): void {
    const known = new Set(this.jobs.map((j) => j.id));
    try {
      for (const n of fs.readdirSync(config.downloadsDir)) {
        if (!known.has(n)) fs.rmSync(path.join(config.downloadsDir, n), { recursive: true, force: true });
      }
    } catch { /* ignore */ }
  }
}
