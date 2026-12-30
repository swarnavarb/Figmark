import { Suspense, useEffect, useState } from 'react';
import { onDemand } from '../onDemand';

/*
 * The step movie: a short scene played over the page when an order moves on -
 * the items dropping into a box and the box taped shut for Packed, the van
 * driving off for Dispatched, and so on. The seller sees it the moment they
 * press; the buyer sees it the first time they open the order after the step.
 *
 * This file is the always-loaded part: who asks for a movie, and the host
 * that plays it. The scenes and their stylesheet are a chunk of their own,
 * fetched when the browser is idle, so they cost the first paint nothing and
 * are already there by the time anything is pressed.
 */

export type MovieKind = 'received' | 'packed' | 'ready' | 'dispatched' | 'transit' | 'customs' | 'arrived' | 'delivered' | 'step';

export interface StepMovie {
  kind: MovieKind;
  /** The step, as the person reads it: "Packed", "Dispatched", "Landed in India". */
  title: string;
  /** One more line: "7 items in one box", "AWB 1234567890". */
  sub?: string;
  /** What is in the box, for the packing scene: a picture each when there is one. */
  items?: { name: string; photoUrl?: string | null }[];
}

/** The kind of scene a step plays, from its button key and its name in the seller's words. */
export function movieKindFor(key: string | null | undefined, name = ''): MovieKind {
  switch (key) {
    case 'packed':
    case 'china_packed': return 'packed';
    case 'dispatched': return 'dispatched';
    case 'delivered': return 'delivered';
    case 'ready_to_dispatch': return 'ready';
    case 'china_received':
    case 'india_received': return 'arrived';
    default: break;
  }
  const words = name.toLowerCase();
  if (/deliver|handed|with you/.test(words)) return 'delivered';
  if (/custom|clear|duty/.test(words)) return 'customs';
  if (/pack|box/.test(words)) return 'packed';
  if (/dispatch|courier|out for|last mile/.test(words)) return 'dispatched';
  if (/ready/.test(words)) return 'ready';
  if (/flight|fly|air|transit|sea|ship|depart|left|plane|on the way|forward|freight|in motion/.test(words)) return 'transit';
  if (/arriv|receiv|land|warehouse|\bwh\b|reach|hub|at /.test(words)) return 'arrived';
  return 'step';
}

/** A checkpoint's name, for a movie's caption where the route's own words are not at hand. */
export function stepTitle(key: string, name?: string | null): string {
  if (name) return name;
  const plain: Record<string, string> = {
    china_received: 'Received', china_packed: 'Packed for shipping', india_received: 'Arrived',
    ready_to_dispatch: 'Ready to dispatch', packed: 'Packed', dispatched: 'Dispatched', delivered: 'Delivered',
  };
  return plain[key] ?? 'Moved on';
}

type Listener = (movie: StepMovie) => void;
const listeners = new Set<Listener>();

/** Play a step's movie over whatever page is open. */
export function playStepMovie(movie: StepMovie): void {
  for (const listener of listeners) listener(movie);
}

const WARM_AFTER_MS = 5000;
const loadScenes = () => import('./StepMovie');
const Scenes = onDemand(() => loadScenes().then((module) => module.default), 'quiet');

/** How long a movie stays on screen; the scenes are timed to it. */
export const MOVIE_MS = 2600;

/**
 * Plays each movie asked for, one at a time - a newer press replaces one
 * still playing, so a seller working fast is never kept waiting on a scene.
 * The overlay lets every tap through to the page underneath.
 */
export function StepMovieHost() {
  const [playing, setPlaying] = useState<(StepMovie & { n: number }) | null>(null);

  useEffect(() => {
    let n = 0;
    const listener: Listener = (movie) => setPlaying({ ...movie, n: ++n });
    listeners.add(listener);
    /* Fetched once the page has settled, so the first press plays at once. Not
       sooner: the browser is idle while the first screen downloads too. */
    const idle = (window as Window & { requestIdleCallback?: (fn: () => void) => number }).requestIdleCallback;
    const warm = () => void loadScenes().catch(() => undefined);
    const handle = window.setTimeout(() => (idle ? idle(warm) : warm()), WARM_AFTER_MS);
    return () => {
      listeners.delete(listener);
      window.clearTimeout(handle);
    };
  }, []);

  useEffect(() => {
    if (!playing) return undefined;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => setPlaying(null), reduced ? 1400 : MOVIE_MS);
    return () => window.clearTimeout(timer);
  }, [playing]);

  if (!playing) return null;
  return (
    <Suspense fallback={null}>
      <Scenes key={playing.n} movie={playing} />
    </Suspense>
  );
}

/**
 * The buyer's side: play the latest step's movie the first time this order is
 * opened after it happened - which is what tapping its notification does.
 * Remembered per order on this device, so it plays once, not on every visit.
 */
export function useStepMovieOnce(orderId: string | null, latest: { key: string; at: string; movie: StepMovie } | null): void {
  const mark = latest ? `${latest.key}@${latest.at}` : null;
  useEffect(() => {
    if (!orderId || !latest || !mark) return;
    const storeKey = `fm.movie.${orderId}`;
    let seen: string | null = null;
    try { seen = window.localStorage.getItem(storeKey); } catch { /* private mode: play it */ }
    if (seen === mark) return;
    /* A step from weeks ago is not news: remember it without playing it. */
    const fresh = Date.now() - Date.parse(latest.at) < 14 * 86_400_000;
    try { window.localStorage.setItem(storeKey, mark); } catch { /* nothing to keep it in */ }
    if (fresh) playStepMovie(latest.movie);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, mark]);
}
