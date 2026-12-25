import type { ReactNode } from 'react';
import type { Order, OrderShipment } from '@shared/models';
import { shippingOwedMinor, shippingToComeMinor, type OrderAction } from '@shared/orders';
import { keptCreditMinor, orderMoney } from '@shared/payments';
import { trackingSearchUrl } from '@shared/tracking-links';
import { formatMoney } from '../format';
import '../styles/OrderStatus.css';

/**
 * One line that says where an order stands, for the person reading it.
 *
 * The same words on the card in My Purchases (or the seller's Orders) and at
 * the top of the order itself, so tapping an item never tells somebody
 * something different from the list they tapped it in. Short on purpose: a
 * headline and, at most, one sentence under it.
 */
export type StatusTone = 'urgent' | 'wait' | 'sent' | 'ok' | 'info' | 'danger' | 'quiet';

export interface StatusLine {
  tone: StatusTone;
  icon: string;
  title: string;
  note?: string;
  /** The other side's own words, quoted under the note on the order itself. */
  quote?: { who: string; text: string } | null;
}

/** What the status line is worked out from - the same few facts on both screens. */
export interface StatusFacts {
  placed: boolean;
  status: string;
  paymentStatus: string;
  accepted: boolean;
  /** The buyer may pay for it now. */
  canPay: boolean;
  /** The seller said a claimed payment never arrived. */
  claimDenied: boolean;
  /** What the seller wrote when they said it never arrived. */
  claimDeniedReason?: string | null;
  outstandingMinor: number;
  /** What is due, when only shipping is left to pay; and shipping that is still to be asked for. */
  shippingOwedMinor?: number;
  shippingToComeMinor?: number;
  currency: string;
  dispatched: boolean;
  shipment: OrderShipment | null;
  receivedAt: string | null;
  inHand: boolean;
  /** Held money that either side has disputed. */
  disputed?: boolean;
  /** The seller's own words for turning it down or calling it off. */
  reason?: string | null;
  /** The buyer's answer to "did the reversed payment arrive?", once given. */
  reversalAnswer?: 'received' | 'not_received' | null;
  /** The buyer raised a dispute about the reversal. */
  reversalDisputed?: boolean;
  /** The seller closed it delivered but unpaid, and why. */
  closure?: { reason: string; owedMinor: number } | null;
  /** Closed by the community manager on its dispute; reopens if the dispute is escalated. */
  managerClosure?: { round: number; byName: string } | null;
  /** Cancelled, and the seller is keeping the money as credit instead of reversing it. */
  keptCreditMinor?: number;
  /**
   * A pre-order spot, and where its campaign is: still filling, going ahead
   * (the seller orders from the supplier), or released. Absent on any other
   * order. Changes "ship it" into the step a pre-order is actually at.
   */
  preOrder?: { stage: 'filling' | 'going' | 'released' | 'closed' | 'deciding'; release?: string | null } | null;
}

/** The facts, read off a whole order and what this viewer may do to it. */
export function factsFromOrder(order: Order, actions: readonly OrderAction[]): StatusFacts {
  return {
    placed: order.placedAt !== null,
    status: order.status,
    paymentStatus: order.paymentStatus,
    accepted: order.accepted ?? false,
    canPay: actions.includes('pay'),
    claimDenied: order.paymentClaim?.decision === 'denied' && order.paymentStatus !== 'paid',
    claimDeniedReason: order.paymentClaim?.decision === 'denied' ? order.paymentClaim.decidedReason ?? null : null,
    outstandingMinor: orderMoney(order).outstandingMinor,
    shippingOwedMinor: shippingOwedMinor(order),
    shippingToComeMinor: shippingToComeMinor(order),
    currency: order.currency,
    dispatched: Boolean(order.checkpoints?.dispatched) || order.status === 'shipped',
    shipment: order.shipment ?? null,
    receivedAt: order.receivedAt ?? null,
    inHand: order.lotId === 'direct',
    disputed: order.hold.state === 'disputed',
    reason: order.cancelReason ?? null,
    reversalAnswer: order.reversal?.buyerResponse ?? null,
    reversalDisputed: Boolean(order.reversal?.disputeRaisedAt),
    closure: order.closure ?? null,
    managerClosure: order.managerClosure ?? null,
    keptCreditMinor: keptCreditMinor(order),
  };
}

