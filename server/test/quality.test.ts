// Phase 1 checks: quality labels, picking, duplicates keys and the yt-dlp selectors.
// Run with `npm test --prefix server`. The yt-dlp part is skipped when yt-dlp is not on the PATH.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildFormatSelector, buildVideoInfo, pickQuality, qualitiesFor, defaultQuality } from '../src/ytdlp.ts';
import type { Format, Job } from '../src/types.ts';
import { DownloadManager } from '../src/downloads.ts';

type Raw = Parameters<typeof buildVideoInfo>[0];
type Fmt = NonNullable<Raw['formats']>[number];

const vf = (id: string, w: number, h: number, note: string | null, vcodec: string, ext: string, tbr: number, fps = 30, dr = 'SDR'): Fmt & Record<string, unknown> => ({
  format_id: id, ext, width: w, height: h, format_note: note, vcodec, acodec: 'none', tbr, fps, dynamic_range: dr,
  url: `https://x/${id}`, protocol: 'https', resolution: `${w}x${h}`, filesize: Math.round(((tbr * 1000) / 8) * 100),
});
const af = (id: string, ext: string, acodec: string, abr: number): Fmt & Record<string, unknown> => ({
  format_id: id, ext, vcodec: 'none', acodec, abr, tbr: abr, format_note: 'medium', url: `https://x/${id}`, protocol: 'https',
  filesize: Math.round(((abr * 1000) / 8) * 100), resolution: 'audio only',
});
const AUDIO = [af('140', 'm4a', 'mp4a.40.2', 129), af('251', 'webm', 'opus', 135)];

/** avc1 + vp9 + av1 for every size; sizes = [label, width, height]. */
function ladder(sizes: Array<[number, number, number]>, opts: { noAvcAbove?: number } = {}) {
  const out: Array<Fmt & Record<string, unknown>> = [];
  for (const [l, w, h] of sizes) {
    if (!opts.noAvcAbove || l <= opts.noAvcAbove) out.push(vf(`a${l}`, w, h, `${l}p`, 'avc1.640028', 'mp4', l * 1.5));
    out.push(vf(`v${l}`, w, h, `${l}p`, 'vp09.00.40.08', 'webm', l * 1.1));
    out.push(vf(`x${l}`, w, h, `${l}p`, 'av01.0.08M.08', 'mp4', l * 0.9));
  }
  return out;
}
const raw = (formats: Array<Fmt & Record<string, unknown>>): Raw & Record<string, unknown> => ({
  id: 'aaaaaaaaaaa', title: 't', duration: 100, formats: [...formats, ...AUDIO], extractor: 'youtube', extractor_key: 'Youtube',
  webpage_url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', ext: 'mp4', _type: 'video',
});

const LAND: Array<[number, number, number]> = [[144, 256, 144], [360, 640, 360], [720, 1280, 720], [1080, 1920, 1080], [1440, 2560, 1440], [2160, 3840, 2160]];
const VERT: Array<[number, number, number]> = [[144, 144, 256], [360, 360, 640], [720, 720, 1280], [1080, 1080, 1920]];
const CINE: Array<[number, number, number]> = [[144, 256, 106], [360, 640, 266], [720, 1280, 536], [1080, 1920, 804], [1440, 2560, 1072]];

const landscape = raw([...ladder(LAND, { noAvcAbove: 1080 }),
  vf('a1080_60', 1920, 1080, '1080p60', 'avc1.64002a', 'mp4', 2800, 60), vf('v1080_60', 1920, 1080, '1080p60', 'vp09.00.40.08', 'webm', 2000, 60),
  vf('v2160_hdr', 3840, 2160, '2160p60 HDR', 'vp09.02.50.10', 'webm', 16000, 60, 'HDR10'), vf('v2160_60', 3840, 2160, '2160p60', 'vp09.00.50.08', 'webm', 9000, 60)]);
const vertical = raw(ladder(VERT));
const cinema = raw(ladder(CINE));

