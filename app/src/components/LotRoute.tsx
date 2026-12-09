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
/** The top of the board that is shown: the empty sky above it is cropped away. */
const TOP = 50;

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
  const land = 124 + Math.sin(x / 19) * 3;
  if (air) {
    // A flight is one low, easy arc from shore to shore, level at both ends.
    const t = Math.min(1, Math.max(0, (x - 108) / 148));
    return land - 20 * Math.sin(Math.PI * t) ** 2;
  }
  const w = smooth(124, 146, x) * (1 - smooth(214, 236, x));
  return land + (SEA_Y - land) * w;
}

function routePath(air: boolean, from = 0, to = W): string {
  const out: string[] = [];
  for (let x = from; x <= to; x += 4) out.push(`${x === from ? 'M' : 'L'}${x} ${routeY(x, air).toFixed(1)}`);
  return out.join(' ');
}

/** A few fixed stars, so the night sky does not jump about between visits. */
const STARS = [[24, 60], [58, 72], [92, 56], [130, 66], [168, 54], [206, 70], [242, 58], [118, 82], [36, 88], [190, 84]];

/** Day, golden hour or night, by the buyer's own clock. */
function skyNow(): 'day' | 'dusk' | 'night' {
  const h = new Date().getHours();
  if (h < 6 || h >= 20) return 'night';
  if (h < 8 || h >= 17) return 'dusk';
  return 'day';
}

/** A cargo plane, side on, nose to the right. */
function Plane() {
  return (
    <svg className="lroute__craft" viewBox="0 0 34 16" aria-hidden="true">
      <path d="M2 6.5 L1 1.5 H4.5 L9 6.5Z" fill="var(--tail)" />
      <path d="M3 8.6 C3 7.2 4.4 6.4 6.5 6.4 H25 C29 6.4 33 7.6 33 9.2 C33 10.6 30.5 11.4 27 11.4 H6.5 C4.4 11.4 3 10.4 3 8.6Z" fill="#FFFFFF" />
      <path d="M28.5 7.2 C30.4 7.4 31.6 8 32 8.6 H28.5Z" fill="#2E3A4E" />
      <path d="M13 9.4 H20 L15 15 H11.5Z" fill="#D7DEE8" />
      <path d="M6 11.4 H27" stroke="rgba(0,0,0,0.12)" strokeWidth="0.8" />
      <path d="M2.5 9 H6.5 L4.5 11Z" fill="#D7DEE8" />
    </svg>
  );
}

/** A container ship, side on, bow to the right. */
function Ship() {
  return (
    <svg className="lroute__craft" viewBox="0 0 34 18" aria-hidden="true">
      <rect x="4" y="7" width="5.5" height="4" fill="#D9502F" />
      <rect x="9.8" y="7" width="5.5" height="4" fill="#2F7FC1" />
      <rect x="15.6" y="7" width="5.5" height="4" fill="#E3A43A" />
      <rect x="7" y="3.4" width="5.5" height="3.6" fill="#3B9A6B" />
      <rect x="12.8" y="3.4" width="5.5" height="3.6" fill="#D9502F" />
      <rect x="23" y="2.5" width="6" height="8.5" fill="#FFFFFF" />
      <rect x="24" y="4" width="4" height="1.6" fill="#2E3A4E" />
      <rect x="25" y="0" width="2" height="2.5" fill="#D9372C" />
      <path d="M1 11 H33 L29.5 17 H4.5Z" fill="#2E3A4E" />
      <path d="M1 11 H33 L32.4 12 H1.6Z" fill="#C8553D" />
    </svg>
  );
}

/** A flag on a pole, planted on its own shore. */
function Flag({ x, y, flag }: { x: number; y: number; flag: string }) {
  return (
    <g>
      <path d={`M${x} ${y} v-28`} stroke="var(--pole)" strokeWidth="1.2" strokeLinecap="round" />
      <text x={x + 1} y={y - 21} fontSize="11" className="lroute__flag">{flag}</text>
    </g>
  );
}

/**
 * The landscape, kept to what tells the story: two shores, each flying its
 * country's flag - the warehouse it leaves from, the water it crosses, the
 * customs post it clears and the homes it ends at.
 */
