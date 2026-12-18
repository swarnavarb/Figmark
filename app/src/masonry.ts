import { useCallback, useRef, useState } from 'react';

/** The row track a masonry grid is cut into, in pixels. */
const TRACK = 2;
/** Anything shorter than this is a marker (the infinite-scroll sentinel), not a shelf. */
const SHELF_MIN = 40;

/**
 * A hole masonry cannot fill: the space under the shorter column, above a
 * child that spans every column (a shelf), when no later card fits in it.
 */
export interface MasonryGap {
  /** Grid lines to place a filler on: `grid-column: column`, `grid-row: rowStart / rowEnd`. */
  column: number;
  rowStart: number;
  rowEnd: number;
  /** Room for the filler in pixels, after a gap on each side. */
  height: number;
  /** `data-masonry-id` of the card right above the hole, if it has one. */
  above: string | null;
}

/**
 * Masonry on a CSS grid: every child spans as many thin row tracks as it is
 * tall, so a short card no longer stretches to its tall neighbour's height and
 * the next card moves up into the space under it instead. Columns, the
 * column gap and full-width children (`grid-column: 1 / -1`) work as before.
 *
 * Returns a ref for the grid (a callback ref, so a grid that only mounts once
 * the items have loaded is still picked up) and the holes left above
 * full-width children that are at least `minGap` tall, for the page to fill.
 * A filler goes in the grid with `data-masonry-fill` and the gap's placement;
 * it is neither sized nor counted.
 *
 * The `is-masonry` class (see styles.css) cuts the rows; it goes on in the
 * same commit, before the first paint, so the stretched layout is never seen.
 * Children added later (infinite scroll) and children that change height are
 * measured as they come.
 */
export function useMasonry(minGap = Infinity): [(grid: HTMLElement | null) => void, MasonryGap[]] {
  const stop = useRef<(() => void) | null>(null);
  const [gaps, setGaps] = useState<MasonryGap[]>([]);
  const last = useRef('[]');

  const ref = useCallback((grid: HTMLElement | null) => {
    stop.current?.();
    stop.current = null;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    grid.classList.add('is-masonry');

    const isFill = (el: Element) => el instanceof HTMLElement && el.dataset.masonryFill !== undefined;
    let gap = 0;
    const readGap = () => { gap = parseFloat(getComputedStyle(grid).columnGap) || 0; };
    /**
     * Every height read first, then every span written. One card at a time -
     * read, write, read - made the browser lay the whole page out again for
     * each card: drawing 72 at once (back to a feed scrolled far down) held a
     * phone for a second and a half. A card's height does not depend on its
     * span, so reading them all against one layout is the same answer.
     */
    const fit = (els: Iterable<Element>) => {
      const cards = Array.from(els).filter((el): el is HTMLElement => el instanceof HTMLElement && !isFill(el));
      // offsetHeight ignores transforms, so a card mid entrance or hover measures true.
      const spans = cards.map((el) => {
        const height = el.offsetHeight;
        return height ? `span ${Math.ceil((height + gap) / TRACK)}` : '';
      });
      cards.forEach((el, n) => { if (el.style.gridRowEnd !== spans[n]) el.style.gridRowEnd = spans[n]!; });
    };

    /** Where every column ends above each full-width child. */
    const findGaps = () => {
      if (minGap === Infinity) return;
      const items = Array.from(grid.children).filter((el): el is HTMLElement => el instanceof HTMLElement && !isFill(el) && el.offsetHeight > 0);
      const narrow = items.filter((el) => el.offsetWidth < grid.clientWidth * 0.75);
      if (!narrow.length) return;
      const step = narrow[0]!.offsetWidth + gap;
      const columns = Math.max(1, Math.round((grid.clientWidth + gap) / step));
      const found: MasonryGap[] = [];
      if (columns > 1) {
        const shelves = items.filter((el) => el.offsetWidth >= grid.clientWidth * 0.75 && el.offsetHeight >= SHELF_MIN)
          .sort((a, b) => a.offsetTop - b.offsetTop);
        let floor = 0;
        for (const shelf of shelves) {
          const bottoms = new Array<{ at: number; el: HTMLElement | null }>(columns).fill({ at: floor, el: null });
          for (const el of narrow) {
            const top = el.offsetTop;
            const bottom = top + el.offsetHeight;
            if (top < floor || bottom > shelf.offsetTop) continue;
            const column = Math.min(columns - 1, Math.round(el.offsetLeft / step));
            if (bottom > bottoms[column]!.at) bottoms[column] = { at: bottom, el };
          }
          const rowEnd = Math.round(shelf.offsetTop / TRACK) + 1;
          bottoms.forEach((end, column) => {
            if (!end.el) return;
            const rowStart = Math.ceil((end.at + gap) / TRACK) + 1;
            const height = (rowEnd - rowStart) * TRACK - gap;
            if (height >= minGap) {
              found.push({ column: column + 1, rowStart, rowEnd, height, above: end.el.dataset.masonryId ?? null });
            }
          });
          floor = shelf.offsetTop + shelf.offsetHeight;
        }
      }
      const key = JSON.stringify(found);
      if (key !== last.current) { last.current = key; setGaps(found); }
    };
    // Many cards resize in one go (pictures arriving): look for holes once they have.
    let pending = 0;
    const later = () => { if (!pending) pending = requestAnimationFrame(() => { pending = 0; findGaps(); }); };

    readGap();
    const sizes = new ResizeObserver((entries) => { fit(entries.map((entry) => entry.target)); later(); });
    const watch = (els: Element[]) => {
      const cards = els.filter((el) => !isFill(el));
      fit(cards);
      cards.forEach((el) => sizes.observe(el));
    };
    watch(Array.from(grid.children));
    later();

    const added = new MutationObserver((records) => {
      const fresh: Element[] = [];
      records.forEach((record) => {
        record.addedNodes.forEach((node) => { if (node instanceof Element) fresh.push(node); });
        record.removedNodes.forEach((node) => { if (node instanceof Element) sizes.unobserve(node); });
      });
      watch(fresh.filter((el) => el.isConnected));
      later();
    });
    added.observe(grid, { childList: true });

    // The gap is a token that changes at the phone breakpoint.
    const resized = () => { readGap(); fit(grid.children); later(); };
    window.addEventListener('resize', resized);

    stop.current = () => {
      sizes.disconnect();
      added.disconnect();
      cancelAnimationFrame(pending);
      window.removeEventListener('resize', resized);
    };
  }, [minGap]);

  return [ref, gaps];
}
