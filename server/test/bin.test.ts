import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { zipSync } from 'fflate';
import { ChecksumError, extractZip, isNewerVersion, parseSums, pickAsset, verifyChecksum } from '../src/bin.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ytb-bin-'));
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

test('pickAsset: Windows gets the folder build, other systems keep the single file', () => {
  assert.deepEqual(pickAsset('win32', 'x64'), { name: 'yt-dlp_win.zip', dir: true, exe: 'yt-dlp.exe' });
  assert.equal(pickAsset('win32', 'arm64').name, 'yt-dlp_win_arm64.zip');
  assert.equal(pickAsset('win32', 'ia32').name, 'yt-dlp_win_x86.zip');
  assert.deepEqual(pickAsset('linux', 'x64'), { name: 'yt-dlp_linux', dir: false, exe: 'yt-dlp' });
  assert.equal(pickAsset('linux', 'arm64').name, 'yt-dlp_linux_aarch64');
  assert.equal(pickAsset('darwin', 'arm64').name, 'yt-dlp_macos');
});

test('parseSums reads the SHA2-256SUMS format (also the "*name" binary marker and CRLF)', () => {
  const a = 'a'.repeat(64), b = 'B'.repeat(64);
  const m = parseSums(`${a}  yt-dlp_win.zip\r\n${b} *yt-dlp.exe\nnot a checksum line\n`);
  assert.equal(m.get('yt-dlp_win.zip'), a);
  assert.equal(m.get('yt-dlp.exe'), 'b'.repeat(64));
  assert.equal(m.size, 2);
});

test('verifyChecksum accepts the right file and rejects a changed one or one without a published checksum', async () => {
  const dir = tmp(), f = path.join(dir, 'x.zip');
  fs.writeFileSync(f, 'hello');
  const sums = new Map([['x.zip', sha('hello')]]);
  assert.equal(await verifyChecksum(f, 'x.zip', sums), sha('hello'));
  fs.writeFileSync(f, 'hellO'); // tampered
  await assert.rejects(() => verifyChecksum(f, 'x.zip', sums), ChecksumError);
  await assert.rejects(() => verifyChecksum(f, 'other.zip', sums), /No published SHA-256/);
});

test('extractZip unpacks files and folders', async () => {
  const dir = tmp(), z = path.join(dir, 'a.zip'), out = path.join(dir, 'out');
  fs.writeFileSync(z, zipSync({ 'yt-dlp.exe': Buffer.from('EXE'), '_internal/lib/x.dll': Buffer.from('DLL'), '_internal/': new Uint8Array(0) }));
  const n = await extractZip(z, out);
  assert.equal(n, 2);
  assert.equal(fs.readFileSync(path.join(out, 'yt-dlp.exe'), 'utf8'), 'EXE');
  assert.equal(fs.readFileSync(path.join(out, '_internal', 'lib', 'x.dll'), 'utf8'), 'DLL');
});

test('extractZip refuses entries that would escape the target folder (zip-slip)', async () => {
  const dir = tmp(), z = path.join(dir, 'evil.zip'), out = path.join(dir, 'out');
  fs.writeFileSync(z, zipSync({ '../evil.txt': Buffer.from('x'), 'ok.txt': Buffer.from('y') }));
  await assert.rejects(() => extractZip(z, out), /Unsafe path/);
  assert.equal(fs.existsSync(path.join(dir, 'evil.txt')), false);
});

test('isNewerVersion compares stable and nightly version strings', () => {
  assert.equal(isNewerVersion('2026.12.13', '2026.12.12'), true);
  assert.equal(isNewerVersion('2026.12.12', '2026.12.12'), false);
  assert.equal(isNewerVersion('2026.12.11', '2026.12.12'), false);
  assert.equal(isNewerVersion('2026.12.13.233045', '2026.12.12'), true);   // nightly after stable
  assert.equal(isNewerVersion('2026.12.12', '2026.12.12.101010'), false);  // stable older than a same-day nightly
  assert.equal(isNewerVersion('2027.01.01', '2026.12.31.999999'), true);
});
