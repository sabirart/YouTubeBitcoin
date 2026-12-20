// Free disk space (used by the hosted-server safety checks).
import fs from 'node:fs';

/** Free space in MB of the disk that holds `dir`, or null when the platform cannot tell. */
export async function freeDiskMb(dir: string): Promise<number | null> {
  try {
    const s = await fs.promises.statfs(dir);
    return Math.floor((Number(s.bavail) * Number(s.bsize)) / (1024 * 1024));
  } catch {
    return null;
  }
}
