import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import '../styles/InfoTip.css';

/** A small ⓘ that opens a note beside it. Escape, a tap elsewhere or scrolling closes it. */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ top: number; left: number; width: number; maxHeight?: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const id = useId();

  // Drawn on the page itself, outside every panel: a row with a backdrop blur
  // or a board with overflow hidden would otherwise trap it underneath.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const rect = button.current.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 32);
    const left = Math.min(Math.max(16, rect.left + rect.width / 2 - width / 2), window.innerWidth - 16 - width);
    setAt({ top: rect.bottom + 8, left, width });
  }, [open]);

  // Once drawn: a note too tall for the room below the ⓘ opens above it
  // instead, when there is more room there, and scrolls if it fits neither.
  useLayoutEffect(() => {
    if (!open || !at || at.maxHeight !== undefined || !button.current || !bubble.current) return;
    const rect = button.current.getBoundingClientRect();
    const height = bubble.current.offsetHeight;
    const below = window.innerHeight - rect.bottom - 16;
    const above = rect.top - 16;
    if (height <= below || below >= above) {
      setAt({ ...at, maxHeight: below });
    } else {
      const room = Math.min(height, above);
      setAt({ ...at, top: rect.top - 8 - room, maxHeight: room });
    }
  }, [open, at]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!bubble.current?.contains(target) && !button.current?.contains(target)) close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    // Scrolling the note itself, when it is tall, keeps it open.
    const onScroll = (event: Event) => { if (!bubble.current?.contains(event.target as Node)) close(); };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button ref={button} type="button" className={`qinfo${open ? ' is-on' : ''}`} aria-label={label}
        aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={(event) => { event.stopPropagation(); setOpen((value) => !value); }}>
        i
      </button>
      {open && at && createPortal(
        <div ref={bubble} id={id} role="note" className="qinfo__bubble" style={{ top: at.top, left: at.left, width: at.width, maxHeight: at.maxHeight, overflowY: 'auto' }}>
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
