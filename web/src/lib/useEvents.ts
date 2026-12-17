import { useEffect } from 'react';
import { useStore } from '../store';
import { eventsUrl } from './api';

/** Subscribes to the server's SSE stream (auto-reconnects) and feeds the store. */
export function useEvents(): void {
  const appBase = useStore((st) => st.appBase);
  useEffect(() => {
    const s = useStore.getState;
    const es = new EventSource(eventsUrl());
    const on = (name: string, fn: (d: any) => void) =>
      es.addEventListener(name, (e) => { try { fn(JSON.parse((e as MessageEvent).data)); } catch { /* ignore */ } });
    on('snapshot', (d) => s().applySnapshot(d.jobs));
    on('job', (d) => s().upsertJob(d));
    on('removed', (d) => s().dropJob(d.id));
    return () => es.close();
  }, [appBase]);
}
