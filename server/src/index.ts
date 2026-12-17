// YouTubeBitcoin server entry: Fastify API + SSE + static web UI (when built).
import fs from 'node:fs';
import path from 'node:path';
import { hostedExtensionZip, publicOrigin } from './extension.js';
import { spawn } from 'node:child_process';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { config } from './config.js';
import { log } from './log.js';
import { DownloadManager } from './downloads.js';
import { HttpError, parseYouTubeUrl } from './validate.js';
import { YtError, ensureTools, prepareCookies, getPlaylistInfo, getQuickInfo, getVideoInfo, tools, updateYtDlp } from './ytdlp.js';
import { isAudio, type Format } from './types.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FORMATS = new Set<Format>(['mp4', 'mp4best', 'webm', 'mp3', 'm4a']);
const MP3_KBPS = new Set([128, 192, 320]);
const MIME: Record<string, string> = {
  mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', m4a: 'audio/mp4',
  opus: 'audio/ogg', ogg: 'audio/ogg', mov: 'video/quicktime', srt: 'text/plain; charset=utf-8',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
};

async function main() {
  await ensureTools();
  prepareCookies();
  if (!['127.0.0.1', 'localhost', '::1'].includes(process.env.HOST || '127.0.0.1') && !tools.cookies && !config.proxyUrl) {
    log('warn', 'Hosted without YouTube cookies or a proxy: YouTube will probably block downloads from this server (see DEPLOY.md)');
  }
  if (Number(process.versions.node.split('.')[0]) < 20) {
    log('warn', 'Node.js 20 or newer is required for YouTube downloads (yt-dlp needs it). Please update Node.js.');
  }
  if (config.autoUpdate && tools.managed) {
    // Update on startup (only the managed standalone binary can self-update reliably).
    await updateYtDlp().catch((e) => log('warn', 'yt-dlp update failed', { error: String(e) }));
  }

  const dl = new DownloadManager();
  dl.init();

  const app = Fastify({ logger: { level: 'info' }, bodyLimit: 100_000, trustProxy: config.trustProxy });

  // The website (another origin) may talk to the desktop app on this computer. Chrome asks for this header on the
  // CORS preflight before it lets a public https page reach 127.0.0.1 ("Private Network Access").
  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'OPTIONS' && req.headers['access-control-request-private-network'] === 'true') {
      reply.header('Access-Control-Allow-Private-Network', 'true');
    }
  });
  // Other websites must not be able to start downloads or write files here: state-changing calls need an allowed Origin.
  app.addHook('onRequest', async (req) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.url.startsWith('/api/')) return;
    const origin = req.headers.origin;
    if (!origin) return; // not a browser cross-site request (the extension, curl)
    let sameHost = false;
    try { sameHost = new URL(origin).host === req.headers.host; } catch { /* malformed */ }
    if (!sameHost && !config.corsOrigins.includes(origin)) throw new HttpError(403, 'This origin is not allowed.');
  });

  await app.register(cors, { methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], origin: (origin, cb) => cb(null, !origin || config.corsOrigins.includes(origin)) });
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500 && !(err instanceof YtError)) app.log.error(err);
    reply.status(status).send({ error: status < 500 || err instanceof YtError ? err.message : 'Something went wrong on the server.', ...(err instanceof YtError ? { code: err.code } : {}) });
  });

  /* ---------- helpers ---------- */
  const idParam = (req: { params: unknown }): string => {
    const id = (req.params as { id?: string }).id ?? '';
    if (!UUID.test(id)) throw new HttpError(400, 'Invalid id.');
    return id;
  };
  /** Anonymous per-browser client id (header for fetch, query string for SSE and file links). */
  const clientId = (req: { headers: Record<string, unknown>; query: unknown }): string => {
    const h = req.headers['x-client-id'];
    const q = (req.query as { cid?: string } | null)?.cid;
    const id = (typeof h === 'string' ? h : q) ?? '';
    if (!UUID.test(id)) throw new HttpError(400, 'Reload the page.');
    return id;
  };

  /* ---------- info ---------- */
  app.post('/api/info', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req) => {
    const parsed = parseYouTubeUrl((req.body as { url?: unknown } | null)?.url);
    if (!parsed) throw new HttpError(400, 'Invalid YouTube link.');
    if (parsed.kind === 'playlist') return getPlaylistInfo(parsed);
    // Instant card (title, channel, thumbnail); full format list is fetched in the background for /api/formats.
    // Start the slow format lookup alongside the quick one, not after it.
    void getVideoInfo(parsed).catch(() => undefined);
    const quick = await getQuickInfo(parsed);
    return quick;
  });

  /** Available resolutions and sizes (slower; the page loads it after showing the card). */
  app.post('/api/formats', { config: { rateLimit: { max: 40, timeWindow: '1 minute' } } }, async (req) => {
    const parsed = parseYouTubeUrl((req.body as { url?: unknown } | null)?.url);
    if (!parsed || parsed.kind !== 'video') throw new HttpError(400, 'Invalid YouTube link.');
    // `refresh: true` (the Retry button) skips the cache so a short or failed format list is really read again.
    const refresh = (req.body as { refresh?: unknown } | null)?.refresh === true;
    try { return await getVideoInfo(parsed, { refresh }); }
    catch (e) { if (e instanceof YtError && e.retryable) e.statusCode = 503; throw e; }
  });

  /* ---------- downloads ---------- */
  app.get('/api/downloads', async (req) => ({ jobs: dl.forOwner(clientId(req)) }));

  app.post('/api/downloads', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const ownerId = clientId(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsed = parseYouTubeUrl(body.url);
    if (!parsed) throw new HttpError(400, 'Invalid YouTube link.');
    if (!FORMATS.has(body.format as Format)) throw new HttpError(400, 'Unknown format.');
    const format = body.format as Format;
    const audio = isAudio(format);
    // res = the quality's label number (1080 for 1080p, also for vertical videos); hfr / hdr pick the 60 fps / HDR variant.
    let res: number | null = null;
    const rawRes = body.res ?? body.height; // `height` is accepted for older clients
    if (!audio && rawRes !== null && rawRes !== undefined) {
      res = Math.round(Number(rawRes));
      if (!Number.isFinite(res) || res < 100 || res > 4400) throw new HttpError(400, 'Invalid resolution.');
    }
    const hfr = body.hfr === true, hdr = body.hdr === true;
    let kbps: number | null = null;
    if (format === 'mp3' && body.kbps !== null && body.kbps !== undefined) {
      kbps = Number(body.kbps);
      if (!MP3_KBPS.has(kbps)) throw new HttpError(400, 'Invalid audio quality.');
    }
    if (parsed.kind === 'playlist') {
      const r = await dl.addPlaylist({ ownerId, listId: parsed.id, url: parsed.url, format, res, kbps });
      return r;
    }
    const r = await dl.add({ ownerId, url: parsed.url, videoId: parsed.id, format, res, hfr, hdr, kbps });
    return { jobs: [r.job], duplicates: r.duplicate ? 1 : 0 };
  });

  app.post('/api/downloads/pause', async (req) => ({ paused: dl.pauseAll(clientId(req)) }));
  app.post('/api/downloads/resume', async (req) => ({ resumed: dl.resumeAll(clientId(req)) }));
  app.post('/api/downloads/clear-finished', async (req) => ({ cleared: await dl.clearFinished(clientId(req)) }));

  /** Cancels a running download, or removes a finished/failed one. Deletes its files. */
  app.delete('/api/downloads/:id', async (req) => {
    await dl.remove(idParam(req), clientId(req));
    return { ok: true };
  });

  app.get('/api/health', async () => ({ ok: true, ytdlp: tools.version, ffmpeg: !!tools.ffmpeg, active: dl.activeCount(), saveToFolder: config.saveToFolder, ...(config.desktop ? { app: 'YouTubeBitcoin-Desktop' } : {}), cookies: !!tools.cookies, cookiesProblem: tools.cookiesProblem || undefined, proxy: !!config.proxyUrl }));

  /* ---------- files ---------- */
  app.get('/api/files/:id', async (req, reply) => {
    const id = idParam(req), owner = clientId(req);
    // The "completed" event can reach the browser a split second before the finished file is visible on disk
    // (antivirus, the merge step renaming the file). Wait briefly instead of answering 404, which Chrome reports as
    // "File wasn't available on site".
    let job = dl.get(id, owner);
    let p: string | null = null;
    for (let i = 0; i < 20; i++) {
      job = dl.get(id, owner);
      if (!job || job.status === 'failed') break;
      if (job.status === 'completed' && job.fileAvailable) { p = dl.filePath(job); if (p) break; }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!job || job.status !== 'completed' || !job.fileAvailable) throw new HttpError(404, 'File expired.');
    if (!p) throw new HttpError(404, 'File not found.');

    const ext = p.split('.').pop()!.toLowerCase();
    const name = job.fileName ?? `${job.title}.${ext}`;
    const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\%;]/g, '_');
    const size = fs.statSync(p).size;

    // raw=1 is the page's own fetch: nothing that marks it as a download, so download managers leave it alone.
    const raw = (req.query as { raw?: string }).raw === '1';

    // Support byte ranges so Chrome can resume or probe the download.
    let start = 0, end = size - 1, status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
    if (range && (range[1] || range[2]) && size > 0) {
      if (range[1] === '') { start = Math.max(0, size - Number(range[2])); }
      else { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
      if (start > end || start >= size) {
        return reply.status(416).header('Content-Range', `bytes */${size}`).send();
      }
      status = 206;
    }

    reply
      .status(status)
      .header('Content-Type', 'application/octet-stream') // always generic: video/* types make extensions and download managers grab the request
      .header('Content-Length', end - start + 1)
      .header('Accept-Ranges', 'bytes')
      .header('Content-Disposition', raw ? 'inline' : `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`)
      .header('Cache-Control', 'private, no-cache');
    if (status === 206) reply.header('Content-Range', `bytes ${start}-${end}/${size}`);
    return reply.send(fs.createReadStream(p, { start, end }));
  });

  /** Copies a finished file into the user's Downloads folder (server runs on their own PC), bypassing the browser. */
  const savedAs = new Map<string, string>(); // job id -> file name already written, so the automatic save happens once
  app.post('/api/files/:id/save', async (req) => {
    if (!config.saveToFolder) throw new HttpError(409, 'Saving to a folder is turned off.');
    const id = idParam(req), owner = clientId(req);
    const again = (req.body as { again?: unknown } | null)?.again === true;
    const done = savedAs.get(id);
    if (done && !again && fs.existsSync(path.join(config.saveDir, done))) return { ok: true, name: done, folder: config.saveDir };
    let job = dl.get(id, owner), p: string | null = null;
    for (let i = 0; i < 20; i++) {
      job = dl.get(id, owner);
      if (!job || job.status === 'failed') break;
      if (job.status === 'completed' && job.fileAvailable) { p = dl.filePath(job); if (p) break; }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!job || job.status !== 'completed' || !job.fileAvailable || !p) throw new HttpError(404, 'File expired.');
    const ext = path.extname(p);
    const base = (job.fileName ?? `${job.title}${ext}`).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    const stem = base.slice(0, base.length - path.extname(base).length), e = path.extname(base);
    fs.mkdirSync(config.saveDir, { recursive: true });
    for (let n = 0; n < 1000; n++) {
      const name = n === 0 ? base : `${stem} (${n})${e}`;
      const dest = path.join(config.saveDir, name);
      try {
        await fs.promises.copyFile(p, dest, fs.constants.COPYFILE_EXCL);
        savedAs.set(id, name);
        return { ok: true, name, folder: config.saveDir };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw new HttpError(500, 'Couldn’t write to the Downloads folder.');
      }
    }
    throw new HttpError(500, 'Couldn’t pick a free file name.');
  });

  /** Normal browser download of the extension zip. On a hosted site the zip is rebuilt to point at that site. */
  app.get('/api/extension/download', async (req, reply) => {
    const src = path.join(config.assetsDir, 'YouTubeBitcoin-Extension.zip');
    if (!fs.existsSync(src)) throw new HttpError(404, 'The extension file is missing.');
    let body: Buffer;
    if (config.saveToFolder) body = fs.readFileSync(src); // running on the visitor's own computer: localhost build as is
    else {
      const origin = publicOrigin(req.headers, req.protocol);
      if (!origin) throw new HttpError(400, 'Could not work out the site address.');
      body = hostedExtensionZip(origin);
    }
    return reply
      .header('Content-Type', 'application/zip')
      .header('Content-Length', body.length)
      .header('Content-Disposition', 'attachment; filename="YouTubeBitcoin-Extension.zip"')
      .send(body);
  });

  /** Copies the Chrome extension (zip) into the Downloads folder, the same way finished videos are saved. */
  app.post('/api/extension/save', async () => {
    if (!config.saveToFolder) throw new HttpError(409, 'Saving to a folder is turned off.');
    const src = path.join(config.assetsDir, 'YouTubeBitcoin-Extension.zip');
    if (!fs.existsSync(src)) throw new HttpError(404, 'The extension file is missing.');
    fs.mkdirSync(config.saveDir, { recursive: true });
    const size = fs.statSync(src).size;
    const base = 'YouTubeBitcoin-Extension.zip';
    const existing = path.join(config.saveDir, base);
    // Same file already there from an earlier click: just report it instead of piling up copies.
    if (fs.existsSync(existing) && fs.statSync(existing).size === size) return { ok: true, name: base, folder: config.saveDir };
    for (let n = 0; n < 1000; n++) {
      const name = n === 0 ? base : `YouTubeBitcoin-Extension (${n}).zip`;
      try {
        await fs.promises.copyFile(src, path.join(config.saveDir, name), fs.constants.COPYFILE_EXCL);
        return { ok: true, name, folder: config.saveDir };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw new HttpError(500, 'Couldn’t write to the Downloads folder.');
      }
    }
    throw new HttpError(500, 'Couldn’t pick a free file name.');
  });

  /* ---------- server-sent events (only this client's downloads) ---------- */
  app.get('/api/events', (req, reply) => {
    const ownerId = clientId(req);
    reply.hijack();
    const res = reply.raw;
    const origin = req.headers.origin;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      ...(origin && config.corsOrigins.includes(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    });
    const send = (type: string, data: unknown) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    send('snapshot', { jobs: dl.forOwner(ownerId) });
    const onEvent = (e: { owner: string; type: string; data: unknown }) => { if (e.owner === ownerId) send(e.type, e.data); };
    dl.on('event', onEvent);
    const hb = setInterval(() => res.write(': ping\n\n'), 15_000);
    req.raw.on('close', () => { clearInterval(hb); dl.off('event', onEvent); });
  });

  /* ---------- static web UI (production mode) ---------- */
  const hasWeb = fs.existsSync(config.webDist);
  if (hasWeb) {
    await app.register(fastifyStatic, { root: config.webDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'Not found.' });
      return reply.sendFile('index.html');
    });
  } else {
    app.get('/', async (_r, reply) => reply.type('text/plain').send('YouTubeBitcoin API is running. Open the web app at http://localhost:5173 (npm run dev) or run `npm start` to serve it here.'));
  }

  /* ---------- periodic yt-dlp update ---------- */
  if (config.autoUpdate) {
    setInterval(() => {
      if (dl.activeCount() === 0) updateYtDlp().catch((e) => log('warn', 'yt-dlp update failed', { error: String(e) }));
    }, config.updateIntervalMs).unref();
  }

  /* ---------- graceful shutdown ---------- */
  let closing = false;
  const stop = async (sig: string) => {
    if (closing) return;
    closing = true;
    log('info', 'shutting down', { sig });
    await dl.shutdown();
    await app.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void stop('SIGINT'));
  process.on('SIGTERM', () => void stop('SIGTERM'));

  await app.listen({ port: config.port, host: config.host });
  const url = `http://localhost:${config.port}`;
  log('info', `YouTubeBitcoin is running at ${url}`);

  if (hasWeb && process.argv.includes('--open')) {
    const [cmd, args] =
      process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    try { spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => undefined).unref(); } catch { /* ignore */ }
  }
}

main().catch((e) => { log('error', 'fatal', { error: (e as Error).message }); process.exit(1); });
