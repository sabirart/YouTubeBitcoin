import { useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Inbox, Pause, Play, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import DownloadItem from './DownloadItem';
import { Button } from './ui';

/**
 * Home page: only the download queue. Heading row ("Downloads", Stop all, Clear all) above one card with a row per
 * download. Adding a link happens in the Add URL window under the + button in the top bar.
 */
export default function HomeDownloads() {
  const jobs = useStore((s) => s.jobs);
  const pauseAll = useStore((s) => s.pauseAll);
  const resumeAll = useStore((s) => s.resumeAll);
  const clearAll = useStore((s) => s.clearAll);
  const { running, paused } = useMemo(() => ({
    running: jobs.some((j) => j.status === 'queued' || j.status === 'fetching' || j.status === 'downloading' || j.status === 'merging'),
    paused: jobs.some((j) => j.status === 'paused'),
  }), [jobs]);

  if (jobs.length === 0) {
    return (
      <main className="grid h-[calc(100dvh-3rem)] w-full place-items-center overflow-hidden px-[var(--gutter)] pb-16">
        <section aria-labelledby="queue-empty-title" className="flex flex-col items-center text-center">
          <Inbox className="size-10 text-muted" strokeWidth={1.5} aria-hidden />
          <h1 id="queue-empty-title" className="mt-4 text-xl font-semibold">Your queue is empty</h1>
          <p className="mt-1 text-sm text-muted">Use the + button in the top bar to add a URL.</p>
        </section>
      </main>
    );
  }

  // Exactly one window tall: the page itself never scrolls. The heading row stays put and only the list scrolls.
  return (
    <main className="flex h-[calc(100dvh-3rem)] w-full flex-col overflow-hidden px-[var(--gutter)] pb-6 pt-4">
      <div className="flex flex-none items-center justify-between gap-3 pb-4">
        <h1 id="queue-title" className="text-xl font-semibold">Downloads</h1>
        <div className="flex items-center gap-2">
          {running || !paused ? (
            <Button type="button" size="sm" className="h-9" disabled={!running} onClick={() => void pauseAll()} aria-label="Stop all downloads" data-tip="Stop downloads">
              <Pause className="size-4" aria-hidden /> Stop all
            </Button>
          ) : (
            <Button type="button" size="sm" className="h-9" onClick={() => void resumeAll()} aria-label="Resume all downloads" data-tip="Resume downloads">
              <Play className="size-4" aria-hidden /> Resume all
            </Button>
          )}
          <Button type="button" size="sm" className="h-9" onClick={() => void clearAll()} aria-label="Clear all downloads" data-tip="Clear queue">
            <Trash2 className="size-4" aria-hidden /> Clear all
          </Button>
        </div>
      </div>
      <section aria-labelledby="queue-title" className="flex min-h-0 max-h-full flex-col overflow-hidden rounded-xl border border-line/10 bg-surface">
        <ul className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          <AnimatePresence initial={false}>
            {jobs.map((j) => <DownloadItem key={j.id} job={j} />)}
          </AnimatePresence>
        </ul>
      </section>
    </main>
  );
}
