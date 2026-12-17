// Strict URL validation (YouTube allowlist) and input sanitising.
export class HttpError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtu.be']);
const ID_RE = /^[\w-]{11}$/;
const LIST_RE = /^[\w-]{10,64}$/;

export type Parsed =
  | { kind: 'video'; id: string; url: string; listId?: string }
  | { kind: 'playlist'; id: string; url: string };

/** Returns a canonical URL for a valid YouTube video/shorts/playlist link, else null. */
export function parseYouTubeUrl(raw: unknown): Parsed | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > 2048) return null;
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;

  const list = u.searchParams.get('list');
  const listId = list && LIST_RE.test(list) ? list : undefined;
  const playlist = (id: string): Parsed => ({ kind: 'playlist', id, url: `https://www.youtube.com/playlist?list=${id}` });
  let id: string | null = null;

  if (host.endsWith('youtu.be')) {
    id = u.pathname.split('/')[1] || null;
  } else {
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'watch') {
      id = u.searchParams.get('v');
      if (!id && listId) return playlist(listId);
    } else if (['shorts', 'live', 'embed', 'v'].includes(parts[0])) {
      id = parts[1] ?? null;
    } else if (parts[0] === 'playlist' && listId) {
      return playlist(listId);
    }
  }
  if (id && ID_RE.test(id)) return { kind: 'video', id, url: `https://www.youtube.com/watch?v=${id}`, listId };
  return null;
}

/** Makes a string safe to use as a file name on Windows/macOS/Linux. */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 150)
    .trim();
  return cleaned || 'video';
}

/** Trim and cap free text coming from the client. */
export function sanitizeText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Only accept thumbnails served from YouTube/Google image hosts. */
export function safeThumbnail(v: unknown, videoId: string): string {
  const fallback = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  if (typeof v !== 'string') return fallback;
  try {
    const u = new URL(v);
    const ok = u.protocol === 'https:' && /(^|\.)(ytimg\.com|ggpht\.com|googleusercontent\.com)$/.test(u.hostname);
    return ok ? u.toString() : fallback;
  } catch { return fallback; }
}
