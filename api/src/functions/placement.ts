import { noteHabit } from '../habits.js';
import { changeOrder, changeUser } from '../change.js';
import { StaleWriteError } from '../data/concurrency.js';
import { everyStep, writeAhead } from '../jobs.js';
import { logWarn } from '../log.js';
import { stockBack, withSold } from '../../../shared/stock-moves.js';
import { termsFor } from '../billing.js';
import { defaultAddress, shipToFrom } from '../../../shared/shipping.js';
import { sellerRefusal } from '../../../shared/shop-status.js';
import { BANNED_FROM_BUYING, isBanned } from '../../../shared/shop-bans.js';
import { randomUUID } from 'node:crypto';
import type { Listing, Order, WaitlistEntry } from '../../../shared/models.js';
import { countsAsSale, isCancelledLike, isPlaced } from '../../../shared/orders.js';
import { etaStartOf, fullRuleOf, isGoingAhead } from '../../../shared/preorder.js';
import { isPieceSold } from '../../../shared/pieces.js';
import { creditLeft, isExpired, isMultiple, orderMoney, rupees } from '../../../shared/payments.js';
import { orderTotalMinor } from '../../../shared/service-stores.js';
import { claimLimited, unclaimLimited } from '../offer-claims.js';
import { repriceBasket } from '../offers.js';
import { affiliateCommissionMinor } from '../../../shared/affiliate.js';
import { affiliateFor, creditAffiliate } from '../affiliate.js';
import type { getRepository } from '../data/index.js';
import { noteUnpaidHolds, settleUnpaidHolds } from '../behaviour-watch.js';
import { tellHoldReleased } from './stock-alert-routes.js';
import { notify, orderNames } from './notify.js';
import { holdsPlace, preOrderMoneyMoved, reconcilePreOrder, roundRows } from './preorder.js';
import { storeCreditLeft, type StoreCredit } from '../../../shared/play.js';
import { refreshLoyaltyOff } from '../loyalty.js';
import { DEAL_EDITED_REFUSAL, dealMovedOn } from '../../../shared/deals.js';
import {
  blockedByHold, freeUnits, HOLD_MESSAGE, HOLD_MINUTES, holdsStock, LAPSE_WINDOW_HOURS, MAX_LAPSES, MAX_LIVE_HOLDS, priceHeld, pruneHolds,
} from '../../../shared/stock-holds.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

export type PlacedHow = 'paid' | 'advance';

const HOW_TEXT: Record<PlacedHow, string> = {
  paid: 'to pay in full',
  advance: 'to pay an advance',
};

/** Why a checkout could not be placed. `price_changed` means: look again, then pay. */
export const NO_ADDRESS = 'Add a delivery address before you pay, so the seller knows where to send it.';

export interface Refusal {
  code: 'unavailable' | 'still_placing' | 'price_changed' | 'too_many_holds' | 'holds_paused' | 'no_address';
  message: string;
}

/**
 * What one of these costs a buyer today: the item's price now, less the
 * discount of the link the checkout was opened through - the same sum Buy
 * makes in catalog-routes.ts.
 */
export function checkoutUnitPriceMinor(
  listing: Pick<Listing, 'priceMinor' | 'pieces'>, order: Pick<Order, 'affiliate'> & { pieces?: Order['pieces'] },
): number {
  // Pieces ticked from one photo: the sum of their prices now. A link's
  // discount is per item and does not apply to a basket of pieces.
  if (order.pieces?.length) {
    return order.pieces.reduce((sum, piece) =>
      sum + (listing.pieces?.find((entry) => entry.id === piece.id)?.priceMinor ?? piece.priceMinor), 0);
  }
  return Math.max(100, listing.priceMinor - (order.affiliate?.buyerOffMinor ?? 0));
}

/** The pieces an order holds, at their prices on the listing now. */
export function repricePieces(listing: Pick<Listing, 'pieces'>, order: Order): void {
  if (!order.pieces?.length) return;
  order.pieces = order.pieces.map((piece) => {
    const now = listing.pieces?.find((entry) => entry.id === piece.id);
    return now ? { ...piece, title: now.title, priceMinor: now.priceMinor } : piece;
  });
}

/** Why this checkout cannot become an order right now, or null when it can. */
/**
 * Where a buyer stands with a stock poll's first-dibs window: 'none' when there
 * is no window or it has passed, 'voter' when they voted (or run the shop),
 * 'waiting' when they must wait for it to close.
 */
export function firstDibsFor(listing: Listing, buyerId: string | null): 'none' | 'voter' | 'waiting' {
  const dibs = listing.firstDibs;
  if (!dibs || Date.parse(dibs.until) <= Date.now()) return 'none';
  if (buyerId && (buyerId === listing.sellerId || dibs.voterIds.includes(buyerId))) return 'voter';
  return 'waiting';
}

export function unavailableReason(listing: Listing | null, order: Order, options: { accepted?: boolean } = {}): string | null {
  if (!listing) return 'This item is no longer for sale.';
  // Somebody the seller accepted off a pre-order's waitlist buys the spots held
  // for them even once the listing has run out its time or reads as sold out:
  // the seller said yes, and the clock they are on is their own payment deadline.
  const heldForThem = Boolean(options.accepted && listing.preOrder && (listing.status === 'active' || listing.status === 'sold_out'));
  if (!heldForThem && (listing.status !== 'active' || isExpired(listing))) return 'This item is no longer for sale.';
  if (listing.privateFor && listing.privateFor !== order.buyerId) return 'This item is no longer for sale.';
  // Opened on the deal as it was: the buyer agrees to the new one before paying for it.
  if (dealMovedOn(listing, order)) return DEAL_EDITED_REFUSAL;
  if (listing.feeHold) return 'This shop is not taking orders right now.';
  if (firstDibsFor(listing, order.buyerId) === 'waiting') {
    if (listing.firstDibs?.line) return 'The first person in line has first pick for a little while. If they pass, it opens to everybody.';
    return 'The people who voted for this get first dibs. It opens to everybody soon.';
  }
  if (order.pieces?.length) {
    // Each piece is one of a kind: gone the moment somebody else's order holds it.
    for (const piece of order.pieces) {
      const now = listing.pieces?.find((entry) => entry.id === piece.id);
      if (!now) return `${piece.title} is no longer for sale.`;
      if (isPieceSold(now) && now.soldOrderId !== order.id) return `${piece.title} has just sold. Pick again from what is left.`;
    }
    return blockedByHold(listing, order) ? HELD_REFUSAL : null;
  }
  if (!heldForThem && !isMultiple(listing) && order.quantity > listing.quantityAvailable) {
    return listing.quantityAvailable > 0 ? `Only ${listing.quantityAvailable} left.` : 'This item has sold out.';
  }
  if (blockedByHold(listing, order)) {
    const free = freeUnits(listing, order.id);
    return free > 0 ? `Only ${free} left right now. ${HELD_REFUSAL}` : HELD_REFUSAL;
  }
  return null;
}