function courierLine(shipment: OrderShipment | null): string | undefined {
  if (!shipment) return undefined;
  return [shipment.courier, shipment.awb && `AWB ${shipment.awb}`].filter(Boolean).join(' · ') || undefined;
}

/** Shipping still to come, said where the money is. */
function shippingNote(f: StatusFacts): string {
  return (f.shippingToComeMinor ?? 0) > 0
    ? ` ${formatMoney(f.shippingToComeMinor!, f.currency)} shipping is asked for once it is ready to send.` : '';
}

/** The way it ended, when it did not end with the buyer holding it. */
function stopped(f: StatusFacts, side: 'buyer' | 'seller'): StatusLine | null {
  if (f.managerClosure) {
    return {
      tone: 'quiet', icon: '🔒',
      title: f.outstandingMinor > 0
        ? `Closed by the community manager — ${formatMoney(f.outstandingMinor, f.currency)} unpaid`
        : 'Closed by the community manager',
      note: `${f.managerClosure.byName} closed it after the round ${f.managerClosure.round} decision. It reopens if the dispute is escalated.`,
    };
  }
  switch (f.status) {
    case 'rejected':
      return side === 'buyer'
        ? { tone: 'danger', icon: '❌', title: 'The seller declined this order',
          note: f.reason ? `“${f.reason}” Nothing was charged.` : 'Nothing was charged.' }
        : { tone: 'danger', icon: '❌', title: 'You declined this order' };
    case 'cancelled':
      if (f.keptCreditMinor) {
        const kept = formatMoney(f.keptCreditMinor, f.currency);
        return side === 'buyer'
          ? { tone: 'info', icon: '💰', title: `Cancelled — ${kept} kept as credit for you`, note: 'The shop is keeping it towards your next order with them.' }
          : { tone: 'info', icon: '💰', title: `Cancelled — ${kept} kept as the buyer's credit`, note: 'It goes towards their next order with you.' };
      }
      return { tone: 'quiet', icon: '🚫', title: 'Order cancelled', note: f.reason ? `“${f.reason}”` : undefined };
    case 'payment_reversal_pending':
      return side === 'buyer'
        ? { tone: 'info', icon: '↩️', title: 'Cancelled — your money is on its way back' }
        : { tone: 'urgent', icon: '↩️', title: 'Cancelled — send the buyer their money back' };
    case 'cancelled_reversed':
      // Refunded only once the buyer says it arrived: until then it is the
      // seller's word that it was sent, and the two must not read as one.
      if (f.reversalAnswer === 'received') return { tone: 'ok', icon: '↩️', title: 'Cancelled and refunded' };
      if (f.reversalDisputed) return { tone: 'quiet', icon: '↩️', title: 'Cancelled — the refund dispute is closed', note: 'Open the dispute to read how it ended.' };
      if (f.reversalAnswer === 'not_received') {
        return side === 'buyer'
          ? { tone: 'danger', icon: '⚠️', title: 'Cancelled — you said the refund has not arrived', note: 'The seller has been told. You can raise a dispute.' }
          : { tone: 'danger', icon: '⚠️', title: 'Cancelled — the buyer says the refund has not arrived', note: 'Check the transfer with your bank.' };
      }
      return side === 'buyer'
        ? { tone: 'urgent', icon: '↩️', title: 'Cancelled — the seller says your refund was sent', note: 'Tell them whether it arrived.' }
        : { tone: 'wait', icon: '↩️', title: 'Cancelled — refund sent', note: 'Waiting for the buyer to confirm it arrived.' };
    case 'refunded':
      return { tone: 'quiet', icon: '↩️', title: 'Refunded' };
    case 'dispute_raised':
      return { tone: 'danger', icon: '⚖️', title: 'Dispute raised', note: 'Open the order to follow it.' };
    default:
      return f.disputed
        ? { tone: 'danger', icon: '⚖️', title: 'In dispute', note: 'Open the order to follow it.' }
        : null;
  }
}

