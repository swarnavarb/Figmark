import type { OrderStatus } from './enums.js';
import type { DisputeTopic, Order, Review } from './models.js';
import { onlyCreditPaid, orderMoney, rupees } from './payments.js';
import { orderTotalMinor, shippingNotYetDueMinor } from './service-stores.js';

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

/** Days each "Not received yet" adds to the time an order stays open for the buyer's word. */
export const NOT_RECEIVED_EXTRA_DAYS = 5;
/** How many times the buyer can push the close back that way: after that, a dispute is how to go on. */
export const NOT_RECEIVED_MAX = 2;
/**
 * Days after dispatch before the buyer is asked, again and again, whether it
 * arrived: by notification every day and by the "Did it arrive?" popup.
 * Orders and parcels alike.
 */
export const CONFIRM_PROMPT_AFTER_DAYS = 3;

const DAY_MS = 86_400_000;

/** Whole days since a moment, never below nothing. */
export function daysSince(at: string, now = Date.now()): number {
  return Math.max(0, Math.floor((now - Date.parse(at)) / DAY_MS));
}

/**
 * When an order waiting on the buyer's word closes on its own, or null when
 * nothing is counting down. Held money: when the hold releases. Nothing held:
 * the auto-release window after the seller marked it delivered, plus the days
 * the buyer's "Not received yet" added.
 */
export function closesAt(
  order: Pick<Order, 'hold' | 'status'> & Partial<Pick<Order, 'receivedAt' | 'trustCountedAt' | 'checkpoints' | 'completedAt' | 'closeExtraDays'>>,
  days: number,
): string | null {
  if (order.receivedAt) return null;
  if (order.hold.state === 'held') return order.hold.autoReleaseAt ?? null;
  // The clock starts at dispatch, as a held payment's does: the seller's "Delivered" does not move it.
  if ((order.status !== 'shipped' && order.status !== 'delivered') || !awaitingBuyerConfirm(order)) return null;
  const sent = order.checkpoints?.dispatched ?? order.checkpoints?.delivered ?? order.completedAt;
  if (!sent) return null;
  return new Date(Date.parse(sent) + (days + (order.closeExtraDays ?? 0)) * DAY_MS).toISOString();
}

/** Whole days left before `closesAt`, at least one while it has not passed. */
export function daysLeft(at: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((Date.parse(at) - now) / DAY_MS));
}


export type OrderAction =
  | 'pay' | 'settle_claim' | 'confirm' | 'dispute' | 'review' | 'reject' | 'pay_more' | 'refund_credit'
  // Calling an order off once it is under way.
  | 'cancel'
  // The reversal of a paid, cancelled order, and the dispute at the end of it.
  | 'request_reversal_details' | 'submit_reversal' | 'confirm_reversal_details' | 'ack_reversal' | 'raise_dispute'
  // The buyer answering whether a returned extra payment reached them.
  | 'ack_credit_refund'
  // The seller closing a delivered order that was never paid in full.
  | 'close'
  // The buyer saying the parcel has not reached them yet: the auto-close waits longer and the seller is told.
  | 'not_received';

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
 * Whether the buyer has gone past Buy - paid, or paid an advance.
 * Until then the order is the buyer's checkout and nobody else's business.
 */
export function isPlaced(order: Pick<Order, 'placedAt'>): boolean {
  return order.placedAt !== null;
}

/**
 * The buyer says they paid and the seller has not yet said whether the money
 * arrived. The order holds its stock - so the item is not sold twice - but it
 * is not a sale yet: nothing anybody's standing is built from (sales counts,
 * takings, honours, trust) may count it until the seller confirms.
 */
export function awaitingPaymentCheck(
  order: Pick<Order, 'status' | 'paymentStatus'> & Partial<Pick<Order, 'accepted' | 'paymentClaim' | 'payments'>>,
): boolean {
  if (order.status !== 'pending_payment' || order.accepted === true) return false;
  if (order.paymentStatus === 'claimed') return true;
  // A claim the seller said never arrived, on an order the seller chose to keep
  // waiting on: still holding the item, and still not a sale.
  return claimDeniedUnpaid(order);
}

