# Security

## Reporting a problem
Please open a **private** security advisory on GitHub (Security tab → "Report a vulnerability") instead of a public issue.

## What protects the app (and what to keep switched on)

**Your GitHub account is the root of trust for the installer.** Whoever can push a tag or edit a release can ship code to
every installed copy, because installed apps update themselves from your GitHub Releases. Therefore:

1. **Turn on two-factor authentication (2FA) for your GitHub account** (Settings → Password and authentication). Prefer a
   passkey or a hardware key; keep the recovery codes offline. This is an account setting and cannot be done from code.
2. Protect the release path (Settings of the repository):
   * Branches → add a rule for `main`: require a pull request or at least block force-pushes and deletion.
   * Tags → add a tag ruleset for `v*`: only you may create or delete these tags.
   * Actions → General → "Workflow permissions": *Read repository contents* (the workflows ask for more only where needed).
   * Do not install GitHub Apps / OAuth tokens you do not use; review Settings → Applications now and then.
3. Secrets (`CSC_LINK`, `CSC_KEY_PASSWORD`, cookies) belong only in GitHub *Secrets*, never in the repository.

**Already built in**
* Every file the app downloads (yt-dlp) is checked against the SHA-256 published with the same release before it is
  used (`server/src/bin.ts`, `desktop/scripts/prepare.cjs`). A mismatch is discarded.
* The JS challenge solver is part of the yt-dlp folder build, so the same checksum covers it; yt-dlp itself also checks
  any solver script against hashes built into it.
* The local server answers only to `127.0.0.1`, `localhost` and `[::1]` with its own port (DNS-rebinding protection),
  and POSTs only from the website, the app window, or the one Chrome extension with the fixed ID in `server/src/config.ts`.
* Workflows pin every GitHub Action to a commit, build with a read-only token for tests, and only the release job may write.

## Code signing (Windows installer)
An unsigned installer makes Windows SmartScreen show "Windows protected your PC", and nothing proves to users that the
installer really comes from you. Options, cheapest first:

* **SignPath Foundation** gives free code signing certificates to open-source projects (public repository + an OSI license,
  which `LICENSE` now provides). Apply at https://signpath.org/ ; they supply a GitHub Action for the signing step.
* **Azure Artifact Signing (formerly Trusted Signing)** is inexpensive (about US$10/month) but is only offered to
  organisations and individuals in a limited list of countries; check eligibility for your country first.
* A traditional **OV/EV certificate** from a certificate authority (roughly US$200-400 per year; EV removes the SmartScreen
  warning at once, OV builds reputation over time). Put the `.pfx` (base64) in the secret `CSC_LINK` and its password in
  `CSC_KEY_PASSWORD`: the workflow passes them to electron-builder, which signs the installer and the app automatically.

Without any of these secrets the workflow still builds an **unsigned** installer (as before). The installer is not signed
in this repository today because that needs a certificate that only you can obtain.
