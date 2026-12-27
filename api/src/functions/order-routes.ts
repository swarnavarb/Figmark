import { studioRefundsFor } from '../studio-refunds.js';
import { indiaDate } from '../../../shared/india-time.js';
import { tipReviewer } from '../habits.js';
import { releasePieces } from '../../../shared/pieces.js';
import { reviewTextProblem, cleanReviewText } from '../../../shared/review-text.js';
import { sellerRefusal } from '../../../shared/shop-status.js';
import { createHash, randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { REVIEW_DIRECTIONS, type DisputeReason } from '../../../shared/enums.js';
import { threadIdFor } from '../../../shared/handles.js';
import { keptVoice, orderVoice } from '../voices.js';
import {
  REVIEW_PHOTO_MAX,
  type CreditRecord, type Dispute, type DisputeTopic, type Message, type MessageParty, type Order, type PaymentClaim, type PaymentRecord,
  type Review, type SellerPaymentDetails, type User,
} from '../../../shared/models.js';
import {
  PAYMENT_KIND_LABELS, advanceDueMinor, allocatePayment, hasAdvance, hasPaymentDetails, creditIsLive, creditLeft, methodOf, onlyCreditPaid, orderMoney, reversalCredit, rupees,
} from '../../../shared/payments.js';
import { orderTotalMinor } from '../../../shared/service-stores.js';
import { applyLoyaltyOff, checkoutLoyalty } from '../loyalty.js';
import { directRefusal, noteSellerCancel } from '../cancel-watch.js';
import { creditStoreId, directPaused } from '../../../shared/billing.js';
import { cancellationImpact, prepaySavingMinor, repriceBasket } from '../offers.js';
import { CREDIT_OFFER_MAX_TIMES, choiceLink, choiceMessage, isOfferChoice, orderMessage, settlePriceChange } from '../offer-refund.js';
import type { StoreCredit } from '../../../shared/play.js';

import { personRef, sellerRef } from '../../../shared/parties.js';
import {
  actionsFor,
  protectionFeeMinor,

  disputeSubjects,
  REVIEW_ASK_DAYS,
  NOT_RECEIVED_EXTRA_DAYS,
  NOT_RECEIVED_MAX,
  closesAt,
  CONFIRM_PROMPT_AFTER_DAYS,
  daysSince,
  isOpenUnpaid,
  awaitingBuyerConfirm,
  isPlaced,
  isStopped,
  nothingAtStake,
  disputeOpensAt,
  owedMinor,
  scoreFrom,
  sideOf,
} from '../../../shared/orders.js';
import { asBuyerSees } from '../../../shared/fulfilment.js';
import { DISPUTE_SUBJECT_LABELS, DISPUTE_TOPIC_LABELS, currentRound, reasonsFor } from '../../../shared/disputes.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { confirmReceived, openDisputeOn, settleDue } from '../delivery.js';
import { compressPhotoAsync } from '../storage/compress.js';
import { autoReleaseDays, marketSettings } from '../settings.js';
import { availableManagers, bringUpToDate, feeGst, managerName, pickManager, quoteFee, recordFee, sideName } from '../community.js';
import { actorName, gistOf, stars, toWhom } from '../../../shared/notifications.js';
import { notify, orderNames, storeCrew } from './notify.js';
import { openDisputeRecord } from './dispute-routes.js';
import { defaultAddress } from '../../../shared/shipping.js';
import { NO_ADDRESS, acceptedPlace, heldCreditMinor, holdStock, placeOrder, preOrderBlock, releaseHold, repriceCheckout, takeOffKeptCredit, takeOffStoreCredit, syncSoldCount, unavailableReason } from './placement.js';
import { freedSpots, sellerDecides, slipRefundOpen, preOrderMoneyMoved, reconcilePreOrder, payFromOf } from './preorder.js';
import { releaseWindow } from '../../../shared/preorder.js';
import { error, handler, json } from './http.js';
import { simulatedMoneyRefused } from '../simulated-money.js';
import { addToReversal, callOffOrder } from './call-off.js';
import { giveUpIfBuyerGone } from '../given-up.js';
import { checkBehaviour, settleUnpaidHolds } from '../behaviour-watch.js';
import { ownPhotoName, ownPhotos } from '../storage/index.js';
import { dropPublicCopy, keepInlineProof, keepUploadedProof, orderProof } from '../storage/proofs.js';
import { StaleWriteError } from '../data/concurrency.js';
import { stableId } from '../stable-id.js';
import { changeOrder, changeUser } from '../change.js';
import { claimPhotos } from '../storage/release.js';
import { tooFast } from '../rate-limit.js';
import { workedForWhen } from '../crew.js';
import { badgeIdOf, badgePagePath, milestone } from '../play.js';
import { tellRestocked } from './stock-alert-routes.js';
import { parcelClosesAt, requestActions, type ServiceRequest } from '../../../shared/service-work.js';
import { awbOn } from './service-work-routes.js';
import { MAX_DENIED_CLAIMS, reviewRevealed } from '../../../shared/orders.js';
import { dealMovedOn } from '../../../shared/deals.js';
import { blockedByHold, holdsStock, keepPriceForClaim, soonestHoldEnd } from '../../../shared/stock-holds.js';
import { SALE_MILESTONES, SALE_TIER_NAMES } from '../../../shared/play.js';

/**
 * What happens to an order after it is placed.
 *
 * Until now an order was created `pending_payment` and nothing could ever move
 * it: the buyer's half of the marketplace stopped at "ordered". This is the
 * rest of it — money held, delivery confirmed, money released, both sides rated.
 *
 * The payment itself is simulated. There is no provider wired up, and pretending
 * otherwise would be worse than saying so: `pay` records a hold exactly as a
 * real one would, and every response carries `simulatedPayment` so no screen can
 * quietly imply a card was charged. Swapping in a provider is a change to this
 * one function.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** The order, or the refusal to show it. Nobody but the two parties may look. */
async function ownOrder(
  request: HttpRequest,
  repository: Repo,
  viewerId: string,
): Promise<{ order: Order } | { refusal: ReturnType<typeof error> }> {
  const id = request.params.id;
  if (!id) return { refusal: error(400, 'invalid_request', 'An order id is required.') };

  const order = await repository.getOrder(id);
  if (!order) return { refusal: error(404, 'not_found', 'No such order.') };
  if (!sideOf(order, viewerId)) {
    return { refusal: error(403, 'forbidden', 'That order is not yours.') };
  }
  // Until the buyer pays or books, it is their checkout, not the seller's order.
  if (order.placedAt === null && order.sellerId === viewerId) {
    return { refusal: error(404, 'not_found', 'No such order.') };
  }
  return { order };
}

/** Appends a stage event, so the buyer's timeline records what happened and when. */
function note(order: Order, text: string, by: string): void {
  order.stageHistory = [
    ...order.stageHistory,
    { stage: order.stage, enteredAt: new Date().toISOString(), note: text, recordedBy: by },
  ];
}

/** Records one dated payment on the order and puts it on the buyer's timeline. */
function record(
  order: Order,
  entry: Omit<PaymentRecord, 'id' | 'at' | 'batchId' | 'batchTotalMinor' | 'reference'> &
    Partial<Pick<PaymentRecord, 'batchId' | 'batchTotalMinor' | 'reference'>>,
): void {
  order.payments = [
    ...(order.payments ?? []),
    {
      id: `pay_${randomUUID().slice(0, 12)}`,
      at: new Date().toISOString(),
      batchId: null,
      batchTotalMinor: null,
      reference: null,
      ...entry,
    },
  ];
  const label = entry.kind === 'refund' ? '↩️ Refund processed'
    : entry.kind === 'credit' ? '💰 Extra payment applied' : `💳 ${PAYMENT_KIND_LABELS[entry.kind]} received`;
  const part = entry.batchTotalMinor && entry.batchTotalMinor !== entry.amountMinor
    ? ` (from a ${rupees(entry.batchTotalMinor)} payment)` : '';
  note(order, `${label} — ${rupees(entry.amountMinor)}${part}`, entry.recordedBy);
}

/** Paid in full once nothing is outstanding; partly paid while something is. */
function statusFromMoney(order: Order): void {
  // Closed unpaid asks for nothing more, but it was not paid.
  const { shortMinor, paidMinor } = orderMoney(order);
  order.paymentStatus = shortMinor === 0 ? 'paid' : paidMinor > 0 ? 'partially_paid' : 'unpaid';
  // What an ended offer added to the price, less what has now been paid of it.
  if (order.offerBalanceDueMinor) order.offerBalanceDueMinor = Math.min(order.offerBalanceDueMinor, shortMinor);
}

/** How much the chosen plan asks for now, or the refusal. */
/**
 * Paying everything rather than an advance is what a pay-in-full offer
 * rewards, so the choice is recorded and the price follows before the amount
 * is worked out - the buyer is charged the figure the checkout showed.
 */
async function settlePayInFull(repository: Repo, order: Order, plan: unknown): Promise<void> {
  if (!hasAdvance(order)) return;
  const full = plan !== 'advance';
  if ((order.paidInFull === true) === full) return;
  order.paidInFull = full;
  await repriceBasket(repository, order.sellerId, order.buyerId, 'ordered', { include: [order], quiet: true });
}

function planAmount(order: Order, plan: unknown): { plan: 'full' | 'advance'; amountMinor: number } | null {
  const totalMinor = orderTotalMinor(order);
  if (plan !== 'advance') return { plan: 'full', amountMinor: totalMinor };
  if (!hasAdvance(order)) return null;
  return { plan: 'advance', amountMinor: advanceDueMinor(totalMinor, order, order.quantity) };
}

/**
 * What the chosen plan still asks for once kept credit has been spent on it.
 *
 * Credit counts towards whatever is due now - an advance first, then the
 * balance - rather than sitting on top of it, and never asks for more than
 * the order still owes.
 */
function dueAfterCredit(order: Order, planMinor: number): number {
  const credited = (order.payments ?? [])
    .filter((payment) => payment.kind === 'credit')
    .reduce((sum, payment) => sum + payment.amountMinor, 0);
  return Math.max(0, Math.min(planMinor - credited, orderMoney(order).outstandingMinor));
}

/** Settles an order whose protection window ran out, on the read that notices it. */
const settle = (order: Order, repository: Repo): Promise<Order> => settleDue(order, repository);

/** A client's idempotency key, if it sent a usable one. */
function idempotencyKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const key = raw.trim();
  return key && key.length <= 128 ? key : null;
}

/**
 * POST /api/orders/{id}/pay - the buyer pays with Buyer Protection.
 *
 * Protection is what makes Figmark hold the money: Figmark holds the payment
 * and the system assigns a community manager to the purchase. They hear any
 * dispute over it, release the money once the result is agreed, and are paid
 * a share of the fee.
 */
async function pay(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['buy']);
  // Buyer Protection only: Figmark holds the money through the (still
  // simulated) gateway, so production refuses it. Paying the seller directly
  // goes through claim-payment, which the seller confirms.
  const simulated = simulatedMoneyRefused();
  if (simulated) return simulated;
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  let body: { protection?: boolean; plan?: 'full' | 'advance'; idempotencyKey?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  // Explicit, so a missing body never becomes an accidental purchase of protection.
  if (body.protection !== true) {
    return error(400, 'protection_required', 'This pays with Buyer Protection. To pay the seller directly, send them the money and tell them it is paid.');
  }

  // A retry of a payment that already went through gets the same answer, not
  // a second payment and a second protection fee. Two copies racing each
  // other are settled by the checked write below: both change the same
  // fields, so the second is refused rather than merged.
  const payKey = idempotencyKey(request.headers.get('idempotency-key') ?? body.idempotencyKey);
  if (payKey && order.payKey === payKey && order.buyerId === user.id) {
    return json(200, { order: seenBy(order, user.id), simulatedPayment: true, replayed: true });
  }

  if (!actionsFor(order, user.id).includes('pay')) {
    return error(409, 'not_payable', 'This order is not waiting for payment.');
  }

  // Whoever is available, carrying the fewest cases - never either end of
  // the trade, who cannot be neutral in it.
  const manager = await pickManager(repository, [order.buyerId, order.sellerId]);
  if (!manager) {
    return error(409, 'protection_unavailable', 'No community manager is available for Buyer Protection right now. Try again soon, or buy directly.');
  }

  await settlePayInFull(repository, order, body.plan);
  const terms = planAmount(order, body.plan);
  if (!terms) return error(400, 'no_advance', 'This item does not take an advance.');

  // Choosing to pay is what makes a checkout an order the seller sees.
  const refusal = await placeOrder(repository, order, terms.plan === 'advance' ? 'advance' : 'paid', user.id);
  if (refusal) return error(409, refusal.code, refusal.message);

  const now = new Date().toISOString();
  const totalMinor = orderTotalMinor(order);

  order.status = 'confirmed';
  order.accepted = true;
  order.acceptedAt = order.acceptedAt ?? now;
  order.updatedAt = now;
  order.paymentPlan = terms.plan;
  order.paymentMethod = 'protected';
  order.payKey = payKey;

  // Worked out now, charged only once the order is saved: of two payments made
  // at the same moment, the one that loses the write must not have paid for
  // protection on the way.
  // Set centrally by the operators, and paid through the gateway like every
  // other fee: Figmark keeps its commission, the assigned manager the rest.
  const settings = await marketSettings(repository);
  const feeMinor = protectionFeeMinor(totalMinor, settings.protectionFeeMinor);
  const input = {
    kind: 'protection' as const, payerId: user.id, amountMinor: feeMinor, currency: order.currency,
    reference: order.id, managerId: manager.id,
  };
  const fee = { input, payment: quoteFee(input, settings, await feeGst(repository, 'protection')) };
  order.protection = {
    managerId: manager.id,
    // Their name as it was today: a later rename must not rewrite the terms.
    managerName: managerName(manager),
    // The fee is copied onto the order, not looked up later: it is a term of
    // this transaction and must not move when the setting changes.
    feeMinor,
    commissionMinor: fee.payment.commissionMinor,
    gatewayRef: fee.payment.gatewayRef,
    boughtAt: now,
    refundedAt: null,
  };
  order.hold = {
    ...order.hold,
    state: 'held',
    heldAt: now,
    // Deliberately not set yet. The clock starts at dispatch, because an
    // import can sit in a lot for weeks and a window opened at checkout would
    // pay the seller for a box still with their supplier.
    autoReleaseAt: null,
  };
  note(order, `Paid with Buyer Protection. Figmark is holding it; ${order.protection.managerName} is the community manager on it.`, user.id);

  // Credit the seller kept for this buyer was spent when the order was
  // placed, so only what it did not cover is asked for now.
  const dueMinor = dueAfterCredit(order, terms.amountMinor);
  order.hold = { ...order.hold, amountMinor: dueMinor };
  if (dueMinor > 0) {
    record(order, { kind: terms.plan, method: order.paymentMethod, amountMinor: dueMinor, recordedBy: user.id });
  }
  statusFromMoney(order);

  const saved = await repository.updateOrder(order);
  await recordFee(repository, fee.input, fee.payment);
  await preOrderMoneyMoved(repository, [saved]);

  return json(200, {
    order: saved,
    simulatedPayment: true,
  });
}

/**
 * GET /api/orders/{id}/checkout - what paying for this would cost, and buy.
 *
 * Read before paying so the buyer is choosing between two stated outcomes
 * rather than agreeing to a line item. Protection is absent, not zero, when the
 * seller has not been granted it: an option priced at nothing still reads as an
 * option.
 */
async function checkout(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['buy']);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  // A cart item is priced and checked against the item as it is now, not as
  // it was when Buy was pressed: the seller may have repriced it, sold the
  // last one or taken it down since.
  let unavailable: string | null = null;
  // When another buyer's hold on it ends, if that is all that is in the way.
  let heldUntil: string | null = null;
  // Spots the seller accepted this buyer for off a pre-order's waitlist: when they must be paid for by.
  let acceptedPayBy: string | null = null;
  let acceptedPayFrom: string | null = null;
  // A private deal: when the shop last edited it, and whether that was after this checkout opened.
  let deal: { editedAt: string | null; edited: boolean } | null = null;
  if (order.placedAt === null) {
    let listing = await repository.getListing(order.listingId);
    if (listing?.privateFor) deal = { editedAt: listing.dealEditedAt ?? null, edited: dealMovedOn(listing, order) };
    if (listing && blockedByHold(listing, order)) heldUntil = soonestHoldEnd(listing, order.id);
    if (listing?.preOrder) listing = (await reconcilePreOrder(repository, listing)).listing;
    const place = await acceptedPlace(repository, listing, order.buyerId);
    acceptedPayBy = place?.payBy ?? null;
    acceptedPayFrom = place ? payFromOf(place) : null;
    unavailable = unavailableReason(listing, order, { accepted: Boolean(place) })
      ?? sellerRefusal(await repository.getUserById(order.sellerId))
      ?? (listing ? await preOrderBlock(repository, listing, order) : null);
    if (listing) await repriceCheckout(repository, order, listing);
    // Whether they pay in full is decided when they pay, not before: a checkout
    // opened again starts from the price without the pay-in-full offer.
    order.paidInFull = false;
    // And against what else is in their basket: an offer is earned by the group.
    await repriceBasket(repository, order.sellerId, order.buyerId, 'ordered', { include: [order], quiet: true });
  }
  // Loyalty rewards this order brings, and any that clash with its offers.
  let loyalty = await checkoutLoyalty(repository, order).catch(() => null);
  if (order.placedAt === null && order.offersDropped && !(loyalty ?? []).some((row) => row.fits)) {
    // The reward they gave an offer up for is not coming any more: the offer is back.
    delete order.offersDropped;
    await repriceBasket(repository, order.sellerId, order.buyerId, 'ordered', { include: [order], quiet: true });
    loyalty = await checkoutLoyalty(repository, order).catch(() => null);
  }
  // A money-off reward this order reaches comes straight off its price.
  if (applyLoyaltyOff(order, loyalty)) await repository.updateOrder(order);

  const seller = await repository.getUserById(order.sellerId);
  const totalMinor = orderTotalMinor(order);

  const payment = seller?.sellerProfile?.payment ?? null;
  const protectionFlat = (await marketSettings(repository)).protectionFeeMinor;

  return json(200, {
    itemMinor: totalMinor,
    /** The seller's price for the goods, shipping and what offers took off - each shown on its own. */
    goodsMinor: order.unitPriceMinor * order.quantity,
    shippingMinor: order.shippingMinor ?? 0,
    /** Shipping is not in the total: it is asked for once the shop can send the item. */
    shippingLater: order.shippingLater === true && !order.shippingDueAt,
    offerDiscountMinor: order.offerDiscountMinor ?? 0,
    appliedOffers: order.appliedOffers ?? [],
    offerRules: order.offerRules ?? [],
    /** Loyalty money off this order's price, reward by reward. */
    loyaltyOffMinor: order.loyaltyOffMinor ?? 0,
    loyaltyApplied: order.loyaltyApplied ?? [],
    /** What paying in full instead of an advance would save, when the shop offers that. */
    prepaySavingMinor: await prepaySavingMinor(repository, order),
    /** Why this cannot be bought right now - sold out, too few left, withdrawn - or null. */
    unavailable,
    /** The item's price, for this quantity, when Buy was pressed and now - when the two differ. */
    priceChange: order.placedAt === null && order.priceChange
      ? { fromMinor: order.priceChange.fromMinor * order.quantity, toMinor: order.priceChange.toMinor * order.quantity }
      : null,
    /** Credit this seller kept for this buyer, spent on the order the moment it is placed. */
    creditMinor: Math.min(totalMinor, await heldCreditMinor(repository, order)),
    /** Null when the seller does not take an advance on this item. */
    advanceMinor: hasAdvance(order) ? advanceDueMinor(totalMinor, order, order.quantity) : null,
    advancePercent: order.advanceFlatMinor ? null : order.advancePercent ?? null,
    /** The flat advance per item, when the shop asks one instead of a percentage. */
    advanceFlatMinor: order.advanceFlatMinor ?? null,
    currency: order.currency,
    seller: sellerRef(seller),
    /**
     * How to pay them, if they have said. Null means a direct sale cannot be
     * offered at all - there is nowhere to send the money.
     */
    sellerPayment: payment && hasAnyDetail(payment) && (order.placedAt !== null || holdsStock(order)) ? payment : null,
    /**
     * Whether paying the seller directly can be offered. Their details are
     * only sent once the item is set aside for this buyer (POST .../hold), so
     * nobody sends money for something somebody else is buying.
     */
    directReady: Boolean(payment && hasAnyDetail(payment)),
    /** When the item set aside for this buyer stops being theirs, while it is. */
    holdUntil: order.placedAt === null && holdsStock(order) ? order.stockHold!.until : null,
    /** Somebody else is paying for it right now; when their hold ends. */
    heldUntil,
    /** Set on a private deal; `edited` once the shop changed it after this checkout opened. */
    deal,
    /** Accepted off a pre-order's waitlist: the deadline to pay for the spots held for them. */
    acceptedPayBy,
    /** When that time to pay began. */
    acceptedPayFrom,
    /** Buyer Protection: Figmark holds the payment until the buyer has the item. */
    protectionFeeMinor: protectionFeeMinor(totalMinor, protectionFlat),
    /** False when no community manager could be assigned - neither party, and available. */
    protectionAvailable: (await availableManagers(repository, [order.buyerId, order.sellerId])).length > 0,
    // Flagged for cancelling too often: the shop takes protected payments only.
    directPaused: (await directRefusal(repository, order.sellerId)) !== null,
    /** Loyalty rewards this order brings; any with `fits: false` clash with its offers and the buyer picks. */
    loyalty: loyalty && loyalty.length ? { rewards: loyalty.map(({ id: _id, ...row }) => row), pickedReward: Boolean(order.offersDropped) } : null,
  });
}