/**
 * The place the seller accepted this buyer for off the pre-order's waitlist and
 * that they have not paid for yet, or null.
 */
export async function acceptedPlace(repository: Repo, listing: Listing | null, buyerId: string): Promise<WaitlistEntry | null> {
  if (!listing?.preOrder || listing.preOrder.closedAt) return null;
  const { entries } = await roundRows(repository, listing);
  return entries.find((entry) => entry.userId === buyerId && holdsPlace(entry)) ?? null;
}

/** Said to anybody who cannot buy because another buyer is paying for it right now. */
export const HELD_REFUSAL = `${HOLD_MESSAGE} If they don't finish paying, it comes back on sale within ${HOLD_MINUTES} minutes.`;

/**
 * Why this buyer cannot book this pre-order now, or null when they can.
 *
 * Before it fills, anyone can book until the cutoff. After, only somebody the
 * seller accepted off the waitlist - unless the seller chose to keep taking
 * bookings, and then only until the cutoff. Closed and paused campaigns take
 * nobody: a booking into either is money held for something that is not
 * happening, or not yet decided.
 */
export function preOrderRefusal(listing: Listing, entries: readonly WaitlistEntry[], buyerId: string): string | null {
  const preOrder = listing.preOrder;
  if (!preOrder) return null;
  // Being closed: every booking in it is being called off, so none can be added.
  if (preOrder.closedAt || preOrder.closing) return 'This pre-order is over.';
  if (preOrder.decisionDueAt) return 'The seller is deciding whether this goes ahead, so new spots are paused.';
  // Accepted off the waitlist: theirs to buy, even after bookings close.
  if (entries.some((entry) => entry.userId === buyerId && holdsPlace(entry))) return null;
  if (Date.parse(preOrder.cutoffAt) <= Date.now()) return 'Bookings for this pre-order have closed.';
  // Going ahead with fewer than the number still has places, until bookings close -
  // less any held for somebody accepted off the waitlist after a cancellation.
  if (!isGoingAhead(preOrder)) return null;
  const held = entries.filter(holdsPlace).reduce((total, entry) => total + entry.units, 0);
  if (preOrder.filledCount + held < preOrder.fillThreshold) return null;
  const rule = fullRuleOf(preOrder);
  if (rule === 'keep_open') return null;
  if (rule === 'waitlist') return "It's full. Join the waitlist and the seller can accept you.";
  return 'This one is full, and the seller is not taking more.';
}

/**
 * Why this many places cannot be booked, or null when they can.
 *
 * A buyer may have as many as they like. With the waitlist on, nobody
 * books past the number the seller needs - the rest is for the waitlist - and
 * somebody accepted off it buys the places they were accepted for.
 */
export function preOrderQuantityRefusal(listing: Listing, entries: readonly WaitlistEntry[], order: Pick<Order, 'buyerId' | 'quantity'>, pendingUnits = 0): string | null {
  const preOrder = listing.preOrder;
  if (!preOrder) return null;
  const accepted = entries.find((entry) => entry.userId === order.buyerId && holdsPlace(entry));
  if (accepted) {
    // Exactly what the seller accepted: not fewer, not more. The seller can change it until they pay.
    return order.quantity !== accepted.units
      ? `The seller accepted you for exactly ${accepted.units} spot${accepted.units === 1 ? '' : 's'}.`
      : null;
  }
  if (fullRuleOf(preOrder) === 'waitlist') {
    // Places held for people accepted off the waitlist are theirs, not open to newcomers.
    const held = entries.filter(holdsPlace).reduce((total, entry) => total + entry.units, 0);
    const left = Math.max(0, preOrder.fillThreshold - preOrder.filledCount - pendingUnits - held);
    if (order.quantity > left) {
      return left === 0
        ? held > 0 ? "It's full. Join the waitlist and the seller can accept you."
        : pendingUnits > 0
          ? `Every spot is taken for now - ${pendingUnits} ${pendingUnits === 1 ? 'is' : 'are'} waiting on payment and may free up. Check back soon.`
          : 'Every spot is taken.'
        : `Only ${left} spot${left === 1 ? ' is' : 's are'} free right now - lower the quantity to ${left}.`;
    }
  }
  return null;
}

/**
 * Bring a checkout up to the item's price now.
 *
 * A cart item keeps the price Buy was pressed at, and a seller can change the
 * price afterwards - up or down. Nothing is paid at a checkout, so it simply
 * follows; what changes is recorded on it, so the cart and the checkout can
 * say so before anyone pays. True when the price moved and the order was saved.
 *
 * Except while the buyer is paying: they were told what to send, so that is
 * the price until their time is up.
 */
export async function repriceCheckout(repository: Repo, order: Order, listing: Listing): Promise<boolean> {
  if (order.placedAt !== null || priceHeld(order)) return false;
  repricePieces(listing, order);
  const now = checkoutUnitPriceMinor(listing, order);
  if (now === order.unitPriceMinor) return false;
  // Measured from the price they first saw, however many times it has moved since.
  const fromMinor = order.priceChange?.fromMinor ?? order.unitPriceMinor;
  order.unitPriceMinor = now;
  order.hold = { ...order.hold, amountMinor: now * order.quantity };
  order.priceChange = fromMinor === now ? null : { fromMinor, toMinor: now, at: new Date().toISOString() };
  order.updatedAt = new Date().toISOString();
  await repository.updateOrder(order);
  return true;
}

/**
 * Turns a checkout into an order: the moment the buyer chose pay or advance, and so the moment the seller hears of it.
 *
 * Pressing Buy only opens the checkout (`placedAt: null`) - it holds no stock
 * and nobody is told, because a click is not a decision. Everything a new
 * order used to do on that click happens here instead: the stock comes off
 * the shelf, a pre-order entry is made good, and the seller is told.
 *
 * Saves the order. Returns a refusal message when the item can no longer be
 * had - it may have sold out, expired or been taken down while the buyer sat
 * at the checkout. Does nothing for an order that is already placed.
 */
