import { create } from 'zustand';
import { api, fileUrl, setApiBase } from './lib/api';
import { appBlockedByBrowser, findApp } from './lib/localApp';
import { looksLikeYouTube } from './lib/utils';
import { isAudio, isKey, pickQuality, qualitiesFor, resolveFormat, wantFor } from './lib/quality';
import type { Format, Job, Prefs, Result } from './types';

export type Theme = 'dark' | 'light';
export type ToastKind = 'success' | 'error' | 'info';
export interface Toast { id: number; kind: ToastKind; message: string }

const readLS = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const writeLS = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const delLS = (k: string) => { try { localStorage.removeItem(k); } catch { /* private mode */ } };

const DEFAULT_PREFS: Prefs = { format: 'mp4', quality: '1080', kbps: 192 };
const FORMATS = new Set<Format>(['mp4', 'mp4best', 'webm', '3gp', 'mp3', 'm4a']);

function loadPrefs(): { prefs: Prefs; remember: boolean } {
  if (readLS('YouTubeDownloader.remember') !== '1') return { prefs: DEFAULT_PREFS, remember: false };
  try {
    const p = JSON.parse(readLS('YouTubeDownloader.prefs') ?? '{}');
    if (FORMATS.has(p.format)) {
      // Older versions saved a plain number ("height": 1080); it is the same label number as the quality key.
      const quality = isKey(p.quality) ? p.quality : Number.isFinite(p.height) && p.height >= 100 && p.height <= 4400 ? String(Math.round(p.height)) : DEFAULT_PREFS.quality;
      const kbps = [128, 160, 192, 256, 320].includes(p.kbps) ? p.kbps : DEFAULT_PREFS.kbps;
      return { prefs: { format: p.format, quality, kbps }, remember: true };
    }
  } catch { /* fall through */ }
  return { prefs: DEFAULT_PREFS, remember: true };
}

/** Starts a normal browser download of `href` (streamed by the browser, nothing is held in memory). */
export function clickLink(href: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.rel = 'noopener';
  a.download = ''; // the server's Content-Disposition header supplies the file name
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 60_000);
}

/**
 * Saves a finished file. When the server runs on the visitor's own computer it copies the file into the Downloads
 * folder (no browser download, so download managers such as IDM never get involved). On a hosted server that is
 * turned off (409) and the browser downloads the file normally. `again` is true only for "Save file again".
 */
async function saveToDisk(job: Job, again = false): Promise<void> {
  try {
    const r = await api.saveToFolder(job.id, again);
    useStore.getState().toast('success', `Saved to ${r.folder}`);
  } catch (e) {
    const st = (e as { status?: number }).status;
    if (st === 409) { clickLink(fileUrl(job.id)); return; }
    useStore.getState().toast('error', st === 404 ? 'File expired. Download it again.' : (e as Error).message || 'Couldn’t save the file.');
  }
}

/** True inside the YouTubeBitcoin desktop app (it sets this in its user agent). */
export const IS_DESKTOP = navigator.userAgent.includes('YouTubeBitcoinDesktop');
/** The page is served from this computer (start.bat or the desktop app), so no separate app is needed. */
export const IS_LOCAL_PAGE = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
let appPromptShown = false;

let toastId = 0;
// Recently loaded format lists: pasting the same link again is instant.
const recent = new Map<string, { at: number; info: Result }>();
let analyzeSeq = 0;
let aborter: AbortController | null = null;
const saved = new Set<string>(); // jobs already handed to the browser
// Jobs started from this tab that still have to be saved when they finish. Kept in sessionStorage so a refresh or a
// dropped live connection (which replaces the job list with a snapshot) cannot make a finished file get skipped.
const PENDING_KEY = 'YouTubeDownloader.autosave';
const pending = new Set<string>((() => { try { return JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? '[]') as string[]; } catch { return []; } })());
const persistPending = () => { try { sessionStorage.setItem(PENDING_KEY, JSON.stringify([...pending].slice(-300))); } catch { /* private mode */ } };
function autoSave(j: Job): void {
  if (j.status === 'completed' && j.fileAvailable && pending.has(j.id) && !saved.has(j.id)) {
    saved.add(j.id); pending.delete(j.id); persistPending(); void saveToDisk(j);
  }
}