/** True once a seller has filled in at least one way to be paid. */
function hasAnyDetail(payment: SellerPaymentDetails): boolean {
  return hasPaymentDetails(payment);
}

/**
 * POST /api/orders/{id}/confirm - the buyer says it arrived.
 *
 * The one fact in the pipeline only the buyer holds. The seller ticking
 * "dispatched" says the box left; it does not say it landed, which is why that
 * tick does not release the money.
 */
async function confirm(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('confirm')) {
    return error(409, 'not_confirmable', 'This order is not waiting on delivery.');
  }

  return json(200, { order: seenBy(await confirmReceived(order, user.id, repository), user.id) });
}

/**
 * POST /api/orders/{id}/not-received - the buyer says it has not reached them yet.
 *
 * Not a dispute: a "still waiting" the seller hears at once, with how many
 * days it has been since dispatch, so they can chase the courier. The order
 * then waits NOT_RECEIVED_EXTRA_DAYS longer before it closes on its own -
 * a few times over, after which a dispute is how to go on.
 */
async function notReceived(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = await settleDue(found.order, repository);

  if (!actionsFor(order, user.id).includes('not_received')) {
    return error(409, 'not_waiting', (order.notReceived?.length ?? 0) >= NOT_RECEIVED_MAX
      ? `You have already said so ${NOT_RECEIVED_MAX} times. If it still has not come, raise a dispute.`
      : 'This order is not waiting on delivery.');
  }

  const now = new Date();
  const at = now.toISOString();
  const sentAt = order.checkpoints?.dispatched ?? order.checkpoints?.delivered ?? null;
  const days = sentAt ? daysSince(sentAt, now.getTime()) : 0;
  order.notReceived = [...(order.notReceived ?? []), { at, daysSinceDispatch: days }];
  /* The close waits longer: the held money's release, or the window after delivery. */
  if (order.hold.state === 'held') {
    const from = order.hold.autoReleaseAt ? Math.max(Date.parse(order.hold.autoReleaseAt), now.getTime()) : null;
    if (from !== null) order.hold = { ...order.hold, autoReleaseAt: new Date(from + NOT_RECEIVED_EXTRA_DAYS * 86_400_000).toISOString() };
  } else {
    order.closeExtraDays = (order.closeExtraDays ?? 0) + NOT_RECEIVED_EXTRA_DAYS;
  }
  const closes = closesAt(order, await autoReleaseDays(repository));
  const dated = closes ? indiaDate(closes) : null;
  const since = sentAt ? `${days} ${days === 1 ? 'day' : 'days'} since dispatch` : 'not dispatched yet';
  note(order, `Buyer says it has not arrived yet (${since}).${dated ? ` The order now stays open until ${dated}.` : ''}`, user.id);
  order.updatedAt = at;
  const saved = await repository.updateOrder(order);

  const named = await orderNames(repository, saved);
  await notify(repository, [saved.sellerId], {
    kind: 'order_not_received',
    title: `${named.buyer} has not received ${gistOf(saved.itemName, 'their order', 40)} yet`,
    body: sentAt
      ? `It's been ${days} ${days === 1 ? 'day' : 'days'} since dispatch${saved.shipment?.awb ? ` (AWB ${saved.shipment.awb})` : ''}. Check with the courier.${dated ? ` The order now stays open until ${dated}.` : ''}`
      : `It has not been marked dispatched yet.${dated ? ` The order stays open until ${dated}.` : ''}`,
    link: `/order/${encodeURIComponent(saved.id)}`,
  }, { except: user.id });

  return json(200, { order: seenBy(saved, user.id), closesAt: closes });
}

/**
 * POST /api/orders/{id}/review - rate the other party.
 *
 * Public the moment it is written, whether or not the other side has said theirs.
 */
/**
 * The news of an order review, to whoever it is about, with the stars: a
 * review is public the moment it is written. Addressed to the side it is
 * about - "Arjun reviewed Kaiju Imports" to a shop, "Kaiju Imports reviewed
 * you" to a buyer.
 */
async function announceReview(order: Order, written: Review, repository: Awaited<ReturnType<typeof getRepository>>) {
  const [buyer, seller] = await Promise.all([repository.getUserById(order.buyerId), repository.getUserById(order.sellerId)]);
  const storeName = seller?.sellerProfile?.storefrontName ?? seller?.displayName ?? 'The shop';
  const byBuyer = written.authorId === order.buyerId;
  const who = byBuyer ? actorName(buyer?.displayName ?? 'Your buyer', buyer?.username) : actorName(storeName, seller?.sellerProfile?.username);
  const whom = toWhom(byBuyer ? storeName : null);
  const item = gistOf(order.itemName, 'your order', 40);
  await notify(repository, [written.subjectId], {
    kind: 'review_received',
    title: `${who} reviewed ${whom} ${stars(written.rating)}`,
    body: written.body ? `${item}: ${gistOf(written.body, '', 70)}` : item,
    link: `/order/${encodeURIComponent(order.id)}`,
  }, { except: written.authorId });
}

/** An order as this side of it may read it back: the buyer's never carries what the shop kept to itself. */
const seenBy = (order: Order, viewerId: string): Order => (order.buyerId === viewerId ? asBuyerSees(order) : order);

/** Bought by somebody who worked for the shop then: a real order, but not a rating anybody else should be shown. */
async function boughtFromOwnShop(repository: Repo, order: Order): Promise<boolean> {
  const shop = await repository.getUserById(order.sellerId);
  return Boolean(shop && workedForWhen(shop, order.buyerId, 'shop', order.placedAt ?? order.createdAt));
}

async function review(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  let body: { rating?: number; body?: string; photoUrls?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return error(400, 'invalid_review', 'A rating is a whole number from 1 to 5.');
  }
  const wrong = reviewTextProblem(body.body);
  if (wrong) return error(400, 'invalid_review', wrong);
  const text = cleanReviewText(body.body);
  const photoUrls = await ownPhotos(body.photoUrls, REVIEW_PHOTO_MAX);
  if (!photoUrls) return error(400, 'invalid_review', `Up to ${REVIEW_PHOTO_MAX} photos, uploaded here.`);

  if (!order.completedAt) {
    return error(409, 'not_reviewable', 'Reviews open once the order is complete.');
  }
  if (isOpenUnpaid(order)) {
    return error(409, 'not_reviewable', 'Reviews open once the order is paid in full, or the seller closes it.');
  }
  if (awaitingBuyerConfirm(order)) {
    return error(409, 'not_reviewable', 'Reviews open once the buyer confirms it arrived, or a few days after it was marked delivered.');
  }

  const side = sideOf(order, user.id)!;
  if (side === 'buyer' && await boughtFromOwnShop(repository, order)) {
    return error(403, 'own_store', 'You work for this shop, so you cannot review it.');
  }
  const existing = await repository.listReviewsForOrder(order.id);
  if (existing.some((entry) => entry.authorId === user.id)) {
    return error(409, 'already_reviewed', 'You have already reviewed this order.');
  }

  const now = new Date().toISOString();
  const bought = await repository.getListing(order.listingId);
  const written: Review = {
    // One per order and writer, whatever arrives at the same moment.
    id: stableId('rev', order.id, user.id),
    subjectId: side === 'buyer' ? order.sellerId : order.buyerId,
    authorId: user.id,
    orderId: order.id,
    direction: side === 'buyer' ? REVIEW_DIRECTIONS[0] : REVIEW_DIRECTIONS[1],
    rating,
    body: text,
    // Public the moment it is written: neither side waits on the other.
    revealed: true,
    revealAt: now,
    // The item, kept with the review so its small card stays true.
    item: {
      listingId: order.listingId,
      name: order.itemName,
      photoUrl: bought?.photos?.[0]?.thumbUrl ?? bought?.photos?.[0]?.url ?? null,
    },
    ...(photoUrls.length ? { photoUrls } : {}),
    createdAt: now,
    updatedAt: now,
  };
  if (!(await repository.createReview(written))) {
    return error(409, 'already_reviewed', 'You have already reviewed this order.');
  }
  await claimPhotos(photoUrls, `review:${written.id}`);

  await rescore(written.subjectId, repository);
  await announceReview(order, written, repository);
  if (side === 'buyer') await tipReviewer(repository, user.id, rating);

  return json(201, { review: written });
}

/**
 * PUT /api/orders/{id}/review - change your own review.
 *
 * Rating and words can be edited at any time; the score is recomputed so the
 * shop's or buyer's standing follows what the review now says.
 */
