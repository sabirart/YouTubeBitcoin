import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MonitorDown, X } from 'lucide-react';
import { useStore } from '../store';
import { IconButton } from './ui';

/** Always the newest installer: the file name never changes between releases. */
export const INSTALLER_URL = 'https://github.com/sabirart/YouTubeBitcoin/releases/latest/download/YouTubeBitcoin-Setup.exe';

const isWindows = /Windows/i.test(navigator.userAgent);

const STEPS = [
  { title: 'Download and install', text: 'One click, no setup and no extra software needed.' },
  { title: 'Keep the app open', text: 'It runs quietly on your computer while you use it.' },
  { title: 'Come back and paste your link', text: 'This page finds the app by itself and downloads through it. Files are saved to your Downloads folder.' },
];

/**
 * Shown once per visit when a link is pasted and the desktop app is not running:
 * 'install' = never installed here, 'open' = installed before but not running right now.
 */
export default function DesktopAppDialog() {
  const { appPrompt, setAppPrompt, connectApp, analyze, url, toast } = useStore();
  const [agree, setAgree] = useState(false);
  const close = () => setAppPrompt(null);

  useEffect(() => {
    if (!appPrompt) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAppPrompt(null); };
    document.addEventListener('keydown', esc);
    // While this is open, notice when the app gets installed and started, then carry on with the pasted link.
    const timer = setInterval(async () => {
      if (await connectApp()) {
        setAppPrompt(null);
        toast('success', 'Desktop app connected.');
        if (url.trim()) void analyze(url);
      }
    }, 3000);
    return () => { document.removeEventListener('keydown', esc); clearInterval(timer); };
  }, [appPrompt, setAppPrompt, connectApp, analyze, url, toast]);

  const open = appPrompt === 'open';

  return (
    <AnimatePresence>
      {appPrompt && (
        <motion.div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <motion.div role="dialog" aria-modal="true" aria-labelledby="app-title"
            initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-line/15 bg-surface p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <span className="grid size-11 flex-none place-items-center rounded-xl bg-elevated text-ink"><MonitorDown className="size-5" aria-hidden /></span>
              <IconButton label="Close" onClick={close}><X className="size-5" /></IconButton>
            </div>

            {open ? (
              <>
                <h2 id="app-title" className="mt-4 text-xl font-semibold">Open the desktop app</h2>
                <p className="mt-2 text-sm text-muted">
                  YouTubeBitcoin is installed on this computer but is not running. Open it from your Desktop or Start menu,
                  keep it open, then paste your link again. This page connects to it by itself.
                </p>
                <p className="mt-4 text-sm text-muted">Waiting for the app…</p>
              </>
            ) : (
              <>
                <h2 id="app-title" className="mt-4 text-xl font-semibold">Download with the desktop app</h2>
                <p className="mt-2 text-sm text-muted">
                  YouTube often blocks websites like this one. The free desktop app downloads straight from your own
                  internet connection, so your downloads work reliably.
                </p>

                <ol className="mt-5 space-y-4">
                  {STEPS.map((s, i) => (
                    <li key={s.title} className="flex gap-3">
                      <span className="grid size-6 flex-none place-items-center rounded-full bg-elevated text-xs font-semibold text-ink">{i + 1}</span>
                      <div>
                        <p className="text-sm font-semibold leading-6">{s.title}</p>
                        <p className="text-sm text-muted">{s.text}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                <details className="mt-5 rounded-lg border border-line/15 px-3 py-2 text-sm">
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
                      <span>I agree to the terms and privacy notice.</span>
                    </label>
                    <a href={agree ? INSTALLER_URL : undefined} aria-disabled={!agree}
                      onClick={(e) => { if (!agree) e.preventDefault(); }}
                      className={`mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition-opacity ${agree ? 'hover:opacity-90' : 'cursor-not-allowed opacity-40'}`}>
                      <MonitorDown className="size-4" aria-hidden /> Download for Windows
                    </a>
                    <p className="mt-3 text-center text-xs text-muted">Already installed? Open YouTubeBitcoin, then paste your link again.</p>
                  </>
                ) : (
                  <p className="mt-4 rounded-lg bg-elevated px-3 py-2 text-sm text-muted">The desktop app is for Windows for now. Open this page on a Windows computer to install it.</p>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