/**
 * Why this order cannot book its pre-order places right now, or null.
 *
 * Asked at checkout and in the cart as well as when the order is placed, so a
 * buyer learns bookings have closed before they send the seller any money.
 */
export async function preOrderBlock(repository: Repo, listing: Listing, order: Order): Promise<string | null> {
  if (!listing.preOrder) return null;
  // This run only: a place accepted, or a booking unpaid, in an earlier run is not one in this.
  const { entries, orders } = await roundRows(repository, listing);
  // Bookings still waiting on payment hold their places too, so nobody books past the number meanwhile.
  const pending = orders
    .filter((other) => other.id !== order.id && other.placedAt !== null && !isCancelledLike(other.status) && orderMoney(other).paidMinor === 0)
    .reduce((total, other) => total + other.quantity, 0);
  return preOrderRefusal(listing, entries, order.buyerId) ?? preOrderQuantityRefusal(listing, entries, order, pending);
}

/**
 * Keeps the listing's "N sold" in step with whether this order is a sale.
 *
 * Taking the stock counts an order's units at once, because that is when they
 * leave the shelf. But a buyer's unchecked "I paid" is not a sale until the
 * shop confirms the money arrived, and a cancelled order never was one: the
 * listing showed "1 sold", and the shop's page and the product's DNA counted
 * it, the moment a buyer slid "I paid" with any picture. Called whenever an
 * order's standing can change; sets `order.soldCounted`, which the caller
 * saves with the order. Never fails the request: a count is not the trade.
 */
export async function syncSoldCount(repository: Repo, order: Order): Promise<void> {
  // Left as it was, the next change to the order tries again.
  await moveSoldCount(repository, order).catch(() => false);
}

/** The same, saying when it could not be done. True when the order has to be saved. */
async function moveSoldCount(repository: Repo, order: Order): Promise<boolean> {
  // Older orders carry no marker: taking their stock counted them.
  const counted = order.soldCounted ?? isPlaced(order);
  const should = countsAsSale(order);
  if (counted !== should) {
    const listing = await repository.getListing(order.listingId);
    if (listing) {
      // The item knows which orders are in its count, so one that was counted and never saved so is not counted again.
      await repository.changeListing(listing.id, listing.sellerId, (current) => withSold(current, order, should, counted, new Date().toISOString()));
    }
  }
  const moved = order.soldCounted !== should;
  order.soldCounted = should;
  return moved;
}

/** Takes this checkout's limited offers for it, and prices it again without any that somebody else had just taken. */
async function takeLimited(repository: Repo, order: Order, listing: Listing, cause: 'placed' | 'ordered'): Promise<void> {
  const gone = await claimLimited(repository, order, listing, priceHeld(order));
  if (gone.offers.size === 0 && gone.rewards.size === 0) return;
  await repriceBasket(repository, order.sellerId, order.buyerId, cause, { include: [order], quiet: true, gone: { orderId: order.id, offers: gone.offers } });
  await settleLoyaltyOff(repository, order, gone.rewards);
}

/** Loyalty money off as it stands now, kept when it moved: the price the buyer is sent back to look at is the one they find. */
async function settleLoyaltyOff(repository: Repo, order: Order, gone?: ReadonlySet<string>): Promise<void> {
  if (await refreshLoyaltyOff(repository, order, gone)) await repository.updateOrder(order);
}

const offerGone = (was: number, order: Order) =>
  `An offer on this was just used up: ${rupees(was)} is now ${rupees(orderTotalMinor(order))}.`;