/** Where a purchase stands, in the buyer's words. */
export function buyerStatus(f: StatusFacts): StatusLine {
  if (!f.placed) {
    return { tone: 'info', icon: '🛒', title: 'In your cart', note: 'Finish checkout to place the order.' };
  }
  const ended = stopped(f, 'buyer');
  if (ended) return ended;

  if (f.status === 'delivered') {
    if (f.closure) {
      return {
        tone: 'quiet', icon: '🔒', title: `Closed by the seller — ${formatMoney(f.closure.owedMinor, f.currency)} unpaid`,
        note: `“${f.closure.reason}”`,
      };
    }
    if (f.paymentStatus !== 'paid' && f.outstandingMinor > 0) {
      return {
        tone: 'urgent', icon: '💳', title: `Delivered — ${formatMoney(f.outstandingMinor, f.currency)} still to pay`,
        note: f.receivedAt ? 'The order stays open until you pay the seller what is owed.' : 'Confirm you received it, and pay the seller what is owed.',
      };
    }
    return f.receivedAt
      ? { tone: 'ok', icon: '📬', title: 'Delivered — enjoy it!' }
      : { tone: 'ok', icon: '📬', title: 'Delivered', note: 'Tap to confirm you received it.' };
  }
  if (f.dispatched) {
    // Sent before it was paid for: allowed, and said loudly, so nobody
    // mistakes a parcel on its way for a purchase that is settled.
    if (f.paymentStatus !== 'paid' && f.outstandingMinor > 0) {
      return {
        tone: 'urgent', icon: '🚚', title: `On its way — ${formatMoney(f.outstandingMinor, f.currency)} not paid yet`,
        note: 'The seller sent it before payment. Pay them to complete the order.',
      };
    }
    return { tone: 'info', icon: '🚚', title: 'On its way to you', note: courierLine(f.shipment) };
  }
  if (f.paymentStatus === 'claimed') {
    return f.preOrder
      ? { tone: 'sent', icon: '📨', title: 'Payment sent — waiting for the seller', note: 'Your spot counts as booked once the seller confirms the money arrived.' }
      : { tone: 'sent', icon: '📨', title: 'Payment sent', note: 'Waiting for the seller to confirm it arrived.' };
  }
  if (f.claimDenied) {
    return {
      tone: 'danger', icon: '⚠️', title: 'The seller has not accepted your payment',
      note: 'They say it has not reached them. Pay again below and send the screenshot and transaction ID (UTR), or raise a payment dispute.',
      quote: f.claimDeniedReason?.trim() ? { who: 'Seller', text: f.claimDeniedReason.trim() } : null,
    };
  }
  if (f.canPay && f.accepted) {
    return { tone: 'urgent', icon: '🔔', title: 'Seller accepted — pay now!', note: 'Pay to lock it in. The seller is waiting on you.' };
  }
  if (f.canPay) {
    return f.preOrder
      ? { tone: 'urgent', icon: '💳', title: 'Pay to book your spot', note: 'Nothing is booked until the seller has your payment.' }
      : { tone: 'urgent', icon: '💳', title: 'Payment needed', note: 'Pay to confirm your order.' };
  }
  if (f.paymentStatus === 'partially_paid' && (f.shippingOwedMinor ?? 0) > 0) {
    return {
      tone: 'urgent', icon: '📦', title: `Ready to send — pay ${formatMoney(f.shippingOwedMinor!, f.currency)} shipping`,
      note: 'The seller has your item. Pay the shipping so they can send it to you.',
    };
  }
  if (f.paymentStatus === 'partially_paid') {
    if (f.preOrder?.stage === 'filling') {
      return { tone: 'sent', icon: '🎟', title: `Deposit paid — spot booked · ${formatMoney(f.outstandingMinor, f.currency)} later`, note: 'Pay the rest once it goes ahead. If it does not, your deposit comes back in full.' };
    }
    return {
      tone: 'sent', icon: '💳', title: `Advance paid · ${formatMoney(f.outstandingMinor, f.currency)} left`,
      note: `The seller has your advance. Pay the rest any time.${shippingNote(f)}`,
    };
  }
  if (f.paymentStatus === 'paid') {
    if (f.preOrder?.stage === 'filling') {
      return { tone: 'ok', icon: '🎟', title: 'Paid — your spot is booked', note: 'The seller orders it once the pre-order fills. If it does not, you are refunded in full.' };
    }
    if (f.preOrder?.stage === 'going') {
      return { tone: 'ok', icon: '✅', title: 'Paid — the pre-order is going ahead', note: f.preOrder.release ? `The seller is ordering it. Expected around ${f.preOrder.release}.` : 'The seller is ordering it from the supplier.' };
    }
    if (f.preOrder?.stage === 'deciding') {
      return { tone: 'wait', icon: '⏳', title: 'Paid — the seller is deciding', note: 'It came up short. If the seller does not go ahead, you are refunded in full.' };
    }
    return { tone: 'ok', icon: '✅', title: 'Paid — the seller has your payment', note: `${f.inHand ? 'They are getting it ready to ship.' : 'They are getting it on its way to you.'}${shippingNote(f)}` };
  }
  return { tone: 'wait', icon: '⏳', title: 'Waiting for the seller' };
}

