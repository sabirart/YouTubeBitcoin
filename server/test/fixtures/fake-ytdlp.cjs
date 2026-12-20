#!/usr/bin/env node
// A stand-in for yt-dlp used by the integration tests (no internet, no YouTube). It understands exactly the calls the app makes:
//   --version | -J (video info) | -J --flat-playlist | a download (progress lines, .part resume, merge line, output file).
// Behaviour is steered by environment variables: FAKE_LOG, FAKE_SIZE, FAKE_SLOW_MS, FAKE_DURATION, FAKE_FAIL_FIRST + FAKE_STATE, FAKE_ERROR.
const fs = require('node:fs');
const args = process.argv.slice(2);
const env = process.env;
if (env.FAKE_LOG) fs.appendFileSync(env.FAKE_LOG, JSON.stringify({ args }) + '\n');
const log = (o) => env.FAKE_LOG && fs.appendFileSync(env.FAKE_LOG, JSON.stringify(o) + '\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const after = (flag) => args[args.indexOf(flag) + 1];

if (args.includes('--version')) { console.log('2026.12.12'); process.exit(0); }

const fmt = (id, h, vcodec, ext, tbr) => ({ format_id: id, ext, width: Math.round((h * 16) / 9), height: h, format_note: `${h}p`, vcodec, acodec: 'none', tbr, fps: 30, dynamic_range: 'SDR', url: `https://x/${id}`, protocol: 'https', filesize: Number(env.FAKE_FORMAT_SIZE) || Math.round(tbr * 1000 / 8 * 100) });
const audio = { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a.40.2', abr: 129, tbr: 129, format_note: 'medium', url: 'https://x/140', protocol: 'https', filesize: 1_600_000 };

if (args.includes('-J')) {
  const target = args[args.length - 1];
  if (args.includes('--flat-playlist')) {
    const end = Number(after('--playlist-end')) || 100;
    const total = Number(env.FAKE_PLAYLIST_SIZE) || 60;
    const entries = Array.from({ length: Math.min(end, total) }, (_, i) => ({ id: `plvid${String(i).padStart(6, '0')}`, title: `Playlist video ${i}`, duration: 120, channel: 'Chan' }));
    console.log(JSON.stringify({ _type: 'playlist', id: 'PLfake0000000000', title: 'Fake list', channel: 'Chan', entries }));
    process.exit(0);
  }
  const id = (/v=([\w-]{11})/.exec(target) || [])[1] || 'aaaaaaaaaaa';
  console.log(JSON.stringify({
    id, title: `Fake video ${id}`, channel: 'Fake channel', duration: Number(env.FAKE_DURATION) || 100, upload_date: '20260101', view_count: 5,
    extractor: 'youtube', extractor_key: 'Youtube', webpage_url: `https://www.youtube.com/watch?v=${id}`, thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    formats: [fmt('a144', 144, 'avc1.4d400c', 'mp4', 100), fmt('a360', 360, 'avc1.4d401e', 'mp4', 400), fmt('a720', 720, 'avc1.4d401f', 'mp4', 1500), fmt('a1080', 1080, 'avc1.640028', 'mp4', 2500), audio],
  }));
  process.exit(0);
}

(async () => {
  const template = after('-o');
  const audioOnly = args.includes('-x');
  const ext = audioOnly ? after('--audio-format') : (after('--merge-output-format') || 'mp4');
  const out = template.replace('%(ext)s', ext);
  const part = out + '.part';
  const total = Number(env.FAKE_SIZE) || 3_000_000;

  const limit = args.includes('--max-filesize') ? after('--max-filesize') : null;
  if (limit) {
    const n = parseFloat(limit) * (/M$/i.test(limit) ? 1024 * 1024 : /K$/i.test(limit) ? 1024 : 1);
    if (total > n) { console.log(`[download] File is larger than max-filesize (${total} bytes > ${Math.round(n)} bytes). Aborting.`); process.exit(0); }
  }
  if (env.FAKE_FAIL_FIRST) {
    const f = env.FAKE_STATE || out + '.attempts';
    const n = (fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0) + 1;
    fs.writeFileSync(f, String(n));
    if (n <= Number(env.FAKE_FAIL_FIRST)) { process.stderr.write(env.FAKE_ERROR || 'ERROR: unable to download video data: HTTP Error 503: Service Unavailable\n'); process.exit(1); }
  }
  if (env.FAKE_ALWAYS_ERROR) { process.stderr.write(env.FAKE_ALWAYS_ERROR + '\n'); process.exit(1); }

  const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  log({ download: true, resumedFrom: have, out });
  const steps = 30, slow = Number(env.FAKE_SLOW_MS) || 300, chunk = Math.ceil(total / steps);
  let done = have;
  while (done < total) {
    const n = Math.min(chunk, total - done);
    fs.appendFileSync(part, Buffer.alloc(n, 1));
    done += n;
    console.log('__P__' + JSON.stringify({ status: 'downloading', downloaded_bytes: done, total_bytes: total, speed: total / (slow / 1000), filename: out }));
    await sleep(slow / steps);
  }
  fs.renameSync(part, out);
  console.log(`[Merger] Merging formats into "${out}"`);
  process.exit(0);
})();