async function editReview(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;

  let body: { rating?: number; body?: string; photoUrls?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const rating = Number(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return error(400, 'invalid_review', 'A rating is a whole number from 1 to 5.');
  }
  const wrong = reviewTextProblem(body.body);
  if (wrong) return error(400, 'invalid_review', wrong);
  const text = cleanReviewText(body.body);
  // Left out, the photos stay as they were; sent, they are the new set.
  const photoUrls = body.photoUrls === undefined ? undefined : await ownPhotos(body.photoUrls, REVIEW_PHOTO_MAX);
  if (photoUrls === null) return error(400, 'invalid_review', `Up to ${REVIEW_PHOTO_MAX} photos, uploaded here.`);

  const mine = (await repository.listReviewsForOrder(found.order.id)).find((entry) => entry.authorId === user.id);
  if (!mine) return error(404, 'not_found', 'You have not reviewed this order yet.');

  mine.rating = rating;
  mine.body = text;
  if (photoUrls !== undefined) {
    mine.photoUrls = photoUrls;
    await claimPhotos(photoUrls, `review:${mine.id}`);
  }
  mine.revealed = true;
  mine.editedAt = new Date().toISOString();
  mine.updatedAt = mine.editedAt;
  await repository.updateReview(mine);
  await rescore(mine.subjectId, repository);
  if (mine.direction === 'buyer_to_seller') await tipReviewer(repository, user.id, rating);
  return json(200, { review: mine });
}

/**
 * POST /api/orders/{id}/unboxing - show the shop's followers what arrived.
 *
 * The buyer's photos and words, in the shop's channel and on its followers'
 * feeds, with the item attached so the next person can buy it from there.
 * Separate from the review on purpose: this is a post to followers, not a
 * rating, and carries no stars at all. Once per order, buyer only, after it is complete.
 */
async function unboxing(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (sideOf(order, user.id) !== 'buyer') return error(403, 'forbidden', 'Only the buyer shares what arrived.');
  if (!order.completedAt) return error(409, 'not_delivered', 'Share it once the order is complete.');
  if (order.unboxingPostId) return error(409, 'already_shared', 'You already shared this one.');

  let body: { body?: unknown; photoUrls?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (text.length > 1000) return error(400, 'invalid_post', 'Keep it under 1000 characters.');
  const photoUrls = await ownPhotos(body.photoUrls, 4);
  if (!photoUrls || photoUrls.length === 0) return error(400, 'invalid_post', 'Add a photo of what arrived.');
  const slow = await tooFast(user.id, 'post');
  if (slow) return slow;

  const [buyer, listing] = await Promise.all([repository.getUserById(user.id), repository.getListing(order.listingId)]);
  const now = new Date().toISOString();
  // Written on the order first: of two sent at once only one gets past here, so
  // there is only ever one post.
  const postId = `pst_${randomUUID().slice(0, 12)}`;
  order.unboxingPostId = postId;
  order.updatedAt = now;
  await repository.updateOrder(order);
  const post = await repository.createPost({
    id: postId,
    channelId: order.sellerId,
    channel: 'seller',
    kind: listing ? 'sale' : 'update',
    authorId: user.id,
    authorName: buyer?.displayName ?? user.displayName,
    body: text || `It arrived: ${order.itemName}`,
    listingId: listing?.id ?? null,
    photoUrl: photoUrls[0]!,
    likeCount: 0,
    replyCount: 0,
    // A customer speaking, out loud: on the shop's followers' feeds.
    voice: 'visitor',
    reach: 'feed',
    announcement: false,
    photoUrls,
    reactions: [],
    comments: [],
    shareCount: 0,
    poll: null,
    vibe: null,
    delivered: { orderId: order.id, itemName: order.itemName },
    createdAt: now,
    updatedAt: now,
  }).catch(async (err: unknown) => {
    // It never went up, so it is still theirs to share.
    await changeOrder(repository, order.id, (current) => (current.unboxingPostId === postId ? { ...current, unboxingPostId: null } : null)).catch(() => null);
    throw err;
  });
  await claimPhotos(photoUrls, `post:${post.id}`);
  const named = await orderNames(repository, order);
  await notify(repository, [order.sellerId], {
    kind: 'post_shared',
    title: `${named.buyer} showed off what arrived from ${named.forShop}`,
    body: order.itemName,
    link: `/social/p/${encodeURIComponent(post.channelId)}/${encodeURIComponent(post.id)}`,
  }, { except: user.id });
  return json(201, { post });
}

/**
 * Recomputes one person's trust score from the reviews now visible about them.
 *
 * Only revealed ratings count, so a score cannot move before the review behind
 * it can be read. An account with none keeps whatever it had rather than
 * dropping to zero: unrated is not the same as badly rated.
 */
async function rescore(subjectId: string, repository: Repo): Promise<void> {
  // Several buyers can review one shop at the same moment. The review is
  // already written, so a lost race is worked out again from every review
  // there is by then, and never shown to the person who wrote theirs.
  for (let attempt = 1; attempt <= RESCORE_TRIES; attempt += 1) {
    const person = await repository.getUserById(subjectId);
    if (!person) return;
    const reviews = await repository.listReviewsAbout(subjectId);
    for (const direction of ['buyer_to_seller', 'seller_to_buyer'] as const) {
      const ratings = reviews.filter((r) => reviewRevealed(r) && r.direction === direction).map((r) => r.rating);
      const score = scoreFrom(ratings);
      if (score === null) continue;
      // A review of a seller scores their seller side; of a buyer, their buyer side.
      const signals = direction === 'buyer_to_seller' ? person.sellerTrust : person.buyerTrust;
      signals.score = score;
      signals.computedAt = new Date().toISOString();
    }
    person.updatedAt = new Date().toISOString();
    try {
      await repository.updateUser(person);
      return;
    } catch (err) {
      // Out of tries, the score catches up with the next review.
      if (!(err instanceof StaleWriteError)) throw err;
    }
  }
}

const RESCORE_TRIES = 10;

/**
 * GET /api/orders/{id}/state - everything the order screen needs to decide.
 *
 * Separate from the tracking view because it answers a different question: not
 * "where is my parcel" but "what can I do about it". Settles the clock first, so
 * what comes back is current rather than merely stored.
 */
async function orderState(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const settled = await settle(found.order, repository);
  // A dispatch the seller can still take back has not happened yet for the buyer.
  const order = settled.buyerId === user.id ? asBuyerSees(settled) : settled;

  // The other party, named. This screen reads the same for both sides, so
  // "from Arjun Collects" on Arjun's own sale is the kind of thing that only
  // shows up once somebody looks at their own order.
  const side = sideOf(order, user.id);
  const otherId = side === 'buyer' ? order.sellerId : order.buyerId;

  // Everything else this screen needs is independent of everything else, so
  // it is read side by side rather than one round trip after another.
  const [reviews, people, dispute, releaseDays, lotmates] = await Promise.all([
    repository.listReviewsForOrder(order.id),
    // Both parties at once: the counterparty's name, the buyer's reversal
    // details (seller side) and the buyer's own collection (buyer side).
    repository.listUsersByIds([...new Set([otherId, user.id])]),
    order.hold.disputeId ? repository.getDispute(order.id, order.hold.disputeId) : Promise.resolve(null),
    autoReleaseDays(repository),
    /* Seller side, in a lot: this customer's other orders there, which can be
       packed and dispatched with this one as one box. */
    side === 'seller' && order.lotId
      ? repository.listOrdersForLot(order.lotId).then((list) => list.filter((other) => other.id !== order.id
        && other.buyerId === order.buyerId && other.sellerId === order.sellerId && !isStopped(other.status)))
      : Promise.resolve([]),
  ]);
  const mine = reviews.find((entry) => entry.authorId === user.id) ?? null;
  const theirs = reviews.find((entry) => entry.authorId !== user.id) ?? null;
  const other = people.find((person) => person.id === otherId);
  const self = people.find((person) => person.id === user.id);

  return json(200, {
    order,
    side,
    // Which page their name opens is which side of the trade they are on: a
    // seller's name goes to the shop, a buyer's to the person.
    counterparty: side === 'buyer' ? sellerRef(other) : personRef(other, 'the buyer'),
    actions: actionsFor(order, user.id, mine !== null)
      .filter((action) => action !== 'review' || !(side === 'buyer' && other && workedForWhen(other, user.id, 'shop', order.placedAt ?? order.createdAt))),
    /** Rejections of a payment this viewer made, that they could dispute. */
    disputable: disputeSubjects(order, user.id),
    simulatedPayment: true,
    // The shop was flagged for cancelling too often: only protected payment is open.
    directPaused: side === 'buyer' && directPaused(other?.cancelFlag),
    // Lets the seller's cancel/reversal screen know, before they try, whether
    // the buyer has somewhere for the money to go.
    buyerHasReversalDetails: side === 'seller' ? Boolean(other?.reversalDetails) : null,
    // Where to send it, once money is owed back - the same details the
    // seller's Refunds tab shows for this buyer, and only then.
    buyerReversalDetails: side === 'seller' && order.status === 'payment_reversal_pending'
      ? other?.reversalDetails ?? null
      : null,
    // What cancelling this item would cost the rest of the basket, said before it is done.
    offerImpact: !isStopped(order.status) && (order.offerRules?.length ?? 0) + (order.appliedOffers?.length ?? 0) > 0
      ? await cancellationImpact(repository, order)
      : null,
    myReview: mine,
    // Only if it may be seen: an unrevealed review is exactly what this whole
    // mechanism exists to keep out of the counterparty's hands.
    theirReview: theirs,
    theirReviewPending: false,
    dispute,
    /** The protection window as operators have it set today, for the words on screen. */
    autoReleaseDays: releaseDays,
    /** Whether the buyer already has this one on a collection shelf. */
    /** Seller side: the same customer's other live orders in this lot. */
    lotmates,
    /** When it closes on its own while waiting on the buyer's word - null when nothing is counting down. */
    closesAt: await openDisputeOn(order, repository) ? null : closesAt(order, releaseDays),
    inCollection: side === 'buyer'
      ? Boolean(self?.collection?.some((item) => item.orderId === order.id))
      : false,
  });
}

/**
 * Largest screenshot the order will carry, as a data URL.
 *
 * A Cosmos item stops at 2 MB and this one shares the order with everything
 * else on it, so the app downscales before sending and this is the backstop.
 * Refusing with the actual size beats a write that fails deep in the store.
 */
const MAX_SCREENSHOT_BYTES = 400_000;

/** What a payment screenshot may weigh once compressed, in bytes: the app sends one at 70-90 KB. */
const SCREENSHOT_KEPT_BYTES = 150 * 1024;

/**
 * A payment screenshot, checked and compressed the same way every photo is
 * (see storage/compress.ts), as the data URL the order keeps. The app
 * compresses it before sending; this is the backstop, so a client that skips
 * that still cannot store a large one. Empty in, empty out.
 */
async function compactScreenshot(raw: string | undefined): Promise<{ screenshot: string } | { refusal: ReturnType<typeof error> }> {
  const text = (raw ?? '').trim();
  if (!text) return { screenshot: '' };
  const match = /^data:(image\/[\w.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(text);
  if (!match) return { refusal: error(400, 'invalid_screenshot', 'That does not look like an image.') };
  if (text.length > MAX_SCREENSHOT_BYTES * 4) {
    return { refusal: error(413, 'screenshot_too_large', 'That screenshot is too large. Send it again from the app, which makes it smaller first.') };
  }
  const contentType = match[1]!.toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1]!.toLowerCase();
  const out = await compressPhotoAsync(new Uint8Array(Buffer.from(match[2]!, 'base64')), contentType);
  if (out.bytes.byteLength > SCREENSHOT_KEPT_BYTES) {
    return {
      refusal: error(413, 'screenshot_too_large',
        `That screenshot is ${Math.round(out.bytes.byteLength / 1024)} KB even compressed, and the limit is ${SCREENSHOT_KEPT_BYTES / 1024} KB. A smaller crop of the confirmation is enough.`),
    };
  }
  return { screenshot: out.recompressed ? `data:${out.contentType};base64,${Buffer.from(out.bytes).toString('base64')}` : text };
}

/**
 * POST /api/orders/{id}/hold - set the item aside before paying the seller directly.
 *
 * A direct payment happens outside the app, so the stock has to be this
 * buyer's before they are shown where to send the money, not after they say
 * they sent it. Answers with when the hold ends and the seller's details; a
 * buyer beaten to it is told somebody else is buying it, before paying.
 */
async function holdForPayment(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['buy']);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (order.buyerId !== user.id) return error(403, 'not_the_buyer', 'Only the buyer can pay for this.');
  if (!actionsFor(order, user.id).includes('pay')) {
    return error(409, 'not_payable', 'This order is not waiting for payment.');
  }
  const paused = await directRefusal(repository, order.sellerId);
  if (paused) return error(409, 'direct_paused', paused);
  const seller = await repository.getUserById(order.sellerId);
  const payment = seller?.sellerProfile?.payment ?? null;
  if (!payment || !hasAnyDetail(payment)) {
    return error(409, 'no_payment_details', 'This seller has not added any payment details, so there is nowhere to send the money.');
  }

  // A placed order already owns its stock: there is nothing to set aside, only
  // somewhere to send the money.
  if (order.placedAt !== null) return json(200, { until: null, sellerPayment: payment });
  // Nothing is set aside before there is somewhere to send it.
  if (!order.shipTo && !defaultAddress((await repository.getUserById(user.id))?.shippingAddresses)) return error(409, 'no_address', NO_ADDRESS);
  const result = await holdStock(repository, order);
  if ('code' in result) {
    const listing = await repository.getListing(order.listingId);
    return json(409, {
      error: result.code, message: result.message,
      heldUntil: listing && blockedByHold(listing, order) ? soonestHoldEnd(listing, order.id) : null,
    });
  }
  return json(200, { until: result.until, sellerPayment: payment });
}

/**
 * POST /api/orders/{id}/claim-payment - the buyer says they have sent it.
 *
 * A direct sale settles outside this app, so nothing here watches the money
 * move. What this records is the buyer's account of having sent it, with
 * whatever proof they have, and puts the order in front of the seller. It is
 * deliberately not "paid": only the person whose account it lands in can say
 * that, and the whole point of this state is that the two claims are separate.
 */
async function claimPayment(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (order.buyerId !== user.id) {
    return error(403, 'not_the_buyer', 'Only the buyer can say they have paid.');
  }
  if (!actionsFor(order, user.id).includes('pay')) {
    return error(409, 'not_payable', 'This order is not waiting for payment.');
  }

  let body: { reference?: string; screenshot?: string; plan?: 'full' | 'advance' };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  // At the price they were told to send, even when they say so a little late.
  keepPriceForClaim(order);
  await settlePayInFull(repository, order, body.plan);
  const terms = planAmount(order, body.plan);
  if (!terms) return error(400, 'no_advance', 'This item does not take an advance.');

  const reference = words(body.reference, REFERENCE_MAX);
  const shot = await compactScreenshot(body.screenshot);
  if ('refusal' in shot) return shot.refusal;
  const { screenshot } = shot;

  // Kept credit that covers the whole of what is due needs no proof: no money
  // is moving, so there is nothing for the seller to check.
  const covered = await heldCreditMinor(repository, order) >= terms.amountMinor;
  if (!covered) {
    const paused = await directRefusal(repository, order.sellerId);
    if (paused) return error(409, 'direct_paused', paused);
  }

  // The screenshot, always: a reference alone is a string anyone can type,
  // and the seller - or a community manager, later - has nothing to look at.
  if (!covered && !screenshot) {
    return error(400, 'no_screenshot', 'Add a screenshot of the payment. The transaction reference is optional.');
  }

  // The claim itself tells the seller, so placing stays quiet.
  const refusal = await placeOrder(repository, order, terms.plan === 'advance' ? 'advance' : 'paid', user.id, { tellSeller: false });
  // Somebody else got the last one while this buyer was paying the seller
  // directly: they may already have sent money for nothing, and need to know
  // what to do about it.
  if (refusal?.code === 'unavailable') {
    return error(409, refusal.code, `${refusal.message} No order was placed. If you already sent the money, `
      + 'message the shop from this page and ask them to send it back.');
  }
  if (refusal?.code === 'price_changed') {
    return error(409, refusal.code, `${refusal.message} If you already sent the money, don't pay again: message the shop first.`);
  }
  if (refusal) return error(409, refusal.code, refusal.message);

  const now = new Date().toISOString();
  const dueMinor = dueAfterCredit(order, terms.amountMinor);
  if (dueMinor === 0) {
    // Paid for entirely by credit the seller already holds.
    order.status = 'confirmed';
    order.accepted = true;
    order.acceptedAt = order.acceptedAt ?? now;
    order.paymentPlan = terms.plan;
    order.paymentMethod = 'direct';
    order.updatedAt = now;
    statusFromMoney(order);
    note(order, 'Paid with the credit the seller kept for you.', user.id);
    const saved = await repository.updateOrder(order);
    await preOrderMoneyMoved(repository, [saved]);
    const named = await orderNames(repository, order);
    await notify(repository, [order.sellerId], {
      kind: 'order_placed',
      title: `${named.buyer} ordered from ${named.forShop} with kept credit`,
      body: order.itemName,
      link: `/order/${order.id}`,
    });
    return json(200, { order: seenBy(saved, user.id) });
  }
  order.paymentStatus = 'claimed';
  order.updatedAt = now;
  putClaim(order, {
    claimedAt: now,
    reference: reference || null,
    screenshot: screenshot ? await keepInlineProof(screenshot, orderProof(order), user.id) : null,
    decision: null,
    decidedAt: null,
    decidedReason: null,
    plan: terms.plan,
    amountMinor: dueMinor,
  });
  order.paymentPlan = terms.plan;
  order.paymentMethod = 'direct';
  note(order, reference ? `Buyer paid directly — reference ${reference}.` : 'Buyer paid directly.', user.id);
  // Held for the buyer, not sold: "N sold" waits for the shop to confirm the money.
  await syncSoldCount(repository, order);
  await repository.updateOrder(order);

  // The seller is the only person who can answer this, and they have no reason
  // to be looking at the order until somebody tells them to.
  const named = await orderNames(repository, order);
  await notify(repository, [order.sellerId], {
    kind: 'payment_claimed',
    title: `${named.buyer} says they paid ${named.forShop}`,
    body: `${order.itemName} · check it arrived and confirm`,
    link: `/order/${order.id}`,
  });

  return json(200, { order: seenBy(order, user.id), awaiting: 'seller' });
}

/** How many replaced payment claims an order keeps, screenshots and all. */
const PAST_CLAIMS_KEPT = 8;
/** Room for the replaced claims' screenshots together, beside the current one's 400 KB. */
const PAST_SCREENSHOTS_BUDGET = 800_000;

/**
 * A new payment claim on the order. The one it replaces is kept on
 * `pastClaims`, so its reference and screenshot stay on the timeline.
 */
function putClaim(order: Order, claim: PaymentClaim): void {
  if (order.paymentClaim) order.pastClaims = [...(order.pastClaims ?? []), order.paymentClaim].slice(-PAST_CLAIMS_KEPT);
  order.paymentClaim = claim;
  // An order is one database item, and that stops at 2 MB: the screenshots
  // it carries share a budget, and the oldest give way first. Their
  // reference, amount and answer stay.
  let room = PAST_SCREENSHOTS_BUDGET;
  order.pastClaims = (order.pastClaims ?? []).slice().reverse().map((past) => {
    const size = past.screenshot?.length ?? 0;
    if (size === 0) return past;
    if (size <= room) { room -= size; return past; }
    return { ...past, screenshot: null };
  }).reverse();
}

/**
 * POST /api/orders/{id}/settle-claim - the seller answers it.
 *
 * Accepting is the seller saying the money is in their account, which is the
 * only place that fact exists. Denying puts the order back to unpaid so the
 * buyer can try again, and keeps the claim: a denied payment is the start of an
 * argument, and throwing away the buyer's evidence would leave one side of it.
 */
async function settleClaim(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('settle_claim')) {
    return error(409, 'nothing_to_settle', 'There is no payment waiting on you for this order.');
  }

  let body: { accept?: boolean; reason?: string; keepWaiting?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_request', 'Say whether the payment arrived.');
  }
  if (typeof body.accept !== 'boolean') {
    return error(400, 'invalid_request', 'Say whether the payment arrived.');
  }

  const reason = words(body.reason, REASON_MAX);
  // A denial the buyer cannot understand is a denial they cannot act on, and
  // they have already sent money somewhere.
  if (!body.accept && reason.length < 4) {
    return error(400, 'no_reason', 'Say why it has not arrived, so the buyer knows what to do.');
  }

  const now = new Date().toISOString();
  const wasCancelled = order.status === 'cancelled';
  const claim = order.paymentClaim;
  let owedBefore = 0;
  // An "I paid" on an order nothing was ever paid on is what keeps an item
  // reserved. Denied, the seller chooses: give the buyer a second chance, or
  // put the item back on sale. Asked without a choice, it goes back on sale.
  // Past the last chance it always does: one buyer cannot hold an item with
  // claim after claim.
  // Credit the seller already held may cover part of it: that is not the buyer paying.
  const firstMoney = order.status === 'pending_payment' && !order.accepted && onlyCreditPaid(order);
  const deniedBefore = (order.pastClaims ?? []).filter((past) => past.decision === 'denied').length;
  const lastChance = deniedBefore + 1 >= MAX_DENIED_CLAIMS;
  if (claim) {
    claim.decision = body.accept ? 'accepted' : 'denied';
    claim.decidedAt = now;
    claim.decidedReason = body.accept ? null : reason;
  }

  if (body.accept) {
    // Only the order's first claim moves it into 'confirmed' - a further
    // instalment towards a balance is settling money on an order already
    // under way, and must not rewind its status or restamp its accept time.
    if (order.status === 'pending_payment') {
      order.status = 'confirmed';
      order.accepted = true;
      order.acceptedAt = order.acceptedAt ?? now;
    }
    order.paymentMethod = 'direct';
    owedBefore = orderMoney(order).outstandingMinor;
    record(order, {
      kind: claim?.plan === 'additional' ? 'additional' : (claim?.plan ?? 'full'),
      method: 'direct',
      amountMinor: claim?.amountMinor ?? orderTotalMinor(order),
      batchId: claim?.batchId ?? null,
      batchTotalMinor: claim?.batchTotalMinor ?? null,
      reference: claim?.reference ?? null,
      recordedBy: user.id,
    });
    statusFromMoney(order);
    // Nobody is holding this. The money went from the buyer to the seller
    // directly, so there is no held payment to release and nothing to dispute over -
    // which is exactly what buying without protection means.
    order.hold = { ...order.hold, state: 'none' };
    note(order, 'Seller confirmed the payment arrived.', user.id);

    // The part of this payment that overshot this order's own balance,
    // spilling from the same allocation `pay_more` already does for an
    // immediately-confirmed method - just held back until this order's own
    // claim is settled, so it is not banked as a credit before the seller has
    // said the money arrived at all.
    if (claim?.excessMinor) {
      order.credits = [
        ...(order.credits ?? []),
        {
          id: `crd_${randomUUID().slice(0, 12)}`,
          createdAt: now,
          amountMinor: claim.excessMinor,
          batchId: claim.batchId ?? null,
          refundedMinor: 0,
          refundedAt: null,
          refundedBy: null,
          status: 'open',
        },
      ];
      note(order, `💰 Extra payment / credit — ${rupees(claim.excessMinor)}`, user.id);
    }
  } else {
    statusFromMoney(order);
    note(order, `Seller says the payment has not arrived: ${reason}`, user.id);
    // Counted towards the buyer's warning signs, unless the order is paid after all.
    order.claimsDeniedAt = [...(order.claimsDeniedAt ?? []), now].slice(-20);
    // A reversal may have been waiting on nothing but this answer.
    finishReversalIfRefunded(order, null, now);
  }

  if (!body.accept && firstMoney && !wasCancelled && (body.keepWaiting !== true || lastChance)) {
    await releaseOrder(repository, order, reason, user.id, now,
      lastChance && body.keepWaiting === true
        ? `The payment did not arrive ${MAX_DENIED_CLAIMS} times, so the order closed and the item went back on sale.`
        : 'The payment did not arrive, so the order closed and the item went back on sale.');
    await checkBehaviour(repository, order.buyerId, Date.now(), 'fake_claims');
    await checkBehaviour(repository, order.sellerId, Date.now(), 'denied_payments');
    const named = await orderNames(repository, order);
    await notify(repository, [order.buyerId], {
      kind: 'payment_settled',
      title: `${named.shop} says your payment has not arrived`,
      body: `${reason} The order is closed and the item is back on sale. If you did send the money, message the shop with proof.`,
      link: `/order/${order.id}`,
    });
    return json(200, { order: seenBy(order, user.id), released: true });
  }

  // Called off while the claim waited: the money has arrived for an order that
  // is no longer happening, so it is owed straight back, on the Refunds list.
  let owedBack = 0;
  if (body.accept && order.status === 'payment_reversal_pending') {
    owedBack = addToReversal(order, claim?.amountMinor ?? 0, user.id);
  } else if (body.accept && order.cancelReason && wasCancelled) {
    owedBack = callOffOrder(order, order.cancelReason, user.id, 'seller');
  }
  // Nobody left to return it to.
  if (owedBack > 0 && await giveUpIfBuyerGone(repository, order)) owedBack = 0;

  // The price came down while the claim waited - a second item joined an offer,
  // say - so they sent more than it costs now: the rest is theirs back.
  const opened = body.accept && !isStopped(order.status) && (claim?.amountMinor ?? 0) > owedBefore
    ? settlePriceChange(order, now) : null;

  order.updatedAt = now;
  // The money arrived: now it is a sale, and counts as sold.
  await syncSoldCount(repository, order);
  await repository.updateOrder(order);
  await preOrderMoneyMoved(repository, [order]);
  if (body.accept) await saleMilestones(repository, order.sellerId);
  // A denial may cross the buyer's limit; a payment confirmed may lift one.
  // The same for the seller: payments denied to many buyers are worth a look.
  await checkBehaviour(repository, order.buyerId, Date.now(), 'fake_claims');
  await checkBehaviour(repository, order.sellerId, Date.now(), 'denied_payments');
  // And one for letting this item run out before, if paying for it did not lift it already.
  if (body.accept) await settleUnpaidHolds(repository, order);

  if (owedBack > 0) {
    const named = await orderNames(repository, order);
    await notify(repository, [order.buyerId], {
      kind: 'payment_reversal_pending',
      title: `${named.shop} is returning ${rupees(owedBack)} for ${order.itemName}`,
      body: `Your payment arrived after the order was called off: ${order.cancelReason}`,
      link: `/order/${order.id}`,
    });
    return json(200, { order: seenBy(order, user.id) });
  }

  // The buyer has sent money somewhere and is waiting to hear. A denial is the
  // one they most need, because it is the one they have to act on.
  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'payment_settled',
    title: body.accept ? `${named.shop} confirmed your payment` : `${named.shop} says your payment has not arrived`,
    body: body.accept ? order.itemName : reason,
    link: `/order/${order.id}`,
  });
  const choice = opened === 'opened' || opened === 'changed' ? (order.credits ?? []).find(isOfferChoice) : null;
  if (choice) await orderMessage(repository, order, 'seller', choiceMessage(order, choice), choiceLink(order));

  return json(200, { order: seenBy(order, user.id) });
}


