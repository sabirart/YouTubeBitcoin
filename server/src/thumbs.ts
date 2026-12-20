// Small local copies of the queue thumbnails, so the queue still shows pictures with no internet.
// One ~10 KB JPEG per video (YouTube's 320x180 picture), saved when the video is added and deleted when it leaves the queue.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { log } from './log.js';

export const thumbsDir = path.join(config.dataDir, 'thumbs');
const ID = /^[\w-]{11}$/;
const MAX_BYTES = 100 * 1024;

export const thumbPath = (videoId: string): string | null => (ID.test(videoId) ? path.join(thumbsDir, `${videoId}.jpg`) : null);

async function download(videoId: string, file: string): Promise<void> {
  const res = await fetch(`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) return;
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > MAX_BYTES) return;
  const tmp = `${file}.tmp`;
  await fsp.writeFile(tmp, buf);
  await fsp.rename(tmp, file);
}

let running: Promise<void> = Promise.resolve();

/**
 * Makes the saved pictures match the queue: missing ones are fetched (one at a time, errors such as "no internet" are
 * ignored and simply tried again next time), pictures of videos that are no longer in the queue are deleted. Never throws.
 */
export function syncThumbs(videoIds: Iterable<string>): Promise<void> {
  if (config.hosted) return Promise.resolve();
  const want = new Set([...videoIds].filter((id) => ID.test(id)));
  running = running.then(async () => {
    try {
      await fsp.mkdir(thumbsDir, { recursive: true });
      for (const name of await fsp.readdir(thumbsDir)) {
        const id = name.replace(/\.jpg(\.tmp)?$/, '');
        if (!want.has(id) || name.endsWith('.tmp')) await fsp.rm(path.join(thumbsDir, name), { force: true });
      }
      for (const id of want) {
        const file = path.join(thumbsDir, `${id}.jpg`);
        if (fs.existsSync(file)) continue;
        try { await download(id, file); } catch { /* offline: try again later */ }
      }
    } catch (e) { log('warn', 'thumbnail sync skipped', { error: (e as Error).message }); }
  });
  return running;
}
