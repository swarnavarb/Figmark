import { countryFlag } from '@shared/countries';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import type { ArtistOffering, FreightLane, InsurancePlan, PortfolioPiece, StoreStatus } from '@shared/models';
import {
  FREIGHT_MODE_LABELS, STORE_STATUS_LABELS, laneQuoteMinor, minKgLabel, transitLabel, type FreightMode,
} from '@shared/service-stores';
import { Link } from 'react-router-dom';
import { fromPriceMinor } from '@shared/service-work';
import type { StorePageView } from '../api';
import { formatMoney, fromMinor, initialsOf, toMinor } from '../format';
import { Icon } from './ui';
import '../styles/StoreKit.css';

/**
 * The pieces every service-store screen is built from.
 *
 * A store wears one of the app's six hues as its accent, set as custom
 * properties on the element so every child - the mark, the cover, a ticket's
 * stub - takes it without being told. Nothing here invents a colour.
 */

const TEXT_INK: Record<string, string> = {
  violet: 'var(--violet-text)', blue: 'var(--blue-text)', pink: 'var(--pink-text)',
  aqua: 'var(--aqua)', lime: 'var(--lime)', coral: 'var(--coral)',
};

/** A store's accent, as the custom properties its screens read. */
export function accentStyle(accent: string | null | undefined): CSSProperties {
  const hue = accent && TEXT_INK[accent] ? accent : 'violet';
  return {
    '--sk': `var(--${hue === 'violet' ? 'violet-lit' : hue})`,
    '--sk-soft': `var(--${hue}-soft)`,
    '--sk-line': `var(--${hue}-line)`,
    '--sk-text': TEXT_INK[hue],
  } as CSSProperties;
}

/** The store's logo, or its initials on its own hue. */
export function StoreMark({ name, logoUrl, accent, size = 52 }: {
  name: string; logoUrl?: string | null; accent?: string | null; size?: number;
}) {
  return (
    <span className="sk-mark" style={{ ...accentStyle(accent), width: size, height: size, fontSize: size * 0.36 }} aria-hidden="true">
      {logoUrl ? <img loading="lazy" decoding="async" src={logoUrl} alt="" /> : initialsOf(name)}
    </span>
  );
}

const STATUS_TONE: Record<StoreStatus, string> = {
  pending: 'warn', changes: 'coral', approved: 'ok', rejected: 'danger', suspended: 'danger',
};

export function StatusPill({ status }: { status: StoreStatus | null | undefined }) {
  if (!status) return null;
  return (
    <span className={`sk-status sk-status--${STATUS_TONE[status]}`}>
      <span className="sk-status__dot" aria-hidden="true" />
      {STORE_STATUS_LABELS[status]}
    </span>
  );
}

/**
 * The band across the top of a store: its photo if it has one, and otherwise
 * a drawing of what it does - a flight path for a forwarder, brush strokes
 * for a studio - in its own hue, so no store opens on a blank rectangle.
 */
