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
const STOP_X: Record<StopKind, number> = { shop: 30, origin: 100, transit: 180, arrive: 262, home: 328 };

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

function routePath(air: boolean): string {
  const out: string[] = [];
  for (let x = 0; x <= W; x += 4) out.push(`${x === 0 ? 'M' : 'L'}${x} ${routeY(x, air).toFixed(1)}`);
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

function Scenery({ air, sky, smoke }: { air: boolean; sky: 'day' | 'dusk' | 'night'; smoke: boolean }) {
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
      {sky === 'night' ? (
        <path d="M322 23 A12 12 0 1 0 330 40 A10 10 0 1 1 322 23Z" fill="#FFF4CF" />
      ) : (
        <circle cx="318" cy={sky === 'dusk' ? 78 : 34} r="11" fill="var(--orb)" className="lroute__sun" />
      )}
      {sky === 'night' && STARS.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 1.3 : 0.8} fill="#FFF6D8" className="lroute__star"
          style={{ animationDelay: `${(i * 0.37) % 3}s` }} />
      ))}

      {/* Clouds drift across; birds on a clear day. */}
      <g className="lroute__cloud" fill="var(--cloud)">
        <path d="M40 40 a9 9 0 0 1 16 -5 a11 11 0 0 1 20 3 a7 7 0 0 1 2 13 h-36 a6 6 0 0 1 -2 -11z" />
      </g>
      <g className="lroute__cloud lroute__cloud--slow" fill="var(--cloud)" opacity="0.75">
        <path d="M180 22 a7 7 0 0 1 12 -4 a9 9 0 0 1 16 2 a6 6 0 0 1 1 10 h-28 a5 5 0 0 1 -1 -8z" />
      </g>
      {sky === 'day' && (
        <g className="lroute__birds" fill="none" stroke="var(--bird)" strokeWidth="1.2" strokeLinecap="round">
          <path d="M120 44 q3 -3 6 0 q3 -3 6 0" />
          <path d="M136 36 q2.4 -2.4 4.8 0 q2.4 -2.4 4.8 0" />
        </g>
      )}

      {/* Far mountains with snow on top. */}
      <path fill="var(--mount)" d="M0 112 L28 86 L46 98 L74 70 L100 96 L124 84 L150 104 L186 78 L214 100 L244 74 L270 96 L298 82 L330 102 L360 88 V140 H0Z" />
      <path fill="var(--snow)" d="M66 77.5 L74 70 L82 77.5 L78 76 L74 79 L70 76Z M178 84.5 L186 78 L194 84 L190 83 L186 86 L182 83Z M236 81 L244 74 L252 81 L248 80 L244 83 L240 80Z" />

      {/* The water between the two shores. */}
      <rect x="0" y="126" width={W} height={H - 126} fill="url(#lr-sea)" />
      <g className="lroute__waves" fill="none" stroke="var(--foam)" strokeWidth="1" strokeLinecap="round">
        <path d="M150 144 q4 -3 8 0 t8 0 M190 152 q4 -3 8 0 t8 0 M168 160 q4 -3 8 0 t8 0 M204 140 q3 -2 6 0" />
      </g>

      {/* Origin shore: hills, the warehouse and its chimney. */}
      <path fill="var(--hill-far)" d="M0 118 Q40 96 84 110 T140 118 Q152 124 156 170 H0Z" />
      <path fill="var(--hill)" d="M0 128 Q30 116 66 124 T134 126 Q146 128 150 170 H0Z" />
      <path fill="var(--sand)" d="M134 126 Q146 128 150 170 L144 170 Q140 136 128 128Z" opacity="0.9" />
      <g>
        <rect x="62" y="98" width="30" height="20" fill="var(--wall)" />
        <path d="M62 98 l7.5 -6 v6 l7.5 -6 v6 l7.5 -6 v6 l7.5 -6 v6z" fill="var(--roof)" />
        <rect x="84" y="80" width="4" height="18" fill="var(--wall-dim)" />
        <rect x="66" y="106" width="5" height="5" fill="var(--window)" />
        <rect x="74" y="106" width="5" height="5" fill="var(--window)" />
        <rect x="82" y="108" width="6" height="10" fill="var(--wall-dim)" />
        {smoke && (
          <g fill="var(--smoke)">
            <circle className="lroute__puff" cx="86" cy="76" r="3" />
            <circle className="lroute__puff" cx="86" cy="76" r="3" style={{ animationDelay: '1.3s' }} />
            <circle className="lroute__puff" cx="86" cy="76" r="3" style={{ animationDelay: '2.6s' }} />
          </g>
        )}
      </g>
      {!air && (
        /* A dockside crane where the ship loads. */
        <g stroke="var(--wall-dim)" strokeWidth="1.6" fill="none" strokeLinecap="round">
          <path d="M136 132 V104 M128 106 H152 M150 106 V114" />
        </g>
      )}
      <g fill="var(--pine)">
        <path d="M16 122 l5 -14 l5 14z" /><path d="M24 124 l4 -11 l4 11z" />
        <path d="M112 124 l4 -12 l4 12z" />
      </g>

      {/* Destination shore: a lighthouse, a little town, trees. */}
      <path fill="var(--hill-far)" d="M206 170 Q210 126 230 116 Q250 110 270 116 T360 108 V170Z" />
      <path fill="var(--hill)" d="M214 170 Q218 134 240 130 Q280 120 320 128 T360 124 V170Z" />
      <path fill="var(--sand)" d="M214 170 Q218 134 240 130 L246 132 Q226 138 222 170Z" opacity="0.9" />
      <g>
        <path d="M236 132 l2 -22 h6 l2 22z" fill="var(--light-wall)" />
        <rect x="237.6" y="116" width="6.8" height="3" fill="var(--light-band)" />
        <rect x="237.6" y="124" width="6.8" height="3" fill="var(--light-band)" />
        <rect x="237" y="105" width="8" height="5" fill="var(--light-band)" />
        <circle cx="241" cy="107.5" r="2" fill="var(--beacon)" className="lroute__beacon" />
      </g>
      <g>
        {[[290, 112, 'var(--house-a)'], [306, 108, 'var(--house-b)'], [322, 114, 'var(--house-a)'], [342, 110, 'var(--house-b)']].map(([x, y, c], i) => (
          <g key={i}>
            <rect x={Number(x)} y={Number(y)} width="13" height="12" fill={String(c)} />
            <path d={`M${Number(x) - 2} ${y} l8.5 -8 l8.5 8z`} fill="var(--roof)" />
            <rect x={Number(x) + 4} y={Number(y) + 4} width="4" height="4" fill="var(--window)" />
          </g>
        ))}
      </g>
      <g fill="var(--leaf)">
        <circle cx="274" cy="118" r="6" /><rect x="273" y="122" width="2" height="6" fill="var(--trunk)" />
        <circle cx="352" cy="124" r="5" />
      </g>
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
    : STOP_X[stop.kind] + ((next.kind === 'transit' ? 124 : STOP_X[next.kind]) - STOP_X[stop.kind]) * (0.14 + within * 0.5);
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
        <Scenery air={air} sky={sky} smoke={!ended && !done} />
        <svg className="lroute__art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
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
              className={`lroute__stop is-${state}${index % 2 ? ' is-up' : ''}${open === index ? ' is-open' : ''}`}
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
