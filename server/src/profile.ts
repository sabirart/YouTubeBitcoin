// Hardware-adaptive defaults. Pure functions (no side effects) so they can be unit tested with made-up machines.
import os from 'node:os';

const GIB = 2 ** 30;

/**
 * RAM in whole "marketing" gigabytes. A PC sold as 8 GB reports about 7.4-7.9 GiB because some memory is reserved for
 * the graphics chip and firmware, so the reported size is rounded to the nearest whole number before it is compared:
 * an "8 GB" PC counts as 8 GB, a "4 GB" PC as 4 GB.
 */
export function ramClassGb(totalBytes: number): number {
  return Math.max(0, Math.round(totalBytes / GIB));
}

/** Memory this process may really use: the machine's RAM, or the container limit when a smaller one is set (hosting). */
export function usableMemoryBytes(): number {
  const total = os.totalmem();
  try {
    const limit = (process as unknown as { constrainedMemory?: () => number }).constrainedMemory?.() ?? 0;
    if (limit > 0 && limit < total) return limit;
  } catch { /* older Node: no container limit available */ }
  return total;
}

/** How many yt-dlp lookups may run at the same time for ONE video: 1 under 4 GB, 2 under 8 GB, 3 from 8 GB up. */
export function pickInfoParallel(totalBytes: number): number {
  const gb = ramClassGb(totalBytes);
  return gb < 4 ? 1 : gb < 8 ? 2 : 3;
}

export interface DownloadProfile { maxConcurrent: number; fragments: number; weak: boolean }

/**
 * Parallel downloads x parallel fragments per download. Strong PCs keep the original 3 x 8; weaker PCs (under 8 GB RAM
 * or fewer than 4 CPU threads) use 2 x 4, which needs far less memory, sockets and CPU for almost the same speed
 * (one connection is rarely the limit on a home internet line).
 */
export function pickDownloadProfile(totalBytes: number, cpus: number): DownloadProfile {
  const weak = ramClassGb(totalBytes) < 8 || cpus < 4;
  return weak ? { maxConcurrent: 2, fragments: 4, weak } : { maxConcurrent: 3, fragments: 8, weak };
}

export const cpuCount = (): number => (typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length) || 1;
