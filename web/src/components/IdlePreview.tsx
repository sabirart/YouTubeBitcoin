import { Card } from './ui';
import { CARD, MEDIA } from './ResultCard';

/** Animated placeholder shown on the right while no video is loaded. Same size as the result card. */
export default function IdlePreview() {
  return (
    <Card className={CARD}>
      {/* Taller than the 16:9 media by exactly the gap + row below it, so the card matches the result card. */}
      <div
        className={`${MEDIA} idle-media`}
        style={{ boxSizing: 'content-box', paddingTop: 'calc((1rem + 4.75rem) / 2)', paddingBottom: 'calc((1rem + 4.75rem) / 2)' }}
      >
        <div className="idle-play"><span /></div>
        <div className="idle-track"><div className="idle-fill" /></div>
      </div>
    </Card>
  );
}