/** Where a sale stands, in the seller's words. */
export function sellerStatus(f: StatusFacts & { claimOpen: boolean }): StatusLine | null {
  if (!f.placed) return null;
  const ended = stopped(f, 'seller');
  if (ended) return ended;

  if (f.status === 'delivered') {
    if (f.closure) {
      return {
        tone: 'quiet', icon: '🔒', title: `You closed it — ${formatMoney(f.closure.owedMinor, f.currency)} unpaid`,
        note: `“${f.closure.reason}”`,
      };
    }
    if (f.paymentStatus !== 'paid' && f.outstandingMinor > 0) {
      return {
        tone: 'urgent', icon: '💳', title: `Delivered — ${formatMoney(f.outstandingMinor, f.currency)} still unpaid`,
        note: f.receivedAt
          ? 'The customer has it but has not paid in full. It stays open until they do, or you close it.'
          : 'Waiting for the customer to confirm and pay.',
      };
    }
    return f.receivedAt
      ? { tone: 'ok', icon: '📬', title: 'Delivered — the customer confirmed it' }
      : { tone: 'ok', icon: '📬', title: 'Delivered', note: 'Waiting for the customer to confirm.' };
  }
  if (f.claimOpen || f.paymentStatus === 'claimed') {
    return { tone: 'urgent', icon: '💸', title: 'Customer says they paid', note: 'Check your account, then confirm.' };
  }
  // A payment the seller said never came is not a new order: it was claimed,
  // answered, and now waits on the buyer to pay again or dispute it.
  if (f.claimDenied && f.status === 'pending_payment') {
    return { tone: 'wait', icon: '⏳', title: 'You said the payment did not arrive', note: 'Waiting for the customer to pay again or raise a dispute.' };
  }
  if (f.dispatched && f.paymentStatus !== 'paid' && f.outstandingMinor > 0) {
    return {
      tone: 'urgent', icon: '🚚', title: `Dispatched — ${formatMoney(f.outstandingMinor, f.currency)} not paid yet`,
      note: 'You sent it before payment. The order stays open until the customer pays.',
    };
  }
  if (f.accepted && f.paymentStatus === 'unpaid') {
    return { tone: 'wait', icon: '⏳', title: 'Accepted — waiting for the customer to pay' };
  }
  if (f.dispatched) {
    return { tone: 'info', icon: '🚚', title: 'Dispatched', note: courierLine(f.shipment) ?? (f.inHand ? 'Add the courier and AWB so the customer can track it.' : undefined) };
  }
  if (f.paymentStatus === 'partially_paid' && (f.shippingOwedMinor ?? 0) > 0) {
    return {
      tone: 'sent', icon: '📦', title: `Goods paid · ${formatMoney(f.shippingOwedMinor!, f.currency)} shipping due`,
      note: 'The customer has been asked to pay it. Send it once they have.',
    };
  }
  if (f.paymentStatus === 'partially_paid') {
    return { tone: 'sent', icon: '💳', title: `${f.preOrder ? 'Deposit' : 'Advance'} received · ${formatMoney(f.outstandingMinor, f.currency)} still due`, note: f.preOrder?.stage === 'filling' ? 'The spot is booked. Order from your supplier once the pre-order fills.' : undefined };
  }
  if (f.paymentStatus === 'paid') {
    if (f.preOrder?.stage === 'filling') {
      return { tone: 'ok', icon: '🎟', title: 'Payment received — spot booked', note: 'Nothing to ship yet: order from your supplier once the pre-order fills.' };
    }
    if (f.preOrder?.stage === 'deciding') {
      return { tone: 'wait', icon: '⏳', title: 'Payment received — it came up short', note: 'Go ahead, give it more time, or cancel and refund from the pre-order panel on the item.' };
    }
    if (f.preOrder?.stage === 'going') {
      return { tone: 'ok', icon: '📦', title: 'Payment received — place your supplier order', note: f.preOrder.release ? `Expected release ${f.preOrder.release}. Move it along the route as it travels.` : 'Move it along the route as it travels.' };
    }
    return {
      tone: 'ok', icon: '✅', title: 'Payment received — ship it!',
      note: f.inHand
        ? (f.shippingToComeMinor ?? 0) > 0
          ? `Pack it first: the customer is then asked for the ${formatMoney(f.shippingToComeMinor!, f.currency)} shipping.`
          : 'Mark it dispatched and add the courier and AWB.'
        : (f.shippingToComeMinor ?? 0) > 0
          ? `The customer is asked for the ${formatMoney(f.shippingToComeMinor!, f.currency)} shipping once you receive it.` : undefined,
    };
  }
  /* Nothing paid yet and no answer owed: say what it is waiting on. */
  if (f.paymentStatus === 'unpaid' && f.outstandingMinor > 0) {
    return { tone: 'wait', icon: '⏳', title: 'Waiting for the customer to pay' };
  }
  return null;
}

