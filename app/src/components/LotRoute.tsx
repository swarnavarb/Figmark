import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { countryFlag } from '@shared/countries';
import { joinIndexOf, renderStepText, type RouteStep } from '@shared/routes';

/**
 * The lot's journey at a glance: a little landscape from where it starts to
 * the buyer's door, with the few stops that matter and the lot riding along
 * the road between them.
 *
 * Deliberately coarse. Every rung, date and note lives on each order's own
 * timeline below; this only answers "where is it, roughly, and how far to
 * go". Tap a stop to see which steps it covers; tap the lot for where it is
 * exactly.
 */

type StopKind = 'shop' | 'origin' | 'transit' | 'arrive' | 'home';

interface Stop {
  kind: StopKind;
  emoji: string;
  label: string;
  /** Steps this stop covers, [from, to). */
  from: number;
  to: number;
}

type Places = { origin?: string | null; destination?: string | null };

const LANDED = /custom|land|arriv|clear|received in|destination/i;

/** Air or sea, by what the route says; a plane when it does not say. */
function vehicleOf(steps: readonly RouteStep[]): string {
  const words = steps.map((step) => step.name).join(' ').toLowerCase();
  if (/\b(sea|ship|vessel|container|boat|port)\b/.test(words)) return '🚢';
  if (/\b(truck|road|land freight|lorry)\b/.test(words)) return '🚛';
  return '✈️';
}

/** Collapse a route's rungs into the handful of places a person would name. */
export function stopsOf(steps: readonly RouteStep[], places: Places, leave: number): Stop[] {
  const n = steps.length;
  const join = Math.min(Math.max(1, joinIndexOf({ steps: [...steps] })), n);
  const out = Math.max(join, Math.min(leave, n));
  const landRel = steps.slice(join, out).findIndex((step) => step.stageIcon === 'customs' || LANDED.test(step.name));
  const land = landRel > 0 ? join + landRel : out;
  const from = countryFlag(places.origin);
  const to = countryFlag(places.destination);
  const all: Stop[] = [
    { kind: 'shop', emoji: '🛍️', label: 'Ordered', from: 0, to: 1 },
    { kind: 'origin', emoji: '🏭', label: places.origin ? `${from} ${places.origin}` : 'Warehouse', from: 1, to: join },
    { kind: 'transit', emoji: vehicleOf(steps.slice(join, land)), label: 'On the way', from: join, to: land },
    { kind: 'arrive', emoji: '🛃', label: places.destination ? `${to} ${places.destination}` : 'Landed', from: land, to: out },
    { kind: 'home', emoji: '🏡', label: 'Your door', from: out, to: n },
  ];
  return all.filter((stop) => stop.to > stop.from);
}

/* The scene is drawn on a 360 × 170 board and shown at that shape, so a
   point on it is the same percentage across and down as the pins over it. */
const W = 360;
const H = 170;
const SEA_Y = 134;

/** Where each kind of stop stands in the landscape, left to right. */
const STOP_X: Record<StopKind, number> = { shop: 30, origin: 100, transit: 180, arrive: 276, home: 334 };

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The route's height at x: a lane over the hills on each shore, and across
 * the water either a flight arc or the sea lane itself.
 */
function routeY(x: number, air: boolean): number {
  const land = 124 + Math.sin(x / 19) * 4;
  const over = air ? 128 - 66 * Math.sin(Math.PI * Math.min(1, Math.max(0, (x - 128) / 104))) : SEA_Y;
  const w = smooth(124, 146, x) * (1 - smooth(214, 236, x));
  return land + (over - land) * w;
}

function routePath(air: boolean, from = 0, to = W): string {
  const out: string[] = [];
  for (let x = from; x <= to; x += 4) out.push(`${x === from ? 'M' : 'L'}${x} ${routeY(x, air).toFixed(1)}`);
  return out.join(' ');
}

/** A few fixed stars, so the night sky does not jump about between visits. */
const STARS = [[24, 18], [58, 34], [92, 12], [130, 28], [168, 10], [206, 30], [242, 16], [280, 40], [118, 52], [36, 58], [190, 50]];

/** Day, golden hour or night, by the buyer's own clock. */
function skyNow(): 'day' | 'dusk' | 'night' {
  const h = new Date().getHours();
  if (h < 6 || h >= 20) return 'night';
  if (h < 8 || h >= 17) return 'dusk';
  return 'day';
}

