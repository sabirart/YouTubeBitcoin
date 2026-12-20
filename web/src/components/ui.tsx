import { Children, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ButtonHTMLAttributes, KeyboardEvent, ReactNode } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';

type Variant = 'primary' | 'secondary' | 'ghost';
const variants: Record<Variant, string> = {
  primary: 'bg-accent text-white hover:bg-accent/90 active:bg-accent/80',
  secondary: 'border border-line/15 bg-surface text-ink hover:bg-line/5 active:bg-line/10',
  ghost: 'text-muted hover:text-ink hover:bg-line/10',
};

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }
/** Round loading ring. Its only transform is the rotation, so it spins around its own centre. */
export function Spinner({ className }: { className?: string }) {
  return <span role="status" aria-label="Loading" className={cn('spinner', className)} />;
}

export function Button({ variant = 'secondary', size = 'md', loading, className, children, disabled, ...rest }: BtnProps) {
  const sizes = { sm: 'h-8 px-3 text-sm gap-1.5', md: 'h-10 px-4 text-sm gap-2', lg: 'h-12 px-6 text-sm gap-2' };
  return (
    <button
      disabled={disabled || loading}
      className={cn('inline-flex select-none items-center justify-center rounded-md font-medium transition-colors disabled:pointer-events-none disabled:opacity-50', sizes[size], variants[variant], className)}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function IconButton({ label, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      aria-label={label}
      data-tip={label}
      className={cn('inline-grid size-10 place-items-center rounded-lg text-muted transition-colors hover:text-ink disabled:opacity-40', className)}
      {...rest}
    >
      {children}
    </button>
  );
}

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('rounded-xl border border-line/10 bg-surface', className)} {...p} />
);
export const Skeleton = ({ className }: { className?: string }) => (
  <div aria-hidden className={cn('shimmer rounded-lg', className)} />
);

export function Checkbox({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  return (
    <label className={cn('inline-flex cursor-pointer select-none items-center gap-2 text-sm text-muted hover:text-ink', className)}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="check size-4 cursor-pointer rounded" />
      <span>{label}</span>
    </label>
  );
}

type SelectChange = { target: { value: string } };
interface SelectProps { label: string; value: string | number; onChange?: (e: SelectChange) => void; disabled?: boolean; loading?: boolean; className?: string; children?: ReactNode }

/** Custom dropdown (same colours and hover as before): the arrow sits close to the right edge and the list is a modern popover instead of the browser's old one. */
export function Select({ label, className, children, loading, value, onChange, disabled }: SelectProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Where the popup floats (fixed on screen, so it never makes the page taller or adds a page scrollbar).
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; maxHeight: number; up: boolean } | null>(null);
  const id = useId();
  const options = Children.toArray(children)
    .filter(isValidElement)
    .map((el) => {
      const p = el.props as { value?: string | number; children?: ReactNode };
      return { value: String(p.value ?? ''), label: Children.toArray(p.children).map(String).join('') };
    });
  const current = options.findIndex((o) => o.value === String(value));
  const shown = current >= 0 ? options[current].label : '';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (root.current?.contains(t) || list.current?.contains(t)) return;
      setOpen(false);
    };
    // Closes on resize or when the page scrolls. A text field scrolling its own text is not that: clicking the dropdown blurs a long
    // link in the link box, which resets that text's scroll position and would otherwise close the list the moment it opens.
    const close = (e: Event) => {
      const t = e.target;
      if (e.type !== 'resize' && (list.current?.contains(t as Node) || t instanceof HTMLInputElement)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true); };
  }, [open]);

  const choose = (v: string) => { setOpen(false); if (v !== String(value)) onChange?.({ target: { value: v } }); };
  const openList = () => {
    if (disabled) return;
    const r = trigger.current?.getBoundingClientRect();
    if (r) {
      const gap = 6, edge = 12, want = Math.min(256, options.length * 36 + 10);
      const below = window.innerHeight - r.bottom - gap - edge, above = r.top - gap - edge;
      const up = below < want && above > below; // not enough room underneath: open upwards instead
      const maxHeight = Math.max(96, Math.min(256, up ? above : below));
      setPos(up
        ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + gap, maxHeight, up }
        : { left: r.left, width: r.width, top: r.bottom + gap, maxHeight, up });
    }
    setActive(Math.max(0, current));
    setOpen(true);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'Escape') { if (open) { e.preventDefault(); e.stopPropagation(); setOpen(false); } return; }
    if (e.key === 'Tab') { setOpen(false); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { openList(); return; }
      setActive((a) => Math.min(options.length - 1, Math.max(0, a + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) openList();
      else if (options[active]) choose(options[active].value);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-left" ref={root}>
      <span id={`${id}-label`} className="text-sm font-medium text-muted">{label}</span>
      <div className="relative block">
        <button
          ref={trigger} type="button" disabled={disabled} aria-busy={loading || undefined}
          aria-haspopup="listbox" aria-expanded={open} aria-labelledby={`${id}-label ${id}-value`}
          onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKeyDown}
          className={cn('flex h-10 w-full min-w-0 cursor-pointer items-center rounded-md border border-line/15 border-b-line/40 bg-surface pl-3 pr-10 text-left text-sm text-ink outline-none transition-colors hover:border-line/30 disabled:cursor-not-allowed disabled:opacity-50', loading && 'pr-16', className)}
        >
          <span id={`${id}-value`} className="truncate">{shown}</span>
        </button>
        {loading && <span className="pointer-events-none absolute inset-y-0 right-9 flex items-center text-muted"><Spinner /></span>}
        <ChevronDown aria-hidden className={cn('pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted transition-transform duration-200', open && 'rotate-180')} />
        {createPortal(
          <AnimatePresence>
            {open && pos && (
              <m.ul
                ref={list} role="listbox" aria-labelledby={`${id}-label`}
                initial={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: pos.up ? 4 : -4, scale: 0.98 }} transition={{ duration: 0.14, ease: 'easeOut' }}
                style={{ position: 'fixed', left: pos.left, minWidth: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxHeight, transformOrigin: pos.up ? 'bottom' : 'top' }}
                className="scroll-thin z-[60] w-max max-w-[22rem] overflow-y-auto rounded-lg border border-line/15 bg-surface p-1 shadow-xl shadow-black/20"
              >
                {options.map((o, i) => (
                  <li
                    key={o.value} role="option" aria-selected={i === current}
                    onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o.value)}
                    className={cn('flex cursor-pointer items-center justify-between gap-4 rounded-md px-3 py-2 text-sm text-ink', i === active && 'bg-line/10')}
                  >
                    <span className="whitespace-nowrap">{o.label}</span>
                    {i === current && <Check aria-hidden className="size-4 shrink-0 text-muted" />}
                  </li>
                ))}
              </m.ul>
            )}
          </AnimatePresence>,
          document.body,
        )}
      </div>
    </div>
  );
}
