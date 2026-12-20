/** Finds the YouTubeBitcoin desktop app running on this computer (it answers on 127.0.0.1, ports 3001 to 3005). */
const PORTS = [3001, 3002, 3003, 3004, 3005];

async function probe(port: number): Promise<string> {
  const base = `http://127.0.0.1:${port}`;
  const res = await fetch(`${base}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
  const data = (await res.json()) as { app?: string };
  if (data.app !== 'YouTubeBitcoin-Desktop') throw new Error('not the app');
  return base;
}

/**
 * A page on the internet (https) may only reach a program on this computer when the browser allows it:
 *  - Chrome and Edge (recent versions) ask once for "Local network access" ("Apps on device") and remember the answer;
 *  - Firefox and other browsers are adding the same kind of permission or switch on tracking-protection rules that block it;
 *  - Safari does not allow an https page to call http://127.0.0.1 at all.
 * A refused or ignored question looks exactly like "the app is not running" to a web page (the browser hides the
 * difference on purpose), so the one case that CAN be recognised (the permission is set to Block) is reported here, and
 * the dialog explains the rest in words.
 */
async function permissionDenied(): Promise<boolean> {
  // Permission names used by the browsers that have the feature; unknown names throw and are skipped.
  for (const name of ['local-network-access', 'loopback-network', 'local-network']) {
    try {
      const status = await navigator.permissions.query({ name: name as PermissionName });
      if (status.state === 'denied') return true;
    } catch { /* this browser has no such permission */ }
  }
  return false;
}

let inflight: Promise<string | null> | null = null;
let blocked = false;

/** True when the last search failed and the browser's "local network access" permission for this site is set to Block. */
export const appBlockedByBrowser = (): boolean => blocked;

/** Base address of the running desktop app, or null. Cheap when nothing is listening (connections are refused at once). */
export function findApp(): Promise<string | null> {
  inflight ??= Promise.any(PORTS.map(probe))
    .then(async (base) => { blocked = false; return base; })
    .catch(async () => { blocked = await permissionDenied(); return null; })
    .finally(() => { inflight = null; });
  return inflight;
}
