import { useState, useSyncExternalStore } from 'react';
import { MonitorDown } from 'lucide-react';
import { canPrompt, install, isInstalledView, subscribe } from '../lib/install';
import { Button } from './ui';

/** Installs this website as a web app (own window and icon). */
export default function InstallButton({ className }: { className?: string }) {
  const ready = useSyncExternalStore(subscribe, canPrompt);
  const [help, setHelp] = useState(false);
  if (isInstalledView()) return null;
  return (
    <>
      <Button type="button" className={className} onClick={() => (ready ? void install() : setHelp(true))}>
        <MonitorDown className="size-4" aria-hidden /> Install web app
      </Button>
      {help && <p role="status" className="mt-2 px-1 text-xs text-muted">Use the install icon in the address bar, or your browser menu. If you don’t see one, the app may already be installed.</p>}
    </>
  );
}
