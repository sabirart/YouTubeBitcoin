// Small JSON file store so downloads survive page refreshes and server restarts.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import type { Job } from './types.js';

const file = () => path.join(config.dataDir, 'state.json');

export function loadJobs(): Job[] {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return Array.isArray(raw.jobs) ? raw.jobs.filter((j: Job) => typeof j.ownerId === 'string') : [];
  } catch {
    return [];
  }
}

let timer: NodeJS.Timeout | null = null;
let getter: (() => Job[]) | null = null;

function flush(): void {
  timer = null;
  if (!getter) return;
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ jobs: getter() }));
    fs.renameSync(tmp, file()); // atomic replace
  } catch { /* best effort */ }
}

/** Debounced save (progress updates fire often); pass immediate=true on shutdown. */
export function saveJobs(get: () => Job[], immediate = false): void {
  getter = get;
  if (immediate) { if (timer) clearTimeout(timer); flush(); return; }
  if (!timer) timer = setTimeout(flush, 1000);
}
