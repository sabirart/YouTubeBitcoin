import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { m } from 'framer-motion';
import { Film, FolderOpen, X } from 'lucide-react';
import { api, thumbUrl } from '../lib/api';
import { useStore } from '../store';
import type { Job } from '../types';
import { isAudio } from '../lib/quality';
import { cn, formatApprox, formatBytes, formatEta, formatSpeed } from '../lib/utils';
import ContextMenu from './ContextMenu';
import type { MenuEntry } from './ContextMenu';

/** "98.0 MB" reads as "98 MB". */
const bytes = (n: number | null | undefined) => formatBytes(n).replace(/\.0 /, ' ');

const RED_TEXT = 'text-[#dc2626] dark:text-[#f87171]';

function stateText(j: Job): string {
  switch (j.status) {
    case 'queued': return j.error ?? 'Waiting…';
    case 'fetching': return 'Preparing…';
    case 'paused': return 'Stopped';
    case 'merging': return j.format === 'mp3' || j.format === 'm4a' ? 'Converting…' : 'Merging…';
    default: return '';
  }
}

/** Thin full-width progress bar. */
function Bar({ pct, grey }: { pct: number; grey?: boolean }) {
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Download progress"
      className="mt-2 h-1 overflow-hidden rounded-full bg-elevated">
      <div className={cn('h-full rounded-full transition-[width] duration-200', grey ? 'bg-muted/50' : 'bg-accent')} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Bare icon button: no background and no border, only the icon itself gets darker on hover. */
function IconAction({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} data-tip={label} data-tip-pos="row" disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      onDoubleClick={(e) => e.stopPropagation()}
      className="grid size-8 place-items-center text-muted transition-colors hover:text-ink disabled:cursor-default disabled:opacity-30 disabled:hover:text-muted">
      {children}
    </button>
  );
}

/** The queue picture: the small copy saved on this computer first (so it shows with no internet), YouTube's own picture if there is none yet. */
function Thumb({ job }: { job: Job }) {
  const local = thumbUrl(job.videoId);
  const [src, setSrc] = useState(local ?? job.thumbnail);
  const [loaded, setLoaded] = useState(false);
  const [dead, setDead] = useState(!(local ?? job.thumbnail)); // no picture at all: the placeholder stays, without the loading sweep
  const img = useRef<HTMLImageElement>(null);
  // A picture that is already in the browser's cache can finish before React listens for it.
  useEffect(() => { if (img.current?.complete && img.current.naturalWidth > 0) setLoaded(true); }, []);
  return (
    <div className="relative h-[54px] w-24 shrink-0 overflow-hidden rounded-md bg-elevated">
      {/* Placeholder while the picture loads: soft gradient, a film icon and a light sweep. */}
      <div aria-hidden className={cn('absolute inset-0 grid place-items-center bg-gradient-to-br from-line/[0.07] to-line/[0.02] transition-opacity duration-300', loaded ? 'opacity-0' : 'opacity-100')}>
        <Film className="size-6 text-muted/60" strokeWidth={1.5} />
        {!loaded && !dead && <span className="thumb-sweep absolute inset-0" />}
      </div>
      {src && (
        <img ref={img} src={src} alt="" width={96} height={54} loading="lazy" decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => { if (src !== job.thumbnail && job.thumbnail) setSrc(job.thumbnail); else setDead(true); }}
          className={cn('absolute inset-0 h-full w-full object-cover transition-opacity duration-300', loaded ? 'opacity-100' : 'opacity-0')} />
      )}
    </div>
  );
}

