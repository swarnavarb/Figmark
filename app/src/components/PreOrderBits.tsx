import type { PreOrder } from '@shared/models';
import type { PreOrderRoster } from '../api';
import { formatDateTime, formatMoney } from '../format';
import type { LinePrice } from '../preorderPrice';

/**
 * What a buyer can do with a pre-order right now, worked out once so the chip,
 * the status line and the button on the buy box always agree.
 *
 * - `open`: spots free, buy one.
 * - `held`: every spot taken for now, some by orders waiting on payment.
 * - `waitlist`: full, the waitlist is on.
 * - `full`: full, the seller is not taking more.
 * - `accepted`: the seller accepted this buyer off the waitlist - pay.
 * - `deciding`: it came up short and the seller is deciding.
 * - `closed`: bookings closed, or it is over.
 */
export type PreMode = 'open' | 'held' | 'waitlist' | 'full' | 'accepted' | 'deciding' | 'closed';

export function preModeOf(pre: PreOrderRoster, stored: PreOrder, placesLeft: number, own: boolean, now = Date.now()): PreMode {
  const view = pre.preOrder;
  if (!own && pre.mine?.accepted && view.state !== 'closed') return 'accepted';
  if (view.state === 'closed' || stored.closedAt) return 'closed';
  if (view.state === 'deciding' || view.decisionDueAt) return 'deciding';
  if (Date.parse(view.cutoffAt) <= now) return 'closed';
  const full = view.committed >= view.fillThreshold || view.state === 'going' || view.state === 'called';
  // Going ahead with fewer than the number still has spots until bookings close.
  if (view.whenFull === 'keep_open') return 'open';
  if (full && !(view.proceededShort && view.committed < view.fillThreshold)) {
    return view.whenFull === 'waitlist' ? 'waitlist' : 'full';
  }
  // Every free spot is held for somebody accepted off the waitlist: newcomers queue behind them.
  if (placesLeft <= 0 && view.whenFull === 'waitlist' && view.acceptedCount > 0) return 'waitlist';
  if (placesLeft <= 0) return 'held';
  return 'open';
}

/** The colour of the status line: go, wait, done, or quiet. */
const TONE: Record<PreMode, 'go' | 'wait' | 'done' | 'quiet'> = {
  open: 'go', accepted: 'go', held: 'wait', deciding: 'wait', waitlist: 'done', full: 'done', closed: 'quiet',
};

const spots = (n: number) => `${n} spot${n === 1 ? '' : 's'}`;

export const PRE_CHIP: Record<PreMode, (left: number) => string> = {
  open: (left) => (left > 0 ? `🎟 ${spots(left)} left` : '🎟 Open'),
  held: () => '⏳ All spots held',
  waitlist: () => '✅ Full · waitlist open',
  full: () => '✅ Fully booked',
  accepted: () => '🎟 Your spot is held',
  deciding: () => '⏸ Seller deciding',
  closed: () => '🔒 Bookings closed',
};

export const PRE_BUTTON: Record<PreMode, string> = {
  open: 'Buy a spot',
  held: 'All spots held for now',
  waitlist: 'Join the waitlist',
  full: 'Fully booked',
  accepted: 'Pay for your spot',
  deciding: 'Paused - seller deciding',
  closed: 'Bookings closed',
};

/**
 * The one line that says where a pre-order stands: how many of how many,
 * what is happening, and by when - instead of several chips that can
 * contradict each other.
 */
