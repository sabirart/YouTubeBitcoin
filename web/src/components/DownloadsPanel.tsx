import { useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Pause, Play, Trash2, X } from 'lucide-react';
import { useStore } from '../store';
import DownloadItem from './DownloadItem';
import { Button, IconButton } from './ui';

export default function DownloadsPanel() {
  const panelOpen = useStore((s) => s.panelOpen);
  const setPanel = useStore((s) => s.setPanel);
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

  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(false); };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [panelOpen, setPanel]);

  return (
    <AnimatePresence>
      {panelOpen && (
        <motion.div
          className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-3 sm:p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setPanel(false); }}
        >
          <motion.div
            role="dialog" aria-modal="true" aria-label="Downloads"
            className="flex h-[min(44rem,85dvh)] w-full max-w-3xl flex-col rounded-xl border border-line/15 bg-surface"
            initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            <div className="flex items-center justify-between border-b border-line/10 px-4 py-3 sm:px-5">
              <h2 className="text-base font-semibold">Downloads{jobs.length > 0 && <span className="tabular-nums"> <span className="text-muted">|</span> <span>{open > 0 ? `${done}/${jobs.length}` : jobs.length}</span></span>}</h2>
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
                <IconButton label="Close" onClick={() => setPanel(false)} className="size-8"><X className="size-4" /></IconButton>
              </div>
            </div>
            <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 sm:px-5">
              {jobs.length === 0 ? (
                <p className="grid h-full min-h-[12rem] place-items-center text-sm text-muted">No downloads yet.</p>
              ) : (
                <ul>
                  <AnimatePresence initial={false}>
                    {jobs.map((j) => <DownloadItem key={j.id} job={j} />)}
                  </AnimatePresence>
                </ul>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
