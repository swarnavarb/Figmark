import type { CSSProperties, ReactNode, Ref } from 'react';
import { GOLD, INK } from './FilmKit';
import '../styles/LearnToys.css';

/**
 * The toys on Learn's shelf, one for each guide.
 *
 * Each is held in its box by twist ties, one for every part of its guide, and
 * a part read cuts a tie. The drawing only ever shows a state (how many ties
 * are cut, in the box or out of it); the stylesheet moves things between them,
 * so under reduced motion it is still a complete picture.
 *
 * A guide the operators add has no toy of its own: it gets the robot, with the
 * guide's icon on its chest.
 */
export type ToyMood = 'stuck' | 'hope' | 'free' | 'dizzy';

interface ToyLook {
  name: string;
  /** The box and the guide's own colour. Dark enough to carry white words. */
  tone: string;
  /** Arms and legs. */
  limb: string;
  /** Where the face sits, and where the arms and legs join. */
  eyes: { y: number; gap: number };
  mouth: number;
  arm: { x: number; y: number };
  hip: number;
  body: (icon: string) => ReactNode;
}

const TOYS: Record<string, ToyLook> = {
  start: {
    name: 'Wavy', tone: '#A81E5B', limb: '#D98A1F', eyes: { y: 78, gap: 11 }, mouth: 92, arm: { x: 30, y: 84 }, hip: 108,
    body: () => (
      <>
        <path d="m88 84 13-17" stroke={GOLD} strokeWidth="14" strokeLinecap="round" />
        {[[38, 34], [52.5, 24], [67.5, 26], [82, 38]].map(([x, y]) => <path key={x} d={`M${x} ${y}v40`} stroke={GOLD} strokeWidth="13" strokeLinecap="round" />)}
        <rect x="31" y="58" width="58" height="54" rx="22" fill={GOLD} />
        <path d="M45.2 40v16M60 36v18M74.8 40v16" stroke="#D98A1F" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
      </>
    ),
  },
  buy: {
    name: 'Baggy', tone: '#1D45D1', limb: '#C93A5E', eyes: { y: 70, gap: 12 }, mouth: 86, arm: { x: 26, y: 74 }, hip: 110,
    body: () => (
      <>
        <path d="M43 50V38a17 17 0 0 1 34 0v12" fill="none" stroke="#C93A5E" strokeWidth="6" strokeLinecap="round" />
        <path d="M31 46h58l7 60q.6 7-6 7H30q-6.6 0-6-7Z" fill="#FF8FA3" />
        <path d="M31 46h58l1.2 9H29.8Z" fill="#FFB9C5" />
      </>
    ),
  },
  orders: {
    name: 'Vroom', tone: '#0B6E69', limb: '#2C6E9B', eyes: { y: 56, gap: 13 }, mouth: 88, arm: { x: 24, y: 78 }, hip: 108,
    body: () => (
      <>
        <path d="M18 54v14M102 54v14" stroke="#2C6E9B" strokeWidth="6" strokeLinecap="round" />
        <rect x="23" y="30" width="74" height="80" rx="16" fill="#7BDFF2" />
        <rect x="31" y="40" width="58" height="32" rx="10" fill="#123B57" />
        <circle cx="35" cy="88" r="7" fill={GOLD} /><circle cx="85" cy="88" r="7" fill={GOLD} />
        <rect x="21" y="100" width="78" height="10" rx="5" fill="#F5F0FF" />
      </>
    ),
  },
  sell: {
    name: 'Pip', tone: '#4A2199', limb: '#96601F', eyes: { y: 74, gap: 13 }, mouth: 90, arm: { x: 24, y: 80 }, hip: 108,
    body: () => (
      <>
        <path d="M60 42V28" stroke="#96601F" strokeWidth="3.6" strokeLinecap="round" /><circle cx="60" cy="25" r="6" fill="#A78BFA" />
        <rect x="22" y="40" width="76" height="70" rx="14" fill="#F0B25A" />
        <path d="M22 58h76" stroke="#B7742F" strokeWidth="2" opacity="0.6" />
        <rect x="53" y="40" width="14" height="18" fill="#FBE3B2" />
      </>
    ),
  },
  services: {
    name: 'Scout', tone: '#1B6438', limb: '#B07A12', eyes: { y: 70, gap: 12 }, mouth: 85, arm: { x: 22, y: 78 }, hip: 106,
    body: () => (
      <>
        <g className="toy__spin"><path d="m36 22 24-6v12Z" fill="#F5F0FF" /><path d="m84 22-24-6v12Z" fill="#E4572E" /></g>
        <path d="M60 36V22" stroke="#B07A12" strokeWidth="4" strokeLinecap="round" />
        <circle cx="60" cy="73" r="39" fill="#E8AE2F" /><circle cx="60" cy="73" r="31" fill="#FFF8E7" />
        <path d="M60 45v5M60 96v5M32 73h5M83 73h5" stroke="#B07A12" strokeWidth="3" strokeLinecap="round" />
      </>
    ),
  },
  social: {
    name: 'Chatty', tone: '#A83610', limb: '#C9BDEB', eyes: { y: 62, gap: 13 }, mouth: 78, arm: { x: 20, y: 72 }, hip: 98,
    body: () => (
      <>
        <path d="m74 96 24 16-6-28Z" fill="#FFFFFF" />
        <rect x="16" y="32" width="88" height="70" rx="30" fill="#FFFFFF" />
      </>
    ),
  },
  quests: {
    name: 'Champ', tone: '#7D5200', limb: '#C77F0A', eyes: { y: 54, gap: 12 }, mouth: 69, arm: { x: 36, y: 80 }, hip: 110,
    body: () => (
      <>
        <path d="M34 42H22q0 26 18 28M86 42h12q0 26-18 28" fill="none" stroke="#C77F0A" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="53" y="84" width="14" height="18" fill="#C77F0A" />
        <path d="M31 32h58v26a29 32 0 0 1-58 0Z" fill="#FFC531" />
        <path d="M31 32h58v8H31Z" fill="#FFE08A" />
        <rect x="38" y="98" width="44" height="14" rx="5" fill="#6B3F1D" />
      </>
    ),
  },
  help: {
    name: 'Bobby', tone: '#A61C38', limb: '#C9BDEB', eyes: { y: 68, gap: 9 }, mouth: 81, arm: { x: 20, y: 80 }, hip: 106,
    body: () => (
      <>
        <circle cx="60" cy="72" r="32" fill="none" stroke="#FFFFFF" strokeWidth="19" />
        <circle cx="60" cy="72" r="32" fill="none" stroke="#FF5D5D" strokeWidth="19" strokeDasharray="25.13 25.13" strokeDashoffset="12.56" />
        <circle cx="60" cy="72" r="23" fill="#FFE9DC" />
      </>
    ),
  },
};

