# YouTubeBitcoin

A clean YouTube downloader web app. No login, no accounts. Runs locally or on your own server.

**Stack:** React + Vite + TypeScript + Tailwind + Framer Motion + Zustand (UI) · Node.js + Fastify (API) · yt-dlp + ffmpeg (download engine) · Server-Sent Events (live progress).

## Quick start (Windows)

1. Install **Node.js 22 or newer** from https://nodejs.org (one time).
2. Double-click **`start.bat`**.

The first run installs everything, builds the UI, starts the server and opens **http://localhost:3001** in your browser. Later runs start in a few seconds.

macOS / Linux: run `./start.sh`.

Or by hand:

```bash
npm install      # installs root, server and web packages
npm start        # builds the UI/server only when they changed, then starts http://localhost:3001 (plain Node, 128 MB heap)
```

### Development mode (hot reload)

```bash
npm run dev      # API on :3001, Vite UI on http://localhost:5173
```

## What you do NOT need to install

* **yt-dlp**: downloaded automatically into `server/bin/` on first start (from the official GitHub releases) and updated on startup and every 12 hours.
* **ffmpeg**: installed through the `ffmpeg-static` npm package.

If you already have either on your PATH, that works too. You can override with `YTDLP_PATH` and `FFMPEG_PATH`.

## Using it

1. Paste a YouTube video or Shorts link (or press **Ctrl+V** anywhere on the page). The video is analyzed automatically.
2. Choose a **Format** under the input (only the formats that video really has are listed):
   * **MP4 (H.264)**: plays everywhere (Windows Media Player, QuickTime, iPhones, TVs).
   * **MP4 (best quality)**: the highest resolution in an MP4 file. Above 1080p YouTube only offers VP9 or AV1 video, which some players cannot open.
   * **WebM**, **MP3** (choose 128, 192 or 320 kbps) and **M4A** (original audio, no re-encoding).

   The **Resolution** list shows only what that video really has (for example 1080p, 1080p60, 2160p HDR) and appears once the real list has loaded. If it cannot be loaded, an inline message with a **Retry** button appears and Download stays disabled. Sizes shown before downloading are estimates (marked with ≈). Tick **Use these settings for every download** to keep your choices for future visits.
3. Press **Download**. The video appears below with its thumbnail, title, progress bar, percentage, speed and file size. **Cancel** stops it and deletes partial files.
4. When it finishes, the file is saved by your browser automatically (or press **Save file**). Files are named `Video Title [1080p].mp4` (or `[1080p60]`, `[2160p60 HDR]`).

Resolutions are named by the short side of the frame (1080p means 1080 pixels on the short side, so a vertical 1080x1920 video is 1080p too). If the chosen resolution does not exist for a video, the closest lower one is used. Asking for the same video, format and quality twice says "Already downloading" instead of queuing it again. For playlists the formats of each video are not known in advance, so the resolution is a limit ("Up to 1080p") applied to every video.

If only a few low qualities show up for a video that should have more (this can happen when YouTube's JavaScript challenge cannot be solved), a warning with a **Retry** button is shown.

## Desktop app (Windows)

See **[DESKTOP.md](DESKTOP.md)**: an installable app that downloads from the user's own connection (the fix for YouTube blocking hosted servers).

## Hosting it online

See **[DEPLOY.md](DEPLOY.md)** for a step-by-step guide to GitHub + Render (`render.yaml` is included).

* Set `HOST=0.0.0.0` and put it behind HTTPS (Render does this for you; elsewhere use Nginx, Caddy or Cloudflare Tunnel).
* Set `TRUST_PROXY=1` so rate limits use the real visitor IP.
* Tune `MAX_CONCURRENT` (server-wide) and `MAX_PER_CLIENT` (per visitor) to match your CPU and bandwidth.
* Finished files are deleted after `FILE_TTL_MINUTES`.
* Each browser gets an anonymous client id, so visitors only ever see their own downloads.
* When the server is not on `localhost`, finished files are downloaded by the visitor's browser instead of being copied into the server's Downloads folder, and the Extension link downloads a copy of the extension rewritten for your site's address (`PUBLIC_URL`, `RENDER_EXTERNAL_URL` or the request's host).

