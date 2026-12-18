import { Suspense, lazy, useEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { IS_DESKTOP, IS_LOCAL_PAGE, useStore } from './store';
import { useEvents } from './lib/useEvents';
import Header from './components/Header';
import HomeDownloads from './components/HomeDownloads';
import AddUrlDialog from './components/AddUrlDialog';
import Toasts from './components/Toasts';
import DesktopAppDialog from './components/DesktopAppDialog';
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
  return (
    <MotionConfig reducedMotion="user">
      <Header />
      {page === 'about' ? <Suspense fallback={null}><About /></Suspense> : LANDING_ONLY ? <Suspense fallback={null}><Landing /></Suspense> : <HomeDownloads />}
      {!LANDING_ONLY && <AddUrlDialog />}
      <DesktopAppDialog />
      <Toasts />
    </MotionConfig>
  );
}
