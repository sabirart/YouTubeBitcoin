// A server bound to a public address (HOST=0.0.0.0) is "hosted": minimal health, resource limits, no extension origin.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { EXT_ID, request, startServer, tmpdir, waitFor, type Running } from './harness.js';

const skip = process.platform === 'win32' ? 'the fake yt-dlp is a Unix script' : false;
const CID = '11111111-1111-4111-8111-111111111111';
const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const lines = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

describe('hosted server', { skip }, () => {
  const data = tmpdir('ytb-hdata-'), fakeLog = path.join(data, 'fake.log');
  let srv: Running;
  const base = () => ({ DATA_DIR: data, BIN_DIR: path.join(data, 'bin'), HOST: '0.0.0.0', FAKE_LOG: fakeLog, HEALTH_TOKEN: 'secret-token' });
  const api = (m: string, u: string, body?: unknown, headers: Record<string, string> = {}) => request(srv.port, m, u, { body, headers: { 'x-client-id': CID, ...headers } });
  const restart = async (extra: Record<string, string> = {}) => { if (srv) await srv.stop(); srv = await startServer({ ...base(), ...extra }); };

  before(async () => { await restart(); });
  after(async () => { await srv.stop(); });

  test('/api/health tells the public only that the server is alive; the owner can unlock details with the token', async () => {
    const pub = await api('GET', '/api/health');
    assert.deepEqual(pub.json(), { ok: true });
    assert.deepEqual((await api('GET', '/api/health', undefined, { 'x-health-token': 'wrong' })).json(), { ok: true });
    const full = (await api('GET', '/api/health', undefined, { 'x-health-token': 'secret-token' })).json();
    assert.equal(full.ytdlp, '2026.12.12');
    assert.equal(typeof full.ffmpeg, 'boolean');
  });

  test('no health token configured: details are never shown', async () => {
    await restart({ HEALTH_TOKEN: '' });
    assert.deepEqual((await api('GET', '/api/health', undefined, { 'x-health-token': '' })).json(), { ok: true });
    await restart();
  });

  test('the Chrome extension origin is not accepted on a hosted server; any Host name still works', async () => {
    assert.equal((await api('POST', '/api/info', { url: VIDEO }, { origin: `chrome-extension://${EXT_ID}` })).status, 403);
    assert.notEqual((await api('POST', '/api/info', { url: VIDEO }, { host: 'my-app.onrender.com' })).status, 403);
  });

  test('videos longer than the duration limit (60 min) are refused before anything is downloaded', async () => {
    await restart({ FAKE_DURATION: String(2 * 3600) });
    fs.rmSync(fakeLog, { force: true });
    const r = await api('POST', '/api/info', { url: VIDEO });
    assert.ok(r.status >= 400, r.body);
    assert.match(r.json().error, /longer than 60 minutes/);
    // Queued without a known length (as the extension does): the job fails as soon as the lookup shows the length, with no retries.
    const id = (await api('POST', '/api/downloads', { url: VIDEO, format: 'mp4', res: 720 })).json().jobs[0].id as string;
    const job = await waitFor(async () => { const j = (await api('GET', '/api/downloads')).json().jobs.find((x: { id: string }) => x.id === id); return j?.status === 'failed' ? j : null; }, 30000, 'failure');
    assert.match(job.error, /longer than 60 minutes/);
    assert.equal(job.attempts, 0);
    assert.equal(lines(fakeLog).filter((l) => l.args?.includes('--progress-template')).length, 0, 'yt-dlp must never be started to download it');
  });

  test('downloads whose estimated size is above the limit (500 MB) are refused with a clear message', async () => {
    await restart({ FAKE_FORMAT_SIZE: String(900 * 1024 * 1024) });
    fs.rmSync(fakeLog, { force: true });
    // The format list is known (the web app always looks it up first): refused right away.
    assert.equal((await api('POST', '/api/info', { url: VIDEO })).status, 200);
    const d = await api('POST', '/api/downloads', { url: VIDEO, format: 'mp4', res: 720 });
    assert.equal(d.status, 422, d.body);
    assert.match(d.json().error, /500 MB/);
    // Queued before the list is known (extension): the queued job fails without retries and without downloading.
    await restart({ FAKE_FORMAT_SIZE: String(900 * 1024 * 1024) });
    const id = (await api('POST', '/api/downloads', { url: 'https://www.youtube.com/watch?v=ccccccccccc', format: 'mp4', res: 720 })).json().jobs[0].id as string;
    const job = await waitFor(async () => { const j = (await api('GET', '/api/downloads')).json().jobs.find((x: { id: string }) => x.id === id); return j?.status === 'failed' ? j : null; }, 30000, 'failure');
    assert.match(job.error, /500 MB/);
    assert.equal(job.attempts, 0);
    assert.equal(lines(fakeLog).filter((l) => l.args?.includes('--progress-template')).length, 0);
  });

  test('a normal download passes --max-filesize and 4 fragments to yt-dlp', async () => {
    await restart();
    fs.rmSync(fakeLog, { force: true });
    const id = (await api('POST', '/api/downloads', { url: VIDEO, format: 'mp4', res: 720 })).json().jobs[0].id as string;
    await waitFor(async () => (await api('GET', '/api/downloads')).json().jobs.find((j: { id: string }) => j.id === id)?.status === 'completed', 30000, 'completion');
    const args: string[] = lines(fakeLog).find((l) => l.args?.includes('--progress-template')).args;
    assert.equal(args[args.indexOf('--max-filesize') + 1], '500M');
    assert.equal(args[args.indexOf('--concurrent-fragments') + 1], '4');
  });

  test('if yt-dlp skips a file for --max-filesize (exit code 0, no file) the job fails at once and is not retried', async () => {
    await restart({ FAKE_SIZE: String(600 * 1024 * 1024), FAKE_SLOW_MS: '300' }); // estimate looks fine, real size is above the limit
    const id = (await api('POST', '/api/downloads', { url: VIDEO, format: 'mp4', res: 720 })).json().jobs[0].id as string;
    const job = await waitFor(async () => { const j = (await api('GET', '/api/downloads')).json().jobs.find((x: { id: string }) => x.id === id); return j?.status === 'failed' ? j : null; }, 30000, 'failure');
    assert.match(job.error, /too large for this server/i);
    assert.equal(lines(fakeLog).filter((l) => l.args?.includes('--progress-template')).length >= 1, true);
  });

  test('playlists are capped at 25 videos on a hosted server', async () => {
    await restart({ FAKE_PLAYLIST_SIZE: '60' });
    fs.rmSync(fakeLog, { force: true });
    const r = await api('POST', '/api/downloads', { url: 'https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf', format: 'mp3', kbps: 128 });
    assert.equal(r.status, 200, r.body);
    assert.ok(r.json().jobs.length <= 25, `got ${r.json().jobs.length}`);
    const call: string[] = lines(fakeLog).find((l) => l.args?.includes('--flat-playlist')).args;
    assert.equal(call[call.indexOf('--playlist-end') + 1], '25');
  });

  test('a nearly full disk refuses new downloads (507) instead of starting them', async () => {
    await restart({ MIN_FREE_DISK_MB: '999999999' });
    const d = await api('POST', '/api/downloads', { url: VIDEO, format: 'mp4', res: 720 });
    assert.equal(d.status, 507, d.body);
    assert.match(d.json().error, /low on disk space/);
  });
});