export async function placeOrder(
  repository: Repo,
  order: Order,
  how: PlacedHow,
  actorId: string,
  options: {
    tellSeller?: boolean;
    /** Puts the payment on it, saved in the same write that places it: an order is never placed with its payment lost. Not called when it was placed already. */
    pay?: () => Promise<void>;
  } = {},
): Promise<Refusal | null> {
  if (order.placedAt !== null) {
    if (!order.placing) return null;
    // Begun by another request: being placed this moment, or cut short halfway.
    if (Date.now() - Date.parse(order.placing) < PLACING_MS) {
      return { code: 'still_placing', message: 'This order is still being placed. Wait half a minute, then try again.' };
    }
    await undoPlacing(repository, order);
  }

  let fetched = await repository.getListing(order.listingId);
  // A pre-order as it is now: a cutoff passing or a entry lapsing is noticed
  // on read - and going ahead can keep it open past its expiry for the people
  // called in to book.
  if (fetched?.preOrder) fetched = (await reconcilePreOrder(repository, fetched)).listing;
  // A pre-order's own reason (closed, paused, full) says more than "expired".
  const preOrderFirst = fetched?.preOrder ? await preOrderBlock(repository, fetched, order) : null;
  if (preOrderFirst) return { code: 'unavailable', message: preOrderFirst };
  const unavailable = unavailableReason(fetched, order, { accepted: Boolean(await acceptedPlace(repository, fetched, order.buyerId)) });
  if (unavailable) return { code: 'unavailable', message: unavailable };
  const listing = fetched!;
  // A paused or stopped shop takes no orders, even from a checkout opened before it closed.
  const shopOwner = await repository.getUserById(order.sellerId);
  const shopClosed = sellerRefusal(shopOwner);
  if (shopClosed) return { code: 'unavailable', message: shopClosed };
  if (isBanned(shopOwner, order.buyerId, 'buy')) return { code: 'unavailable', message: BANNED_FROM_BUYING };

  const refused = await preOrderBlock(repository, listing, order);
  if (refused) return { code: 'unavailable', message: refused };

  // Nothing is placed without somewhere to send it: the address chosen for
  // this order, else the buyer's default.
  if (!order.shipTo && !defaultAddress((await repository.getUserById(order.buyerId))?.shippingAddresses)) {
    return { code: 'no_address', message: NO_ADDRESS };
  }

  // Paid at the price on the item now, never the one from when Buy was
  // pressed - and never at a price the buyer has not been shown. A change
  // since they opened the checkout sends them back to look at it again.
  const was = orderTotalMinor(order);
  const unitMoved = await repriceCheckout(repository, order, listing);
  // The basket may have moved the price too: an offer earned or lost since the
  // buyer last looked is as much a change as the seller editing the price.
  await repriceBasket(repository, order.sellerId, order.buyerId, 'placed', { include: [order], quiet: true });
  // And loyalty money off, as the buyer's card stands now.
  await settleLoyaltyOff(repository, order);
  if (unitMoved || orderTotalMinor(order) !== was) {
    return {
      code: 'price_changed',
      message: `The price changed: ${rupees(was)} is now ${rupees(orderTotalMinor(order))}. `
        + 'Check the new total, then try again.',
    };
  }

  // An early-bird spot, a first order or a loyalty reward goes to one order
  // only, however many are placed at this moment: this one takes its own now,
  // or goes back to look at the price without.
  await takeLimited(repository, order, listing, 'placed');
  if (orderTotalMinor(order) !== was) {
    await unclaimLimited(repository, order, listing);
    return { code: 'price_changed', message: `${offerGone(was, order)} Check the new total, then try again.` };
  }

  // The order is claimed before anything else moves. The write is checked, so
  // of two requests placing this same checkout at once - a double tap on Pay -
  // the second is refused here rather than taking the stock a second time.
  const now = new Date().toISOString();
  order.placedAt = now;
  order.placing = now;
  // Where it goes: the address the buyer chose for this order, else their default.
  if (!order.shipTo) {
    const home = defaultAddress((await repository.getUserById(order.buyerId))?.shippingAddresses);
    order.shipTo = home ? shipToFrom(home, now) : null;
  }
  // The delivery time promised is the one on the item as it is placed: the
  // on-time rate measures this order against it, from this moment.
  order.deliveryEta = listing.deliveryEta ?? order.deliveryEta ?? null;
  // A pre-order's days count from its release window, not from today.
  order.etaFromAt = etaStartOf(listing.preOrder);
  // Placing it moves the item, the buyer's credit and the order itself. Cut
  // short before the last of those it is put back as it was; after it, the
  // clock does whatever of the rest is missing.
  const job = await writeAhead(repository, 'order-placed', { orderId: order.id, how, actorId, tellSeller: options.tellSeller !== false } satisfies PlacedJob);
  try {
    await repository.updateOrder(order);
  } catch (err) {
    if (err instanceof StaleWriteError) await job.done();
    throw err;
  }

  try {
    // Stock comes off next, in one checked write: the check above can be beaten
    // by another buyer pressing at the same moment, and this cannot.
    if (!(await repository.takeStock(order))) {
      order.placedAt = null;
      order.placing = null;
      await repository.updateOrder(order);
      await unclaimLimited(repository, order, listing);
      await job.done();
      return {
        code: 'unavailable',
        message: order.pieces?.length ? 'One of those pieces has just sold. Pick again from what is left.'
          : isMultiple(listing) ? 'This item is no longer for sale.' : 'This item has just sold out.',
      };
    }
    // Taking the stock counted its units sold; see syncSoldCount.
    order.soldCounted = true;
    if (listing.privateFor) order.privateDeal = true;
    // Whatever was set aside for paying is now the order's own stock.
    order.stockHold = null;
    order.priceHeldUntil = null;
    order.lapsedHolds = undefined;

    // Whoever's link brought the buyer, if the checkout opened before they
    // followed it - the account remembers, so the credit is not lost.
    if (!order.affiliate) order.affiliate = await affiliateFor(repository, order.buyerId, listing);
    // Pieces picked from one photo are one line, and a sale each.
    if (order.affiliate && order.pieces?.length) order.affiliate = { ...order.affiliate, units: order.pieces.length };

    order.createdAt = now;
    order.updatedAt = now;
    // Figmark's platform fee, on the terms of this moment: a later change of
    // rate, or of the shop's Pro, never moves what this sale owes.
    const seller = await repository.getUserById(order.sellerId);
    order.feeTerms = await termsFor(repository, 'shop', seller);
    // A lot sold all together pays the fee per item in it, as counted now; so
    // does a listing called one item whose photo shows several different things.
    order.feeUnits = listing.bundleCount && listing.bundleCount.charged > 1 ? listing.bundleCount.charged : null;
    // Shown on the checkout only; an order is at the price it was placed at.
    order.priceChange = null;
    // The timeline opens when the order did, not when Buy was first pressed.
    order.stageHistory = order.stageHistory.map((event) =>
      event.kind === 'joined' || event.note === 'Order placed.' ? { ...event, enteredAt: now } : event);

    // Somebody accepted off the waitlist keeps their place - on the waitlist -
    // until the money for it arrives; the pre-order turns it into this order then.

    // Credit the seller kept for this buyer goes toward it first.
    await adjustHeldCredit(repository, order, actorId);
    await options.pay?.();

    order.placing = null;
    await repository.updateOrder(order);
  } catch (err) {
    // Taken back now if it can be, so they may try again at once; the clock does it otherwise.
    const half = await repository.getOrder(order.id).catch(() => null);
    if (half?.placing === now) {
      await undoPlacing(repository, half).then(job.done)
        .catch((again: unknown) => logWarn('An order cut short was not taken back; the clock will', again, { order: order.id }));
    }
    throw err;
  }

  // It is an order now, so nothing after this can say it is not.
  try {
    await afterPlacing(repository, order, { orderId: order.id, how, actorId, tellSeller: options.tellSeller !== false }, listing);
    await job.done();
  } catch (err) {
    logWarn('What follows an order was cut short; the clock will finish it', err, { order: order.id });
  }
  return null;
}

/** How long placing an order may take before it counts as cut short. */
const PLACING_MS = 25_000;

/** An order being placed, for the clock (see `writeAhead`). */
export interface PlacedJob { orderId: string; how: PlacedHow; actorId: string; tellSeller: boolean }