interface State {
  theme: Theme;
  toggleTheme: () => void;

  prefs: Prefs;
  remember: boolean;
  setPrefs: (p: Partial<Prefs>) => void;
  setRemember: (v: boolean) => void;

  url: string;
  setUrl: (u: string) => void;
  analyzing: boolean;
  result: Result | null;
  /** State of the real format list of the current video: idle (none / playlist), loading, ready or error (retry). */
  formats: 'idle' | 'loading' | 'ready' | 'error';
  formatsError: string | null;
  appBase: string; // desktop app's address while this page is using it, '' otherwise
  appBlocked: boolean; // the browser's "local network access" permission for this site is set to Block
  appPrompt: 'install' | 'open' | null;
  setAppPrompt: (mode: 'install' | 'open' | null) => void;
  connectApp: () => Promise<boolean>;
  loadFormats: (refresh?: boolean) => Promise<void>;
  retryFormats: () => Promise<void>;
  analyze: (raw: string) => Promise<void>;
  reset: () => void;
  starting: boolean;
  start: () => Promise<void>;

  page: 'home' | 'about';
  setPage: (page: 'home' | 'about') => void;
  /** The "Add URL" overlay (link box, formats, preview, Download) is open. */
  addOpen: boolean;
  setAddOpen: (open: boolean) => void;
  jobs: Job[];
  applySnapshot: (jobs: Job[]) => void;
  upsertJob: (j: Job) => void;
  dropJob: (id: string) => void;
  cancel: (id: string) => Promise<void>;
  pauseAll: () => Promise<void>;
  resumeAll: () => Promise<void>;
  clearAll: () => Promise<void>;
  convertMp3: (id: string) => Promise<void>;
  save: (id: string) => void;
  play: (id: string) => Promise<void>;
  reveal: (id: string) => Promise<void>;
  retry: (id: string) => Promise<void>;
  redownload: (id: string) => Promise<void>;

  toasts: Toast[];
  toast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: number) => void;
}

