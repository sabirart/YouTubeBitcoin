import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../lib/utils';

export type MenuEntry = { label: string; disabled?: boolean; onSelect: () => void } | 'separator';

interface Props {
  /** Where the pointer was (viewport coordinates). The menu moves itself inside the window if it would not fit. */
  x: number;
  y: number;
  items: MenuEntry[];
  onClose: (returnFocus: boolean) => void;
}

/** Windows-style right-click menu: text only, disabled entries dull, arrow keys / Home / End / Enter / Esc work. */
export default function ContextMenu({ x, y, items, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const enabled = items.flatMap((it, i) => (it !== 'separator' && !it.disabled ? [i] : []));
  const [active, setActive] = useState<number>(-1); // nothing is highlighted until the pointer or the arrow keys pick an entry

  // Keep the menu fully inside the window, then take the keyboard focus.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    });
    el.focus({ preventScroll: true });
  }, [x, y]);

  useEffect(() => {
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) onClose(false); };
    const away = () => onClose(false);
    document.addEventListener('mousedown', down);
    window.addEventListener('blur', away);
    window.addEventListener('resize', away);
    window.addEventListener('scroll', away, true);
    return () => {
      document.removeEventListener('mousedown', down);
      window.removeEventListener('blur', away);
      window.removeEventListener('resize', away);
      window.removeEventListener('scroll', away, true);
    };
  }, [onClose]);

  const choose = (i: number) => {
    const it = items[i];
    if (it === 'separator' || it.disabled) return;
    onClose(true);
    it.onSelect();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true); return; }
    if (e.key === 'Tab') { onClose(false); return; }
    if (!enabled.length) return;
    const at = enabled.indexOf(active);
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(enabled[(at + 1) % enabled.length]); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(enabled[at <= 0 ? enabled.length - 1 : at - 1]); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(enabled[0]); }
    else if (e.key === 'End') { e.preventDefault(); setActive(enabled[enabled.length - 1]); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (active >= 0) choose(active); }
  };

  return (
    <div
      ref={box} role="menu" tabIndex={-1} aria-label="Download actions" aria-activedescendant={active >= 0 ? `ctx-${active}` : undefined}
      onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}
      style={pos}
      className="app-nodrag fixed z-50 w-64 select-none rounded-lg border border-line/15 bg-[rgb(var(--menu))] p-1 shadow-[0_8px_30px_rgba(0,0,0,0.22)] outline-none"
    >
      {items.map((it, i) =>
        it === 'separator' ? (
          <div key={i} role="separator" className="mx-2 my-1 h-px bg-line/15" />
        ) : (
          <div
            key={it.label} id={`ctx-${i}`} role="menuitem" aria-disabled={it.disabled || undefined}
            onMouseEnter={() => { if (!it.disabled) setActive(i); }}
            onMouseLeave={() => setActive((a) => (a === i ? -1 : a))}
            onClick={() => choose(i)}
            className={cn(
              'flex h-9 items-center rounded-md px-3 text-[15px]',
              it.disabled ? 'cursor-default text-ink/35' : 'cursor-pointer text-ink',
              i === active && !it.disabled && 'bg-line/10',
            )}
          >
            {it.label}
          </div>
        ),
      )}
    </div>
  );
}