/** What an order sets off once it is placed. Each step looks before it does anything, so all of it may run again. */
async function afterPlacing(repository: Repo, order: Order, job: PlacedJob, listing: Listing | null, again = false): Promise<void> {
  const told = { key: `placed:${order.id}`, once: again };
  await everyStep([
    // Only now does it count towards the buyer's other orders from this shop: an
    // offer the two earn together brings the earlier one's price down here, not
    // when this was still an unpaid item in the cart.
    () => repriceBasket(repository, order.sellerId, order.buyerId, 'ordered', { include: [order], actorId: job.actorId }),
    // A sale the post made: counted once per buyer, on the post itself.
    async () => {
      if (!order.fromPost) return;
      const buyer = order.buyerId;
      await repository.mutatePost(order.fromPost.channelId, order.fromPost.postId, (post) =>
        (post.boughtBy ?? []).includes(buyer)
          ? null
          : { ...post, buyCount: (post.buyCount ?? 0) + 1, boughtBy: [...(post.boughtBy ?? []), buyer] },
      ).catch(() => null);
    },
    async () => {
      // Re-read: taking stock moved the fill counter.
      const fresh = listing?.preOrder ? await repository.getListing(listing.id) : null;
      if (fresh) await reconcilePreOrder(repository, fresh, { actorId: job.actorId });
    },
    // The affiliate who brought the buyer hears it the moment it is a sale.
    async () => {
      if (!order.affiliate) return;
      await creditAffiliate(repository, order);
      // One buyer again and again through one link may be a second account: for the operators to look at.
      await noteHabit(repository, order.affiliate.referrerId, {
        kind: 'referral_pair', ref: order.id, who: order.buyerId, detail: `The buyer is account ${order.buyerId}; the latest order is ${order.id}.`,
      });
      await notify(repository, [order.affiliate.referrerId], {
        kind: 'order_placed',
        title: `Your link made a sale — ${rupees(affiliateCommissionMinor(order))} commission`,
        body: `${order.itemName}. It is yours once the item is delivered.`,
        link: '/wallet?tab=earnings',
      }, told);
    },
    async () => {
      if (!job.tellSeller) return;
      const named = await orderNames(repository, order);
      await notify(repository, [order.sellerId], {
        kind: 'order_placed',
        title: `${named.buyer} ordered from ${named.forShop}`,
        body: `${order.itemName} · chose ${HOW_TEXT[job.how]}`,
        link: `/order/${order.id}`,
      }, told);
    },
    // Kept credit spent on it may already have paid for a pre-order place.
    async () => { if (listing?.preOrder) await preOrderMoneyMoved(repository, [order]); },
    // Let it run out before, and paying for it now: that no longer counts against them.
    () => settleUnpaidHolds(repository, order),
    // Held for the buyer, not sold: "N sold" waits for the shop to confirm the money.
    async () => { if (await moveSoldCount(repository, order)) await repository.updateOrder(order); },
  ]);
}

/**
 * An order whose placing was cut short, a checkout again: its stock and credit
 * go back and nobody was ever told. The buyer was shown an error, so going on
 * without them would place an order they think failed.
 */
async function undoPlacing(repository: Repo, order: Order): Promise<void> {
  const now = new Date().toISOString();
  const listing = await repository.getListing(order.listingId);
  if (listing) {
    await repository.changeListing(listing.id, listing.sellerId, (current) => stockBack(current, order, now, true));
    await unclaimLimited(repository, order, listing);
  }
  await giveCreditBack(repository, order, order.placedAt ?? now, order.buyerId);
  order.placedAt = null;
  order.placing = null;
  order.updatedAt = now;
  await repository.updateOrder(order);
}

/** The clock's half of `placeOrder`, for one that was cut short. */
export async function finishPlacing(repository: Repo, job: PlacedJob): Promise<void> {
  const order = await repository.getOrder(job.orderId);
  if (!order || order.placedAt === null) return;
  if (order.placing) await undoPlacing(repository, order);
  else if (!isCancelledLike(order.status)) await afterPlacing(repository, order, job, await repository.getListing(order.listingId), true);
}

/**
 * What this buyer has sitting with this seller as credit kept for later.
 *
 * Only `held` - the seller said "keep it for their next order". An `open`
 * credit is one nobody has decided on yet, and spending it here would make
 * that decision for the seller.
 */
export async function heldCreditMinor(
  repository: Repo,
  order: Pick<Order, 'id' | 'buyerId' | 'sellerId'>,
): Promise<number> {
  const [theirs, buyer] = await Promise.all([repository.listOrdersForBuyer(order.buyerId), repository.getUserById(order.buyerId)]);
  const kept = theirs
    .filter((entry) => entry.id !== order.id && entry.sellerId === order.sellerId)
    .flatMap((entry) => entry.credits ?? [])
    .filter((credit) => credit.status === 'held')
    .reduce((sum, credit) => sum + creditLeft(credit), 0);
  // And store credit won from this shop - a competition prize, a debate, a poll.
  const won = (buyer?.storeCredits ?? [])
    .filter((credit) => credit.storeId === order.sellerId)
    .reduce((sum, credit) => sum + storeCreditLeft(credit), 0);
  return kept + won;
}

/**
 * Spends store credit the buyer won from this shop on the order being
 * placed, oldest first, after any credit the shop kept for them: that money
 * was theirs first. Mutates `order` (the caller saves it); saves the buyer.
 */
/** The reference on the payment line store credit makes, so a call-off can find it again. */
const WON_CREDIT_REFERENCE = 'Store credit won';

async function spendWonCredit(repository: Repo, order: Order, actorId: string, owing: number, now: string): Promise<number> {
  if (owing <= 0) return 0;
  let spent = 0;
  await changeUser(repository, order.buyerId, (buyer) => {
    let left = owing;
    spent = 0;
    const next = [...(buyer.storeCredits ?? [])].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((credit) => {
      if (left <= 0 || credit.storeId !== order.sellerId) return credit;
      const take = Math.min(storeCreditLeft(credit), left);
      if (take <= 0) return credit;
      left -= take;
      spent += take;
      return { ...credit, spentMinor: credit.spentMinor + take, spends: [...credit.spends, { orderId: order.id, itemName: order.itemName, amountMinor: take, at: now }] };
    });
    return spent > 0 ? { ...buyer, storeCredits: next } : null;
  });
  if (spent <= 0) return 0;
  order.payments = [
    ...(order.payments ?? []),
    {
      id: `pay_${randomUUID().slice(0, 12)}`,
      at: now,
      kind: 'credit',
      method: 'direct',
      amountMinor: spent,
      batchId: null,
      batchTotalMinor: null,
      reference: WON_CREDIT_REFERENCE,
      recordedBy: actorId,
    },
  ];
  order.stageHistory = [
    ...order.stageHistory,
    { stage: order.stage, enteredAt: now, note: `🎁 Store credit — ${rupees(spent)} the buyer won from this shop.`, recordedBy: actorId },
  ];
  return spent;
}

