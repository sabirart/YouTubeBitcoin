import { useStore } from '../store';
import type { PlaylistInfo, Result, VideoInfo } from '../types';
import { formatApprox, formatDuration } from '../lib/utils';
import { FORMAT_SHORT, isAudio, mp3Size, pickQuality, qualitiesFor, resolveFormat, sizeKey, wantFor } from '../lib/quality';
import { Button, Skeleton } from './ui';

const THUMB = 'aspect-video w-[8.375rem] shrink-0 overflow-hidden rounded-md bg-elevated';

/** Loading placeholder with the same footprint as the preview. */
export function PreviewSkeleton() {
  return (
    <div className="flex items-center gap-4" aria-busy="true" aria-label="Loading video details">
      <Skeleton className={THUMB} />
      <div className="min-w-0 flex-1 space-y-3">
        <Skeleton className="h-5 w-4/5" />
        <Skeleton className="h-4 w-1/3" />
      </div>
    </div>
  );
}

/** What was found: thumbnail, title, channel and duration (or the number of videos of a playlist). */
export function PreviewCard({ info }: { info: Result }) {
  const meta = info.type === 'video'
    ? [info.channel, formatDuration(info.duration)].filter(Boolean).join(' · ')
    : [info.channel, `${info.count} ${info.count === 1 ? 'video' : 'videos'}`].filter(Boolean).join(' · ');
  return (
    <div className="flex items-center gap-4 text-left">
      <img src={info.thumbnail} alt="" className={`${THUMB} object-cover`} />
      <div className="min-w-0 flex-1">
        <h3 className="line-clamp-2 text-base font-semibold leading-snug">{info.title}</h3>
        <p className="mt-1 truncate text-sm text-muted">{meta}</p>
      </div>
    </div>
  );
}

function videoDetail(info: VideoInfo, prefs: ReturnType<typeof useStore.getState>['prefs'], formats: ReturnType<typeof useStore.getState>['formats']) {
  const format = resolveFormat(info, prefs.format); // a format this video does not have falls back to one it has
  const audio = isAudio(format);
  const fmt = FORMAT_SHORT[format];
  const loading = formats === 'loading';
  const failed = formats === 'error';
  const q = audio || formats !== 'ready' ? null : pickQuality(qualitiesFor(info, format), wantFor(format, prefs.quality));
  const unavailable = !audio && formats === 'ready' && !q;
  const canDownload = audio || !!q || loading;
  const est = audio
    ? (format === 'mp3' ? mp3Size(info.duration, prefs.kbps) : info.audio.m4a)
    : q?.sizes[sizeKey(format)] ?? null;
  const label = audio ? (format === 'mp3' ? `${fmt} ${prefs.kbps} kbps` : fmt) : q ? `${fmt} · ${q.label}` : fmt;
  const detail = unavailable ? 'No streams' : failed && !audio ? `${fmt} · Quality unavailable` : loading && !audio ? `${fmt} · ${wantFor(format, prefs.quality).res}p` : label;
  return { canDownload, est, detail };
}

/** "Download · ≈ 436 MB". Only what is really known is promised: until the real quality list is here no size is shown. */
export function DownloadButton({ onStarted }: { onStarted?: () => void }) {
  const result = useStore((s) => s.result);
  const prefs = useStore((s) => s.prefs);
  const formats = useStore((s) => s.formats);
  const starting = useStore((s) => s.starting);
  const start = useStore((s) => s.start);

  let canDownload = false;
  let est: number | null = null;
  let detail = '';
  if (result?.type === 'video') ({ canDownload, est, detail } = videoDetail(result, prefs, formats));
  else if (result?.type === 'playlist') {
    const pl: PlaylistInfo = result;
    canDownload = true;
    detail = `${pl.count} ${pl.count === 1 ? 'video' : 'videos'} · ${FORMAT_SHORT[prefs.format]}`;
  }

  const go = async () => {
    await start();
    // A successful start clears the link box; a failure or "already downloading" keeps the preview, so the window stays open.
    if (!useStore.getState().result) onStarted?.();
  };

  return (
    <Button
      type="button" variant="primary" size="lg" className="h-11 shrink-0 px-5 font-semibold"
      loading={starting} disabled={!result || !canDownload} onClick={() => void go()}
      aria-label={!result ? 'Download' : canDownload ? `Download ${detail}${est ? `, about ${formatApprox(est).replace('≈ ', '')}` : ''}` : `Download not available: ${detail}`}
    >
      {!starting && (est ? `Download · ${formatApprox(est)}` : 'Download')}
    </Button>
  );
}