/** The line, drawn: an icon, a headline, one sentence, and room for a button. */
export function StatusBanner({ line, compact = false, children }: {
  line: StatusLine;
  compact?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className={`sbanner sbanner--${line.tone}${compact ? ' sbanner--compact' : ''}`} role="status">
      <span className="sbanner__icon" aria-hidden="true">{line.icon}</span>
      <span className="sbanner__text">
        <b className="sbanner__title">{line.title}</b>
        {line.note && <span className="sbanner__note">{line.note}</span>}
        {line.quote && !compact && (
          <span className="sbanner__quote"><b>{line.quote.who}:</b> “{line.quote.text}”</span>
        )}
      </span>
      {children}
    </div>
  );
}

/** A courier and AWB, with the link that looks the AWB up. */
export function ShipmentChip({ shipment, linked = true }: {
  shipment: OrderShipment;
  /** False inside something that is already a link, where a second one cannot go. */
  linked?: boolean;
}) {
  // Nothing given, nothing shown: a blank courier line tells a buyer nothing.
  if (!shipment.courier && !shipment.awb) return null;
  return (
    <span className="shipchip">
      {shipment.courier && <span className="shipchip__label">🚚 {shipment.courier}</span>}
      {shipment.awb && (
        <>
          <span className="shipchip__awb mono">AWB {shipment.awb}</span>
          {linked && <a className="shipchip__track" href={trackingSearchUrl(shipment.courier || 'courier', shipment.awb)}
            target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
            Track ↗
          </a>}
        </>
      )}
    </span>
  );
}
