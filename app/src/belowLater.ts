import { startTransition, useEffect, useState } from 'react';

/** True when the app has only just opened on this screen (boot/pages.js, until Preloader.tsx clears it). */
const opening = () => typeof document === 'undefined' || document.documentElement.hasAttribute('data-opening');

/**
 * Whether to draw what is below the fold yet.
 *
 * On the screen the app opens on, the top is drawn on its own first and the
 * rest straight after: all in one go held a slow phone still for a second or
 * more, with the part being looked at waiting behind the part that is not.
 * Everywhere else, and for a link to a place further down, it is true at once.
 */
export function useBelowLater(): boolean {
  const [ready, setReady] = useState(() => !opening() || (typeof window !== 'undefined' && window.location.hash !== ''));
  useEffect(() => {
    if (ready) return;
    let timer = 0;
    // After the frame that shows the top.
    const frame = requestAnimationFrame(() => { timer = window.setTimeout(() => startTransition(() => setReady(true)), 0); });
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [ready]);
  return ready;
}