/**
 * POST /api/me/purchases/pay - pay more towards items in one store's lot.
 *
 * One payment, spread over the chosen items in the order they were chosen:
 * each is cleared before the next is touched, the rest spills onto the other
 * items still owing in the same group, and anything left over is kept as a
 * credit the seller refunds. Nothing is lost and nothing is guessed.
 *
 * Always by the method the orders were first paid with. A group whose items
 * were paid two different ways is refused rather than quietly switched.
 */
async function payMore(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  let body: { orderIds?: string[]; amountMinor?: number; reference?: string; screenshot?: string; key?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const ids = [...new Set(body.orderIds ?? [])];
  const amountMinor = Math.round(Number(body.amountMinor) || 0);
  if (ids.length === 0) return error(400, 'no_items', 'Choose at least one item to pay towards.');
  if (ids.length > 100) return error(400, 'too_many_items', 'Up to 100 items at a time.');
  if (amountMinor <= 0) return error(400, 'invalid_amount', 'Enter an amount above zero.');
  const shot = await compactScreenshot(typeof body.screenshot === 'string' ? body.screenshot : undefined);
  if ('refusal' in shot) return shot.refusal;
  const { screenshot } = shot;

  /* One press, one payment: sent again after a dropped connection or a half
     finished save, the same key finds what it already did and finishes the
     rest, instead of claiming the money twice. */
  const batchId = typeof body.key === 'string' && body.key.length >= 8
    ? `bat_${createHash('sha256').update(`${user.id}|${body.key}`).digest('hex').slice(0, 12)}`
    : `bat_${randomUUID().slice(0, 12)}`;
  const doneMinor = (order: Order): number | null => {
    if (order.paymentClaim?.batchId === batchId) return 0;
    const paid = (order.payments ?? []).filter((entry) => entry.batchId === batchId);
    return paid.length > 0 ? paid.reduce((sum, entry) => sum + entry.amountMinor, 0)
      : (order.credits ?? []).some((credit) => credit.batchId === batchId) ? 0 : null;
  };
  const payable = (order: Order) => doneMinor(order) !== null || actionsFor(order, user.id).includes('pay_more');

  const selected: Order[] = [];
  // Read together, then judged in the order they were asked for.
  const read = await Promise.all(ids.map((id) => repository.getOrder(id)));
  for (const order of read) {
    if (!order || order.buyerId !== user.id) return error(404, 'not_found', 'No such purchase of yours.');
    if (!payable(order)) {
      return error(409, 'not_payable', `${order.itemName} is not waiting on a further payment.`);
    }
    selected.push(order);
  }
  const first = selected[0]!;
  if (selected.some((o) => o.sellerId !== first.sellerId || o.lotId !== first.lotId)) {
    return error(400, 'mixed_group', 'Pay towards items from one store and lot at a time.');
  }
  const method = methodOf(first);
  if (selected.some((o) => methodOf(o) !== method)) {
    return error(409, 'mixed_method', 'These items were paid different ways, so pay them separately.');
  }

  // The rest of the group, for the remainder to spill onto: same store, same
  // lot, still owing, and paid the same way.
  const others = (await repository.listOrdersForBuyer(user.id)).filter((o) =>
    o.sellerId === first.sellerId && o.lotId === first.lotId && !ids.includes(o.id)
    && payable(o) && methodOf(o) === method);

  const byId = new Map([...selected, ...others].map((o) => [o.id, o]));
  const outstanding = (o: Order) => ({ id: o.id, outstandingMinor: orderMoney(o).outstandingMinor + (doneMinor(o) ?? 0) });
  const plan = allocatePayment(amountMinor, selected.map(outstanding), others.map(outstanding));

  /** What this payment does to each order it reaches, so it can be done again on a fresh copy. */
  const steps = new Map<string, ((order: Order) => void)[]>();
  const onto = (id: string, step: (order: Order) => void) => steps.set(id, [...(steps.get(id) ?? []), step]);
  const saveAll = async (): Promise<Order[]> => {
    const saved: Order[] = [];
    for (const [id, todo] of steps) {
      let order = byId.get(id)!;
      for (let attempt = 0; ; attempt += 1) {
        if (doneMinor(order) !== null) { saved.push(order); break; }
        for (const step of todo) step(order);
        try {
          saved.push(await repository.updateOrder({ ...order, updatedAt: now }));
          break;
        } catch (err) {
          // Somebody moved this one at the same moment: look again, and only go on if it still takes money.
          const fresh = err instanceof StaleWriteError && attempt < 3 ? await repository.getOrder(id) : null;
          if (!fresh || !payable(fresh)) throw err;
          order = fresh;
        }
      }
    }
    return saved;
  };
  const now = new Date().toISOString();
  const reference = words(body.reference, REFERENCE_MAX) || null;
  const holderId = plan.lines.at(-1)?.orderId ?? first.id;

  // Direct money is exactly the claim this order already asks for on the
  // first payment: the buyer's account of having sent it, put in front of the
  // seller before it counts as paid. A further instalment is no different -
  // it went outside the app the same way the first one did, so it gets the
  // same "did this arrive?" before it is recorded.
  // Anything else is a Buyer Protection top-up through the simulated gateway.
  if (method !== 'direct') {
    const simulated = simulatedMoneyRefused();
    if (simulated) return simulated;
  }
  if (method === 'direct' && !screenshot) {
    return error(400, 'no_screenshot', 'Add a screenshot of the payment. The transaction reference is optional.');
  }
  if (method === 'direct') {
    const proof = await keepInlineProof(screenshot, orderProof(first), user.id);
    for (const line of plan.lines) onto(line.orderId, (order) => {
      order.paymentStatus = 'claimed';
      putClaim(order, {
        claimedAt: now, reference, screenshot: proof, decision: null, decidedAt: null, decidedReason: null,
        plan: 'additional', amountMinor: line.amountMinor, batchId, batchTotalMinor: amountMinor,
        excessMinor: line.orderId === holderId ? plan.extraMinor : undefined,
      });
      note(order, reference ? `Buyer paid directly — reference ${reference}.` : 'Buyer paid directly.', user.id);
    });
    // Everything owing was covered and there is still money left over: it
    // has nowhere to land but the group's own last order, claimed on its own.
    if (plan.extraMinor > 0 && !steps.has(holderId)) onto(holderId, (holder) => {
      holder.paymentStatus = 'claimed';
      putClaim(holder, {
        claimedAt: now, reference, screenshot: proof, decision: null, decidedAt: null, decidedReason: null,
        plan: 'additional', amountMinor: 0, batchId, batchTotalMinor: amountMinor, excessMinor: plan.extraMinor,
      });
      note(holder, reference ? `Buyer paid directly — reference ${reference}.` : 'Buyer paid directly.', user.id);
    });
    const saved = await saveAll();
    await preOrderMoneyMoved(repository, saved);

    const named = await orderNames(repository, first);
    await notify(repository, [first.sellerId], {
      kind: 'payment_claimed',
      title: `${named.buyer} says they paid ${named.forShop} ${rupees(amountMinor)}`,
      body: saved.map((o) => o.itemName).join(', '),
      link: `/order/${first.id}`,
    });

    return json(200, { allocation: plan, method, orders: saved, awaiting: 'seller', simulatedPayment: false });
  }

  for (const line of plan.lines) onto(line.orderId, (order) => {
    record(order, {
      kind: 'additional', method, amountMinor: line.amountMinor, batchId, batchTotalMinor: amountMinor,
      reference, recordedBy: user.id,
    });
    statusFromMoney(order);
    if (order.hold.state === 'held') {
      order.hold = { ...order.hold, amountMinor: order.hold.amountMinor + line.amountMinor };
    }
  });

  // Over the balance: kept against the last item it reached, never dropped.
  if (plan.extraMinor > 0) onto(holderId, (holder) => {
    holder.credits = [
      ...(holder.credits ?? []),
      {
        id: `crd_${randomUUID().slice(0, 12)}`,
        createdAt: now,
        amountMinor: plan.extraMinor,
        batchId,
        refundedMinor: 0,
        refundedAt: null,
        refundedBy: null,
        status: 'open',
      },
    ];
    note(holder, `💰 Extra payment / credit — ${rupees(plan.extraMinor)}`, user.id);
  });

  const saved = await saveAll();
  await preOrderMoneyMoved(repository, saved);

  const named = await orderNames(repository, first);
  await notify(repository, [first.sellerId], {
    kind: 'payment_received',
    title: `${named.buyer} paid ${named.forShop} ${rupees(amountMinor)}`,
    body: saved.map((o) => o.itemName).join(', '),
    link: `/order/${first.id}`,
  });

  return json(200, { allocation: plan, method, orders: saved, simulatedPayment: method === 'protected' });
}

/** The request body, or an empty one: every credit route has sensible defaults. */
/**
 * How much of each is kept on an order. An order holds its whole history in
 * one document, which may not pass 2 MB: long before that every later step on
 * it would be refused, so nothing sent with a payment or a refund may be long.
 */
const REFERENCE_MAX = 120;
const REASON_MAX = 500;
const NOTE_TO_BUYER_MAX = 2_000;

function words(value: string | null | undefined, max: number): string {
  return (value ?? '').trim().slice(0, max).trim();
}

async function bodyOf<T>(request: HttpRequest): Promise<Partial<T>> {
  try {
    return ((await request.json()) ?? {}) as Partial<T>;
  } catch {
    return {};
  }
}

/**
 * POST /api/orders/{id}/refund-credit - the seller says they sent an extra payment back.
 *
 * The same shape as every other money claim on this marketplace: one side
 * says the money moved, the other side - the one whose account it landed in -
 * says whether it did. So this does not mark the credit refunded; it marks it
 * `refund_pending`, tells the buyer in a notification and in their messages,
 * and waits for their answer. Only a yes writes the refund into the payments.
 */
async function refundCredit(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (!actionsFor(order, user.id).includes('refund_credit')) {
    return error(409, 'nothing_to_refund', 'There is no extra payment waiting to be returned.');
  }

  const body = await bodyOf<{
    creditId: string; reference: string; screenshotUrl: string; message: string; amountMinor: number; inPerson: boolean;
  }>(request);
  const reference = words(body.reference, REFERENCE_MAX) || null;
  const proof = await refundProof(reference, body.screenshotUrl, body.inPerson === true);
  if ('refusal' in proof) return proof.refusal;
  const screenshotUrl = proof.screenshotUrl;
  const blocked = await refundBlocked(repository, order, body.inPerson === true);
  if (blocked) return blocked;
  // A part-refund is one refund, named: returning "some" of everything on the
  // order at once would leave no way to say which balance is left where.
  const partial = body.amountMinor !== undefined && body.amountMinor !== null;
  if (partial && !body.creditId) return error(400, 'invalid_request', 'Say which refund this part-payment is for.');
  const now = new Date().toISOString();
  let total = 0;
  let refusal: ReturnType<typeof error> | null = null;
  order.credits = (order.credits ?? []).map((credit) => {
    if (!creditIsLive(credit) || (body.creditId && credit.id !== body.creditId)) return credit;
    const left = creditLeft(credit);
    const amount = partial ? Math.round(Number(body.amountMinor)) : left;
    if (!(amount > 0)) { refusal = error(400, 'invalid_amount', 'Enter an amount above zero.'); return credit; }
    if (amount > left) { refusal = error(400, 'too_much', `Only ${rupees(left)} is left to refund here.`); return credit; }
    total += amount;
    return startReturn(credit, amount, reference, screenshotUrl, now, user.id);
  });
  if (refusal) return refusal;
  if (total === 0) return error(404, 'not_found', 'No such refund on this order.');

  note(order, `↩️ Seller refunded ${rupees(total)}${reference ? ` (reference ${reference})` : ''}. Waiting for the buyer to confirm it arrived.`, user.id);
  order.updatedAt = now;
  await hideRefundProof(order, screenshotUrl, user.id);
  const saved = await repository.updateOrder(order);
  await dropPublicCopy(screenshotUrl, user.id);

  await tellBuyerRefunded(repository, order, total, reference, body.message);
  return json(200, { order: seenBy(saved, user.id), sentMinor: total });
}

/** Swaps a refund's uploaded screenshot for a private copy, wherever the order's credits name it. */
async function hideRefundProof(order: Order, url: string | null, by: string): Promise<void> {
  const kept = url ? await keepUploadedProof(url, orderProof(order), by) : null;
  if (!kept) return;
  const swap = <T extends { screenshotUrl?: string | null }>(entry: T): T => (entry.screenshotUrl === url ? { ...entry, screenshotUrl: kept } : entry);
  order.credits = (order.credits ?? []).map((credit) => ({
    ...credit,
    ...(credit.pendingRefund ? { pendingRefund: swap(credit.pendingRefund) } : {}),
    ...(credit.refundLog ? { refundLog: credit.refundLog.map(swap) } : {}),
  }));
}

/**
 * Every refund carries proof of the transfer: the transaction id, a
 * screenshot of it, or both - never neither, because the buyer is about to be
 * asked whether it arrived and needs something to look for. The screenshot
 * is uploaded to the photo store first and arrives here as its address.
 */
async function refundProof(
  reference: string | null, rawUrl: string | undefined, inPerson = false,
): Promise<{ screenshotUrl: string | null } | { refusal: ReturnType<typeof error> }> {
  const screenshotUrl = rawUrl?.trim() || null;
  if (screenshotUrl && !(await ownPhotoName(screenshotUrl))) {
    return { refusal: error(400, 'invalid_screenshot', 'That screenshot did not upload properly. Try attaching it again.') };
  }
  // Cash across a counter has no transfer to show: when and where it was
  // handed over is what the buyer is asked to recognise.
  if (inPerson) {
    if (!reference && !screenshotUrl) {
      return { refusal: error(400, 'no_proof', 'Say when and where you handed it back.') };
    }
    return { screenshotUrl };
  }
  // A transfer always carries its screenshot, the same as a buyer's payment:
  // a typed id alone gives the buyer, or a manager later, nothing to look at.
  if (!screenshotUrl) {
    return { refusal: error(400, 'no_screenshot', 'Attach a screenshot of the transfer. The transaction id is optional.') };
  }
  return { screenshotUrl };
}

/**
 * A refund has to have somewhere to go. Refused while the buyer has no
 * Payment Reversal Details, and while the seller has asked them to check
 * those details and they have not answered - the seller asked because they
 * were not sure, so the refund waits until they are.
 *
 * Except when the money was handed back in person - cash across a counter
 * needs no account to go to. The buyer is still asked whether it arrived, so
 * saying so settles nothing on the seller's word alone.
 */
async function refundBlocked(
  repository: Repo, order: Order, inPerson = false,
): Promise<ReturnType<typeof error> | null> {
  if (inPerson) return null;
  const buyer = await repository.getUserById(order.buyerId);
  if (!buyer?.reversalDetails) {
    return error(409, 'buyer_details_missing', 'The buyer has not added Payment Reversal Details yet. Ask them from the refund window.');
  }
  if (order.detailsCheck?.requestedAt && !order.detailsCheck.confirmedAt) {
    return error(409, 'awaiting_buyer_details', 'You asked the buyer to check their details. Refund once they have confirmed or updated them.');
  }
  return null;
}

/** A credit with one more return on its way, logged, waiting on the buyer. */
function startReturn(
  credit: CreditRecord, amountMinor: number, reference: string | null, screenshotUrl: string | null, at: string, by: string,
): CreditRecord {
  return {
    ...credit,
    status: 'refund_pending',
    pendingRefund: { amountMinor, reference, screenshotUrl, sentAt: at, sentBy: by },
    refundLog: [...(credit.refundLog ?? []), {
      id: `rfd_${randomUUID().slice(0, 12)}`, amountMinor, reference, screenshotUrl, sentAt: at, sentBy: by,
      status: 'awaiting', answeredAt: null,
    }],
  };
}

/** The buyer hears about a refund twice: a notification, and a message in the thread they already have. */
async function tellBuyerRefunded(
  repository: Repo, order: Order, amountMinor: number, reference: string | null, message?: string,
): Promise<void> {
  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'credit_refund_sent',
    title: `${named.shop} says they refunded you ${rupees(amountMinor)}`,
    body: `${order.itemName} — tell them whether it arrived.`,
    link: '/wallet',
  });
  const [seller, buyer] = await Promise.all([repository.getUserById(order.sellerId), repository.getUserById(order.buyerId)]);
  if (seller && buyer) {
    await systemMessage(repository, seller, buyer, words(message, NOTE_TO_BUYER_MAX)
      || `I have refunded ${rupees(amountMinor)} for "${order.itemName}"${reference ? ` (reference ${reference})` : ''}. Please confirm under My wallet once it reaches you.`, order.sellerId);
  }
}

/**
 * POST /api/orders/{id}/refund-new - the seller starts a refund nobody asked the app for.
 *
 * A dispute settled between the two of them, a goodwill part-refund, a
 * damaged box: the money owed back exists only because the seller says so,
 * so the amount is whatever they type - never pre-filled - and never more
 * than the buyer actually paid on this order less what has already gone back.
 * It is sent at once and, like every refund, waits on the buyer to confirm.
 */