## Configuration (environment variables, all optional)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3001` | Server port |
| `HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` to open it to your network |
| `TRUST_PROXY` | `0` | Set `1` when running behind a reverse proxy |
| `MAX_CONCURRENT` | auto: `3` (`2` on PCs with under 8 GB RAM or under 4 CPU threads) | Downloads running at the same time (others wait) |
| `DL_FRAGMENTS` | auto: `8` (`4` on weak PCs and hosted servers) | Parallel connections per download (yt-dlp `--concurrent-fragments`) |
| `INFO_PARALLEL` | auto: `1` under 4 GB RAM, `2` under 8 GB, else `3` (`1` hosted) | Format lookups raced at the same time for one video |
| `MAX_PER_CLIENT` | `100` | Pending downloads per visitor (playlists add many at once) |
| `FILE_TTL_MINUTES` | `60` | Finished files are deleted after this time |
| `SAVE_DIR` | `~/Downloads` | Folder where finished files are saved by the server (avoids download managers such as IDM) |
| `PUBLIC_URL` | auto | Public address of the site (needed only with a custom domain) so the downloaded extension points at it |
| `SAVE_TO_FOLDER` | `1` (local only) | Set to `0` to use normal browser downloads instead. Always off when `HOST` is not localhost |
| `DATA_DIR` | `server/data` | State and downloads |
| `AUTO_UPDATE` | `1` | Set `0` to disable yt-dlp self-update |
| `YTDLP_CHANNEL` | `stable` | `stable` or `nightly` for the automatic yt-dlp updates |
| `COOKIES_FILE` / `COOKIES_FROM_BROWSER` | none | Pass YouTube cookies to yt-dlp (a cookies.txt path, or a browser name such as `chrome`) when YouTube asks to "confirm you're not a bot" |
| `PROXY_URL` | none | `http://user:pass@host:port` proxy for all YouTube requests (use when YouTube blocks the host's address) |
| `USE_ARIA2C` | `0` | Set `1` to use aria2c (must be installed) |
| `YTDLP_PATH`, `FFMPEG_PATH` | auto | Use specific binaries |
| `CORS_ORIGINS` | localhost URLs | Comma-separated allowed origins |
| `HEALTH_TOKEN` | none | Hosted only: send it as the `X-Health-Token` header to see the detailed `/api/health` (the public answer is `{"ok":true}`) |
| `MAX_FILESIZE_MB`, `MAX_DURATION_MIN`, `PLAYLIST_MAX`, `MIN_FREE_DISK_MB` | `500`, `60`, `25`, `1024` | **Hosted only** (`HOST` not localhost): largest download, longest video, playlist size and the free disk space below which new downloads are refused. A PC running the app has no such limits |

A server that runs on your own computer only answers requests whose `Host` header is `127.0.0.1`, `localhost` or `[::1]` with its own port.

## How it works

* `POST /api/info` reads metadata with `yt-dlp -J` (cached 10 minutes). `POST /api/formats` returns the real qualities (send `"refresh": true` to skip the cache).
* `POST /api/downloads` takes `url`, `format` (`mp4`, `mp4best`, `webm`, `mp3`, `m4a`), `res` (the quality's label number, e.g. 1080), optional `hfr` / `hdr` flags and, for MP3, `kbps` (128, 192 or 320). It answers `{ jobs, duplicates }`.
* `npm test --prefix server` runs the quality-selection tests (they use yt-dlp if it is on your PATH).
* `POST /api/downloads` starts a download; `DELETE /api/downloads/:id` cancels or dismisses it; `GET /api/downloads` lists yours; `GET /api/events` streams live progress (SSE); `GET /api/files/:id` serves the finished file; `GET /api/health` for monitoring. All are scoped to the visitor's client id.
* `server/src/downloads.ts` runs jobs (queued, fetching, downloading, merging, completed / failed) with a global concurrency limit and 3 automatic retries with backoff for network errors. Jobs survive a server restart: one that was running when the app closed shows as failed ("Download interrupted") with a Retry button that continues from the `.part` files (or starts again if nothing was downloaded). Finished files are copied into the Downloads folder by the server itself; in the queue the thumbnail plays the file, the folder icon opens its location with the file selected, and if the file was deleted the row offers "Download again". Videos sent by the browser extension are queued at once (title and exact quality are filled in afterwards).
* yt-dlp is always started with an args array (never a shell string) after a strict YouTube-only URL allowlist.

## Troubleshooting

* **"YouTube blocked the request"**: the app keeps its own copy of yt-dlp in `server/bin/` (updated on startup and every 12 hours) and switches to another YouTube client and a fresh nightly build by itself. If it persists, restart the app; if you set `YTDLP_PATH` or only have an old system yt-dlp, update that copy.
* **"YouTube asked for verification"**: set `COOKIES_FROM_BROWSER=chrome` (or `COOKIES_FILE`) and restart.
* **Merging fails / no audio**: ffmpeg was not found. Run `npm install --prefix server` again or set `FFMPEG_PATH`.
* **Age-restricted, private, members-only, region-blocked videos** cannot be downloaded; a clear message is shown.
* **Playlists**: paste a playlist link and every video (up to 100) is added to Downloads.
* **Reset everything**: stop the server and delete `server/data`.


## Tests and checks

```
npm run typecheck      # server + website
npm test               # server tests (retry logic, URL/file name helpers, hosted limits, state saving, checksums, end-to-end with a fake yt-dlp)
npm run audit:all      # npm audit (high and critical) for server, website and desktop build tools
```
GitHub runs the same on every push (`.github/workflows/ci.yml`).

Licence: MIT (`LICENSE`). Bundled programs and their licences: `THIRD_PARTY_NOTICES.md`. Security notes: `SECURITY.md`.
