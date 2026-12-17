import { useStore } from '../store';
import type { PlaylistInfo, VideoInfo } from '../types';
import { formatApprox } from '../lib/utils';
import { FORMAT_SHORT, isAudio, mp3Size, parseKey, pickQuality, qualitiesFor, resolveFormat, sizeKey } from '../lib/quality';
import { Button, Card, Skeleton } from './ui';

// Idle, loading and result cards share this exact structure so they are always the same size:
// media (16:9) + one row (title and channel on the left, download button on the right).
export const MEDIA = 'aspect-video w-full overflow-hidden rounded-lg';
export const ROW = 'h-[4.75rem]';
export const CARD = 'flex flex-col gap-4 p-4 sm:p-5';

export function ResultSkeleton() {
  return (
    <Card className={CARD} aria-busy="true" aria-label="Loading video details">
      <Skeleton className={MEDIA} />
      <div className={`${ROW} flex items-start justify-between gap-4`}>
        <div className="min-w-0 flex-1 space-y-3">
          <Skeleton className="h-5 w-4/5" />
          <Skeleton className="h-4 w-1/3" />
        </div>
        <Skeleton className="h-12 w-28 shrink-0" />
      </div>
    </Card>
  );
}

/** Small pulsing bar shown where a number is still being worked out (instead of a made-up value). */
const Placeholder = () => <span aria-hidden className="inline-block h-3 w-14 animate-pulse rounded bg-elevated align-middle" />;

export default function ResultCard({ info }: { info: VideoInfo }) {
  const { prefs, start, starting, formats } = useStore();
  const format = resolveFormat(info, prefs.format); // a format this video does not have falls back to one it has
  const audio = isAudio(format);
  const fmt = FORMAT_SHORT[format];

  // What the card says is only what is really known. Until the real format list is here nothing about quality is claimed.
  const loading = formats === 'loading';
  const failed = formats === 'error';
  const q = audio || formats !== 'ready' ? null : pickQuality(qualitiesFor(info, format), parseKey(prefs.quality));
  const unavailable = !audio && formats === 'ready' && !q;
  const canDownload = audio || !!q || loading;

  const est = audio
    ? (format === 'mp3' ? mp3Size(info.duration, prefs.kbps) : info.audio.m4a)
    : q?.sizes[sizeKey(format)] ?? null;
  const label = audio ? (format === 'mp3' ? `${fmt} ${prefs.kbps} kbps` : fmt) : q ? `${fmt} · ${q.label}` : fmt;
  const sizeText = est ? ` · ${formatApprox(est)}` : '';
  const detailText = unavailable ? 'No streams' : failed && !audio ? `${fmt} · Quality unavailable` : loading && !audio ? `${fmt} · ${parseKey(prefs.quality).res}p` : `${label}${sizeText}`;
  const waitingForSize = loading && audio && !est;

  return (
    <Card className={CARD}>
      <div className={`relative ${MEDIA}`}>
        <img src={info.thumbnail} alt="" className="h-full w-full bg-elevated object-cover" />
      </div>
      <div className={`${ROW} flex items-start justify-between gap-4 text-left`}>
        <div className="min-w-0 flex-1 overflow-hidden">
          <h2 className="line-clamp-2 text-lg font-semibold leading-snug">{info.title}</h2>
          <p className="mt-1 truncate text-sm text-muted" aria-live="polite">
            {info.channel} · {detailText}{waitingForSize && <> · <Placeholder /></>}
          </p>
        </div>
        <Button variant="primary" size="lg" onClick={() => void start()} loading={starting} disabled={!canDownload}
          aria-label={canDownload ? `Download ${detailText}` : `Download not available: ${detailText}`}
          className="shrink-0 px-5">
          {!starting && 'Download'}
        </Button>
      </div>
    </Card>
  );
}

export function PlaylistCard({ info }: { info: PlaylistInfo }) {
  const { prefs, start, starting } = useStore();
  const audio = isAudio(prefs.format);
  const fmt = FORMAT_SHORT[prefs.format];
  const label = audio ? (prefs.format === 'mp3' ? `${fmt} ${prefs.kbps} kbps` : fmt) : `${fmt} · up to ${parseKey(prefs.quality).res}p`;
  const detail = `${info.count} ${info.count === 1 ? 'video' : 'videos'} · ${label}`;
  return (
    <Card className={CARD}>
      <div className={`relative ${MEDIA}`}>
        <img src={info.thumbnail} alt="" className="h-full w-full bg-elevated object-cover" />
        <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-xs font-medium text-white">Playlist · {info.count}</span>
      </div>
      <div className={`${ROW} flex items-start justify-between gap-4 text-left`}>
        <div className="min-w-0 flex-1 overflow-hidden">
          <h2 className="line-clamp-2 text-lg font-semibold leading-snug">{info.title}</h2>
          <p className="mt-1 truncate text-sm text-muted">{info.channel} · {detail}</p>
        </div>
        <Button variant="primary" size="lg" onClick={() => void start()} loading={starting}
          aria-label={`Download ${detail}`} className="shrink-0 px-5">
          {!starting && 'Download'}
        </Button>
      </div>
    </Card>
  );
}
