/** Lets the hosted website send its work to the desktop app on the visitor's own PC. */
import { INSTALLER_URL } from './bot';

const LOCAL = 'http://127.0.0.1:47813';
const KEY = 'YouTubeDownloader.useApp';
export let apiBase = '';
export let appState: 'off' | 'on' | 'missing' = 'off';
export const supported = !!INSTALLER_URL && /Windows/.test(navigator.userAgent);

async function probe(ms: number): Promise<boolean> {
  try {
    const init = { signal: AbortSignal.timeout(ms), targetAddressSpace: 'loopback' } as RequestInit;
    return (await (await fetch(LOCAL + '/api/health', init)).json()).app === 'youtube-downloader';
  } catch { return false; }
}

const wanted = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** Runs before the first render. Never contacts the PC unless the visitor chose to use the app. */
export async function initApp(): Promise<void> {
  if (!supported || !wanted()) return;
  appState = (await probe(3000)) ? 'on' : 'missing';
  if (appState === 'on') apiBase = LOCAL;
}

/** Call from a click: the browser may ask permission, and a closed app is opened. */
export async function connectApp(): Promise<boolean> {
  let found = await probe(30_000);
  if (!found) location.href = 'youtubedownloader://open';
  for (let i = 0; !found && i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    found = await probe(2000);
  }
  if (found) {
    try { localStorage.setItem(KEY, '1'); } catch { return false; }
    location.reload();
  }
  return found;
}

export function disconnectApp(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  location.reload();
}
