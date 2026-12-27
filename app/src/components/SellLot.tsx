import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../motion';
import { ExampleFace } from './ExampleFace';
import { Icon } from './Icon';
import { Thing } from './SellFilms';

/**
 * Lots and routes, as something to try: the seller's ticks on one side, and
 * what each buyer sees on the other, so one tap is seen to reach everybody.
 *
 * It ticks the first two steps by itself once it is on screen, then leaves the
 * rest to the reader. Under reduced motion it waits to be pressed.
 */
const STOPS = [
  { step: 'Reached Tokyo warehouse', told: 'At the Tokyo warehouse' },
  { step: 'On the flight', told: 'On the flight to India' },
  { step: 'At customs', told: 'At customs' },
  { step: 'Reached India', told: 'In India, posting soon' },
];
const BUYERS = [
  { name: 'Meera', face: 1, item: 'Robot figure', kind: 'robot' },
  { name: 'Dev', face: 2, item: 'Sneakers', kind: 'shoe' },
  { name: 'Tara', face: 5, item: 'Card pack', kind: 'card' },
] as const;
const SHOWN = 2;

export function SellLot() {
  const reduced = useReducedMotion();
  const [done, setDone] = useState(0);
  const [touched, setTouched] = useState(false);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!box.current || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver((entries) => setSeen(entries[entries.length - 1]!.isIntersecting), { rootMargin: '-35% 0px -35%' });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!seen || touched || reduced || done >= SHOWN) return;
    const next = window.setTimeout(() => setDone(done + 1), 1500);
    return () => window.clearTimeout(next);
  }, [seen, touched, reduced, done]);

  const over = done === STOPS.length;
  const press = () => { setTouched(true); setDone(over ? 0 : done + 1); };

  return (
    <div ref={box} className="selllot" data-done={done}>
      <div className="selllot__side">
        <p className="selllot__who"><Icon name="box" size={18} />You tick a step</p>
        <div className="selllot__lot">
          <p className="selllot__name"><b>Tokyo lot</b><span>Import shipment</span></p>
          <ol className="selllot__steps">
            {STOPS.map(({ step }, n) => (
              <li key={step} data-state={n < done ? 'done' : n === done ? 'next' : 'later'}>
                <span className="selllot__dot">{n < done && <Icon name="check" size={15} />}</span>{step}
              </li>
            ))}
          </ol>
          <button type="button" className="selllot__tick" onClick={press}>
            {over ? 'Start again' : <><Icon name="check" size={18} />Tick “{STOPS[done]!.step}”</>}
          </button>
        </div>
      </div>

      <span className="selllot__to" aria-hidden="true"><Icon name="right" size={24} /></span>

      <div className="selllot__side">
        <p className="selllot__who"><Icon name="users" size={18} />Buyers are notified automatically</p>
        <ul className="selllot__buyers">
          {BUYERS.map(({ name, face, item, kind }, n) => (
            <li key={name}>
              <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true"><ExampleFace x={20} y={20} r={20} n={face} /></svg>
              <span className="selllot__buyer">
                <b>{name}</b><small>{item}</small>
                <span key={done} className="selllot__told" style={{ animationDelay: `${n * 90}ms` }}>{done ? STOPS[done - 1]!.told : 'Order placed'}</span>
              </span>
              <svg viewBox="0 0 26 26" width="38" height="38" aria-hidden="true"><Thing kind={kind} /></svg>
            </li>
          ))}
        </ul>
        <p className="selllot__rest" aria-live={touched ? 'polite' : 'off'}>
          {done ? `And everyone else in the lot: ${STOPS[done - 1]!.told}.` : 'And everyone else in the lot.'}
        </p>
      </div>
    </div>
  );
}
