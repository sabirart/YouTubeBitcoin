import { Suspense, lazy, useEffect } from 'react';
import { LazyMotion, MotionConfig } from 'framer-motion';
import { IS_DESKTOP, IS_LOCAL_PAGE, useStore } from './store';
import { useEvents } from './lib/useEvents';
import Header from './components/Header';
import HomeDownloads from './components/HomeDownloads';
import AddUrlDialog from './components/AddUrlDialog';
import Toasts from './components/Toasts';
import DesktopAppDialog from './components/DesktopAppDialog';
// Framer Motion's animation engine is loaded as its own small file after the first paint (only the tiny `m` components
// are in the main file), so the page shows up sooner and less JavaScript is kept in memory.
const motionFeatures = () => import('./lib/motionFeatures').then((mod) => mod.default);
const About = lazy(() => import('./components/About'));
const Landing = lazy(() => import('./components/Landing'));

/** The public website is only a landing page; the downloader itself (link box, formats, queue) is the desktop app. */
const LANDING_ONLY = !IS_DESKTOP && !IS_LOCAL_PAGE;

export default function App() {
  useEvents();
  const { page } = useStore();
  // Back/forward buttons and typed #about links switch the page without reloading.
  useEffect(() => {
    const sync = () => useStore.setState({ page: location.hash === '#about' ? 'about' : 'home' });
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync); };
  }, []);
  // Nobody sees a hidden or minimised window: stop its CSS animations (pulsing rings, shimmer, stripes) so they cost no CPU.
  useEffect(() => {
    const sync = () => document.documentElement.toggleAttribute('data-hidden', document.hidden);
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);
  return (
    <LazyMotion features={motionFeatures} strict>
    <MotionConfig reducedMotion="user">
      <Header />
      {page === 'about' ? <Suspense fallback={null}><About /></Suspense> : LANDING_ONLY ? <Suspense fallback={null}><Landing /></Suspense> : <HomeDownloads />}
      {!LANDING_ONLY && <AddUrlDialog />}
      <DesktopAppDialog />
      <Toasts />
    </MotionConfig>
    </LazyMotion>
  );
}
