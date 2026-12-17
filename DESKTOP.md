# YouTubeBitcoin desktop app (Windows)

The desktop app runs the same screen as the website, but on the user's own computer, so YouTube sees the user's own
internet connection instead of a hosting provider. Files are saved straight into the Downloads folder.

When YouTube blocks the website's server, the website shows a popup (terms + **Download for Windows**) that downloads
`YouTubeBitcoin-Setup.exe` from your latest GitHub Release.

## The installer is fully self-contained

The user needs **nothing** installed (no Node.js, Python, yt-dlp or ffmpeg). The installer contains the app, its own
runtime, `yt-dlp.exe` and `ffmpeg.exe`. The build **stops with a clear message** if any part is missing, so a
broken installer can no longer be produced.

**Build it on your own PC:** double-click `build-installer.bat` (needs Node.js on *your* PC only). The result is
`desktop\release\YouTubeBitcoin-Setup.exe`.

## One-time: the repository must be public

The popup downloads the installer from
`https://github.com/sabirart/YouTubeBitcoin/releases/latest/download/YouTubeBitcoin-Setup.exe`.
GitHub only lets everyone download release files from a **public** repository
(GitHub repo → Settings → General → Danger Zone → Change visibility → Public). Your cookies are *not* in the repo
(they are a Render Secret File), so nothing private is exposed. Keep `.env` files out of Git.

## How the website and the app work together

* When someone pastes a YouTube link on the website, the page looks for the app on `127.0.0.1` (ports 3001 to 3005).
* **App running:** the page uses it automatically (no popup). Downloads run on the user's PC and are saved to Downloads.
* **App not running:** a popup explains how it works and offers the installer. If the app was installed before, the
  popup says "Open the desktop app" instead. It shows once per visit and closes by itself when the app is found.
* The app only accepts requests from your website. The address is set at the top of `desktop/main.js`
  (`https://youtubebitcoin.onrender.com`). If you add a custom domain, change it there and release a new version.
* Chrome may ask the visitor once to allow "access to devices on your local network". They must click **Allow**.
  Safari and Firefox on other systems are not supported (the app is Windows only anyway).

## Build and publish the installer

1. Push this project to GitHub (see DEPLOY.md, part 1).
2. Create the release by pushing a version tag:

```
cd /d E:\YouTubeDownloader
git tag v1.0.0
git push origin v1.0.0
```

3. GitHub → **Actions** → **Desktop app**. Wait about 5 to 10 minutes for a green check.
4. GitHub → **Releases** → open `v1.0.0`. It must be **published** (not "Draft") and list `YouTubeBitcoin-Setup.exe`.
5. Test it: download the file, run it, and paste a YouTube link in the app.

*Test run without a release:* Actions → Desktop app → **Run workflow**. The installer is attached to that run as an
artifact (no release is created).

## New versions

Change the code, push it, then tag the next number (`v1.0.1`, `v1.0.2`, …) the same way. Installed apps check GitHub
when they start and update themselves.

## What users see

* **Windows warning:** the installer is not code-signed, so Windows shows "Windows protected your PC". Click
  **More info → Run anyway**. A code-signing certificate (paid, yearly) removes this.
* The app installs for the current user without admin rights, adds a Desktop shortcut, and starts in a few seconds.
  It works right after install; the engine keeps itself up to date when online.
* Troubleshooting log: `%APPDATA%\YouTubeBitcoin\server.log`.

## Run it from source (developers)

```
cd server && npm ci && npm run build
cd ../web && npm ci && npm run build
cd ../desktop && npm install && npm start
```
