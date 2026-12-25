import { useCallback, useEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';


/* ── Long press ────────────────────────────────────────────────────────── */

const LONG_PRESS_MS = 420;
const WANDER_PX = 10;

/**
 * Hold to open a message's actions - reply, react, copy - as every messenger
 * does, and right-click to do the same with a mouse.
 *
 * A tap stays a tap: links, photos and the quote inside a bubble keep
 * working, and a finger that moves is scrolling, not holding.
 */
export function useLongPress(onLong: () => void) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const cancel = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  return {
    onPointerDown: (event: ReactPointerEvent) => {
      if (event.button !== 0) return;
      fired.current = false;
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = window.setTimeout(() => {
        fired.current = true;
        timer.current = null;
        navigator.vibrate?.(12);
        onLong();
      }, LONG_PRESS_MS);
    },
    onPointerMove: (event: ReactPointerEvent) => {
      if (!start.current) return;
      if (Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > WANDER_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: (event: ReactMouseEvent) => {
      event.preventDefault();
      cancel();
      onLong();
    },
    /** Swallows the click that ends a long press, so it does not also tap. */
    onClickCapture: (event: ReactMouseEvent) => {
      if (fired.current) {
        event.preventDefault();
        event.stopPropagation();
        fired.current = false;
      }
    },
  };
}
