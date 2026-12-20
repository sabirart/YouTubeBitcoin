# What was measured and tested (and what was not)

Everything below was **measured on one Linux test machine (1 CPU thread, 4 GB RAM, no display, no YouTube access)**, before
(= the project exactly as received) versus after. Numbers on a real Windows PC will differ; the method is repeatable (see the
bottom). Nothing here is an estimate; where something could not be measured it is listed under "Not verified".

On this machine the "weak PC" profile applies (RAM class 4 GB, 1 CPU thread): 2 lookups, 2 downloads x 4 fragments.

## Measured results

**Download engine process** (same fake yt-dlp for both; 3 runs each; launch -> paste URL -> 40 MB download):

| | before | after |
|---|---|---|
| Ready to answer after start | 333 ms (avg) | 259 ms (avg) |
| RAM at idle | ~80 MB | ~70 MB |
| RAM peak during download | ~84 MB | ~77 MB |
| CPU time at launch | 0.26 s | 0.19 s |
| Bytes written during the 40 MB download | 82 MB | 41 MB (the 40 MB copy into Downloads is gone) |
| `state.json` writes while only progress changes | 5 in 6 s | 0 to 1 in 6 s |

**Whole desktop app** (real Electron window under a virtual display, summed over all 6 Electron processes; run 2 of 2 shown
as the warm run): Electron 33 + old code -> Electron 45 + new code

| | before | after |
|---|---|---|
| RAM at idle after launch | 531 MB | 495 MB |
| RAM peak during download | 553 MB | 513 MB |
| CPU time during the 8 s download (incl. window updates) | 1.44 s | 1.14 s |
| Window visible | 940 ms | 856 ms |

(The first, cold run was 516 -> 484 MB idle and 538 -> 503 MB peak, with the same direction.) The gains cannot be split per
change: Electron 45 itself, the 128 MB engine heap, lazy animation code, the Latin-only font and the bundle all contribute.

**Other measurements**

| | before | after |
|---|---|---|
| `npm start` until the server answers (nothing changed) | 6.3 - 8.0 s (website rebuilt every time) | 0.54 s |
| Moving a finished 1 GB file into Downloads (same drive) | 721 ms `copyFile` (fast disk; a slow disk takes many seconds) | 0.26 ms hard link |
| yt-dlp `--version` start, single file vs folder build (Linux, 5 runs) | 0.88 s | 0.47 s |
| Installer payload: server | 3,286 files / 106 MB of `node_modules` | 1 file, 1.2 MB |
| Installer `resources` (whole) | n/a | 159 files, 146 of them yt-dlp's own folder |
| Website build: font files | 7 files, 214 KB | 1 file, 48 KB (Latin subset) |
| Website build: JavaScript (uncompressed) | ~328 KB (Framer Motion chunk 122 KB) | ~280 KB (Framer Motion chunk 79 KB) |
| Audit (high + critical) | server: 1 high | server 0, website 0, desktop build tools 0 (11 moderate remain in electron-builder's own tree) |
| Tests | 11 pass, 4 skipped | 57 pass, 0 fail (+ the 4 yt-dlp tests pass when yt-dlp is installed; 2 live-network tests are opt-in) |

## Tested
* **Real yt-dlp release**: downloaded `yt-dlp_win.zip` and the Linux folder build; checksums matched `SHA2-256SUMS`; a wrong
  checksum is rejected and leaves nothing behind; the folder build installs, starts, and is replaced on update.
* **Server and bundle**: runs from `tsx`, from `dist`, from the esbuild bundle, and from the bundle under Electron 45's own
  Node (24.x) with `--max-old-space-size=128`.
* **Desktop app**: Electron 45.8.2 launched for real (Xvfb); the window loads the site; a pasted link shows the format card;
  Download adds it to the queue; no JavaScript errors; hidden-window animation pause toggles; one Latin font file loads.
  `electron-builder --win --dir` packaged it and the `verify.cjs` hook passed.
* **End to end with a fake yt-dlp**: download to completion, file in Downloads by hard link, crash (`kill -9`) and resume from the
  partial file, retries, hosted limits, Host-header rejection, extension origin, `/api/warm`, health.
* **Chrome extension**: its own `enqueue.js` code accepted with the fixed ID, refused with any other; the ID derives from the
  `key` in the shipped manifest (checked by a test).
* **CORS / Private Network Access preflight** from an https website origin to the local app returns the right headers.

## Not verified (could not be done here)
* **Real YouTube lookups and downloads**: YouTube is not reachable from the test machine. Download *speed* is unchanged by
  design (network-bound); the 2 x 4 vs 3 x 8 choice for weak PCs is a conservative setting, not a measured speed-up.
* **The Windows NSIS installer itself** (needs Windows) and its install/uninstall/update, **Windows Defender/SmartScreen**,
  NTFS hard-link behaviour beyond what Node documents, and the folder build's start time on Windows.
  Run `build-installer.bat` or the *Desktop app* workflow once and install the result before releasing.
* **Chrome, Edge and Firefox with an https page calling the local app** (no real browsers were available): the server headers
  and the fallback message are in place; test by hand as described in `DESKTOP.md`.
* **Code signing** (needs your certificate) and **2FA / tag protection** (account settings) are described in `SECURITY.md`
  but cannot be done from code.
* The Windows CI job (new) has not run yet.

## Repeat the measurements
`server/test/harness.ts` and `server/test/fixtures/fake-ytdlp.cjs` run the real server against a fake yt-dlp
(`npm test --prefix server`). The before/after scripts used here were throw-away helpers (they read `/proc` on Linux).
