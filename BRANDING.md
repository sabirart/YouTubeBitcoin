# Product name: trademark review (task 21)

This is a practical review, **not legal advice**, and **no trademark search was run** (no database was queried). The name
was **not changed** in this release, on purpose: see "Why it was not renamed yet".

## The risk with "YouTubeBitcoin"
* **"YouTube" is a registered trademark of Google.** Using it *inside your product name* (and in the logo, the installer name,
  the extension name, the GitHub repository, the Render address) suggests an official or endorsed product. This is the
  usual reason a Chrome Web Store listing is rejected, a Microsoft Store listing is removed, or a takedown notice arrives.
  Saying what the app does ("downloads videos from YouTube") in descriptions is normal descriptive use; putting the brand
  in the *name* is the problem.
* "Bitcoin" is not a registered trademark but is unrelated to what the app does, so it adds confusion and attracts scam
  associations (security tools and users may distrust it).
* Separate from trademarks: YouTube's terms of service restrict downloading, and rules differ by country. Check what
  applies to you before distributing publicly.

## What a safer name looks like
* Does not contain a third party's mark (YouTube, Google, Chrome, Windows...).
* Describes nothing it cannot own: use a coined or distinctive word rather than "Video Downloader".
* Is not already used for software (search first, see below).
* Keep "for YouTube" only as a plain description line, e.g. "A free tool to save videos you are allowed to download."
  and never in the logo.

Unverified naming directions to shortlist from (check each one before using it): a coined two-part word such as
*Clip + a verb* (…fetch, …grab, …save), or an invented word. Do not adopt any of them without the clearance steps below.

## Clearance checklist (about an hour, free)
1. Search the exact name and close spellings in: USPTO trademark search, EUIPO eSearch, WIPO Global Brand Database, and the
   register of your own country (class 9 software, class 42 services).
2. Search GitHub, npm, the Microsoft Store, the Chrome Web Store and a normal web search for the same word.
3. Check that the `.com` domain and a GitHub organisation name are free.
4. If the project will earn money or be promoted widely, ask a trademark attorney before launch.

## Why it was not renamed yet (and how to do it safely)
A rename is a *migration*, not a text replace, because installed copies identify the app by its names:
* `appId` (`com.youtubebitcoin.desktop`) and `productName` decide the user-data folder (`%APPDATA%\YouTubeBitcoin`: queue, logs,
  the yt-dlp copy) and the update channel. Change them and installed apps stop receiving updates and lose their queue unless
  the new version first moves the old folder. Keep `appId` and change only the visible names if you want updates to keep working.
* The installer file name is used by the website popup link (`.../releases/latest/download/YouTubeBitcoin-Setup.exe`),
  the Windows shortcut names, and `desktop/main.js` (`DESKTOP_APP` marker `YouTubeBitcoin-Desktop`, checked by the website).
* The Chrome extension's visible name/description (`manifest.json`) — its ID does not change if the `key` stays.
* The GitHub repository name (`sabirart/YouTubeBitcoin`) appears in `desktop/package.json` (`publish`) and `DESKTOP.md`; GitHub
  redirects old repository addresses, but update them anyway.
* User-interface text in `web/` (header, About page, page title in `web/index.html`).

Once you have picked and cleared a name, tell me and I will make the change in one pass, including the above.