/**
 * Payments on one order the seller may say never arrived before the item goes
 * back on sale whatever the seller picks: one buyer cannot hold an item with
 * claim after claim.
 */
export const MAX_DENIED_CLAIMS = 3;

/**
 * The buyer said they paid, the seller said the money never came, and nothing
 * has been paid since. The order still holds the item: the seller may put it
 * back on sale, and a second denial does that on its own.
 */
export function claimDeniedUnpaid(
  order: Pick<Order, 'status' | 'paymentStatus'> & Partial<Pick<Order, 'accepted' | 'paymentClaim' | 'payments'>>,
): boolean {
  return order.status === 'pending_payment' && order.accepted !== true && order.paymentStatus === 'unpaid'
    && order.paymentClaim?.decision === 'denied' && (order.payments ?? []).length === 0;
}

/**
 * A placed order that counts as a sale (for the shop) and a purchase (for the
 * buyer): not called off, and not just an unchecked "I paid".
 */
export function countsAsSale(
  order: Pick<Order, 'placedAt' | 'status' | 'paymentStatus'> & Partial<Pick<Order, 'accepted' | 'paymentClaim' | 'payments'>>,
): boolean {
  return isPlaced(order) && !isCancelledLike(order.status) && !awaitingPaymentCheck(order);
}

/** The units an order holds on its listing: its pieces, or its quantity. */
export const unitsOf = (order: Pick<Order, 'quantity'> & Partial<Pick<Order, 'pieces'>>): number =>
  order.pieces?.length || order.quantity;

/**
 * The things an order puts in a box, as a person counting them would: pieces
 * picked from one photo are each an item, and a lot sold all together is
 * every item in it. Not stock units - a bundle takes one off the shelf.
 */
export const itemsIn = (order: Pick<Order, 'quantity'> & Partial<Pick<Order, 'pieces' | 'feeUnits'>>): number =>
  order.pieces?.length
    ? order.pieces.length * order.quantity
    : Math.max(1, order.feeUnits ?? 1) * order.quantity;

/**
 * The listings whose stock is held, at least in part, by an "I paid" the shop
 * has not confirmed, with how many units: reserved, not sold. A listing out of
 * stock only because of these is not sold out - it comes back if the money
 * never came - and earns no honour for selling out.
 */
