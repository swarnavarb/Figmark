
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
import { Lightbox } from './Lightbox';
import { FIRST_IN_LINE, ItemArt } from './ui';
import { Rush, Fire, Svg, type Glyph } from './BlockIcons';

/**
 * The listing, laid out in the Buy tab's colours: every fact in a block of
 * its own, a strip that says plainly what is running out, and photos that
 * open out of where they sit. Icons are drawn in SVG so they take the text
 * colour and stay sharp at any size.
 */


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
            <button key={url + index} type="button" role="tab" aria-selected={index === at} aria-label={`Photo ${index + 1} of ${photos.length}`}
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
  const picture = photo ? <img src={photo} alt="" loading="lazy" /> : <ItemArt seed={name} title={name} />;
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
