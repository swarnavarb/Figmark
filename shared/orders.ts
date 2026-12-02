import type { OrderStatus } from './enums.js';
import type { DisputeTopic, Order, Review } from './models.js';
import { orderMoney, rupees } from './payments.js';
import { orderTotalMinor } from './service-stores.js';

/**
 * What may happen to an order, and who may do it.
 *
 * Read by the API and the app alike, so the client never offers a button the
 * server is about to refuse — the same discipline `shared/stores.ts` keeps for
 * store rights. The API checks again regardless; sharing the rule is what stops
 * the two answers being written twice.
 *
 * The money is the reason this exists. A buyer paying a stranger for a crate
 * that has not been packed yet needs the payment held rather than handed over,
 * and the seller needs it to arrive without waiting on goodwill. So Figmark
 * holds it, and the hold record moves through exactly four transitions and nothing else touches it.
 */

/**
 * Days after dispatch before a held payment releases itself, unless the buyer
 * disputes it first.
 *
 * The clock starts when the item leaves for the buyer rather than at payment:
 * an import can sit in a lot for six weeks before it moves, and a window that
 * opened at checkout would pay the seller for a box still sitting with their
 * supplier. Once a lot is unpacked each item goes out on its own, so each item
 * has its own clock.
 *
 * This is only the default. Operators set the live number in the console
 * (`MarketSettings.autoReleaseDays`, shared/settings.ts); the order stores the
 * deadline it was given, so changing the setting never moves a clock that is
 * already running.
 */
export const DEFAULT_AUTO_RELEASE_DAYS = 10;

/**
 * Days a blind review stays hidden when only one side has written.
 *
 * Two-sided rating is worthless if the second person can read the first: the
 * honest review gets answered with a retaliatory one. So neither is visible
 * until both are in, and this window stops a review being buried forever by a
 * counterparty who simply never writes theirs.
 */
export const REVIEW_REVEAL_DAYS = 14;


export type OrderAction =
  | 'pay' | 'settle_claim' | 'confirm' | 'dispute' | 'review' | 'reject' | 'pay_more' | 'refund_credit'
  // Accepting a fresh order or booking, and calling one off once it is.
  | 'accept' | 'cancel'
  // The reversal of a paid, cancelled order, and the dispute at the end of it.
  | 'request_reversal_details' | 'submit_reversal' | 'confirm_reversal_details' | 'ack_reversal' | 'raise_dispute'
  // The buyer answering whether a returned extra payment reached them.
  | 'ack_credit_refund'
  // The seller closing a delivered order that was never paid in full.
  | 'close';

/**
 * Buyer protection costs a flat amount Figmark sets, whatever the order is
 * worth - never more than the order itself.
 */
export function protectionFeeMinor(totalMinor: number, flatFeeMinor: number): number {
  return Math.max(0, Math.min(flatFeeMinor, totalMinor));
}

/** How the viewer relates to an order. Nobody else may see one at all. */
export type OrderSide = 'buyer' | 'seller';

export function sideOf(order: Pick<Order, 'buyerId' | 'sellerId'>, viewerId: string): OrderSide | null {
  if (order.buyerId === viewerId) return 'buyer';
  if (order.sellerId === viewerId) return 'seller';
  return null;
}

/**
 * Whether the buyer has gone past Buy - paid, paid an advance, or booked.
 * Until then the order is the buyer's checkout and nobody else's business.
 */
export function isPlaced(order: Pick<Order, 'placedAt'>): boolean {
  return order.placedAt !== null;
}

/**
 * The auto-release deadline is due and nothing is contesting it.
 *
 * Evaluated when an order is read rather than by a timer, because a deadline
 * that only exists inside a scheduler is a deadline that silently stops working
 * when the scheduler does. Reading an order is the moment its state matters, so
 * that is where the clock is checked.
 */
export function autoReleaseDue(order: Pick<Order, 'hold'>, now = new Date()): boolean {
  const { hold } = order;
  if (hold.state !== 'held' || !hold.autoReleaseAt) return false;
  return new Date(hold.autoReleaseAt).getTime() <= now.getTime();
}

