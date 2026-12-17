/** Keeps the browser's install prompt so our own button can open it. */
type Prompt = Event & { prompt: () => Promise<unknown> };
let saved: Prompt | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); saved = e as Prompt; emit(); });
window.addEventListener('appinstalled', () => { saved = null; emit(); });

export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const canPrompt = () => saved !== null;
/** True inside the installed web app or the Windows helper window. */
export const isInstalledView = () => matchMedia('(display-mode: standalone)').matches || navigator.userAgent.includes('Electron');

export async function install(): Promise<void> {
  const p = saved;
  saved = null;
  await p?.prompt();
  emit();
}
