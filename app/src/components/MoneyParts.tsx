import { type CSSProperties } from 'react';
import type { CreditRecord, Listing, Order, PreOrder } from '@shared/models';
import { clockEndsAt } from '@shared/preorder';
import {
  PAYMENT_KIND_LABELS, PAYMENT_METHOD_LABELS, REFUND_ORIGIN_LABELS, availabilityLabel, creditIsLive, creditLeft, expiresSoon, isExpired, isOffSale,
  advanceLabel, isMultiple, methodOf, orderMoney, timeLeft,
} from '@shared/payments';
import { Link } from 'react-router-dom';
import { formatDate, formatMoney } from '../format';
import '../styles/MoneyParts.css';

/**
 * The small, loud pieces the Buy, Sell and Purchases screens share: stock and
 * expiry chips, the money bar and the payment history. Apart from the forms in
 * Buy.tsx, so a page that only shows them does not fetch the editor.
 */

/** "10 available" or "Multiple available". */
export function StockChip({ listing }: { listing: Pick<Listing, 'quantityMode' | 'quantityAvailable'> }) {
  return (
    <span className={`stockchip${isMultiple(listing) ? ' stockchip--multi' : ''}`}>
      {isMultiple(listing) ? '∞ ' : '📦 '}{availabilityLabel(listing)}
    </span>
  );
}

/**
 * Time left, hot when it is nearly up, and plainly Expired once it is. A
 * pre-order counts down to its booking cutoff when that comes first, and
 * reads Bookings closed after it, though the listing itself runs on.
 */
export function ExpiryChip({ listing, big = false }: { listing: Pick<Listing, 'expiresAt'> & { preOrder?: PreOrder | null }; big?: boolean }) {
  if (!listing.expiresAt) return null;
  const closed = !isExpired(listing) && isOffSale(listing);
  const expired = closed || isExpired(listing);
  const endsAt = clockEndsAt(listing);
  const until = endsAt !== null ? new Date(endsAt).toISOString() : listing.expiresAt;
  const soon = !expired && expiresSoon({ expiresAt: until });
  return (
    <span className={`expchip${expired ? ' expchip--gone' : soon ? ' expchip--soon' : ''}${big ? ' expchip--big' : ''}`}
      title={closed && listing.preOrder ? `Bookings closed ${formatDate(listing.preOrder.cutoffAt)}` : `Expires ${formatDate(until)}`}>
      {closed ? '⛔ Bookings closed' : expired ? '⛔ Expired' : `⏳ ${timeLeft(until)}`}
    </span>
  );
}

/** On a public card's picture: this first dropped in the shop's channel. Overlaid, so the card stays its size. */
export function DropTag({ on }: { on: boolean | undefined }) {
  return on ? <span className="droptag">⚡ Exclusive channel drop</span> : null;
}

/** The highlighted line under a card's picture: this can be booked with part of the price. */
export function AdvanceStrip({ percent, flatMinor }: { percent: number | null | undefined; flatMinor?: number | null }) {
  const label = advanceLabel({ advancePercent: percent, advanceFlatMinor: flatMinor });
  if (!label) return null;
  return <span className="advstrip">💸 Booking Amt · {label}</span>;
}

/** Total, paid, balance and credit: the four numbers that must never be ambiguous. */
export function MoneyBar({ totalMinor, paidMinor, outstandingMinor, creditMinor = 0, currency = 'INR' }: {
  totalMinor: number; paidMinor: number; outstandingMinor: number; creditMinor?: number; currency?: string;
}) {
  const percent = totalMinor > 0 ? Math.min(100, Math.round((paidMinor / totalMinor) * 100)) : 0;
  return (
    <div className="moneybar">
      <div className="moneybar__nums">
        <span><small>Total</small><b>{formatMoney(totalMinor, currency)}</b></span>
        <span className="moneybar__paid"><small>Paid</small><b>{formatMoney(paidMinor, currency)}</b></span>
        {outstandingMinor > 0 ? (
          <span className="moneybar__due"><small>Balance</small><b>{formatMoney(outstandingMinor, currency)}</b></span>
        ) : (
          <span className="moneybar__done"><small>Balance</small><b>Paid in full 🎉</b></span>
        )}
        {creditMinor > 0 && (
          <span className="moneybar__credit"><small>Extra / credit</small><b>{formatMoney(creditMinor, currency)}</b></span>
        )}
      </div>
      <div className="moneybar__track" aria-hidden="true">
        <span style={{ '--p': `${percent}%` } as CSSProperties} />
      </div>
    </div>
  );
}