export const useStore = create<State>((set, get) => {
  const init = loadPrefs();
  window.desktopApp?.setTheme(readLS('YouTubeDownloader.theme') === 'light' ? 'light' : 'dark');
  return {
    theme: readLS('YouTubeDownloader.theme') === 'light' ? 'light' : 'dark',
    toggleTheme: () => {
      const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      writeLS('YouTubeDownloader.theme', next);
      window.desktopApp?.setTheme(next); // desktop app: colour the window's top bar
      set({ theme: next });
    },

    prefs: init.prefs,
    remember: init.remember,
    setPrefs: (p) => {
      const prefs = { ...get().prefs, ...p };
      set({ prefs });
      if (get().remember) writeLS('YouTubeDownloader.prefs', JSON.stringify(prefs));
    },
    setRemember: (remember) => {
      set({ remember });
      if (remember) { writeLS('YouTubeDownloader.remember', '1'); writeLS('YouTubeDownloader.prefs', JSON.stringify(get().prefs)); }
      else { delLS('YouTubeDownloader.remember'); delLS('YouTubeDownloader.prefs'); }
    },

    url: '', setUrl: (url) => set({ url }),
    analyzing: false, result: null, formats: 'idle', formatsError: null,
    appBase: '',
    appBlocked: false,
    appPrompt: null,
    setAppPrompt: (mode) => set({ appPrompt: mode }),
    connectApp: async () => {
      // Only a public website can use a separately installed app; the app itself and a local server already are the app.
      if (IS_DESKTOP || IS_LOCAL_PAGE) return false;
      const found = await findApp();
      if (get().appBlocked !== appBlockedByBrowser()) set({ appBlocked: appBlockedByBrowser() });
      if (found) {
        writeLS('YouTubeBitcoin.appInstalled', '1');
        if (get().appBase !== found) { setApiBase(found); set({ appBase: found, jobs: [] }); }
        return true;
      }
      if (get().appBase) { setApiBase(''); set({ appBase: '', jobs: [] }); } // the app was closed: back to the website's server
      return false;
    },
    analyze: async (raw) => {
      const url = raw.trim();
      aborter?.abort();
      if (!url) { analyzeSeq++; set({ analyzing: false, result: null, formats: 'idle', formatsError: null }); return; }
      if (!looksLikeYouTube(url)) {
        analyzeSeq++;
        set({ analyzing: false, result: null, formats: 'idle', formatsError: null });
        get().toast('error', 'Invalid YouTube link.');
        return;
      }
      const seq = ++analyzeSeq;
      aborter = new AbortController();
      set({ analyzing: true, result: null, formats: 'idle', formatsError: null });
      // Use the desktop app when it is running; otherwise offer it once per visit (install, or "open it" if it was installed before).
      if (!(await get().connectApp()) && !IS_DESKTOP && !IS_LOCAL_PAGE && !appPromptShown) {
        appPromptShown = true;
        set({ appPrompt: readLS('YouTubeBitcoin.appInstalled') ? 'open' : 'install' });
      }
      if (seq !== analyzeSeq) return;
      const hit = recent.get(url);
      if (hit && Date.now() - hit.at < 5 * 60_000) { set({ result: hit.info, analyzing: false, formats: 'ready' }); return; }
      try {
        const result = await api.info(url, aborter.signal);
        if (seq !== analyzeSeq) return;
        if (result.type === 'video' && !result.detailed) {
          // The card is already usable (title, thumbnail). The real qualities load next; until then nothing is promised.
          set({ result, analyzing: false, formats: 'loading', formatsError: null });
          void get().loadFormats();
        } else {
          set({ result, analyzing: false, formats: result.type === 'video' ? 'ready' : 'idle', formatsError: null });
        }
      } catch (e) {
        if (seq === analyzeSeq) { set({ analyzing: false }); get().toast('error', (e as Error).message); }
      }
    },
    loadFormats: async (refresh = false) => {
      const cur = get().result;
      if (!cur || cur.type !== 'video') return;
      const seq = analyzeSeq;
      const link = get().url.trim();
      if (refresh) recent.delete(link);
      set({ formats: 'loading', formatsError: null });
      try {
        const full = await api.formats(cur.url, aborter?.signal, refresh);
        if (link && !(full.type === 'video' && full.limited)) recent.set(link, { at: Date.now(), info: full });
        if (seq === analyzeSeq) set({ result: full, formats: 'ready', formatsError: null });
      } catch (e) {
        if (seq !== analyzeSeq) return;
        if ((e as { status?: number }).status === 422) {
          // Definitive problems (private, age-restricted, region-blocked...) clear the card.
          set({ result: null, formats: 'idle', formatsError: null });
          get().toast('error', (e as Error).message);
        } else {
          // Temporary problem: say so next to the dropdown and keep Download blocked until a retry works.
          set({ formats: 'error', formatsError: (e as Error).message || 'Couldn’t load the available qualities.' });
        }
      }
    },
    retryFormats: () => get().loadFormats(true),
    reset: () => { analyzeSeq++; aborter?.abort(); set({ url: '', result: null, analyzing: false, formats: 'idle', formatsError: null }); },

    starting: false,
    start: async () => {
      const { result, prefs, formats } = get();
      if (!result || get().starting) return;
      const format = result.type === 'video' ? resolveFormat(result, prefs.format) : prefs.format;
      const audio = isAudio(format);

      // Send the quality that is shown in the dropdown (never a stale saved number).
      let choice: { res: number | null; hfr?: boolean; hdr?: boolean; kbps?: number | null };
      if (audio) {
        choice = { res: null, kbps: format === 'mp3' ? prefs.kbps : null };
      } else if (result.type === 'video') {
        if (formats === 'error') return;
        // Still loading: send the chosen resolution; the server matches it exactly before downloading.
        const q = formats === 'ready' ? pickQuality(qualitiesFor(result, format), wantFor(format, prefs.quality)) : wantFor(format, prefs.quality);
        if (!q) return;
        choice = { res: q.res, hfr: q.hfr, hdr: q.hdr };
      } else {
        choice = { res: wantFor(format, prefs.quality).res }; // playlist: "up to" this resolution for every video
      }

      set({ starting: true });
      try {
        const { jobs, duplicates } = await api.start(result.url, format, choice);
        jobs.forEach((j) => { if (j.status !== 'completed') { pending.add(j.id); } });
        persistPending();
        jobs.forEach((j) => get().upsertJob(j));
        if (duplicates > 0 && duplicates === jobs.length) {
          // Nothing new was queued: keep the card and say so.
          get().toast('info', jobs.length > 1 ? 'Those videos are already downloading.' : 'Already downloading.');
        } else {
          get().reset(); // ready for the next link
          const fresh = jobs.length - duplicates;
          get().toast('info', duplicates > 0 ? `${fresh} started, ${duplicates} already downloading.` : jobs.length > 1 ? `${jobs.length} downloads started.` : 'Download started.');
        }
      } catch (e) {
        get().toast('error', (e as Error).message);
      } finally {
        set({ starting: false });
      }
    },

    page: location.hash === '#about' ? 'about' : 'home',
    setPage: (page) => {
      try { history.pushState(null, '', page === 'about' ? '#about' : location.pathname + location.search); } catch { /* ignore */ }
      window.scrollTo({ top: 0 });
      set({ page });
    },
    addOpen: false,
    setAddOpen: (addOpen) => set({ addOpen }),
    jobs: [],
    applySnapshot: (jobs) => {
      jobs.forEach((j) => { if (j.status === 'completed' && !pending.has(j.id)) saved.add(j.id); }); // don't re-save old files on reload
      jobs.forEach(autoSave); // a job of this tab that finished while the live connection was down
      set({ jobs: [...jobs].sort((a, b) => b.createdAt - a.createdAt) });
    },
    upsertJob: (j) => {
      const prev = get().jobs.find((x) => x.id === j.id);
      autoSave(j);
      if (prev && prev.status !== 'failed' && j.status === 'failed') get().toast('error', j.error ?? 'Download failed.');
      set((s) => ({ jobs: prev ? s.jobs.map((x) => (x.id === j.id ? j : x)) : [j, ...s.jobs] }));
    },
    dropJob: (id) => set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) })),
    cancel: async (id) => {
      const prev = get().jobs;
      get().dropJob(id);
      try { await api.remove(id); } catch (e) { set({ jobs: prev }); get().toast('error', (e as Error).message); }
    },
    pauseAll: async () => { try { await api.pauseAll(); } catch (e) { get().toast('error', (e as Error).message); } },
    resumeAll: async () => { try { await api.resumeAll(); } catch (e) { get().toast('error', (e as Error).message); } },
    clearAll: async () => {
      const prev = get().jobs;
      set({ jobs: [] });
      try { await api.clearAll(); } catch (e) { set({ jobs: prev }); get().toast('error', (e as Error).message); }
    },
    convertMp3: async (id) => {
      get().toast('info', 'Converting to MP3…');
      try { const r = await api.convertMp3(id); get().toast('success', `Saved ${r.name}`); }
      catch (e) { get().toast('error', (e as Error).message); }
    },
    save: (id) => { const j = get().jobs.find((x) => x.id === id); if (j) void saveToDisk(j, true); },
    play: async (id) => { try { await api.play(id); } catch (e) { get().toast('error', (e as Error).message); } },
    reveal: async (id) => { try { await api.reveal(id); } catch (e) { get().toast('error', (e as Error).message); } },
    retry: async (id) => {
      try { const { job } = await api.retry(id); get().upsertJob(job); }
      catch (e) { get().toast('error', (e as Error).message); }
    },
    redownload: async (id) => {
      try { const { job } = await api.redownload(id); get().upsertJob(job); }
      catch (e) { get().toast('error', (e as Error).message); }
    },

    toasts: [],
    toast: (kind, message) => {
      const id = ++toastId;
      set({ toasts: [{ id, kind, message }] }); // one at a time: a new toast replaces the current one
      window.setTimeout(() => get().dismissToast(id), 2000);
    },
    dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  };
});
