import type { ReactNode } from 'react';
import { ExampleFace as Face } from './ExampleFace';
import '../styles/Film.css';

/**
 * What the tours' little films are drawn with.
 *
 * Each film is a drawing in a 320 x 190 box told in a few steps. The player
 * (FeatureFilm) counts the steps; a scene only says what is on screen at each,
 * and the stylesheet moves things between them. So a paused film, and the
 * still one shown under reduced motion, is always a complete picture.
 *
 * Names, prices and counts are examples. What happens in a film is something
 * the app does today.
 */
export interface Film {
  /** How many steps after the opening picture. */
  steps: number;
  draw: (step: number) => ReactNode;
}

export const INK = '#1C1438';
export const GREEN = '#148A57';
export const VIOLET = '#6D3BEB';
export const GOLD = '#FFD166';
export const PALE = '#ECE8F8';

type Spot = { x: number; y: number };

/** Something that arrives at a step, and leaves when `on` turns false. */
export function In({ x = 0, y = 0, on, delay = 0, children }: Partial<Spot> & { on: boolean; delay?: number; children: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={`sfilm-in${on ? ' is-on' : ''}`} style={{ transitionDelay: on ? `${delay}ms` : '0ms' }}>{children}</g>
    </g>
  );
}

/** Something that travels: it glides whenever its place changes. */
export function Move({ x, y, on = true, children }: Spot & { on?: boolean; children: ReactNode }) {
  return <g className="sfilm-move" style={{ transform: `translate(${x}px, ${y}px)`, opacity: on ? 1 : 0 }}>{children}</g>;
}

export function Tick({ x, y, r = 9, fill = GREEN }: Spot & { r?: number; fill?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${r / 10})`}>
      <circle r="10" fill={fill} />
      <path d="m-4.6.2 3 3.2 6-6.4" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

/** A white card: a face or picture, one or two lines, and something at its right end. */
export function Card({ x, y, w, title, sub, on = true, delay, face, art, end }: Spot & {
  w: number; title: string; sub?: string; on?: boolean; delay?: number; face?: number; art?: ReactNode; end?: ReactNode;
}) {
  const inset = face !== undefined || art ? 42 : 13;
  return (
    <In x={x} y={y} on={on} delay={delay}>
      <rect x="1" y="3" width={w} height="42" rx="12" fill="#160F38" opacity="0.22" />
      <rect width={w} height="42" rx="12" fill="#FFFFFF" />
      {face !== undefined && <Face x={23} y={21} r={12} n={face} />}
      {art && <g transform="translate(9 8)">{art}</g>}
      <text x={inset} y={sub ? 18 : 25.5} className="sfilm-t1">{title}</text>
      {sub && <text x={inset} y="32" className="sfilm-t2">{sub}</text>}
      {end && <g transform={`translate(${w - 20} 21)`}>{end}</g>}
    </In>
  );
}

export function Pill({ x, y, w, text, on = true, delay, fill = '#150F2E', ink = '#FFFFFF' }: Spot & {
  w: number; text: string; on?: boolean; delay?: number; fill?: string; ink?: string;
}) {
  return (
    <In x={x} y={y} on={on} delay={delay}>
      <rect width={w} height="28" rx="14" fill={fill} />
      <text x={w / 2} y="18.5" textAnchor="middle" className="sfilm-t3" style={{ fill: ink }}>{text}</text>
    </In>
  );
}

/** A button, squashed while `down`, with the ring a finger leaves. */
export function Button({ x, y, w, text, down = false, fill = VIOLET, ink = '#FFFFFF' }: Spot & { w: number; text: string; down?: boolean; fill?: string; ink?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={`sfilm-btn${down ? ' is-down' : ''}`}>
        <rect width={w} height="30" rx="15" fill={fill} />
        <text x={w / 2} y="19.5" textAnchor="middle" className="sfilm-t3" style={{ fill: ink }}>{text}</text>
      </g>
      <g transform={`translate(${w / 2} 15)`}><circle r="22" className={`sfilm-ring${down ? ' is-on' : ''}`} /></g>
    </g>
  );
}

/** A white sheet things are written on. */
export function Sheet({ x, y, w, h, children }: Spot & { w: number; h: number; children?: ReactNode }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x="1" y="3" width={w} height={h} rx="14" fill="#160F38" opacity="0.2" />
      <rect width={w} height={h} rx="14" fill="#FFFFFF" />
      {children}
    </g>
  );
}

export function Words({ x, y, children, big = false, head = false, end = false, fill }: Spot & { children: ReactNode; big?: boolean; head?: boolean; end?: boolean; fill?: string }) {
  return (
    <text x={x} y={y} textAnchor={end ? 'end' : 'start'} className={head ? 'sfilm-head' : big ? 'sfilm-t1' : 'sfilm-t2'} style={fill ? { fill } : undefined}>{children}</text>
  );
}

/** A bar that fills to `part` of its width. */
export function Bar({ x, y, w, part, fill = GREEN, h = 8 }: Spot & { w: number; part: number; fill?: string; h?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height={h} rx={h / 2} fill={PALE} />
      <rect width={w} height={h} rx={h / 2} fill={fill} className="sfilm-bar" style={{ transform: `scaleX(${part})` }} />
    </g>
  );
}

const THINGS = {
  robot: ['#FF8FA3', <><rect x="7" y="8" width="12" height="9" rx="2.5" fill="#FFFFFF" /><rect x="9" y="18" width="8" height="5" rx="1.5" fill="#FFFFFF" /><path d="M13 8V5" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" /><circle cx="10.6" cy="12.4" r="1.4" fill={INK} /><circle cx="15.4" cy="12.4" r="1.4" fill={INK} /></>],
  shoe: ['#3B82F6', <><path d="M4 17V10l3-1.5c1.8 3 5 4 8 4.3 4 .5 7 1.6 7 4.2Z" fill="#FFFFFF" /><path d="M4 18.5h18" stroke={GOLD} strokeWidth="2.4" strokeLinecap="round" /></>],
  card: ['#E08A00', <><rect x="8" y="5" width="11" height="16" rx="2" fill="#FFFFFF" /><path d="m13.5 8.5 1.4 2.9 3 .4-2.2 2.1.6 3-2.8-1.5-2.7 1.5.5-3-2.2-2.1 3-.4Z" fill={VIOLET} /></>],
  box: ['#0C8F80', <path d="m13 5 7.5 4v8L13 21l-7.5-4V9ZM5.5 9 13 13l7.5-4M13 13v8" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" />],
} as const;

/** A thing for sale, on its own coloured tile. */
export function Thing({ kind, size = 26 }: { kind: keyof typeof THINGS; size?: number }) {
  const [back, drawing] = THINGS[kind];
  return <g transform={`scale(${size / 26})`}><rect width="26" height="26" rx="7" fill={back} />{drawing}</g>;
}

export function Stars({ on }: { on: number }) {
  return (
    <>
      {[0, 1, 2, 3, 4].map((n) => (
        <In key={n} x={n * 17} on={n < on} delay={n * 90}>
          <path d="m7 0 2.1 4.5 4.9.6-3.6 3.4.9 4.9L7 11l-4.3 2.4.9-4.9L0 5.1l4.9-.6Z" fill="#E08A00" />
        </In>
      ))}
    </>
  );
}

export const list = (n: number) => Array.from({ length: n }, (_, i) => i);
