// Quality helpers shared by the dropdown, the card and the download request.
// Every quality is identified by its label number (the SHORT side of the frame: 1080 for 1080p, also for vertical
// videos) plus two flags, written as a key: "1080", "1080-hfr" (60 fps), "2160-hfr-hdr".
import type { Format, Quality, VideoInfo } from '../types';

export const isAudio = (f: Format): boolean => f === 'mp3' || f === 'm4a';

export interface QKey { res: number; hfr: boolean; hdr: boolean }

export const isKey = (s: unknown): s is string => typeof s === 'string' && /^\d{3,4}(-hfr)?(-hdr)?$/.test(s);
export function parseKey(key: string): QKey {
  const m = /^(\d{3,4})(-hfr)?(-hdr)?$/.exec(key);
  return m ? { res: Number(m[1]), hfr: !!m[2], hdr: !!m[3] } : { res: 1080, hfr: false, hdr: false };
}

/** 3GP: three fixed phone-sized frames (the server snaps any wish to one of them, same rule as here). */
const GP_FRAMES = [
  { res: 144, label: '144p', badge: '176×144', kbps: 132 },
  { res: 240, label: '240p', badge: '320×240 · most phones', kbps: 282 },
  { res: 480, label: 'VGA', badge: '640×480', kbps: 896 },
];
export function gpQualities(duration: number | null): Quality[] {
  return GP_FRAMES.map((g) => ({
    key: String(g.res), res: g.res, hfr: false, hdr: false, label: g.label, badge: g.badge,
    has: { avc: true, webm: false },
    sizes: { mp4: duration ? Math.round(duration * g.kbps * 125) : null, mp4best: null, webm: null }, // sizeKey('3gp') reads "mp4"
  }));
}

/** The wished quality for a format: for 3GP a resolution that is not one of its three frames (e.g. the saved 1080p) means 240p, the size most keypad phones play. */
export function wantFor(format: Format, key: string): QKey {
  const w = parseKey(key);
  return format === '3gp' && ![144, 240, 480].includes(w.res) ? { res: 240, hfr: false, hdr: false } : w;
}

/** Qualities that exist for a format: MP4 (H.264) only where H.264 exists, WebM only where a WebM stream exists. */
export function qualitiesFor(info: VideoInfo, format: Format): Quality[] {
  if (isAudio(format)) return [];
  if (format === '3gp') return gpQualities(info.duration);
  if (format === 'mp4') return info.qualities.filter((q) => q.has.avc);
  if (format === 'webm') return info.qualities.filter((q) => q.has.webm);
  return info.qualities;
}

/**
 * The quality that is really used for a wish: the exact one, else the best at or below it (or the lowest when all are
 * higher), preferring the same HDR / frame-rate flags. Works the same on the server, so what the dropdown shows is
 * what gets downloaded.
 */
export function pickQuality<T extends QKey>(list: T[], want: QKey): T | null {
  if (!list.length) return null;
  const exact = list.find((q) => q.res === want.res && q.hfr === want.hfr && q.hdr === want.hdr);
  if (exact) return exact;
  const le = list.filter((q) => q.res <= want.res);
  const tier = le.length ? Math.max(...le.map((q) => q.res)) : Math.min(...list.map((q) => q.res));
  const score = (q: QKey) => (q.hdr === want.hdr ? 2 : 0) + (q.hfr === want.hfr ? 1 : 0);
  return list.filter((q) => q.res === tier).sort((a, b) => score(b) - score(a))[0];
}

/** Playlists: the formats of each video are unknown, so the choice is a cap ("up to 1080p") on the short side. */
export const PLAYLIST_CAPS = [2160, 1440, 1080, 720, 480, 360, 240, 144].map((res) => ({
  key: String(res), res, hfr: false, hdr: false, label: `Up to ${res}p`,
}));

export const MP3_BITRATES = [128, 160, 192, 256, 320] as const;
export const mp3Size = (duration: number | null, kbps: number): number | null => (duration ? Math.round(duration * kbps * 125) : null);

export const FORMAT_LABELS: Record<Format, string> = {
  mp4: 'MP4 (H.264)',
  mp4best: 'MP4 (best quality)',
  webm: 'WebM',
  '3gp': '3GP (small phone video)',
  mp3: 'MP3 (audio)',
  m4a: 'M4A (audio)',
};
/** Short name for the card. */
export const FORMAT_SHORT: Record<Format, string> = { mp4: 'MP4 H.264', mp4best: 'MP4', webm: 'WebM', '3gp': '3GP', mp3: 'MP3', m4a: 'M4A' };
export const sizeKey = (f: Format): 'mp4' | 'mp4best' | 'webm' => (f === 'webm' ? 'webm' : f === 'mp4best' ? 'mp4best' : 'mp4');

/**
 * Formats this video can really be saved as. "MP4 (best quality)" is listed only when some resolution has no H.264
 * stream (otherwise it would be identical to the H.264 option); WebM only when WebM video exists; audio only when
 * the video has an audio stream.
 */
export function availableFormats(info: VideoInfo): Format[] {
  const out: Format[] = [];
  if (info.qualities.some((q) => q.has.avc)) out.push('mp4');
  if (info.qualities.some((q) => !q.has.avc)) out.push('mp4best');
  if (info.qualities.some((q) => q.has.webm)) out.push('webm');
  if (info.qualities.length) out.push('3gp');
  // A video with video streams always has sound too, so audio is listed whenever either is there (a short, throttled list
  // can hold one combined stream only; the file is still made from it).
  if (info.audio.available || info.qualities.length) out.push('mp3', 'm4a');
  return out;
}

/** The format that is really used: the wanted one if this video has it, else the first one it has. */
export function resolveFormat(info: VideoInfo, want: Format): Format {
  if (!info.detailed) return want; // real list not loaded yet
  const list = availableFormats(info);
  return list.includes(want) ? want : list[0] ?? want;
}
