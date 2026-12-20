// The "why did the last try fail" map must not grow for as long as the app runs: entries go when a job goes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ytb-leak-'));
Object.assign(process.env, { DATA_DIR: data, SAVE_TO_FOLDER: '0', FAKE_ALWAYS_ERROR: 'ERROR: [youtube] aaaaaaaaaaa: Private video. Sign in if you\'ve been granted access to this video' });
const fake = path.join(here, 'fixtures', 'fake-ytdlp.cjs');
fs.chmodSync(fake, 0o755);
const { DownloadManager } = await import('../src/downloads.js');
const { tools } = await import('../src/ytdlp.js');
Object.assign(tools, { ytdlp: fake, version: '2026.12.12', ffmpeg: '/bin/true', jsRuntime: true });

const wait = async (fn: () => boolean, ms = 30000) => { const end = Date.now() + ms; while (!fn()) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 50)); } };
const lastCode = (dl: unknown) => (dl as { lastCode: Map<string, string> }).lastCode;

test('lastCode entries are removed when a failed job is removed', { skip: process.platform === 'win32' }, async () => {
  const dl = new DownloadManager(); dl.init();
  const owner = 'o1';
  const { job } = await dl.add({ ownerId: owner, url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', videoId: 'aaaaaaaaaaa', format: 'mp4', res: 720, hfr: false, hdr: false, kbps: null, fit: null, autoSave: false });
  await wait(() => dl.jobs.find((j) => j.id === job.id)?.status === 'failed');
  assert.equal(lastCode(dl).get(job.id), 'private');
  await dl.remove(job.id, owner);
  assert.equal(lastCode(dl).size, 0);
  await dl.shutdown();
});

test('lastCode entries are removed by "clear all" too', { skip: process.platform === 'win32' }, async () => {
  const dl = new DownloadManager(); dl.init();
  const owner = 'o2';
  const { job } = await dl.add({ ownerId: owner, url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', videoId: 'bbbbbbbbbbb', format: 'mp4', res: 720, hfr: false, hdr: false, kbps: null, fit: null, autoSave: false });
  await wait(() => dl.jobs.find((j) => j.id === job.id)?.status === 'failed');
  assert.equal(lastCode(dl).size >= 1, true);
  await dl.clearAll(owner);
  assert.equal(lastCode(dl).has(job.id), false);
  await dl.shutdown();
});