/**
 * Every payment on an order as its own dated line, with the totals summed from
 * them. The seller gets the refund button for any extra that is still held.
 */
export function PaymentHistory({ order, side }: {
  order: Order; side: 'buyer' | 'seller' | null;
}) {
  const money = orderMoney(order);
  const records = order.payments ?? [];
  const open = (order.credits ?? []).filter(creditIsLive);

  return (
    <div className="card card--pad stack payhist">
      <div className="row row--between">
        <h3>💸 Payments</h3>
        {records.length > 0 && <span className="badge badge--aqua">{PAYMENT_METHOD_LABELS[methodOf(order)]}</span>}
      </div>
      <MoneyBar {...money} currency={order.currency} />
      {records.length === 0 ? (
        <p className="faint">No payments yet.</p>
      ) : (
        <ul className="payhist__list">
          {records.map((record) => (
            <li key={record.id} className={`payhist__row payhist__row--${record.kind}`}>
              <span className="payhist__icon" aria-hidden="true">
                {record.kind === 'refund' ? '↩️' : record.kind === 'credit' ? '💰' : '💳'}
              </span>
              <span className="payhist__what">
                <b>{PAYMENT_KIND_LABELS[record.kind]}</b>
                <small>{formatDate(record.at)}{record.batchTotalMinor && record.batchTotalMinor !== record.amountMinor
                  ? ` · part of ${formatMoney(record.batchTotalMinor, order.currency)}` : ''}</small>
              </span>
              <b className="payhist__amt">
                {record.kind === 'refund' ? '−' : '+'}{formatMoney(record.amountMinor, order.currency)}
              </b>
            </li>
          ))}
        </ul>
      )}
      {(order.credits ?? []).map((credit) => (
        <div key={credit.id}
          className={`creditline${['refunded', 'applied', 'given_up'].includes(credit.status) ? ' is-done' : ''}`}>
          <span>
            ↩️ {REFUND_ORIGIN_LABELS[credit.origin ?? 'overpaid']}: <b>{formatMoney(credit.amountMinor, order.currency)}</b>
          </span>
          <span className="faint">{creditStory(credit, order.currency)}</span>
        </div>
      ))}
      {side === 'seller' && open.length > 0 && (
        <Link to="/shop?tab=refunds" className="btn">
          ↩️ Refund {formatMoney(money.creditMinor, order.currency)} in Refunds
        </Link>
      )}
    </div>
  );
}

/** Where one extra payment has got to, in a sentence either side can read. */
function creditStory(credit: CreditRecord, currency: string): string {
  const parts: string[] = [];
  if (credit.refundedMinor > 0 && credit.refundedAt) {
    parts.push(`${formatMoney(credit.refundedMinor, currency)} returned on ${formatDate(credit.refundedAt)}`);
  }
  for (const moved of credit.applications ?? []) {
    parts.push(`${formatMoney(moved.amountMinor, currency)} put towards ${moved.itemName}`);
  }
  if (credit.status === 'refund_pending' && credit.pendingRefund) {
    parts.push(`${formatMoney(credit.pendingRefund.amountMinor, currency)} refunded — waiting for the buyer to confirm`);
  } else if (credit.status === 'held') {
    parts.push(`${formatMoney(creditLeft(credit), currency)} kept as credit for future orders`);
  } else if (credit.status === 'open') {
    parts.push(`${formatMoney(creditLeft(credit), currency)} still to refund`);
  } else if (credit.status === 'given_up') {
    parts.push(`${formatMoney(credit.givenUpMinor ?? 0, currency)} given up by the buyer, who closed their account`);
  }
  return parts.join(' · ');
}