/**
 * The time a cancelled order held the buyer's store credit: from when it was
 * placed to when it was called off. The credit gets exactly that time back,
 * so a buyer never loses days to an order that did not go ahead.
 */
export function creditGraceMs(order: Pick<Order, 'placedAt' | 'createdAt'>, cancelledAt: number): number {
  const placed = Date.parse(order.placedAt ?? order.createdAt);
  return Number.isFinite(placed) ? Math.max(0, cancelledAt - placed) : 0;
}

/**
 * The buyer's store credits with what this order spent put back: how much that
 * is, and whether any had its lapse date moved. Changes nothing itself.
 *
 * Credit with a lapse date has it pushed back by the time the order held it
 * (see `creditGraceMs`) - so if it would have lapsed meanwhile, it is alive
 * again for the days it had left - and its reminder is owed afresh.
 */
function withWonCreditBack(credits: readonly StoreCredit[], order: Order, grace: number): { next: StoreCredit[]; back: number; extended: boolean } {
  let back = 0;
  let extended = false;
  const next = credits.map((credit) => {
    const mine = credit.spends.filter((spend) => spend.orderId === order.id);
    if (mine.length === 0) return credit;
    const amount = mine.reduce((sum, spend) => sum + spend.amountMinor, 0);
    back += amount;
    const lapses = credit.expiresAt ? Date.parse(credit.expiresAt) : NaN;
    if (Number.isFinite(lapses) && grace > 0) extended = true;
    return {
      ...credit,
      spentMinor: Math.max(0, credit.spentMinor - amount),
      spends: credit.spends.filter((spend) => spend.orderId !== order.id),
      ...(Number.isFinite(lapses) ? { expiresAt: new Date(lapses + grace).toISOString(), remindedAt: null } : {}),
    };
  });
  return { next, back, extended };
}

/**
 * Credit an order spent, put back where it came from once the order is saved
 * without it (see `takeOffStoreCredit` and `takeOffKeptCredit`).
 *
 * In two halves, because the money sits in two documents and a write can lose
 * a race. The order is changed in hand first and saved by the caller; only
 * then is this run. The other way round, a save refused as stale left the
 * credit returned and still on the order, and the second try owed the same
 * money back again in cash. It may run twice: it returns only what this order
 * is still written down as having spent.
 *
 * `at` is when the order was called off. `keptBy` is who turned it down, when
 * money the shop was keeping for the buyer goes back to being kept.
 */
export async function giveCreditBack(repository: Repo, order: Order, at: string, keptBy: string | null): Promise<void> {
  const grace = creditGraceMs(order, Date.parse(at));
  for (const { id } of keptBy ? await keptCreditSources(repository, order) : []) {
    await changeOrder(repository, id, (source) => {
      const back = appliedTo(source, order.id);
      if (back <= 0) return null;
      return {
        ...source,
        credits: (source.credits ?? []).map((credit) => {
          const amount = (credit.applications ?? []).filter((entry) => entry.orderId === order.id).reduce((sum, entry) => sum + entry.amountMinor, 0);
          return amount === 0 ? credit : {
            ...credit,
            appliedMinor: Math.max(0, (credit.appliedMinor ?? 0) - amount),
            applications: (credit.applications ?? []).filter((entry) => entry.orderId !== order.id),
            status: credit.status === 'applied' ? 'held' as const : credit.status,
          };
        }),
        stageHistory: [
          ...source.stageHistory,
          { stage: source.stage, enteredAt: at, note: `💰 ${rupees(back)} of kept credit came back from "${order.itemName}".`, recordedBy: keptBy! },
        ],
        updatedAt: at,
      };
    });
  }
  await changeUser(repository, order.buyerId, (buyer) => {
    const { next, back } = withWonCreditBack(buyer.storeCredits ?? [], order, grace);
    return back > 0 ? { ...buyer, storeCredits: next } : null;
  });
}

/** Credit kept on this order that another one spent. */
const appliedTo = (source: Order, orderId: string) => (source.credits ?? []).flatMap((credit) => credit.applications ?? [])
  .filter((entry) => entry.orderId === orderId).reduce((sum, entry) => sum + entry.amountMinor, 0);

const keptCreditSources = async (repository: Repo, order: Order): Promise<Order[]> =>
  (await repository.listOrdersForBuyer(order.buyerId))
    .filter((entry) => entry.id !== order.id && entry.sellerId === order.sellerId && appliedTo(entry, order.id) > 0);

/** "3 days", "1 day 4 hours", "5 hours": a grace, said the way a person would. */
function graceWords(days: number): string {
  const whole = Math.floor(days);
  const hours = Math.round((days - whole) * 24);
  if (whole === 0) return `${Math.max(1, hours)} hour${hours === 1 ? '' : 's'}`;
  return `${whole} day${whole === 1 ? '' : 's'}${hours ? ` ${hours} hour${hours === 1 ? '' : 's'}` : ''}`;
}

/**
 * Store credit won from the shop and spent on an order that is now being
 * called off goes back as store credit - never into the refund the seller owes,
 * which is money the buyer paid and never lapses. Run before `callOffOrder`, so
 * the refund it raises is only what the buyer actually paid. Mutates `order`:
 * the caller saves it, then the credit goes back (see `giveCreditBack`).
 */
export async function takeOffStoreCredit(repository: Repo, order: Order, actorId: string, at: string): Promise<void> {
  const now = Date.parse(at);
  const grace = creditGraceMs(order, now);
  const buyer = await repository.getUserById(order.buyerId);
  const { back, extended } = withWonCreditBack(buyer?.storeCredits ?? [], order, grace);
  const paid = order.payments ?? [];
  const cash = paid.filter((payment) => !(payment.kind === 'credit' && payment.reference === WON_CREDIT_REFERENCE));
  if (back > 0) {
    order.stageHistory = [
      ...order.stageHistory,
      {
        stage: order.stage, enteredAt: new Date(now).toISOString(), recordedBy: actorId,
        note: `🎁 ${rupees(back)} of store credit went back to the buyer${extended ? `, with ${graceWords(grace / 86_400_000)} added to its time - as long as this order held it` : ''}.`,
      },
    ];
  }
  if (cash.length < paid.length) {
    order.payments = cash;
    // Otherwise an order paid wholly with it still reads as paid, with no payment
    // to show for it, and the full price is owed back in cash as well.
    if (order.paymentStatus !== 'claimed') order.paymentStatus = statusOfPayments(order);
  }
}

