import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { placeFile, retriesFor, retryDelay } from '../src/downloads.js';
import { explainError, normalizePlaylist } from '../src/ytdlp.js';
import { parseYouTubeUrl, sanitizeFilename, sanitizeText } from '../src/validate.js';

/* ---------- retry logic ---------- */

test('retries: network problems get the most tries, ordinary failures 5, confirmable ones 1, format 2', () => {
  assert.equal(retriesFor('network'), 10);
  assert.equal(retriesFor('stall'), 10);
  assert.equal(retriesFor('unknown'), 5);
  assert.equal(retriesFor('forbidden'), 5);
  for (const c of ['private', 'age', 'region', 'members', 'live', 'invalid', 'cookies', 'removed']) assert.equal(retriesFor(c), 1, c);
  assert.equal(retriesFor('format'), 2);
});

test('retries: hosted-server limits (too large / too long) are never retried', () => {
  assert.equal(retriesFor('toolarge'), 0);
  assert.equal(retriesFor('toolong'), 0);
});

test('retry delay grows 0.8 s per try and is capped at 6 s', () => {
  assert.equal(retryDelay(1), 800);
  assert.equal(retryDelay(2), 1600);
  assert.equal(retryDelay(7), 5600);
  assert.equal(retryDelay(8), 6000);
  assert.equal(retryDelay(50), 6000);
});

test('explainError maps yt-dlp output to a code the retry logic understands', () => {
  assert.equal(explainError('ERROR: Private video. Sign in').code, 'private');
  assert.equal(explainError('ERROR: [download] File is larger than max-filesize (900 bytes > 500 bytes). Aborting.').code, 'toolarge');
  assert.equal(explainError('ERROR: Unable to download webpage: <urlopen error [Errno 11001] getaddrinfo failed>').code, 'network');
  assert.equal(explainError('ERROR: something nobody has seen before').retryable, true);
});

/* ---------- URL and filename helpers ---------- */

test('parseYouTubeUrl: the common link shapes give one canonical URL', () => {
  const id = 'dQw4w9WgXcQ';
  for (const u of [`https://www.youtube.com/watch?v=${id}`, `youtube.com/watch?v=${id}&t=42s`, `https://youtu.be/${id}?si=abc`, `https://m.youtube.com/watch?v=${id}`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `https://music.youtube.com/watch?v=${id}`]) {
    const p = parseYouTubeUrl(u);
    assert.ok(p && p.kind === 'video', u);
    assert.equal(p!.id, id, u);
    assert.equal(p!.url, `https://www.youtube.com/watch?v=${id}`, u);
  }
});

test('parseYouTubeUrl: playlists, and a video inside a playlist keeps its list id', () => {
  const list = 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf';
  assert.deepEqual(parseYouTubeUrl(`https://www.youtube.com/playlist?list=${list}`), { kind: 'playlist', id: list, url: `https://www.youtube.com/playlist?list=${list}` });
  const v = parseYouTubeUrl(`https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=${list}`);
  assert.equal(v?.kind === 'video' && v.listId, list);
});

test('parseYouTubeUrl rejects other sites, look-alike hosts, credentials, bad ids and junk', () => {
  for (const bad of ['https://evil.example/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ', 'https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/', 'javascript:alert(1)', 'file:///etc/passwd', '', '   ', 'x'.repeat(3000)]) {
    assert.equal(parseYouTubeUrl(bad), null, bad.slice(0, 50));
  }
  assert.equal(parseYouTubeUrl(42), null);
  assert.equal(parseYouTubeUrl(null), null);
});

test('sanitizeFilename removes characters Windows forbids and never returns an empty or dotted name', () => {
  assert.equal(sanitizeFilename('A: B/C\\D*E?F"G<H>I|J'), 'A BCDEFGHIJ');
  assert.equal(sanitizeFilename('  ...  '), 'video');
  assert.equal(sanitizeFilename('trailing dot.'), 'trailing dot');
  assert.equal(sanitizeFilename('tab\tand\nnewline'), 'tabandnewline'); // control characters are removed (existing behaviour)
  assert.ok(sanitizeFilename('x'.repeat(500)).length <= 150);
  assert.equal(sanitizeFilename('日本語のタイトル'), '日本語のタイトル');
});

test('sanitizeText strips control characters and caps the length', () => {
  assert.equal(sanitizeText('a\u0000b\nc', 50), 'a b c');
  assert.equal(sanitizeText('x'.repeat(100), 10).length, 10);
  assert.equal(sanitizeText(5, 10), '');
});

test('normalizePlaylist honours a smaller cap (hosted servers)', () => {
  const entries = Array.from({ length: 60 }, (_, i) => ({ id: `abcdefghi${String(i).padStart(2, '0')}`, title: `t${i}` }));
  const list = 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf';
  const url = `https://www.youtube.com/playlist?list=${list}`;
  assert.equal(normalizePlaylist({ entries } as never, list, url).entries.length, 60);
  assert.equal(normalizePlaylist({ entries } as never, list, url, 25).entries.length, 25);
});

/* ---------- placing the finished file ---------- */

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ytb-place-'));

test('placeFile on the same drive makes a hard link (same file, no data copied)', async () => {
  const d = tmp(), src = path.join(d, 'a.mp4'), dest = path.join(d, 'b.mp4');
  fs.writeFileSync(src, 'video');
  assert.equal(await placeFile(src, dest), 'linked');
  assert.equal(fs.statSync(src).ino, fs.statSync(dest).ino);
  fs.rmSync(src); // removing the temporary name leaves the file in Downloads intact
  assert.equal(fs.readFileSync(dest, 'utf8'), 'video');
});

test('placeFile never overwrites an existing file', async () => {
  const d = tmp(), src = path.join(d, 'a.mp4'), dest = path.join(d, 'b.mp4');
  fs.writeFileSync(src, 'new'); fs.writeFileSync(dest, 'precious');
  await assert.rejects(() => placeFile(src, dest), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
  assert.equal(fs.readFileSync(dest, 'utf8'), 'precious');
});

test('placeFile falls back to copying when a hard link is impossible', async (t) => {
  const d = tmp(), src = path.join(d, 'a.mp4'), dest = path.join(d, 'b.mp4');
  fs.writeFileSync(src, 'video');
  t.mock.method(fs.promises, 'link', async () => { throw Object.assign(new Error('cross-device'), { code: 'EXDEV' }); });
  assert.equal(await placeFile(src, dest), 'copied');
  assert.notEqual(fs.statSync(src).ino, fs.statSync(dest).ino);
  assert.equal(fs.readFileSync(dest, 'utf8'), 'video');
});

test('placeFile fallback copy also refuses to overwrite', async (t) => {
  const d = tmp(), src = path.join(d, 'a.mp4'), dest = path.join(d, 'b.mp4');
  fs.writeFileSync(src, 'new'); fs.writeFileSync(dest, 'precious');
  t.mock.method(fs.promises, 'link', async () => { throw Object.assign(new Error('no links here'), { code: 'EPERM' }); });
  await assert.rejects(() => placeFile(src, dest), (e: NodeJS.ErrnoException) => e.code === 'EEXIST');
  assert.equal(fs.readFileSync(dest, 'utf8'), 'precious');
});
