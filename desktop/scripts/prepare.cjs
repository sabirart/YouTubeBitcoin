// Runs before the installer is built. Gets everything the installed app needs so the end user needs NOTHING installed.
// Stops with a clear message if anything is missing, so a broken installer can never be produced silently.
const fs = require('node:fs');
const path = require('node:path');

const desktop = path.join(__dirname, '..');
const root = path.join(desktop, '..');
const need = [
  [path.join(root, 'server', 'dist', 'index.js'), 'server is not built: run "npm run build" inside the server folder'],
  [path.join(root, 'web', 'dist', 'index.html'), 'website is not built: run "npm run build" inside the web folder'],
  [path.join(root, 'server', 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'), 'ffmpeg.exe is missing: build the installer on Windows after "npm ci" in the server folder'],
];

(async () => {
  const ytdlp = path.join(desktop, 'bin', 'yt-dlp.exe');
  if (!fs.existsSync(ytdlp)) {
    console.log('Downloading yt-dlp.exe to include in the installer...');
    const res = await fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', { redirect: 'follow' });
    if (!res.ok) throw new Error('Could not download yt-dlp.exe (HTTP ' + res.status + ')');
    fs.mkdirSync(path.dirname(ytdlp), { recursive: true });
    fs.writeFileSync(ytdlp, Buffer.from(await res.arrayBuffer()));
  }
  const problems = need.filter(([f]) => !fs.existsSync(f)).map(([, why]) => '  - ' + why);
  if (fs.statSync(ytdlp).size < 1_000_000) problems.push('  - yt-dlp.exe looks broken: delete desktop/bin and try again');
  if (problems.length) { console.error('\nCannot build the installer:\n' + problems.join('\n') + '\n'); process.exit(1); }
  console.log('All parts are ready.');
})().catch((e) => { console.error('\nCannot build the installer: ' + e.message + '\n'); process.exit(1); });
