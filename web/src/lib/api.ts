import type { Format, Job, Result, VideoInfo } from '../types';

/** Anonymous id for this browser. Keeps each visitor's downloads private. */
export function clientId(): string {
  try {
    let id = localStorage.getItem('YouTubeDownloader.cid');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('YouTubeDownloader.cid', id); }
    return id;
  } catch {
    return (window as unknown as { __cid?: string }).__cid ??= crypto.randomUUID();
  }
}

let base = ''; // '' = this website's own server; set to the desktop app's address when it is running
export const setApiBase = (b: string): void => { base = b; };

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(base + '/api' + path, { ...init, headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), 'X-Client-Id': clientId() } });
  } catch {
    throw new Error('Can’t reach the server.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error || 'Request failed.'), { status: res.status, code: (data as { code?: string }).code });
  return data as T;
}

export const api = {
  info: (url: string, signal?: AbortSignal) => req<Result>('/info', { method: 'POST', body: JSON.stringify({ url }), signal }),
  /** refresh = skip the server's cache (the Retry button). */
  formats: (url: string, signal?: AbortSignal, refresh = false) =>
    req<VideoInfo>('/formats', { method: 'POST', body: JSON.stringify({ url, refresh }), signal }),
  start: (url: string, format: Format, choice: { res: number | null; hfr?: boolean; hdr?: boolean; kbps?: number | null }) =>
    req<{ jobs: Job[]; duplicates: number }>('/downloads', { method: 'POST', body: JSON.stringify({ url, format, ...choice }) }),
  remove: (id: string) => req(`/downloads/${id}`, { method: 'DELETE' }),
  pauseAll: () => req('/downloads/pause', { method: 'POST', body: '{}' }),
  resumeAll: () => req('/downloads/resume', { method: 'POST', body: '{}' }),
  saveToFolder: (id: string, again = false) => req<{ ok: true; name: string; folder: string }>(`/files/${id}/save`, { method: 'POST', body: JSON.stringify({ again }) }),
  saveExtension: () => req<{ ok: true; name: string; folder: string }>('/extension/save', { method: 'POST', body: '{}' }),
  /** Removes every download in the queue (finished, failed, stopped, resumed, waiting or running). */
  clearAll: () => req('/downloads/clear-all', { method: 'POST', body: '{}' }),
  /** Makes an MP3 copy of a finished video file, next to the video. */
  convertMp3: (id: string) => req<{ ok: true; name: string; folder: string }>(`/downloads/${id}/convert-mp3`, { method: 'POST', body: '{}' }),
  /** Plays the finished file in the computer's default player. */
  play: (id: string) => req(`/downloads/${id}/play`, { method: 'POST', body: '{}' }),
  /** Opens the file's folder with the file selected. */
  reveal: (id: string) => req(`/downloads/${id}/reveal`, { method: 'POST', body: '{}' }),
  /** Continues a failed download where it stopped (or starts it again when nothing was downloaded). */
  retry: (id: string) => req<{ job: Job }>(`/downloads/${id}/retry`, { method: 'POST', body: '{}' }),
  /** The file was deleted from the computer: download it again. */
  redownload: (id: string) => req<{ job: Job }>(`/downloads/${id}/redownload`, { method: 'POST', body: '{}' }),
};

/** The small thumbnail saved by the app on this computer (works with no internet), or null when there is no local app to ask. */
export const thumbUrl = (videoId: string): string | null =>
  base !== '' || ['localhost', '127.0.0.1'].includes(location.hostname) ? `${base}/api/thumbs/${videoId}?cid=${clientId()}` : null;
export const fileUrl = (id: string) => `${base}/api/files/${id}?cid=${clientId()}`;
export const extensionUrl = '/api/extension/download';
export const eventsUrl = () => `${base}/api/events?cid=${clientId()}`;
