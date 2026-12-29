import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../motion';
import '../styles/Ocean.css';

/**
 * The treasure: a trade, told on a half-minute loop. Gold glints from a chest
 * by a wreck and a diver follows it down by torchlight. The lid is pushed up
 * from inside: a small octopus lives there, and the gold is its own. The
 * diver holds out a pearl; the octopus takes it, hands back one coin, waves,
 * and pulls the lid shut behind it as the diver swims off with the find.
 *
 * It is a real scene drawn by the graphics chip (src/ocean), read only as the
 * row comes near. The sea, the wreck and the reef are drawn behind the cards;
 * the chest and everyone who comes to it in front of them. Until it is ready
 * there is a still of the empty sea, and with reduced motion, data saver, a
 * phone too weak for it, or no WebGL, a still of the trade is all there is.
 */
type Showing = 'waiting' | 'playing' | 'still';

function tooMuchToAsk(): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (nav.deviceMemory !== undefined && nav.deviceMemory <= 2) || nav.connection?.saveData === true
    || typeof IntersectionObserver === 'undefined' || typeof DecompressionStream === 'undefined';
}

export function Ocean() {
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  const [showing, setShowing] = useState<Showing>('waiting');

  useEffect(() => {
    if (reduced || tooMuchToAsk()) {
      setShowing('still');
      return undefined;
    }
    setShowing('waiting');
    let leave: (() => void) | null = null, gone = false;
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      import('../ocean/stage').then(({ enter }) => {
        if (gone || !box.current || !back.current || !front.current) return;
        leave = enter(box.current, back.current, front.current, (ok) => setShowing(ok ? 'playing' : 'still'));
      }).catch(() => { if (!gone) setShowing('still'); });
    }, { rootMargin: '700px 0px' });
    if (box.current) near.observe(box.current);
    return () => {
      gone = true;
      near.disconnect();
      leave?.();
    };
  }, [reduced]);

  return (
    <>
      <div ref={box} className="storyscene ocean" data-showing={showing} aria-hidden="true">
        <canvas ref={back} />
      </div>
      <div className="storyscene storyscene--front ocean ocean--front" data-showing={showing} aria-hidden="true">
        <canvas ref={front} />
      </div>
    </>
  );
}
