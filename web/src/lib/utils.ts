export const cn = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  if (n < 1024) return `${Math.round(n)} B`;
  const u = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}
/** Sizes before the download starts are estimates: always shown with a leading ≈. */
export const formatApprox = (n: number | null | undefined): string => (n === null || n === undefined || !Number.isFinite(n) ? '' : `≈ ${formatBytes(n)}`);
export const formatSpeed = (n: number | null) => (n ? `${formatBytes(n)}/s` : '');

export function formatDuration(s: number | null | undefined): string {
  if (s === null || s === undefined) return '';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}
export const formatEta = (s: number | null | undefined) => (s === null || s === undefined || !Number.isFinite(s) ? '' : formatDuration(s));

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']);
/** Quick client-side check (the server does the strict validation). */
export function looksLikeYouTube(raw: string): boolean {
  const s = raw.trim();
  if (!s || s.length > 2048 || /\s/.test(s)) return false;
  try { return HOSTS.has(new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s).hostname.toLowerCase()); } catch { return false; }
}
