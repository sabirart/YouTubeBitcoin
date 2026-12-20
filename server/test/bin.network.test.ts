// Talks to the real GitHub releases (downloads ~40 MB): run with  YTB_NETWORK_TESTS=1 npm test --prefix server
// Installs the official FOLDER build (the Linux zip has the same layout as the Windows one), checksum-verified, then updates it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DIR_NAME, STABLE_REPO, fetchSums, installRelease, latestTag, type Asset } from '../src/bin.js';

const skip = process.env.YTB_NETWORK_TESTS === '1' && process.platform === 'linux' ? false : 'set YTB_NETWORK_TESTS=1 (Linux) to run';
const asset: Asset = { name: 'yt-dlp_linux.zip', dir: true, exe: 'yt-dlp_linux' }; // the Windows zip has yt-dlp.exe in the same place
const probe = async (exe: string) => { const r = spawnSync(exe, ['--version'], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };

test('installs the official folder build with a verified checksum, and replaces it on update', { skip, timeout: 300_000 }, async () => {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytb-live-'));
  const tag = await latestTag(STABLE_REPO);
  assert.match(tag, /^\d{4}\.\d{2}\.\d{2}/);
  const sums = await fetchSums(STABLE_REPO, tag);
  assert.ok(sums.has(asset.name) && sums.has('yt-dlp.exe') && sums.has('yt-dlp_win.zip'));

  const r = await installRelease({ binDir, asset, repo: STABLE_REPO, tag, probe });
  assert.equal(r.sha256, sums.get(asset.name));
  assert.equal(r.version, tag);
  assert.equal(r.exe, path.join(binDir, DIR_NAME, 'yt-dlp_linux'));
  assert.ok(fs.existsSync(path.join(binDir, DIR_NAME, '_internal', 'yt_dlp_ejs', 'yt', 'solver', 'core.min.js')), 'the JS solver ships inside the folder build');
  assert.ok(fs.existsSync(path.join(binDir, DIR_NAME, '_internal', 'yt_dlp_ejs', 'yt', 'solver', 'lib.min.js')));

  // Update over an existing install: the old folder is replaced and nothing is left behind.
  fs.writeFileSync(path.join(binDir, DIR_NAME, 'OLD-MARKER'), 'x');
  const r2 = await installRelease({ binDir, asset, repo: STABLE_REPO, tag, probe });
  assert.equal(r2.version, tag);
  assert.equal(fs.existsSync(path.join(binDir, DIR_NAME, 'OLD-MARKER')), false);
  assert.deepEqual(fs.readdirSync(binDir).sort(), [DIR_NAME]);
});

test('a download whose checksum does not match is rejected and nothing is installed', { skip, timeout: 300_000 }, async () => {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytb-live-bad-'));
  const tag = await latestTag(STABLE_REPO);
  // Ask for the single-file asset name but serve the zip's checksum list entry for a different file: emulate by a wrong asset name pair.
  const bad: Asset = { name: 'yt-dlp_linux.zip', dir: true, exe: 'yt-dlp_linux' };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = String(input);
    if (url.endsWith('/SHA2-256SUMS')) return new Response(`${'0'.repeat(64)}  yt-dlp_linux.zip\n`); // a wrong published checksum
    return realFetch(input, init);
  }) as typeof fetch;
  try {
    await assert.rejects(() => installRelease({ binDir, asset: bad, repo: STABLE_REPO, tag, probe }), /SHA-256 mismatch/);
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual(fs.readdirSync(binDir), [], 'no partial download or folder may stay behind');
});
