// `npm start`: builds the website / server ONLY when their build is missing or older than their source, then runs the
// compiled server with plain Node (no tsx, no TypeScript compiler in the running process).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IGNORE = new Set(['node_modules', 'dist', 'data', 'bin', 'bundle', '.git']);

/** Newest modification time (ms) of a file or of everything below a folder; 0 when it does not exist. */
export function newest(p) {
  let st;
  try { st = fs.statSync(p); } catch { return 0; }
  if (!st.isDirectory()) return st.mtimeMs;
  let max = 0;
  for (const name of fs.readdirSync(p)) {
    if (IGNORE.has(name)) continue;
    max = Math.max(max, newest(path.join(p, name)));
  }
  return max;
}

/** True when `output` is missing or older than any of `inputs`. */
export function needsBuild(output, inputs) {
  const built = newest(output);
  return built === 0 || inputs.some((i) => newest(i) > built);
}

const web = (...p) => path.join(root, 'web', ...p);
const server = (...p) => path.join(root, 'server', ...p);

export function plan() {
  return {
    web: needsBuild(web('dist', 'index.html'), [web('src'), web('public'), web('index.html'), web('package.json'), web('vite.config.ts'), web('tailwind.config.js'), web('postcss.config.js'), web('tsconfig.json')]),
    server: needsBuild(server('dist', 'index.js'), [server('src'), server('package.json'), server('tsconfig.json'), server('tsconfig.build.json')]),
  };
}

function npm(args) {
  // Windows needs a shell for npm.cmd; the command is passed as one fixed string (no user input), which avoids Node's "shell option with args" warning.
  const r = process.platform === 'win32'
    ? spawnSync(`npm ${args.join(' ')}`, { cwd: root, stdio: 'inherit', shell: true })
    : spawnSync('npm', args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const need = plan();
  if (need.web) { console.log('Building the website (source changed or not built yet)...'); npm(['run', 'build', '--prefix', 'web']); }
  if (need.server) { console.log('Building the server (source changed or not built yet)...'); npm(['run', 'build', '--prefix', 'server']); }
  if (!need.web && !need.server) console.log('Build is up to date.');

  // A small heap is plenty for this server and keeps its memory low (yt-dlp and ffmpeg do the heavy work in their own processes).
  const child = spawn(process.execPath, ['--max-old-space-size=128', path.join('dist', 'index.js'), '--open'], { cwd: server(), stdio: 'inherit' });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
  child.on('exit', (code) => process.exit(code ?? 0));
}