export function PreStatusLine({ pre, mode, placesLeft, own }: {
  pre: PreOrderRoster; mode: PreMode; placesLeft: number; own: boolean;
}) {
  const view = pre.preOrder;
  const booked = `${view.committed} of ${view.fillThreshold} booked`;
  const held = view.awaitingCount > 0 ? ` · ${view.awaitingCount} awaiting payment` : '';
  let text: string;
  switch (mode) {
    case 'open':
      text = `${booked}${held} · ${view.toGo > 0 ? `${view.toGo} more to go ahead` : 'going ahead'} · closes ${formatDateTime(view.cutoffAt)}`;
      break;
    case 'held':
      text = `${booked} · the other ${spots(view.awaitingCount)} ${view.awaitingCount === 1 ? 'is' : 'are'} waiting on payment and may free up`;
      break;
    case 'waitlist':
      text = `${booked} · going ahead · ${view.waitlistCount > 0 ? `${view.waitlistCount} on the waitlist` : 'waitlist open'} until ${formatDateTime(view.cutoffAt)}`;
      break;
    case 'full':
      text = `${booked} · going ahead · not taking more`;
      break;
    case 'accepted':
      text = pre.mine?.dueAt ? `Accepted off the waitlist · pay by ${formatDateTime(pre.mine.dueAt)}` : 'Accepted off the waitlist · pay now';
      break;
    case 'deciding':
      text = `${booked} · came up short · ${own ? 'decide' : 'the seller decides'} by ${view.decisionDueAt ? formatDateTime(view.decisionDueAt) : 'soon'}`;
      break;
    case 'closed':
      text = view.closedAt
        ? `Closed · ${view.committed >= view.fillThreshold ? booked : `${booked}, ${view.fillThreshold - view.committed} short`} · ${view.committed > 0 ? 'everyone refunded' : 'nothing was charged'}`
        : view.state === 'going' || view.state === 'called' || view.proceededShort
          ? `${booked} · bookings closed · going ahead`
          : `${booked} · bookings closed`;
      break;
  }
  return <p className={`pstatline pstatline--${TONE[mode]}`} role="status" data-left={placesLeft}>{text}</p>;
}

/**
 * The sum before anybody presses Buy: price × quantity, the offer the same
 * way, shipping for that many, the total - and, while a pre-order fills, what
 * filling would still take off.
 */
export function PriceMath({ price, quantity, unitMinor, currency, fills, spot, fillAt }: {
  price: LinePrice; quantity: number; unitMinor: number; currency: string;
  fills: { savedMinor: number; totalMinor: number; freeShipping?: boolean } | null;
  /** A pre-order: the unit is a spot. */
  spot: boolean;
  /** How many spots filling takes, to say what "fills" means. */
  fillAt?: number;
}) {
  const money = (minor: number) => formatMoney(minor, currency);
  const per = (minor: number) => (quantity > 1 && minor % quantity === 0 ? `${money(minor / quantity)} × ${quantity} = ` : '');
  const word = spot ? (quantity === 1 ? 'spot' : 'spots') : (quantity === 1 ? 'item' : 'items');
  return (
    <div className="pmath" aria-label="Price">
      <div className="pmath__row"><span>{quantity} {word}</span><span>{money(unitMinor)} × {quantity} = {money(price.goodsMinor)}</span></div>
      {price.applied.filter((offer) => offer.perk !== 'shipping').map((offer) => (
        <div key={offer.offerId} className="pmath__row pmath__row--off"><span>{offer.label}</span><span>−{per(offer.savedMinor)}−{money(offer.savedMinor)}</span></div>
      ))}
      {price.shippingMinor === 0 && <div className="pmath__row"><span>Shipping</span><span>Free</span></div>}
      <div className="pmath__row pmath__row--total">
        <span>{price.shippingMinor === 0 ? 'Total' : 'Total before shipping'}</span><span>{money(price.totalMinor)}</span>
      </div>
      {price.shippingMinor > 0 && (
        <div className="pmath__row">
          <span>Shipping{quantity > 1 ? ` for ${quantity}` : ''}, paid later</span><span>{money(price.shippingMinor)}</span>
        </div>
      )}
      {fills?.freeShipping && <div className="pmath__row pmath__row--fills"><span>If {fillAt ? `all ${fillAt} book` : 'it fills'}: shipping is free</span></div>}
      {fills && fills.savedMinor > 0 && (
        <div className="pmath__row pmath__row--fills">
          <span>If {fillAt ? `all ${fillAt} book` : 'it fills'}: −{per(fills.savedMinor)}−{money(fills.savedMinor)}</span>
          <span>{money(fills.totalMinor)}</span>
        </div>
      )}
    </div>
  );
}