async function startRefund(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (order.sellerId !== user.id) return error(403, 'not_the_seller', 'Only the seller can refund this order.');

  const body = await bodyOf<{
    amountMinor: number; reason: string; reference: string; screenshotUrl: string; message: string; inPerson: boolean;
  }>(request);
  const amountMinor = Math.round(Number(body.amountMinor) || 0);
  const reason = words(body.reason, REASON_MAX);
  const reference = words(body.reference, REFERENCE_MAX) || null;
  if (amountMinor <= 0) return error(400, 'invalid_amount', 'Enter the amount you are refunding.');
  if (reason.length < 3) return error(400, 'no_reason', 'Say what this refund is for, so the buyer knows.');
  const proof = await refundProof(reference, body.screenshotUrl, body.inPerson === true);
  if ('refusal' in proof) return proof.refusal;
  const blocked = await refundBlocked(repository, order, body.inPerson === true);
  if (blocked) return blocked;

  // An overpayment was never part of what was paid for the item, so it does
  // not use any of it up. A cancellation or an earlier refund of this kind
  // does, whole, whether or not it has gone back yet.
  const alreadyBack = (order.credits ?? [])
    .filter((credit) => credit.origin === 'cancelled' || credit.origin === 'manual' || credit.origin === 'offer')
    .reduce((sum, credit) => sum + credit.amountMinor, 0);
  const ceiling = orderMoney(order).paidMinor - alreadyBack;
  if (amountMinor > ceiling) {
    return error(400, 'too_much', ceiling > 0
      ? `The buyer has paid ${rupees(ceiling)} on this order that has not already been refunded.`
      : 'Nothing paid on this order is left to refund.');
  }

  const now = new Date().toISOString();
  const credit = startReturn({
    id: `crd_${randomUUID().slice(0, 12)}`, createdAt: now, amountMinor, batchId: null,
    refundedMinor: 0, refundedAt: null, refundedBy: null, status: 'open', origin: 'manual', reason,
  }, amountMinor, reference, proof.screenshotUrl, now, user.id);
  order.credits = [...(order.credits ?? []), credit];
  note(order, `↩️ Seller refunded ${rupees(amountMinor)} — ${reason}${reference ? ` (reference ${reference})` : ''}. Waiting for the buyer to confirm it arrived.`, user.id);
  order.updatedAt = now;
  await hideRefundProof(order, proof.screenshotUrl, user.id);
  const saved = await repository.updateOrder(order);
  await dropPublicCopy(proof.screenshotUrl, user.id);

  await tellBuyerRefunded(repository, order, amountMinor, reference, body.message);
  return json(201, { order: seenBy(saved, user.id), credit: saved.credits?.find((entry) => entry.id === credit.id) ?? credit });
}

/**
 * POST /api/orders/{id}/offer-credit { creditId, amountMinor } - the shop
 * offers more store credit in place of money an offer made owed back.
 *
 * Only ever up: an offer once made is the buyer's to take. Said in their chat
 * as well as the bell, since that is where the two of them are talking it over.
 */
async function offerMoreCredit(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (order.sellerId !== user.id) return error(403, 'not_the_seller', 'Only the shop can offer store credit.');
  const body = await bodyOf<{ creditId: string; amountMinor: number }>(request);
  const credit = (order.credits ?? []).find((entry) => isOfferChoice(entry) && (!body.creditId || entry.id === body.creditId));
  if (!credit) return error(409, 'already_chosen', 'The buyer has already chosen how to get this back.');
  const amountMinor = Math.round(Number(body.amountMinor) || 0);
  const current = credit.storeCreditOfferMinor ?? credit.amountMinor;
  if (amountMinor <= current) return error(400, 'not_more', `Offer more than the ${rupees(current)} already offered.`);
  if (amountMinor > credit.amountMinor * CREDIT_OFFER_MAX_TIMES) {
    return error(400, 'too_much', `Up to ${rupees(credit.amountMinor * CREDIT_OFFER_MAX_TIMES)} store credit for ${rupees(credit.amountMinor)} owed.`);
  }

  const now = new Date().toISOString();
  credit.storeCreditOfferMinor = amountMinor;
  credit.creditOffers = [...(credit.creditOffers ?? []), { amountMinor, at: now }];
  note(order, `🎁 Shop offered ${rupees(amountMinor)} store credit instead of a ${rupees(credit.amountMinor)} refund.`, user.id);
  order.updatedAt = now;
  const saved = await repository.updateOrder(order);

  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'offer_applied',
    title: `${named.shop} offers ${rupees(amountMinor)} store credit`,
    body: `Instead of the ${rupees(credit.amountMinor)} refund on ${order.itemName}. Take it, or keep the refund - your choice.`,
    link: `/order/${encodeURIComponent(order.id)}`,
  });
  await orderMessage(repository, order, 'seller',
    `I can offer ${rupees(amountMinor)} store credit instead of the ${rupees(credit.amountMinor)} refund on "${order.itemName}". Or keep the refund - your choice.`,
    choiceLink(order));
  return json(200, { order: seenBy(saved, user.id), credit });
}

/**
 * Puts the store credit a buyer chose into their wallet, once the order says
 * so. If it cannot be put there the choice is undone, so the money is still
 * theirs to claim rather than settled by credit that never came.
 */
async function giveChosenCredit(repository: Repo, order: Order, before: CreditRecord, gift: StoreCredit): Promise<void> {
  try {
    await changeUser(repository, order.buyerId, (buyer) => ((buyer.storeCredits ?? []).some((entry) => entry.id === gift.id)
      ? null
      : { ...buyer, storeCredits: [...(buyer.storeCredits ?? []), gift] }));
  } catch (err) {
    await changeOrder(repository, order.id, (current) => {
      if (current.credits?.find((entry) => entry.id === before.id)?.chosen !== 'store_credit') return null;
      const undone = {
        ...current,
        credits: current.credits.map((entry) => (entry.id === before.id ? before : entry)),
        offerRefundDueMinor: (current.offerRefundDueMinor ?? 0) + before.amountMinor,
        updatedAt: new Date().toISOString(),
      };
      note(undone, 'The store credit could not be added just now, so the choice is open again.', order.buyerId);
      return undone;
    });
    throw err;
  }
}

/**
 * POST /api/orders/{id}/offer-choose { creditId, choice } - the buyer chooses
 * how money an offer made owed back comes to them.
 *
 * `refund`: it becomes an ordinary refund, which the shop sends and the buyer
 * confirms. `store_credit`: the shop's best offer lands in their wallet at
 * once, never lapses, and the refund is settled.
 */
async function chooseOfferRefund(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (order.buyerId !== user.id) return error(403, 'not_the_buyer', 'Only the buyer chooses how to get this back.');
  const body = await bodyOf<{ creditId: string; choice: string }>(request);
  if (body.choice !== 'refund' && body.choice !== 'store_credit') return error(400, 'bad_choice', 'Choose a refund or store credit.');
  const credit = (order.credits ?? []).find((entry) => isOfferChoice(entry) && (!body.creditId || entry.id === body.creditId));
  if (!credit) return error(409, 'already_chosen', 'You have already chosen how to get this back.');

  const now = new Date().toISOString();
  const named = await orderNames(repository, order);
  const offer = Math.max(credit.amountMinor, credit.storeCreditOfferMinor ?? 0);
  const before = structuredClone(credit);
  let gift: StoreCredit | null = null;
  credit.chosen = body.choice;
  credit.chosenAt = now;
  if (body.choice === 'refund') {
    credit.status = 'open';
    note(order, `↩️ Buyer chose a refund of ${rupees(credit.amountMinor)}.`, user.id);
  } else {
    const shop = await repository.getUserById(order.sellerId);
    const buyer = await repository.getUserById(order.buyerId);
    if (!shop || !buyer) return error(404, 'not_found', 'The shop or buyer is no longer here.');
    gift = {
      id: `ofr_${credit.id}`,
      storeId: creditStoreId('shop', order.sellerId),
      storeName: named.shop,
      amountMinor: offer,
      spentMinor: 0,
      reason: `In place of a ${rupees(credit.amountMinor)} refund on ${order.itemName}`,
      link: `/${shop.sellerProfile?.username ?? shop.username ?? ''}`,
      createdAt: now,
      spends: [],
      kind: 'shop',
      given: true,
      expiresAt: null,
      refund: true,
    };
    credit.status = 'refunded';
    credit.refundedMinor = credit.amountMinor;
    credit.refundedAt = now;
    credit.refundedBy = order.sellerId;
    credit.refundLog = [...(credit.refundLog ?? []), {
      id: `rfl_${randomUUID().slice(0, 12)}`, amountMinor: credit.amountMinor, reference: null,
      sentAt: now, sentBy: order.sellerId, status: 'received', answeredAt: now, storeCreditMinor: offer,
    }];
    note(order, `🎁 Buyer took ${rupees(offer)} store credit instead of a ${rupees(credit.amountMinor)} refund.`, user.id);
  }
  order.offerRefundDueMinor = Math.max(0, (order.offerRefundDueMinor ?? 0) - credit.amountMinor);
  order.updatedAt = now;
  // The order first, and only the choice that was written on it is carried out:
  // both choices sent at once used to leave the buyer with the credit and the
  // refund. The second is refused here, before anything reaches the wallet.
  const saved = await repository.updateOrder(order);
  if (gift) await giveChosenCredit(repository, saved, before, gift);

  const refund = body.choice === 'refund';
  await notify(repository, [order.sellerId], {
    kind: refund ? 'refund_started' : 'credit_refund_answered',
    title: refund
      ? `${named.buyer} chose a ${rupees(credit.amountMinor)} refund`
      : `${named.buyer} took ${rupees(offer)} store credit`,
    body: refund
      ? `For ${order.itemName}. Send it from Refunds, with the reference.`
      : `In place of the ${rupees(credit.amountMinor)} refund on ${order.itemName}. It is in their wallet; nothing more to send.`,
    link: '/shop?tab=refunds',
  });
  await orderMessage(repository, order, 'buyer', refund
    ? `I'd like the ${rupees(credit.amountMinor)} back as a refund for "${order.itemName}", please.`
    : `I'll take the ${rupees(offer)} store credit for "${order.itemName}". Thank you!`,
  refund ? { href: '/shop?tab=refunds', label: 'Send the refund' } : undefined);
  return json(200, { order: seenBy(saved, user.id), credit });
}

/**
 * GET /api/me/refunds - every refund owed to or sent to this buyer.
 *
 * Their side of the Refunds screen: what each one is for, what has come
 * back and when, what is still owed, and anything waiting on them to say
 * whether it arrived.
 */
