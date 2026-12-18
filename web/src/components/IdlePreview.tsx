import { motion } from 'framer-motion';
import { ArrowDown } from 'lucide-react';
import { Card } from './ui';
import { CARD, MEDIA, ROW } from './ResultCard';

/**
 * Minimal placeholder shown on the right while no video is loaded.
 *
 * It occupies exactly the footprint of the result card (the two invisible spacers below reuse the card's own media and
 * row sizes), so the layout is balanced and nothing moves when a link is pasted. The mark is centred in that footprint.
 * When a video loads, the mark eases away (it expands slightly while fading) and the thumbnail card fades in on the same
 * spot, see the crossfade in AddUrlDialog.tsx.
 */
export default function IdlePreview() {
  return (
    <Card className={`${CARD} relative`} aria-hidden>
      {/* Spacers: same sizes as the thumbnail card, so this element is always exactly as large as it. */}
      <div className={`${MEDIA} invisible`} />
      <div className={`${ROW} invisible`} />

      <motion.div
        className="absolute inset-0 grid place-items-center"
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1, transition: { duration: 0.45, delay: 0.1, ease: [0.22, 1, 0.36, 1] } }}
        exit={{ opacity: 0, scale: 1.1, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }}
      >
        <div className="flex flex-col items-center text-center">
          <Mark />
          <p className="mt-5 text-sm font-medium text-ink">Your video will appear here</p>
          <p className="mt-1 text-xs text-muted">Paste a YouTube link to get started</p>
        </div>
      </motion.div>
    </Card>
  );
}

/** Two thin breathing rings around a download arrow. Shared by the preview placeholder and the Home empty state. */
export function Mark({ className }: { className?: string }) {
  return (
    <div className={`relative grid size-32 place-items-center ${className ?? ''}`}>
      <span className="idle-ring absolute inset-0 rounded-full border border-line/[.06]" />
      <span className="idle-ring idle-ring-2 absolute inset-[1.125rem] rounded-full border border-line/10" />
      <span className="relative grid size-14 place-items-center rounded-full border border-line/15 bg-elevated/60 text-muted">
        <ArrowDown className="size-5" strokeWidth={1.75} aria-hidden />
      </span>
    </div>
  );
}