/**
 * What this viewer may do to this order right now.
 *
 * Order matters to nobody but the reader: these are independent permissions,
 * not a sequence. An empty list means the order is waiting on the other party,
 * on the courier, or on nothing at all.
 */
export function actionsFor(
  order: Pick<
    Order,
    'buyerId' | 'sellerId' | 'status' | 'paymentStatus' | 'hold' | 'completedAt' | 'protection'
  > & Partial<Pick<Order, 'credits' | 'accepted' | 'paymentClaim' | 'reversal' | 'bookingOnly' | 'payments' | 'detailsCheck' | 'placedAt' | 'receivedAt'
    | 'unitPriceMinor' | 'quantity' | 'addOns' | 'closure'>>,
  viewerId: string,
  reviewed = false,
): OrderAction[] {
  const side = sideOf(order, viewerId);
  if (!side) return [];
  // A checkout the buyer has not gone ahead with is not the seller's yet.
  if (side === 'seller' && order.placedAt === null) return [];

  const actions: OrderAction[] = [];

  // Only the buyer pays, and only while nothing has been paid. A booking is
  // a promise, not a payment - it asks for money only once the seller has
  // said yes, per the tagline on the Book option itself.
  const mayPayNow = !order.bookingOnly || order.accepted === true;
  // An accepted booking the seller sent out on trust is still owed: its buyer
  // can pay once it is on its way or has arrived, too.
  const payableStatus = order.status === 'pending_payment'
    || (order.placedAt != null && (order.status === 'shipped' || order.status === 'delivered'));
  // A seller who closed it unpaid has stopped asking for the money.
  const closed = Boolean(order.closure);
  if (side === 'buyer' && mayPayNow && !closed && order.paymentStatus === 'unpaid' && payableStatus) {
    actions.push('pay');
  }

  // A claimed payment is waiting on the seller, and on nobody else. The buyer
  // has done everything they can do and gets no button; the seller gets the
  // only one that matters, because whether the money arrived is a fact only
  // their own bank can tell them.
  if (side === 'seller' && order.paymentStatus === 'claimed') actions.push('settle_claim');

  // An advance leaves a balance, and the buyer pays it down in as many goes as
  // they like - always by the method they started with.
  const live = order.status !== 'cancelled' && order.status !== 'refunded' && order.status !== 'rejected';
  if (side === 'buyer' && live && !closed && order.paymentStatus === 'partially_paid') actions.push('pay_more');

  // Money paid over the balance is the buyer's, and only the seller holds it.
  if (side === 'seller' && order.credits?.some((credit) => credit.status === 'open' || credit.status === 'held')) {
    actions.push('refund_credit');
  }
  if (side === 'buyer' && order.credits?.some((credit) => credit.status === 'refund_pending')) {
    actions.push('ack_credit_refund');
  }

  // A brand new order or booking is waiting on the seller to say yes before
  // anything else happens to it - nobody has paid, nobody has claimed to, and
  // the seller has not yet said either way.
  //
  // Credit the seller kept for this buyer is not the buyer paying: it is the
  // seller's own money moving between two of their orders. A booking placed
  // before bookings stopped spending it (see placeOrder) carries a credit
  // payment and so reads as part-paid, and must still be accepted or rejected.
  const payments = order.payments ?? [];
  const onlyKeptCredit = payments.length > 0 && payments.every((payment) => payment.kind === 'credit');
  const fresh = order.status === 'pending_payment'
    && (order.paymentStatus === 'unpaid' || (onlyKeptCredit && order.paymentStatus !== 'claimed'))
    && !order.accepted && !order.paymentClaim;
  if (side === 'seller' && fresh) actions.push('accept');

  // The seller cannot serve it. Every order on this marketplace is a promise
  // made before anything moves - the stock may be gone, the supplier may have
  // pulled the line, the lot may not go - so the seller needs a way to say so
  // that is not silence. Only before it is accepted, and never once money is
  // held: after that it is `cancel`, a different button with a different
  // ending, because the buyer was already told yes.
  if (side === 'seller' && fresh && order.hold.state !== 'held') actions.push('reject');

  // Once accepted or placed, the same X button means something else: the
  // order is being called off after the buyer was told it would happen.
  const acceptedOrPlaced =
    (order.status === 'pending_payment' && order.accepted === true)
    || order.status === 'confirmed' || order.status === 'in_fulfilment' || order.status === 'shipped';
  if (side === 'seller' && acceptedOrPlaced) actions.push('cancel');

  // The reversal of a paid, cancelled order - one step at a time, and only
  // for the two people it concerns.
  if (order.status === 'payment_reversal_pending' && side === 'seller') actions.push('submit_reversal');

  // Where the buyer's money goes back to. A seller about to refund anything -
  // a reversal, an overpayment, a refund of their own - may ask the buyer to
  // add or check those details, and the buyer answers by confirming or saving
  // them.
  const owesMoneyBack = order.status === 'payment_reversal_pending'
    || (order.credits ?? []).some((credit) => credit.status === 'open' || credit.status === 'held')
    || (order.payments ?? []).some((payment) => payment.kind !== 'refund');
  if (side === 'seller' && owesMoneyBack) actions.push('request_reversal_details');
  const asked = Boolean(order.detailsCheck?.requestedAt && !order.detailsCheck.confirmedAt);
  if (side === 'buyer' && (order.status === 'payment_reversal_pending' || asked)) actions.push('confirm_reversal_details');
  if (order.status === 'cancelled_reversed' && side === 'buyer' && order.reversal
    && order.reversal.buyerResponse === null) {
    actions.push('ack_reversal');
  }
  if (order.status === 'cancelled_reversed' && side === 'buyer' && order.reversal?.buyerResponse === 'not_received'
    && !order.reversal.disputeRaisedAt) {
    actions.push('raise_dispute');
  }

  // Confirming delivery is the buyer's alone: it is the one fact in the whole
  // pipeline that only they can know. The seller ticking "dispatched" is not
  // the same claim, which is why it does not release the money. Unprotected
  // orders confirm too — there is simply no money to let go of.
  //
  //
  // The same step for every order once it is on its way or marked delivered,
  // however it was paid - the delivery flow does not change with the payment.
  // What changes is what the confirmation also does: under protection it
  // releases the held money (so the order has to be paid in full, which is
  // what is held); paid directly the money is already with the seller, so it
  // only closes the delivery, and a balance still owed does not block it.
  const onItsWayOrDelivered = order.status === 'shipped' || order.status === 'delivered';
  const confirmable = onItsWayOrDelivered && !order.receivedAt
    && (order.hold.state === 'held' ? order.paymentStatus === 'paid' : order.hold.state === 'none');
  if (side === 'buyer' && confirmable) actions.push('confirm');

  // Disputing needs something to dispute over. Without protection the money
  // went straight to the seller and there is nothing for the company to hold,
  // which is exactly what declining protection means — so this is the one place
  // the choice made at checkout actually bites.
  const protectedAndHeld = order.protection != null && order.hold.state === 'held';
  const disputable = side === 'buyer'
    ? protectedAndHeld
    : protectedAndHeld && (order.status === 'shipped' || order.status === 'delivered');
  if (disputable) actions.push('dispute');

  // A delivered order that is still owed money is not finished: the seller
  // may close it, saying why, and until one or the other it stays open.
  const open = isOpenUnpaid(order);
  if (side === 'seller' && open) actions.push('close');

  // A review is earned by a completed transaction, never by an opinion - and
  // a transaction is not complete while it is still owed for.
  if (order.completedAt && !open && !reviewed) actions.push('review');

  return actions;
}

