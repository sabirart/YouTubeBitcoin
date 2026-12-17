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
import {
  BLOCK_CODES, YtError, buildDownloadArgs, dropCachedInfo, explainError, getCachedRaw, getPlaylistInfo, getQuickInfo, hasVideoInfo, getVideoInfo, killTree, pickQuality, probeResolution,
  qualitiesFor, rotateClient, spawnYtDlp,
} from './ytdlp.js';
import { isAudio, type Format, type Job, type Status } from './types.js';

const ACTIVE: Status[] = ['fetching', 'downloading', 'merging'];
const MEDIA = new Set(['mp4', 'webm', 'mkv', 'mp3', 'm4a', 'opus', 'ogg', 'mov']);
const MAX_RETRIES = 3;
const STALE_MS = 24 * 60 * 60 * 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Runtime { abort: null | 'cancel' | 'shutdown' | 'pause'; proc: ChildProcess | null; lastEmit: number }

/** res = the quality's label number (short side); hfr/hdr pick the 60 fps / HDR variant; kbps is the MP3 bitrate. */
export interface NewDownload {
  ownerId: string; url: string; videoId: string; format: Format;
  res: number | null; hfr: boolean; hdr: boolean; kbps: number | null;
}
export type PublicJob = Omit<Job, 'ownerId'>;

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
  delete j.height;
  return j;
}

/** What the browser sees (no owner id, no internals). */
export function publicJob(j: Job): Omit<Job, 'ownerId'> {
  const { ownerId: _o, ...rest } = j;
  void _o;
  return rest;
}

export class DownloadManager extends EventEmitter {
  jobs: Job[] = [];
  private rt = new Map<string, Runtime>();
  private timers = new Set<NodeJS.Timeout>();
  private noJson = new Set<string>(); // jobs where the cached-extraction shortcut failed
  private cleanupTimer?: NodeJS.Timeout;

  /* ---------------------------- lifecycle ---------------------------- */

  init(): void {
    fs.mkdirSync(config.downloadsDir, { recursive: true });
    // Anything that was running when the server stopped goes back to "queued" and resumes from its .part files.
    this.jobs = loadJobs().map(normalizeJob).map((j) => {
      if (ACTIVE.includes(j.status)) { j.status = 'queued'; j.phase = null; j.speed = null; j.eta = null; }
      j.retryAt = null;
      if (j.status === 'completed') j.fileAvailable = this.mainFile(j) !== null;
      return j;
    });
    this.setMaxListeners(500);
    this.cleanupTimer = setInterval(() => this.cleanup(), 60_000);
    this.cleanup();
    this.sweepOrphans();
    this.schedule();
  }

  activeCount(): number { return this.jobs.filter((j) => ACTIVE.includes(j.status)).length; }

  async shutdown(): Promise<void> {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    for (const t of this.timers) clearTimeout(t);
    for (const rt of this.rt.values()) { rt.abort = 'shutdown'; if (rt.proc) killTree(rt.proc); }
    for (const j of this.jobs) if (ACTIVE.includes(j.status)) j.status = 'queued';
    await sleep(300);
    this.persist(true);
  }

  /* ---------------------------- helpers ---------------------------- */

  private persist(immediate = false): void { saveJobs(() => this.jobs, immediate); }

  private touch(job: Job, immediate = false): void {
    const rt = this.rt.get(job.id);
    const now = Date.now();
    if (!immediate && rt && now - rt.lastEmit < 200) return;
    if (rt) rt.lastEmit = now;
    this.emit('event', { owner: job.ownerId, type: 'job', data: publicJob(job) });
    this.persist();
  }
  private setStatus(job: Job, status: Status): void { job.status = status; this.touch(job, true); }

