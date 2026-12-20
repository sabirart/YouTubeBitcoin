// Shared helpers for the integration tests: starts the real server (src/index.ts) against the fake yt-dlp.
import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const serverDir = path.resolve(here, '..');
export const FAKE = path.join(here, 'fixtures', 'fake-ytdlp.cjs');
// Git on Windows does not keep the executable bit; the fake yt-dlp must be runnable on Linux CI.
try { fs.chmodSync(FAKE, 0o755); } catch { /* read-only checkout: it is already executable or the tests skip */ }
export const EXT_ID = 'bhaamcioecehpdpaolngegpiaachghdp';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const tmpdir = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => resolve(p)); });
    s.on('error', reject);
  });
}

export interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string; json: () => any }
export function request(port: number, method: string, url: string, opts: { headers?: Record<string, string>; body?: unknown } = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const data = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { ...(data ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(data)) } : {}), ...opts.headers } }, (res) => {
      let body = ''; res.setEncoding('utf8'); res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body, json: () => JSON.parse(body) }));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

export interface Running { proc: ChildProcess; port: number; out: () => string; stop: (sig?: NodeJS.Signals) => Promise<void> }
export async function startServer(env: Record<string, string>, port?: number): Promise<Running> {
  port ??= await freePort();
  let out = '';
  const proc = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: serverDir, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), AUTO_UPDATE: '0', FFMPEG_PATH: '/bin/true', YTDLP_PATH: FAKE, ...env },
  });
  proc.stdout!.on('data', (c) => { out += c; }); proc.stderr!.on('data', (c) => { out += c; });
  for (let i = 0; i < 100; i++) {
    if (proc.exitCode !== null) throw new Error('server exited early:\n' + out);
    try { const r = await request(port, 'GET', '/api/health', { headers: { host: `127.0.0.1:${port}` } }); if (r.status === 200) break; } catch { /* not yet */ }
    await sleep(150);
  }
  return {
    proc, port, out: () => out,
    stop: (sig = 'SIGTERM') => new Promise((resolve) => { if (proc.exitCode !== null) return resolve(); proc.once('exit', () => resolve()); proc.kill(sig); }),
  };
}

export async function waitFor<T>(fn: () => Promise<T | null | undefined | false> | T | null | undefined | false, ms = 20000, label = 'condition'): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v as T;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await sleep(100);
  }
}
