import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Download, Menu, Moon, Sun, X } from 'lucide-react';
import { api, extensionUrl } from '../lib/api';
import { cn } from '../lib/utils';
import WindowControls from './WindowControls';
import { IS_DESKTOP, IS_LOCAL_PAGE, clickLink, useStore } from '../store';
import { Button, IconButton } from './ui';
import Brand from './Brand';

/** The public website only has Home and About in its top bar; the Extension menu belongs to the desktop app and the local page. */
const IS_WEBSITE = !IS_DESKTOP && !IS_LOCAL_PAGE;

const navItem = 'inline-flex h-9 select-none items-center gap-1 px-3 text-sm font-medium transition-colors hover:text-ink';

/** Saves the extension zip into the Downloads folder (done by the server, so no browser download). */
export function useExtensionSave() {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const toast = useStore((s) => s.toast);
  async function get() {
    setBusy(true);
    try {
      const r = await api.saveExtension();
      setDone(true);
      toast('success', `Saved ${r.name} to ${r.folder}`);
      setTimeout(() => setDone(false), 4000);
    } catch (e) {
      if ((e as { status?: number }).status === 409) { clickLink(extensionUrl); return; }
      toast('error', (e as Error).message || 'Couldn’t save the extension.');
    } finally { setBusy(false); }
  }
  return { busy, done, get };
}

function SaveButton({ className }: { className?: string }) {
  const { busy, done, get } = useExtensionSave();
  return (
    <Button type="button" className={className} loading={busy} onClick={() => void get()}>
      {!busy && (done ? <Check className="size-4" aria-hidden /> : <Download className="size-4" aria-hidden />)}
      {done ? 'Saved' : 'Download'}
    </Button>
  );
}

/** Closes `onClose` on an outside click or Escape while `open`. */
function useDismiss(open: boolean, ref: React.RefObject<HTMLElement>, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open, ref, onClose]);
}

const fade = {
  initial: { opacity: 0, y: -6, scale: 0.98 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: -6, scale: 0.98 },
  transition: { duration: 0.16, ease: 'easeOut' },
} as const;

/** Desktop "Extension" link with its small dropdown. */
function ExtensionMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, box, () => setOpen(false));
  return (
    <div ref={box} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className={cn(navItem, open ? 'text-ink' : 'text-muted')}>
        Extension
        <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="menu" {...fade} style={{ transformOrigin: 'top left' }}
            className="absolute left-0 top-full z-50 mt-2 w-60 rounded-xl border border-line/15 bg-surface p-3 shadow-lg">
            <p className="px-1 text-sm text-muted">Download videos in one click from YouTube.</p>
            <SaveButton className="mt-3 w-full" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Mobile: three-line button on the right that opens the same links. */
function MobileMenu() {
  const { page, setPage } = useStore();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useDismiss(open, box, () => setOpen(false));
  const row = 'flex h-11 w-full items-center px-4 text-left text-sm font-medium transition-colors hover:text-ink';
  const go = (p: 'home' | 'about') => (e: React.MouseEvent) => { e.preventDefault(); setPage(p); setOpen(false); };
  return (
    <div ref={box} className="relative sm:hidden">
      <IconButton label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? <X className="size-5" /> : <Menu className="size-5" />}
      </IconButton>
      <AnimatePresence>
        {open && (
          <motion.nav aria-label="Menu" {...fade} style={{ transformOrigin: 'top right' }}
            className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-line/15 bg-surface py-1 shadow-lg">
            <a href="/" onClick={go('home')} className={cn(row, page === 'home' ? 'text-ink' : 'text-muted')}>Home</a>
            <a href="#about" onClick={go('about')} className={cn(row, page === 'about' ? 'text-ink' : 'text-muted')}>About</a>
            {!IS_WEBSITE && (
              <div className="border-t border-line/15 px-4 pb-3 pt-3">
                <p className="mb-2 text-sm font-medium text-muted">Extension</p>
                <SaveButton className="w-full" />
              </div>
            )}
          </motion.nav>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function Header() {
  const { theme, toggleTheme, jobs, setPanel, queuedPing, page, setPage } = useStore();
  const active = jobs.filter((j) => j.status !== 'completed' && j.status !== 'failed').length;
  const done = jobs.filter((j) => j.status === 'completed').length;
  const count = active > 0 ? `${done}/${jobs.length}` : String(jobs.length);
  const go = (p: 'home' | 'about') => (e: React.MouseEvent) => { e.preventDefault(); setPage(p); };
  // The public website no longer downloads anything itself: the queue lives in the desktop app.
  const showDownloads = IS_DESKTOP || IS_LOCAL_PAGE;
  return (
    <>
    {/* Desktop app: the whole top strip (edge to edge) can drag the window. */}
    {IS_DESKTOP && <div className="app-drag fixed inset-x-0 top-0 z-0 h-[4.5rem]" aria-hidden />}
    <header className={cn('flex h-[4.5rem] w-full items-center gap-x-1 sm:gap-x-2', IS_DESKTOP ? 'app-drag relative z-10 pl-3 pr-1 sm:pl-6 sm:pr-2' : 'mx-auto max-w-xl px-4 sm:px-6 lg:max-w-screen-2xl lg:px-[44px]')}>
      <a href="/" onClick={go('home')} aria-label="YouTubeBitcoin home" className="text-xl font-bold tracking-tight sm:text-2xl">
        <Brand />
      </a>
      <nav aria-label="Main" className="ml-4 hidden items-center sm:flex lg:ml-8">
        <a href="/" onClick={go('home')} aria-current={page === 'home' ? 'page' : undefined} className={cn(navItem, page === 'home' ? 'text-ink' : 'text-muted')}>Home</a>
        {!IS_WEBSITE && <ExtensionMenu />}
        <a href="#about" onClick={go('about')} aria-current={page === 'about' ? 'page' : undefined} className={cn(navItem, page === 'about' ? 'text-ink' : 'text-muted')}>About</a>
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <IconButton label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggleTheme}>
          {theme === 'dark' ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
        </IconButton>
        {showDownloads && <Button type="button" onClick={() => setPanel(true)} aria-label={jobs.length ? `Open downloads (${count})` : 'Open downloads'} className="relative !border-transparent hover:!border-line/30">
          <Download className="size-[18px]" aria-hidden />
          <span className="hidden sm:inline">Downloads</span>
          {jobs.length > 0 && (
            <>
              <span className="text-muted/50" aria-hidden>|</span>
              <span className="tabular-nums">{count}</span>
            </>
          )}
          {queuedPing > 0 && <span key={queuedPing} className="queue-ring" aria-hidden />}
        </Button>}
        <MobileMenu />
      </div>
      {IS_DESKTOP && <WindowControls />}
    </header>
    </>
  );
}
