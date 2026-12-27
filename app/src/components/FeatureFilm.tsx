import { useCallback, useEffect, useRef, useState } from 'react';
import type { Film } from './FilmKit';
import { useReducedMotion } from '../motion';

/** The opening picture is short, each step long enough to read, and the ending longest. */
const OPEN_MS = 500;
const STEP_MS = 1300;
const END_MS = 3200;

/**
 * One film. It plays round and round while it is on screen, and rests when it
 * is not. Under reduced motion it stands still on its last picture until
 * somebody presses play.
 */
export function FeatureFilm({ film, title, sky, part, onEnd }: {
  film: Film; title: string; sky: string;
  /** Only this stretch of the film, for a screen that several points share. */
  part?: [from: number, to: number];
  /** Called when it has played through, instead of starting over. */
  onEnd?: () => void;
}) {
  const [from, to] = part ?? [0, film.steps];
  const reduced = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(reduced ? to : from);
  const [seen, setSeen] = useState(false);
  /** What the reader chose with the button; until then, motion plays unless they ask for less. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const playing = chosen ?? !reduced;
  const running = playing && seen;

  // Another film or stretch on the same screen starts from its own beginning.
  useEffect(() => { setStep(playing ? from : to); }, [film, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (chosen === null && reduced) setStep(to);
  }, [reduced, chosen, to]);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const watch = new IntersectionObserver((entries) => setSeen(entries[entries.length - 1]!.isIntersecting), { threshold: 0.25 });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const wait = step === from ? OPEN_MS : step >= to ? END_MS : STEP_MS;
  useEffect(() => {
    if (!running) return;
    const next = window.setTimeout(() => {
      if (step < to) setStep(step + 1);
      else if (onEnd) onEnd();
      else setStep(from);
    }, wait);
    return () => window.clearTimeout(next);
  }, [running, step, wait, from, to, onEnd]);

  const toggle = useCallback(() => setChosen(!playing), [playing]);

  return (
    <div ref={box} className="sfilm" style={{ backgroundColor: sky }} data-step={step}>
      <svg key={title} viewBox="0 0 320 190" className="sfilm__svg" aria-hidden="true">{film.draw(step)}</svg>
      <span className="sfilm__line" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.min(1, Math.max(0, (step - from) / (to - from)))})` }} />
      </span>
      <button type="button" className="sfilm__play" onClick={toggle} aria-label={`${playing ? 'Pause' : 'Play'} demo: ${title}`}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
          {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5v14l11-7z" />}
        </svg>
      </button>
    </div>
  );
}
