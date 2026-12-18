import type { CSSProperties, ReactNode } from 'react';
import type { StepMovie as Movie } from './StepMovieHost';
import '../styles/StepMovie.css';

/*
 * The scenes. Each is one small SVG on a transparent stage - no card, no
 * frame, no backdrop - so it plays over the page like a sticker coming to
 * life. Everything moves by transform and opacity only, so a scene keeps its
 * frames even on a busy phone. Timings are in StepMovie.css, all inside the
 * host's 2.6 seconds.
 */

const KRAFT = '#d39a5b';
const KRAFT_DARK = '#a86f37';
const KRAFT_SHADE = '#bf8448';
const ITEM_COLOURS = ['#7c5cff', '#2ec4a6', '#ff6b8b', '#ffb547', '#4aa8ff'];

/** The box: open (flaps up) or shut, with tape that runs on when shut. */
function Box({ x = 160, y = 150, open = false, items }: {
  x?: number; y?: number; open?: boolean;
  /** Dropped in before the flaps close: drawn inside, behind the front. */
  items?: ReactNode;
}) {
  return (
    <g transform={`translate(${x - 160} ${y - 150})`}>
      {/* The inside, seen over the front edge. */}
      <polygon points="115,105 127,94 193,94 205,105" fill={KRAFT_DARK} />
      {items}
      <rect x="115" y="105" width="90" height="48" rx="3" fill={KRAFT} />
      <rect x="115" y="105" width="90" height="7" fill={KRAFT_SHADE} />
      {/* A shipping label, so it reads as a parcel at a glance. */}
      <rect x="176" y="122" width="20" height="14" rx="2" fill="#fff8ec" opacity="0.92" />
      <rect x="179" y="126" width="12" height="2" rx="1" fill="#c9b9a3" />
      <rect x="179" y="130" width="8" height="2" rx="1" fill="#c9b9a3" />
      <g className={open ? 'smv-flap smv-flap--l smv-flap--close' : 'smv-flap smv-flap--l'}>
        <rect x="115" y="100" width="46" height="7" rx="2" fill={KRAFT_SHADE} />
      </g>
      <g className={open ? 'smv-flap smv-flap--r smv-flap--close' : 'smv-flap smv-flap--r'}>
        <rect x="159" y="100" width="46" height="7" rx="2" fill={KRAFT} />
      </g>
      <rect className={open ? 'smv-tape smv-tape--run' : 'smv-tape'} x="152" y="99" width="16" height="26" rx="1.5" fill="#f1d9a8" opacity="0.95" />
    </g>
  );
}

/** One item going in: its photo, or a little figure in a bright colour. */
function Item({ index, of, item }: { index: number; of: number; item: { name: string; photoUrl?: string | null } }) {
  const spread = Math.min(of, 3);
  const x = 160 + (index - (spread - 1) / 2) * 24;
  const colour = ITEM_COLOURS[index % ITEM_COLOURS.length]!;
  const style = { '--i': index } as CSSProperties;
  return (
    <g className="smv-item" style={style}>
      {item.photoUrl ? (
        <>
          <clipPath id={`smv-clip-${index}`}><rect x={x - 13} y={70} width="26" height="34" rx="6" /></clipPath>
          <rect x={x - 14} y={69} width="28" height="36" rx="7" fill="#fff" />
          <image href={item.photoUrl} x={x - 13} y={70} width="26" height="34" preserveAspectRatio="xMidYMid slice" clipPath={`url(#smv-clip-${index})`} />
        </>
      ) : (
        <>
          <rect x={x - 10} y={80} width="20" height="26" rx="6" fill={colour} />
          <circle cx={x} cy={73} r="8" fill={colour} />
          <circle cx={x - 3} cy={72} r="1.4" fill="#fff" />
          <circle cx={x + 3} cy={72} r="1.4" fill="#fff" />
        </>
      )}
    </g>
  );
}

/** The tick that lands when a scene is done. */
function Tick({ x = 222, y = 80 }: { x?: number; y?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="smv-tick">
        <circle r="15" fill="#22c58b" />
        <path d="M-6.5 0.5 L-2 5 L7 -4.5" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </g>
  );
}

function Shadow({ x = 160, y = 156, w = 58 }: { x?: number; y?: number; w?: number }) {
  return <ellipse cx={x} cy={y} rx={w} ry="5" fill="#000" opacity="0.16" />;
}

function Packing({ items }: { items: Movie['items'] }) {
  const list = (items && items.length > 0 ? items : [{ name: 'item' }, { name: 'item' }]).slice(0, 3);
  return (
    <>
      <Shadow />
      <g className="smv-hop">
        <Box open items={list.map((item, index) => <Item key={index} index={index} of={list.length} item={item} />)} />
      </g>
      <Tick />
    </>
  );
}

