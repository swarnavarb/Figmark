import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { Icon } from './Icon';

/**
 * Where the page is scrolled to, per history entry.
 *
 * Going back returns to exactly where you were, and opening something new
 * starts at its top. The browser's own restoring cannot do the first: pages
 * here load their content after they open, so by the time the browser tries,
 * the page is too short to scroll to the old spot. So this remembers the spot
 * itself and keeps trying while the content arrives, and gives up the moment
 * you scroll yourself.
 */

const STORAGE_KEY = 'figmark:scroll';

/** Which address each history entry holds, by its place in the history. */
const entries = new Map<number, string>();
const indexNow = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

/**
 * Back to exactly where you came from - the page, and the spot on it - or to
 * `fallback` when this page was opened directly, from a link or a bookmark.
 *
 * Every back control in the app does this. They used to differ: some went back
 * in history, some opened their section's front page however you had arrived.
 */
export function useGoBack(fallback: string) {
  const navigate = useNavigate();
  return () => (canGoBack() ? navigate(-1) : navigate(fallback));
}

/** Whether there is a screen of this app's to go back to in this tab. */
export function canGoBack(): boolean {
  return indexNow() > 0;
}

/** The same thing under its older name. */
export const useBack = useGoBack;

/**
 * The one back control: a "<" button, and beside it the screen's title or a
 * word on where you are.
 *
 * `title` is the screen's own heading and is drawn as its h1, so a page with a
 * back bar does not repeat its name underneath. `children` is a plain line
 * instead, for a screen whose heading is further down (a hero, a card).
 * `onBack` is for a view inside a page (a lot opened from the list, say),
 * where back means the list rather than the previous address.
 */
export function BackBar({ onBack, title, children, actions, label = 'Back' }: {
  onBack: () => void;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  label?: string;
}) {
  return (
    <div className={`backbar${title ? ' backbar--title' : ''}`}>
      <button type="button" className="backbar__btn" aria-label={label} onClick={onBack}>
        <Icon name="back" size={20} />
      </button>
      {title ? <h1 className="backbar__title">{title}</h1> : children ? <span className="backbar__text">{children}</span> : null}
      {actions && <span className="backbar__actions">{actions}</span>}
    </div>
  );
}

/** A back bar for a page: back where you came from, or `to` when opened directly. */
export function BackLink({ to, title, children, actions }: {
  to: string;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  const back = useGoBack(to);
  return <BackBar onBack={back} title={title} actions={actions}>{children}</BackBar>;
}

/**
 * Scroll so an element sits at the top of the screen, just under the app's
 * sticky header - for a screen that opens inside a page, whose "top" is its
 * own back button rather than the page's header.
 */
export function scrollToTopOf(element: Element | null) {
  if (!element) return;
  const header = document.querySelector('.nav')?.getBoundingClientRect().height ?? 0;
  const top = element.getBoundingClientRect().top + window.scrollY - header - 8;
  window.scrollTo(0, Math.max(0, top));
}

const GIVE_UP_MS = 12000;
/**
 * Something on the page still on its way: a skeleton, a loading mark, a page
 * held empty for its code. A skeleton keeps its height while it waits, so a
 * page drawing one looks settled long before its rows arrive and change it.
 */
const LOADING = '.skel, [data-boot-pending], [aria-busy="true"]';
export const stillLoading = () => document.querySelector(LOADING) !== null;
/**
 * How long the page must keep its height, with nothing loading, before a
 * restored spot is left alone. Generous: a page's parts arrive from separate
 * requests, and one that lands late above the spot pushes everything down.
 */
const SETTLE_MS = 1500;

/**
 * A spot on a page: how far down it was, and the element at the top of the
 * screen then (the nearest one with an id - an order card, a section) with how
 * far it sat from the top. Returning to the element, not the number, lands on
 * the same order even when something above it arrived later or grew.
 */
interface Spot { y: number; id?: string; off?: number }
type Saved = Record<string, number | Spot>;
const spotOf = (value: number | Spot | undefined): Spot => (typeof value === 'number' ? { y: value } : value ?? { y: 0 });

function headerHeight(): number {
  return document.querySelector('.nav')?.getBoundingClientRect().height ?? 0;
}

/** The element with an id at the top of the screen, just under the header. */
function anchorNow(): Spot {
  const y = window.scrollY;
  const top = headerHeight() + 12;
  // A few points down the screen, and across it - the middle of a two-column
  // grid is the gap between its cards - till one lands inside a card with an id.
  const across = [0.5, 0.25, 0.75].map((x) => window.innerWidth * x);
  for (const dy of [0, 40, 100, 180]) {
    for (const x of across) {
      let node = document.elementFromPoint(x, top + dy) as HTMLElement | null;
      while (node && node !== document.body) {
        // Not the app's own mount point, nor anything that is the whole page
        // (<main id="main">): its top hardly moves when what is above the
        // spot grows, so anchoring to it is no better than the number. Nor a
        // pinned row of tabs: it sits at the top wherever the page is.
        const box = node.getBoundingClientRect();
        if (node.id && node.id !== 'root' && box.height < window.innerHeight * 2
          && box.top + window.scrollY > 1 && !node.closest('.nav, .tabbar, .tabs--sticky, footer')) {
          return { y, id: node.id, off: box.top };
        }
        node = node.parentElement;
      }
    }
  }
  return { y };
}

/** Where to scroll to put the spot back: its element if it is on the page, else its number. */
function targetOf(spot: Spot): number {
  if (spot.id) {
    const element = document.getElementById(spot.id);
    if (element) return Math.max(0, Math.round(element.getBoundingClientRect().top + window.scrollY - (spot.off ?? 0)));
  }
  return spot.y;
}

function readSaved(): Saved {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '{}') as Saved;
  } catch {
    return {};
  }
}