const ROBOT: ToyLook = {
  name: 'Robo', tone: '#33405A', limb: '#8FA3C4', eyes: { y: 48, gap: 11 }, mouth: 60, arm: { x: 28, y: 80 }, hip: 110,
  body: (icon) => (
    <>
      <path d="M60 30V20" stroke="#8FA3C4" strokeWidth="4" strokeLinecap="round" /><circle cx="60" cy="17" r="5" fill="#FF8FA3" />
      <rect x="30" y="29" width="60" height="42" rx="13" fill="#DCE5F5" />
      <rect x="28" y="74" width="64" height="38" rx="11" fill="#B9C8E3" />
      <text x="60" y="101" textAnchor="middle" fontSize="22">{icon}</text>
    </>
  ),
};

const lookOf = (id: string): ToyLook => (Object.prototype.hasOwnProperty.call(TOYS, id) ? TOYS[id]! : ROBOT);
export const toyName = (id: string): string => lookOf(id).name;
export const toyTone = (id: string): string => lookOf(id).tone;

const MOUTHS: Record<ToyMood, ReactNode> = {
  stuck: <path d="M-6 2.5q6-6 12 0" fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />,
  hope: <path d="M-6-1q6 6 12 0" fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />,
  free: <path d="M-8-3h16q-1 11-8 11t-8-11Z" fill={INK} />,
  dizzy: <path d="M-8 1q2.7-5 5.3 0t5.3 0 5.4 0" fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />,
};

