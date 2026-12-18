import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';

const base = 'grid h-8 w-8 place-items-center sm:w-10 rounded-md text-muted transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-accent/60';

/** Slim minimise / maximise / close buttons for the desktop app (the window has no native title bar). */
export default function WindowControls() {
  const [maximized, setMaximized] = useState(true);
  useEffect(() => {
    const app = window.desktopApp;
    if (!app) return;
    void app.isMaximized().then(setMaximized).catch(() => {});
    return app.onMaximizeChange(setMaximized);
  }, []);
  const app = window.desktopApp;
  if (!app) return null;
  return (
    <div className="ml-1 flex items-center gap-0.5 border-l border-line/15 pl-2 sm:pl-3" role="group" aria-label="Window controls">
      <button type="button" aria-label="Minimise" title="Minimise" onClick={app.minimize} className={`${base} hover:bg-line/10 hover:text-ink`}>
        <Minus className="size-4" aria-hidden />
      </button>
      <button type="button" aria-label={maximized ? 'Restore' : 'Maximise'} title={maximized ? 'Restore' : 'Maximise'} onClick={app.toggleMaximize} className={`${base} hover:bg-line/10 hover:text-ink`}>
        {maximized ? <Copy className="size-[15px] -scale-x-100" aria-hidden /> : <Square className="size-[14px]" aria-hidden />}
      </button>
      <button type="button" aria-label="Close" title="Close" onClick={app.close} className={`${base} hover:bg-[#e81123] hover:text-white`}>
        <X className="size-[18px]" aria-hidden />
      </button>
    </div>
  );
}
