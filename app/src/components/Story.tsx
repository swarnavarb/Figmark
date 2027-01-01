import { useEffect, useState, type ReactNode } from 'react';
import { reducedMotion } from '../motion';
import { StoryFilm } from './StoryFilm';

/**
 * Discover's sections read as chapters of one story. Each is a band running
 * edge to edge between two cut hems, with a short film playing along its foot,
 * behind the cards, and each has its own cast and plot: a ticket that wakes a
 * fair, a strand of DNA in a lab, a diver's trade at the bottom of the sea, two
 * spotlights on a stage, an explorer on a map, a box with something in it at the
 * pictures, and a star that fell. Like the street behind "Shops for you", but
 * each its own.
 *
 * The styles are the `.story` rules at the end of styles.css, the films and
 * how they are shown are StoryFilm.tsx; this file is what the chapters share.
 */
export type StoryTheme = 'carnival' | 'lab' | 'ocean' | 'stage' | 'map' | 'cinema' | 'night';

/** How long after its first is set off a band's last card has surely arrived (styles.css, story-*). */
const ARRIVED_MS = 1600;

/**
 * A chapter's classes, its scene, and the ref that runs both.
 *
 * - The cards play their entrance the first time the band scrolls in. Nothing
 *   is hidden until the observer is known to work (`is-armed`), so a browser
 *   without one - or a printed page - still shows every card. Once they are
 *   all in, the entrance is taken off them (`is-shown` goes): Discover leaves
 *   out what is off screen, and an entrance cut short by that is one the
 *   browser goes on trying to finish, sixty times a second.
 * - Lights only play while the band is on screen (`is-live`), and the film
 *   looks after itself (StoryFilm.tsx): a chapter out of sight costs nothing.
 */
export function useStory(theme: StoryTheme): { ref: (node: HTMLElement | null) => void; className: string; scene: ReactNode } {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [state, setState] = useState<'idle' | 'armed' | 'shown' | 'in'>('idle');
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') {
      setState('shown');
      setLive(true);
      return;
    }
    setState((now) => (now === 'idle' ? 'armed' : now));
    const watch = new IntersectionObserver((entries) => {
      const seen = entries.some((entry) => entry.isIntersecting);
      setLive(seen);
      if (seen) setState((now) => (now === 'in' ? now : 'shown'));
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.1 });
    watch.observe(node);
    return () => watch.disconnect();
  }, [node]);
  useEffect(() => {
    if (state !== 'shown') return undefined;
    const arrived = window.setTimeout(() => setState('in'), ARRIVED_MS);
    return () => window.clearTimeout(arrived);
  }, [state]);
  useEffect(() => (node ? swingRows(node) : undefined), [node]);
  return {
    ref: setNode,
    className: `story story--${theme}${state === 'armed' ? ' is-armed' : state === 'shown' ? ' is-shown' : ''}${live ? ' is-live' : ''}`,
    scene: <StoryFilm theme={theme} />,
  };
}

/**
 * Cards with weight. Sliding a chapter's row flings its cards: they lean
 * against the motion, then swing back and settle, as if they had mass - a
 * spring on one number (`--fling`, -1 to 1) that the CSS turns into a lean.
 * The number only moves while the row does; at rest nothing runs at all.
 */
function swingRows(band: HTMLElement): () => void {
  if (reducedMotion()) return () => undefined;
  type Swing = { last: number; at: number; pos: number; vel: number; push: number; frame: number };
  const swings = new Map<HTMLElement, Swing>();
  const settle = (row: HTMLElement, swing: Swing) => {
    swing.vel = (swing.vel + (swing.push - swing.pos) * 0.14) * 0.8;
    swing.pos += swing.vel;
    swing.push *= 0.86;
    if (Math.abs(swing.pos) + Math.abs(swing.vel) + Math.abs(swing.push) < 0.004) {
      swing.frame = 0;
      row.classList.remove('is-flung');
      row.style.removeProperty('--fling');
      return;
    }
    row.style.setProperty('--fling', swing.pos.toFixed(3));
    swing.frame = requestAnimationFrame(() => settle(row, swing));
  };
  const onScroll = (event: Event) => {
    const row = event.target;
    if (!(row instanceof HTMLElement) || !row.classList.contains('story__row')) return;
    const now = performance.now();
    const swing = swings.get(row);
    if (!swing) {
      swings.set(row, { last: row.scrollLeft, at: now, pos: 0, vel: 0, push: 0, frame: 0 });
      return;
    }
    const speed = (row.scrollLeft - swing.last) / Math.max(8, now - swing.at);
    swing.last = row.scrollLeft;
    swing.at = now;
    swing.push = Math.max(-1, Math.min(1, swing.push * 0.5 - speed * 0.4));
    if (!swing.frame) {
      row.classList.add('is-flung');
      swing.frame = requestAnimationFrame(() => settle(row, swing));
    }
  };
  band.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => {
    band.removeEventListener('scroll', onScroll, { capture: true });
    for (const swing of swings.values()) cancelAnimationFrame(swing.frame);
  };
}

/** The small chapter line over a section's heading. Decoration: the heading says what it is. */
export function StoryTag({ children }: { children: string }) {
  return <span className="story__tag" aria-hidden="true">{children}</span>;
}