/**
 * Money still owed on this order, in paise. Zero once paid in full, and for
 * any order whose figures were not read (nothing to say it is owed).
 */
export function owedMinor(
  order: Pick<Order, 'paymentStatus'> & Partial<Pick<Order, 'unitPriceMinor' | 'quantity' | 'addOns' | 'payments' | 'credits'>>,
): number {
  if (order.paymentStatus === 'paid' || order.unitPriceMinor === undefined || order.quantity === undefined) return 0;
  return orderMoney({
    unitPriceMinor: order.unitPriceMinor, quantity: order.quantity, addOns: order.addOns,
    paymentStatus: order.paymentStatus, payments: order.payments ?? [], credits: order.credits ?? [],
  }).outstandingMinor;
}

/**
 * Delivered (or received) but not yet paid in full, and not closed by the
 * seller: the order is still open. Paying the rest closes it; so does the
 * seller closing it with a reason.
 */
export function isOpenUnpaid(
  order: Pick<Order, 'status' | 'paymentStatus'>
    & Partial<Pick<Order, 'unitPriceMinor' | 'quantity' | 'addOns' | 'payments' | 'credits' | 'closure' | 'receivedAt'>>,
): boolean {
  if (order.closure) return false;
  if (order.status !== 'delivered' && !order.receivedAt) return false;
  if (isStopped(order.status)) return false;
  return owedMinor(order) > 0;
}