export function StoreCover({ kind, coverUrl, accent, children }: {
  kind: 'forwarder' | 'artist'; coverUrl?: string | null; accent?: string | null; children?: ReactNode;
}) {
  return (
    <div className={`sk-cover sk-cover--${kind}`} style={accentStyle(accent)}>
      {coverUrl ? <img loading="lazy" decoding="async" className="sk-cover__img" src={coverUrl} alt="" /> : kind === 'forwarder' ? (
        <svg className="sk-cover__art" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <defs>
            <radialGradient id="skglow" cx="80%" cy="20%" r="70%">
              <stop offset="0" stopColor="currentColor" stopOpacity="0.45" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="600" height="180" fill="url(#skglow)" />
          {[30, 60, 90, 120, 150].map((y) => (
            <path key={y} d={`M0 ${y} Q300 ${y - 18} 600 ${y}`} stroke="currentColor" strokeOpacity="0.08" fill="none" />
          ))}
          <path className="sk-cover__route" d="M40 150 C 180 30, 420 20, 560 110" stroke="currentColor" strokeWidth="2.4"
            strokeDasharray="2 9" strokeLinecap="round" fill="none" />
          <circle cx="40" cy="150" r="6" fill="currentColor" />
          <circle cx="560" cy="110" r="6" fill="none" stroke="currentColor" strokeWidth="2.4" />
          <g className="sk-cover__plane" transform="translate(330 46) rotate(8)">
            <path d="M-16 0 L16 0 M2 -3 L-6 -14 L-1 -14 L10 -3 M2 3 L-6 14 L-1 14 L10 3 M-16 0 L-20 -6 M-16 0 L-20 6"
              stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>
        </svg>
      ) : (
        <svg className="sk-cover__art" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <path d="M-20 140 C 80 60, 160 170, 260 90 S 440 30, 620 110" stroke="currentColor" strokeOpacity="0.55"
            strokeWidth="26" strokeLinecap="round" fill="none" />
          <path d="M-20 60 C 120 10, 200 120, 330 60 S 520 140, 620 40" stroke="var(--violet-lit)" strokeOpacity="0.4"
            strokeWidth="14" strokeLinecap="round" fill="none" />
          <path d="M40 175 C 160 120, 300 190, 420 150 S 560 120, 620 160" stroke="var(--aqua)" strokeOpacity="0.28"
            strokeWidth="8" strokeLinecap="round" fill="none" />
          {[[90, 40, 5], [470, 70, 7], [520, 30, 3], [200, 150, 4], [380, 120, 3]].map(([x, y, r]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill="currentColor" fillOpacity="0.7" />
          ))}
        </svg>
      )}
      {children}
    </div>
  );
}

/**
 * One lane, as a boarding pass: where from and to in big letters, how long and
 * how much on the stub. With a weight it also prices this lot on the lane.
 */
export function LaneTicket({ lane, weightGrams, selected, onSelect, accent }: {
  lane: FreightLane; weightGrams?: number; selected?: boolean; onSelect?: () => void; accent?: string | null;
}) {
  const mode = FREIGHT_MODE_LABELS[lane.mode as FreightMode] ?? FREIGHT_MODE_LABELS.air;
  const body = (
    <>
      <span className="sk-ticket__main">
        <span className="sk-ticket__mode">{mode.glyph} {mode.label}</span>
        <span className="sk-ticket__cities">
          <span className="sk-ticket__end">
            <b>{countryFlag(lane.originCountry)}</b>
            <span>{lane.originCountry}</span>
          </span>
          <span className="sk-ticket__path" aria-hidden="true"><span /></span>
          <span className="sk-ticket__end sk-ticket__end--to">
            <b>{countryFlag(lane.destinationCountry)}</b>
            <span>{lane.destinationCountry}</span>
          </span>
        </span>
        {lane.note && <span className="sk-ticket__note">{lane.note}</span>}
      </span>
      <span className="sk-ticket__stub">
        <span className="sk-ticket__rate">{formatMoney(lane.ratePerKgMinor)}<small>/kg</small></span>
        <span>{transitLabel(lane)}</span>
        <span className={lane.minChargeKg > 0 ? '' : 'sk-ticket__warn'}>{minKgLabel(lane)}</span>
        <span className={lane.customsIncluded ? 'sk-ticket__ok' : ''}>{lane.customsIncluded ? '✓ Customs cleared' : 'Duty at actuals'}</span>
        {weightGrams !== undefined && weightGrams > 0 && (
          <span className="sk-ticket__quote">≈ {formatMoney(laneQuoteMinor(lane, weightGrams))} for this lot</span>
        )}
      </span>
    </>
  );
  const className = `sk-ticket${selected ? ' is-on' : ''}${onSelect ? ' sk-ticket--tap' : ''}`;
  return onSelect ? (
    <button type="button" className={className} style={accentStyle(accent)} onClick={onSelect} aria-pressed={selected}>{body}</button>
  ) : (
    <div className={className} style={accentStyle(accent)}>{body}</div>
  );
}

