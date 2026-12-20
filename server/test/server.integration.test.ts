// End-to-end checks of the real server with a fake yt-dlp (no internet needed).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { pickDownloadProfile, cpuCount, usableMemoryBytes } from '../src/profile.js';
import { EXT_ID, request, startServer, tmpdir, waitFor, type Running } from './harness.js';

const skip = process.platform === 'win32' ? 'the fake yt-dlp is a Unix script' : false;
const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
const lines = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

describe('local server (desktop-style)', { skip }, () => {
  const data = tmpdir('ytb-data-'), saveDir = tmpdir('ytb-save-'), fakeLog = path.join(data, 'fake.log');
  let srv: Running; let host: string;
  const api = (m: string, u: string, body?: unknown, headers: Record<string, string> = {}) => request(srv.port, m, u, { body, headers: { host, ...headers } });
  const env = () => ({ DATA_DIR: data, BIN_DIR: path.join(data, 'bin'), SAVE_DIR: saveDir, DESKTOP_APP: '1', FAKE_LOG: fakeLog });

  before(async () => { srv = await startServer(env()); host = `127.0.0.1:${srv.port}`; });
  after(async () => { await srv.stop(); });

  test('only this computer\'s own names (with the real port) are accepted as Host (DNS rebinding)', async () => {
    for (const h of [host, `localhost:${srv.port}`, `[::1]:${srv.port}`]) assert.equal((await api('GET', '/api/health', undefined, { host: h })).status, 200, h);
    for (const h of [`evil.example:${srv.port}`, `127.0.0.1:${srv.port + 1}`, '127.0.0.1', `127.0.0.1.evil.example:${srv.port}`, `localhost.:${srv.port}`]) {
      const r = await api('GET', '/api/health', undefined, { host: h });
      assert.equal(r.status, 403, h);
      assert.match(r.body, /Invalid host/);
    }
  });

  test('only this exact Chrome extension (fixed ID) may post; other extensions and websites may not', async () => {
    const post = (origin?: string) => api('POST', '/api/info', { url: VIDEO }, origin ? { origin } : {});
    assert.notEqual((await post(`chrome-extension://${EXT_ID}`)).status, 403);
    assert.equal((await post(`chrome-extension://${'a'.repeat(32)}`)).status, 403);
    assert.equal((await post('https://evil.example')).status, 403);
    assert.notEqual((await post()).status, 403); // no Origin header (curl, the app window itself)
  });

  test('the manifest key in the shipped extension really gives the ID the server trusts', async () => {
    const { unzipSync } = await import('fflate');
    const { createHash } = await import('node:crypto');
    const zip = unzipSync(new Uint8Array(fs.readFileSync(path.resolve(import.meta.dirname, '..', 'assets', 'YouTubeBitcoin-Extension.zip'))));
    const manifest = JSON.parse(Buffer.from(zip['YouTubeBitcoin-Extension/manifest.json']).toString());
    const id = [...createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
    assert.equal(id, EXT_ID);
    assert.ok(!manifest.permissions.includes('declarativeNetRequest'));
    assert.ok(!Object.keys(zip).some((n) => n.endsWith('lib/origin.js')));
  });

  test('a download runs to the end, the file lands in the Downloads folder, and fragments follow the machine profile', async () => {
    const added = await api('POST', '/api/downloads', { url: VIDEO, format: 'mp4', res: 1080 });
    assert.equal(added.status, 200, added.body);
    const id = added.json().jobs[0].id as string;
    const job = await waitFor(async () => { const j = (await api('GET', '/api/downloads')).json().jobs.find((x: { id: string }) => x.id === id); return j?.status === 'completed' ? j : j?.status === 'failed' ? (() => { throw new Error('failed: ' + j.error); })() : null; }, 30000, 'completion');
    const saved = fs.readdirSync(saveDir);
    assert.equal(saved.length, 1, saved.join());
    assert.equal(fs.statSync(path.join(saveDir, saved[0])).size, 3_000_000);
    assert.ok(job.fileName.endsWith('.mp4'));
    const frag = Number(lines(fakeLog).find((l) => l.args?.includes('--progress-template')).args[lines(fakeLog).find((l) => l.args?.includes('--progress-template')).args.indexOf('--concurrent-fragments') + 1]);
    assert.equal(frag, pickDownloadProfile(usableMemoryBytes(), cpuCount()).fragments);
    assert.match(srv.out(), /"placed":"linked"/, 'same-drive save should be a hard link, not a copy');
    // the temporary folder of the finished job is gone
    assert.equal(fs.readdirSync(path.join(data, 'downloads')).length, 0);
    await api('DELETE', `/api/downloads/${id}`);
  });

  test('POST /api/warm starts the one-time yt-dlp warm-up', async () => {
    const before = lines(fakeLog).filter((l) => l.args?.[0] === '--version').length;
    assert.equal((await api('POST', '/api/warm')).status, 200);
    await waitFor(() => lines(fakeLog).filter((l) => l.args?.[0] === '--version').length > before, 5000, 'warm-up run');
    assert.equal((await api('POST', '/api/warm')).status, 200); // second call does nothing more
  });

  test('state.json is not rewritten every second while a download runs; resume after a crash continues from the partial file', async () => {
    await srv.stop();
    srv = await startServer({ ...env(), FAKE_SLOW_MS: '9000', FAKE_SIZE: '9000000' });
    host = `127.0.0.1:${srv.port}`;
    const stateFile = path.join(data, 'state.json');
    const id = (await api('POST', '/api/downloads', { url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', format: 'mp4', res: 720 })).json().jobs[0].id as string;
    const status = async () => (await api('GET', '/api/downloads')).json().jobs.find((x: { id: string }) => x.id === id);
    await waitFor(async () => (await status())?.status === 'downloading', 20000, 'downloading');
    await new Promise((r) => setTimeout(r, 600)); // let the status write settle
    let last = fs.statSync(stateFile).mtimeMs, writes = 0;
    const until = Date.now() + 6000; // progress lines arrive ~30 times in 9 s; the old code rewrote the file about once a second
    while (Date.now() < until) { await new Promise((r) => setTimeout(r, 150)); const m = fs.statSync(stateFile).mtimeMs; if (m !== last) { writes++; last = m; } }
    assert.ok(writes <= 1, `state.json was written ${writes} times in 6 s while only progress changed`);

    // crash: no shutdown handler runs, the state file has only what was saved before
    const partsBefore = fs.readdirSync(path.join(data, 'downloads', id)).filter((n) => n.endsWith('.part'));
    assert.equal(partsBefore.length, 1);
    const partSize = fs.statSync(path.join(data, 'downloads', id, partsBefore[0])).size;
    assert.ok(partSize > 0 && partSize < 9_000_000);
    await srv.stop('SIGKILL');
    srv = await startServer({ ...env(), FAKE_SLOW_MS: '900', FAKE_SIZE: '9000000' });
    host = `127.0.0.1:${srv.port}`;
    const done = await waitFor(async () => { const j = await status(); return j?.status === 'completed' ? j : null; }, 30000, 'resumed download to complete');
    assert.equal(done.fileSize, 9_000_000);
    const resumed = lines(fakeLog).filter((l) => l.download && l.resumedFrom > 0);
    assert.ok(resumed.length >= 1, 'the restarted download should continue from the partial file');
  });
});