function writeSaved(saved: Saved) {
  try {
    // Only the most recent entries are worth keeping.
    const keys = Object.keys(saved);
    for (const key of keys.slice(0, Math.max(0, keys.length - 60))) delete saved[key];
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    /* A private window: positions last only for this page load. */
  }
}

/** Whether a spot is being put back right now (Back or Forward), so a page does not scroll itself elsewhere. */
let puttingBack = false;
export const isRestoringScroll = () => puttingBack;

export function ScrollManager() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const saved = useRef<Saved>(readSaved());
  const keyRef = useRef(location.key);
  const pathRef = useRef(location.pathname);
  const restoring = useRef<(() => void) | null>(null);

  useEffect(() => {
    if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    let frame = 0;
    const onScroll = () => {
      if (restoring.current || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        saved.current[keyRef.current] = anchorNow();
      });
    };
    // A tap is what opens the next page: read the spot just before it goes,
    // in case something moved under a still screen since the last scroll.
    const onTap = () => {
      if (!restoring.current) saved.current[keyRef.current] = anchorNow();
    };
    const persist = () => writeSaved(saved.current);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('click', onTap, { capture: true, passive: true });
    window.addEventListener('pagehide', persist);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('click', onTap, { capture: true });
      window.removeEventListener('pagehide', persist);
      cancelAnimationFrame(frame);
      persist();
    };
  }, []);

  // Before paint, so a new page never flashes at the old page's position.
  useLayoutEffect(() => {
    entries.set(indexNow(), `${location.pathname}${location.search}`);
    if (keyRef.current === location.key) return;
    // The new page is already drawn here, so the spot left is the one read
    // at the last scroll or tap - while the old page was there to anchor to.
    saved.current[keyRef.current] = saved.current[keyRef.current] ?? { y: window.scrollY };
    const samePage = pathRef.current === location.pathname;
    keyRef.current = location.key;
    pathRef.current = location.pathname;
    writeSaved(saved.current);
    restoring.current?.();

    if (navigationType !== 'POP') {
      // A new page opens at its top. A tab or filter change on the same page
      // leaves the page where it is - the page decides that for itself.
      if (!samePage) window.scrollTo(0, 0);
      return;
    }

    const spot = spotOf(saved.current[location.key]);
    const started = Date.now();
    let frame = 0;
    // The height last seen, and since when, to tell a page still filling in
    // from one that has settled.
    let height = -1;
    let heightSince = started;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) window.removeEventListener(kind, stop);
      restoring.current = null;
      puttingBack = false;
    };
    const attempt = () => {
      const now = Date.now();
      const tall = document.documentElement.scrollHeight;
      // Loading counts as still changing, however still its skeleton sits.
      if (tall !== height || stillLoading()) {
        height = tall;
        heightSince = now;
      }
      const target = targetOf(spot);
      // Only once the spot exists. Scrolling to it before then lands on the
      // bottom of a page still loading - its footer - and the browser keeps
      // the footer in view as the content arrives above it.
      const reachable = tall - window.innerHeight >= target - 1;
      if (reachable && Math.abs(window.scrollY - target) > 1) window.scrollTo(0, target);
      // Held until the page stops growing: content that arrives above the
      // spot would otherwise push it down after it was reached.
      const settled = reachable && now - heightSince > SETTLE_MS && Math.abs(window.scrollY - target) <= 1;
      if (settled || now - started > GIVE_UP_MS) {
        stop();
        return;
      }
      frame = requestAnimationFrame(attempt);
    };
    for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) {
      window.addEventListener(kind, stop, { passive: true, once: true });
    }
    restoring.current = stop;
    puttingBack = true;
    attempt();
  }, [location.key, location.pathname, location.search, navigationType]);

  return null;
}
