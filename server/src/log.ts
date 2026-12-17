// Tiny structured (JSON line) logger for non-request logs.
export function log(level: 'info' | 'warn' | 'error', msg: string, extra: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ level, time: new Date().toISOString(), msg, ...extra });
  (level === 'error' ? console.error : console.log)(line);
}