/**
 * Paid, part paid or unpaid, read from the payments left on the order and not
 * from `orderMoney`: with none left it would take a stale 'paid' at its word.
 */
function statusOfPayments(order: Order): 'unpaid' | 'partially_paid' | 'paid' {
  const paidMinor = (order.payments ?? []).filter((payment) => payment.kind !== 'refund')
    .reduce((sum, payment) => sum + payment.amountMinor, 0);
  return paidMinor === 0 ? 'unpaid' : paidMinor >= orderTotalMinor(order) ? 'paid' : 'partially_paid';
}

/**
 * Spends credit the seller kept for this buyer on the order being placed.
 *
 * "Keep it for their next order" used to be only a note: the next order came
 * in asking for the full price, and the credit sat there until somebody
 * remembered to move it by hand. It is moved here, at the moment the next
 * order exists - oldest credit first, never more than the order costs - and
 * written on both orders the same way a hand-moved credit is, so the buyer
 * and the seller read one account of where the money went.
 *
 * Mutates `order` (the caller saves it); saves the orders the credit came from.
 */
export async function adjustHeldCredit(repository: Repo, order: Order, actorId: string): Promise<number> {
  let owing = orderMoney(order).outstandingMinor;
  if (owing <= 0) return 0;

  const sources = (await repository.listOrdersForBuyer(order.buyerId))
    .filter((entry) => entry.id !== order.id && entry.sellerId === order.sellerId
      && (entry.credits ?? []).some((credit) => credit.status === 'held' && creditLeft(credit) > 0))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const now = new Date().toISOString();
  let applied = 0;
  for (const { id, itemName } of sources) {
    if (owing <= 0) break;
    let moved = 0;
    await changeOrder(repository, id, (source) => {
      moved = 0;
      const credits = (source.credits ?? []).map((credit) => {
        if (credit.status !== 'held') return credit;
        const take = Math.min(creditLeft(credit), owing - moved);
        if (take <= 0) return credit;
        moved += take;
        const next = {
          ...credit,
          appliedMinor: (credit.appliedMinor ?? 0) + take,
          applications: [...(credit.applications ?? []), { orderId: order.id, itemName: order.itemName, amountMinor: take, at: now }],
        };
        return { ...next, status: creditLeft(next) > 0 ? 'held' as const : 'applied' as const };
      });
      if (moved <= 0) return null;
      return {
        ...source, credits, updatedAt: now,
        stageHistory: [
          ...source.stageHistory,
          { stage: source.stage, enteredAt: now, note: `💰 ${rupees(moved)} of the kept credit went towards "${order.itemName}".`, recordedBy: actorId },
        ],
      };
    });
    if (moved <= 0) continue;
    owing -= moved;
    applied += moved;

    order.payments = [
      ...(order.payments ?? []),
      {
        id: `pay_${randomUUID().slice(0, 12)}`,
        at: now,
        kind: 'credit',
        method: 'direct',
        amountMinor: moved,
        batchId: null,
        batchTotalMinor: null,
        reference: null,
        recordedBy: actorId,
      },
    ];
    order.stageHistory = [
      ...order.stageHistory,
      { stage: order.stage, enteredAt: now, note: `💰 Credit adjusted — ${rupees(moved)} kept from "${itemName}".`, recordedBy: actorId },
    ];
  }

  applied += await spendWonCredit(repository, order, actorId, owing, now);

  if (applied > 0) {
    const money = orderMoney(order);
    order.paymentStatus = money.outstandingMinor === 0 ? 'paid' : 'partially_paid';
  }
  return applied;
}

/**
 * Puts kept credit this order spent back where it came from - for an order
 * the seller turns down before taking it on.
 *
 * The reverse of `adjustHeldCredit`: each source order gets its credit back as
 * `held`, and this order drops the credit payments, since none of that money
 * was ever the buyer paying for it. Mutates `order`: the caller saves it, then
 * the credit goes back (see `giveCreditBack`).
 */
export async function takeOffKeptCredit(repository: Repo, order: Order, actorId: string, at: string): Promise<void> {
  if (!(order.payments ?? []).some((payment) => payment.kind === 'credit')) return;
  const buyer = await repository.getUserById(order.buyerId);
  const backMinor = (await keptCreditSources(repository, order)).reduce((sum, source) => sum + appliedTo(source, order.id), 0)
    + withWonCreditBack(buyer?.storeCredits ?? [], order, creditGraceMs(order, Date.parse(at))).back;

  order.payments = (order.payments ?? []).filter((payment) => payment.kind !== 'credit');
  if (backMinor > 0) {
    order.stageHistory = [
      ...order.stageHistory,
      { stage: order.stage, enteredAt: at, note: `💰 ${rupees(backMinor)} of kept credit returned to the buyer's balance with the seller.`, recordedBy: actorId },
    ];
  }
  order.paymentStatus = statusOfPayments(order);
}

/** What setting stock aside came to. `until` is null when nothing needs holding. */
export type HoldResult = { until: string | null } | Refusal;

/**
 * Set the stock aside for this checkout while its buyer pays the seller
 * directly, before they are shown where to send the money.
 *
 * The write is checked, so of two buyers pressing at the same moment for the
 * last one, exactly one gets it; the other is told somebody is buying it,
 * before they have sent anything. Asking again while the hold is live answers
 * with the same hold: it is never stretched, so one buyer cannot keep an item
 * off sale by pressing again.
 */
