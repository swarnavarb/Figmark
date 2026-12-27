import { useEffect, useRef, useState, type PointerEvent, type ReactNode, type Ref } from 'react';
import { haptic } from '../haptics';
import { reducedMotion } from '../motion';
import { Velocity, springKeyframes } from '../spring';
import { Confetti } from './Confetti';
import { BoxedToy, toyName, type ToyMood } from './LearnToys';

const POKED = {
  stuck: ['Hey! That tickles!', 'I can’t move my arms!', 'Knock knock. Who’s there? Me. Still in a box.'],
  hope: ['I can move a little now!', 'Keep going!', 'I can almost reach you!'],
  free: ['Whee!', 'High five!', 'This is much better than a box!'],
};

const MAX_TILT = 16;
const clamp = (value: number, max: number) => Math.max(-max, Math.min(max, value));

/**
 * The guide's toy, big: tap it and it answers, drag it sideways to shake its
 * box. Its eyes follow a mouse. None of it is needed to read the guide.
 */
export function LearnStage({ id, icon, total, done, heading, children, stageRef }: {
  id: string; icon: string; total: number; done: number; heading: ReactNode; children?: ReactNode; stageRef?: Ref<HTMLElement>;
}) {
  const name = toyName(id);
  const free = total > 0 && done >= total;
  const [poke, setPoke] = useState(0);
  const [dizzy, setDizzy] = useState(false);
  const [party, setParty] = useState(0);
  const wasFree = useRef(free);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<SVGGElement>(null);
  const toy = useRef<SVGGElement>(null);
  const pupils = useRef<SVGGElement>(null);
  const drag = useRef<{ x: number; tilt: number; moved: boolean; way: number; turns: number } | null>(null);
  const speed = useRef(new Velocity());
  const justDragged = useRef(false);
  const calm = useRef<number>();

  useEffect(() => () => window.clearTimeout(calm.current), []);

  useEffect(() => {
    if (free && !wasFree.current) setParty((n) => n + 1);
    wasFree.current = free;
    setPoke(0);
  }, [free, done]);

  // Eyes on the mouse. A phone has none, and the toy just looks ahead.
  useEffect(() => {
    if (reducedMotion() || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    let frame = 0;
    const look = (event: globalThis.PointerEvent) => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = button.current?.getBoundingClientRect();
        if (!rect || !pupils.current) return;
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        const far = Math.max(60, Math.hypot(dx, dy));
        pupils.current.style.transform = `translate(${(dx / far) * 3}px, ${(dy / far) * 3.5}px)`;
      });
    };
    window.addEventListener('pointermove', look, { passive: true });
    return () => { window.removeEventListener('pointermove', look); cancelAnimationFrame(frame); };
  }, []);

  /** The box leans with the hand; the toy inside lags behind it. */
  const lean = (tilt: number) => {
    if (box.current) box.current.style.transform = `rotate(${tilt}deg)`;
    if (toy.current) toy.current.style.transform = `translateX(${-tilt * 0.7}px) rotate(${-tilt * 0.6}deg)`;
  };

  const down = (event: PointerEvent<HTMLButtonElement>) => {
    justDragged.current = false;
    if (event.button !== 0 || !event.isPrimary || reducedMotion()) return;
    for (const node of [box.current, toy.current]) node?.getAnimations().forEach((motion) => motion.cancel());
    drag.current = { x: event.clientX, tilt: 0, moved: false, way: 0, turns: 0 };
    speed.current.reset(0, event.timeStamp);
  };

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const hold = drag.current;
    if (!hold) return;
    const dx = event.clientX - hold.x;
    if (!hold.moved) {
      if (Math.abs(dx) < 6) return;
      hold.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const tilt = clamp(dx * 0.22, MAX_TILT);
    const way = Math.sign(tilt - hold.tilt);
    if (way && way !== hold.way) {
      hold.way = way;
      hold.turns += 1;
      if (hold.turns > 1) haptic('tap');
      if (hold.turns === 6) setDizzy(true);
    }
    hold.tilt = tilt;
    speed.current.track(tilt, event.timeStamp);
    lean(tilt);
  };

  const up = (event: PointerEvent<HTMLButtonElement>) => {
    const hold = drag.current;
    drag.current = null;
    if (!hold?.moved) return;
    justDragged.current = event.type === 'pointerup';
    const v = clamp(speed.current.at(event.timeStamp) * 1000, 260);
    lean(0);
    if (hold.tilt) {
      const swing = springKeyframes(hold.tilt, 0, v, (tilt) => `rotate(${tilt}deg)`, { duration: 0.5, bounce: 0.45 });
      box.current?.animate(swing.keyframes, { duration: swing.ms, easing: 'linear' });
      const rattle = springKeyframes(-hold.tilt, 0, -v, (tilt) => `translateX(${tilt * 0.7}px) rotate(${tilt * 0.6}deg)`, { duration: 0.42, bounce: 0.6 });
      toy.current?.animate(rattle.keyframes, { duration: rattle.ms, easing: 'linear' });
    }
    window.clearTimeout(calm.current);
    calm.current = window.setTimeout(() => setDizzy(false), 1800);
  };

  const tap = () => {
    if (justDragged.current) { justDragged.current = false; return; }
    haptic('tap');
    setPoke((n) => n + 1);
    if (reducedMotion()) return;
    const hop = springKeyframes(0, 0.001, free ? -520 : -260, (y) => `translateY(${y}px)`, { duration: 0.5, bounce: 0.35 });
    toy.current?.animate(hop.keyframes, { duration: hop.ms, easing: 'linear' });
  };

  const stage = free ? 'free' : done > 0 ? 'hope' : 'stuck';
  const left = total - done;
  const ties = `${left} ${left === 1 ? 'tie' : 'ties'}`;
  const opening = !total ? `I’m ${name}. Hello!`
    : free ? 'I’m free! Thank you!'
      : done ? `Snip! ${ties} to go.`
        : `I’m ${name}. Read a part and cut a tie. Only ${ties} to go!`;
  const line = dizzy ? 'Whoa! Everything is spinning!' : poke ? POKED[stage][(poke - 1) % POKED[stage].length]! : opening;
  const mood: ToyMood | undefined = dizzy ? 'dizzy' : undefined;

  return (
    <header className="learn__stage" ref={stageRef}>
      {heading}
      <button ref={button} type="button" className="learn__toy" onClick={tap}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        aria-label={`${name} the toy, ${free ? 'out of the box' : `${ties} left`}. Say hello`}>
        <BoxedToy id={id} icon={icon} total={total} done={done} where={free || !total ? 'out' : 'box'} mood={mood} boxRef={box} toyRef={toy} pupilsRef={pupils} />
        <Confetti run={party} />
      </button>
      <div className="learn__talk">
        <p className="learn__bubble" role="status">{line}</p>
        {children}
      </div>
    </header>
  );
}