/** A review is revealed once both sides have written, or the window has passed. */
export function reviewRevealed(
  review: Pick<Review, 'revealed' | 'revealAt'>,
  counterpartWrote: boolean,
  now = new Date(),
): boolean {
  if (review.revealed) return true;
  if (counterpartWrote) return true;
  return new Date(review.revealAt).getTime() <= now.getTime();
}

/**
 * A trust score out of 100 from revealed reviews.
 *
 * Ratings are 1-5 and the score is a percentage, so the mean scales by twenty.
 * Null when there is nothing to compute from, which the caller reads as "leave
 * what is there" rather than "zero" — an unrated account is not a bad one.
 */
export function scoreFrom(ratings: readonly number[]): number | null {
  if (ratings.length === 0) return null;
  const mean = ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length;
  return Math.round(mean * 20);
}

/** ISO timestamp `days` from `from`. */
export function daysFrom(days: number, from = new Date()): string {
  return new Date(from.getTime() + days * 86_400_000).toISOString();
}

/**
 * An order that came to nothing before it shipped - called off, either way.
 *
 * `rejected` split off `cancelled` so the two could be told apart on screen,
 * but everywhere that used to read "cancelled" to mean "does not count" -
 * stock, revenue, active-order counts - both belong in that same bucket.
 */
export function isCancelledLike(status: OrderStatus): boolean {
  return status === 'cancelled' || status === 'rejected';
}

/**
 * An order that has left the road for good: called off, refunded, reversed or
 * argued over. Nothing that moves items along a route - a lot step, an item
 * step, a delivered tick - may touch one of these, and above all none of them
 * may be turned into `delivered`, which is what puts a purchase in a buyer's
 * collection and counts toward their record.
 */
export function isStopped(status: OrderStatus): boolean {
  return isCancelledLike(status)
    || status === 'refunded'
    || status === 'payment_reversal_pending'
    || status === 'cancelled_reversed'
    || status === 'dispute_raised';
}

/**
 * A booking the seller has not yet said yes to.
 *
 * It is a promise, not a sale: nothing may ship it or mark it delivered until
 * the seller accepts it. Otherwise it walks past the one place Accept and
 * Reject are offered, and a buyer who was never told yes ends up with a
 * delivered order they may not even have paid for.
 */
export function awaitingAcceptance(order: Pick<Order, 'status'> & Partial<Pick<Order, 'bookingOnly' | 'accepted'>>): boolean {
  return order.bookingOnly === true && order.accepted !== true && !isStopped(order.status);
}

export const NOT_ACCEPTED_MESSAGE = 'Accept this booking before you dispatch or deliver it.';

/**
 * The status an order takes when its lot (or the seller) moves it along the
 * route short of delivery.
 *
 * Only an order that is already being worked becomes `in_fulfilment`. One the
 * buyer still has to pay for keeps `pending_payment` (so the Pay button does
 * not vanish), and one already on its way keeps `shipped` (so "It arrived"
 * does not vanish either).
 */
