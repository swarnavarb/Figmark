import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { countryFlag } from '@shared/countries';
import { joinIndexOf, renderStepText, type RouteStep } from '@shared/routes';

/**
 * The lot's journey at a glance: one bold line from the shop to the buyer's
 * door, with the few stops that matter and the lot riding along it - a plane
 * or a ship over the water between the two countries.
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

/* The route is drawn on a 360 × 100 board and shown at that shape, so a
   point on it is the same percentage across and down as the stops over it. */
const W = 360;
const H = 100;
const LINE_Y = 52;
/** Where the water between the two countries starts and ends. */
const SHORE_A = 132;
const SHORE_B = 236;

/** The stops, evenly along the line. */
const STOP_X: Record<StopKind, number> = { shop: 28, origin: 104, transit: 180, arrive: 256, home: 332 };

/** The line's height at x: level over land, and a low arc over the water when it flies. */
function routeY(x: number, air: boolean): number {
  if (!air) return LINE_Y;
  const t = Math.min(1, Math.max(0, (x - 116) / 128));
  return LINE_Y - 16 * Math.sin(Math.PI * t) ** 2;
}

function routePath(air: boolean): string {
  const out: string[] = [];
  for (let x = 6; x <= W - 6; x += 4) out.push(`${x === 6 ? 'M' : 'L'}${x} ${routeY(x, air).toFixed(1)}`);
  return out.join(' ');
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
    // Until it ships it stays on its own shore; under way it stays over the water until it lands.
    : stop.kind === 'transit'
      // Under way: ahead of its pin, and over the water until it lands.
      ? 212 + within * 8
      : STOP_X[stop.kind] + ((next.kind === 'transit' ? SHORE_A - 6 : STOP_X[next.kind]) - STOP_X[stop.kind]) * (0.14 + within * 0.5);
  const riderY = routeY(riderX, air);
  const flying = !ended && !done && stop?.kind === 'transit';
  // The plane noses up as it climbs away and down as it comes in to land.
  const tilt = flying && air
    ? Math.max(-10, Math.min(10, Math.atan2(routeY(riderX + 2, air) - routeY(riderX - 2, air), 4) * (90 / Math.PI)))
    : 0;
  const rider = ended ? '🚫' : done ? '🎁' : flying ? (air ? <Plane /> : <Ship />) : stop?.kind === 'home' ? '🛵' : '📦';
  const picked = open !== null ? stops[open] : null;
  const pct = (x: number, y: number): CSSProperties => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });

  return (
    <section className={`lroute${ended ? ' lroute--ended' : ''}`} aria-label="The lot's route">
      <div className="lroute__scene">
        <svg className="lroute__art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          {/* Only a hint of what it crosses: the water between the two countries. */}
          <defs>
            <linearGradient id="lr-water" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="rgb(64,150,230)" stopOpacity="0" />
              <stop offset="0.25" stopColor="rgb(64,150,230)" stopOpacity="0.12" />
              <stop offset="0.75" stopColor="rgb(64,150,230)" stopOpacity="0.12" />
              <stop offset="1" stopColor="rgb(64,150,230)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect x={SHORE_A} y="0" width={SHORE_B - SHORE_A} height={H} fill="url(#lr-water)" />
          <path className="lroute__road" d={road} />
          <path className="lroute__road lroute__road--done" d={road}
            style={{ clipPath: `inset(0 ${100 - (riderX / W) * 100}% 0 0)` }} />
        </svg>

        {stops.map((s, index) => {
          const state = ended ? 'off' : index < here || done ? 'done' : index === here ? 'now' : 'next';
          const x = STOP_X[s.kind];
          return (
            <button key={s.kind} type="button"
              className={`lroute__stop is-${state}${open === index ? ' is-open' : ''}`}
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
