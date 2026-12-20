// Bundles the whole server (and every npm package it needs) into ONE file for the desktop installer:
// server/bundle/index.mjs. The installer then ships that file instead of thousands of files from node_modules.
// ffmpeg-static stays outside on purpose: the installer ships just ffmpeg.exe and passes its path in FFMPEG_PATH.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'bundle', 'index.mjs');
fs.rmSync(path.join(root, 'bundle'), { recursive: true, force: true });

await build({
  entryPoints: [path.join(root, 'src', 'index.ts')],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22', // Electron's built-in Node (and the server's own minimum) is at least this
  external: ['ffmpeg-static'],
  minifyWhitespace: true,
  minifySyntax: true,   // identifiers stay readable in error messages (server.log)
  legalComments: 'none',
  logLevel: 'info',
  // Some bundled packages use require() for Node's own modules; give the ES module a require of its own.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});

const kb = Math.round(fs.statSync(out).size / 1024);
console.log(`bundle: ${path.relative(process.cwd(), out)} (${kb} KB)`);
