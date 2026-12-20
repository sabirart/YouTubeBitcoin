import { m } from 'framer-motion';
import Brand from './Brand';
import { AudioLines, Chrome, Github, GraduationCap, Instagram, Layers, ListVideo, Lock, Youtube } from 'lucide-react';
import { IS_DESKTOP, IS_LOCAL_PAGE } from '../store';

/** Shown at the right of the top box. Comes from the desktop app's package.json (see vite.config.ts). */
const VERSION = __APP_VERSION__;

// Set these to your own profile links.
const SOCIAL = [
  { label: 'Instagram', href: 'https://www.instagram.com/', icon: Instagram },
  { label: 'YouTube', href: 'https://www.youtube.com/', icon: Youtube },
  { label: 'GitHub', href: 'https://github.com/', icon: Github },
];

const POINTS = [
  { icon: Layers, title: 'Any quality', text: 'Pick the resolution you want.' },
  { icon: AudioLines, title: 'Many formats', text: 'MP4, WebM, 3GP, MP3 and M4A.' },
  { icon: ListVideo, title: 'Playlists', text: 'Queue a whole playlist at once.' },
  { icon: Chrome, title: 'Chrome extension', text: 'Download right from YouTube.' },
  { icon: Lock, title: 'Private', text: 'No accounts. Files stay with you.' },
];

const card = 'rounded-xl border border-line/10 bg-surface';
/** The top bar is 3rem in the app and 4.5rem on the website; the page fills exactly what is left, so it never scrolls. */
const BAR = IS_DESKTOP || IS_LOCAL_PAGE ? '3rem' : '4.5rem';

export default function About() {
  return (
    <m.main
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}
      style={{ height: `calc(100dvh - ${BAR})` }}
      className="flex w-full flex-col gap-3 overflow-hidden px-[var(--gutter)] pb-5 pt-4"
    >
      <h1 className="flex-none pb-0 text-lg font-semibold">About</h1>

      <section className={`${card} flex flex-none items-start justify-between gap-4 px-5 py-4`}>
        <div className="min-w-0">
          <p className="text-2xl font-bold leading-8"><Brand /></p>
          <p className="mt-1 text-sm text-muted">Save the videos and music you love. Fast, clean and simple.</p>
        </div>
        <span className="flex-none pt-1 text-xs font-medium tabular-nums text-muted" title={`Version ${VERSION}`}>v{VERSION}</span>
      </section>

      <section className={`${card} flex min-h-0 max-h-[16rem] flex-1 flex-col overflow-hidden`} aria-label="Features">
        <ul className="flex min-h-0 flex-1 flex-col divide-y divide-line/10">
          {POINTS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="grid min-h-0 flex-1 grid-cols-[1.25rem_1fr] content-center items-center gap-x-3 gap-y-0 px-5 py-1 sm:grid-cols-[1.25rem_11rem_1fr]">
              <Icon className="size-5 text-accent" strokeWidth={1.75} aria-hidden />
              <p className="text-sm font-semibold">{title}</p>
              <p className="col-start-2 text-sm text-muted sm:col-start-3">{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className={`${card} flex flex-none flex-wrap items-center justify-between gap-3 px-5 py-3`} aria-label="Author">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/profile.jpg" alt="" width={52} height={52} className="size-[52px] flex-none rounded-full object-cover" />
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wider text-muted">Designed &amp; built by</p>
            <p className="text-base font-semibold leading-6">Sabir Hussain</p>
            <p className="inline-flex items-center gap-1.5 text-sm text-muted">
              <GraduationCap className="size-4 flex-none" aria-hidden />
              Bachelor of Computer Science, ILMA
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {SOCIAL.map(({ label, href, icon: Icon }) => (
            <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} data-tip={label} data-tip-pos="top"
              className="grid size-9 place-items-center rounded-md border border-line/15 text-ink/80 transition-colors hover:bg-line/10 hover:text-ink">
              <Icon className="size-[18px]" aria-hidden />
            </a>
          ))}
        </div>
      </section>
    </m.main>
  );
}