function Scenery({ sky, from, to, gateUp }: {
  sky: 'day' | 'dusk' | 'night';
  /** The two countries' flags. */
  from: string; to: string;
  /** The lot has cleared customs: the barrier is lifted. */
  gateUp: boolean;
}) {
  const orbY = sky === 'dusk' ? 92 : 70;
  return (
    <svg className="lroute__art" viewBox={`0 ${TOP} ${W} ${H - TOP}`} aria-hidden="true">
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
          <stop offset="0" stopColor="var(--orb-glow)" stopOpacity="0.6" />
          <stop offset="1" stopColor="var(--orb-glow)" stopOpacity="0" />
        </radialGradient>
        <pattern id="lr-stripe" width="6" height="2.2" patternUnits="userSpaceOnUse">
          <rect width="3" height="2.2" fill="#D9372C" /><rect x="3" width="3" height="2.2" fill="#FFFFFF" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="url(#lr-sky)" />

      <circle cx="318" cy={orbY} r="30" fill="url(#lr-glow)" />
      {sky === 'night'
        ? <path d="M322 59 A12 12 0 1 0 330 76 A10 10 0 1 1 322 59Z" fill="#FFF4CF" />
        : <circle cx="318" cy={orbY} r="11" fill="var(--orb)" />}
      {sky === 'night' && STARS.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 1.2 : 0.8} fill="#FFF6D8" className="lroute__star"
          style={{ animationDelay: `${(i * 0.37) % 3}s` }} />
      ))}
      <g className="lroute__cloud" fill="var(--cloud)">
        <path d="M40 74 a9 9 0 0 1 16 -5 a11 11 0 0 1 20 3 a7 7 0 0 1 2 13 h-36 a6 6 0 0 1 -2 -11z" />
      </g>

      {/* Soft far hills, then the water between the two countries. */}
      <path fill="var(--mount)" d="M0 114 Q40 88 84 104 T170 100 T258 96 T360 102 V140 H0Z" />
      <rect x="0" y="126" width={W} height={H - 126} fill="url(#lr-sea)" />
      <g className="lroute__waves" fill="none" stroke="var(--foam)" strokeWidth="1" strokeLinecap="round">
        <path d="M158 156 q4 -3 8 0 t8 0 M192 148 q4 -3 8 0 t8 0" />
      </g>

      {/* Where it leaves from: the flag and the warehouse. */}
      <path fill="var(--hill)" d="M0 128 Q30 116 66 124 T134 126 Q146 128 150 170 H0Z" />
      <Flag x={14} y={122} flag={from} />
      <g>
        <rect x="46" y="102" width="40" height="19" rx="1" fill="var(--wall)" />
        <path d="M44 102 L66 94 L88 102Z" fill="var(--roof)" />
        <rect x="58" y="108" width="16" height="13" fill="var(--door)" />
        <path d="M58 111.5h16M58 115h16M58 118.5h16" stroke="rgba(0,0,0,0.15)" strokeWidth="0.6" />
      </g>

      {/* Where it lands: the flag, customs with its barrier, and home. */}
      <path fill="var(--hill)" d="M214 170 Q218 134 240 130 Q280 120 320 128 T360 124 V170Z" />
      <Flag x={230} y={130} flag={to} />
      <g>
        <rect x="244" y="109" width="12" height="12" rx="1" fill="var(--wall)" />
        <path d="M242 109 h16 l-2 -4 h-12z" fill="var(--roof)" />
        <rect x="246.5" y="112" width="7" height="4" fill="var(--window)" />
        <rect x="258" y="112" width="2" height="10" fill="var(--pole)" />
        <g className={`lroute__gate${gateUp ? ' is-up' : ''}`}>
          <rect x="259" y="113" width="14" height="2.2" fill="url(#lr-stripe)" />
        </g>
      </g>
      {[[316, 110, 'var(--house-a)'], [334, 106, 'var(--house-b)']].map(([x, y, c], i) => (
        <g key={i}>
          <rect x={Number(x)} y={Number(y)} width="13" height="12" fill={String(c)} />
          <path d={`M${Number(x) - 2} ${y} l8.5 -7 l8.5 7z`} fill="var(--roof)" />
          <rect x={Number(x) + 4.5} y={Number(y) + 4} width="4" height="4" fill="var(--window)" />
        </g>
      ))}
    </svg>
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
    : stop.kind === 'transit'
      // Under way: ahead of its pin, and over the water until it lands.
      ? STOP_X.transit + ((air ? 226 : 208) - STOP_X.transit) * (0.4 + within * 0.5)
      : STOP_X[stop.kind] + ((next.kind === 'transit' ? 124 : STOP_X[next.kind]) - STOP_X[stop.kind]) * (0.14 + within * 0.5);
  const riderY = routeY(riderX, air);
  const flying = !ended && !done && stop?.kind === 'transit';
  // The plane noses up as it climbs away and down as it comes in to land.
  const tilt = flying && air
    ? Math.max(-10, Math.min(10, Math.atan2(routeY(riderX + 2, air) - routeY(riderX - 2, air), 4) * (90 / Math.PI)))
    : 0;
  const rider = ended ? '🚫' : done ? '🎁' : flying ? (air ? <Plane /> : <Ship />) : stop?.kind === 'home' ? '🛵' : '📦';
  const picked = open !== null ? stops[open] : null;
  const pct = (x: number, y: number): CSSProperties => ({ left: `${(x / W) * 100}%`, top: `${((y - TOP) / (H - TOP)) * 100}%` });

  return (
    <section className={`lroute lroute--${sky}${ended ? ' lroute--ended' : ''}`} aria-label="The lot's route">
      <div className="lroute__scene">
        <Scenery sky={sky}
          from={countryFlag(places.origin)} to={countryFlag(places.destination)}
          gateUp={!ended && (done || stops.findIndex((s) => s.kind === 'arrive') < here)} />
        <svg className="lroute__art" viewBox={`0 ${TOP} ${W} ${H - TOP}`} aria-hidden="true">
          <path className="lroute__road-bed" d={road} />
          <path className="lroute__road" d={road} />
          <path className="lroute__road lroute__road--done" d={road}
            style={{ clipPath: `inset(0 ${100 - (riderX / W) * 100}% 0 0)` }} />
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

        <button type="button" className={`lroute__rider${waiting ? ' is-waiting' : ''}${hop ? ' is-hop' : ''}${flying ? (air ? ' is-flying' : ' is-afloat') : ''}`}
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
