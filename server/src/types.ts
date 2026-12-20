// Shared server-side types.
export type Status = 'queued' | 'fetching' | 'downloading' | 'merging' | 'paused' | 'completed' | 'failed';
/** mp4 = H.264 only (plays everywhere, up to 1080p); mp4best = best resolution in an MP4 file (may be VP9/AV1 above 1080p). */
export type Format = 'mp4' | 'mp4best' | 'webm' | '3gp' | 'mp3' | 'm4a';

/** 3GP: small phone-sized video. The picture is always one of these three frames (res = the label number below). */
export const GP_SIZES = [
  { res: 144, label: '144p', w: 176, h: 144, fps: 15, vk: 100, ak: 32 },   // QCIF: the oldest phones
  { res: 240, label: '240p', w: 320, h: 240, fps: 15, vk: 250, ak: 32 },   // QVGA: what most keypad phones play (the default)
  { res: 480, label: 'VGA', w: 640, h: 480, fps: 24, vk: 800, ak: 96 },
] as const;
/** The 3GP size for a wish: the largest at or below it (or the smallest when all are bigger); no wish = 240p. */
export function gpSize(res: number | null | undefined): (typeof GP_SIZES)[number] {
  if (!res) return GP_SIZES[1];
  return [...GP_SIZES].reverse().find((s) => s.res <= res) ?? GP_SIZES[0];
}
/** Estimated file size of a 3GP video (bytes). */
export const gpEstimate = (duration: number | null, res: number): number | null => {
  const s = gpSize(res);
  return duration ? Math.round(duration * (s.vk + s.ak) * 125) : null;
};
export const isAudio = (f: Format): boolean => f === 'mp3' || f === 'm4a';

export interface Job {
  /** Queued before the quality list was known: matched when the download starts. */
  pending?: boolean;
  id: string;
  ownerId: string;             // anonymous per-browser client id; never sent to the client
  url: string;
  videoId: string;
  title: string;
  channel: string;
  thumbnail: string;
  duration: number | null;
  format: Format;
  res: number | null;          // quality the user chose: label number = SHORT side of the frame (1080 for 1080p, also for vertical 1080x1920). null = best up to 1080p
  hfr: boolean;                // high frame rate variant (more than 30 fps)
  hdr: boolean;                // HDR variant
  maxW: number | null;         // real pixel limits of the chosen quality (null = unknown, e.g. playlists)
  maxH: number | null;
  kbps: number | null;         // MP3 bitrate; null = original
  qualityLabel: string;
  status: Status;
  phase: 'download' | 'merge' | null;
  progress: number;            // 0..100
  speed: number | null;        // bytes/s
  eta: number | null;          // seconds
  downloaded: number;
  total: number | null;
  estSize: number | null;
  error: string | null;
  attempts: number;
  retryAt: number | null;
  fileName: string | null;
  fileSize: number | null;
  fileAvailable: boolean;
  /** Absolute path of the copy in the user's Downloads folder (desktop app only; never sent to the browser). */
  savedPath: string | null;
  /** Copy the finished file into the Downloads folder automatically (default true). */
  autoSave: boolean;
  /** Queued before the quality list was known: how to match the request once it is ("wish" = the toolbar button, "quality" = a resolution picked in a dropdown). */
  fit?: 'wish' | 'quality' | null;
  createdAt: number;
  completedAt: number | null;
}

export interface Quality {
  /** Exact [width, height] of the stream behind each video format. */
  dims?: Record<'mp4' | 'mp4best' | 'webm', [number | null, number | null]>;
  key: string;                 // "1080", "1080-hfr", "2160-hfr-hdr": the one id used by UI, API and jobs
  res: number;                 // label number = short side ("1080" for 1080p, vertical or not)
  hfr: boolean;
  hdr: boolean;
  fps: number | null;
  label: string;               // "1080p", "1080p60", "2160p60 HDR"
  badge: string | null;        // "8K" | "4K" | "2K" | null
  maxW: number | null;         // largest real pixel size in this quality (used in the yt-dlp filter)
  maxH: number | null;
  has: { avc: boolean; webm: boolean };   // which MP4 (H.264) / WebM choices exist for it
  sizes: { mp4: number | null; mp4best: number | null; webm: number | null };   // estimates
}

export interface VideoInfo {
  type: 'video';
  url: string;
  videoId: string;
  title: string;
  channel: string;
  duration: number | null;
  uploadDate: string | null;   // YYYYMMDD
  viewCount: number | null;
  thumbnail: string;
  detailed: boolean;           // true once the real format list was read (false for the instant oEmbed card)
  limited: boolean;            // true when yt-dlp probably returned only a few low formats (e.g. solver failure)
  qualities: Quality[];
  audio: { m4a: number | null; available: boolean };   // MP3 size is duration x bitrate (computed where needed)
  defaultKey: string | null;
}

export interface PlaylistEntry { id: string; title: string; duration: number | null }
export interface PlaylistInfo {
  type: 'playlist';
  url: string;
  listId: string;
  title: string;
  channel: string;
  count: number;               // videos that will be downloaded (capped)
  total: number;               // videos in the playlist
  thumbnail: string;
  entries: PlaylistEntry[];
}
