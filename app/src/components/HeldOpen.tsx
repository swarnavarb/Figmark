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
 */
export function HeldOpen({ name, first, children }: { name: string; first: number; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [hold, setHold] = useState(() => rememberedHeight(name, first));

  useEffect(() => {
    const box = inner.current;
    if (!box || typeof ResizeObserver === 'undefined') {
      setHold(0);
      return undefined;
    }
    let kept = rememberedHeight(name, first);
    setHold(kept);
    const watch = new ResizeObserver(([entry]) => {
      const height = Math.round(entry?.contentRect.height ?? 0);
      if (height < 40) return;
      if (height >= kept * 0.9) setHold(0);
      kept = height;
      try {
        localStorage.setItem(heightKey(name), String(height));
      } catch {
        // Only a nicety: without storage the default is used again.
      }
    });
    watch.observe(box);
    const timer = window.setTimeout(() => setHold(0), HOLD_MS);
    return () => {
      watch.disconnect();
      window.clearTimeout(timer);
    };
  }, [name, first]);

  return <div style={hold ? { minHeight: hold } : undefined}><div ref={inner} style={{ display: 'flow-root' }}>{children}</div></div>;
}