async function myRefunds(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const everything = await repository.listOrdersForBuyer(user.id);
  const orders = everything.filter((order) => (order.credits ?? []).length > 0);
  const asking = everything.filter((order) => order.detailsCheck?.requestedAt && !order.detailsCheck.confirmedAt);
  const sellers = new Map((await repository.listUsersByIds([...new Set([...orders, ...asking].map((order) => order.sellerId))]))
    .map((seller) => [seller.id, seller]));
  const refunds = orders.flatMap((order) => (order.credits ?? []).map((credit) => {
    const seller = sellers.get(order.sellerId);
    return {
      orderId: order.id,
      itemName: order.itemName,
      currency: order.currency,
      sellerName: seller?.sellerProfile?.storefrontName ?? seller?.displayName ?? 'Seller',
      sellerId: order.sellerId,
      creditId: credit.id,
      origin: credit.origin ?? 'overpaid',
      reason: credit.reason ?? null,
      createdAt: credit.createdAt,
      amountMinor: credit.amountMinor,
      refundedMinor: credit.refundedMinor,
      leftMinor: creditLeft(credit),
      status: credit.status,
      pendingRefund: credit.pendingRefund ?? null,
      storeCreditOfferMinor: credit.storeCreditOfferMinor ?? null,
      chosen: credit.chosen ?? null,
      log: credit.refundLog ?? [],
      applications: credit.applications ?? [],
    };
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const me = await repository.getUserById(user.id);
  return json(200, {
    refunds,
    /** Refunds from artists, answered on their own order pages. */
    studioRefunds: await studioRefundsFor(repository, user.id, everything),
    hasDetails: Boolean(me?.reversalDetails),
    /** Sellers waiting on this buyer to add or confirm their details before they can refund. */
    detailsRequests: asking.map((order) => {
      const seller = sellers.get(order.sellerId);
      return {
        orderId: order.id,
        itemName: order.itemName,
        sellerName: seller?.sellerProfile?.storefrontName ?? seller?.displayName ?? 'Seller',
        requestedAt: order.detailsCheck!.requestedAt,
      };
    }),
  });
}

/**
 * A cancelled order's reversal is done once its refund has all come back.
 *
 * The same ending `submitReversal` writes - `Cancelled + Reversed`, with the
 * buyer's answer already recorded because it is the answer that finished it -
 * just reached through Refunds instead, possibly in several part-payments.
 */
function finishReversalIfRefunded(order: Order, reference: string | null, at: string): void {
  if (order.status !== 'payment_reversal_pending') return;
  // More the buyer says they sent is unanswered: if it arrived, it is owed back too.
  if (order.paymentStatus === 'claimed') return;
  const cancelled = reversalCredit(order);
  if (!cancelled || creditLeft(cancelled) > 0 || cancelled.status === 'refund_pending') return;
  order.status = 'cancelled_reversed';
  order.paymentStatus = 'refunded';
  if (order.reversal) {
    order.reversal = {
      ...order.reversal,
      reference: order.reversal.reference ?? reference,
      reversedAt: at,
      reversedBy: cancelled.refundedBy,
      amountMinor: cancelled.refundedMinor,
      buyerResponse: 'received',
      buyerRespondedAt: at,
    };
  }
  note(order, `Payment reversed — ${rupees(cancelled.refundedMinor)}`, order.buyerId);
}

/**
 * POST /api/orders/{id}/credit-ack - the buyer answers whether the returned money arrived.
 *
 * Yes writes the refund into the payments and closes the credit. No puts it
 * back in the seller's hands, keeps a record that this return was denied, and
 * tells the seller - the extra payment is still theirs to send again.
 */
async function ackCreditRefund(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (!actionsFor(order, user.id).includes('ack_credit_refund')) {
    return error(409, 'nothing_to_confirm', 'No returned payment is waiting on you.');
  }
  const body = await bodyOf<{ creditId: string; received: boolean }>(request);
  if (typeof body.received !== 'boolean') return error(400, 'invalid_request', 'Say whether it arrived.');

  const now = new Date().toISOString();
  let total = 0;
  let reference: string | null = null;
  order.credits = (order.credits ?? []).map((credit) => {
    if (credit.status !== 'refund_pending' || !credit.pendingRefund) return credit;
    if (body.creditId && credit.id !== body.creditId) return credit;
    const sent = credit.pendingRefund;
    total += sent.amountMinor;
    reference = reference ?? sent.reference;
    const refundLog = (credit.refundLog ?? []).map((entry) => (entry.status === 'awaiting'
      ? { ...entry, status: body.received ? 'received' as const : 'not_received' as const, answeredAt: now }
      : entry));
    if (!body.received) {
      return {
        ...credit, status: 'open', pendingRefund: null, refundLog,
        refundDenials: [...(credit.refundDenials ?? []), { at: now, amountMinor: sent.amountMinor }],
      };
    }
    const next = { ...credit, refundedMinor: credit.refundedMinor + sent.amountMinor, refundedAt: now, refundedBy: sent.sentBy, pendingRefund: null, refundLog };
    return { ...next, status: creditLeft(next) > 0 ? 'open' : 'refunded' };
  });
  if (total === 0) return error(404, 'not_found', 'No such returned payment on this order.');

  if (body.received) {
    record(order, { kind: 'refund', method: methodOf(order), amountMinor: total, reference, recordedBy: user.id });
    note(order, 'Buyer confirmed the refund arrived.', user.id);
    finishReversalIfRefunded(order, reference, now);
  } else {
    note(order, `Buyer says the refunded ${rupees(total)} has not arrived.`, user.id);
  }
  order.updatedAt = now;
  const saved = await repository.updateOrder(order);

  const named = await orderNames(repository, order);
  await notify(repository, [order.sellerId], {
    kind: 'credit_refund_answered',
    title: body.received
      ? `${named.buyer} got the ${rupees(total)} refund from ${named.forShop}`
      : `${named.buyer} says the ${rupees(total)} refund from ${named.forShop} has not arrived`,
    body: order.itemName,
    link: `/order/${order.id}`,
  });
  if (!body.received) {
    const [buyer, seller] = await Promise.all([repository.getUserById(order.buyerId), repository.getUserById(order.sellerId)]);
    if (buyer && seller) {
      await systemMessage(repository, buyer, seller,
        `The ${rupees(total)} you said you returned for "${order.itemName}" has not reached me yet. Could you check and send it again?`, order.sellerId);
    }
  }

  return json(200, { order: seenBy(saved, user.id), answeredMinor: total, received: body.received });
}

/**
 * POST /api/orders/{id}/credit-apply - move an extra payment onto another of the buyer's orders.
 *
 * The money never left the seller, so nothing needs confirming: it is written
 * as a dated `credit` payment on the order it pays towards, and as a moved
 * amount on the credit it came from. Only onto the same buyer's orders from
 * the same shop, and never more than that order still owes.
 */
async function applyCredit(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const source = found.order;
  if (!actionsFor(source, user.id).includes('refund_credit')) {
    return error(409, 'nothing_to_apply', 'There is no extra payment on this order to move.');
  }
  const body = await bodyOf<{ creditId: string; targetOrderId: string; amountMinor: number }>(request);
  const credit = (source.credits ?? []).find((entry) => creditIsLive(entry) && (!body.creditId || entry.id === body.creditId));
  if (!credit) return error(404, 'not_found', 'No such extra payment on this order.');

  if (!body.targetOrderId || body.targetOrderId === source.id) {
    return error(400, 'invalid_target', 'Choose another of this buyer\'s orders to put it towards.');
  }
  const target = await repository.getOrder(body.targetOrderId);
  if (!target || target.sellerId !== source.sellerId || target.buyerId !== source.buyerId) {
    return error(404, 'not_found', 'That order is not one of this buyer\'s from your shop.');
  }
  // Nor onto one being reversed, whose refund would not grow with it, nor an
  // item still in the buyer's cart, which is not an order until they place it.
  const takesMoney = (order: Order) => !isStopped(order.status) && order.placedAt !== null && order.paymentStatus !== 'claimed';
  if (!takesMoney(target)) return error(409, 'not_payable', `${target.itemName} cannot take a payment right now.`);
  const owing = orderMoney(target).outstandingMinor;
  const available = creditLeft(credit);
  const amount = Math.min(available, owing, Math.round(Number(body.amountMinor) || available));
  if (amount <= 0) return error(409, 'nothing_owed', `${target.itemName} has nothing left to pay.`);

  const now = new Date().toISOString();
  const before = structuredClone({ status: source.status, paymentStatus: source.paymentStatus, reversal: source.reversal, creditStatus: credit.status });
  const pay = (order: Order): Order | null => {
    if (!takesMoney(order) || orderMoney(order).outstandingMinor < amount) return null;
    order.paymentMethod = order.paymentMethod ?? methodOf(source);
    record(order, { kind: 'credit', method: methodOf(order), amountMinor: amount, recordedBy: user.id });
    statusFromMoney(order);
    if (order.status === 'pending_payment') {
      order.status = 'confirmed';
      order.accepted = true;
      order.acceptedAt = order.acceptedAt ?? now;
    }
    order.updatedAt = now;
    return order;
  };

  source.credits = (source.credits ?? []).map((entry) => {
    if (entry.id !== credit.id) return entry;
    const next = {
      ...entry,
      appliedMinor: (entry.appliedMinor ?? 0) + amount,
      applications: [...(entry.applications ?? []), { orderId: target.id, itemName: target.itemName, amountMinor: amount, at: now }],
    };
    return { ...next, status: creditLeft(next) > 0 ? entry.status : 'applied' };
  });
  note(source, `💰 ${rupees(amount)} of the refund moved to "${target.itemName}".`, user.id);
  // A cancelled order whose money has all gone somewhere - back, or onto
  // another order - has nothing left to reverse.
  const cancelledLeft = reversalCredit(source);
  if (source.status === 'payment_reversal_pending' && cancelledLeft && creditLeft(cancelledLeft) === 0
    && cancelledLeft.status !== 'refund_pending') {
    if (cancelledLeft.refundedMinor > 0) finishReversalIfRefunded(source, null, now);
    else {
      source.status = 'cancelled';
      note(source, 'Cancelled — the payment was moved to another order instead of being reversed.', user.id);
    }
  }
  source.updatedAt = now;

  // Taken off the one order first, so the same credit cannot be moved twice,
  // then put on the other. Money landing on that one at the same moment only
  // means looking again; if it no longer owes this much, the credit goes back.
  let savedSource = await repository.updateOrder(source);
  const savedTarget = await changeOrder(repository, target.id, pay).catch((err: unknown) => {
    if (err instanceof StaleWriteError) return null;
    throw err;
  });
  if (!savedTarget) {
    savedSource = await changeOrder(repository, source.id, (order) => {
      const undone = {
        ...order,
        ...(order.status === savedSource.status ? { status: before.status, paymentStatus: before.paymentStatus, reversal: before.reversal } : {}),
        credits: (order.credits ?? []).map((entry) => (entry.id !== credit.id ? entry : {
          ...entry,
          appliedMinor: Math.max(0, (entry.appliedMinor ?? 0) - amount),
          applications: (entry.applications ?? []).filter((moved) => !(moved.orderId === target.id && moved.at === now)),
          status: entry.status === 'applied' ? before.creditStatus : entry.status,
        })),
        updatedAt: new Date().toISOString(),
      };
      note(undone, `💰 The ${rupees(amount)} came back: "${target.itemName}" could not take it.`, user.id);
      return undone;
    }) ?? savedSource;
    return error(409, 'changed_meanwhile', `${target.itemName} changed at the same moment, so nothing was moved. Reload and try again.`);
  }
  await preOrderMoneyMoved(repository, [savedSource, savedTarget]);

  const named = await orderNames(repository, source);
  await notify(repository, [source.buyerId], {
    kind: 'credit_applied',
    title: `${named.shop} put ${rupees(amount)} of your credit towards ${gistOf(target.itemName, 'an order', 40)}`,
    body: `Extra you paid on ${source.itemName}`,
    link: `/order/${target.id}`,
  });

  return json(200, { source: savedSource, target: savedTarget, appliedMinor: amount });
}

/**
 * POST /api/orders/{id}/credit-hold - keep an extra payment as credit for the buyer's future orders.
 *
 * Nothing moves. It only records the seller's decision, so the buyer knows
 * their money is being kept rather than forgotten, and so the Extra payments
 * list can tell a considered hold from one nobody has looked at yet.
 */
async function holdCredit(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (!actionsFor(order, user.id).includes('refund_credit')) {
    return error(409, 'nothing_to_hold', 'There is no extra payment on this order.');
  }
  const body = await bodyOf<{ creditId: string }>(request);
  let total = 0;
  order.credits = (order.credits ?? []).map((credit) => {
    if (credit.status !== 'open' || (body.creditId && credit.id !== body.creditId)) return credit;
    total += creditLeft(credit);
    return { ...credit, status: 'held' };
  });
  if (total === 0) return error(404, 'not_found', 'No undecided extra payment on this order.');

  // A cancelled order's money kept as credit is not reversed: the order ends
  // there, as it does when the money is moved onto another order.
  const fromCancel = reversalCredit(order)?.status === 'held';
  if (fromCancel && order.status === 'payment_reversal_pending') {
    order.status = 'cancelled';
    note(order, `Cancelled — ${rupees(total)} kept as credit for the buyer's future orders instead of being reversed.`, user.id);
  } else {
    note(order, `💰 Extra payment of ${rupees(total)} kept as credit for the buyer's future orders.`, user.id);
  }
  order.updatedAt = new Date().toISOString();
  const saved = await repository.updateOrder(order);

  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'credit_applied',
    title: fromCancel
      ? `${named.shop} kept the ${rupees(total)} from your cancelled order as credit`
      : `${named.shop} kept your extra ${rupees(total)} as credit`,
    body: `It goes towards your next order with them. (${order.itemName})`,
    link: `/order/${order.id}`,
  });

  return json(200, { order: seenBy(saved, user.id), heldMinor: total });
}


/**
 * POST /api/orders/{id}/flag-dispute - either side raises a dispute from the order.
 *
 * Two ways in. With a `subject`: the side that paid disputes the other side
 * saying the money never came - the subject has to be one `disputeSubjects`
 * offers them, so a rejection can only be disputed by the person who paid,
 * and only once. Without one: a dispute about anything else, which needs a
 * reason because otherwise there is nothing on record to work from.
 *
 * Either way it becomes an ordinary dispute record - the same one a
 * protection claim is - with its own page to talk it through, withdraw it, or
 * ask Figmark to step in. Only a held-payment dispute can settle by moving money.
 */
async function flagDispute(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  const side = sideOf(order, user.id)!;

  // A checkout the buyer has not gone ahead with is nobody's business but
  // theirs: the seller cannot see it, so a dispute over it could never be
  // answered - and would still have cost the dispute fee.
  if (!isPlaced(order)) {
    return error(409, 'not_placed', 'This order has not been placed yet, so there is nothing to dispute. Remove it from your cart instead.');
  }

  const body = await bodyOf<{ subject?: string; reason?: string; reasonCode?: string; managerId?: string; evidence?: { url?: string; caption?: string }[] }>(request);
  if (!body || typeof body !== 'object') return error(400, 'invalid_body', 'Request body must be JSON.');
  // What went wrong, picked from the raiser's side's list; anything else is "something else".
  const reasonCode: DisputeReason = (reasonsFor(side) as readonly string[]).includes(body.reasonCode ?? '')
    ? body.reasonCode as DisputeReason : 'other';
  if (!body.subject && nothingAtStake(order)) {
    return error(409, 'nothing_at_stake', 'Nothing has been paid or sent on this order yet, so there is nothing to dispute. Message the other side instead.');
  }
  // The seller gets a few days after the money is sent to accept, ship or
  // answer before the order as a whole can be taken to a manager.
  const opensAt = body.subject ? null : disputeOpensAt(order);
  if (opensAt) {
    return error(409, 'too_early', `The seller has until ${new Date(opensAt).toUTCString().slice(5, 16)} to act on this order. If they have not by then, you can raise a dispute. Message them in the meantime.`);
  }

  // While buyer protection still holds the money, every complaint about the
  // purchase goes through the protection claim: it is free, it freezes the
  // payment Figmark holds, and the manager assigned to it hears it. A paid "general" dispute
  // here would leave the money on its auto-release clock and block the
  // buyer's own claim.
  if (order.protection && order.hold.state === 'held') {
    return error(409, 'use_protection_claim', 'This purchase is still under buyer protection. Open a protection claim on the order instead - it is free and holds the payment until it is settled.');
  }
  const typed = typeof body.reason === 'string' ? words(body.reason, REASON_MAX) || null : null;
  if (typed && typed.length > 2000) return error(400, 'too_long', 'Keep it under 2000 characters.');

  let topic: DisputeTopic = 'general';
  let subject: string | undefined;
  let amountMinor: number | null = null;
  let reason: string;
  // A payment dispute without a subject is about the payment the seller
  // turned down, when there is one still to dispute: the same record the
  // "Dispute this" beside it raises.
  if (!body.subject && reasonCode === 'payment_not_accepted') {
    body.subject = disputeSubjects(order, user.id).find((entry) => entry.kind === 'payment_rejected')?.subject;
  }
  if (body.subject) {
    const offered = disputeSubjects(order, user.id).find((entry) => entry.subject === body.subject);
    if (!offered) return error(409, 'not_disputable', 'There is nothing of yours to dispute there, or it is already disputed.');
    ({ kind: topic, subject, amountMinor } = offered);
    reason = typed ? `${offered.label}. ${typed}` : `${offered.label}.`;
  } else {
    if (!typed || typed.length < 4) return error(400, 'no_reason', 'Say what the dispute is about.');
    reason = typed;
  }

  const evidence = (Array.isArray(body.evidence) ? body.evidence : []).slice(0, 8).flatMap((entry) => {
    const url = String(entry?.url ?? '').trim();
    if (!/^https?:\/\/\S+$/i.test(url) && !/^\/api\/photos\/[\w.%-]+$/.test(url)) return [];
    return [{ url, blobName: null, caption: String(entry?.caption ?? '').slice(0, 200), uploadedBy: user.id, uploadedAt: new Date().toISOString() }];
  });

  // Raised with a community manager of the raiser's choosing (or the
  // system's, if they left it), and paid through the gateway - unless the
  // purchase is still protected, when its holder hears it for free.
  const { dispute, order: saved } = await openDisputeRecord(repository, order, {
    raisedBy: user.id, side, topic, subject, reasonCode, reason, amountMinor, evidence,
    managerId: body.managerId ?? null,
  }, (fresh) => note(fresh, `⚖️ Dispute raised by the ${side} — ${DISPUTE_TOPIC_LABELS[topic]}${typed ? `: ${typed}` : ''}`, user.id));

  return json(201, { order: seenBy(saved, user.id), dispute });
}

/**
 * GET /api/me/disputes - every dispute this person is a party to.
 *
 * Split the way they will be worked: the ones on things they bought, the ones
 * on their store's sales, and the ones about everything else - reviews,
 * comments, posts, people. Read from the dispute records themselves, so the
 * status shown is the dispute's own, and every row opens the one page where
 * the three-way thread is.
 */
async function myDisputes(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const [bought, sold, mine] = await Promise.all([
    repository.listOrdersForBuyer(user.id),
    repository.listOrdersForSeller(user.id),
    repository.listDisputesForParty(user.id),
  ]);
  const disputes = await Promise.all(mine.map((dispute) => bringUpToDate(repository, dispute)));
  const orders = new Map([...bought, ...sold].map((order) => [order.id, order]));
  const people = new Map((await repository.listUsersByIds([
    ...new Set([
      ...bought.map((order) => order.sellerId), ...sold.map((order) => order.buyerId),
      ...disputes.flatMap((dispute) => [dispute.raisedBy, dispute.againstUserId]),
    ]),
  ])).map((person) => [person.id, person]));
  const nameOf = (id: string) => {
    const person = people.get(id);
    return person?.sellerProfile?.storefrontName ?? person?.displayName ?? 'Someone';
  };

  const row = (dispute: Dispute, order: Order | null) => {
    const topic = dispute.topic ?? 'held_payment';
    const counterparty = dispute.raisedBy === user.id ? dispute.againstUserId : dispute.raisedBy;
    const round = currentRound(dispute);
    return {
      id: dispute.id,
      orderId: order?.id ?? null,
      itemName: order?.itemName ?? dispute.subjectRef?.excerpt.slice(0, 80) ?? 'Dispute',
      currency: order?.currency ?? 'INR',
      counterpartyName: sideName(dispute, people.get(counterparty)),
      topic,
      label: dispute.subjectRef ? DISPUTE_SUBJECT_LABELS[dispute.subjectRef.type] : DISPUTE_TOPIC_LABELS[topic],
      amountMinor: dispute.amountMinor ?? (order && topic === 'held_payment' ? order.hold.amountMinor : null),
      reason: dispute.reason,
      raisedAt: dispute.createdAt,
      raisedByMe: dispute.raisedBy === user.id,
      raisedBySide: dispute.raisedSide,
      status: dispute.status,
      round: round?.n ?? null,
      managerName: round?.managerName ?? null,
      result: dispute.result ?? null,
    };
  };

  type Row = ReturnType<typeof row>;
  const asBuyer: Row[] = [];
  const asStore: Row[] = [];
  const community: Row[] = [];
  for (const dispute of disputes) {
    if (dispute.subjectRef) {
      community.push(row(dispute, null));
      continue;
    }
    const order = orders.get(dispute.orderId) ?? null;
    if (!order) continue;
    (order.buyerId === user.id ? asBuyer : asStore).push(row(dispute, order));
  }
  const newest = (a: { raisedAt: string }, b: { raisedAt: string }) => b.raisedAt.localeCompare(a.raisedAt);

  // What a new dispute could be raised on: their recent orders, either side.
  const choices = [
    ...bought.map((order) => ({ id: order.id, itemName: order.itemName, side: 'buyer' as const, counterpartyName: nameOf(order.sellerId), counterpartyId: order.sellerId, protectedNow: Boolean(order.protection && (order.hold.state === 'held' || order.hold.state === 'disputed')), createdAt: order.createdAt })),
    ...sold.map((order) => ({ id: order.id, itemName: order.itemName, side: 'seller' as const, counterpartyName: people.get(order.buyerId)?.displayName ?? 'Someone', counterpartyId: order.buyerId, protectedNow: Boolean(order.protection && (order.hold.state === 'held' || order.hold.state === 'disputed')), createdAt: order.createdAt })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 80);

  return json(200, {
    asBuyer: asBuyer.sort(newest),
    asStore: asStore.sort(newest),
    community: community.sort(newest),
    orders: choices,
  });
}

export const payRoute = handler(pay);
export const payMoreRoute = handler(payMore);
export const refundCreditRoute = handler(refundCredit);
export const ackCreditRefundRoute = handler(ackCreditRefund);
export const applyCreditRoute = handler(applyCredit);
export const holdCreditRoute = handler(holdCredit);
export const startRefundRoute = handler(startRefund);
export const offerMoreCreditRoute = handler(offerMoreCredit);
export const chooseOfferRefundRoute = handler(chooseOfferRefund);
export const flagDisputeRoute = handler(flagDispute);
export const myDisputesRoute = handler(myDisputes);
export const myRefundsRoute = handler(myRefunds);
/**
 * GET /api/me/pending-reviews - what this person still owes a review on, and
 * what they still have to confirm arrived.
 *
 * Only recent trades: a review is worth most while the trade is fresh, so the
 * app asks for a week after an order completes and then lets go. Both sides
 * are asked - a seller reviews their buyer too, and both climb for it.
 */
async function pendingReviews(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const since = Date.now() - REVIEW_ASK_DAYS * 86_400_000;
  const [bought, sold] = await Promise.all([repository.listOrdersForBuyer(user.id), repository.listOrdersForSeller(user.id)]);
  const mine = [...bought, ...sold.filter((order) => order.buyerId !== user.id)].filter((order) => order.placedAt !== null);

  const recent = mine.filter((order) => order.completedAt && Date.parse(order.completedAt) >= since && !isStopped(order.status));
  const awaiting = await Promise.all(recent.map(async (order) => ({
    order, reviews: await repository.listReviewsForOrder(order.id),
  })));
  const unrated = awaiting.filter(({ order, reviews }) => !isOpenUnpaid(order) && !awaitingBuyerConfirm(order)
    && !reviews.some((entry) => entry.authorId === user.id));
  // Nobody is asked to rate a shop they work for: it would be refused.
  const shops = new Map((await repository.listUsersByIds([...new Set(unrated.map(({ order }) => order.sellerId))])).map((shop) => [shop.id, shop]));
  const owed = unrated.filter(({ order }) => {
    const shop = shops.get(order.sellerId);
    return order.buyerId !== user.id || !shop || !workedForWhen(shop, user.id, 'shop', order.placedAt ?? order.createdAt);
  });

  // Delivered, but the buyer has not said it arrived: nothing can be reviewed
  // until they do. The app asks about each one again and again - received,
  // not received yet, or a dispute - until it is answered or closes itself.
  // From the third day after dispatch the buyer is asked too, delivered or not.
  const askFrom = Date.now() - CONFIRM_PROMPT_AFTER_DAYS * 86_400_000;
  const dispatchedLongAgo = (order: Order) => {
    const sent = order.checkpoints?.dispatched ?? order.completedAt;
    return Boolean(sent) && Date.parse(sent!) <= askFrom;
  };
  const toConfirm = bought.filter((order) => (order.status === 'delivered' || (order.status === 'shipped' && dispatchedLongAgo(order))) && !order.receivedAt
    && (order.hold.state === 'held' || awaitingBuyerConfirm(order)) && !isStopped(order.status)
    && actionsFor(order, user.id).includes('confirm'));
  const releaseDays = toConfirm.length > 0 ? await autoReleaseDays(repository) : 0;

  const listings = new Map<string, Awaited<ReturnType<typeof repository.getListing>>>();
  for (const order of [...owed.map(({ order }) => order), ...toConfirm]) {
    if (!listings.has(order.listingId)) listings.set(order.listingId, await repository.getListing(order.listingId));
  }
  const photoOf = (order: Order) =>
    listings.get(order.listingId)?.photos?.[0]?.thumbUrl ?? listings.get(order.listingId)?.photos?.[0]?.url ?? null;
  // Parcels with a forwarder: dispatched three days or more (or marked delivered by
  // them) and not yet confirmed, and delivered ones not yet rated.
  const parcels = (await repository.listServiceRequestsBy(user.id))
    .filter((row) => row.kind === 'forwarder' && row.billing === 'arrival');
  const parcelLink = (row: ServiceRequest) => `/services/requests/${row.kind}/${row.ownerId}/${row.id}`;
  const parcelName = (row: ServiceRequest) => `Parcel ${awbOn(row) || row.number} · ${row.storeName}`;
  const parcelConfirm = parcels.filter((row) => row.status === 'shipped' && row.tracking
    && (row.storeDeliveredAt || Date.parse(row.tracking.at) <= askFrom));
  const parcelOwed = parcels.filter((row) => row.status === 'delivered' && !row.review
    && Date.parse(row.updatedAt) >= since);
  return json(200, {
    pending: [...owed.map(({ order }) => ({
      orderId: order.id,
      itemName: order.itemName,
      photoUrl: photoOf(order),
      side: order.buyerId === user.id ? 'buyer' : 'seller',
      completedAt: order.completedAt,
    })), ...parcelOwed.map((row) => ({
      orderId: row.id,
      itemName: parcelName(row),
      photoUrl: null,
      side: 'buyer' as const,
      completedAt: row.updatedAt,
      link: parcelLink(row),
      parcel: { kind: row.kind, ownerId: row.ownerId, id: row.id },
    }))],
    toConfirm: [...toConfirm.map((order) => ({
      orderId: order.id,
      itemName: order.itemName,
      photoUrl: photoOf(order),
      /** Confirming also releases money Figmark holds. */
      held: order.hold.state === 'held',
      holdMinor: order.hold.state === 'held' ? order.hold.amountMinor : 0,
      currency: order.currency,
      closesAt: closesAt(order, releaseDays),
      canNotReceive: actionsFor(order, user.id).includes('not_received'),
      notReceivedCount: order.notReceived?.length ?? 0,
    })), ...parcelConfirm.map((row) => ({
      orderId: row.id,
      itemName: parcelName(row),
      photoUrl: null,
      held: false,
      holdMinor: 0,
      currency: 'INR',
      closesAt: parcelClosesAt(row),
      canNotReceive: requestActions(row, 'customer').includes('not_received'),
      notReceivedCount: row.notReceived?.length ?? 0,
      storeSaysDelivered: Boolean(row.storeDeliveredAt),
      link: parcelLink(row),
      parcel: { kind: row.kind, ownerId: row.ownerId, id: row.id },
    }))],
    days: REVIEW_ASK_DAYS,
  });
}
export const pendingReviewsRoute = handler(pendingReviews);

export const claimPaymentRoute = handler(claimPayment);
export const holdForPaymentRoute = handler(holdForPayment);
/**
 * POST /api/orders/{id}/reject - the seller cannot serve this order.
 *
 * Every order on this marketplace is a promise made before anything moves: the
 * stock may have gone, the supplier may have pulled the line, the lot may not
 * fill. The seller needs a way to say so that is not silence, and the buyer
 * needs it to be a thing that happened rather than an order that quietly never
 * arrives.
 *
 * It puts back everything the order took: the stock, and the place it held in a
 * pre-order. Refused once money is being held, because that is a refund or a
 * dispute - different rules, different screen, and a held payment that can be
 * emptied by one side calling it off is not being held.
 */
/**
 * Put back what an order took. A called-off order that still holds a unit is
 * stock nobody can buy and a pre-order that can never fill.
 */
/**
 * Turn an order down and put what it held back on sale: the seller's "I can't
 * sell you this", and the end of an "I paid" the money never followed. Saves
 * the order; telling the buyer is the caller's, since why differs.
 */
async function releaseOrder(
  repository: Repo, order: Order, reason: string, actorId: string, now: string,
  told = `Seller could not serve this order: ${reason}`,
): Promise<void> {
  // Kept credit a booking spent goes back to the buyer's balance with this
  // seller; it was never money the buyer sent, so there is nothing to refund.
  const claimed = order.paymentStatus === 'claimed';
  const credit = await takeOffKeptCredit(repository, order, actorId);
  // Turning down an order the buyer already paid for counts as calling it off.
  const wasPaid = claimed || order.paymentStatus === 'paid' || orderMoney(order).paidMinor > 0;
  if (wasPaid && actorId === order.sellerId) order.sellerCancelledAt = now;
  order.status = 'rejected';
  // Said back to the buyer on the order itself, not only in the timeline.
  order.cancelReason = reason;
  // Any claim on it is answered by the same act: the order is off, so the
  // money - if it was sent - is going back rather than being confirmed.
  if (order.paymentClaim && !order.paymentClaim.decision) {
    order.paymentClaim.decision = 'denied';
    order.paymentClaim.decidedAt = now;
    order.paymentClaim.decidedReason = reason;
  }
  if (order.paymentStatus === 'paid' || order.paymentStatus === 'claimed') {
    order.paymentStatus = 'refunded';
  }
  order.updatedAt = now;
  note(order, told, actorId);
  await repository.updateOrder(order);
  await credit.giveBack();
  await repriceBasket(repository, order.sellerId, order.buyerId, 'cancelled', { actorId });

  await restock(repository, order, now);
  if (order.sellerCancelledAt) await noteSellerCancel(repository, order.sellerId).catch(() => null);
}

/**
 * A first sale and a hundredth earn the shop a badge for its page. Counted
 * from the orders it has accepted, so a sale undone and made again is
 * still one sale - and the badge, once given, stays.
 */
async function saleMilestones(repository: Repo, sellerId: string): Promise<void> {
  try {
    const accepted = (await repository.listOrdersForSeller(sellerId)).filter((entry) => entry.accepted).length;
    const reached = SALE_MILESTONES.filter((entry) => accepted >= entry.count);
    const top = reached[reached.length - 1];
    if (!top) return;
    const seller = await repository.getUserById(sellerId);
    // The shop's page, with the badge open; a shop with no handle yet gets its Sell tab.
    const page = badgePagePath(seller?.sellerProfile?.username, badgeIdOf(top.kind)) ?? '/shop?tab=storefront';
    // Every step reached is kept, so none is won twice; only the newest is news.
    for (const step of reached) {
      const last = step === top;
      await milestone(repository, sellerId, step, page, {
        quiet: !last,
        kind: 'shop_badge',
        open: page,
        body: last ? `Your shop reached ${SALE_TIER_NAMES[step.tier - 1]}. ${step.detail}. Tap to see it on your shop's page.` : undefined,
      });
    }
  } catch {
    /* A badge is a nicety; the order is what matters. */
  }
}

async function restock(repository: Repo, order: Order, now: string, units = true): Promise<void> {
  // Called off, so never a sale: its units come off "N sold" whether or not
  // they go back on the shelf.
  const wasCounted = order.soldCounted !== false;
  await syncSoldCount(repository, order);
  if (wasCounted && !order.soldCounted) await repository.updateOrder(order).catch(() => null);
  const listing = await repository.getListing(order.listingId);
  if (!listing) return;
  // Pieces go back on sale one by one: their crosses come off the photo.
  if (order.pieces?.length) {
    if (!units) return;
    const back = await repository.changeListing(listing.id, listing.sellerId, (current) =>
      ({ ...releasePieces(current, order.id), updatedAt: now }));
    if (back) await tellRestocked(repository, listing, back);
    return;
  }
  const back = await repository.updateListing({
    ...listing,
    quantityAvailable: listing.quantityAvailable + (units ? order.quantity : 0),
    status: units && listing.status === 'sold_out' ? 'active' : listing.status,
    preOrder: listing.preOrder
      ? {
          ...listing.preOrder,
          filledCount: Math.max(0, listing.preOrder.filledCount - order.quantity),
        }
      : null,
    updatedAt: now,
  });
  // Units handed back can put a sold-out item on sale again: whoever asked hears.
  await tellRestocked(repository, listing, back);
}

async function rejectOrder(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('reject')) {
    return error(409, 'cannot_reject', 'This order has gone too far to be called off here.');
  }

  let body: { reason?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const reason = words(body.reason, REASON_MAX);
  // Somebody is waiting on an item, and possibly on money they have already
  // sent. A rejection they cannot understand is one they cannot act on.
  if (reason.length < 4) {
    return error(400, 'no_reason', 'Say why, so the buyer knows where they stand.');
  }

  await releaseOrder(repository, order, reason, user.id, new Date().toISOString());
  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'order_rejected',
    title: `${named.shop} could not sell you ${gistOf(order.itemName, 'this item', 40)}`,
    body: reason,
    link: `/order/${order.id}`,
  });

  return json(200, { order: seenBy(order, user.id) });
}