test('R-H1: a vertical 1080p video is keyed by 1080, not by its 1920 pixel height', () => {
  const info = buildVideoInfo(vertical, 'aaaaaaaaaaa');
  assert.deepEqual(info.qualities.map((q) => q.key), ['144', '360', '720', '1080']);
  assert.deepEqual(info.qualities.map((q) => q.label), ['144p', '360p', '720p', '1080p']);
  assert.equal(info.qualities.at(-1)!.maxH, 1920); // real pixel size stays available for the yt-dlp filter
  assert.equal(info.defaultKey, '1080');
  assert.equal(pickQuality(info.qualities, { res: 1080, hfr: false, hdr: false })!.key, '1080');
  assert.equal(pickQuality(info.qualities, { res: 720, hfr: false, hdr: false })!.key, '720');
});

test('R-L1: labels come from the short side / YouTube label, 8K gets its own badge', () => {
  const noNote = raw([vf('a', 1080, 1920, null, 'avc1.640028', 'mp4', 2000), vf('b', 7680, 4320, null, 'vp09.00.40.08', 'webm', 40000)]);
  const info = buildVideoInfo(noNote, 'aaaaaaaaaaa');
  assert.deepEqual(info.qualities.map((q) => q.label), ['1080p', '4320p']); // never "1920p"
  assert.equal(info.qualities[1].badge, '8K');
  assert.equal(buildVideoInfo(landscape, 'aaaaaaaaaaa').qualities.find((q) => q.res === 2160)!.badge, '4K');
  assert.equal(buildVideoInfo(cinema, 'aaaaaaaaaaa').qualities.find((q) => q.res === 1080)!.label, '1080p'); // 1920x804 is still "1080p"
});

test('R-M4: 60 fps and HDR are separate choices with their own size estimate', () => {
  const info = buildVideoInfo(landscape, 'aaaaaaaaaaa');
  assert.deepEqual(info.qualities.filter((q) => q.res >= 1080).map((q) => q.label),
    ['1080p', '1080p60', '1440p', '2160p', '2160p60', '2160p60 HDR']);
  const q30 = info.qualities.find((q) => q.key === '1080')!, q60 = info.qualities.find((q) => q.key === '1080-hfr')!;
  assert.notEqual(q30.sizes.mp4, q60.sizes.mp4);
  assert.equal(info.defaultKey, '1080'); // the plain variant is the default, not the 60 fps one
});

test('R-H3: MP4 (H.264) lists only resolutions that have H.264; MP4 (best) lists everything', () => {
  const info = buildVideoInfo(landscape, 'aaaaaaaaaaa');
  assert.ok(Math.max(...qualitiesFor(info, 'mp4').map((q) => q.res)) <= 1080);
  assert.equal(Math.max(...qualitiesFor(info, 'mp4best').map((q) => q.res)), 2160);
  assert.equal(qualitiesFor(info, 'mp3').length, 0);
});

test('pickQuality: nearest at-or-below, same flags preferred, lowest when everything is higher', () => {
  const qs = buildVideoInfo(landscape, 'aaaaaaaaaaa').qualities;
  assert.equal(pickQuality(qs, { res: 1000, hfr: false, hdr: false })!.key, '720');
  assert.equal(pickQuality(qs, { res: 100, hfr: false, hdr: false })!.key, '144');
  assert.equal(pickQuality(qs, { res: 2160, hfr: true, hdr: true })!.key, '2160-hfr-hdr');
  assert.equal(pickQuality(qs, { res: null, hfr: false, hdr: false })!.key, defaultQuality(qs)!.key);
});

test('R-M1: a short, low format list is flagged as limited; a normal one is not', () => {
  assert.equal(buildVideoInfo(raw([vf('18', 640, 360, '360p', 'avc1.42001E', 'mp4', 500)]), 'aaaaaaaaaaa').limited, true);
  assert.equal(buildVideoInfo(landscape, 'aaaaaaaaaaa').limited, false);
  assert.equal(buildVideoInfo(landscape, 'aaaaaaaaaaa', 'WARNING: [youtube] n challenge solving failed: Some formats may be missing').limited, true);
});

