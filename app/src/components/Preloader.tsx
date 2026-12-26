/** Anything on screen that is still standing in for content. */
const PENDING = '.skel, .skel-card, .skel-row, .pskel__slab, .pskel__face, [data-boot-pending]';
/**
 * How long after the page was opened the loading screen waits for the first
 * screen's content. Past this the page's own skeletons take over: they show
 * the shape of what is coming, which a logo cannot, and a page that is drawn
 * but still filling in feels faster than one hidden behind a veil. Counted from
 * the tap that opened the page (performance.now() starts there), not from when
 * the app's script arrived, which on a slow phone is already a second or two in.
 */
const HOLD_MS = 2000;
/** If the stylesheet never arrives, the page is not held hostage past this. */
const LONGEST_MS = 8000;
/** A screen can hand over from one placeholder to the next with a frame of nothing between. */
const SETTLE_MS = 60;

/**
 * Whether the app's stylesheet is in. index.html loads it without blocking the
 * first paint (see app/vite.config.ts), so the loading screen can show while
 * it downloads; the screen must not lift onto a page without its styles.
 */
function styled(): boolean {
  return [...document.querySelectorAll<HTMLLinkElement>('link[data-fm-css]')].every((link) => link.sheet !== null);
}

function waiting(): boolean {
  // Before React's first commit there is nothing to judge yet.
  if (!document.getElementById('root')?.firstElementChild) return true;
  const height = window.innerHeight;
  for (const element of document.querySelectorAll(PENDING)) {
    if (element.closest('#boot')) continue;
    const box = element.getBoundingClientRect();
    // Only what can be seen: a "loading more" row far below the fold is not
    // the first screen waiting.
    if (box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < height) return true;
  }
  return false;
}

/** Turn on the stylesheet index.html fetched without letting it block the first paint. */
export function applyDeferredStyles(): void {
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[data-fm-css]')) link.media = 'all';
}

/** Said once the loading screen is off the page, so the shell can draw a fresh strip (AppShell). */
export const BOOT_GONE = 'figmark:boot-gone';

/**
 * The loading screen, off the page, with the strip of colour over it. Safari
 * picks its status bar colour again only when the bar at the top is a new one,
 * and the app's was drawn underneath all this: the shell replaces it now.
 */
function takeAway(veil: HTMLElement): void {
  veil.remove();
  window.dispatchEvent(new Event(BOOT_GONE));
  document.getElementById('boot-top')?.remove();
  // Once more when the page has been painted without it, in case Safari looked too soon.
  window.setTimeout(() => window.dispatchEvent(new Event(BOOT_GONE)), 500);
}

/**
 * Home and Discover open on their own first screen instead of the logo (vite.first-screen.ts): the
 * same header and welcome the app draws. It goes the moment the app's copy is
 * under it, at once rather than fading, so nothing is seen to change. Or the
 * welcome tour is: the front door sends somebody new there instead.
 */
function handOver(veil: HTMLElement, then?: () => void): void {
  let frame = 0;
  const look = () => {
    const root = document.getElementById('root');
    const drawn = styled() && root?.querySelector('[data-home-top], [data-discover-top], [data-welcome], main[role="alert"]');
    if (!drawn) { frame = window.setTimeout(look, 50); return; }
    window.clearTimeout(frame);
    const tapped = veil.querySelector<HTMLElement>('.is-tapped');
    takeAway(veil);
    window.setTimeout(() => document.documentElement.removeAttribute('data-opening'), 3000);
    if (tapped) {
      const says = (element: Element) => `${element.tagName}|${element.getAttribute('aria-label') ?? element.textContent?.trim()}`;
      const same = [...root!.querySelectorAll<HTMLElement>('a, button')].find((element) => says(element) === says(tapped));
      same?.click();
    }
    then?.();
  };
  look();
}

/**
 * Take the loading screen from index.html away once the first screen is drawn
 * with its content, or after HOLD_MS with its skeletons. `then` runs once it
 * has gone.
 *
 * Without this a refresh showed two loaders in a row: this screen while the
 * app started, then the page's own skeleton while its data arrived. Now a
 * quick page arrives whole, and a slow one shows its skeleton rather than a
 * logo for seconds on end.
 */
export function liftBootScreen(then?: () => void): void {
  const veil = document.getElementById('boot');
  if (!veil) {
    then?.();
    return;
  }
  if (document.documentElement.hasAttribute('data-first')) {
    handOver(veil, then);
    return;
  }
  let timer = 0;
  let done = false;
  let settling = false;

  const lift = () => {
    if (done) return;
    done = true;
    observer.disconnect();
    window.clearTimeout(timer);
    veil.classList.add('boot--out');
    // What opened with the page stood still (--enter, styles.css); what comes later may rise in.
    window.setTimeout(() => document.documentElement.removeAttribute('data-opening'), 3000);
    window.setTimeout(() => {
      takeAway(veil);
      then?.();
    }, 220);
  };
  const ready = () => {
    if (!styled()) return false;
    if (!document.getElementById('root')?.firstElementChild) return false;
    return performance.now() > HOLD_MS || !waiting();
  };
  const check = () => {
    // Content is in and settling: what still arrives below it does not start the wait again.
    if (settling && ready()) return;
    window.clearTimeout(timer);
    if (performance.now() > LONGEST_MS) return lift();
    settling = ready();
    timer = window.setTimeout(() => { settling = false; if (ready()) lift(); else check(); }, settling ? SETTLE_MS : 120);
  };

  const observer = new MutationObserver(check);
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[data-fm-css]')) link.addEventListener('load', check);
  window.setTimeout(lift, Math.max(0, LONGEST_MS - performance.now()));
  check();
}
