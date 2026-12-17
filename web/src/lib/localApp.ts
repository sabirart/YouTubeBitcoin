/** Finds the YouTubeBitcoin desktop app running on this computer (it answers on 127.0.0.1, ports 3001 to 3005). */
const PORTS = [3001, 3002, 3003, 3004, 3005];

async function probe(port: number): Promise<string> {
  const base = `http://127.0.0.1:${port}`;
  const res = await fetch(`${base}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
  const data = (await res.json()) as { app?: string };
  if (data.app !== 'YouTubeBitcoin-Desktop') throw new Error('not the app');
  return base;
}

let inflight: Promise<string | null> | null = null;

/** Base address of the running desktop app, or null. Cheap when nothing is listening (connections are refused at once). */
export function findApp(): Promise<string | null> {
  inflight ??= Promise.any(PORTS.map(probe))
    .catch(() => null)
    .finally(() => { inflight = null; });
  return inflight;
}
