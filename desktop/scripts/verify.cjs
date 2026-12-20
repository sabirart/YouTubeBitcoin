// electron-builder hook: after the app folder is assembled, check that every required file really is inside it
// (and that the lean layout stayed lean: no node_modules tree may be shipped any more).
const fs = require('node:fs');
const path = require('node:path');

function count(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) n += e.isDirectory() ? count(path.join(dir, e.name)) : 1;
  return n;
}

exports.default = async function verify(context) {
  const res = path.join(context.appOutDir, 'resources');
  const required = [
    'server/index.mjs',
    'server/assets/YouTubeBitcoin-Extension.zip',
    'web/dist/index.html',
    'bin/ffmpeg.exe',
    'bin/yt-dlp-dir/yt-dlp.exe',
    'bin/yt-dlp-dir/_internal/yt_dlp_ejs/yt/solver/core.min.js',
    'bin/yt-dlp-dir/_internal/yt_dlp_ejs/yt/solver/lib.min.js',
    'licenses/ffmpeg.LICENSE',
    'licenses/LICENSE.txt',
    'licenses/THIRD_PARTY_NOTICES.md',
  ];
  const missing = required.filter((f) => !fs.existsSync(path.join(res, ...f.split('/'))));
  if (missing.length) throw new Error('Installer would be incomplete, missing: ' + missing.join(', '));
  if (fs.existsSync(path.join(res, 'server', 'node_modules'))) throw new Error('server/node_modules must not be shipped: the server is a single bundled file');
  console.log(`  • verified: all required files are inside the installer (${count(res)} files in resources)`);
};