function Van({ children }: { children?: ReactNode }) {
  return (
    <g>
      {children}
      <rect x="150" y="96" width="92" height="52" rx="6" fill="#7c5cff" />
      <path d="M242 108 h22 l16 18 v22 h-38 z" fill="#6847f0" />
      <path d="M246 112 h15 l11 13 h-26 z" fill="#cfe6ff" />
      <rect x="160" y="108" width="40" height="6" rx="3" fill="#fff" opacity="0.5" />
      <g className="smv-wheel"><circle cx="176" cy="150" r="11" fill="#1d1b2e" /><circle cx="176" cy="150" r="4" fill="#bbb" /><rect x="174.5" y="141" width="3" height="18" fill="#555" /></g>
      <g className="smv-wheel"><circle cx="256" cy="150" r="11" fill="#1d1b2e" /><circle cx="256" cy="150" r="4" fill="#bbb" /><rect x="254.5" y="141" width="3" height="18" fill="#555" /></g>
    </g>
  );
}

function Dispatching() {
  return (
    <>
      <line className="smv-road" x1="0" y1="162" x2="340" y2="162" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" strokeDasharray="14 12" />
      {/* Behind the van: it goes in at the back. */}
      <g className="smv-loadbox">
        <g transform="scale(0.55) translate(-40 118)"><Box /></g>
      </g>
      <g className="smv-van">
        <Van />
        <g className="smv-speed">
          <rect x="112" y="108" width="28" height="3" rx="1.5" fill="currentColor" opacity="0.35" />
          <rect x="100" y="122" width="40" height="3" rx="1.5" fill="currentColor" opacity="0.35" />
          <rect x="118" y="136" width="22" height="3" rx="1.5" fill="currentColor" opacity="0.35" />
        </g>
      </g>
    </>
  );
}

function Transit() {
  return (
    <>
      <g className="smv-cloud--a"><ellipse cx="80" cy="60" rx="26" ry="10" fill="currentColor" opacity="0.13" /></g>
      <g className="smv-cloud--b"><ellipse cx="250" cy="140" rx="30" ry="11" fill="currentColor" opacity="0.1" /></g>
      <path d="M30 150 Q160 20 290 110" fill="none" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2.5" strokeDasharray="4 9" strokeLinecap="round" />
      <circle cx="30" cy="150" r="5" fill="#7c5cff" />
      <g transform="translate(290 110)">
        <g className="smv-pin">
          <path d="M0 0 c-9 -11 -9 -22 0 -22 s9 11 0 22z" fill="#22c58b" />
          <circle cx="0" cy="-14" r="3.4" fill="#fff" />
        </g>
      </g>
      <g className="smv-plane">
        <g transform="rotate(-18)">
          <path d="M-26 0 c0 -5 6 -7 14 -7 h28 c8 0 12 4 12 7 s-4 7 -12 7 h-28 c-8 0 -14 -2 -14 -7z" fill="#fff" stroke="#c9c3e6" strokeWidth="1.2" />
          <path d="M-4 -4 l-12 -16 h8 l18 16z" fill="#7c5cff" />
          <path d="M-4 4 l-12 14 h8 l18 -14z" fill="#6847f0" />
          <path d="M-24 -2 l-6 -10 h6 l6 10z" fill="#7c5cff" />
          <rect x="-6" y="9" width="14" height="11" rx="1.5" fill={KRAFT} />
          <rect x="-0.5" y="9" width="3" height="11" fill="#f1d9a8" />
        </g>
      </g>
    </>
  );
}

function Customs() {
  return (
    <>
      <line x1="20" y1="156" x2="300" y2="156" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <g className="smv-belt">
        <g transform="scale(0.6) translate(-10 110)"><Box /></g>
      </g>
      <g>
        <rect x="134" y="62" width="10" height="94" rx="3" fill="#5b5f7a" />
        <rect x="196" y="62" width="10" height="94" rx="3" fill="#5b5f7a" />
        <rect x="134" y="56" width="72" height="16" rx="4" fill="#3d4060" />
        <rect className="smv-scan" x="144" y="72" width="52" height="5" rx="2" fill="#2ec4a6" opacity="0.75" />
      </g>
      <g transform="translate(246 78) rotate(-12)">
        <g className="smv-stamp">
          <rect x="-38" y="-14" width="76" height="28" rx="5" fill="none" stroke="#22c58b" strokeWidth="3.5" />
          <text x="0" y="6" textAnchor="middle" fontSize="15" fontWeight="800" fill="#22c58b" letterSpacing="1.5">CLEARED</text>
        </g>
      </g>
    </>
  );
}

