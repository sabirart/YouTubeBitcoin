import { Card } from './ui';
import { CARD, MEDIA, ROW } from './ResultCard';

/**
 * Animated placeholder shown on the right while no video is loaded.
 * It has exactly the structure and size of the result card: the animation box is the same 16:9 box (same width, same
 * position) that the thumbnail takes after a link is pasted, and the row below it keeps the card the same height.
 */
export default function IdlePreview() {
  return (
    <Card className={CARD} aria-hidden>
      <div className={`${MEDIA} idle-media`}>
        <div className="idle-play"><span /></div>
        <div className="idle-track"><div className="idle-fill" /></div>
      </div>
      <div className={`${ROW} flex items-start justify-between gap-4`}>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="h-5 w-4/5 rounded-lg bg-elevated" />
          <div className="h-4 w-1/3 rounded-lg bg-elevated" />
        </div>
        <div className="h-12 w-28 shrink-0 rounded-lg bg-elevated" />
      </div>
    </Card>
  );
}
