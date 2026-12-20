import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { mock } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytb-store-'));
process.env.DATA_DIR = dir;
const { loadJobs, saveJobs, PROGRESS_SAVE_MS, _resetStoreForTests } = await import('../src/store.js');
const file = path.join(dir, 'state.json');
const jobs = [{ id: 'a', ownerId: 'o', progress: 1 }] as never;
const onDisk = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).jobs[0].progress : null);

test('status changes are saved within a fraction of a second', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    _resetStoreForTests(); fs.rmSync(file, { force: true });
    saveJobs(() => jobs, 'status');
    assert.equal(onDisk(), null);          // not yet (a burst of changes shares one write)
    mock.timers.tick(300);
    assert.equal(onDisk(), 1);
  } finally { mock.timers.reset(); }
});

test('progress is saved only every ~10 seconds, and many updates cause ONE write', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    _resetStoreForTests(); fs.rmSync(file, { force: true });
    let writes = 0;
    const real = fs.renameSync;
    mock.method(fs, 'renameSync', (...a: Parameters<typeof real>) => { writes++; return real(...a); });
    const list = [{ id: 'a', ownerId: 'o', progress: 0 }] as unknown as Array<{ progress: number }>;
    for (let i = 1; i <= 50; i++) { list[0].progress = i; saveJobs(() => list as never, 'progress'); mock.timers.tick(190); } // ~9.5 s of updates
    assert.equal(writes, 0);
    mock.timers.tick(PROGRESS_SAVE_MS);
    assert.equal(writes, 1);
    assert.equal(onDisk(), 50);
    mock.restoreAll();
  } finally { mock.timers.reset(); }
});

test('a status change does not wait for the 10 second progress timer', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    _resetStoreForTests(); fs.rmSync(file, { force: true });
    saveJobs(() => jobs, 'progress');
    mock.timers.tick(1000);
    saveJobs(() => jobs, 'status');
    mock.timers.tick(300);
    assert.equal(onDisk(), 1);
  } finally { mock.timers.reset(); }
});

test("'now' (shutdown) writes immediately", () => {
  _resetStoreForTests(); fs.rmSync(file, { force: true });
  saveJobs(() => jobs, 'now');
  assert.equal(onDisk(), 1);
});

test('loadJobs: missing file is an empty queue; a damaged file is kept as a copy and reported', () => {
  fs.rmSync(file, { force: true });
  assert.deepEqual(loadJobs(), []);
  fs.writeFileSync(file, '{ not json');
  assert.deepEqual(loadJobs(), []);
  assert.equal(fs.readFileSync(file + '.corrupt', 'utf8'), '{ not json');
});

test('loadJobs reads back what was saved (resume after restart)', () => {
  _resetStoreForTests();
  saveJobs(() => [{ id: 'z', ownerId: 'me', status: 'downloading', progress: 42 }] as never, 'now');
  const back = loadJobs() as unknown as Array<{ id: string; progress: number }>;
  assert.equal(back[0].id, 'z');
  assert.equal(back[0].progress, 42);
});
