import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useStore } from '../store';
import { cn } from '../lib/utils';
import Hero from './Hero';
import IdlePreview from './IdlePreview';
import ResultCard, { PlaylistCard, ResultSkeleton } from './ResultCard';
import { IconButton } from './ui';

/**
 * The whole download interface in one large overlay: heading, link box, format and resolution dropdowns, the preview /
 * thumbnail card with its Download button, and the queue count. Opened by the "Add URL" button (or by pasting a link on
 * the Home page).
 *
 * It stays mounted while closed (only hidden), so a pasted link, its analysis and the chosen settings survive closing
 * and reopening exactly like they survived on the old Home page.
 */
export default function AddUrlDialog() {
  const open = useStore((s) => s.addOpen);
  const setAddOpen = useStore((s) => s.setAddOpen);
  const analyzing = useStore((s) => s.analyzing);
  const result = useStore((s) => s.result);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // The desktop-app dialog sits on top of this one: Escape closes only the top window.
      if (useStore.getState().appPrompt) return;
      setAddOpen(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, setAddOpen]);

  return (
    <div
      className={cn(
        'fixed inset-0 z-40 grid place-items-center bg-black/50 p-3 transition-[opacity,visibility] duration-200 sm:p-6',
        open ? 'visible opacity-100' : 'invisible pointer-events-none opacity-0',
      )}
      onMouseDown={(e) => { if (e.target === e.currentTarget) setAddOpen(false); }}
    >
      <div
        role="dialog" aria-modal="true" aria-label="Add URL" aria-hidden={!open}
        className={cn(
          'flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-line/15 bg-bg shadow-2xl transition-transform duration-200 ease-out',
          open ? 'scale-100' : 'scale-95',
        )}
      >
        <div className="flex h-14 flex-none items-center justify-between border-b border-line/10 px-5 sm:px-8 lg:px-10">
          <h2 className="text-sm font-semibold">Add URL</h2>
          <IconButton label="Close" onClick={() => setAddOpen(false)} className="size-9"><X className="size-5" /></IconButton>
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
          {/* Same two columns as the old Home page: the form on the left, the preview / thumbnail card (max 34rem) on the right. */}
          <div className="grid w-full grid-cols-1 content-start gap-8 p-5 sm:p-8 lg:min-h-[33rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)] lg:content-center lg:items-center lg:gap-12 lg:p-10">
            <div className="min-w-0">
              <Hero />
            </div>

            <div className="relative min-w-0 w-full lg:max-w-[34rem] lg:justify-self-end">
              {/* Idle mark, loading skeleton and thumbnail card all have the same size and position. Each new one fades in on top of the
                  previous one, which stays fully visible until the new one has arrived (delayed exit), so the card edge never flickers or jumps. */}
              <AnimatePresence mode="popLayout" initial={false}>
                {analyzing ? (
                  <motion.div key="skeleton" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.3, ease: 'easeOut' } }} exit={{ opacity: 0, transition: { duration: 0.15, delay: 0.3 } }}><ResultSkeleton /></motion.div>
                ) : result ? (
                  <motion.div key={result.type === 'video' ? result.videoId : result.listId} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.35, ease: 'easeOut' } }} exit={{ opacity: 0, transition: { duration: 0.15, delay: 0.35 } }}>
                    {result.type === 'video' ? <ResultCard info={result} /> : <PlaylistCard info={result} />}
                  </motion.div>
                ) : (
                  // The empty preview is decoration: on small screens it would only push the page down.
                  <motion.div key="idle" className="hidden lg:block" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.3, ease: 'easeOut' } }} exit={{ opacity: 0, transition: { duration: 0.15, delay: 0.3 } }}><IdlePreview /></motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
