// Getting yt-dlp onto the disk, safely.
//
//  * Windows uses the official FOLDER build (yt-dlp_win.zip: yt-dlp.exe + _internal\). The single-file yt-dlp.exe unpacks
//    ~40 MB into %TEMP% on every start (seconds on a PC with a virus scanner); the folder build starts at once.
//    The folder build cannot update itself, so this module does the update too.
//  * Everything that is downloaded is checked against the SHA2-256SUMS file published with the SAME release before it is
//    used. A file that does not match (or a release without a checksum) is never installed.
//  * Archives are unpacked with a path check (no "../" escapes) into a side folder, started once as a smoke test, and
//    only then swapped in, so an interrupted or broken update can never leave the app without a working yt-dlp.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';

export interface Asset {
  /** File name in the GitHub release. */
  name: string;
  /** true = zip with a folder (yt-dlp.exe + _internal), false = one self-contained file. */
  dir: boolean;
  /** Name of the program inside the folder (dir builds only). */
  exe: string;
}

/** Folder holding the folder build inside the app's bin directory. */
export const DIR_NAME = 'yt-dlp-dir';
export const STABLE_REPO = 'yt-dlp/yt-dlp';
export const NIGHTLY_REPO = 'yt-dlp/yt-dlp-nightly-builds';
const MAX_DOWNLOAD = 200 * 1024 * 1024;

/** The release file that suits this computer. Windows gets the folder build; the others keep the single file. */
export function pickAsset(platform: NodeJS.Platform = process.platform, arch: string = process.arch): Asset {
  if (platform === 'win32') {
    const name = arch === 'arm64' ? 'yt-dlp_win_arm64.zip' : arch === 'ia32' ? 'yt-dlp_win_x86.zip' : 'yt-dlp_win.zip';
    return { name, dir: true, exe: 'yt-dlp.exe' };
  }
  if (platform === 'darwin') return { name: 'yt-dlp_macos', dir: false, exe: 'yt-dlp' };
  return { name: arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux', dir: false, exe: 'yt-dlp' };
}

/** Path of the program that belongs to an asset inside `binDir`. */
export function exePathFor(binDir: string, asset: Asset): string {
  return asset.dir ? path.join(binDir, DIR_NAME, asset.exe) : path.join(binDir, asset.exe);
}

/* ------------------------------ checksums ------------------------------ */

/** Parses a SHA2-256SUMS file ("<64 hex>  <file name>" per line) into name -> lower-case hash. */
export function parseSums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m) out.set(m[2], m[1].toLowerCase());
  }
  return out;
}

export async function sha256File(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return h.digest('hex');
}

export class ChecksumError extends Error {}

/** Throws unless `file` has exactly the published SHA-256 of `name`. A name with no published checksum fails too. */
export async function verifyChecksum(file: string, name: string, sums: Map<string, string>): Promise<string> {
  const expected = sums.get(name);
  if (!expected) throw new ChecksumError(`No published SHA-256 checksum for ${name}; refusing to use it.`);
  const actual = await sha256File(file);
  if (actual !== expected) throw new ChecksumError(`SHA-256 mismatch for ${name} (expected ${expected}, got ${actual}); the download was discarded.`);
  return actual;
}

/* ------------------------------ network ------------------------------ */

const ua = { 'User-Agent': 'YouTubeBitcoin-updater' };

/** Newest release tag of a repository (read from the redirect of /releases/latest, so no API quota is used). */
export async function latestTag(repo: string, signal: AbortSignal = AbortSignal.timeout(20_000)): Promise<string> {
  const res = await fetch(`https://github.com/${repo}/releases/latest`, { redirect: 'manual', signal, headers: ua });
  const loc = res.headers.get('location') ?? '';
  const m = /\/releases\/tag\/([^/?#]+)/.exec(loc);
  if (!m) throw new Error(`Could not read the latest ${repo} release (HTTP ${res.status}).`);
  return decodeURIComponent(m[1]);
}

const assetUrl = (repo: string, tag: string, name: string) => `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${name}`;

export async function fetchSums(repo: string, tag: string): Promise<Map<string, string>> {
  const res = await fetch(assetUrl(repo, tag, 'SHA2-256SUMS'), { redirect: 'follow', signal: AbortSignal.timeout(30_000), headers: ua });
  if (!res.ok) throw new Error(`Could not read the checksum list of ${repo} ${tag} (HTTP ${res.status}).`);
  const sums = parseSums(await res.text());
  if (!sums.size) throw new Error(`The checksum list of ${repo} ${tag} is empty.`);
  return sums;
}

async function downloadTo(url: string, dest: string): Promise<void> {
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60_000), headers: ua });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') ?? 0);
  if (len > MAX_DOWNLOAD) throw new Error('The file is unexpectedly large.');
  let seen = 0;
  const body = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>);
  body.on('data', (c: Buffer) => { seen += c.length; if (seen > MAX_DOWNLOAD) body.destroy(new Error('The file is unexpectedly large.')); });
  await pipeline(body, fs.createWriteStream(dest));
}

