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

/** The road's height at x (0-100): a gentle hill-and-dale, shared by the drawing and the rider. */
function roadY(x: number): number {
  return 64 + Math.sin((x / 100) * Math.PI * 2.2 + 0.6) * 9;
}

const ROAD = Array.from({ length: 51 }, (_, i) => {
  const x = i * 2;
  return `${i === 0 ? 'M' : 'L'}${x} ${roadY(x).toFixed(2)}`;
}).join(' ');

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
  const night = useMemo(() => { const h = new Date().getHours(); return h < 6 || h >= 19; }, []);

  // Close the bubble when the route changes under it.
  useEffect(() => { setOpen(null); }, [steps, current]);

  // Stops sit evenly across; the lot rides between this stop and the next by how far through it is.
  const xOf = (index: number) => (stops.length < 2 ? 50 : 11 + (index * 78) / (stops.length - 1));
  const stop = stops[here];
  // Waiting means parked at its stop; otherwise it edges toward the next one as the stop's steps tick by.
  const within = stop && !waiting ? (at - stop.from + 1) / (stop.to - stop.from) : 0;
  const riderX = done || here >= stops.length - 1
    ? xOf(stops.length - 1)
    : xOf(here) + (xOf(here + 1) - xOf(here)) * (0.12 + within * 0.5);
  const rider = ended ? '🚫' : done ? '🎁' : stop?.kind === 'transit' ? stop.emoji : stop?.kind === 'home' ? '🛵' : '📦';
  const seaVoyage = stops.some((s) => s.kind === 'transit' && s.emoji === '🚢');
  const picked = open !== null ? stops[open] : null;

  return (
    <section className={`lroute${night ? ' lroute--night' : ''}${ended ? ' lroute--ended' : ''}`} aria-label="The lot's route">
      <div className="lroute__scene">
        <svg className="lroute__sky" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="lroute-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="lroute__sky-top" />
              <stop offset="1" className="lroute__sky-low" />
            </linearGradient>
          </defs>
          <rect width="100" height="100" fill="url(#lroute-sky)" />
          {/* Far hills, then the near ones; water under the middle when it sails. */}
          <path className="lroute__hill lroute__hill--far" d="M0 62 Q12 44 26 56 T52 52 T78 50 T100 54 V100 H0Z" />
          {seaVoyage && <rect className="lroute__sea" x="34" y="66" width="34" height="34" />}
          <path className="lroute__hill" d="M0 76 Q18 64 34 74 L34 100 H0Z" />
          <path className="lroute__hill" d="M66 74 Q84 62 100 70 V100 H66Z" />
          {!seaVoyage && <path className="lroute__hill" d="M30 80 Q50 70 70 80 V100 H30Z" />}
          <path className="lroute__road" d={ROAD} vectorEffect="non-scaling-stroke" />
          <path className="lroute__road lroute__road--done" d={ROAD} vectorEffect="non-scaling-stroke"
            style={{ clipPath: `inset(0 ${100 - riderX}% 0 0)` } as CSSProperties} />
        </svg>
        <span className="lroute__orb" aria-hidden="true">{night ? '🌙' : '☀️'}</span>
        <span className="lroute__cloud lroute__cloud--a" aria-hidden="true">☁️</span>
        <span className="lroute__cloud lroute__cloud--b" aria-hidden="true">☁️</span>
        {night && <span className="lroute__stars" aria-hidden="true">✦ · ✧ · ✦</span>}
        <span className="lroute__deco" style={{ left: '20%', top: '50%' }} aria-hidden="true">🌳</span>
        <span className="lroute__deco" style={{ left: '80%', top: '47%' }} aria-hidden="true">🌲</span>
        {seaVoyage && <span className="lroute__deco lroute__wave" style={{ left: '50%', top: '80%' }} aria-hidden="true">〰️</span>}

        {stops.map((s, index) => {
          const state = ended ? 'off' : index < here || done ? 'done' : index === here ? 'now' : 'next';
          return (
            <button key={s.kind} type="button" className={`lroute__stop is-${state}${open === index ? ' is-open' : ''}`}
              style={{ left: `${xOf(index)}%`, top: `${roadY(xOf(index))}%` }}
              aria-expanded={open === index}
              aria-label={`${s.label}: ${state === 'done' ? 'passed' : state === 'now' ? 'here now' : 'still to come'}`}
              onClick={() => setOpen(open === index ? null : index)}>
              <span className="lroute__pin">{s.kind === 'transit' ? (s.emoji === '🚢' ? '⚓' : '🛫') : s.emoji}</span>
              <span className="lroute__label">{s.label}</span>
            </button>
          );
        })}

        <button type="button" className={`lroute__rider${waiting ? ' is-waiting' : ''}${hop ? ' is-hop' : ''}`}
          style={{ left: `${riderX}%`, top: `${roadY(riderX)}%` }}
          aria-label={`Where it is now: ${headline}`}
          onClick={() => { setHop(true); setOpen(here); }} onAnimationEnd={() => setHop(false)}>
          <span className="lroute__rider-face">{rider}</span>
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
