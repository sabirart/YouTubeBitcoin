# Third-party software

YouTubeBitcoin's own code is under the MIT License (see `LICENSE`). The installer also contains the programs below.
They run as separate programs next to the app; each keeps its own license.

| Component | What it does here | License |
| --- | --- | --- |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) (folder build, incl. the `yt-dlp-ejs` challenge solver) | Looks up and downloads videos | The Unlicense (public domain); the official builds also contain Python and other libraries under their own licenses (listed in yt-dlp's `THIRD_PARTY_LICENSES.txt` inside the release) |
| [FFmpeg](https://ffmpeg.org/) static build via [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static) | Merges video and audio, converts to MP3/M4A | **GPL-3.0-or-later** (the build is a GPL build). Full text: `licenses/ffmpeg.LICENSE`. Build information: `licenses/ffmpeg.README`. Source code of FFmpeg is available from https://ffmpeg.org/download.html and from the ffmpeg-static / build maintainers linked above; on request the project maintainer will point you to the matching source. |
| [Electron](https://www.electronjs.org/) and Chromium | The desktop window | MIT (Electron); Chromium's third-party licenses are in `LICENSES.chromium.html` in the install folder |
| Node.js (built into Electron) | Runs the download engine | MIT |
| Fastify and plugins, fflate, React, Framer Motion, Tailwind CSS, Lucide and the other npm packages bundled into the server and the website | Application code | MIT / ISC / BSD (see each package's license in its `package.json`) |
| [Inter](https://rsms.me/inter/) (Latin subset, via `@fontsource-variable/inter`) | The user interface font | SIL Open Font License 1.1 |

Because FFmpeg is licensed under the GPL, anyone who passes on an installer that contains it must keep its license text
and offer its source code. This project does that by shipping `licenses/ffmpeg.LICENSE` and the pointers above. The
GPL applies to FFmpeg itself; the application merely starts it as a separate program.

This file is information, not legal advice.
