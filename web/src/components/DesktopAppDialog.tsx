import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, MonitorDown, X } from 'lucide-react';
import { useStore } from '../store';
import { IconButton } from './ui';

/** Always the newest installer: the file name never changes between releases. */
export const INSTALLER_URL = 'https://github.com/sabirart/YouTubeBitcoin/releases/latest/download/YouTubeBitcoin-Setup.exe';

const isWindows = /Windows/i.test(navigator.userAgent);

/** Shown when YouTube blocks this website's server: the desktop app downloads from the visitor's own connection. */
export default function DesktopAppDialog() {
  const { appPrompt, setAppPrompt } = useStore();
  const [agree, setAgree] = useState(false);
  const close = () => setAppPrompt(false);

  useEffect(() => {
    if (!appPrompt) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAppPrompt(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [appPrompt, setAppPrompt]);

  return (
    <AnimatePresence>
      {appPrompt && (
        <motion.div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby="app-title"
            initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-line/15 bg-surface p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <span className="grid size-11 flex-none place-items-center rounded-xl bg-elevated text-ink"><MonitorDown className="size-5" aria-hidden /></span>
              <IconButton label="Close" onClick={close}><X className="size-5" /></IconButton>
            </div>
            <h2 id="app-title" className="mt-4 text-xl font-semibold">Get the desktop app</h2>
            <p className="mt-2 text-sm text-muted">
              YouTube is blocking this website’s server right now. The free desktop app downloads straight from your own
              internet connection, so it works. Install it once, no setup needed.
            </p>
            <ul className="mt-4 space-y-2 text-sm">
              {['Installs in one click, like any app', 'Same screen you see here', 'Files are saved to your Downloads folder'].map((t) => (
                <li key={t} className="flex items-center gap-2"><Check className="size-4 flex-none text-accent" aria-hidden />{t}</li>
              ))}
            </ul>

            <details className="mt-4 rounded-lg border border-line/15 px-3 py-2 text-sm">
              <summary className="cursor-pointer select-none font-medium">Terms and privacy</summary>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted">
                <li>Use it for personal use only. You are responsible for respecting copyright and YouTube’s terms.</li>
                <li>Downloads happen on your computer. Nothing is uploaded to our website and no account is needed.</li>
                <li>The app stores its settings and temporary files on your computer only.</li>
                <li>Windows may say “Windows protected your PC” because the app is not code-signed yet. Click More info, then Run anyway.</li>
              </ul>
            </details>

            {isWindows ? (
              <>
                <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm">
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-[#ff0000]" />
                  <span>I agree to the terms and privacy notice above.</span>
                </label>
                <a href={agree ? INSTALLER_URL : undefined} aria-disabled={!agree} onClick={(e) => { if (!agree) e.preventDefault(); else setTimeout(close, 400); }}
                  className={`mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition-opacity ${agree ? 'hover:opacity-90' : 'cursor-not-allowed opacity-40'}`}>
                  <MonitorDown className="size-4" aria-hidden /> Download for Windows
                </a>
              </>
            ) : (
              <p className="mt-4 rounded-lg bg-elevated px-3 py-2 text-sm text-muted">The desktop app is for Windows for now. Open this page on a Windows computer to install it.</p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
