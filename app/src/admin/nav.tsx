import { useEffect, useState } from 'react';
import { BackBar } from '../components/ScrollManager';

/**
 * Where the console is: the tab, and any screen opened inside it, kept in the
 * address's hash ("#routes/common") so the phone's own back button, the
 * browser's, and the console's back control all step back the same way.
 */

const CHANGED = 'figmark:ops-nav';

function read(): string {
  try {
    return decodeURIComponent(window.location.hash.replace(/^#\/?/, ''));
  } catch {
    return '';
  }
}

/** How many screens deep this visit is, as the history entries say. */
function depth(): number {
  const state = window.history.state as { opsDepth?: number } | null;
  return typeof state?.opsDepth === 'number' ? state.opsDepth : 0;
}

export function useOpsPath(): { path: string; depth: number } {
  const [now, setNow] = useState(() => ({ path: read(), depth: depth() }));
  useEffect(() => {
    const on = () => setNow({ path: read(), depth: depth() });
    window.addEventListener('popstate', on);
    window.addEventListener('hashchange', on);
    window.addEventListener(CHANGED, on);
    return () => {
      window.removeEventListener('popstate', on);
      window.removeEventListener('hashchange', on);
      window.removeEventListener(CHANGED, on);
    };
  }, []);
  return now;
}

/** Open a screen, one step deeper. */
export function goOps(path: string): void {
  if (read() === path) return;
  window.history.pushState({ opsDepth: depth() + 1 }, '', `#${path}`);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(CHANGED));
}

/** What the address points at inside a tab ("#disputes/dsp_1"), if anything. */
export function useOpsTarget(): string | null {
  const { path } = useOpsPath();
  return path.split('/')[1] || null;
}

/** An account's warnings and the decision on them, from the account's own path. */
export const warningsOf = (link: string): string => (/^users\/[^/]+$/.test(link) ? `${link}/warnings` : link);

/** Bring the row or panel with id `ops-<target>` into view and mark it, once `ready`. */
export function useOpsFocus(target: string | null | undefined, ready: boolean): void {
  useEffect(() => {
    if (!target || !ready) return;
    const show = () => showOps(target);
    // Again once what loads above it has settled, unless the operator has moved on by then.
    const timers = [window.setTimeout(show, 60), window.setTimeout(show, 800)];
    const stop = () => timers.forEach((timer) => window.clearTimeout(timer));
    window.addEventListener('wheel', stop, { passive: true });
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('keydown', stop);
    return () => {
      stop();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [target, ready]);
}

/** Scroll to one marked place on the screen; false when it is not on it. */
export function showOps(target: string): boolean {
  const found = document.getElementById(`ops-${target}`);
  found?.classList.add('ops-found');
  found?.scrollIntoView({ block: 'start' });
  return Boolean(found);
}

/** One step back: the screen before, or `fallback` when this visit started here. */
export function backOps(fallback: string): void {
  if (depth() > 0) {
    window.history.back();
    return;
  }
  window.history.replaceState({ opsDepth: 0 }, '', `#${fallback}`);
  window.scrollTo(0, 0);
  window.dispatchEvent(new Event(CHANGED));
}

/** The back control at the top of every screen inside the console: the app's own "<", the same everywhere. */
export function BackButton({ to, label = 'Back' }: { to: string; label?: string }) {
  return <BackBar onBack={() => backOps(to)}>{label}</BackBar>;
}
