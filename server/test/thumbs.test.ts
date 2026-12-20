import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-'));

test('thumbnails: saved small, kept while in the queue, deleted when gone, offline never throws', async () => {
  const { syncThumbs, thumbPath, thumbsDir } = await import('../src/thumbs.js');
  const A = 'aaaaaaaaaaa', B = 'bbbbbbbbbbb';
  const jpeg = Buffer.alloc(9000, 1);
  const realFetch = globalThis.fetch;
  let online = true; const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(String(url));
    if (!online) throw new TypeError('fetch failed');
    return new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
  }) as typeof fetch;
  try {
    await syncThumbs([A, B]);
    assert.ok(fs.existsSync(thumbPath(A)!) && fs.existsSync(thumbPath(B)!));
    assert.equal(fs.statSync(thumbPath(A)!).size, 9000);
    assert.ok(asked.every((u) => u.startsWith('https://i.ytimg.com/vi/') && u.endsWith('/mqdefault.jpg')));

    asked.length = 0;
    await syncThumbs([A, B]);               // already saved: nothing is fetched again
    assert.equal(asked.length, 0);

    await syncThumbs([A]);                  // B left the queue: its picture is deleted
    assert.ok(fs.existsSync(thumbPath(A)!) && !fs.existsSync(thumbPath(B)!));

    online = false;                         // no internet: a new video just has no saved copy yet, nothing throws, old copies stay
    await syncThumbs([A, B]);
    assert.ok(fs.existsSync(thumbPath(A)!) && !fs.existsSync(thumbPath(B)!));
    assert.deepEqual(fs.readdirSync(thumbsDir).filter((n) => n.endsWith('.tmp')), []);

    assert.equal(thumbPath('../../etc/passwd'), null);   // only real 11-character video ids map to a file
  } finally { globalThis.fetch = realFetch; }
});
