// Small JSON file store so downloads survive page refreshes and server restarts.
//
// Writing state.json is not free (the whole job list is serialised and the disk is touched), so it is done as rarely as
// is safe:
//   * a status change (queued, downloading, merging, completed, failed, removed...) is saved almost at once (a short
//     delay lets a burst of changes share one write),
//   * progress numbers (bytes, percent, speed) are saved only every PROGRESS_SAVE_MS. They are not needed to resume:
//     a resumed download continues from the partial files on disk and recomputes them,
//   * on a normal shutdown everything is saved immediately.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { log } from './log.js';
import type { Job } from './types.js';

const file = () => path.join(config.dataDir, 'state.json');

export const PROGRESS_SAVE_MS = 10_000;
const STATUS_SAVE_MS = 250;

export function loadJobs(): Job[] {
  let text: string;
  try {
    text = fs.readFileSync(file(), 'utf8');
  } catch (e) {
    // A missing file is normal (first start). Anything else (permissions, disk errors) deserves a line in the log.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') log('warn', 'could not read state.json; starting with an empty queue', { error: (e as Error).message });
    return [];
  }
  try {
    const raw = JSON.parse(text);
    return Array.isArray(raw.jobs) ? raw.jobs.filter((j: Job) => typeof j.ownerId === 'string') : [];
  } catch (e) {
    // Keep the damaged file next to the new one instead of silently overwriting it with an empty list.
    const bad = file() + '.corrupt';
    try { fs.copyFileSync(file(), bad); } catch { /* ignore */ }
    log('error', 'state.json is damaged and was ignored; a copy was kept', { error: (e as Error).message, copy: bad });
    return [];
  }
}

let timer: NodeJS.Timeout | null = null;
let timerAt = Infinity;
let getter: (() => Job[]) | null = null;
let dirty = false;

function flush(): void {
  if (timer) clearTimeout(timer);
  timer = null; timerAt = Infinity;
  if (!getter || !dirty) return;
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ jobs: getter() }));
    fs.renameSync(tmp, file()); // atomic replace
    dirty = false;
  } catch (e) { log('warn', 'could not save state.json', { error: (e as Error).message }); }
}

function schedule(ms: number): void {
  const at = Date.now() + ms;
  if (timer && timerAt <= at) return; // an earlier save is already planned
  if (timer) clearTimeout(timer);
  timerAt = at;
  timer = setTimeout(flush, ms);
  timer.unref(); // a pending save never keeps the process alive; shutdown saves explicitly
}

/**
 * Request a save. 'status' = something important changed (saved within a fraction of a second),
 * 'progress' = only counters moved (saved at the next 10 second mark), 'now' = save immediately (shutdown).
 */
export function saveJobs(get: () => Job[], when: 'status' | 'progress' | 'now' = 'status'): void {
  getter = get;
  dirty = true;
  if (when === 'now') { flush(); return; }
  schedule(when === 'status' ? STATUS_SAVE_MS : PROGRESS_SAVE_MS);
}

/** Test helper: forget pending work. */
export function _resetStoreForTests(): void { if (timer) clearTimeout(timer); timer = null; timerAt = Infinity; getter = null; dirty = false; }
