import { useEffect, useState } from 'react';
import { connectApp } from '../lib/local';
import { BOT_EVENT, INSTALLER_URL } from '../lib/bot';

export default function BotPopup() {
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener(BOT_EVENT, show);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener(BOT_EVENT, show); window.removeEventListener('keydown', esc); };
  }, []);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/60 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="bot-title" className="w-full max-w-md rounded-2xl bg-white p-6 text-sm text-neutral-800 shadow-2xl dark:bg-neutral-900 dark:text-neutral-200">
        <h2 id="bot-title" className="text-lg font-semibold">YouTube blocked our server</h2>
        <p className="mt-2">YouTube is asking our website to prove it isn’t a bot. Our free Windows helper downloads over your own internet connection, where this happens much less often.</p>
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>Download only videos you own or have permission to download.</li>
          <li>The helper doesn’t read your browser’s cookies or ask for your Google login.</li>
          <li>This website keeps a few settings in your browser’s storage.</li>
          <li>Windows may show a warning: choose More info, then Run anyway.</li>
        </ul>
        <label className="mt-4 flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>I accept these terms and the storage described above.</span>
        </label>
        <button type="button" className="mt-3 underline" onClick={() => void connectApp().then((ok) => { if (!ok) setOpen(false); })}>Already installed the helper? Connect</button>
        <div className="mt-5 flex justify-end gap-2">
          <button autoFocus type="button" className="rounded-lg px-4 py-2" onClick={() => setOpen(false)}>Not now</button>
          {agreed
            ? <a href={INSTALLER_URL} className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white" onClick={() => setOpen(false)}>Download for Windows</a>
            : <span aria-disabled="true" className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white opacity-40">Download for Windows</span>}
        </div>
      </div>
    </div>
  );
}
