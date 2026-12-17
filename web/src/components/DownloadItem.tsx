import { motion } from 'framer-motion';
import { AlertCircle, Download, X } from 'lucide-react';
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

export default function DownloadItem({ job }: { job: Job }) {
  const { cancel, save } = useStore();
  const done = job.status === 'completed';
  const failed = job.status === 'failed';
  const pct = Number.isFinite(job.progress) ? Math.max(0, Math.min(100, Math.floor(job.progress))) : 0;
  const waiting = job.status === 'queued' || job.status === 'fetching';
  const size = done ? formatBytes(job.fileSize) : job.total ? `${formatBytes(job.downloaded)} / ${formatBytes(job.total)}` : formatApprox(job.estSize);

  return (
    <motion.li layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
      className="flex gap-3 border-b border-line/10 py-3 last:border-b-0">
      <img src={job.thumbnail} alt="" className="aspect-video w-24 shrink-0 self-start rounded-lg bg-elevated object-cover sm:w-28" />

      <div className="min-w-0 flex-1 text-left">
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{job.title}</h3>

        {done || failed ? (
          failed ? (
            <p className="mt-1 flex items-center gap-1.5 text-sm text-red-600 dark:text-red-400">
              <AlertCircle className="size-3.5 shrink-0" aria-hidden /> {job.error ?? 'Download failed.'}
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted">{job.fileAvailable ? size : 'File expired'}</p>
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
        {done && job.fileAvailable && (
          <IconButton label="Save file again" onClick={() => save(job.id)} className="size-8"><Download className="size-4" /></IconButton>
        )}
        <IconButton label={done || failed ? 'Remove' : 'Cancel download'} onClick={() => void cancel(job.id)} className="size-8"><X className="size-4" /></IconButton>
      </div>
    </motion.li>
  );
}
