
import { useState, type ReactNode } from 'react';
import { useNow } from '../clock';
import { Link } from 'react-router-dom';
import { listingRarity, RARITY_LABELS } from '@shared/quest';
import { isInDemand } from '@shared/catalog';
import { SOURCING_LABELS } from '@shared/enums';
import { clockEndsAt, releaseWindow } from '@shared/preorder';
import { advanceDueMinor, hasAdvance, isMultiple } from '@shared/payments';
import type { Listing } from '@shared/models';
import { formatMoney, formatDateTime } from '../format';
import type { PriceChange } from '../api';
import { Lightbox } from './SocialPost';
import { FIRST_IN_LINE } from './ui';

/**
 * The listing, laid out in the Buy tab's colours: every fact in a block of
 * its own, a strip that says plainly what is running out, and photos that
 * open out of where they sit. Icons are drawn in SVG so they take the text
 * colour and stay sharp at any size.
 */

export type Glyph = 'edit' | 'ban' | 'clock' | 'flame' | 'box' | 'views' | 'open' | 'heart' | 'spark' | 'coin' | 'home' | 'ship' | 'users' | 'tag' | 'bolt' | 'shield' | 'calendar' | 'cart' | 'reply' | 'smile' | 'pin' | 'star' | 'rocket' | 'eye' | 'chat';

const PATHS: Record<Glyph, string> = {
  edit: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4',
  ban: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM5.6 5.6l12.8 12.8',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  flame: 'M12 22c4 0 7-2.7 7-6.8C19 10 14 8 14 3c-3 1.5-5 4.5-5 7-1-.5-2-1.8-2-3.2C5.6 8.3 5 10.6 5 12.5 5 18.6 8 22 12 22Z',
  box: 'M3 7.5 12 3l9 4.5v9L12 21l-9-4.5v-9ZM3 7.5l9 4.5 9-4.5M12 12v9',
  views: 'M3 20h18M6 16v-4M10 16V8M14 16v-6M18 16V5',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  chat: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z',
  open: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  heart: 'M12 20.4s-7.6-4.6-7.6-10.2A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.6 2.8c0 5.6-7.6 10.2-7.6 10.2Z',
  spark: 'M12 2v5M12 17v5M2 12h5M17 12h5M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3',
  coin: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15 9h-4.5a1.75 1.75 0 0 0 0 3.5h3a1.75 1.75 0 0 1 0 3.5H9M12 7v2M12 16v2',
  home: 'M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9Z',
  ship: 'M3 17l1.5 3h15L21 17M5 17V11l7-3 7 3v6M12 8V3M9 5h6',
  users: 'M16 20v-1.5A3.5 3.5 0 0 0 12.5 15h-5A3.5 3.5 0 0 0 4 18.5V20M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM20 20v-1.5a3.5 3.5 0 0 0-2.5-3.35M15.5 4.15a3.5 3.5 0 0 1 0 6.7',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9ZM7.5 7.5h.01',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
  shield: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  cart: 'M3 4h2l2.4 11h10.8L21 7H6.2M9 20h.01M17 20h.01',
  reply: 'M10 8 5 12l5 4M5 12h9a5 5 0 0 1 5 5v1',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8.5 14a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01',
  pin: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21ZM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z',
  rocket: 'M12 2c3 2.5 4.5 6 4.5 10.5L14.5 16h-5l-2-3.5C7.5 8 9 4.5 12 2ZM12 10.5h.01M9.5 16l-3 1.5 1-4.5M14.5 16l3 1.5-1-4.5M10.5 19l1.5 3 1.5-3',
};

