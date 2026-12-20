import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { Check, Chrome, Download, Home, Info, Menu, Moon, Plus, Sun, X } from 'lucide-react';
import { api, extensionUrl } from '../lib/api';
import { cn } from '../lib/utils';
import WindowControls from './WindowControls';
import { IS_DESKTOP, IS_LOCAL_PAGE, clickLink, useStore } from '../store';
import { Button, IconButton } from './ui';
import Brand, { YtIcon } from './Brand';
import Popover from './Popover';

/** The public website only has Home and About in its top bar; the app (desktop or local page) gets the toolbar below. */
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
    <Button type="button" variant="primary" className={className} loading={busy} onClick={() => void get()}>
      {!busy && (done ? <Check className="size-4" aria-hidden /> : <Download className="size-4" aria-hidden />)}
      {done ? 'Saved' : 'Download'}
    </Button>
  );
}

/* ------------------------------------------------------------------ the app (desktop window or local page) */

/** Square toolbar button; `active` is the pressed look while its window or page is open. */
function BarButton({ label, active, className, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button type="button" aria-label={label} data-tip={label}
      className={cn('grid h-9 w-10 flex-none place-items-center rounded-md text-ink transition-colors hover:bg-line/10', active && 'bg-line/[0.06]', className)}
      {...rest} />
  );
}

function AppBar() {
  const { theme, toggleTheme, addOpen, setAddOpen, page, setPage } = useStore();
  const [extOpen, setExtOpen] = useState(false);
  const goto = (p: 'home' | 'about') => () => { setAddOpen(false); setExtOpen(false); setPage(p); };

  return (
    <>
      {/* Desktop app: the whole top strip (edge to edge) can drag the window. */}
      {IS_DESKTOP && <div className="app-drag fixed inset-x-0 top-0 z-0 h-12" aria-hidden />}
      <header className={cn('grid h-12 w-full grid-cols-[1fr_auto_1fr] items-center', IS_DESKTOP && 'app-drag relative z-10', 'pl-4 pr-1')}>
        <span className="inline-flex select-none items-center gap-2.5 justify-self-start text-[15px]">
          <YtIcon className="text-[26px]" />
          <span className="hidden min-[480px]:inline">YouTubeBitcoin</span>
        </span>

        {/* All the icons sit together in the middle of the bar, evenly spaced. */}
        <div className="flex items-center gap-x-1">
          <BarButton label="Home" active={page === 'home'} aria-current={page === 'home' ? 'page' : undefined} onClick={goto('home')}>
            <Home className="size-[18px]" aria-hidden />
          </BarButton>
          <BarButton id="add-url-trigger" label="Add URL" active={addOpen} aria-haspopup="dialog" aria-expanded={addOpen}
            onClick={() => { setExtOpen(false); setAddOpen(!addOpen); }}>
            <Plus className="size-5" aria-hidden />
          </BarButton>
          <BarButton id="extension-trigger" label="Chrome extension" active={extOpen} aria-haspopup="dialog" aria-expanded={extOpen}
            onClick={() => { setAddOpen(false); setExtOpen((v) => !v); }}>
            <Chrome className="size-[18px]" strokeWidth={1.75} aria-hidden />
          </BarButton>
          <BarButton label="About" active={page === 'about'} aria-current={page === 'about' ? 'page' : undefined} onClick={goto('about')}>
            <Info className="size-[18px]" aria-hidden />
          </BarButton>
          <BarButton label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggleTheme}>
            {theme === 'dark' ? <Sun className="size-[18px]" aria-hidden /> : <Moon className="size-[18px]" aria-hidden />}
          </BarButton>
        </div>

        <div className="flex items-center justify-self-end">{IS_DESKTOP && <WindowControls />}</div>
      </header>

      <Popover open={extOpen} onClose={() => setExtOpen(false)} anchorId="extension-trigger" title="Chrome extension" widthRem={24}>
        <p className="text-sm text-muted">Download videos in one click from YouTube.</p>
        <p className="mt-2 text-sm text-muted">Saves to your Downloads folder.</p>
        <SaveButton className="mt-5 h-11 w-full" />
      </Popover>
    </>
  );
}

/* ------------------------------------------------------------------ the public website (landing page only) */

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

/** Mobile: three-line button on the right that opens Home and About. */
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
          <m.nav aria-label="Menu" {...fade} style={{ transformOrigin: 'top right' }}
            className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-line/15 bg-surface py-1 shadow-lg">
            <a href="/" onClick={go('home')} className={cn(row, page === 'home' ? 'text-ink' : 'text-muted')}>Home</a>
            <a href="#about" onClick={go('about')} className={cn(row, page === 'about' ? 'text-ink' : 'text-muted')}>About</a>
          </m.nav>
        )}
      </AnimatePresence>
    </div>
  );
}

function WebsiteBar() {
  const { theme, toggleTheme, page, setPage } = useStore();
  const go = (p: 'home' | 'about') => (e: React.MouseEvent) => { e.preventDefault(); setPage(p); };
  return (
    <header className="mx-auto flex h-[4.5rem] w-full max-w-xl items-center gap-x-1 px-4 sm:gap-x-2 sm:px-6 lg:max-w-screen-2xl lg:px-[44px]">
      <a href="/" onClick={go('home')} aria-label="YouTubeBitcoin home" className="text-xl font-bold tracking-tight sm:text-2xl">
        <Brand />
      </a>
      <nav aria-label="Main" className="ml-4 hidden items-center sm:flex lg:ml-8">
        <a href="/" onClick={go('home')} aria-current={page === 'home' ? 'page' : undefined} className={cn(navItem, page === 'home' ? 'text-ink' : 'text-muted')}>Home</a>
        <a href="#about" onClick={go('about')} aria-current={page === 'about' ? 'page' : undefined} className={cn(navItem, page === 'about' ? 'text-ink' : 'text-muted')}>About</a>
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <IconButton label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={toggleTheme}>
          {theme === 'dark' ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
        </IconButton>
        <MobileMenu />
      </div>
    </header>
  );
}

export default function Header() {
  return IS_WEBSITE ? <WebsiteBar /> : <AppBar />;
}
