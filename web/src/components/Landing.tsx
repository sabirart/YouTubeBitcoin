import { motion } from 'framer-motion';
import { Check, Download, MonitorDown, MousePointerClick, ShieldCheck, FolderDown } from 'lucide-react';
import { useStore } from '../store';
import { Button } from './ui';
import { YtIcon } from './Brand';
import { useExtensionSave } from './Header';

const POINTS = [
  { icon: MousePointerClick, text: 'One click on YouTube' },
  { icon: FolderDown, text: 'Saved to your Downloads folder' },
  { icon: ShieldCheck, text: 'Private, no account' },
];

const rise = (i: number) => ({
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.5, delay: 0.08 * i, ease: 'easeOut' },
} as const);

/** Public website home: a compact, single-screen page that points to the desktop app and the Chrome extension. */
export default function Landing() {
  const { setAppPrompt } = useStore();
  const ext = useExtensionSave();
  return (
    <main className="landing relative isolate flex min-h-[calc(100dvh-4.5rem)] w-full flex-col items-center justify-center overflow-hidden px-5 pb-8 text-center sm:pb-10">
      <div className="landing-glow" aria-hidden />

      <motion.div {...rise(0)} className="landing-badge" aria-hidden>
        <span className="landing-ring" />
        <span className="landing-ring landing-ring-2" />
        <YtIcon className="relative !h-12 sm:!h-16" />
      </motion.div>

      <motion.h1 {...rise(1)} className="mt-4 max-w-3xl text-[2rem] font-bold leading-[1.1] sm:mt-6 sm:text-5xl">
        Download YouTube videos, <span className="landing-accent">the easy way</span>
      </motion.h1>

      <motion.p {...rise(2)} className="mt-3 max-w-xl text-[0.95rem] text-muted sm:mt-4 sm:text-lg">
        Install the free Windows app, add the Chrome extension, and send any video to your download queue in one click.
      </motion.p>

      <motion.div {...rise(3)} className="mt-6 flex w-full max-w-md flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
        <Button variant="primary" size="lg" className="sm:min-w-[13.5rem]" onClick={() => setAppPrompt('install')}>
          <MonitorDown className="size-4" aria-hidden /> Download for Windows
        </Button>
        <Button size="lg" className="sm:min-w-[13.5rem]" loading={ext.busy} onClick={() => void ext.get()}>
          {!ext.busy && (ext.done ? <Check className="size-4" aria-hidden /> : <Download className="size-4" aria-hidden />)}
          {ext.done ? 'Extension saved' : 'Get the Chrome extension'}
        </Button>
      </motion.div>

      <motion.ul {...rise(4)} className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5 sm:mt-8 text-sm text-muted">
        {POINTS.map(({ icon: Icon, text }) => (
          <li key={text} className="inline-flex items-center gap-2">
            <Icon className="size-4 flex-none text-accent" aria-hidden /> {text}
          </li>
        ))}
      </motion.ul>
    </main>
  );
}