/** One shipping container, side on, with its ribs. */
function Container({ x, y, w = 13, fill }: { x: number; y: number; w?: number; fill: string }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={8} fill={fill} />
      <path d={Array.from({ length: Math.floor(w / 2.5) }, (_, i) => `M${x + 1.5 + i * 2.5} ${y + 1}v6`).join('')}
        stroke="rgba(0,0,0,0.22)" strokeWidth="0.6" />
      <rect x={x} y={y} width={w} height={1} fill="rgba(255,255,255,0.25)" />
    </g>
  );
}

const BOX_COLOURS = ['#D9502F', '#2F7FC1', '#E3A43A', '#3B9A6B', '#7A4FB5', '#C23B5A'];

/** A flag on a pole, planted on its own shore. */
function Flag({ x, y, flag }: { x: number; y: number; flag: string }) {
  return (
    <g>
      <path d={`M${x} ${y} v-30`} stroke="var(--pole)" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx={x} cy={y - 30.5} r="1.1" fill="var(--pole)" />
      <text x={x + 1} y={y - 20} fontSize="11" className="lroute__flag">{flag}</text>
    </g>
  );
}

function Scenery({ air, sky, smoke, from, to, gateUp }: {
  air: boolean; sky: 'day' | 'dusk' | 'night'; smoke: boolean;
  /** The two countries' flags. */
  from: string; to: string;
  /** The lot has cleared customs: the barrier is lifted. */
  gateUp: boolean;
}) {
  return (
    <svg className="lroute__art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <defs>
        <linearGradient id="lr-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--sky-top)" />
          <stop offset="1" stopColor="var(--sky-low)" />
        </linearGradient>
        <linearGradient id="lr-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--sea)" />
          <stop offset="1" stopColor="var(--sea-deep)" />
        </linearGradient>
        <radialGradient id="lr-glow">
          <stop offset="0" stopColor="var(--orb-glow)" stopOpacity="0.7" />
          <stop offset="1" stopColor="var(--orb-glow)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill="url(#lr-sky)" />

      {/* Sun or moon, and stars after dark. */}
      <circle cx="318" cy={sky === 'dusk' ? 78 : 34} r="34" fill="url(#lr-glow)" />
      {sky === 'night'
        ? <path d="M322 23 A12 12 0 1 0 330 40 A10 10 0 1 1 322 23Z" fill="#FFF4CF" />
        : <circle cx="318" cy={sky === 'dusk' ? 78 : 34} r="11" fill="var(--orb)" className="lroute__sun" />}
      {sky === 'night' && STARS.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 1.3 : 0.8} fill="#FFF6D8" className="lroute__star"
          style={{ animationDelay: `${(i * 0.37) % 3}s` }} />
      ))}
      <g className="lroute__cloud" fill="var(--cloud)">
        <path d="M40 40 a9 9 0 0 1 16 -5 a11 11 0 0 1 20 3 a7 7 0 0 1 2 13 h-36 a6 6 0 0 1 -2 -11z" />
      </g>
      <g className="lroute__cloud lroute__cloud--slow" fill="var(--cloud)" opacity="0.75">
        <path d="M200 22 a7 7 0 0 1 12 -4 a9 9 0 0 1 16 2 a6 6 0 0 1 1 10 h-28 a5 5 0 0 1 -1 -8z" />
      </g>

      {/* Another cargo flight overhead, its contrail behind it. */}
      <g className="lroute__jet">
        <path d="M60 30 H118" stroke="var(--contrail)" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="2 2" />
        <text x="117" y="33.5" fontSize="9">✈️</text>
      </g>

      {/* Far mountains with snow on top. */}
      <path fill="var(--mount)" d="M0 112 L28 86 L46 98 L74 70 L100 96 L124 84 L150 104 L186 78 L214 100 L244 74 L270 96 L298 82 L330 102 L360 88 V140 H0Z" />
      <path fill="var(--snow)" d="M66 77.5 L74 70 L82 77.5 L78 76 L74 79 L70 76Z M178 84.5 L186 78 L194 84 L190 83 L186 86 L182 83Z M236 81 L244 74 L252 81 L248 80 L244 83 L240 80Z" />

      {/* The water between the two countries, with a feeder ship crossing it. */}
      <rect x="0" y="126" width={W} height={H - 126} fill="url(#lr-sea)" />
      <g className="lroute__waves" fill="none" stroke="var(--foam)" strokeWidth="1" strokeLinecap="round">
        <path d="M156 160 q4 -3 8 0 t8 0 M196 154 q4 -3 8 0 t8 0 M176 166 q4 -3 8 0 t8 0" />
      </g>
      {air && (
        <g className="lroute__ship">
          <path d="M160 146 h30 l-4 6 h-23z" fill="var(--hull)" />
          <rect x="185" y="140" width="4" height="6" fill="var(--wall)" />
          <rect x="163" y="142" width="6" height="4" fill="#D9502F" />
          <rect x="169.5" y="142" width="6" height="4" fill="#2F7FC1" />
          <rect x="176" y="142" width="6" height="4" fill="#E3A43A" />
          <rect x="166" y="138" width="6" height="4" fill="#3B9A6B" />
          <path d="M160 153 h30" stroke="var(--foam)" strokeWidth="0.8" />
        </g>
      )}

      {/* Origin: its flag, the consolidation warehouse, the container yard, and the port or airfield. */}
      <path fill="var(--hill-far)" d="M0 118 Q40 96 84 110 T140 118 Q152 124 156 170 H0Z" />
      <path fill="var(--hill)" d="M0 128 Q30 116 66 124 T134 126 Q146 128 150 170 H0Z" />
      <path fill="var(--sand)" d="M134 126 Q146 128 150 170 L144 170 Q140 136 128 128Z" opacity="0.9" />
      <Flag x={14} y={122} flag={from} />
      <g>
        <rect x="36" y="100" width="46" height="21" fill="var(--wall)" />
        <path d="M34 100 L59 92 L84 100Z" fill="var(--roof)" />
        <rect x="36" y="103" width="46" height="3" fill="var(--sign)" />
        {[40, 53, 66].map((x) => (
          <g key={x}>
            <rect x={x} y="109" width="10" height="12" fill="var(--door)" />
            <path d={`M${x} 112h10M${x} 115h10M${x} 118h10`} stroke="rgba(0,0,0,0.18)" strokeWidth="0.6" />
          </g>
        ))}
        <rect x="78" y="85" width="3.5" height="15" fill="var(--wall-dim)" />
        {smoke && (
          <g fill="var(--smoke)">
            <circle className="lroute__puff" cx="80" cy="83" r="2.6" />
            <circle className="lroute__puff" cx="80" cy="83" r="2.6" style={{ animationDelay: '1.3s' }} />
            <circle className="lroute__puff" cx="80" cy="83" r="2.6" style={{ animationDelay: '2.6s' }} />
          </g>
        )}
      </g>
      <Container x={100} y={114} fill={BOX_COLOURS[0]!} />
      <Container x={114} y={114} fill={BOX_COLOURS[1]!} />
      <Container x={107} y={106} fill={BOX_COLOURS[2]!} />
      {air ? (
        /* The airfield's control tower and a windsock. */
        <g>
          <rect x="127" y="96" width="4" height="27" fill="var(--wall-dim)" />
          <path d="M123 96 h12 l-2 -6 h-8z" fill="var(--glass)" />
          <rect x="124" y="88" width="10" height="2" fill="var(--wall-dim)" />
          <path d="M137 108 v14" stroke="var(--pole)" strokeWidth="0.8" />
          <path d="M137 108 l7 1.5 l-7 1.5z" fill="#F07A2E" className="lroute__sock" />
        </g>
      ) : (
        /* A ship-to-shore crane lifting a box onto the water. */
        <g>
          <path d="M128 124 V90 M138 124 V90 M126 90 H164 M128 104 H138" stroke="var(--crane)" strokeWidth="2" strokeLinecap="square" fill="none" />
          <path d="M126 90 L133 82 L138 90" stroke="var(--crane)" strokeWidth="1.2" fill="none" />
          <g className="lroute__hoist">
            <path d="M156 90 v12" stroke="var(--pole)" strokeWidth="0.6" />
            <Container x={150} y={102} w={12} fill={BOX_COLOURS[4]!} />
          </g>
        </g>
      )}
      <g fill="var(--pine)">
        <path d="M24 124 l4 -11 l4 11z" />
        <path d="M90 124 l3 -9 l3 9z" />
      </g>

      {/* Destination: its flag, the customs post and barrier, the depot, and the town. */}
      <path fill="var(--hill-far)" d="M206 170 Q210 126 230 116 Q250 110 270 116 T360 108 V170Z" />
      <path fill="var(--hill)" d="M214 170 Q218 134 240 130 Q280 120 320 128 T360 124 V170Z" />
      <path fill="var(--sand)" d="M214 170 Q218 134 240 130 L246 132 Q226 138 222 170Z" opacity="0.9" />
      <Flag x={228} y={130} flag={to} />
      <g>
        <rect x="244" y="108" width="12" height="13" fill="var(--wall)" />
        <path d="M242 108 h16 l-2 -4 h-12z" fill="var(--light-band)" />
        <rect x="246" y="111" width="8" height="4" fill="var(--glass)" />
        <rect x="258" y="112" width="2" height="10" fill="var(--pole)" />
        <g className={`lroute__gate${gateUp ? ' is-up' : ''}`}>
          <rect x="259" y="113" width="14" height="2.2" fill="url(#lr-stripe)" />
        </g>
      </g>
      <defs>
        <pattern id="lr-stripe" width="6" height="2.2" patternUnits="userSpaceOnUse">
          <rect width="3" height="2.2" fill="#D9372C" /><rect x="3" width="3" height="2.2" fill="#FFFFFF" />
        </pattern>
      </defs>
      <g>
        <rect x="290" y="108" width="20" height="13" fill="var(--wall)" />
        <path d="M289 108 h22 v-3 h-22z" fill="var(--roof)" />
        <rect x="292" y="113" width="7" height="8" fill="var(--door)" />
        <rect x="301" y="113" width="7" height="8" fill="var(--door)" />
      </g>
      {[[318, 110, 'var(--house-a)'], [334, 106, 'var(--house-b)'], [349, 112, 'var(--house-a)']].map(([x, y, c], i) => (
        <g key={i}>
          <rect x={Number(x)} y={Number(y)} width="12" height="11" fill={String(c)} />
          <path d={`M${Number(x) - 2} ${y} l8 -7 l8 7z`} fill="var(--roof)" />
          <rect x={Number(x) + 4} y={Number(y) + 4} width="4" height="4" fill="var(--window)" />
        </g>
      ))}
      <g fill="var(--leaf)">
        <circle cx="284" cy="116" r="4.5" /><rect x="283" y="119" width="2" height="5" fill="var(--trunk)" />
      </g>
    </svg>
  );
}