/* ------------------------------ zip ------------------------------ */

/**
 * Unpacks a zip into `destDir`, streaming (a 40 MB archive never sits in memory). Entries that would land outside
 * `destDir` are rejected. Returns the number of files written.
 */
export async function extractZip(zipFile: string, destDir: string): Promise<number> {
  const root = path.resolve(destDir) + path.sep;
  fs.mkdirSync(destDir, { recursive: true });
  let files = 0, failure: Error | null = null;
  const open = new Set<number>();
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.register(UnzipPassThrough);
  unzip.onfile = (f) => {
    const target = path.resolve(destDir, f.name);
    if (!(target + path.sep).startsWith(root) && target + path.sep !== root) { failure ??= new Error(`Unsafe path in the archive: ${f.name}`); return; }
    if (f.name.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); return; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const fd = fs.openSync(target, 'w');
    open.add(fd);
    files++;
    f.ondata = (err, chunk, final) => {
      if (err) { failure ??= err; return; }
      try { if (chunk.length) fs.writeSync(fd, chunk); } catch (e) { failure ??= e as Error; }
      if (final) { try { fs.closeSync(fd); } catch { /* closed */ } open.delete(fd); }
    };
    f.start();
  };
  try {
    const rs = fs.createReadStream(zipFile, { highWaterMark: 256 * 1024 });
    let prev: Buffer | null = null;
    for await (const chunk of rs) {
      if (prev) unzip.push(prev, false);
      prev = chunk as Buffer;
      if (failure) break;
    }
    if (!failure && prev) unzip.push(prev, true);
  } finally {
    for (const fd of open) { try { fs.closeSync(fd); } catch { /* closed */ } }
  }
  if (failure) throw failure;
  return files;
}

/* ------------------------------ install ------------------------------ */

export interface InstallResult { tag: string; sha256: string; exe: string; version: string }

/** Runs `<exe> --version` and returns what it printed ('' if it did not start). Injected so tests can avoid real binaries. */
export type VersionProbe = (exe: string) => Promise<string>;

const rmQuiet = (p: string) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* locked: removed on a later run */ } };

/**
 * Downloads `asset` from release `tag` (the newest one when omitted) of `repo`, verifies its SHA-256, unpacks it beside
 * its final place, starts it once (`--version`) and only then moves it into place.
 * `onBeforeSwap` lets the caller wait until no yt-dlp process is running (Windows cannot replace files that are in use).
 */
export async function installRelease(opts: {
  binDir: string; asset?: Asset; repo?: string; tag?: string; probe: VersionProbe; onBeforeSwap?: () => Promise<void>;
}): Promise<InstallResult> {
  const asset = opts.asset ?? pickAsset();
  const repo = opts.repo ?? STABLE_REPO;
  const tag = opts.tag ?? await latestTag(repo);
  fs.mkdirSync(opts.binDir, { recursive: true });
  const sums = await fetchSums(repo, tag);

  const tmp = path.join(opts.binDir, `${asset.name}.download`);
  rmQuiet(tmp);
  try {
    await downloadTo(assetUrl(repo, tag, asset.name), tmp);
    const sha256 = await verifyChecksum(tmp, asset.name, sums);

    if (!asset.dir) {
      const dest = path.join(opts.binDir, asset.exe);
      fs.chmodSync(tmp, 0o755);
      const version = await opts.probe(tmp);
      if (!version) throw new Error('The downloaded yt-dlp does not start.');
      await opts.onBeforeSwap?.();
      fs.renameSync(tmp, dest);
      return { tag, sha256, exe: dest, version };
    }

    const staging = path.join(opts.binDir, `${DIR_NAME}.new`);
    rmQuiet(staging);
    try {
      await extractZip(tmp, staging);
      const stagedExe = path.join(staging, asset.exe);
      if (!fs.existsSync(stagedExe)) throw new Error(`The archive does not contain ${asset.exe}.`);
      if (process.platform !== 'win32') fs.chmodSync(stagedExe, 0o755);
      const version = await opts.probe(stagedExe);
      if (!version) throw new Error('The downloaded yt-dlp does not start.');
      await opts.onBeforeSwap?.();
      const live = path.join(opts.binDir, DIR_NAME), old = path.join(opts.binDir, `${DIR_NAME}.old`);
      rmQuiet(old);
      if (fs.existsSync(live)) fs.renameSync(live, old); // throws on Windows while a yt-dlp.exe from it is running: nothing is changed then
      try { fs.renameSync(staging, live); }
      catch (e) { if (fs.existsSync(old) && !fs.existsSync(live)) fs.renameSync(old, live); throw e; } // put the old one back
      rmQuiet(old);
      return { tag, sha256, exe: path.join(live, asset.exe), version };
    } finally {
      rmQuiet(staging);
    }
  } finally {
    rmQuiet(tmp);
  }
}

/** Compares release versions like "2026.12.12" and "2026.12.13.233045" (a missing part counts as 0). */
export function isNewerVersion(candidate: string, current: string): boolean {
  const parts = (v: string) => v.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const a = parts(candidate), b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}
