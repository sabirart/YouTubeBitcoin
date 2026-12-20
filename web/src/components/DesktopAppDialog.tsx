import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { MonitorDown, X } from 'lucide-react';
import { useStore } from '../store';
import { IconButton } from './ui';

/** Always the newest installer: the file name never changes between releases. */
export const INSTALLER_URL = 'https://github.com/sabirart/YouTubeBitcoin/releases/latest/download/YouTubeBitcoin-Setup.exe';

const isWindows = /Windows/i.test(navigator.userAgent);

const STEPS = [
  { title: 'Download and install', text: 'One click, no setup and no extra software needed.' },
  { title: 'Keep the app open', text: 'It runs quietly on your computer while you use it.' },
  { title: 'Add the Chrome extension', text: 'Press Download on any YouTube video. It goes straight into the app’s queue and is saved to your Downloads folder.' },
];

/**
 * Why a running app can still be unreachable from this page: the browser decides whether a website may talk to a program
 * on the same computer. The message says what to click; it is shown always while waiting for an installed app and as soon
 * as the browser reports the permission as blocked.
 */
function BrowserHint({ blocked }: { blocked: boolean }) {
  return (
    <p role="note" className={`mt-4 rounded-lg px-3 py-2 text-sm ${blocked ? 'bg-accent/10 text-ink' : 'bg-elevated text-muted'}`}>
      {blocked ? 'Your browser is blocking this site from reaching the app on your computer. ' : 'App is open but not connecting? '}
      Allow “Local network access” (also called “Apps on device”) for this site: click the lock icon next to the address,
      open Site settings, set it to Allow, and reload this page. Chrome and Edge ask once; if you chose Block, change it
      there. Browsers that do not offer this (for example Safari) cannot connect: use the app window itself, which works
      without this website.
    </p>
  );
}

/**
 * Shown once per visit when a link is pasted and the desktop app is not running:
 * 'install' = never installed here, 'open' = installed before but not running right now.
 */
export default function DesktopAppDialog() {
  const { appPrompt, appBlocked, setAppPrompt, connectApp, analyze, url, toast } = useStore();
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
        <m.div className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-3 sm:p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <m.div role="dialog" aria-modal="true" aria-labelledby="app-title"
            initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-line/15 bg-surface shadow-xl">
            <div className="scroll-thin min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <h2 id="app-title" className="text-xl font-semibold leading-8 sm:text-2xl">{open ? 'Open the desktop app' : 'Download with the desktop app'}</h2>
              <IconButton label="Close" onClick={close} className="-mr-1.5 flex-none"><X className="size-5" /></IconButton>
            </div>

            {open ? (
              <>
                <p className="mt-3 text-sm text-muted sm:text-[0.95rem]">
                  YouTubeBitcoin is installed on this computer but is not running. Open it from your Desktop or Start menu,
                  and keep it open.
                </p>
                <p className="mt-4 text-sm text-muted">Waiting for the app…</p>
                <BrowserHint blocked={appBlocked} />
              </>
            ) : (
              <>
                <p className="mt-3 text-sm text-muted sm:text-[0.95rem]">
                  YouTube often blocks websites like this one. The free desktop app downloads straight from your own
                  internet connection, so your downloads work reliably.
                </p>

                <ol className="mt-5 space-y-4 sm:mt-6">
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
                    <p className="mt-3 text-center text-xs text-muted">Already installed? Just open YouTubeBitcoin and keep it running.</p>
                    {appBlocked && <BrowserHint blocked />}
                  </>
                ) : (
                  <p className="mt-4 rounded-lg bg-elevated px-3 py-2 text-sm text-muted">The desktop app is for Windows for now. Open this page on a Windows computer to install it.</p>
                )}
              </>
            )}
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
