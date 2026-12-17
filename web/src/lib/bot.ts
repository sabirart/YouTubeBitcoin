/** Set VITE_INSTALLER_URL on the website only. Unset (e.g. inside the desktop app) means no popup. */
export const INSTALLER_URL: string = import.meta.env.VITE_INSTALLER_URL || '';
export const BOT_EVENT = 'yt-bot-blocked';

/** Opens the popup for a bot-check error. Returns true if it did. Windows visitors only. */
export function reportBot(message: string): boolean {
  if (!INSTALLER_URL || !/Windows/.test(navigator.userAgent) || !message.includes('YouTube is blocking this server')) return false;
  window.dispatchEvent(new Event(BOT_EVENT));
  return true;
}