function Limb({ x, y, side, color }: { x: number; y: number; side: 'l' | 'r'; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={`toy__arm toy__arm--${side}`}><path d="M0 0v24" stroke={color} strokeWidth="8" strokeLinecap="round" /><circle cy="26" r="6.5" fill={color} /></g>
    </g>
  );
}

/** The toy itself, in a 120 x 140 space with its feet on the bottom edge. */
function Toy({ id, icon, mood, pupils }: { id: string; icon: string; mood: ToyMood; pupils?: Ref<SVGGElement> }) {
  const look = lookOf(id);
  const { eyes, mouth, arm, hip } = look;
  // On a dark windscreen the mouth is still on the paint below it, so only the eyes sit on glass.
  return (
    <g className={`toy toy--${mood}`}>
      {[46, 74].map((x) => (
        <g key={x}>
          <path d={`M${x} ${hip}V${130}`} stroke={look.limb} strokeWidth="9" strokeLinecap="round" />
          <rect x={x < 60 ? x - 13 : x - 6} y="128" width="19" height="11" rx="5.5" fill={look.limb} />
        </g>
      ))}
      <Limb x={arm.x} y={arm.y} side="l" color={look.limb} />
      <Limb x={120 - arm.x} y={arm.y} side="r" color={look.limb} />
      {look.body(icon)}
      {mood === 'dizzy' ? (
        [-eyes.gap, eyes.gap].map((x) => (
          <g key={x} transform={`translate(${60 + x} ${eyes.y})`}><circle r="8" fill="#FFFFFF" /><path d="m-3.5-3.5 7 7m0-7-7 7" stroke={INK} strokeWidth="2.6" strokeLinecap="round" /></g>
        ))
      ) : (
        <g className="toy__eyes" style={{ transformOrigin: `60px ${eyes.y}px` }}>
          {[-eyes.gap, eyes.gap].map((x) => <ellipse key={x} cx={60 + x} cy={eyes.y} rx="7" ry="8" fill="#FFFFFF" />)}
          <g ref={pupils} className="toy__pupils">
            {[-eyes.gap, eyes.gap].map((x) => (
              <g key={x}><circle cx={60 + x} cy={eyes.y + 1} r="4" fill={INK} /><circle cx={61.5 + x} cy={eyes.y - 0.5} r="1.3" fill="#FFFFFF" /></g>
            ))}
          </g>
        </g>
      )}
      <g transform={`translate(60 ${mouth})`}>{MOUTHS[mood]}</g>
    </g>
  );
}

/* Where the ties go, in the order they are cut: wrists and ankles first, then
   round the middle, and the ones over the head last. Never across the face. */
const TIES: [number, number, number, number][] = [
  [46, 164, 74, 160], [126, 160, 154, 164], [70, 196, 100, 192], [100, 192, 130, 196],
  [44, 178, 156, 172], [44, 168, 156, 176], [44, 184, 156, 186], [46, 190, 154, 180],
  [48, 88, 152, 104], [44, 104, 156, 90], [44, 98, 156, 98], [44, 110, 156, 106],
];

/** One tie. Which half falls where is the stylesheet's. */
function Tie({ at: [x1, y1, x2, y2], cut }: { at: [number, number, number, number]; cut: boolean }) {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2 + 1.5;
  const wire = (d: string) => (
    <>
      <path d={d} fill="none" stroke={INK} strokeWidth="5" strokeLinecap="round" opacity="0.55" />
      <path d={d} fill="none" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" />
    </>
  );
  return (
    <g className={`toytie${cut ? ' is-cut' : ''}`}>
      <g className="toytie__pins"><circle cx={x1} cy={y1} r="2.5" fill={INK} opacity="0.5" /><circle cx={x2} cy={y2} r="2.5" fill={INK} opacity="0.5" /></g>
      <g className="toytie__half toytie__half--l">{wire(`M${x1} ${y1}Q${(x1 + mx) / 2} ${my} ${mx} ${my}l-4 -5`)}</g>
      <g className="toytie__half toytie__half--r">{wire(`M${x2} ${y2}Q${(x2 + mx) / 2} ${my} ${mx} ${my}l4 -5`)}</g>
    </g>
  );
}

