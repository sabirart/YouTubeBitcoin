import { reportBot } from './bot';
import { apiBase } from './local';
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

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(apiBase + '/api' + path, { ...init, headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), 'X-Client-Id': clientId() } });
  } catch {
    throw new Error('Can’t reach the server.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) reportBot((data as { error?: string }).error || '');
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error || 'Request failed.'), { status: res.status });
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
  clearFinished: () => req('/downloads/clear-finished', { method: 'POST', body: '{}' }),
};

export const fileUrl = (id: string) => `${apiBase}/api/files/${id}?cid=${clientId()}`;
export const extensionUrl = '/api/extension/download';
export const eventsUrl = () => `${apiBase}/api/events?cid=${clientId()}`;