export function Svg({ name, size = 18 }: { name: Glyph; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Now, once a second, for a clock that is actually counting. */
function useTick(active: boolean) {
  return useNow(active ? 1000 : null);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The countdown as its own boxes: days, hours, minutes, seconds. */
function Countdown({ until, now }: { until: number; now: number }) {
  const left = Math.max(0, until - now);
  const s = Math.floor(left / 1000);
  const parts: [string, number][] = [['d', Math.floor(s / 86400)], ['h', Math.floor(s / 3600) % 24], ['m', Math.floor(s / 60) % 60], ['s', s % 60]];
  const shown = parts[0]![1] > 0 ? parts : parts.slice(1);
  return (
    <span className="lpclock" role="timer" aria-live="off">
      {shown.map(([unit, value]) => (
        <span key={unit} className="lpclock__cell">
          <b key={value} className="lpclock__num">{pad(value)}</b>
          <small>{unit}</small>
        </span>
      ))}
    </span>
  );
}

/**
 * The fire along the bottom of the urgency strip: flames of different heights
 * licking up out of step with each other, and embers drifting off the top.
 * Pure decoration - it is hidden from screen readers and stands still for
 * anyone who has asked for less motion.
 */
const FLAMES = [
  [0, 0.9, 0], [9, 1.3, 0.4], [19, 1, 0.9], [28, 1.5, 0.2], [39, 1.1, 0.7], [49, 1.4, 0.1],
  [59, 1, 0.6], [69, 1.5, 0.3], [79, 1.2, 0.8], [90, 1, 0.5],
] as const;
const EMBERS = [8, 22, 35, 47, 61, 74, 86, 95];

export function Fire({ className = '' }: { className?: string }) {
  return (
    <span className={`fire ${className}`} aria-hidden="true" data-anim-host="">
      {FLAMES.map(([left, scale, delay], n) => (
        <svg key={n} className="fire__flame" viewBox="0 0 40 60"
          style={{ left: `${left}%`, ['--s' as string]: scale, animationDelay: `${-delay}s` }}>
          <path className="fire__outer" d="M20 60C8 60 1 52 3 41c2-9 9-13 8-26 7 6 10 13 9 19 3-3 5-8 4-14 9 8 14 18 13 28-1 9-8 12-17 12Z" />
          <path className="fire__inner" d="M20 60c-6 0-10-4-9-10 1-5 5-7 5-13 4 3 5 7 5 10 2-1 3-4 3-7 5 5 7 10 6 14-1 4-4 6-10 6Z" />
        </svg>
      ))}
      {EMBERS.map((left, n) => (
        <i key={n} className="fire__ember" style={{ left: `${left}%`, animationDelay: `${-(n * 0.37) % 2.6}s` }} />
      ))}
    </span>
  );
}

/**
 * The clock's look: speed streaks racing right to left and, now and then,
 * a lightning bolt cracking somewhere different. Each bolt keeps its own
 * slow beat, so they never strike together. Decoration only.
 */
const BOLTS = [[14, 8, 7.3, 1.2], [58, 30, 9.1, 4.6], [86, 4, 11.7, 8.1], [33, 46, 13.3, 10.4]] as const;

export function Rush({ streaks = 9, front, bolts = true, speed = 1 }: {
  streaks?: number | readonly number[]; front?: boolean; bolts?: boolean;
  /** How hard it races: 1 is the resting pace, higher as the clock runs down. */
  speed?: number;
}) {
  const lanes = typeof streaks === 'number' ? Array.from({ length: streaks }, (_, n) => n) : streaks;
  return (
    // data-anim-host: the off-screen pause (pauseOffscreen.ts) watches this whole
    // layer. Left to itself it watched each streak, and a streak starting past the
    // clipped edge counted as off screen - paused there for good, never seen.
    <span className={`rush${front ? ' rush--front' : ''}`} aria-hidden="true" data-anim-host="" style={{ ['--rush-speed' as string]: speed }}>
      {/* Each lane's pace, scaled by speed so the strip races harder near the end. */}
      {lanes.map((n) => (
        <i key={n} className="rush__streak" style={{
          ['--n' as string]: n,
          animationDuration: `${((front ? 1.6 : 0.9 + n * 0.13) / speed).toFixed(3)}s`,
          animationDelay: `${(-(n * 0.37) / speed).toFixed(3)}s`,
        }} />
      ))}
      {bolts && BOLTS.map(([left, top, beat, delay], n) => (
        <svg key={`b${n}`} className="rush__bolt" viewBox="0 0 24 64"
          style={{ left: `${left}%`, top: `${top}%`, animationDuration: `${beat / speed}s`, animationDelay: `${-delay / speed}s` }}>
          <path d="M14 0 3 30h8L6 64l15-38h-8l6-26Z" />
        </svg>
      ))}
    </span>
  );
}

/**
 * What is running out, and only what really is: the clock the seller set,
 * how few are left, how many already went, and how many people are looking.
 * Nothing is made up - a listing with no timer and plenty of stock gets a
 * quieter strip, or none.
 */
export function Urgency({ listing, compact }: { listing: Listing; compact?: boolean }) {
  // A deal that ends in a price rise counts down to the rise; one that ends the sale, to the end.
  // A pre-order's clock stops at its booking cutoff, or is gone once bookings close.
  const until = clockEndsAt({ preOrder: listing.preOrder, expiresAt: listing.afterDeal?.at ?? listing.expiresAt });
  const toCutoff = listing.preOrder !== null && until === Date.parse(listing.preOrder.cutoffAt);
  const now = useTick(until !== null && until > Date.now());
  const rarity = listingRarity(listing, now);
  const left = isMultiple(listing) ? null : listing.quantityAvailable;
  // A pre-order counts spots booked and still held: one refunded or called off
  // is not "sold", which the running sale counter would still say.
  const sold = listing.preOrder ? listing.preOrder.filledCount ?? 0 : listing.soldCount ?? 0;
  const facts: { icon: Glyph; text: string }[] = [];
  if (left !== null && left > 0 && left <= 5) facts.push({ icon: 'box', text: left === 1 ? 'Last one left' : `Only ${left} left` });
  if (sold > 0) facts.push({ icon: 'flame', text: listing.preOrder ? `${sold} booked` : `${sold} sold` });
  if (listing.likeCount > 0) facts.push({ icon: 'heart', text: `${listing.likeCount} saved it` });
  if (listing.viewCount > 0) facts.push({ icon: 'views', text: `${listing.viewCount} view${listing.viewCount === 1 ? "" : "s"}` });
  if (rarity.priceDropPercent) facts.push({ icon: 'tag', text: `Price cut ${rarity.priceDropPercent}%` });

  const ticking = until !== null && until > now;
  // Without a timer the box is a claim that people want this, so it waits for
  // real attention (views plus saves, see `popularity`) rather than one visit.
  if (!ticking && !isInDemand(listing)) return null;
  const hot = ticking && until - now < 24 * 3_600_000;
  // The last hour races harder still, so the strip speeds up as time runs out.
  const final = ticking && until - now < 3_600_000;

  return (
    <div className={`urgency${ticking ? ' urgency--rush' : ''}${hot ? ' urgency--hot' : ''}${final ? ' urgency--final' : ''}${compact ? ' urgency--compact' : ''}`}>
      {ticking ? <Rush streaks={hot ? 9 : 7} speed={final ? 3 : hot ? 1.8 : 1} /> : <Fire />}
      {ticking ? (
        <div className="urgency__clock">
          <span className="urgency__pulse"><Svg name="clock" size={20} /></span>
          <span className="urgency__label">
            {listing.afterDeal
              ? `Deal price - then ${formatMoney(listing.afterDeal.priceMinor, listing.currency)} in`
              : toCutoff ? (hot ? 'Bookings closing soon' : 'Bookings close in')
              : hot ? 'Ending soon' : 'Offer ends in'}
          </span>
          <Countdown until={until} now={now} />
        </div>
      ) : (
        <div className="urgency__clock">
          <span className="urgency__pulse"><Svg name="flame" size={20} /></span>
          <span className="urgency__label">In demand right now</span>
        </div>
      )}
      {facts.length > 0 && (
        <div className="urgency__facts">
          {facts.map((fact) => (
            <span key={fact.text} className="urgency__fact"><Svg name={fact.icon} size={14} /> {fact.text}</span>
          ))}
        </div>
      )}
    </div>
  );
}

/** One fact, one coloured block. */
function Tile({ tone, icon, label, value, note, i }: {
  tone: string; icon: Glyph; label: string; value: ReactNode; note?: ReactNode; i: number;
}) {
  return (
    <div className={`dtile dtile--${tone}`} style={{ ['--i' as string]: i }}>
      <span className="dtile__icon"><Svg name={icon} size={18} /></span>
      <span className="dtile__label">{label}</span>
      <b className="dtile__value">{value}</b>
      {note && <span className="dtile__note">{note}</span>}
    </div>
  );
}

/**
 * Everything worth knowing before buying, each in a block of its own: how
 * rare it is, its condition, whether it is here or coming, stock, the booking
 * amount, a pre-order, a drop.
 */
export function DetailBlocks({ listing }: { listing: Listing }) {
  const rarity = listingRarity(listing);
  const sourcing = listing.sourcing;
  const tiles: Omit<Parameters<typeof Tile>[0], 'i'>[] = [];

  if (rarity.tier) {
    tiles.push({
      tone: `rarity-${rarity.tier}`, icon: rarity.tier === 'new' ? 'spark' : 'flame', label: 'Rarity',
      value: RARITY_LABELS[rarity.tier], note: rarity.reasons.slice(0, 2).join(' · ') || undefined,
    });
  }
  // Condition, stock and category are said already - in the facts table, the
  // buy box and the back link - so the tiles keep to what is said nowhere else.
  tiles.push({
    tone: sourcing === 'in_hand' ? 'play' : 'blue', icon: sourcing === 'in_hand' ? 'home' : 'ship', label: 'Sourcing',
    value: SOURCING_LABELS[sourcing],
    note: sourcing === 'in_hand' ? 'Ships straight from the seller'
      : listing.lotId ? 'Imported in a shipment lot' : 'Coming in from abroad - the shop puts it in a shipment lot',
  });
  if (hasAdvance(listing)) {
    const now = advanceDueMinor(listing.priceMinor, listing);
    tiles.push({
      tone: 'warm', icon: 'coin', label: 'Booking amount',
      value: listing.advanceFlatMinor ? `${formatMoney(now, listing.currency)} per item` : `${listing.advancePercent}% · ${formatMoney(now, listing.currency)}`,
      note: `Pay this now, ${formatMoney(listing.priceMinor - now, listing.currency)} later`,
    });
  }
  if (listing.preOrder) {
    // The release is a month the seller does not control, so it is said as a window.
    const window = releaseWindow(listing.preOrder.releaseAt);
    tiles.push({
      tone: 'hero', icon: 'calendar', label: 'Release date (tentative)',
      value: listing.preOrder.released ? 'Already released' : window ? window.label : 'To be announced',
      note: listing.preOrder.released || !window ? undefined : 'The seller will tell you if it moves',
    });
  }
  if (listing.channelDrop) tiles.push({ tone: 'warm', icon: 'bolt', label: 'Drop', value: 'Exclusive channel drop' });
  if (listing.afterDeal) {
    tiles.push({
      tone: 'blue', icon: 'calendar', label: 'Deal price until',
      value: formatDateTime(listing.afterDeal.at),
      note: `Then ${formatMoney(listing.afterDeal.priceMinor, listing.currency)}`,
    });
  } else if (listing.preOrder?.cutoffAt) {
    tiles.push({
      tone: 'blue', icon: 'calendar', label: 'Booking open till',
      value: formatDateTime(listing.preOrder.cutoffAt),
    });
  } else if (listing.expiresAt) {
    tiles.push({
      tone: 'blue', icon: 'calendar', label: 'Available until',
      value: formatDateTime(listing.expiresAt),
    });
  }

  // Two to a row, always: an odd count is topped up with what is worth
  // knowing next - how much attention it has had, then when it was listed.
  const extras: Omit<Parameters<typeof Tile>[0], 'i'>[] = [];
  if (listing.likeCount > 0 || listing.viewCount > 0) {
    extras.push({
      tone: 'cool', icon: 'views', label: 'Interest',
      value: listing.viewCount > 0 ? `${listing.viewCount.toLocaleString('en-IN')} view${listing.viewCount === 1 ? '' : 's'}` : `${listing.likeCount} saved`,
      note: listing.viewCount > 0 && listing.likeCount > 0 ? `${listing.likeCount} saved it` : undefined,
    });
  }
  extras.push({
    tone: 'sea', icon: 'clock', label: 'Listed', value: new Date(listing.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
    note: listing.category || undefined,
  });
  while (tiles.length % 2 === 1 && extras.length > 0) tiles.push(extras.shift()!);

  return (
    <div className="dtiles">
      {tiles.map((tile, i) => <Tile key={tile.label} {...tile} i={i} />)}
    </div>
  );
}

/**
 * Every photo a listing has, not only the first: a framed stage, a strip of
 * thumbnails under it, and a tap on the stage opens it full screen, growing
 * out of the frame it was in.
 */
export function Gallery({ photos, title, fallback, children, overlay, listingId }: {
  /** The listing shown: its photos' Product DNA goes to its product when it sells one thing. */
  listingId?: string;
  photos: string[];
  title: string;
  /** What stands in when there are no photos at all. */
  fallback: ReactNode;
  /** Badges laid over the stage. */
  children?: ReactNode;
  /** A control over the stage's top-right corner - the save heart. Beside the stage, not in it: the stage is a button. */
  overlay?: ReactNode;
}) {
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<DOMRect | null>(null);

  const over = overlay ? <span className="gallery__over">{overlay}</span> : null;
  if (photos.length === 0) return <div className="gallery"><div className="gallery__stage">{fallback}{children}</div>{over}</div>;

  return (
    <div className="gallery">
      <button type="button" className="gallery__stage" aria-label={`Open photo ${at + 1} of ${photos.length} full screen`}
        onClick={(event) => setOpen((event.currentTarget.querySelector('.gallery__img') as HTMLElement).getBoundingClientRect())}>
        {photos.map((url, index) => (
          <img key={url + index} src={url} alt={index === at ? title : ''} loading={index === 0 ? 'eager' : 'lazy'}
            {...(index === 0 ? FIRST_IN_LINE : {})}
            className={`gallery__img${index === at ? ' is-on' : ''}`} />
        ))}
        <span className="gallery__zoom" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
            <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
          </svg>
        </span>
        {children}
      </button>

      {over}
      {photos.length > 1 && (
        <div className="gallery__strip" role="tablist" aria-label="Photos">
          {photos.map((url, index) => (
            <button key={url + index} type="button" role="tab" aria-selected={index === at}
              className={`gallery__thumb${index === at ? ' is-on' : ''}`} onClick={() => setAt(index)}>
              <img src={url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}

      {open && (
        <Lightbox photos={photos} start={at} origin={open} royal title={title} listingId={listingId}
          onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

/** Five stars, drawn, filled to the rating (out of five) to the half star. */
export function StarRow({ value, size = 16 }: { value: number; size?: number }) {
  const stars = Math.round(value * 2) / 2;
  return (
    <span className="starrow" aria-label={value > 0 ? `${value.toFixed(1)} out of 5` : 'Not rated yet'}>
      {[0, 1, 2, 3, 4].map((n) => {
        const fill = Math.max(0, Math.min(1, stars - n));
        return (
          <svg key={n} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
            <defs>
              <linearGradient id={`sr-${n}-${fill}`}>
                <stop offset={`${fill * 100}%`} stopColor="#FBBF24" />
                <stop offset={`${fill * 100}%`} stopColor="rgba(255,255,255,0.14)" />
              </linearGradient>
            </defs>
            <path fill={`url(#sr-${n}-${fill})`} d="m12 2.6 2.9 6 6.5.8-4.8 4.5 1.2 6.5L12 17.2l-5.8 3.2 1.2-6.5-4.8-4.5 6.5-.8Z" />
          </svg>
        );
      })}
    </span>
  );
}

/**
 * A shop's awning: striped, scalloped along its hem, in the shop's own hue.
 * It drops in and settles, the way a canopy is pulled down in the morning.
 */
export function Canopy({ stripes = 12 }: { stripes?: number }) {
  const w = 100 / stripes;
  return (
    <svg className="canopy" viewBox="0 0 100 16" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id="canopy-hem">
          <path d={`M0 0H100V11${Array.from({ length: stripes }, (_, n) => {
            const x = 100 - n * w;
            return `Q${x - w / 2} 17 ${x - w} 11`;
          }).join('')}Z`} />
        </clipPath>
      </defs>
      <g clipPath="url(#canopy-hem)">
        {Array.from({ length: stripes }, (_, n) => (
          <rect key={n} x={n * w} y="0" width={w + 0.05} height="16" className={n % 2 ? 'canopy__light' : 'canopy__hue'} />
        ))}
      </g>
    </svg>
  );
}

/**
 * One item, the way checkout and the cart both show it: the photo, the name
 * and who it is from, then the facts as a row of labelled cells, then
 * whatever the screen wants underneath. The same card on both screens, so an
 * item never looks like a different thing from one step to the next.
 */
export function ItemCard({ to, photo, name, meta, eyebrow, facts, children, heading = 'h2', i }: {
  to: string | null;
  photo: string | null;
  name: string;
  meta: ReactNode;
  eyebrow?: ReactNode;
  facts: { label: string; value: ReactNode; tone?: string }[];
  children?: ReactNode;
  heading?: 'h1' | 'h2';
  i?: number;
}) {
  const Heading = heading;
  const picture = photo ? <img src={photo} alt="" loading="lazy" /> : <Svg name="box" size={30} />;
  return (
    <article className="icard rise" style={i === undefined ? undefined : { ['--i' as string]: i }}>
      <div className="icard__top">
        {to ? <Link to={to} className="icard__photo" aria-label="See the listing">{picture}</Link>
          : <span className="icard__photo">{picture}</span>}
        <div className="icard__info">
          {eyebrow && <span className="icard__eyebrow">{eyebrow}</span>}
          <Heading className="icard__name">{to ? <Link to={to}>{name}</Link> : name}</Heading>
          <p className="icard__meta">{meta}</p>
        </div>
      </div>
      <dl className="icard__facts">
        {facts.map((fact) => (
          <div key={fact.label} className={`icard__fact${fact.tone ? ` icard__fact--${fact.tone}` : ''}`}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
      {children && <div className="icard__foot">{children}</div>}
    </article>
  );
}

/**
 * A cart item whose price moved since Buy was pressed, said before checkout
 * rather than discovered in it. The cart already shows the new total.
 */
export function PriceChangeNote({ change, currency }: { change: PriceChange; currency: string }) {
  const up = change.toMinor > change.fromMinor;
  return (
    <p className={`cartnote ${up ? 'cartnote--up' : 'cartnote--down'}`}>
      <Svg name="tag" size={14} />{' '}
      {up ? 'Price went up' : 'Price dropped'} since you added it: <s>{formatMoney(change.fromMinor, currency)}</s>{' '}
      → <b>{formatMoney(change.toMinor, currency)}</b>
    </p>
  );
}