/**
 * POST /api/orders/{id}/close - the seller closes a delivered order that was
 * never paid in full, saying why.
 *
 * Shipping on trust is allowed, so an order can be delivered and received
 * with money still owed; it stays open until that is paid. A seller who has
 * given up on being paid closes it here instead. Nothing is charged or
 * refunded: it records that the seller stopped waiting, and why, and the
 * buyer is told.
 */
async function closeOrder(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('close')) {
    return error(409, 'cannot_close', 'Only a delivered order that is still owed money can be closed here.');
  }
  let body: { reason?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const reason = (body.reason ?? '').trim().slice(0, 300);
  if (reason.length < 4) return error(400, 'no_reason', 'Say why you are closing it: the buyer is shown your reason.');

  const now = new Date().toISOString();
  const owed = owedMinor(order);
  order.closure = { at: now, by: user.id, reason, owedMinor: owed };
  order.completedAt = order.completedAt ?? now;
  order.updatedAt = now;
  note(order, `Closed by the seller with ${rupees(owed)} unpaid: ${reason}`, user.id);
  await repository.updateOrder(order);

  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'order_closed',
    title: `${named.shop} closed your order with ${rupees(owed)} unpaid`,
    body: reason,
    link: `/order/${order.id}`,
  });

  return json(200, { order: seenBy(order, user.id) });
}

export const closeOrderRoute = handler(closeOrder);
export const settleClaimRoute = handler(settleClaim);
export const rejectOrderRoute = handler(rejectOrder);
export const confirmRoute = handler(confirm);
export const notReceivedRoute = handler(notReceived);
export const unboxingRoute = handler(unboxing);
// One route, two verbs: POST writes your review, PUT changes it.
export const reviewRoute = handler((request: HttpRequest, context: InvocationContext) => (request.method === 'PUT' ? editReview(request, context) : review(request, context)));
export const orderStateRoute = handler(orderState);
export const checkoutRoute = handler(checkout);

/**
 * Sends one message as the platform speaking for `from`, to `to`.
 *
 * The same `Message` shape the ordinary inbox writes, so it shows up in the
 * same thread a person would message this counterparty from by hand - a
 * cancellation notice is not a different kind of conversation, it is one more
 * message in the one they already have (or the start of it, if they do not).
 * Falls back to the account id as a handle for whichever side has not
 * claimed a username yet, so a system message never fails to send for want
 * of one.
 */
async function systemMessage(repository: Repo, from: User, to: User, body: string, sellerId: string): Promise<void> {
  // The order's seller speaks as their storefront, not as the person behind it:
  // the buyer bought from the shop, and the shop's inbox is where the seller
  // (and anyone helping run it) will look for the reply.
  const party = (user: User) => keptVoice(orderVoice(user, sellerId));
  const fromParty = party(from);
  const toParty = party(to);
  const now = new Date().toISOString();
  const message: Message = {
    id: `msg_${randomUUID().slice(0, 12)}`,
    threadId: threadIdFor(fromParty.handle, toParty.handle),
    from: fromParty,
    to: toParty,
    body,
    readAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await repository.sendMessage(message);
}

/**
 * POST /api/orders/{id}/cancel - the seller calls off an order already
 * accepted or placed.
 *
 * Two very different endings, decided by whether any money has moved. Nothing
 * paid: the order is simply `cancelled`, once the seller has said why and
 * been prompted to tell the buyer directly. Something paid: cancelling alone
 * would leave the buyer's money with nobody accountable for it, so instead the
 * order becomes `payment_reversal_pending` and stays there until the reversal
 * is recorded - see `submitReversal`.
 */
/**
 * Takes an item out of the cart: a Buy that was never paid or booked. The
 * seller was never told, so it simply goes, and anything set aside while the
 * buyer was paying goes back on sale.
 * With `save`, the item is kept on the buyer's Saved list instead.
 */
async function discardCheckout(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const order = await repository.getOrder(request.params.id ?? '');
  if (!order || order.buyerId !== user.id) return error(404, 'not_found', 'Nothing like that in your cart.');
  if (order.placedAt !== null) return error(409, 'already_placed', 'That is an order now, not a cart item.');

  let body: { save?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  let saved = false;
  if (body.save) {
    saved = (await repository.listLikedListingIds(user.id)).includes(order.listingId)
      || (await repository.toggleLike(user.id, order.listingId));
  }
  // Anything set aside while they were paying goes straight back on sale.
  await releaseHold(repository, order);
  await repository.deleteOrder(order);
  await repriceBasket(repository, order.sellerId, order.buyerId, 'cancelled', { actorId: user.id });
  return json(200, { removed: order.id, saved });
}

async function cancelOrder(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('cancel')) {
    return error(409, 'cannot_cancel', 'This order cannot be cancelled here.');
  }

  let body: { reason?: string; message?: string; restock?: boolean; spot?: { to?: string; payDays?: number } };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const reason = words(body.reason, REASON_MAX);
  if (reason.length < 4) return error(400, 'no_reason', 'Say why, so the buyer knows where they stand.');
  // A seller cancelling a pre-order booking says where its spot goes: to the
  // people next on the waitlist, with days to pay, or back open for booking.
  const offerWaitlist = body.spot?.to === 'waitlist';
  const payDays = Number(body.spot?.payDays ?? 2);
  if (offerWaitlist && !(Number.isInteger(payDays) && payDays >= 1 && payDays <= 7)) {
    return error(400, 'invalid_pay_days', 'Give the waitlist between 1 and 7 days to pay.');
  }
  const freed = user.id === order.sellerId ? await freedSpots(repository, order) : null;

  const buyer = await repository.getUserById(order.buyerId);
  const seller = await repository.getUserById(order.sellerId);

  // Whether the unit goes back on sale is the seller's call: it may be
  // damaged, lost or sold elsewhere. A parcel already on its way never is.
  // The order's pre-order place is freed either way.
  const shippedOut = order.status === 'shipped';
  // Store credit spent on it goes back as credit, with the time it was held; the rest is a refund.
  const credit = await takeOffStoreCredit(repository, order, user.id);
  let owed = callOffOrder(order, reason, user.id);
  // A buyer who closed their account gave this up when they did.
  if (owed > 0 && !buyer && await giveUpIfBuyerGone(repository, order)) owed = 0;
  if (user.id === order.sellerId) order.sellerCancelledAt = new Date().toISOString();
  await repository.updateOrder(order);
  await credit.giveBack();
  if (order.sellerCancelledAt) await noteSellerCancel(repository, order.sellerId).catch(() => null);
  await restock(repository, order, new Date().toISOString(), body.restock === true && !shippedOut);
  // The rest of this buyer's basket loses whatever this item was earning it.
  await repriceBasket(repository, order.sellerId, order.buyerId, 'cancelled', { actorId: user.id });
  const offered = await placeFreedSpots(repository, order, freed, offerWaitlist ? payDays : null, user.id);

  if (owed <= 0) {
    const named = await orderNames(repository, order);
    await notify(repository, [order.buyerId], {
      kind: 'order_cancelled',
      title: `${named.shop} cancelled your order`,
      body: `${order.itemName}: ${reason}`,
      link: `/order/${order.id}`,
    });
    if (buyer && seller) {
      const text = words(body.message, NOTE_TO_BUYER_MAX)
        || `Your order for ${order.itemName} has been cancelled: ${reason}`;
      await systemMessage(repository, seller, buyer, text, order.sellerId);
    }
    return json(200, { order: seenBy(order, user.id), offered });
  }

  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'payment_reversal_pending',
    title: `${named.shop} cancelled your order and is returning ${rupees(owed)}`,
    body: `${order.itemName}: ${reason}`,
    link: `/order/${order.id}`,
  });

  const needsDetails = Boolean(buyer && !buyer.reversalDetails);
  if (needsDetails) {
    await notify(repository, [order.buyerId], {
      kind: 'reversal_details_needed',
      title: `Tell ${named.shop} where to send your ${rupees(owed)}`,
      body: `Add your payment reversal details so the refund for ${order.itemName} can go out.`,
      link: '/wallet?tab=details',
    });
  }
  // The seller's own words always reach the buyer, whether or not they still owe us their details.
  if (buyer && seller) {
    const text = words(body.message, NOTE_TO_BUYER_MAX)
      || `Your order for ${order.itemName} is being cancelled and your payment of ${rupees(owed)} will be reversed`
        + (needsDetails ? '. Please update your Payment Reversal Details so we can send it back.' : `: ${reason}`);
    await systemMessage(repository, seller, buyer, text, order.sellerId);
  }

  return json(200, { order: seenBy(order, user.id), offered });
}

/**
 * Where the spots of a cancelled pre-order booking go. Offered to the waitlist
 * when the seller chose that - whoever is next and fits is accepted and given
 * `payDays` to pay, and any spot nobody fits stays open for booking. Otherwise
 * the count simply comes down and new buyers can book them. Returns how many
 * spots were offered; a failure here never undoes the cancellation.
 */
async function placeFreedSpots(repository: Repo, order: Order, freed: Awaited<ReturnType<typeof freedSpots>> | null, payDays: number | null, actorId: string): Promise<number> {
  if (!freed || freed.spots === 0) return 0;
  try {
    const listing = await repository.getListing(order.listingId);
    if (!listing?.preOrder) return 0;
    if (payDays !== null && freed.offerable > 0) {
      const done = await sellerDecides(repository, listing, { action: 'offer', spots: freed.spots, payDays }, actorId);
      return 'refusal' in done ? 0 : freed.offerable;
    }
    await reconcilePreOrder(repository, listing, { actorId });
  } catch {
    // The next read settles the count; the waitlist can still be accepted by hand.
  }
  return 0;
}

/**
 * GET /api/orders/{id}/freed-spots - before a seller cancels a pre-order
 * booking: how many spots it frees, whether people on the waitlist fit them,
 * and whether new buyers could book them instead.
 */
async function freedSpotsOf(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  if (found.order.sellerId !== user.id) return error(403, 'forbidden', 'Only the seller decides where a spot goes.');
  return json(200, await freedSpots(repository, found.order));
}
export const freedSpotsRoute = handler(freedSpotsOf);

/**
 * POST /api/orders/{id}/reversal/request-details - the seller nudges a buyer
 * who has not filled in where to send a reversal.
 *
 * Notify-only: it changes nothing about the order, because the order is
 * already `payment_reversal_pending` and stays there until the buyer's
 * details actually exist. Separate from `cancelOrder` so the seller can ask
 * again without cancelling twice.
 */
