import { Suspense, lazy, useEffect } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { IS_DESKTOP, IS_LOCAL_PAGE, useStore } from './store';
import { useEvents } from './lib/useEvents';
import Header from './components/Header';
import Hero from './components/Hero';
import ResultCard, { PlaylistCard, ResultSkeleton } from './components/ResultCard';
import DownloadsPanel from './components/DownloadsPanel';
import Toasts from './components/Toasts';
import IdlePreview from './components/IdlePreview';
import DesktopAppDialog from './components/DesktopAppDialog';
const About = lazy(() => import('./components/About'));
const Landing = lazy(() => import('./components/Landing'));

/** The public website is only a landing page; the downloader itself (link box, formats, queue) is the desktop app. */
const LANDING_ONLY = !IS_DESKTOP && !IS_LOCAL_PAGE;

export default function App() {
  useEvents();
  const { analyzing, result, page } = useStore();
  // Back/forward buttons and typed #about links switch the page without reloading.
  useEffect(() => {
    const sync = () => useStore.setState({ page: location.hash === '#about' ? 'about' : 'home' });
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync); };
  }, []);
  return (
    <MotionConfig reducedMotion="user">
      <Header />
      {page === 'about' ? <Suspense fallback={null}><About /></Suspense> : LANDING_ONLY ? <Suspense fallback={null}><Landing /></Suspense> : (
      <main className="mx-auto grid min-h-[calc(100dvh-4.5rem)] w-full max-w-xl lg:max-w-screen-2xl grid-cols-1 content-start gap-10 px-4 pb-12 pt-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)] lg:content-center lg:items-center lg:gap-16 lg:px-[44px] lg:pt-0">
        <div className="min-w-0">
          <Hero />
        </div>

        <div className="min-w-0 w-full lg:max-w-[34rem] lg:justify-self-end">
          <AnimatePresence mode="wait">
            {analyzing ? (
              <motion.div key="skeleton" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><ResultSkeleton /></motion.div>
            ) : result ? (
              <motion.div key={result.type === 'video' ? result.videoId : result.listId} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                {result.type === 'video' ? <ResultCard info={result} /> : <PlaylistCard info={result} />}
              </motion.div>
            ) : (
              // The empty preview is decoration: on small screens it would only push the page down.
              <motion.div key="idle" className="hidden lg:block" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><IdlePreview /></motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>
      )}
      {!LANDING_ONLY && <DownloadsPanel />}
      <DesktopAppDialog />
      <Toasts />
    </MotionConfig>
  );
}
