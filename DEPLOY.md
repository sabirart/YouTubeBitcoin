# Deploying YouTubeBitcoin (GitHub + Render)

Read the two warnings first, then follow the steps.

> **Warnings**
> 1. **YouTube often blocks hosting providers.** Render's servers are data-center addresses, and YouTube regularly answers them with *"Sign in to confirm you're not a bot"*. Step 5 (cookies) reduces this but cannot guarantee it. Test with a few different videos after deploying.
> 2. **Terms of service.** YouTube's terms restrict downloading videos, and a public downloader can also be reported to your hosting provider. Running it for yourself is one thing; offering it to the public is your decision and your risk.

## How it behaves online (different from your own PC)

| | On your computer (`start.bat`) | Hosted on Render |
|---|---|---|
| Saving a finished video | Server copies it into your **Downloads** folder (no Chrome/IDM download) | Normal **browser download** (Render's disk is not your PC) |
| Extension link in the top bar | Shown | Hidden (the Chrome extension only talks to a server on the same computer) |

Nothing to configure: the app detects this by itself.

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
`npm ci --include=dev --prefix server && npm ci --include=dev --prefix web && npm run build --prefix web`,
Start Command `npm run start:prod --prefix server`, Health Check Path `/api/health`, then add the variables from `render.yaml`.

## 3. Plan

* **Starter ($7/month)**: recommended. Always on, 0.5 CPU, 512 MB RAM.
* **Free**: only for trying it. It sleeps after 15 idle minutes (about a minute to wake), has 0.1 CPU (merging video with audio is very slow), and Render may suspend free services that move a lot of data. Change `plan: starter` to `plan: free` in `render.yaml` if you still want it.
* Very large videos (4K, long streams) can run out of the 512 MB memory. Keep `MAX_CONCURRENT` low.

## 4. Check that it works (2 minutes)

1. Open `https://YOUR-APP.onrender.com/api/health` → you should see `{"ok":true,"ytdlp":"…","ffmpeg":true,…,"saveToFolder":false}`.
2. Open the site. The top bar shows **Home** and **About** (no Extension link online).
3. Paste a normal short YouTube link, wait for the card, press **Download**. When it reaches 100%, your **browser** downloads the file.
4. Open **About** and refresh the page on it: it should stay on About.
5. Switch light/dark theme and check it on your phone.

## 5. If downloads fail with "Sign in to confirm you're not a bot"

1. In a browser **signed in to a throwaway Google account** (not your main one), export YouTube cookies as `cookies.txt` (Netscape format) with a cookie-export extension.
2. On Render: your service → **Environment → Secret Files → Add Secret File**, name `cookies.txt`, paste the contents.
3. `COOKIES_FILE=/etc/secrets/cookies.txt` is already set by `render.yaml`. Save; Render redeploys.
4. Logs should show `YouTube cookies loaded`. Cookies expire, so repeat every few weeks if the error returns.

Risk: YouTube can restrict an account whose cookies are used by a server. That is why a throwaway account is advised.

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