  forOwner(ownerId: string): Array<Omit<Job, 'ownerId'>> {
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
  /** Resolved path of a servable file, guarded against path traversal. */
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
    let kbps: number | null = null, label: string, est: number | null;
    let info;
    let pending = false;
    if (!audio && req.res !== null && !hasVideoInfo(req.videoId)) {
      info = await getQuickInfo({ id: req.videoId, url: req.url });
      pending = !info.detailed;
    }
    if (pending) {
      res = req.res; hfr = req.hfr; hdr = req.hdr; label = `${res}p`; est = null;
    } else if (audio) {
      info = await getQuickInfo({ id: req.videoId, url: req.url }); // audio needs no format list
      kbps = req.format === 'mp3' ? req.kbps ?? DEFAULT_KBPS : null;
      label = req.format === 'mp3' ? 'MP3' : 'M4A';
      est = req.format === 'mp3' ? mp3Size(info.duration, kbps as number) : info.audio.m4a;
    } else {
      // Full format list (the page loaded it already, so this is normally a cache hit).
      try { info = await getVideoInfo({ id: req.videoId, url: req.url }); }
      catch (e) { if (e instanceof YtError && e.retryable) e.statusCode = 503; throw e; }
      const list = qualitiesFor(info, req.format);
      const q = req.res === null ? pickQuality(list, { res: null, hfr: false, hdr: false })
        : pickQuality(list.filter((x) => x.res === req.res), { res: req.res, hfr: req.hfr, hdr: req.hdr });
      if (!q) throw new HttpError(422, 'That quality isn’t available in this format. Reload and choose another.');
      res = q.res; hfr = q.hfr; hdr = q.hdr; [maxW, maxH] = q.dims?.[req.format as 'mp4' | 'mp4best' | 'webm'] ?? [q.maxW, q.maxH];
      label = q.label;
      est = q.sizes[req.format as 'mp4' | 'mp4best' | 'webm'];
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
      pending, url: info!.url, videoId: info!.videoId, title: info!.title, channel: info!.channel,
      thumbnail: info!.thumbnail, duration: info!.duration,
      format: req.format, res, hfr, hdr, maxW, maxH, kbps, qualityLabel: label,
      status: 'queued', phase: null, progress: 0, speed: null, eta: null, downloaded: 0, total: null, estSize: est,
      error: null, attempts: 0, retryAt: null, fileName: null, fileSize: null, fileAvailable: false,
      createdAt: Date.now(), completedAt: null,
    };
    this.jobs.push(job);
    this.touch(job, true);
    this.schedule();
    return { job: publicJob(job), duplicate: false };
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

  private async run(job: Job): Promise<void> {
    const rt: Runtime = { abort: null, proc: null, lastEmit: 0 };
    this.rt.set(job.id, rt);
    job.error = null; job.retryAt = null; job.phase = 'download';
    this.setStatus(job, 'fetching');
    try {
      const dir = this.dirOf(job.id);
      fs.mkdirSync(dir, { recursive: true });
      if (job.pending) {
        const info = await getVideoInfo({ id: job.videoId, url: job.url });
        if (rt.abort) return;
        const at = qualitiesFor(info, job.format).filter((x) => x.res === job.res);
        const q = pickQuality(at, { res: job.res, hfr: job.hfr, hdr: job.hdr });
        if (!q) throw new YtError(`${job.res}p isn’t available in this format. Choose another quality.`, 'format', false);
        [job.maxW, job.maxH] = q.dims?.[job.format as 'mp4' | 'mp4best' | 'webm'] ?? [q.maxW, q.maxH];
        job.hfr = q.hfr; job.hdr = q.hdr; job.qualityLabel = q.label; job.duration = info.duration;
        job.estSize = q.sizes[job.format as 'mp4' | 'mp4best' | 'webm']; job.pending = false;
      }
      // Reuse the page's recent extraction (skips a slow second lookup); fall back to a fresh one if that fails.
      const raw = this.noJson.has(job.id) ? null : getCachedRaw(job.videoId);
      let infoJson: string | undefined;
      if (raw) { infoJson = path.join(dir, 'info.json'); fs.writeFileSync(infoJson, JSON.stringify(raw)); }
      const args = buildDownloadArgs(job, path.join(dir, `${job.id}.%(ext)s`), infoJson);
      this.setStatus(job, 'downloading');
      const res = await this.spawnJob(job, rt, args);
      if (rt.abort) return;
      if (res.code === 0) await this.finalize(job);
      else if (infoJson) {
        this.noJson.add(job.id);
        log('info', 'cached extraction failed, retrying fresh', { id: job.id });
        job.progress = 0; job.downloaded = 0;
        this.setStatus(job, 'queued');
      } else this.fail(job, explainError(res.stderr));
    } catch (e) {
      if (rt.abort) return;
      this.fail(job, e instanceof YtError ? e : explainError(String((e as Error).message)));
    } finally {
      if (this.rt.get(job.id) === rt) this.rt.delete(job.id);
      this.schedule();
    }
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

      proc.stdout!.setEncoding('utf8');
      proc.stdout!.on('data', (c: string) => {
        buf += c;
        let i: number;
        while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); }
      });
      proc.stderr!.setEncoding('utf8');
      proc.stderr!.on('data', (c: string) => { stderr = (stderr + c).slice(-8000); });
      proc.on('error', (e) => { rt.proc = null; resolve({ code: -1, stderr: String(e) }); });
      proc.on('close', (code) => { rt.proc = null; resolve({ code, stderr }); });
    });
  }

  private async finalize(job: Job): Promise<void> {
    const file = this.mainFile(job);
    if (!file) { this.fail(job, new YtError('File missing.', 'nofile', true)); return; }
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
    this.setStatus(job, 'completed');
    log('info', 'download completed', { id: job.id, title: job.title, size, seconds: Math.round((Date.now() - job.createdAt) / 1000) });
  }

  /** Retryable errors back off exponentially (4s, 8s, 16s); everything else fails right away. */
  private fail(job: Job, err: YtError): void {
    job.speed = null; job.eta = null; job.phase = null;
    if (err.retryable && job.attempts < MAX_RETRIES) {
      job.attempts++;
      if (BLOCK_CODES.has(err.code)) {
        // Retrying the same blocked client would fail the same way: use another one and extract fresh stream URLs.
        rotateClient(); dropCachedInfo(job.videoId); this.noJson.add(job.id);
      }
      const delay = 2000 * 2 ** job.attempts;
      job.retryAt = Date.now() + delay;
      job.error = `Retrying in ${Math.round(delay / 1000)}s`;
      this.setStatus(job, 'queued');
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
      if (j.status === 'completed' && j.fileAvailable && j.completedAt && now - j.completedAt > ttl) {
        this.rmDir(j.id);
        j.fileAvailable = false;
        this.emit('event', { owner: j.ownerId, type: 'job', data: publicJob(j) });
        changed = true;
      }
    }
    const stale = this.jobs.filter((j) => (j.status === 'failed' || (j.status === 'completed' && !j.fileAvailable)) && now - j.createdAt > STALE_MS);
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