/** Trucks and vans going about their rounds on either shore. */
function Traffic({ air }: { air: boolean }) {
  const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const lanes = [
    { path: routePath(air, 0, 96), dur: '9s', body: 'var(--truck-a)', long: true },
    { path: routePath(air, 268, 360), dur: '7s', body: 'var(--truck-b)', long: false },
  ];
  return (
    <g aria-hidden="true">
      {lanes.map((lane, i) => (
        <g key={i}>
          {/* Drawn around its back wheels, so it sits on the road as it moves. */}
          <g transform="translate(-6 -6.5)">
            {lane.long
              ? <><rect x="0" y="0" width="10" height="5" fill={lane.body} /><rect x="10.4" y="1.6" width="3.6" height="3.4" rx="0.6" fill="var(--cab)" /></>
              : <><rect x="0" y="0.6" width="9" height="4.4" rx="1" fill={lane.body} /><rect x="9" y="1.8" width="3" height="3.2" rx="0.8" fill="var(--cab)" /></>}
            <circle cx="2.5" cy="5.6" r="1.2" fill="#222" /><circle cx="10.5" cy="5.6" r="1.2" fill="#222" />
          </g>
          {still
            ? <animateMotion dur="1s" fill="freeze" path={lane.path} keyPoints="0.4;0.4" keyTimes="0;1" calcMode="linear" />
            : <animateMotion dur={lane.dur} repeatCount="indefinite" path={lane.path} rotate="auto" keyPoints="0;1;0" keyTimes="0;0.5;1" calcMode="linear" />}
        </g>
      ))}
    </g>
  );
}

