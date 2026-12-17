import { motion } from 'framer-motion';
import Brand from './Brand';
import { AudioLines, Github, GraduationCap, Instagram, Layers, ListVideo, Lock, Puzzle, Youtube } from 'lucide-react';

// Set these to your own profile links.
const SOCIAL = [
  { label: 'Instagram', href: 'https://www.instagram.com/', icon: Instagram },
  { label: 'YouTube', href: 'https://www.youtube.com/', icon: Youtube },
  { label: 'GitHub', href: 'https://github.com/', icon: Github },
];

const POINTS = [
  { icon: Layers, title: 'Any quality', text: 'Pick the resolution you want.' },
  { icon: AudioLines, title: 'Video or MP3', text: 'Keep the video or just the sound.' },
  { icon: ListVideo, title: 'Playlists', text: 'Queue a whole playlist at once.' },
  { icon: Puzzle, title: 'Chrome extension', text: 'Download right from YouTube.' },
  { icon: Lock, title: 'Private', text: 'No accounts. Files stay with you.' },
];

export default function About() {
  return (
    <motion.main
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}
      className="mx-auto grid min-h-[calc(100dvh-4.5rem)] w-full max-w-5xl content-center gap-8 px-4 pb-10 sm:px-6 lg:grid-cols-[1fr_auto_1fr] lg:items-center lg:gap-14 lg:pb-0"
    >
      <section>
        <div className="flex items-center gap-4">
          <h1 className="text-3xl font-bold"><Brand /></h1>
          <span className="h-10 w-px flex-none bg-line/25" aria-hidden />
          <p className="text-sm leading-5 text-muted sm:whitespace-nowrap">Save the videos and music you love.<br />Fast, clean and simple.</p>
        </div>
        <ul className="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {POINTS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex items-start gap-3">
              <Icon className="mt-0.5 size-5 flex-none text-accent" aria-hidden />
              <div>
                <p className="text-sm font-semibold leading-5">{title}</p>
                <p className="text-sm text-muted">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="h-px w-full bg-line/15 lg:h-64 lg:w-px" aria-hidden />

      <section>
        <div className="flex items-center gap-4">
          <img src="/profile.jpg" alt="Sabir Hussain" width={80} height={80} className="size-20 flex-none rounded-full object-cover" />
          <div className="min-w-0 flex-1">
            <p className="text-xl font-semibold leading-6">Sabir Hussain</p>
            <p className="mt-1 inline-flex items-center gap-2 text-sm text-muted">
              <GraduationCap className="size-4 flex-none" aria-hidden />
              Bachelor of Computer Science, ILMA
            </p>
          </div>
          <div className="flex flex-none items-center gap-1">
            {SOCIAL.map(({ label, href, icon: Icon }) => (
              <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} title={label}
                className="grid size-9 place-items-center rounded-lg text-muted transition-colors hover:bg-line/10 hover:text-ink">
                <Icon className="size-5" aria-hidden />
              </a>
            ))}
          </div>
        </div>
      </section>
    </motion.main>
  );
}
