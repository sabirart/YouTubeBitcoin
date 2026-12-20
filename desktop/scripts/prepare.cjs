// Runs before the installer is built. Gets everything the installed app needs so the end user needs NOTHING installed.
// Stops with a clear message if anything is missing or does not match its published checksum, so a broken or tampered
// installer can never be produced silently.
//
//  * yt-dlp: the official FOLDER build (yt-dlp_win.zip), downloaded from one pinned release and checked against that
//    release's SHA2-256SUMS before it is unpacked. Set YTDLP_TAG=2026.12.12 to pin an exact release.
//  * The JS challenge solver (yt-dlp-ejs) is part of that archive, so the same checksum covers it; the script below also
//    checks that both solver files are present. (yt-dlp itself additionally checks any solver script against hashes that
//    are built into it, wherever the script comes from.)
//  * The same download-and-verify code as the running app uses (server/dist/bin.js) is used here.
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const desktop = path.join(__dirname, '..');
const root = path.join(desktop, '..');
const binDir = path.join(desktop, 'bin');
const folder = path.join(binDir, 'yt-dlp-dir');
const solver = ['core.min.js', 'lib.min.js'].map((f) => path.join(folder, '_internal', 'yt_dlp_ejs', 'yt', 'solver', f));

const need = [
  [path.join(root, 'server', 'bundle', 'index.mjs'), 'server is not bundled: run "npm run build" and "npm run bundle" inside the server folder'],
  [path.join(root, 'server', 'dist', 'bin.js'), 'server is not built: run "npm run build" inside the server folder'],
  [path.join(root, 'server', 'assets', 'YouTubeBitcoin-Extension.zip'), 'the Chrome extension zip is missing from server/assets'],
  [path.join(root, 'web', 'dist', 'index.html'), 'website is not built: run "npm run build" inside the web folder'],
  [path.join(root, 'server', 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'), 'ffmpeg.exe is missing: build the installer on Windows after "npm ci" in the server folder'],
  [path.join(root, 'server', 'node_modules', 'ffmpeg-static', 'ffmpeg.LICENSE'), 'ffmpeg.LICENSE is missing (the GPL text must ship with ffmpeg.exe): run "npm ci" in the server folder'],
];

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/** ffmpeg-static skips its licence download when ffmpeg.exe is already there (e.g. after an interrupted earlier "npm ci"), which
 *  leaves ffmpeg.LICENSE missing. Fetch it from the same release the binary came from; if that fails, use the GPL text that
 *  ships inside the ffmpeg-static package itself. Either way the licence is bundled with ffmpeg.exe. */
async function ensureFfmpegLicense() {
  const dir = path.join(root, 'server', 'node_modules', 'ffmpeg-static');
  const target = path.join(dir, 'ffmpeg.LICENSE');
  if (!fs.existsSync(path.join(dir, 'package.json')) || fs.existsSync(target)) return;
  try {
    const tag = process.env.FFMPEG_BINARY_RELEASE || require(path.join(dir, 'package.json'))['ffmpeg-static']['binary-release-tag'];
    const url = `https://github.com/eugeneware/ffmpeg-static/releases/download/${tag}/win32-x64.LICENSE`;
    console.log('ffmpeg.LICENSE is missing, downloading it from the ffmpeg-static release...');
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
    const text = res.ok ? await res.text() : '';
    if (text.length > 10000 && /GNU GENERAL PUBLIC LICENSE/i.test(text)) { fs.writeFileSync(target, text); return; }
  } catch { /* use the copy inside the package */ }
  const bundled = path.join(dir, 'LICENSE');
  if (fs.existsSync(bundled)) {
    fs.copyFileSync(bundled, target);
    console.warn('  could not download it; using the GPL text from the ffmpeg-static package instead.');
  }
}

(async () => {
  await ensureFfmpegLicense();
  const early = need.filter(([f]) => !fs.existsSync(f)).map(([, why]) => '  - ' + why);
  if (early.length) { console.error('\nCannot build the installer:\n' + early.join('\n') + '\n'); process.exit(1); }

  // An older build left the single-file yt-dlp.exe here: it is no longer shipped, remove it so nobody mixes them up.
  fs.rmSync(path.join(binDir, 'yt-dlp.exe'), { force: true });

  const exe = path.join(folder, 'yt-dlp.exe');
  if (!fs.existsSync(exe)) {
    const bin = await import(pathToFileURL(path.join(root, 'server', 'dist', 'bin.js')).href);
    const asset = bin.pickAsset('win32', 'x64');
    const tag = process.env.YTDLP_TAG || (await bin.latestTag(bin.STABLE_REPO));
    console.log(`Downloading ${asset.name} (${tag}) and checking its SHA-256 against the published SHA2-256SUMS...`);
    const r = await bin.installRelease({
      binDir, asset, repo: bin.STABLE_REPO, tag,
      // Only a Windows build machine can start yt-dlp.exe; elsewhere the checksum is the check.
      probe: async (file) => {
        if (process.platform !== 'win32') return 'not-run-on-this-os';
        const p = spawnSync(file, ['--version'], { encoding: 'utf8', windowsHide: true });
        return p.status === 0 ? p.stdout.trim() : '';
      },
    });
    console.log(`  verified: ${asset.name} sha256 ${r.sha256}`);
    fs.writeFileSync(path.join(binDir, 'yt-dlp-dir.json'), JSON.stringify({ tag: r.tag, asset: asset.name, sha256: r.sha256 }, null, 2));
  } else {
    console.log('Using the yt-dlp folder build already in desktop/bin (delete desktop/bin to download it again).');
  }

  const problems = [];
  if (!fs.existsSync(exe) || fs.statSync(exe).size < 1_000_000) problems.push('  - yt-dlp.exe (folder build) looks broken: delete desktop/bin and try again');
  for (const f of solver) if (!fs.existsSync(f)) problems.push('  - the JS challenge solver is missing from the yt-dlp folder: ' + path.basename(f));
  if (!fs.existsSync(path.join(folder, '_internal'))) problems.push('  - the _internal folder of yt-dlp is missing');
  if (problems.length) { console.error('\nCannot build the installer:\n' + problems.join('\n') + '\n'); process.exit(1); }
  console.log('  JS solver present: ' + solver.map((f) => `${path.basename(f)} sha256 ${sha256(f).slice(0, 16)}...`).join(', '));
  console.log('All parts are ready.');
})().catch((e) => { console.error('\nCannot build the installer: ' + e.message + '\n'); process.exit(1); });
