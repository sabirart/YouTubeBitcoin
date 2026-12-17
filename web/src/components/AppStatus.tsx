import { useState } from 'react';
import { appState, connectApp, disconnectApp, supported } from '../lib/local';

export default function AppStatus() {
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');
  if (!supported) return null;
  const connect = async () => { setStatus('busy'); if (!(await connectApp())) setStatus('failed'); };
  return (
    <div role="status" className="fixed bottom-3 left-3 z-40 max-w-[18rem] rounded-lg border border-neutral-500/30 bg-white px-3 py-2 text-xs text-neutral-800 shadow-lg dark:bg-neutral-900 dark:text-neutral-200">
      {appState === 'on' ? (
        <>Using the app on this PC. <button type="button" className="underline" onClick={disconnectApp}>Stop</button></>
      ) : (
        <>
          {appState === 'missing' && 'The app isn’t running. '}
          <button type="button" className="underline disabled:opacity-50" disabled={status === 'busy'} onClick={() => void connect()}>
            {status === 'busy' ? 'Connecting…' : 'Use the installed app'}
          </button>
          {status === 'failed' && <p className="mt-1">Couldn’t connect. Open the app, allow local network access for this site, then try again.</p>}
          {appState === 'missing' && <> · <button type="button" className="underline" onClick={disconnectApp}>Stop using it</button></>}
        </>
      )}
    </div>
  );
}