async function requestReversalDetails(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('request_reversal_details')) {
    return error(409, 'not_applicable', 'Nothing on this order is owed back to the buyer.');
  }

  const body = await bodyOf<{ message: string }>(request);
  const buyer = await repository.getUserById(order.buyerId);
  const seller = await repository.getUserById(order.sellerId);
  if (!buyer || !seller) return error(404, 'not_found', 'Could not find both sides of this order.');

  const has = Boolean(buyer.reversalDetails);
  const text = words(body.message, NOTE_TO_BUYER_MAX)
    || (has
      ? `Before I refund you for "${order.itemName}", please check your Payment Reversal Details are up to date `
        + '(My wallet → Payment reversal details) and confirm them, or update them if anything has changed.'
      : `I need to refund you for "${order.itemName}". Please add your Payment Reversal Details `
        + '(My wallet → Payment reversal details) so I know where to send it.');
  await systemMessage(repository, seller, buyer, text, order.sellerId);

  const now = new Date().toISOString();
  order.detailsCheck = { requestedAt: now, requestedBy: user.id, confirmedAt: null };
  note(order, has ? 'Seller asked the buyer to confirm their payment reversal details.'
    : 'Seller asked the buyer to add their payment reversal details.', user.id);
  order.updatedAt = now;
  const saved = await repository.updateOrder(order);

  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'reversal_details_needed',
    title: has ? `${named.shop} asks you to confirm your refund details` : `${named.shop} needs your refund details`,
    body: `So they can refund you for ${order.itemName}.`,
    link: '/wallet?tab=details',
  });

  return json(200, { sent: true, order: saved });
}

/**
 * POST /api/orders/{id}/reversal/confirm-details - the buyer says "I've
 * updated my payment details".
 *
 * Just a fact recorded and a notice sent - the seller reads it on the order
 * and decides for themselves whether to retry `submitReversal`.
 */
async function confirmReversalDetails(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('confirm_reversal_details')) {
    return error(409, 'not_applicable', 'Nobody has asked you to confirm your details on this order.');
  }

  const buyer = await repository.getUserById(user.id);
  if (!buyer?.reversalDetails) {
    return error(400, 'no_details', 'Add your Payment Reversal Details first.');
  }

  const saved = await confirmDetailsOn(repository, order, buyer, new Date().toISOString());
  return json(200, { order: seenBy(saved, user.id) });
}

/**
 * The buyer's details are confirmed for this order - by the button, or by
 * saving them. Recorded on the order, on the timeline, and told to the
 * seller in a notification and a message, so they know they can refund now.
 */
export async function confirmDetailsOn(repository: Repo, order: Order, buyer: User, at: string): Promise<Order> {
  if (order.reversal) order.reversal = { ...order.reversal, buyerConfirmedDetailsAt: at };
  if (order.detailsCheck) order.detailsCheck = { ...order.detailsCheck, confirmedAt: at };
  order.updatedAt = at;
  note(order, 'Buyer confirmed their payment reversal details.', buyer.id);
  const saved = await repository.updateOrder(order);

  const named = await orderNames(repository, order);
  await notify(repository, [order.sellerId], {
    kind: 'reversal_details_updated',
    title: `${named.buyer} confirmed their refund details for ${named.forShop}`,
    body: `${order.itemName} · you can send the refund now`,
    link: '/shop?tab=refunds',
  });
  const seller = await repository.getUserById(order.sellerId);
  if (seller) {
    await systemMessage(repository, buyer, seller,
      `My payment reversal details are up to date for "${order.itemName}" — you can send the refund now.`, order.sellerId);
  }
  return saved;
}

/**
 * POST /api/orders/{id}/reversal/submit - the seller records the reversal
 * and marks it done.
 *
 * Refused until the buyer has somewhere to send the money: `Payment Reversal
 * Pending` must not silently become `Cancelled + Reversed` while there is
 * nowhere the reversal actually went. Combines what the spec calls out as
 * separate steps - entering the transaction details and confirming "Payment
 * Reversed" - into one action, because by the time the seller has typed the
 * proof in they have already done the work; a second button asking them to
 * confirm what they just entered adds a click without adding a check.
 */
async function submitReversal(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('submit_reversal')) {
    return error(409, 'not_applicable', 'This order is not waiting on a payment reversal.');
  }

  const buyer = await repository.getUserById(order.buyerId);
  if (!buyer?.reversalDetails) {
    return error(409, 'buyer_details_missing', 'The buyer has not added Payment Reversal Details yet.');
  }

  let body: { reference?: string; screenshot?: string; amountMinor?: number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const reference = words(body.reference, REFERENCE_MAX);
  const shot = await compactScreenshot(body.screenshot);
  if ('refusal' in shot) return shot.refusal;
  const { screenshot } = shot;
  if (!screenshot) {
    return error(400, 'no_screenshot', 'Attach a screenshot of the reversal. The transaction reference is optional.');
  }

  const reversal = order.reversal as NonNullable<Order['reversal']>;
  // Whatever Refunds has not already sent back - a reversal finished here
  // after a part-refund there must not pay the first part twice.
  const cancelled = reversalCredit(order);
  const owed = cancelled ? creditLeft(cancelled) : reversal.amountMinor;
  if (cancelled?.status === 'refund_pending') {
    return error(409, 'refund_pending', 'A refund on this order is waiting on the buyer. Let them answer first.');
  }
  // The reversal closes the order as refunded, so it is always all of it; a
  // part goes back from Refunds, which keeps count of what is left.
  if (body.amountMinor !== undefined && body.amountMinor !== null && Number(body.amountMinor) !== owed) {
    return error(400, 'wrong_amount', `${rupees(owed)} is owed back on this order. To send part of it, use Refunds.`);
  }
  const amountMinor = owed;
  const now = new Date().toISOString();
  if (cancelled) {
    order.credits = (order.credits ?? []).map((credit) => (credit.id !== cancelled.id ? credit : {
      ...credit,
      refundedMinor: credit.refundedMinor + amountMinor,
      refundedAt: now,
      refundedBy: user.id,
      status: 'refunded',
      refundLog: [...(credit.refundLog ?? []), {
        id: `rfd_${randomUUID().slice(0, 12)}`, amountMinor, reference: reference || null,
        sentAt: now, sentBy: user.id, status: 'awaiting', answeredAt: null,
      }],
    }));
  }

  // The refund itself goes through the same ledger every other payment does,
  // so `Total Paid` and the payment history never disagree with what this
  // screen says happened. The original payments stay exactly as they were.
  record(order, { kind: 'refund', method: methodOf(order), amountMinor, reference: reference || null, recordedBy: user.id });

  order.reversal = {
    ...reversal, reference: reference || null, screenshot: await keepInlineProof(screenshot, orderProof(order), user.id), reversedAt: now, reversedBy: user.id,
    amountMinor,
  };
  order.status = 'cancelled_reversed';
  order.paymentStatus = 'refunded';
  order.updatedAt = now;
  note(order, `Payment reversed — ${rupees(amountMinor)}`, user.id);
  await repository.updateOrder(order);
  // The refund went back: a warning for an overdue one can lift.
  await checkBehaviour(repository, order.sellerId);

  const named = await orderNames(repository, order);
  await notify(repository, [order.buyerId], {
    kind: 'payment_reversed',
    title: `${named.shop} sent back ${rupees(amountMinor)}`,
    body: `${order.itemName} · tell them whether it arrived`,
    link: `/order/${order.id}`,
  });

  const seller = await repository.getUserById(order.sellerId);
  if (seller && buyer) {
    await systemMessage(repository, seller, buyer,
      'Your payment has been reversed. Please confirm whether you have received the payment.', order.sellerId);
  }

  return json(200, { order: seenBy(order, user.id) });
}

/**
 * POST /api/orders/{id}/reversal/ack - the buyer says whether a marked
 * reversal actually arrived.
 */
async function ackReversal(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('ack_reversal')) {
    return error(409, 'not_applicable', 'There is no reversal waiting on your confirmation.');
  }

  let body: { received?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_request', 'Say whether the reversed payment arrived.');
  }
  if (typeof body.received !== 'boolean') {
    return error(400, 'invalid_request', 'Say whether the reversed payment arrived.');
  }

  const now = new Date().toISOString();
  order.reversal = {
    ...(order.reversal as NonNullable<Order['reversal']>),
    buyerResponse: body.received ? 'received' : 'not_received',
    buyerRespondedAt: now,
  };
  // The same answer on the Refunds history, so both screens tell one story.
  order.credits = (order.credits ?? []).map((credit) => (credit.origin !== 'cancelled' ? credit : {
    ...credit,
    refundLog: (credit.refundLog ?? []).map((entry) => (entry.status !== 'awaiting' ? entry
      : { ...entry, status: body.received ? 'received' : 'not_received', answeredAt: now })),
  }));
  order.updatedAt = now;
  note(order, body.received ? 'Buyer confirmed payment received.' : 'Buyer says payment not received.', user.id);
  await repository.updateOrder(order);

  const named = await orderNames(repository, order);
  await notify(repository, [order.sellerId], {
    kind: 'reversal_ack',
    title: body.received
      ? `${named.buyer} got the refund from ${named.forShop}`
      : `${named.buyer} says the refund from ${named.forShop} has not arrived`,
    body: order.itemName,
    link: `/order/${order.id}`,
  });

  return json(200, { order: seenBy(order, user.id) });
}

/**
 * POST /api/orders/{id}/reversal/dispute - the buyer says a marked reversal
 * never turned up.
 *
 * Deliberately thin: it records the state and preserves everything already on
 * the order - the payments, the reversal, the messages, the timeline - rather
 * than opening the full negotiated-dispute flow that a delivery dispute gets.
 * The spec is explicit that the resolution workflow comes later; this is the
 * provision for it.
 */
async function raiseDispute(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;

  if (!actionsFor(order, user.id).includes('raise_dispute')) {
    return error(409, 'not_applicable', 'There is no reversal to dispute here.');
  }

  const now = new Date().toISOString();
  const reversal = order.reversal as NonNullable<Order['reversal']>;
  // The same dispute record every other dispute is, so it is worked on the
  // same page and listed in the same place.
  const { dispute, order: saved } = await openDisputeRecord(repository, order, {
    raisedBy: user.id, side: 'buyer', topic: 'reversal_rejected', subject: `reversal-buyer:${reversal.reversedAt}`,
    reasonCode: 'other', reason: 'The reversed payment never arrived.', amountMinor: reversal.amountMinor,
  }, (fresh) => {
    if (!actionsFor(fresh, user.id).includes('raise_dispute')) return false;
    fresh.status = 'dispute_raised';
    fresh.reversal = { ...(fresh.reversal ?? reversal), disputeRaisedAt: now };
    note(fresh, 'Dispute raised: buyer reports payment not received.', user.id);
  });

  const named = await orderNames(repository, order);
  await notify(repository, [order.sellerId], {
    kind: 'dispute_raised_reversal',
    title: `${named.buyer} opened a dispute with ${named.forShop}`,
    body: `${order.itemName} · they say the refund never arrived`,
    link: `/dispute/${dispute.id}`,
  });

  return json(200, { order: seenBy(saved, user.id), dispute });
}


/**
 * POST /api/orders/{id}/slip-refund - the buyer would rather have their money
 * back than wait for a release that moved later.
 *
 * Only where the seller chose to allow it, only for an order placed before the
 * slip, and only until it ships. Paid money becomes a reversal on the seller's
 * Refunds list, like any called-off order; the spot goes back to the pre-order.
 */
async function slipRefund(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await ownOrder(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const order = found.order;
  if (order.buyerId !== user.id) return error(403, 'forbidden', 'Only the buyer can ask for this.');

  const listing = await repository.getListing(order.listingId);
  const pre = listing?.preOrder;
  const slipped = Boolean(pre?.releaseSlippedAt && order.placedAt && order.placedAt < pre.releaseSlippedAt);
  if (!pre || !slipped) return error(409, 'no_slip', 'The release date has not moved since you ordered.');
  if (pre.slipRefund !== true) return error(409, 'no_slip_refund', 'This seller does not offer a refund when the release moves.');
  if (!slipRefundOpen(order)) {
    return error(409, 'cannot_cancel', 'This order is already on its way, so it can no longer be swapped for a refund.');
  }

  const was = releaseWindow(pre.releaseWasAt)?.label ?? 'the old date';
  const now = releaseWindow(pre.releaseAt)?.label ?? 'a later date';
  const reason = `The buyer chose a refund after the release moved from ${was} to ${now}.`;
  const credit = await takeOffStoreCredit(repository, order, user.id);
  const owed = callOffOrder(order, reason, user.id, 'buyer');
  await repository.updateOrder(order);
  await credit.giveBack();
  await restock(repository, order, new Date().toISOString(), false);
  await repriceBasket(repository, order.sellerId, order.buyerId, 'cancelled', { actorId: user.id });
  await preOrderMoneyMoved(repository, [order]);

  const named = await orderNames(repository, order);
  const seller = await repository.getUserById(order.sellerId);
  await notify(repository, seller?.sellerProfile ? storeCrew(seller, 'lots') : [order.sellerId], {
    kind: owed > 0 ? 'payment_reversal_pending' : 'order_cancelled',
    title: owed > 0
      ? `Refund ${rupees(owed)}: a buyer took a refund for ${order.itemName} after the delay`
      : `A buyer cancelled ${order.itemName} after the delay`,
    body: owed > 0 ? `${reason} It is on your Refunds list.` : reason,
    link: `/order/${order.id}`,
  });
  if (owed > 0) {
    await notify(repository, [order.buyerId], {
      kind: 'payment_reversal_pending',
      title: `${named.shop} owes you ${rupees(owed)} for ${order.itemName}`,
      body: 'Your order is cancelled and the refund is with the seller.',
      link: `/order/${order.id}`,
    });
  }
  return json(200, { order: seenBy(order, user.id) });
}
export const slipRefundRoute = handler(slipRefund);
export const cancelOrderRoute = handler(cancelOrder);
export const requestReversalDetailsRoute = handler(requestReversalDetails);
export const confirmReversalDetailsRoute = handler(confirmReversalDetails);
export const submitReversalRoute = handler(submitReversal);
export const ackReversalRoute = handler(ackReversal);
export const raiseDisputeRoute = handler(raiseDispute);

const anon = { authLevel: 'anonymous' } as const;

app.http('purchases-pay', { ...anon, methods: ['POST'], route: 'me/purchases/pay', handler: payMoreRoute });
app.http('order-refund-credit', { ...anon, methods: ['POST'], route: 'orders/{id}/refund-credit', handler: refundCreditRoute });
app.http('order-credit-ack', { ...anon, methods: ['POST'], route: 'orders/{id}/credit-ack', handler: ackCreditRefundRoute });
app.http('order-credit-apply', { ...anon, methods: ['POST'], route: 'orders/{id}/credit-apply', handler: applyCreditRoute });
app.http('order-refund-new', { ...anon, methods: ['POST'], route: 'orders/{id}/refund-new', handler: startRefundRoute });
app.http('order-offer-credit', { ...anon, methods: ['POST'], route: 'orders/{id}/offer-credit', handler: offerMoreCreditRoute });
app.http('order-offer-choose', { ...anon, methods: ['POST'], route: 'orders/{id}/offer-choose', handler: chooseOfferRefundRoute });
app.http('order-flag-dispute', { ...anon, methods: ['POST'], route: 'orders/{id}/flag-dispute', handler: flagDisputeRoute });
app.http('my-disputes', { ...anon, methods: ['GET'], route: 'me/disputes', handler: myDisputesRoute });
app.http('me-pending-reviews', { ...anon, methods: ['GET'], route: 'me/pending-reviews', handler: pendingReviewsRoute });
app.http('my-refunds', { ...anon, methods: ['GET'], route: 'me/refunds', handler: myRefundsRoute });
app.http('order-credit-hold', { ...anon, methods: ['POST'], route: 'orders/{id}/credit-hold', handler: holdCreditRoute });
app.http('order-pay', { ...anon, methods: ['POST'], route: 'orders/{id}/pay', handler: payRoute });
app.http('order-claim-payment', { ...anon, methods: ['POST'], route: 'orders/{id}/claim-payment', handler: claimPaymentRoute });
app.http('order-hold', { ...anon, methods: ['POST'], route: 'orders/{id}/hold', handler: holdForPaymentRoute });
app.http('order-settle-claim', { ...anon, methods: ['POST'], route: 'orders/{id}/settle-claim', handler: settleClaimRoute });
app.http('order-reject', { ...anon, methods: ['POST'], route: 'orders/{id}/reject', handler: rejectOrderRoute });
app.http('order-close', { ...anon, methods: ['POST'], route: 'orders/{id}/close', handler: closeOrderRoute });
app.http('order-confirm', { ...anon, methods: ['POST'], route: 'orders/{id}/confirm', handler: confirmRoute });
app.http('order-not-received', { ...anon, methods: ['POST'], route: 'orders/{id}/not-received', handler: notReceivedRoute });
app.http('order-review', { ...anon, methods: ['POST', 'PUT'], route: 'orders/{id}/review', handler: reviewRoute });
app.http('order-unboxing', { ...anon, methods: ['POST'], route: 'orders/{id}/unboxing', handler: unboxingRoute });
app.http('order-state', { ...anon, methods: ['GET'], route: 'orders/{id}/state', handler: orderStateRoute });
app.http('order-checkout', { ...anon, methods: ['GET'], route: 'orders/{id}/checkout', handler: checkoutRoute });
export const discardCheckoutRoute = handler(discardCheckout);
app.http('order-discard', { ...anon, methods: ['POST'], route: 'orders/{id}/discard', handler: discardCheckoutRoute });
app.http('order-cancel', { ...anon, methods: ['POST'], route: 'orders/{id}/cancel', handler: cancelOrderRoute });
app.http('order-freed-spots', { ...anon, methods: ['GET'], route: 'orders/{id}/freed-spots', handler: freedSpotsRoute });
app.http('order-slip-refund', { ...anon, methods: ['POST'], route: 'orders/{id}/slip-refund', handler: slipRefundRoute });
app.http('order-reversal-request-details', { ...anon, methods: ['POST'], route: 'orders/{id}/reversal/request-details', handler: requestReversalDetailsRoute });
app.http('order-reversal-confirm-details', { ...anon, methods: ['POST'], route: 'orders/{id}/reversal/confirm-details', handler: confirmReversalDetailsRoute });
app.http('order-reversal-submit', { ...anon, methods: ['POST'], route: 'orders/{id}/reversal/submit', handler: submitReversalRoute });
app.http('order-reversal-ack', { ...anon, methods: ['POST'], route: 'orders/{id}/reversal/ack', handler: ackReversalRoute });
app.http('order-reversal-dispute', { ...anon, methods: ['POST'], route: 'orders/{id}/reversal/dispute', handler: raiseDisputeRoute });