export async function holdStock(repository: Repo, order: Order): Promise<HoldResult> {
  if (order.placedAt !== null) return { until: null };
  let fetched = await repository.getListing(order.listingId);
  if (holdsStock(order) && !(fetched && dealMovedOn(fetched, order))) return { until: order.stockHold!.until };
  // A price already fixed for them, on an item with nothing to set aside: the same time, not stretched.
  if (priceHeld(order) && !order.stockHold && fetched && isMultiple(fetched) && !order.pieces?.length && !unavailableReason(fetched, order)) return { until: null };
  order.priceHeldUntil = null;
  // Their last time ran out: counted now, as setting it aside again takes that hold off the listing.
  await noteLapse(repository, order, fetched);
  if (fetched?.preOrder) fetched = (await reconcilePreOrder(repository, fetched)).listing;
  const accepted = Boolean(await acceptedPlace(repository, fetched, order.buyerId));
  const unavailable = unavailableReason(fetched, order, { accepted });
  if (unavailable) return { code: 'unavailable', message: unavailable };
  const listing = fetched!;
  const shopOwner = await repository.getUserById(order.sellerId);
  const shopClosed = sellerRefusal(shopOwner);
  if (shopClosed) return { code: 'unavailable', message: shopClosed };
  if (isBanned(shopOwner, order.buyerId, 'buy')) return { code: 'unavailable', message: BANNED_FROM_BUYING };
  const preOrderRefused = await preOrderBlock(repository, listing, order);
  if (preOrderRefused) return { code: 'unavailable', message: preOrderRefused };

  // The price they are about to be told is fixed from here, so it has to be
  // the one on the item now - and one they have seen.
  const was = orderTotalMinor(order);
  const unitMoved = await repriceCheckout(repository, order, listing);
  await repriceBasket(repository, order.sellerId, order.buyerId, 'ordered', { include: [order], quiet: true });
  await settleLoyaltyOff(repository, order);
  if (unitMoved || orderTotalMinor(order) !== was) {
    return {
      code: 'price_changed',
      message: `The price changed: ${rupees(was)} is now ${rupees(orderTotalMinor(order))}. Check the new total before you pay.`,
    };
  }
  await takeLimited(repository, order, listing, 'ordered');
  if (orderTotalMinor(order) !== was) {
    await unclaimLimited(repository, order, listing);
    return { code: 'price_changed', message: `${offerGone(was, order)} Check the new total before you pay.` };
  }
  /** Not set aside after all: what was taken for it goes back. */
  const refuse = async (refusal: Refusal): Promise<Refusal> => {
    await unclaimLimited(repository, order, listing);
    return refusal;
  };

  // Nothing runs out on an item that never sells out, but its price can still change.
  if (isMultiple(listing) && !order.pieces?.length) {
    order.priceHeldUntil = new Date(Date.now() + HOLD_MINUTES * 60_000).toISOString();
    order.updatedAt = new Date().toISOString();
    await repository.updateOrder(order);
    return { until: null };
  }

  // One buyer must not be able to keep many items off sale.
  const now = Date.now();
  const mine = (await repository.listOrdersForBuyer(order.buyerId))
    .filter((other) => other.id !== order.id && other.placedAt === null);
  if (mine.filter((other) => holdsStock(other, now)).length >= MAX_LIVE_HOLDS) {
    return refuse({
      code: 'too_many_holds',
      message: `You already have ${MAX_LIVE_HOLDS} items set aside while you pay. Finish one of those first.`,
    });
  }
  const since = now - LAPSE_WINDOW_HOURS * 3_600_000;
  const lapses = [...mine, order]
    .flatMap((other) => [...(other.lapsedHolds ?? []), ...(other.stockHold && !holdsStock(other, now) ? [other.stockHold.until] : [])])
    .filter((at) => Date.parse(at) > since)
    .sort();
  if (lapses.length >= MAX_LAPSES) {
    const reopens = new Date(Date.parse(lapses[lapses.length - MAX_LAPSES]!) + LAPSE_WINDOW_HOURS * 3_600_000);
    return refuse({
      code: 'holds_paused',
      message: `${MAX_LAPSES} items were set aside for you and not paid for in time, so paying the seller directly is paused `
        + `until ${reopens.toUTCString().slice(0, 22)} UTC. You can still book.`,
    });
  }

  const until = new Date(now + HOLD_MINUTES * 60_000).toISOString();
  const held = await repository.changeListing(listing.id, listing.sellerId, (current) => {
    // Checked again on what is stored now: another buyer may have just won it.
    if (unavailableReason(current, order, { accepted })) return null;
    const kept = pruneHolds(current, order.id, now);
    return {
      ...kept,
      stockHolds: [...(kept.stockHolds ?? []), {
        orderId: order.id,
        buyerId: order.buyerId,
        units: order.pieces?.length ? 0 : order.quantity,
        ...(order.pieces?.length ? { pieceIds: order.pieces.map((piece) => piece.id) } : {}),
        until,
        toldAt: null,
      }],
    };
  });
  if (!held) {
    const again = await repository.getListing(order.listingId);
    return refuse({ code: 'unavailable', message: unavailableReason(again, order, { accepted }) ?? HELD_REFUSAL });
  }

  // A hold that lapsed on this checkout before counts against the buyer.
  if (order.stockHold) order.lapsedHolds = [...(order.lapsedHolds ?? []), order.stockHold.until].slice(-MAX_LAPSES);
  order.stockHold = { until };
  order.priceHeldUntil = until;
  order.updatedAt = new Date().toISOString();
  await repository.updateOrder(order);
  return { until };
}

/**
 * The buyer's checkouts of a private deal the shop just edited: nothing is set
 * aside for them any more, and it does not count as one they let run out. The
 * checkout itself is refused by `dealMovedOn` whether or not this gets through.
 */
export async function freeDealCheckouts(repository: Repo, listing: Listing): Promise<void> {
  if (!listing.privateFor) return;
  const open = (await repository.listOrdersForBuyer(listing.privateFor))
    .filter((order) => order.listingId === listing.id && order.placedAt === null && (order.stockHold || order.priceHeldUntil));
  for (const order of open) {
    order.stockHold = null;
    order.priceHeldUntil = null;
    await repository.updateOrder(order).catch(() => null);
  }
}

/**
 * Count a hold this checkout let run out, if it has one, towards its buyer's
 * warnings. The clock does the same; whichever comes first counts it, once.
 */
async function noteLapse(repository: Repo, order: Order, listing: Listing | null): Promise<void> {
  if (!order.stockHold || holdsStock(order)) return;
  await noteUnpaidHolds(repository, [{
    buyerId: order.buyerId, orderId: order.id, at: order.stockHold.until,
    listingId: order.listingId, sellerId: order.sellerId, title: listing?.title ?? order.itemName,
  }]);
}

/** Give back what this checkout set aside: it was deleted, or its buyer gave up. Whoever is waiting for it is told. */
export async function releaseHold(repository: Repo, order: Order): Promise<void> {
  if (!order.stockHold) return;
  const freed = await repository.changeListing(order.listingId, order.sellerId, (current) =>
    (current.stockHolds ?? []).some((hold) => hold.orderId === order.id) ? pruneHolds(current, order.id) : null,
  ).catch(() => null);
  await noteLapse(repository, order, freed);
  if (freed) await tellHoldReleased(repository, freed, order.buyerId);
}