export function unitsAwaitingCheck(
  orders: readonly (Pick<Order, 'listingId' | 'status' | 'paymentStatus' | 'quantity'> & Partial<Pick<Order, 'accepted' | 'paymentClaim' | 'payments' | 'pieces'>>)[],
): Map<string, number> {
  const held = new Map<string, number>();
  for (const order of orders) {
    if (awaitingPaymentCheck(order)) held.set(order.listingId, (held.get(order.listingId) ?? 0) + unitsOf(order));
  }
  return held;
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
  > & Partial<Pick<Order, 'credits' | 'accepted' | 'paymentClaim' | 'reversal' | 'payments' | 'detailsCheck' | 'placedAt' | 'receivedAt' | 'createdAt'
    | 'unitPriceMinor' | 'quantity' | 'addOns' | 'closure' | 'checkpoints' | 'trustCountedAt' | 'notReceived' | 'managerClosure'>>,
  viewerId: string,
  reviewed = false,
): OrderAction[] {
  const side = sideOf(order, viewerId);
  if (!side) return [];
  // Closed by the community manager on its dispute: nothing left to do here
  // unless the dispute is escalated, which reopens it.
  if (order.managerClosure) return [];
  // A checkout the buyer has not gone ahead with is not the seller's yet.
  if (side === 'seller' && order.placedAt === null) return [];

  const actions: OrderAction[] = [];

  // Only the buyer pays, and only while nothing has been paid. An order the
  // seller went ahead with on trust is still owed: its buyer can pay at any
  // point until it is called off, sent or not.
  const payableStatus = order.status === 'pending_payment' || (order.placedAt != null && !isStopped(order.status));
  // A seller who closed it unpaid has stopped asking for the money.
  const closed = Boolean(order.closure);
  if (side === 'buyer' && !closed && order.paymentStatus === 'unpaid' && payableStatus) {
    actions.push('pay');
  }

  // A claimed payment is waiting on the seller, and on nobody else. The buyer
  // has done everything they can do and gets no button; the seller gets the
  // only one that matters, because whether the money arrived is a fact only
  // their own bank can tell them.
  if (side === 'seller' && order.paymentStatus === 'claimed') actions.push('settle_claim');

  // An advance leaves a balance, and the buyer pays it down in as many goes as
  // they like - always by the method they started with.
  // Not on one called off: what was paid on it is on its way back.
  const live = !isStopped(order.status);
  if (side === 'buyer' && live && !closed && order.paymentStatus === 'partially_paid') actions.push('pay_more');

  // Money paid over the balance is the buyer's, and only the seller holds it.
  if (side === 'seller' && order.credits?.some((credit) => credit.status === 'open' || credit.status === 'held')) {
    actions.push('refund_credit');
  }
  if (side === 'buyer' && order.credits?.some((credit) => credit.status === 'refund_pending')) {
    actions.push('ack_credit_refund');
  }

  // An order placed with nothing paid and nothing claimed - only ever left
  // over from before checkout always asked for the money - may be declined
  // by the seller, so it never sits in their list for good.
  const payments = order.payments ?? [];
  const unanswered = order.placedAt != null && order.status === 'pending_payment'
    // Credit the seller already held is not the buyer paying: it goes back to them.
    && (order.paymentStatus === 'unpaid' || order.paymentStatus === 'partially_paid') && onlyCreditPaid({ payments }) && !order.accepted
    // A claim the seller already said never arrived does not tie their hands:
    // they may put the item back on sale rather than wait on it for ever.
    && (!order.paymentClaim || order.paymentClaim.decision === 'denied');
  if (side === 'seller' && unanswered && order.hold.state !== 'held') actions.push('reject');

  // Once under way, the X button calls the order off after the buyer was
  // told it would happen - but only while the parcel is still with the seller.
  // Once it is dispatched the buyer may already be holding it: calling it off
  // (and reversing the payment) from one side would leave the parcel and the
  // money going opposite ways. A parcel that never arrives is a dispute.
  const acceptedOrPlaced =
    (order.status === 'pending_payment' && order.accepted === true)
    || order.status === 'confirmed' || order.status === 'in_fulfilment';
  if (side === 'seller' && acceptedOrPlaced && !isDispatched(order)) actions.push('cancel');

  // The reversal of a paid, cancelled order - one step at a time, and only
  // for the two people it concerns.
  // A payment still to be answered comes first: if it arrived, it is owed back as well.
  if (order.status === 'payment_reversal_pending' && side === 'seller' && order.paymentStatus !== 'claimed') actions.push('submit_reversal');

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

  // Not there yet: the buyer says so, the seller hears how long it has been,
  // and the order waits longer before it closes on its own - a few times,
  // then a dispute is the way to go on.
  const waitingOnBuyer = order.hold.state === 'held' || awaitingBuyerConfirm(order);
  if (side === 'buyer' && onItsWayOrDelivered && !order.receivedAt && waitingOnBuyer
    && (order.notReceived?.length ?? 0) < NOT_RECEIVED_MAX) {
    actions.push('not_received');
  }

  // Disputing needs something to dispute over. Without protection the money
  // went straight to the seller and there is nothing for the company to hold,
  // which is exactly what declining protection means — so this is the one place
  // the choice made at checkout actually bites.
  const protectedAndHeld = order.protection != null && order.hold.state === 'held';
  const disputable = side === 'buyer'
    ? protectedAndHeld && disputeOpensAt(order) === null
    : protectedAndHeld && (order.status === 'shipped' || order.status === 'delivered');
  if (disputable) actions.push('dispute');

  // A delivered order that is still owed money is not finished: the seller
  // may close it, saying why, and until one or the other it stays open.
  const open = isOpenUnpaid(order);
  // Not while a payment waits on their answer: closing would write off money that may be there.
  if (side === 'seller' && open && order.paymentStatus !== 'claimed') actions.push('close');

  // A review is earned by a completed transaction, never by an opinion - and
  // a transaction is not complete while it is still owed for, nor while the
  // only word that it arrived is the seller's own.
  if (order.completedAt && !open && !reviewed && !awaitingBuyerConfirm(order)) actions.push('review');

  return actions;
}

