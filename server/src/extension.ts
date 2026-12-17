import fs from 'node:fs';
import path from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { config } from './config.js';

const cache = new Map<string, Buffer>();

/** Public address of this site, e.g. https://youtubebitcoin.onrender.com (no trailing slash). */
export function publicOrigin(headers: Record<string, string | string[] | undefined>, protocol: string): string | null {
  const fixed = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, '');
  if (/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(fixed)) return fixed;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim();
  const host = first(headers['x-forwarded-host']) || first(headers.host);
  const proto = first(headers['x-forwarded-proto']) || protocol;
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host) || !/^https?$/.test(proto)) return null;
  return `${proto}://${host}`;
}

/** The extension zip with its server address, permissions and page matches pointed at `origin` instead of localhost. */
export function hostedExtensionZip(origin: string): Buffer {
  const hit = cache.get(origin);
  if (hit) return hit;
  const files = unzipSync(new Uint8Array(fs.readFileSync(path.join(config.assetsDir, 'YouTubeBitcoin-Extension.zip'))));
  const out: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(files)) {
    if (name.endsWith('/')) continue;
    let bytes = data;
    if (name.endsWith('/manifest.json')) {
      const m = JSON.parse(strFromU8(data));
      m.host_permissions = [`${origin}/*`];
      m.permissions = [...new Set([...(m.permissions ?? []), 'downloads'])];
      for (const cs of m.content_scripts ?? []) {
        if ((cs.js ?? []).includes('content/app-sync.js')) cs.matches = [`${origin}/*`];
      }
      bytes = strToU8(JSON.stringify(m, null, 2) + '\n');
    } else if (name.endsWith('/lib/enqueue.js')) {
      const t = strFromU8(data).replace("export const API_BASE = 'http://localhost:3001';", `export const API_BASE = '${origin}';`);
      if (!t.includes(origin)) throw new Error('extension template changed: API_BASE not found');
      bytes = strToU8(t);
    } else if (name.endsWith('/background.js')) {
      let t = strFromU8(data);
      t = t.replace(/const APP_ORIGINS = new Set\(\[[^\]]*\]\);/, `const APP_ORIGINS = new Set(['${origin}']);`);
      t = t.split('http://localhost:3001').join(origin);
      if (!t.includes(`new Set(['${origin}'])`)) throw new Error('extension template changed: APP_ORIGINS not found');
      bytes = strToU8(t);
    }
    out[name] = bytes;
  }
  const buf = Buffer.from(zipSync(out, { level: 6 }));
  cache.set(origin, buf);
  return buf;
}