function Arriving() {
  return (
    <>
      <Shadow x={196} y={158} w={84} />
      <g>
        <path d="M120 98 L196 62 L272 98 V156 H120 Z" fill="#5b5f7a" />
        <path d="M112 100 L196 58 L280 100" fill="none" stroke="#3d4060" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="166" y="108" width="60" height="48" fill="#1d1b2e" />
        <rect className="smv-door" x="166" y="108" width="60" height="48" fill="#8a8fae" />
        <rect className="smv-door" x="166" y="118" width="60" height="2" fill="#6d7192" />
      </g>
      <g className="smv-arrive">
        <g transform="scale(0.5) translate(70 160)"><Box /></g>
      </g>
      <Tick x={262} y={70} />
    </>
  );
}

function Ready() {
  return (
    <>
      <Shadow />
      <Box />
      <g className="smv-tag">
        <path d="M206 92 L232 92 L242 104 L232 116 L206 116 Z" fill="#22c58b" />
        <circle cx="212" cy="104" r="3" fill="#fff" />
        <text x="226" y="108" textAnchor="middle" fontSize="9" fontWeight="800" fill="#fff">GO</text>
        <path d="M206 104 L190 112" stroke="#22c58b" strokeWidth="2" />
      </g>
      <Tick x={120} y={84} />
    </>
  );
}

function Delivered() {
  return (
    <>
      <line x1="20" y1="158" x2="300" y2="158" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <g>
        <path d="M168 96 L224 58 L280 96 V158 H168 Z" fill="#ff8fa3" />
        <path d="M160 98 L224 54 L288 98" fill="none" stroke="#e5627d" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="208" y="114" width="30" height="44" rx="3" fill="#6b3a2a" />
        <g className="smv-housedoor"><rect x="208" y="114" width="30" height="44" rx="3" fill="#a0583e" /><circle cx="232" cy="137" r="2" fill="#ffd27a" /></g>
        <rect x="250" y="108" width="18" height="16" rx="2" fill="#cfe6ff" />
      </g>
      <g className="smv-drop">
        <g transform="scale(0.42) translate(296 225)"><Box /></g>
      </g>
      <g className="smv-heart"><path d="M0 4 c-6 -5 -8 -8 -8 -11 a4 4 0 0 1 8 -1 a4 4 0 0 1 8 1 c0 3 -2 6 -8 11z" fill="#ff5c7a" transform="translate(196 92)" /></g>
      <g className="smv-heart smv-heart--b"><path d="M0 4 c-6 -5 -8 -8 -8 -11 a4 4 0 0 1 8 -1 a4 4 0 0 1 8 1 c0 3 -2 6 -8 11z" fill="#ff8fa3" transform="translate(214 78) scale(0.7)" /></g>
      <Tick x={124} y={90} />
    </>
  );
}

function Step() {
  return (
    <>
      <path d="M40 140 H280" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" strokeDasharray="2 10" strokeLinecap="round" />
      {[40, 160, 280].map((cx, index) => (
        <circle key={cx} className="smv-stop" style={{ '--i': index } as CSSProperties} cx={cx} cy="140" r="8" fill={index === 2 ? '#22c58b' : '#7c5cff'} />
      ))}
      <g className="smv-hopper">
        <g transform="scale(0.42) translate(-90 160)"><Box /></g>
      </g>
      <Tick x={280} y={98} />
    </>
  );
}

const SCENES: Record<Movie['kind'], (movie: Movie) => ReactNode> = {
  packed: (movie) => <Packing items={movie.items} />,
  received: () => <Arriving />,
  arrived: () => <Arriving />,
  ready: () => <Ready />,
  dispatched: () => <Dispatching />,
  transit: () => <Transit />,
  customs: () => <Customs />,
  delivered: () => <Delivered />,
  step: () => <Step />,
};

/** One movie, playing: the scene and its caption, over the page, letting taps through. */
export default function StepMovie({ movie }: { movie: Movie }) {
  return (
    <div className={`smv smv--${movie.kind}`} role="status" aria-live="polite">
      <div className="smv__stage">
        <svg className="smv__svg" viewBox="0 0 320 190" aria-hidden="true" focusable="false">
          {SCENES[movie.kind](movie)}
        </svg>
        <p className="smv__title">{movie.title}</p>
        {movie.sub && <p className="smv__sub">{movie.sub}</p>}
      </div>
    </div>
  );
}