/**
 * Marked delivered with no money held, and nobody but the seller has said so
 * yet. The parcel may well be there, but the order is not closed: the buyer's
 * "I received it" closes it, or the auto-release window passing with no word
 * from them. Until then it counts toward nobody's record and opens no reviews -
 * otherwise a seller could finish an order, and earn standing from it, alone.
 */
export function awaitingBuyerConfirm(
  order: Pick<Order, 'hold'> & Partial<Pick<Order, 'receivedAt' | 'trustCountedAt' | 'managerClosure'>>,
): boolean {
  return order.hold.state === 'none' && !order.receivedAt && !order.trustCountedAt && !order.managerClosure;
}

/**
 * The buyer's side of the delivery is settled: they said it arrived, the
 * window closed with no word from them, or the held money was released or
 * refunded. Until then an order the seller marked delivered is not finished -
 * not on the seller's Completed list, and its lot is not a completed lot.
 */
export function buyerSettled(
  order: Pick<Order, 'hold'> & Partial<Pick<Order, 'receivedAt' | 'trustCountedAt' | 'managerClosure'>>,
): boolean {
  // Closed by the community manager: their decision stands until escalated.
  return Boolean(order.managerClosure) || Boolean(order.receivedAt) || Boolean(order.trustCountedAt)
    || order.hold.state === 'released' || order.hold.state === 'refunded';
}

/** The seller has sent it: marked dispatched, or the order is on its way or arrived. */
export function isDispatched(order: Pick<Order, 'status'> & Partial<Pick<Order, 'checkpoints'>>): boolean {
  return order.status === 'shipped' || order.status === 'delivered'
    || Boolean(order.checkpoints?.dispatched) || Boolean(order.checkpoints?.delivered);
}

/**
 * Money still owed on this order, in paise. Zero once paid in full, and for
 * any order whose figures were not read (nothing to say it is owed).
 */
export function owedMinor(
  order: Pick<Order, 'paymentStatus'> & Partial<Pick<Order, 'unitPriceMinor' | 'quantity' | 'addOns' | 'payments' | 'credits'
    | 'shippingMinor' | 'shippingLater' | 'shippingDueAt' | 'offerDiscountMinor' | 'loyaltyOffMinor'>>,
): number {
  if (order.paymentStatus === 'paid' || order.unitPriceMinor === undefined || order.quantity === undefined) return 0;
  return orderMoney({
    unitPriceMinor: order.unitPriceMinor, quantity: order.quantity, addOns: order.addOns,
    shippingMinor: order.shippingMinor, shippingLater: order.shippingLater, shippingDueAt: order.shippingDueAt,
    offerDiscountMinor: order.offerDiscountMinor, loyaltyOffMinor: order.loyaltyOffMinor,
    paymentStatus: order.paymentStatus, payments: order.payments ?? [], credits: order.credits ?? [],
  }).outstandingMinor;
}

/** Shipping still to be asked for on an order that is going ahead. */
export function shippingToComeMinor(
  order: Pick<Order, 'status'> & Partial<Pick<Order, 'shippingMinor' | 'shippingLater' | 'shippingDueAt' | 'closure'>>,
): number {
  return isStopped(order.status) || order.closure ? 0 : shippingNotYetDueMinor(order);
}