export function LotRoute({ steps, current, places, leave, waiting, ended, headline }: {
  steps: readonly RouteStep[];
  current: number;
  places: Places;
  /** Where items leave the lot and go to each buyer alone. */
  leave: number;
  /** The buyer's item is ahead, waiting for the lot to set off. */
  waiting?: boolean;
  /** Cancelled or refunded: the trip is off. */
  ended?: string | null;
  headline: string;
}) {
  const stops = useMemo(() => stopsOf(steps, places, leave), [steps, places, leave]);
  const at = Math.max(0, Math.min(current, steps.length - 1));
  const here = Math.max(0, stops.findIndex((stop) => at >= stop.from && at < stop.to));
  const done = at >= steps.length - 1;
  const [open, setOpen] = useState<number | null>(null);
  const [hop, setHop] = useState(false);
  const sky = useMemo(skyNow, []);

  // Close the bubble when the route changes under it.
  useEffect(() => { setOpen(null); }, [steps, current]);

  const transit = stops.find((s) => s.kind === 'transit');
  const air = transit ? transit.emoji !== '🚢' : true;
  const road = useMemo(() => routePath(air), [air]);
  const stop = stops[here];
  const next = stops[here + 1];
  // Waiting means parked at its stop; otherwise it edges toward the next one as the stop's steps tick by.
  const within = stop && !waiting ? (at - stop.from + 1) / (stop.to - stop.from) : 0;
  const riderX = done || !stop || !next
    ? STOP_X[stops[stops.length - 1]?.kind ?? 'home']
    // Until it is on its way it stays on its own shore, short of the water.
    // Until it ships it stays on its own shore; at sea it stays on the water until it lands.
    : STOP_X[stop.kind] + ((next.kind === 'transit' ? 124 : stop.kind === 'transit' && !air ? 212 : STOP_X[next.kind]) - STOP_X[stop.kind]) * (0.14 + within * 0.5);
  const riderY = routeY(riderX, air);
  const flying = !ended && !done && stop?.kind === 'transit';
  const tilt = flying && air
    ? Math.atan2(routeY(riderX + 2, air) - routeY(riderX - 2, air), 4) * (180 / Math.PI) + 45
    : 0;
  const rider = ended ? '🚫' : done ? '🎁' : flying ? stop!.emoji : stop?.kind === 'home' ? '🛵' : '📦';
  const picked = open !== null ? stops[open] : null;
  const pct = (x: number, y: number): CSSProperties => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });

  return (
    <section className={`lroute lroute--${sky}${ended ? ' lroute--ended' : ''}`} aria-label="The lot's route">
      <div className="lroute__scene">
        <Scenery air={air} sky={sky} smoke={!ended && !done}
          from={countryFlag(places.origin)} to={countryFlag(places.destination)}
          gateUp={!ended && (done || stops.findIndex((s) => s.kind === 'arrive') < here)} />
        <svg className="lroute__art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <path className="lroute__road-bed" d={road} />
          <path className="lroute__road" d={road} />
          <path className="lroute__road lroute__road--done" d={road}
            style={{ clipPath: `inset(0 ${100 - (riderX / W) * 100}% 0 0)` }} />
          {!ended && <Traffic air={air} />}
        </svg>

        {stops.map((s, index) => {
          const state = ended ? 'off' : index < here || done ? 'done' : index === here ? 'now' : 'next';
          const x = STOP_X[s.kind];
          return (
            <button key={s.kind} type="button"
              className={`lroute__stop is-${state}${s.kind === 'shop' || s.kind === 'arrive' ? ' is-up' : ''}${s.kind === 'home' ? ' is-end' : ''}${open === index ? ' is-open' : ''}`}
              style={pct(x, routeY(x, air))}
              aria-expanded={open === index}
              aria-label={`${s.label}: ${state === 'done' ? 'passed' : state === 'now' ? 'here now' : 'still to come'}`}
              onClick={() => setOpen(open === index ? null : index)}>
              <span className="lroute__pin">{s.kind === 'transit' ? (air ? '🛫' : '⚓') : s.emoji}</span>
              <span className="lroute__label">{s.label}</span>
            </button>
          );
        })}

        <button type="button" className={`lroute__rider${waiting ? ' is-waiting' : ''}${hop ? ' is-hop' : ''}${flying && !air ? ' is-afloat' : ''}`}
          style={pct(riderX, riderY)}
          aria-label={`Where it is now: ${headline}`}
          onClick={() => { setHop(true); setOpen(here); }} onAnimationEnd={() => setHop(false)}>
          <span className="lroute__rider-face" style={tilt ? { rotate: `${tilt.toFixed(0)}deg` } : undefined}>{rider}</span>
          {waiting && <span className="lroute__zz" aria-hidden="true">z<i>z</i></span>}
        </button>
      </div>

      <div className="lroute__foot">
        <p className="lroute__now">{headline}</p>
        <span className="lroute__count">{ended ? '—' : `${Math.min(at + 1, steps.length)}/${steps.length}`}</span>
      </div>

      {picked && (
        <div className="lroute__bubble" role="status">
          <b>{picked.emoji} {picked.label}</b>
          <ul>
            {steps.slice(picked.from, picked.to).map((step, i) => {
              const index = picked.from + i;
              return (
                <li key={step.id} className={index < at || done ? 'is-done' : index === at ? 'is-now' : ''}>
                  {index < at || done ? '✓' : index === at ? '●' : '○'} {renderStepText(step.name, places)}
                </li>
              );
            })}
          </ul>
          <span className="faint">Every date and note is on each order's tracking below.</span>
        </div>
      )}
    </section>
  );
}