/**
 * How many of the ties drawn are cut. A very long guide has more parts than a
 * box has room for ties, so there they stand for a share of it.
 */
function tiesFor(total: number, done: number): { drawn: number; cut: number } {
  const drawn = Math.min(total, TIES.length);
  return { drawn, cut: done >= total ? drawn : Math.floor((done / Math.max(1, total)) * drawn) };
}

export interface BoxedToyProps {
  id: string;
  icon?: string;
  total?: number;
  done?: number;
  /** `box`: in it. `out`: standing in front of it, opened. `loose`: no box at all. */
  where?: 'box' | 'out' | 'loose';
  mood?: ToyMood;
  /** The factory's sticker over the lid, and a lid that has been opened. */
  sealed?: boolean;
  opened?: boolean;
  className?: string;
  /** The parts a hand moves: the whole box, and the toy inside it. */
  boxRef?: Ref<SVGGElement>;
  toyRef?: Ref<SVGGElement>;
  pupilsRef?: Ref<SVGGElement>;
}

export function BoxedToy({ id, icon = '', total = 0, done = 0, where = 'box', mood, sealed = false, opened = false, className = '', boxRef, toyRef, pupilsRef }: BoxedToyProps) {
  const { drawn, cut } = tiesFor(total, done);
  const feels = mood ?? (where !== 'box' ? 'free' : done > 0 ? 'hope' : 'stuck');
  return (
    <svg viewBox="0 0 200 250" className={`toybox toybox--${where}${opened || where === 'out' ? ' is-opened' : ''} ${className}`} style={{ '--toy': toyTone(id) } as CSSProperties} aria-hidden="true">
      <g ref={boxRef} className="toybox__swing">
        {where !== 'loose' && (
          <g className="toybox__case">
            <g className="toybox__lid">
              <path d="M34 14h132q8 0 8 8v30H26V22q0-8 8-8Z" className="toybox__card" />
              <path d="M84 24h32a4 4 0 0 1 0 8h-32a4 4 0 0 1 0-8Z" fill={INK} opacity="0.55" />
            </g>
            <rect x="20" y="42" width="160" height="202" rx="10" className="toybox__card" />
            <path d="M20 52q0-10 10-10h140q10 0 10 10v6H20Z" fill="#FFFFFF" opacity="0.16" />
            <text x="100" y="72" textAnchor="middle" className="toybox__name">{toyName(id)}</text>
            <rect x="32" y="82" width="136" height="134" rx="12" className="toybox__back" />
            <path d="M42 230h54" stroke="#FFFFFF" strokeWidth="5" strokeLinecap="round" opacity="0.5" />
            <path d="M134 224v12m5-12v12m6-12v12m4-12v12m6-12v12" stroke="#FFFFFF" strokeWidth="2" opacity="0.7" />
          </g>
        )}
        <g className="toybox__toy"><g ref={toyRef} className="toybox__swing"><g transform="translate(46.6 85) scale(0.89)"><Toy id={id} icon={icon} mood={feels} pupils={pupilsRef} /></g></g></g>
        {where !== 'loose' && (
          <g className="toybox__front">
            {TIES.slice(0, drawn).map((at, n) => <Tie key={n} at={at} cut={n < cut} />)}
            <path d="M58 82h26L46 216h-2q-12 0-12-12v-32ZM98 82h12L72 216H60Z" fill="#FFFFFF" className="toybox__shine" />
            <rect x="32" y="82" width="136" height="134" rx="12" fill="none" stroke="#FFFFFF" strokeWidth="2.5" opacity="0.55" />
            {sealed && <g><rect x="70" y="32" width="60" height="20" rx="4" fill={GOLD} /><text x="100" y="46" textAnchor="middle" className="toybox__seal">SEALED</text></g>}
          </g>
        )}
      </g>
    </svg>
  );
}
