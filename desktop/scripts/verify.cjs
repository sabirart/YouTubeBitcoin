// electron-builder hook: after the app folder is assembled, check that every required file really is inside it.
const fs = require('node:fs');
const path = require('node:path');

exports.default = async function verify(context) {
  const res = path.join(context.appOutDir, 'resources');
  const required = [
    'server/dist/index.js',
    'server/package.json',
    'server/node_modules/fastify/package.json',
    'server/node_modules/ffmpeg-static/ffmpeg.exe',
    'web/dist/index.html',
    'bin/yt-dlp.exe',
  ];
  const missing = required.filter((f) => !fs.existsSync(path.join(res, ...f.split('/'))));
  if (missing.length) throw new Error('Installer would be incomplete, missing: ' + missing.join(', '));
  console.log('  • verified: all required files are inside the installer');
};
