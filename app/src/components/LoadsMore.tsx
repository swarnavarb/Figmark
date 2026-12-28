import { useEffect, useRef, useState } from 'react';
import { Spinner } from './Spinner';

/**
 * How near the end of a list counts as reaching it: within `ahead` pixels
 * below the screen, or anywhere above it. A fling lands on the footer, past
 * the end, and the list has to go on from there too.
 */
export const nearEnd = (ahead: number): string => `1000000px 0px ${ahead}px 0px`;

/**
 * The end of a list that has more to it: asks for the next part by itself as
 * the reader comes near, with a ring turning if they get there first. There is
 * something to press only when a part did not arrive.
 *
 * `ahead` is how far below the screen it starts, in pixels.
 */
export function LoadsMore({ onReach, busy, failed = false, ahead = 900 }: {
  onReach: () => void; busy: boolean; failed?: boolean; ahead?: number;
}) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const reach = useRef(onReach);
  reach.current = onReach;
  const ready = !busy && !failed;
  useEffect(() => {
    if (!node || !ready) return;
    if (typeof IntersectionObserver === 'undefined') {
      reach.current();
      return;
    }
    // Made again after every part, and a new watcher reports at once when the
    // end is still in sight - so a short part carries straight on to the next.
    const watch = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) reach.current();
    }, { rootMargin: nearEnd(ahead) });
    watch.observe(node);
    return () => watch.disconnect();
  }, [node, ready, ahead]);
  return (
    <div ref={setNode} className="loadsmore">
      {failed && !busy
        ? <button type="button" className="chmore" onClick={onReach}>Could not load the rest. Try again</button>
        : <Spinner size={18} label="Loading more" />}
    </div>
  );
}
