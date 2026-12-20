# Deploying YouTubeBitcoin (GitHub + Render)

Read the two warnings first, then follow the steps.

> **Warnings**
> 1. **YouTube often blocks hosting providers.** Render's servers are data-center addresses, and YouTube regularly answers them with *"Sign in to confirm you're not a bot"*. Step 5 (cookies) reduces this but cannot guarantee it. Test with a few different videos after deploying.
> 2. **Terms of service.** YouTube's terms restrict downloading videos, and a public downloader can also be reported to your hosting provider. Running it for yourself is one thing; offering it to the public is your decision and your risk.

## How it behaves online (different from your own PC)

| | On your computer (`start.bat`) | Hosted on Render |
|---|---|---|
| Saving a finished video | Server copies it into your **Downloads** folder (no Chrome/IDM download) | Normal **browser download** (Render's disk is not your PC) |
| Extension link in the top bar | Downloads the extension set up for `localhost:3001` | Downloads a copy **built for your site's address** (the server rewrites it on download) |

Nothing to configure: the app detects this by itself. If you add a **custom domain** on Render, also set the environment variable `PUBLIC_URL=https://your-domain.com` so the extension zip points at it.

## 1. Put the project on GitHub

1. Create a **new empty repository** on github.com (private is fine). Do not add a README.
2. In the project folder (the one that contains `package.json` and `render.yaml`):

```bash
git init
git add .
git commit -m "YouTubeBitcoin"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git push -u origin main
```

`.gitignore` already keeps `node_modules`, `dist`, downloads and secrets out of the repository.

## 2. Create the service on Render

1. Sign in at render.com with GitHub.
2. **New → Blueprint**, choose your repository, and click **Apply**. Render reads `render.yaml` and builds the service.
3. First build takes a few minutes. When it says **Live**, open the `https://….onrender.com` link.

*Manual alternative:* New → Web Service, Runtime **Node**, Build Command
`npm ci --include=dev --prefix server && npm ci --include=dev --prefix web && npm run build --prefix web && npm run build --prefix server`,
Start Command `npm run start:prod --prefix server`, Health Check Path `/api/health`, then add the variables from `render.yaml`.

## 3. Plan

* **Starter ($7/month)**: recommended. Always on, 0.5 CPU, 512 MB RAM.
* **Free**: only for trying it. It sleeps after 15 idle minutes (about a minute to wake), has 0.1 CPU (merging video with audio is very slow), and Render may suspend free services that move a lot of data. Change `plan: starter` to `plan: free` in `render.yaml` if you still want it.
* Very large videos (4K, long streams) can run out of the 512 MB memory. Keep `MAX_CONCURRENT` low. A hosted server also refuses, with a clear message, downloads above `MAX_FILESIZE_MB` (500), videos longer than `MAX_DURATION_MIN` (60), playlists above `PLAYLIST_MAX` (25) videos, and new downloads when less than `MIN_FREE_DISK_MB` (1024) of disk is free. Raise them in the Render environment only if your plan can take it. People who need more use the free desktop app.

## 4. Check that it works (2 minutes)

1. Open `https://YOUR-APP.onrender.com/api/health` → you should see `{"ok":true}`. (On a hosted server the public answer is deliberately minimal. To see the details used further below — yt-dlp version, `cookies`, `proxy` — add an environment variable `HEALTH_TOKEN` with a long random value and call the address with the header `X-Health-Token: <that value>`, for example `curl -H "X-Health-Token: …" https://YOUR-APP.onrender.com/api/health`.)
2. Open the site. The top bar shows **Home**, **Extension** and **About**. Click Extension → Download: a zip downloads. Unzip it, load it in `chrome://extensions` (Developer mode → Load unpacked), open your site once, then try the Download button on a YouTube video.
3. Paste a normal short YouTube link, wait for the card, press **Download**. When it reaches 100%, your **browser** downloads the file.
4. Open **About** and refresh the page on it: it should stay on About.
5. Switch light/dark theme and check it on your phone.

## 5. If you see "YouTube asked for verification" / "Sign in to confirm you're not a bot"

This is YouTube refusing Render's data-center address. The practical fix is to give the server a logged-in YouTube session (cookies):

1. Use a **throwaway Google account**, not your main one.
2. Open a **private/incognito window**, sign in to YouTube with that account, then in the same window open `https://www.youtube.com/robots.txt`.
3. With a cookie-export extension (for example "Get cookies.txt LOCALLY"), export the cookies for `youtube.com` as `cookies.txt` (Netscape format).
4. **Close the incognito window** (this stops YouTube from rotating the cookies you just exported).
5. On Render: your service → **Environment → Secret Files → Add Secret File**, file name `cookies.txt`, paste the file contents, save.
6. `COOKIES_FILE=/etc/secrets/cookies.txt` is already set by `render.yaml`. Render redeploys; the logs should show `YouTube cookies loaded`.

After the redeploy call `/api/health` with your `X-Health-Token` (step 4): it should now show `"cookies":true`. If it shows `false`, the secret file is missing or misnamed.

Cookies expire after a while; if the message comes back, repeat. This helps a lot but does not guarantee success, and YouTube can restrict an account whose cookies are used by a server (hence the throwaway account). If it still fails, the dependable alternative is running the app on your own computer, where it works with your own connection.

### Still blocked after fresh cookies? Use a proxy

If the detailed `/api/health` shows `"cookies":true` and YouTube still refuses, Render's whole address range is being blocked and only a different exit address helps. Add a **residential or ISP proxy** from any proxy provider (paid) and set, in Render → Environment:

`PROXY_URL=http://USERNAME:PASSWORD@HOST:PORT`

The detailed `/api/health` then shows `"proxy":true`. Check the provider's terms (many forbid video downloading) and expect data costs, because every download passes through the proxy.

## 6. Updating later

Push to GitHub → Render redeploys automatically (`autoDeploy: true`). The download engine also updates itself on every start and every 12 hours.

## 7. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Build fails on `npm ci` | Run `npm install` in both `server/` and `web/` locally, commit the updated `package-lock.json` files |
| Site loads but shows "Can't reach the server" | Check **Logs** on Render; the service may still be starting (first start downloads the download engine) |
| "YouTube blocked the request" / "not a bot" | Step 5 (cookies); try again later |
| Downloads stop partway on Free | The instance went to sleep or ran out of memory: use Starter |
| Finished file says "File expired" | Files are deleted after `FILE_TTL_MINUTES` (30) and on every restart: download again |
| Chrome download manager (IDM) opens | Only on hosted sites: it is the visitor's own IDM taking over the normal browser download |

## Environment variables

See the table at the end of `README.md`. The ones Render sets for you are in `render.yaml`.
