import { useEffect, useRef, useState, type ReactNode } from 'react';

/** How long a place is held for something that may not come. */
const HOLD_MS = 6000;

const heightKey = (name: string) => `figmark.height.${name}`;

function rememberedHeight(name: string, first: number): number {
  try {
    const kept = Number(localStorage.getItem(heightKey(name)));
    return kept > 0 && kept < 2000 ? kept : first;
  } catch {
    return first;
  }
}

/**
 * Keeps the room its content took last time while that content is read, so what
 * is below does not jump when it arrives. `first` is the room to keep before
 * anything has been measured. The hold ends as soon as the content fills it.
 * `waiting` is drawn in the held room until the content has taken most of it,
 * so the room reads as loading rather than as an empty page.
 */
export function HeldOpen({ name, first, waiting, children }: { name: string; first: number; waiting?: ReactNode; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [hold, setHold] = useState(() => rememberedHeight(name, first));
  const [sparse, setSparse] = useState(true);

  useEffect(() => {
    const box = inner.current;
    if (!box || typeof ResizeObserver === 'undefined') {
      setHold(0);
      return undefined;
    }
    const wanted = rememberedHeight(name, first);
    setHold(wanted);
    let settled = 0;
    const watch = new ResizeObserver(([entry]) => {
      const height = Math.round(entry?.contentRect.height ?? 0);
      setSparse(height < wanted * 0.5);
      if (height < 40) return;
      // Pieces arrive one by one: let go only once they fill the room, and
      // remember a height only when it has stopped changing.
      if (height >= wanted * 0.9) setHold(0);
      window.clearTimeout(settled);
      settled = window.setTimeout(() => {
        try {
          localStorage.setItem(heightKey(name), String(height));
        } catch {
          // Only a nicety: without storage the default is used again.
        }
      }, 1500);
    });
    watch.observe(box);
    const timer = window.setTimeout(() => setHold(0), HOLD_MS);
    return () => {
      watch.disconnect();
      window.clearTimeout(timer);
      window.clearTimeout(settled);
    };
  }, [name, first]);

  return (
    <div style={hold ? { minHeight: hold, display: 'flex', flexDirection: 'column' } : undefined}>
      <div ref={inner} style={{ display: 'flow-root' }}>{children}</div>
      {hold > 0 && sparse && waiting}
    </div>
  );
}
