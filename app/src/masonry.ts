import { useCallback, useRef } from 'react';

/** The row track a masonry grid is cut into, in pixels. */
const TRACK = 2;

/**
 * Masonry on a CSS grid: every child spans as many thin row tracks as it is
 * tall, so a short card no longer stretches to its tall neighbour's height and
 * the next card moves up into the space under it instead. Columns, the
 * column gap and full-width children (`grid-column: 1 / -1`) work as before.
 *
 * Returns a ref for the grid. It is a callback ref, so a grid that only mounts
 * once the items have loaded is still picked up. The `is-masonry` class (see
 * styles.css) cuts the rows; it goes on in the same commit, before the first
 * paint, so the stretched layout is never seen. Children added later
 * (infinite scroll) and children that change height are measured as they come.
 */
export function useMasonry(): (grid: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((grid: HTMLElement | null) => {
    stop.current?.();
    stop.current = null;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    grid.classList.add('is-masonry');

    let gap = 0;
    const readGap = () => { gap = parseFloat(getComputedStyle(grid).columnGap) || 0; };
    const fit = (el: Element) => {
      if (!(el instanceof HTMLElement)) return;
      // offsetHeight ignores transforms, so a card mid entrance or hover measures true.
      const height = el.offsetHeight;
      el.style.gridRowEnd = height ? `span ${Math.ceil((height + gap) / TRACK)}` : '';
    };

    readGap();
    const sizes = new ResizeObserver((entries) => entries.forEach((entry) => fit(entry.target)));
    const watch = (el: Element) => { fit(el); sizes.observe(el); };
    Array.from(grid.children).forEach(watch);

    const added = new MutationObserver((records) => records.forEach((record) => {
      record.addedNodes.forEach((node) => { if (node instanceof Element) watch(node); });
      record.removedNodes.forEach((node) => { if (node instanceof Element) sizes.unobserve(node); });
    }));
    added.observe(grid, { childList: true });

    // The gap is a token that changes at the phone breakpoint.
    const resized = () => { readGap(); Array.from(grid.children).forEach(fit); };
    window.addEventListener('resize', resized);

    stop.current = () => {
      sizes.disconnect();
      added.disconnect();
      window.removeEventListener('resize', resized);
    };
  }, []);
}
