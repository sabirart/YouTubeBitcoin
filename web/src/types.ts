export type Status = 'queued' | 'fetching' | 'downloading' | 'merging' | 'paused' | 'completed' | 'failed';
/** mp4 = H.264 (up to 1080p, plays everywhere); mp4best = best resolution in an MP4 file (VP9/AV1 above 1080p). */
export type Format = 'mp4' | 'mp4best' | 'webm' | '3gp' | 'mp3' | 'm4a';

export interface Job {
  id: string; url: string; videoId: string; title: string; channel: string; thumbnail: string;
  duration: number | null; format: Format; res: number | null; hfr: boolean; hdr: boolean; kbps: number | null; qualityLabel: string;
  status: Status; phase: 'download' | 'merge' | null;
  progress: number; speed: number | null; eta: number | null; downloaded: number; total: number | null;
  estSize: number | null; error: string | null; attempts: number; retryAt: number | null;
  fileName: string | null; fileSize: number | null; fileAvailable: boolean;
  /** A copy of the finished file is in this computer's Downloads folder (desktop app). */
  saved: boolean;
  createdAt: number; completedAt: number | null;
}

export interface Quality {
  key: string;                 // "1080", "1080-hfr", "2160-hfr-hdr": what the dropdown, the prefs and the API use
  res: number;                 // label number = short side (1080 for 1080p, also for vertical videos)
  hfr: boolean; hdr: boolean;
  label: string;               // "1080p", "1080p60", "2160p60 HDR"
  badge: string | null;        // "8K" | "4K" | "2K"
  has: { avc: boolean; webm: boolean };
  sizes: { mp4: number | null; mp4best: number | null; webm: number | null };   // estimates
}

export interface VideoInfo {
  type: 'video'; url: string; videoId: string; title: string; channel: string;
  duration: number | null; uploadDate: string | null; viewCount: number | null; thumbnail: string;
  detailed: boolean; limited: boolean;
  qualities: Quality[]; audio: { m4a: number | null; available: boolean }; defaultKey: string | null;
}

/** quality is a quality key ("1080", "1080-hfr"); kbps is the MP3 bitrate. */
export interface Prefs { format: Format; quality: string; kbps: number }

export interface PlaylistInfo {
  type: 'playlist'; url: string; listId: string; title: string; channel: string;
  count: number; total: number; thumbnail: string; entries: Array<{ id: string; title: string; duration: number | null }>;
}
export type Result = VideoInfo | PlaylistInfo;