test('B-M6: the same resolved quality always has the same key (duplicate detection compares these)', () => {
  const qs = buildVideoInfo(landscape, 'aaaaaaaaaaa').qualities;
  const a = pickQuality(qs, { res: 1080, hfr: false, hdr: false })!;
  const b = pickQuality(qs, { res: 1090, hfr: false, hdr: false })!; // a different request that resolves to the same quality
  assert.equal(a.key, b.key);
});

// ---- real yt-dlp: which stream does each selector pick? ----
const hasYtDlp = spawnSync('yt-dlp', ['--version']).status === 0;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'YouTubeDownloader-'));
function chosen(r: Raw & Record<string, unknown>, job: Parameters<typeof buildFormatSelector>[0]): string {
  const file = path.join(dir, `${Math.random().toString(36).slice(2)}.json`);
  fs.writeFileSync(file, JSON.stringify(r));
  const { f, s } = buildFormatSelector(job);
  const p = spawnSync('yt-dlp', ['--load-info-json', file, '-f', f, '-S', s, '-s', '--print', '%(width)sx%(height)s %(vcodec).4s fps=%(fps)s %(dynamic_range)s'], { encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  return p.stdout.trim().split('\n').pop()!;
}
function jobFor(info: ReturnType<typeof buildVideoInfo>, format: Format, key: string) {
  const q = info.qualities.find((x) => x.key === key)!;
  assert.ok(q, `quality ${key} exists`);
  return { format, res: q.res, hfr: q.hfr, hdr: q.hdr, maxW: q.maxW, maxH: q.maxH };
}

test('yt-dlp: vertical 1080p downloads 1080x1920 (the old height filter gave 360x640)', { skip: !hasYtDlp }, () => {
  const info = buildVideoInfo(vertical, 'aaaaaaaaaaa');
  assert.equal(chosen(vertical, jobFor(info, 'mp4', '1080')), '1080x1920 avc1 fps=30 SDR');
  assert.equal(chosen(vertical, jobFor(info, 'mp4', '720')), '720x1280 avc1 fps=30 SDR');
});

test('yt-dlp: wide 21:9 "1080p" (1920x804) does not slide to the 1440p stream', { skip: !hasYtDlp }, () => {
  const info = buildVideoInfo(cinema, 'aaaaaaaaaaa');
  assert.equal(chosen(cinema, jobFor(info, 'mp4', '1080')), '1920x804 avc1 fps=30 SDR');
  assert.equal(chosen(cinema, jobFor(info, 'mp4', '1440')), '2560x1072 avc1 fps=30 SDR');
});

test('yt-dlp: 60 fps, HDR and codec choices are honoured', { skip: !hasYtDlp }, () => {
  const info = buildVideoInfo(landscape, 'aaaaaaaaaaa');
  assert.equal(chosen(landscape, jobFor(info, 'mp4', '1080')), '1920x1080 avc1 fps=30 SDR');
  assert.equal(chosen(landscape, jobFor(info, 'mp4', '1080-hfr')), '1920x1080 avc1 fps=60 SDR');
  assert.equal(chosen(landscape, jobFor(info, 'webm', '1080-hfr')), '1920x1080 vp09 fps=60 SDR');
  assert.equal(chosen(landscape, jobFor(info, 'mp4best', '2160-hfr-hdr')), '3840x2160 vp09 fps=60 HDR10');
  assert.equal(chosen(landscape, jobFor(info, 'mp4best', '2160-hfr')), '3840x2160 vp09 fps=60 SDR');
  // MP4 (best) at 1440p has no H.264 here, so it is VP9/AV1 (why plain "MP4" stops at 1080p)
  assert.match(chosen(landscape, jobFor(info, 'mp4best', '1440')), /^2560x1440 (vp09|av01)/);
});

test('yt-dlp: playlist cap (no known pixel size) uses the short side for any orientation', { skip: !hasYtDlp }, () => {
  const cap = (res: number) => ({ format: 'mp4' as Format, res, hfr: false, hdr: false, maxW: null, maxH: null });
  assert.equal(chosen(vertical, cap(720)), '720x1280 avc1 fps=30 SDR');
  assert.equal(chosen(landscape, cap(720)), '1280x720 avc1 fps=30 SDR');
});

test('R-A1: Premium streams are never offered, and audio availability is reported', () => {
  const r = raw([...ladder([[360, 640, 360], [1080, 1920, 1080]]), vf('p1080', 1920, 1080, '1080p Premium', 'avc1.640028', 'mp4', 9999)]);
  const info = buildVideoInfo(r, 'aaaaaaaaaaa');
  assert.equal(info.qualities.find((q) => q.res === 1080)!.sizes.mp4, Math.round(((1080 * 1.5 * 1000) / 8) * 100) + Math.round(((129 * 1000) / 8) * 100));
  assert.equal(info.audio.available, true);
  const noAudio = buildVideoInfo({ ...r, formats: (r.formats ?? []).filter((f) => f.vcodec !== 'none') }, 'aaaaaaaaaaa');
  assert.equal(noAudio.audio.available, false);
});

/* ---- Extension requests: queued at once, quality matched when the format list is known ---- */

const pendingJob = (over: Partial<Job>): Job => ({
  id: 'j', ownerId: 'o', pending: true, url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', videoId: 'aaaaaaaaaaa', title: 'Loading title…', channel: '',
  thumbnail: '', duration: null, format: 'mp4', res: 1080, hfr: false, hdr: false, maxW: null, maxH: null, kbps: null, qualityLabel: '1080p',
  status: 'queued', phase: null, progress: 0, speed: null, eta: null, downloaded: 0, total: null, estSize: null, error: null, attempts: 0, retryAt: null,
  fileName: null, fileSize: null, fileAvailable: false, savedPath: null, autoSave: true, fit: null, createdAt: 0, completedAt: null, ...over,
});
const resolve = (job: Job, info: ReturnType<typeof buildVideoInfo>) => (new DownloadManager() as unknown as { resolvePending(j: Job, i: unknown): void }).resolvePending(job, info);

test('fit "quality" (dropdown): 4K is queued as MP4 with VP9/AV1, a missing resolution falls back to the closest lower one', () => {
  const info = buildVideoInfo(landscape, 'aaaaaaaaaaa');
  const j = pendingJob({ fit: 'quality', res: 2160 });
  resolve(j, info);
  assert.equal(j.res, 2160); assert.equal(j.format, 'mp4best'); assert.equal(j.pending, false); assert.equal(j.title, 't');
  const low = buildVideoInfo(raw(ladder([[144, 256, 144], [360, 640, 360]])), 'aaaaaaaaaaa');
  const k = pendingJob({ fit: 'quality', res: 2160 });
  resolve(k, low);
  assert.equal(k.res, 360); assert.equal(k.format, 'mp4'); assert.equal(k.qualityLabel, '360p');
});

test('fit "wish" (toolbar button): keeps the chosen format and resolution, or the closest lower one that has that format', () => {
  const info = buildVideoInfo(landscape, 'aaaaaaaaaaa');
  const j = pendingJob({ fit: 'wish', format: 'mp4', res: 2160 });
  resolve(j, info);
  assert.equal(j.format, 'mp4'); assert.equal(j.res, 1080); // MP4 (H.264) tops out at 1080p
  const w = pendingJob({ fit: 'wish', format: 'webm', res: 1080 });
  resolve(w, info);
  assert.equal(w.format, 'webm'); assert.equal(w.res, 1080);
});

test('without fit (the web app) an unavailable resolution is still an error', () => {
  const info = buildVideoInfo(landscape, 'aaaaaaaaaaa');
  assert.throws(() => resolve(pendingJob({ fit: null, res: 480 }), info), /isn.t available/);
});

test('3GP sizes: a wish snaps to the largest frame at or below it, no wish is 240p', async () => {
  const { gpSize, gpEstimate } = await import('../src/types.js');
  assert.equal(gpSize(null).res, 240);
  assert.equal(gpSize(1080).res, 480);   // VGA 640x480
  assert.equal(gpSize(300).res, 240);
  assert.equal(gpSize(100).res, 144);    // everything is bigger: the smallest
  assert.equal(gpEstimate(100, 144), Math.round(100 * (100 + 32) * 125));
  assert.equal(gpEstimate(null, 240), null);
});

test('3GP and audio downloads only fetch what they need', async () => {
  const { gpSource, buildDownloadArgs } = await import('../src/ytdlp.js');
  assert.ok(gpSource(480).f.startsWith('bv*[height<=?360]'));  // VGA needs a 360p source, not 480p
  assert.ok(gpSource(240).f.startsWith('bv*[height<=?240]'));
  assert.ok(gpSource(144).f.startsWith('bv*[height<=?144]'));
  const job = { id: 'x', url: 'u', format: 'mp3', res: null, hfr: false, hdr: false, maxW: null, maxH: null, kbps: 192 } as unknown as Job;
  const a = buildDownloadArgs(job, 'o', undefined);
  assert.equal(a[a.indexOf('-f') + 1], 'ba/ba*[height<=?360]/wa*'); // audio stream only; with none, a small combined stream (never the best one)
});

test('3GP ffmpeg arguments fit the picture inside the frame and write a 3gp file', async () => {
  const { build3gpArgs } = await import('../src/ytdlp.js');
  const a = build3gpArgs('in.mkv', 'out.3gp', 480);
  assert.ok(a.join(' ').includes('scale=640:480:force_original_aspect_ratio=decrease,pad=640:480'));
  assert.equal(a[a.indexOf('-f') + 1], '3gp');
  assert.equal(a.at(-1), 'out.3gp');
});

test('a video that only has one combined stream still offers audio', async () => {
  const { buildVideoInfo } = await import('../src/ytdlp.js');
  const info = buildVideoInfo({
    title: 't', duration: 60,
    formats: [{ format_id: '18', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'mp4a.40.2', height: 360, width: 640, format_note: '360p', tbr: 500 }],
  } as never, 'abcdefghijk');
  assert.equal(info.audio.available, true);
});

test('captions never go into the download itself (a caption error must not fail or retry a video)', async () => {
  const { buildDownloadArgs } = await import('../src/ytdlp.js');
  for (const f of ['mp4', 'mp4best', 'webm', '3gp', 'mp3', 'm4a']) {
    const a = buildDownloadArgs({ id: 'x', url: 'u', format: f, res: 720, hfr: false, hdr: false, maxW: null, maxH: null, kbps: 192 } as unknown as Job, 'o', undefined);
    assert.ok(!a.some((x) => /^--(write-subs|write-auto-subs|sub-langs|embed-subs)$/.test(x)), f);
  }
});

test('caption choice is small: English / Urdu / Hindi / Arabic first, never a flood of languages', async () => {
  const { pickCaptionLangs, buildEmbedCaptionArgs } = await import('../src/ytdlp.js');
  const many = Object.fromEntries(['ab', 'en', 'ur', 'hi', 'ar', 'fr', 'de', 'zh-Hans'].map((l) => [l, []]));
  assert.deepEqual(pickCaptionLangs({ subtitles: many }), ['en', 'ur', 'hi']);
  assert.deepEqual(pickCaptionLangs({ subtitles: { 'en-GB': [], fr: [] } }), ['en-GB']);
  assert.deepEqual(pickCaptionLangs({ subtitles: { ab: [], fr: [] } }), ['ab']);
  assert.deepEqual(pickCaptionLangs({ subtitles: {}, automatic_captions: { 'ur-orig': [], en: [] } }), ['ur-orig']);
  assert.deepEqual(pickCaptionLangs({}), []);
  const a = buildEmbedCaptionArgs('v.mp4', [{ lang: 'en', file: 'a.vtt' }, { lang: 'ur', file: 'b.vtt' }], 'o.mp4');
  assert.ok(a.includes('mov_text') && a.includes('language=eng') && a.includes('language=urd'));
});