/** What is owed, when shipping is all of it: the goods are paid for and only sending them is left to pay. */
export function shippingOwedMinor(
  order: Parameters<typeof orderMoney>[0] & Partial<Pick<Order, 'shippingMinor' | 'shippingLater' | 'shippingDueAt'>>,
): number {
  if (!order.shippingLater || !order.shippingDueAt) return 0;
  const { paidMinor, outstandingMinor } = orderMoney(order);
  return paidMinor > 0 && outstandingMinor <= (order.shippingMinor ?? 0) ? outstandingMinor : 0;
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

/**
 * Whether a review can be read. A review shows the moment it is written - no
 * side waits on the other, including reviews written under the old blind rule
 * (`revealed: false`). Only a dispute hold hides one.
 */
export function reviewRevealed(
  review: Partial<Pick<Review, 'revealed' | 'revealAt' | 'heldFor'>>,
  _counterpartWrote = false,
  _now = new Date(),
): boolean {
  // Under dispute: hidden from everybody until the matter is sorted.
  return !review.heldFor;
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
 * Whether an order may be put in a lot, or moved to another one. Not a basket
 * nobody has paid for or booked, not one that has arrived, and not one called
 * off: filing any of those would set a finished order going again and take
 * away the buttons that get somebody their money back.
 */
export function canJoinLot(order: Pick<Order, 'status' | 'placedAt'>): boolean {
  return isPlaced(order) && order.status !== 'delivered' && !isStopped(order.status);
}

/** The status it takes there: being worked, unless it is already on its way, which it stays. */
export function filedStatus(status: OrderStatus): OrderStatus {
  return status === 'shipped' ? status : 'in_fulfilment';
}

/**
 * Where an order goes back to when the seller takes back "dispatched" or
 * "delivered": on its way with its lot, confirmed, or - sent on trust before
 * anything was paid - still waiting for the money, as it was.
 */
export function statusBeforeSent(
  order: Pick<Order, 'paymentStatus' | 'payments'> & Partial<Pick<Order, 'accepted'>>, travelling: boolean,
): OrderStatus {
  const neverPaid = order.accepted !== true && (order.paymentStatus === 'unpaid' || order.paymentStatus === 'claimed') && onlyCreditPaid(order);
  return neverPaid ? 'pending_payment' : travelling ? 'in_fulfilment' : 'confirmed';
}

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
 * money paid or claimed, and nothing sent. An order the seller declined
 * before anyone paid is one of these -
 * raising a paid dispute over it would charge the fee for nothing.
 */
export function nothingAtStake(
  order: Pick<Order, 'status' | 'paymentStatus'> & Partial<Pick<Order, 'payments' | 'paymentClaim' | 'checkpoints'>>,
): boolean {
  const early = order.status === 'pending_payment' || order.status === 'rejected' || order.status === 'cancelled';
  return early && order.paymentStatus === 'unpaid' && (order.payments ?? []).length === 0
    && !order.paymentClaim && !order.checkpoints?.dispatched;
}

/**
 * Days the seller has, once money is sent, to accept, ship or answer before
 * a dispute can be raised about the order as a whole. A dispute the moment
 * after paying asks a manager to judge a seller who has not yet had a chance
 * to do anything.
 */
export const SELLER_ACT_DAYS = 3;

/**
 * When a dispute about the order as a whole may first be raised, or null when
 * it may be raised now (or the wait does not apply).
 *
 * The wait covers a paid order still with the seller: not yet dispatched and
 * not called off. It runs from the latest money the buyer sent (a recorded
 * payment or an "I paid"), or from placing it. A payment the seller said never
 * arrived ends the wait: the seller has answered, and that is disputable.
 */
export function disputeOpensAt(
  order: Pick<Order, 'status'> & Partial<Pick<Order, 'payments' | 'paymentClaim' | 'placedAt' | 'checkpoints' | 'createdAt'>>,
  now = new Date(),
): string | null {
  const early = order.status === 'pending_payment' || order.status === 'confirmed' || order.status === 'in_fulfilment';
  if (!early || order.checkpoints?.dispatched) return null;
  if (order.paymentClaim?.decision === 'denied') return null;
  const times = [
    ...(order.payments ?? []).filter((entry) => entry.kind !== 'refund').map((entry) => entry.at),
    order.paymentClaim?.claimedAt,
    order.placedAt ?? order.createdAt,
  ].filter((at): at is string => Boolean(at)).map((at) => new Date(at).getTime()).filter(Number.isFinite);
  if (times.length === 0) return null;
  const opens = Math.max(...times) + SELLER_ACT_DAYS * 86_400_000;
  return opens > now.getTime() ? new Date(opens).toISOString() : null;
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

/**
 * The pending-reviews popup keeps asking until it is rated - but not for ever:
 * after this many days a trade drops off the list.
 */
export const REVIEW_ASK_DAYS = 30;
/** How often the pending-reviews popup comes back while something is still unrated. */
export const REVIEW_ASK_EVERY_HOURS = 4;