/** One cover plan, priced for an item when a value is given. */
export function PlanCard({ plan, premiumMinor, coverMinor, selected, onSelect, footer }: {
  plan: InsurancePlan; premiumMinor?: number; coverMinor?: number; selected?: boolean; onSelect?: () => void; footer?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const inner = (
    <>
      <span className="sk-plan__shield" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <path d="M12 3 4.5 6v5.6c0 4.6 3.2 8.2 7.5 9.4 4.3-1.2 7.5-4.8 7.5-9.4V6Z" />
          <path d="m8.6 12 2.4 2.4 4.4-4.6" strokeLinecap="round" />
        </svg>
      </span>
      <span className="sk-plan__body">
        <span className="sk-plan__name">{plan.name}</span>
        <span className="sk-plan__line">
          {plan.coverPercent}% of value{plan.maxCoverMinor ? `, up to ${formatMoney(plan.maxCoverMinor)}` : ''}
        </span>
      </span>
      <span className="sk-plan__price">
        {!plan.premiumBasisPoints && !plan.minPremiumMinor ? (
          <><b>Free</b><small>included</small></>
        ) : premiumMinor !== undefined ? (
          <><b>{formatMoney(premiumMinor)}</b>{coverMinor !== undefined && <small>{
            // Uncapped, the plan pays on whatever the customer declares - not just the example amount.
            plan.maxCoverMinor ? `covers ${formatMoney(coverMinor)}`
              : plan.coverPercent >= 100 ? 'covers full declared value' : `covers ${plan.coverPercent}% of declared value`
          }</small>}</>
        ) : (
          <><b>{(plan.premiumBasisPoints / 100).toFixed(plan.premiumBasisPoints % 100 ? 1 : 0)}%</b>
            <small>{plan.minPremiumMinor ? `min ${formatMoney(plan.minPremiumMinor)}` : 'of value'}</small></>
        )}
      </span>
    </>
  );
  return (
    <div className={`sk-plan${selected ? ' is-on' : ''}`}>
      {onSelect ? (
        <button type="button" className="sk-plan__pick" onClick={onSelect} aria-pressed={selected}>{inner}</button>
      ) : <div className="sk-plan__pick">{inner}</div>}
      {plan.terms && (
        <button type="button" className="sk-plan__terms-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? 'Hide terms' : 'What it covers'}
        </button>
      )}
      {open && <p className="sk-plan__terms">{plan.terms}</p>}
      {footer}
    </div>
  );
}

export function OfferingCard({ offering, onPick, picked }: { offering: ArtistOffering; onPick?: () => void; picked?: boolean }) {
  const inner = (
    <>
      <span className="sk-offer__top">
        <span className="sk-offer__name">{offering.name}</span>
        {offering.priceFromMinor > 0 && <span className="sk-offer__price"><small>from</small> {formatMoney(offering.priceFromMinor)}</span>}
      </span>
      {offering.description && <span className="sk-offer__desc">{offering.description}</span>}
      {offering.turnaroundDays > 0 && <span className="sk-offer__days">⏱ about {offering.turnaroundDays} days</span>}
    </>
  );
  return onPick ? (
    <button type="button" className={`sk-offer sk-offer--tap${picked ? ' is-on' : ''}`} onClick={onPick} aria-pressed={picked}>{inner}</button>
  ) : <div className="sk-offer">{inner}</div>;
}

/** A picture by URL, or for a seeded demo piece, a canvas painted from its name. */
export function Picture({ url, label, className }: { url: string; label: string; className: string }) {
  if (url.startsWith('seed:')) {
    return <span className={className} role="img" aria-label={label}><ArtCanvas seed={url} /></span>;
  }
  return <span className={className}><img src={url} alt={label} loading="lazy" decoding="async" /></span>;
}

/* ── Demo artwork ────────────────────────────────────────────────────── */

const PALETTES = [
  ['#1b1029', '#5b1e4b', '#e0475b', '#ff9f5a', '#ffe3b3'],
  ['#071d2b', '#0e4d64', '#1ea5a5', '#8fe3cf', '#f4f1de'],
  ['#1a1033', '#46237a', '#a14ee0', '#f08cd1', '#ffe0f3'],
  ['#14110f', '#3b2f2f', '#b08d57', '#e9c46a', '#fff1d0'],
  ['#0b1f16', '#1f4d3a', '#3f9b6b', '#b5e48c', '#f1faee'],
  ['#120a0a', '#4a0d0d', '#b3202a', '#f25c54', '#f7d6bf'],
] as const;
const SHAPES: readonly [number, number][] = [[400, 500], [400, 400], [400, 560], [480, 360], [400, 520]];

function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  let t = h >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Width over height of a demo canvas, so a gallery can lay it out before it paints. */
export function artAspect(seed: string): number {
  const rand = seeded(seed);
  rand(); rand();
  const [w, h] = SHAPES[Math.floor(rand() * SHAPES.length)]!;
  return w / h;
}

/**
 * A painting made up from a seed: the same seed always paints the same
 * picture. Demo studios have no photos, and a gallery of initials on flat
 * gradients sells nothing - this gives each demo piece a canvas of its own.
 */
export function ArtCanvas({ seed }: { seed: string }) {
  const id = useId().replace(/:/g, '');
  const rand = seeded(seed);
  const p = PALETTES[Math.floor(rand() * PALETTES.length)]!;
  const motif = Math.floor(rand() * 5);
  const [w, h] = SHAPES[Math.floor(rand() * SHAPES.length)]!;
  const r = (min: number, max: number) => min + rand() * (max - min);
  const wave = (y: number, amp: number) => {
    let d = `M0 ${y}`;
    for (let x = 0; x <= w; x += w / 4) d += ` Q${x + w / 8} ${y + r(-amp, amp)} ${x + w / 4} ${y + r(-amp / 2, amp / 2)}`;
    return `${d} L${w} ${h} L0 ${h} Z`;
  };
  let art: ReactNode;
  if (motif === 0) {
    // Sun over layered hills.
    const sx = r(w * 0.3, w * 0.7);
    const sy = r(h * 0.25, h * 0.4);
    art = (
      <>
        <rect width={w} height={h} fill={`url(#${id}sky)`} />
        <circle cx={sx} cy={sy} r={w * 0.32} fill={p[4]} opacity="0.18" filter={`url(#${id}blur)`} />
        <circle cx={sx} cy={sy} r={w * 0.16} fill={p[4]} />
        <circle cx={sx} cy={sy} r={w * 0.16} fill={`url(#${id}sun)`} />
        {[0.55, 0.66, 0.78, 0.9].map((y, i) => <path key={y} d={wave(h * y, 40 - i * 6)} fill={p[Math.max(0, 2 - i)]} opacity={0.55 + i * 0.15} />)}
      </>
    );
  } else if (motif === 1) {
    // A bust in rim light, under a halo.
    const cx = w / 2 + r(-20, 20);
    art = (
      <>
        <rect width={w} height={h} fill={p[0]} />
        <circle cx={cx + r(-60, 60)} cy={h * 0.3} r={w * 0.45} fill={p[2]} opacity="0.35" filter={`url(#${id}blur)`} />
        <circle cx={cx} cy={h * 0.36} r={w * 0.24} fill="none" stroke={p[4]} strokeWidth="2" opacity="0.6" />
        <circle cx={cx} cy={h * 0.36} r={w * 0.3} fill="none" stroke={p[3]} strokeWidth="1" opacity="0.35" strokeDasharray="2 8" />
        <path d={`M${cx - w * 0.36} ${h} C${cx - w * 0.34} ${h * 0.7}, ${cx - w * 0.16} ${h * 0.62}, ${cx} ${h * 0.62} C${cx + w * 0.16} ${h * 0.62}, ${cx + w * 0.34} ${h * 0.7}, ${cx + w * 0.36} ${h} Z`} fill={`url(#${id}body)`} />
        <ellipse cx={cx} cy={h * 0.42} rx={w * 0.12} ry={w * 0.15} fill={`url(#${id}body)`} />
        <path d={`M${cx + w * 0.1} ${h * 0.34} q${w * 0.04} ${h * 0.08} 0 ${h * 0.16}`} stroke={p[4]} strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.85" />
        <path d={`M${cx + w * 0.2} ${h * 0.7} q${w * 0.12} ${h * 0.1} ${w * 0.15} ${h * 0.3}`} stroke={p[3]} strokeWidth="3" fill="none" strokeLinecap="round" opacity="0.7" />
      </>
    );
  } else if (motif === 2) {
    // Thick brush strokes on raw canvas.
    art = (
      <>
        <rect width={w} height={h} fill={p[4]} />
        {[0, 1, 2, 3].map((i) => (
          <path key={i} d={`M${r(-40, w * 0.2)} ${r(h * 0.1, h * 0.9)} C${r(0, w)} ${r(0, h)}, ${r(0, w)} ${r(0, h)}, ${r(w * 0.8, w + 40)} ${r(h * 0.1, h * 0.9)}`}
            stroke={p[i % 4]} strokeWidth={r(26, 70)} strokeLinecap="round" fill="none" opacity={0.85} />
        ))}
        {Array.from({ length: 18 }, (_, i) => <circle key={i} cx={r(0, w)} cy={r(0, h)} r={r(1.5, 6)} fill={p[Math.floor(r(0, 4))]} opacity="0.8" />)}
      </>
    );
  } else if (motif === 3) {
    // Crystal facets, like a weathered mecha plate.
    const pts = Array.from({ length: 9 }, () => [r(0, w), r(0, h)] as const);
    art = (
      <>
        <rect width={w} height={h} fill={`url(#${id}sky)`} />
        {pts.map(([x, y], i) => {
          const [x2, y2] = pts[(i + 1) % pts.length]!;
          const [x3, y3] = pts[(i + 3) % pts.length]!;
          return <path key={i} d={`M${x} ${y} L${x2} ${y2} L${x3} ${y3} Z`} fill={p[1 + (i % 4)]} opacity={0.22 + (i % 3) * 0.14} stroke={p[4]} strokeOpacity="0.35" strokeWidth="1" />;
        })}
        <circle cx={r(w * 0.2, w * 0.8)} cy={r(h * 0.2, h * 0.6)} r={w * 0.06} fill={p[3]} filter={`url(#${id}blur)`} />
      </>
    );
  } else {
    // Ruined arches under a moon.
    const n = 3 + Math.floor(rand() * 2);
    art = (
      <>
        <rect width={w} height={h} fill={`url(#${id}sky)`} />
        <circle cx={r(w * 0.2, w * 0.8)} cy={h * 0.2} r={w * 0.09} fill={p[4]} opacity="0.9" />
        <circle cx={w / 2} cy={h * 0.2} r={w * 0.4} fill={p[3]} opacity="0.12" filter={`url(#${id}blur)`} />
        {Array.from({ length: n }, (_, i) => {
          const aw = w / n;
          const x = i * aw;
          const top = h * r(0.38, 0.55);
          return <path key={i} d={`M${x + aw * 0.12} ${h} L${x + aw * 0.12} ${top + aw * 0.38} A${aw * 0.38} ${aw * 0.38} 0 0 1 ${x + aw * 0.88} ${top + aw * 0.38} L${x + aw * 0.88} ${h} L${x + aw * 0.72} ${h} L${x + aw * 0.72} ${top + aw * 0.42} A${aw * 0.22} ${aw * 0.22} 0 0 0 ${x + aw * 0.28} ${top + aw * 0.42} L${x + aw * 0.28} ${h} Z`} fill={p[1]} stroke={p[3]} strokeOpacity="0.4" />;
        })}
        <path d={wave(h * 0.9, 12)} fill={p[0]} />
      </>
    );
  }
  return (
    <svg className="sk-art" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor={p[1]} /><stop offset="0.6" stopColor={p[2]} /><stop offset="1" stopColor={p[3]} />
        </linearGradient>
        <radialGradient id={`${id}sun`} cx="0.35" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#fff" stopOpacity="0.6" /><stop offset="1" stopColor={p[3]} stopOpacity="0.4" />
        </radialGradient>
        <linearGradient id={`${id}body`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p[2]} /><stop offset="1" stopColor={p[1]} />
        </linearGradient>
        <filter id={`${id}blur`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="28" /></filter>
        <filter id={`${id}grain`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.5 0" />
        </filter>
      </defs>
      {art}
      <rect width={w} height={h} filter={`url(#${id}grain)`} opacity="0.35" />
    </svg>
  );
}

export function PortfolioGrid({ pieces, strip = false }: { pieces: PortfolioPiece[]; strip?: boolean }) {
  if (pieces.length === 0) return null;
  return (
    <div className={`sk-folio${strip ? ' sk-folio--strip' : ''}`}>
      {pieces.map((piece, index) => (
        <figure key={piece.id} className={`sk-folio__cell${index === 0 && !strip ? ' sk-folio__cell--hero' : ''}`}>
          <Picture url={piece.url} label={piece.caption || 'Work'} className="sk-pic" />
          {piece.caption && <figcaption>{piece.caption}</figcaption>}
        </figure>
      ))}
    </div>
  );
}

/** Rupees typed, paise stored. */
export function MoneyInput({ value, onChange, placeholder, label }: {
  value: number; onChange: (minor: number) => void; placeholder?: string; label: string;
}) {
  const [text, setText] = useState(value ? fromMinor(value) : '');
  return (
    <span className="sk-money">
      <span className="sk-money__sym" aria-hidden="true">₹</span>
      <input inputMode="decimal" value={text} placeholder={placeholder ?? '0'} aria-label={label}
        onChange={(event) => { setText(event.target.value); onChange(toMinor(event.target.value)); }} />
    </span>
  );
}

/** A count with a label, for the strips at the top of a console. */
export function StatTile({ value, label, tone }: { value: ReactNode; label: string; tone?: 'warn' | 'ok' | 'accent' }) {
  return (
    <div className={`sk-stat${tone ? ` sk-stat--${tone}` : ''}`}>
      <span className="sk-stat__value">{value}</span>
      <span className="sk-stat__label">{label}</span>
    </div>
  );
}

/** A studio's services as rows: what each is, how long it takes and where its price starts. */
export function OfferingRows({ store, onWarm }: { store: Pick<StorePageView['store'], 'slug' | 'offerings'>; onWarm?: () => void }) {
  return (
    <div className="sp-rows">
      {store.offerings.map((offering) => {
        const from = fromPriceMinor(offering.priceFromMinor, offering.products);
        return (
          <Link key={offering.id} to={`/services/artist/${store.slug}/service/${offering.id}`} className="sp-row"
            onPointerEnter={onWarm} onTouchStart={onWarm} onFocus={onWarm}>
            <span className="sp-row__body">
              <b>{offering.name}</b>
              <span className="faint">{offering.turnaroundDays ? `About ${offering.turnaroundDays} days` : offering.description}</span>
            </span>
            {from > 0 && <span className="sp-row__price">from <b>{formatMoney(from)}</b></span>}
            <Icon name="right" size={14} />
          </Link>
        );
      })}
    </div>
  );
}
