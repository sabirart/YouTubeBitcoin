import { memo } from 'react';
import { motion } from 'framer-motion';
import { AlertCircle, ArrowDownToLine, Download, FolderOpen, RotateCw, X } from 'lucide-react';
import { useStore } from '../store';
import type { Job } from '../types';
import { cn, formatApprox, formatBytes, formatEta, formatSpeed } from '../lib/utils';
import { IconButton } from './ui';

function statusText(j: Job): string {
  switch (j.status) {
    case 'queued': return j.error ?? 'Waiting…';
    case 'fetching': return 'Preparing…';
    case 'paused': return 'Paused';
    case 'downloading': return 'Downloading';
    case 'merging': return j.format === 'mp3' || j.format === 'm4a' ? 'Converting…' : 'Merging…';
    default: return '';
  }
}

/** Half-white play triangle: no circle, no backdrop, just the shape. */
function PlayMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-8 opacity-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)] transition-opacity duration-150 group-hover/thumb:opacity-100 group-focus-within/thumb:opacity-100">
      <path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.4-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5Z" fill="rgba(255,255,255,0.5)" />
    </svg>
  );
}

function DownloadItem({ job }: { job: Job }) {
  // One small selector per action: a progress tick of another download must not re-render this row.
  const cancel = useStore((s) => s.cancel);
  const save = useStore((s) => s.save);
  const play = useStore((s) => s.play);
  const reveal = useStore((s) => s.reveal);
  const retry = useStore((s) => s.retry);
  const redownload = useStore((s) => s.redownload);

  const done = job.status === 'completed';
  const failed = job.status === 'failed';
  const pct = Number.isFinite(job.progress) ? Math.max(0, Math.min(100, Math.floor(job.progress))) : 0;
  const waiting = job.status === 'queued' || job.status === 'fetching';
  const size = done ? formatBytes(job.fileSize) : job.total ? `${formatBytes(job.downloaded)} / ${formatBytes(job.total)}` : formatApprox(job.estSize);

  const canPlay = done && job.fileAvailable && job.saved;   // finished, and the file is really on this PC
  const gone = done && !job.fileAvailable;                  // finished, but the file was deleted (or expired)

  return (
    <motion.li initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 5.5rem' }}
      className="flex gap-3 border-b border-line/10 py-3 last:border-b-0">
      <div className="group/thumb relative aspect-video w-24 shrink-0 self-start overflow-hidden rounded-lg bg-elevated sm:w-28">
        <img src={job.thumbnail} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
        {/* Only a finished download can be played; nothing shows while it is still downloading. */}
        {canPlay && (
          <button type="button" aria-label="Play video" title="Play" onClick={() => void play(job.id)}
            className="absolute inset-0 grid cursor-pointer place-items-center outline-none">
            <PlayMark />
          </button>
        )}
        {gone && (
          <button type="button" aria-label="Download again" title="Download again" onClick={() => void redownload(job.id)}
            className="absolute inset-0 grid cursor-pointer place-items-center outline-none">
            <ArrowDownToLine aria-hidden className="size-7 text-white/50 opacity-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)] transition-opacity duration-150 group-hover/thumb:opacity-100 group-focus-within/thumb:opacity-100" />
          </button>
        )}
      </div>

      <div className="min-w-0 flex-1 text-left">
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{job.title}</h3>

        {done || failed ? (
          failed ? (
            <p className="mt-1 flex items-center gap-1 whitespace-nowrap text-xs text-red-600 dark:text-red-400" title={job.error ?? 'Download failed.'}>
              <AlertCircle className="size-3 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{job.error ?? 'Download failed.'}</span>
              {pct > 0 && <span className="shrink-0 text-muted tabular-nums">· resumes at {pct}%</span>}
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted">{job.fileAvailable ? size : job.saved ? 'File deleted from this PC' : 'File expired'}</p>
          )
        ) : (
          <div className="mt-2">
            <div className="h-1.5 overflow-hidden rounded-full bg-elevated" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Download progress">
              <div
                className={cn('h-full rounded-full bg-accent transition-[width] duration-200', (waiting || job.status === 'merging') && 'stripes')}
                style={{ width: `${job.status === 'merging' ? 100 : waiting ? Math.max(pct, 4) : pct}%` }}
              />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-sm text-muted tabular-nums">
              <span className="flex items-center gap-x-3">
                <span className="font-semibold text-ink">{job.status === 'merging' ? 100 : pct}%</span>
                {(job.status === 'downloading' ? formatSpeed(job.speed) : statusText(job)) && <span>{job.status === 'downloading' ? formatSpeed(job.speed) : statusText(job)}</span>}
              </span>
              <span className="flex items-center gap-x-3">
                {size && <span>{size}</span>}
                {job.status === 'downloading' && formatEta(job.eta) && <span className="min-w-[2.5rem] text-right">{formatEta(job.eta)}</span>}
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="flex shrink-0 items-start gap-1">
        {canPlay && (
          <IconButton label="Show in folder" title="Show in folder" onClick={() => void reveal(job.id)} className="size-8"><FolderOpen className="size-4" /></IconButton>
        )}
        {done && job.fileAvailable && !job.saved && (
          <IconButton label="Save file" title="Save file" onClick={() => save(job.id)} className="size-8"><Download className="size-4" /></IconButton>
        )}
        {gone && (
          <IconButton label="Download again" title="Download again" onClick={() => void redownload(job.id)} className="size-8"><Download className="size-4" /></IconButton>
        )}
        {failed && (
          <IconButton label="Retry" title="Retry" onClick={() => void retry(job.id)} className="size-8"><RotateCw className="size-4" /></IconButton>
        )}
        <IconButton label={done || failed ? 'Remove' : 'Cancel download'} title={done || failed ? 'Remove' : 'Cancel download'} onClick={() => void cancel(job.id)} className="size-8"><X className="size-4" /></IconButton>
      </div>
    </motion.li>
  );
}

export default memo(DownloadItem);
