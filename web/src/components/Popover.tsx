import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/utils';
import { useStore } from '../store';
import { IconButton } from './ui';

interface Props {
  open: boolean;
  /** Called when the window should close (outside click, Esc, X). Esc and X also hand the focus back to the toolbar button. */
  onClose: () => void;
  /** id of the toolbar button this window hangs under; the pointer aims at it. */
  anchorId: string;
  title: string;
  /** Width in rem on a wide window (it shrinks to fit a narrow one). */
  widthRem: number;
  children: ReactNode;
}

/**
 * Small window under a toolbar button (Add URL, Chrome extension). It is centred under its icon (moved back inside
 * only when the window is too narrow) and its pointer is aimed at the centre of the icon.
 * Closes on an outside click or Esc. It stays mounted while closed (hidden), so what was typed in it survives.
 */
export default function Popover({ open, onClose, anchorId, title, widthRem, children }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(56);
  const [left, setLeft] = useState(0);
  const [arrowX, setArrowX] = useState(0);

  const measure = useCallback(() => {
    const anchor = document.getElementById(anchorId);
    const box = panel.current;
    if (!anchor || !box) return;
    const r = anchor.getBoundingClientRect();
    setTop(Math.round(r.bottom + 12));
    // Centred under its icon; only when that would leave the window is it moved back inside (12px margin).
    const centre = r.left + r.width / 2;
    const x = Math.round(Math.max(12, Math.min(centre - box.offsetWidth / 2, window.innerWidth - box.offsetWidth - 12)));
    setLeft(x);
    setArrowX(Math.round(centre - x - 8)); // 7 = half the pointer, 1 = the panel border
  }, [anchorId]);

  useLayoutEffect(() => {
    if (!open) return;
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, measure]);

  const close = useCallback((returnFocus: boolean) => {
    onClose();
    if (returnFocus) document.getElementById(anchorId)?.focus();
  }, [onClose, anchorId]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t || panel.current?.contains(t)) return;
      if (document.getElementById(anchorId)?.contains(t)) return;                    // the toolbar button toggles it itself
      if (t.closest('[role="listbox"], [role="dialog"][aria-modal="true"]')) return; // dropdown lists live in <body>; the app prompt sits on top
      close(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (useStore.getState().appPrompt) return;                                      // the app prompt closes first
      close(true);
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open, anchorId, close]);

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={title}
      aria-hidden={!open}
      style={{ top, left, width: `min(${widthRem}rem, calc(100vw - 24px))` }}
      className={cn(
        'app-nodrag fixed z-40 rounded-2xl border border-line/15 bg-surface shadow-[0_8px_30px_rgba(0,0,0,0.18)] transition-[opacity,transform,visibility] duration-150 ease-out',
        open ? 'visible translate-y-0 opacity-100' : 'invisible pointer-events-none -translate-y-1 opacity-0',
      )}
    >
      {/* Pointer: a rotated square whose top and left edges form the arrow head. */}
      <span aria-hidden className="absolute -top-[7px] size-3.5 rotate-45 rounded-tl-[3px] border-l border-t border-line/15 bg-surface" style={{ left: arrowX }} />
      <div className="scroll-thin overflow-y-auto p-5" style={{ maxHeight: `calc(100dvh - ${top}px - 12px)` }}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <IconButton label="Close" data-tip={undefined} onClick={() => close(true)} className="-mr-2 size-8 rounded-md hover:bg-line/10"><X className="size-5" /></IconButton>
        </div>
        {children}
      </div>
    </div>
  );
}
