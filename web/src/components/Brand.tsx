import { cn } from '../lib/utils';

/** The YouTube play badge, sized in em so it scales with the text next to it. */
export function YtIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 150 106" aria-hidden className={cn('inline-block h-[0.74em] w-auto flex-none', className)}>
      <rect width="150" height="106" rx="26" fill="#ff0000" />
      <path d="M60 31v44l38-22z" fill="#fff" />
    </svg>
  );
}

/** Site name: YouTube icon + "Bitcoin". Inherits the surrounding font size. */
export default function Brand({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-[0.22em] whitespace-nowrap align-baseline', className)}>
      <YtIcon />
      <span className="text-ink">Bitcoin</span>
    </span>
  );
}
