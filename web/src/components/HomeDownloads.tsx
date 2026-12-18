import { useMemo } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Inbox, Pause, Play, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import DownloadItem from './DownloadItem';
import { Button } from './ui';

/**
 * Home page: the download queue itself (same list, counter and Stop all / Resume all / Clear finished controls the
 * Downloads panel had). With nothing in the queue it only shows an icon and a short message.
 */
export default function HomeDownloads() {
  const jobs = useStore((s) => s.jobs);
  const pauseAll = useStore((s) => s.pauseAll);
  const resumeAll = useStore((s) => s.resumeAll);
  const clearFinished = useStore((s) => s.clearFinished);
  const { running, paused, open, done, finished } = useMemo(() => ({
    running: jobs.some((j) => j.status === 'queued' || j.status === 'fetching' || j.status === 'downloading' || j.status === 'merging'),
    paused: jobs.some((j) => j.status === 'paused'),
    open: jobs.filter((j) => j.status !== 'completed' && j.status !== 'failed').length,
    done: jobs.filter((j) => j.status === 'completed').length,
    finished: jobs.some((j) => j.status === 'completed' || j.status === 'failed'),
  }), [jobs]);

  if (jobs.length === 0) {
    return (
      <main className="mx-auto grid min-h-[calc(100dvh-4.5rem)] w-full max-w-xl place-items-center px-4 pb-20 sm:px-6">
        <section aria-labelledby="queue-empty-title" className="flex flex-col items-center text-center">
          <span className="grid size-16 place-items-center rounded-full border border-line/15 bg-elevated/60 text-muted">
            <Inbox className="size-7" strokeWidth={1.5} aria-hidden />
          </span>
          <h1 id="queue-empty-title" className="mt-5 text-xl font-semibold sm:text-2xl">Your queue is empty</h1>
          <p className="mt-2 max-w-xs text-sm text-muted sm:text-base">Use Add URL to start a download.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-12 pt-4 sm:px-6">
      <section aria-labelledby="queue-title" className="rounded-xl border border-line/10 bg-surface">
        <div className="flex items-center justify-between border-b border-line/10 px-4 py-3 sm:px-5">
          <h1 id="queue-title" className="text-base font-semibold">Downloads<span className="tabular-nums"> <span className="text-muted">|</span> <span>{open > 0 ? `${done}/${jobs.length}` : jobs.length}</span></span></h1>
          <div className="flex items-center gap-2">
            {running || !paused ? (
              <Button type="button" size="sm" disabled={!running} onClick={() => void pauseAll()} aria-label="Stop all downloads">
                <Pause className="size-4" aria-hidden /> <span className="hidden sm:inline">Stop all</span>
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={() => void resumeAll()} aria-label="Resume all downloads">
                <Play className="size-4" aria-hidden /> <span className="hidden sm:inline">Resume all</span>
              </Button>
            )}
            <Button type="button" size="sm" disabled={!finished} onClick={() => void clearFinished()} aria-label="Clear finished downloads">
              <Trash2 className="size-4" aria-hidden /> <span className="hidden sm:inline">Clear finished</span>
            </Button>
          </div>
        </div>
        <div className="px-4 sm:px-5">
          <ul>
            <AnimatePresence initial={false}>
              {jobs.map((j) => <DownloadItem key={j.id} job={j} />)}
            </AnimatePresence>
          </ul>
        </div>
      </section>
    </main>
  );
}