function DownloadItem({ job }: { job: Job }) {
  // One small selector per action: a progress tick of another download must not re-render this row.
  const cancel = useStore((s) => s.cancel);
  const play = useStore((s) => s.play);
  const reveal = useStore((s) => s.reveal);
  const retry = useStore((s) => s.retry);
  const redownload = useStore((s) => s.redownload);
  const pauseAll = useStore((s) => s.pauseAll);
  const resumeAll = useStore((s) => s.resumeAll);
  const upsertJob = useStore((s) => s.upsertJob);
  const toast = useStore((s) => s.toast);
  const convertMp3 = useStore((s) => s.convertMp3);

  const row = useRef<HTMLLIElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const done = job.status === 'completed';
  const failed = job.status === 'failed';
  const stopped = job.status === 'paused';
  const waiting = job.status === 'queued' || job.status === 'fetching';
  const running = waiting || job.status === 'downloading' || job.status === 'merging';
  const pct = Number.isFinite(job.progress) ? Math.max(0, Math.min(100, Math.floor(job.progress))) : 0;
  const shownPct = job.status === 'merging' ? 100 : pct;
  const size = done ? bytes(job.fileSize) : job.total ? `${bytes(job.downloaded)} / ${bytes(job.total)}` : formatApprox(job.estSize).replace(/\.0 /, ' ');

  const fileThere = done && job.fileAvailable && job.saved; // Play and File Location only work when the file exists on this PC
  const fileGone = done && !job.fileAvailable;

  // Re-Download: a finished file that was deleted uses the app's own "download again"; anything else queues the same video,
  // format and quality as a new download and replaces this row once it is queued.
  const reDownload = async () => {
    try {
      if (fileGone) { await redownload(job.id); return; }
      const { jobs } = await api.start(job.url, job.format, { res: job.res, hfr: job.hfr, hdr: job.hdr, kbps: job.kbps });
      jobs.forEach((j) => upsertJob(j));
      void cancel(job.id);
    } catch (e) { toast('error', (e as Error).message); }
  };

  const isVideo = !isAudio(job.format) && !/\.(mp3|m4a)$/i.test(job.fileName ?? '');

  const copyUrl = async () => {
    try { await navigator.clipboard.writeText(job.url); }
    catch { // clipboard API blocked: fall back to a hidden text box
      const t = document.createElement('textarea');
      t.value = job.url; t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      t.remove();
    }
    toast('success', 'URL copied');
  };

  const allItems: MenuEntry[] = [
    { label: 'Play', disabled: !fileThere, onSelect: () => void play(job.id) },
    { label: 'Resume', disabled: !(stopped || failed), onSelect: () => void (failed ? retry(job.id) : resumeAll()) },
    { label: 'Stop', disabled: !running, onSelect: () => void pauseAll() },
    // Only for video files (never for MP3 / audio files); dull until the finished file is on this PC.
    ...(isVideo ? [{ label: 'Convert to MP3', disabled: !fileThere, onSelect: () => void convertMp3(job.id) }] : []),
    'separator',
    { label: 'Re-Download', disabled: !(done || failed), onSelect: () => void reDownload() },
    { label: 'File Location', disabled: !fileThere, onSelect: () => void reveal(job.id) },
    { label: 'Copy URL', onSelect: () => void copyUrl() },
    'separator',
    { label: 'Remove', onSelect: () => void cancel(job.id) },
  ];

  // Only entries that can be used right now are shown; separators are tidied so none is left at an end or doubled.
  const items = allItems
    .filter((it) => it === 'separator' || !it.disabled)
    .filter((it, i, arr) => !(it === 'separator' && (i === 0 || i === arr.length - 1 || arr[i - 1] === 'separator')));

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    let { clientX: x, clientY: y } = e;
    if (!x && !y && row.current) { // opened from the keyboard (Menu key or Shift+F10)
      const r = row.current.getBoundingClientRect();
      x = r.left + 32; y = r.top + r.height / 2;
    }
    setMenu({ x, y });
  };

  // The hover glow follows the pointer inside the row (see .row-glow in index.css): it appears right under the pointer and
  // then eases after it, so it never sweeps in from the side.
  const glow = useRef({ x: 0, y: 0, tx: 0, ty: 0, raf: 0 });
  const paintGlow = () => {
    const g = glow.current, el = row.current;
    if (!el) { g.raf = 0; return; }
    g.x += (g.tx - g.x) * 0.22; g.y += (g.ty - g.y) * 0.22;
    el.style.setProperty('--mx', `${g.x.toFixed(1)}px`);
    el.style.setProperty('--my', `${g.y.toFixed(1)}px`);
    g.raf = Math.abs(g.tx - g.x) > 0.3 || Math.abs(g.ty - g.y) > 0.3 ? requestAnimationFrame(paintGlow) : 0;
  };
  const aimGlow = (e: React.MouseEvent<HTMLLIElement>, jump: boolean) => {
    if (menu) return; // the context menu is inside this row for React: keep the glow where it was
    const g = glow.current, r = e.currentTarget.getBoundingClientRect();
    g.tx = e.clientX - r.left; g.ty = e.clientY - r.top;
    if (jump) { g.x = g.tx; g.y = g.ty; }
    if (!g.raf) g.raf = requestAnimationFrame(paintGlow);
  };
  useEffect(() => () => cancelAnimationFrame(glow.current.raf), []);

  const closeMenu = (returnFocus: boolean) => { setMenu(null); if (returnFocus) row.current?.focus(); };

  let middle: React.ReactNode;
  if (failed) {
    const reason = job.error ?? 'Download failed.';
    const sofar = job.downloaded > 0 ? ` · ${bytes(job.downloaded)}${job.total ? ` of ${bytes(job.total)}` : ''}` : '';
    middle = (
      <>
        <p className={cn('mt-0.5 truncate text-sm', RED_TEXT)} title={`${reason}${sofar}`}>Failed · {reason}{sofar}</p>
        <Bar pct={pct} grey />
      </>
    );
  } else if (done) {
    middle = (
      <p className="mt-0.5 truncate text-sm text-muted">
        {job.fileAvailable ? (job.saved ? `${size} · Saved to Downloads` : size) : job.saved ? 'File deleted from this PC' : 'File expired'}
      </p>
    );
  } else {
    const left = [size, job.status === 'downloading' ? formatSpeed(job.speed) : stateText(job)].filter(Boolean).join(' · ');
    const eta = job.status === 'downloading' ? formatEta(job.eta) : '';
    middle = (
      <>
        <div className="mt-0.5 flex items-baseline justify-between gap-4 text-sm tabular-nums text-muted">
          <span className="min-w-0 truncate">{left}</span>
          {eta && <span className="shrink-0">{eta} left</span>}
        </div>
        <Bar pct={job.status === 'merging' ? 100 : waiting ? Math.max(pct, 4) : pct} grey={stopped} />
      </>
    );
  }

  return (
    <m.li
      ref={row} tabIndex={0}
      onContextMenu={openMenu}
      onMouseEnter={(e) => aimGlow(e, true)} onMouseMove={(e) => aimGlow(e, false)}
      data-menu={menu ? '' : undefined}
      onDoubleClick={() => { if (fileThere) void play(job.id); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget && fileThere) void play(job.id); }}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 5rem' }}
      className={cn('row-glow relative isolate flex select-none items-center gap-4 border-b border-line/10 min-h-[5rem] px-5 py-3 last:border-b-0 focus-visible:[outline-offset:-2px]', menu && 'bg-line/[0.09] dark:bg-line/5')}
    >
      <span aria-hidden className="row-line row-line-top" />
      <span aria-hidden className="row-line row-line-bottom" />
      <Thumb job={job} />

      <div className="min-w-0 flex-1 text-left">
        <h3 className="truncate text-base font-semibold leading-5">{job.title}</h3>
        {middle}
      </div>

      {/* Fixed-width slot on the right, so every row lines up: the percentage while it downloads, two icons once it is finished or failed. */}
      <div className="flex h-8 w-[4.5rem] shrink-0 items-center justify-end">
        {done || failed ? (
          <>
            <IconAction label="File Location" disabled={!fileThere} onClick={() => void reveal(job.id)}>
              <FolderOpen className="size-[18px]" aria-hidden />
            </IconAction>
            <IconAction label="Remove" onClick={() => void cancel(job.id)}>
              <X className="size-5" aria-hidden />
            </IconAction>
          </>
        ) : (
          <span className={cn('pr-1 text-lg font-semibold tabular-nums', waiting || stopped ? 'text-muted' : 'text-ink')}>{shownPct}%</span>
        )}
      </div>

      {menu && createPortal(<ContextMenu x={menu.x} y={menu.y} items={items} onClose={closeMenu} />, document.body)}
    </m.li>
  );
}

export default memo(DownloadItem);