export function travellingStatus(status: OrderStatus): OrderStatus {
  return status === 'confirmed' || status === 'in_fulfilment' ? 'in_fulfilment' : status;
}

/**
 * Placed, but nothing has happened that two people could disagree about: no
 * money paid or claimed, and nothing sent. A booking still waiting on the
 * seller, or an order they declined before anyone paid, is one of these -
 * raising a paid dispute over it would charge the fee for nothing.
 */
export function nothingAtStake(
  order: Pick<Order, 'status' | 'paymentStatus'> & Partial<Pick<Order, 'payments' | 'paymentClaim' | 'checkpoints'>>,
): boolean {
  const early = order.status === 'pending_payment' || order.status === 'rejected' || order.status === 'cancelled';
  return early && order.paymentStatus === 'unpaid' && (order.payments ?? []).length === 0
    && !order.paymentClaim && !order.checkpoints?.dispatched;
}

/** One rejection the viewer could dispute, and what to call it. */
export interface DisputeSubject {
  subject: string;
  kind: Exclude<DisputeTopic, 'held_payment' | 'general'>;
  amountMinor: number;
  label: string;
}

/**
 * Every "I paid, they say it never came" on this order that the viewer - the
 * side that paid - could raise a dispute about, and has not yet.
 *
 * The buyer, when the seller denied a payment they claimed. The seller, when
 * the buyer said a refund or a payment reversal they sent did not arrive.
 * Keyed by what was rejected, so each rejection can be disputed once, and a
 * fresh claim that is then denied again is a fresh thing to dispute.
 */
export function disputeSubjects(
  order: Pick<Order, 'buyerId' | 'sellerId' | 'unitPriceMinor' | 'quantity'>
    & Partial<Pick<Order, 'paymentClaim' | 'credits' | 'reversal' | 'disputeLinks' | 'addOns'>>,
  viewerId: string,
): DisputeSubject[] {
  const side = sideOf(order, viewerId);
  if (!side) return [];
  const out: DisputeSubject[] = [];

  const claim = order.paymentClaim;
  if (side === 'buyer' && claim?.decision === 'denied') {
    const amount = claim.amountMinor ?? orderTotalMinor(order);
    out.push({
      subject: `claim:${claim.claimedAt}`, kind: 'payment_rejected', amountMinor: amount,
      label: `The seller says your payment of ${rupees(amount)} did not arrive`,
    });
  }
  if (side === 'seller') {
    // A reversal is mirrored onto the Refunds history as a refund entry, so
    // the two are one matter: it is offered once, as the reversal. And once
    // the buyer has disputed that reversal there is nothing left for the
    // seller to raise - the dispute already open is the place to answer it.
    const reversal = order.reversal;
    const reversalDisputed = Boolean(reversal?.disputeRaisedAt);
    for (const credit of order.credits ?? []) {
      if (credit.origin === 'cancelled' && reversal) continue;
      for (const entry of credit.refundLog ?? []) {
        if (entry.status !== 'not_received') continue;
        out.push({
          subject: `refund:${entry.id}`, kind: 'refund_rejected', amountMinor: entry.amountMinor,
          label: `The buyer says the ${rupees(entry.amountMinor)} you refunded did not arrive`,
        });
      }
    }
    if (reversal?.buyerResponse === 'not_received' && reversal.reversedAt && !reversalDisputed) {
      out.push({
        subject: `reversal:${reversal.reversedAt}`, kind: 'reversal_rejected', amountMinor: reversal.amountMinor,
        label: `The buyer says the ${rupees(reversal.amountMinor)} reversal did not arrive`,
      });
    }
  }

  const raised = new Set((order.disputeLinks ?? []).map((dispute) => dispute.subject));
  return out.filter((entry) => !raised.has(entry.subject));
}

/**
 * How long after an order completes the app keeps asking both sides to review
 * it. A review written while the trade is fresh is worth the most, and a
 * reminder that never ends is a nag - so it asks for a week and then lets go.
 */
export const REVIEW_PROMPT_DAYS = 7;
