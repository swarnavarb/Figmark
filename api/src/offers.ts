import { priceHeld } from '../../shared/stock-holds.js';
import { TIMED_OFFER_KINDS, priceBasket, earlyBirdOpen, limitedOffers, offerPerk } from '../../shared/offers.js';
import type { LinePricing, OfferLine, ListingOffer } from '../../shared/offers.js';
import type { Listing, Order, PreOrder } from '../../shared/models.js';
import { deliveredAtOf } from '../../shared/delivery-eta.js';
import { inLot } from '../../shared/fulfilment.js';
import { isStopped } from '../../shared/orders.js';
import { inRound } from '../../shared/preorder.js';
import { hasAdvance, orderMoney, rupees } from '../../shared/payments.js';
import { orderTotalMinor, shippingNotYetDueMinor } from '../../shared/service-stores.js';
import type { getRepository } from './data/index.js';
import { cameFirst, heldOnItem, placedOnItem } from './offer-claims.js';
import { notify, orderNames } from './functions/notify.js';
import { choiceLink, choiceMessage, isOfferChoice, orderMessage, settlePriceChange } from './offer-refund.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * Why a basket was priced again, in the words a buyer is told.
 *
 * Lots are often decided after the sale, so the commonest reason is the shop
 * filing items into one lot - and the price follows the moment it does.
 */
export type RepriceCause = 'ordered' | 'lot' | 'cancelled' | 'placed' | 'tier' | 'filled';

const CAUSE_WORDS: Record<RepriceCause, string> = {
  ordered: 'because of what is in your basket',
  placed: 'because of what is in your basket',
  lot: 'because the shop put your items in a lot together',
  cancelled: 'because an item was cancelled or called off',
  tier: 'because the pre-order reached a new price step as more spots were booked',
  filled: 'because the pre-order filled and is going ahead',
};

/** The ways an order can be priced before anybody pays: what the listing says now. */
export function snapshotFromListing(order: Order, listing: Listing): void {
  order.shipPerItemMinor = Math.max(0, listing.shippingMinor ?? 0);
  order.shipBands = listing.shippingBands?.length ? [...listing.shippingBands] : null;
  order.offerRules = (listing.offers ?? []).map((offer) => ({ ...offer }));
  // Bought now, shipped later: shipping is charged when it can be sent.
  order.shippingLater = true;
}

/**
 * The offers this checkout earns by when it is placed and what came before it,
 * as of now. Null when the item has none.
 *
 * Early-bird is earned by being early - the first N, or before a date - and a
 * first order by nothing coming before it. Neither is promised by pressing
 * Buy: a checkout earns them while it is open, and what it is placed with is
 * kept, so a later cancellation by somebody else cannot take it back. Until
 * then they come and go with the spots, the date and the buyer's other orders.
 */
async function timedOffersNow(
  repository: Repo, order: Order, listing: Listing, buyersOrders: readonly Order[],
): Promise<string[] | null> {
  const timed = (listing.offers ?? []).filter((offer) => TIMED_OFFER_KINDS.has(offer.kind));
  if (timed.length === 0) return null;
  let before = 0;
  if (limitedOffers(timed).length > 0) {
    // A reopened pre-order's early birds are this run's first, not the listing's.
    const [placed, held] = await Promise.all([placedOnItem(repository, listing, order.id), heldOnItem(repository, listing, order.id)]);
    before = new Set([...placed.map((other) => other.id), ...held]).size;
  }
  const theirs = buyersOrders.filter((other) => other.sellerId === order.sellerId && other.id !== order.id);
  const repeat = theirs.some((other) => other.trustCountedAt && !isStopped(other.status));
  // Any order already placed with the shop - a pre-order still waiting included - means this is not the first.
  const ordered = theirs.some(cameFirst);
  return timed
    .filter((offer) => offer.kind === 'early_bird' ? earlyBirdOpen(offer, before) : offer.kind === 'repeat_buyer' ? repeat : !ordered)
    .map((offer) => offer.id);
}

/** Sets the timed offers a new checkout starts with. */
export async function lockTimedOffers(repository: Repo, order: Order, listing: Listing): Promise<void> {
  const earned = await timedOffersNow(repository, order, listing, await repository.listOrdersForBuyer(order.buyerId));
  if (earned) order.lockedOfferIds = earned;
}

function lineOf(order: Order, listing: Listing | null, groupFilled: boolean, groupBooked = 0): OfferLine {
  // Told what to send already: as fixed as a placed order, whatever the shop edits meanwhile.
  const placed = order.placedAt !== null || priceHeld(order);
  // A placed order keeps the offers it was bought under; a checkout follows the item.
  const all: readonly ListingOffer[] = placed ? (order.offerRules ?? []) : (listing?.offers ?? order.offerRules ?? []);
  // Offers the buyer gave up for a loyalty reward that clashed with them.
  const dropped = order.offersDropped;
  const rules = dropped === 'all' ? [] : dropped?.length ? all.filter((offer) => !dropped.includes(offerPerk(offer))) : all;
  const shipping = placed ? (order.shipPerItemMinor ?? 0) : Math.max(0, listing?.shippingMinor ?? order.shipPerItemMinor ?? 0);
  return {
    id: order.id,
    listingId: order.listingId,
    lotId: inLot(order) ? order.lotId : null,
    quantity: order.quantity,
    // Several items picked from one photo are one line; they count as what they are.
    items: order.pieces?.length ? order.pieces.length * order.quantity : order.quantity,
    piecePrices: order.pieces?.length ? order.pieces.map((piece) => piece.priceMinor) : null,
    unitPriceMinor: order.unitPriceMinor,
    shippingPerItemMinor: shipping,
    shippingBands: placed ? order.shipBands ?? null : listing ? listing.shippingBands ?? null : order.shipBands ?? null,
    offers: rules,
    lockedOfferIds: order.lockedOfferIds,
    groupFilled,
    groupBooked,
    paidInFull: order.paidInFull === true,
    placedAt: order.placedAt,
    finishedAt: order.status === 'delivered' ? deliveredAtOf(order) : null,
    active: !isStopped(order.status),
  };
}

/**
 * The group this order was bought with: whether it went ahead, and how many
 * were booked. An order from before a reopen belongs to the run it was placed
 * in - which went ahead, or the order would have been called off with it - and
 * the new run starting at nothing does not take back what that one earned.
 */
function groupFor(preOrder: PreOrder | null | undefined, order: Order): { filled: boolean; booked: number } {
  if (!preOrder) return { filled: false, booked: 0 };
  const at = order.placedAt;
  if (!at || inRound(preOrder, at)) {
    return { filled: Boolean(preOrder.filledAt || preOrder.proceededShortAt), booked: preOrder.filledCount };
  }
  return { filled: true, booked: preOrder.pastRuns?.find((run) => at < run.until)?.filledCount ?? preOrder.fillThreshold };
}

/**
 * What a buyer's basket from one shop would cost, order by order. Does not save.
 *
 * `timed` is the timed offers each checkout earns right now, for the caller to
 * keep; `gone` are offers one of them has just missed the last of.
 */
export async function priceBuyerBasket(
  repository: Repo,
  sellerId: string,
  buyerId: string,
  options: { without?: string; include?: Order[]; gone?: { orderId: string; offers: ReadonlySet<string> } } = {},
): Promise<{ orders: Order[]; pricing: Map<string, LinePricing>; timed: Map<string, string[]> }> {
  const mine = (await repository.listOrdersForBuyer(buyerId)).filter((order) => order.sellerId === sellerId);
  const byId = new Map(mine.map((order) => [order.id, order]));
  for (const extra of options.include ?? []) byId.set(extra.id, extra);
  const orders = [...byId.values()].filter((order) => order.id !== options.without);

  const listings = new Map((await repository.listListingsByIds(orders.map((order) => order.listingId))).map((listing) => [listing.id, listing]));
  const repeatBuyer = mine.some((order) => order.trustCountedAt && !isStopped(order.status));
  const timed = new Map<string, string[]>();
  for (const order of orders) {
    const listing = listings.get(order.listingId);
    // Placed, or told what to send: what it was bought under is kept.
    if (!listing || order.placedAt !== null || priceHeld(order) || isStopped(order.status)) continue;
    const earned = await timedOffersNow(repository, order, listing, orders);
    if (earned) timed.set(order.id, options.gone?.orderId === order.id ? earned.filter((id) => !options.gone!.offers.has(id)) : earned);
  }
  const lines = orders.map((order) => {
    const listing = listings.get(order.listingId) ?? null;
    const { filled, booked } = groupFor(listing?.preOrder, order);
    const line = lineOf(order, listing, filled, booked);
    return timed.has(order.id) ? { ...line, lockedOfferIds: timed.get(order.id)! } : line;
  });
  // Only what the buyer has gone ahead with counts towards an offer. An item
  // left in the cart is no purchase: it must not make one that was paid for
  // cheaper. So each checkout is priced as if it were placed now, beside the
  // orders already placed and not beside the rest of the cart.
  const placed = lines.filter((_, at) => orders[at]!.placedAt !== null);
  const pricing = priceBasket(placed, { repeatBuyer });
  lines.forEach((line, at) => {
    if (orders[at]!.placedAt === null) pricing.set(line.id, priceBasket([...placed, line], { repeatBuyer }).get(line.id)!);
  });
  // Shipping already paid is settled: ordering more later does not send it back.
  for (const order of orders) {
    const line = pricing.get(order.id);
    if (line && shippingSettled(order)) {
      pricing.set(order.id, {
        ...line, shippingMinor: order.shippingMinor!, applied: line.applied.filter((offer) => offer.perk !== 'shipping'),
      });
    }
  }
  return { orders, pricing, timed };
}

/** Whether this order's shipping was charged when it could be sent, and the buyer has paid it or says so. */
function shippingSettled(order: Order): boolean {
  if (!order.shippingLater || !order.shippingDueAt || !order.shippingMinor || isStopped(order.status)) return false;
  const { totalMinor, paidMinor } = orderMoney(order);
  return order.paymentStatus === 'claimed' || paidMinor > totalMinor - order.shippingMinor;
}

function describe(pricing: LinePricing): string {
  return pricing.applied.length > 0 ? pricing.applied.map((offer) => offer.label).join(', ') : 'no offer';
}

/**
 * Prices a buyer's basket from one shop again and saves what moved.
 *
 * The one place an order's shipping and discount are written. It runs when an
 * item is ordered, when the shop files items into a lot, and when an item is
 * cancelled or called off - so the price the buyer sees, the price the shop
 * sees and the price charged are always the same sum. Anything that moves a
 * placed order is told to both sides, with the reason.
 */
export async function repriceBasket(
  repository: Repo,
  sellerId: string,
  buyerId: string,
  cause: RepriceCause,
  options: { include?: Order[]; quiet?: boolean; actorId?: string; gone?: { orderId: string; offers: ReadonlySet<string> } } = {},
): Promise<Order[]> {
  const { orders, pricing, timed } = await priceBuyerBasket(repository, sellerId, buyerId, { include: options.include, gone: options.gone });
  const changed: Order[] = [];

  const live = new Map((await repository.listListingsByIds(
    orders.filter((order) => order.placedAt === null && pricing.has(order.id) && !isStopped(order.status)).map((order) => order.listingId),
  )).map((listing) => [listing.id, listing]));
  for (const order of orders) {
    const next = pricing.get(order.id);
    if (!next || isStopped(order.status)) continue;
    const before = orderTotalMinor(order);
    const laterBefore = shippingNotYetDueMinor(order);
    const moved = (order.shippingMinor ?? 0) !== next.shippingMinor || (order.offerDiscountMinor ?? 0) !== next.discountMinor;
    const unplaced = order.placedAt === null;
    // Checkouts follow their item's shipping and offers as well as their basket.
    const listing = unplaced ? live.get(order.listingId) ?? null : null;
    if (unplaced && listing && !priceHeld(order)) snapshotFromListing(order, listing);
    // What it is placed with is what it earns now, and is kept from then on.
    if (timed.has(order.id)) order.lockedOfferIds = timed.get(order.id)!;
    if (!moved && !unplaced) continue;
    if (!moved && JSON.stringify(order.appliedOffers ?? []) === JSON.stringify(next.applied)) continue;

    order.shippingMinor = next.shippingMinor;
    order.offerDiscountMinor = next.discountMinor;
    order.appliedOffers = next.applied;
    order.updatedAt = new Date().toISOString();

    const after = orderTotalMinor(order);
    // Money already paid: say what is owed back or owed on top, and keep the
    // payment status honest for orders settled outside Figmark.
    const choice = settlePriceChange(order, order.updatedAt);
    await repository.updateOrder(order);
    changed.push(order);

    const open = (order.credits ?? []).find(isOfferChoice);
    if (!options.quiet && open && (choice === 'opened' || choice === 'changed')) {
      await orderMessage(repository, order, 'seller', choiceMessage(order, open), choiceLink(order));
    }

    if (!options.quiet && !unplaced && after !== before) {
      await tellBoth(repository, order, before, after, next, cause, options.actorId);
    } else if (!options.quiet && !unplaced && shippingNotYetDueMinor(order) !== laterBefore) {
      await tellShipping(repository, order, next, cause, options.actorId);
    }
  }
  return changed;
}

/** Shipping nobody has been charged yet now comes to something else: said, with nothing to pay or refund. */
async function tellShipping(repository: Repo, order: Order, pricing: LinePricing, cause: RepriceCause, actorId?: string): Promise<void> {
  const names = await orderNames(repository, order);
  const free = pricing.shippingMinor === 0;
  const kind = free ? 'offer_applied' as const : 'offer_changed' as const;
  const is = free ? 'free' : rupees(pricing.shippingMinor);
  const why = `${CAUSE_WORDS[cause].replace(/^./, (first) => first.toUpperCase())}${free ? `: ${describe(pricing)}` : ''}.`;
  const link = `/order/${encodeURIComponent(order.id)}`;
  await notify(repository, [order.buyerId], {
    kind, title: `${free ? 'Good news: shipping' : 'Shipping'} on ${order.itemName} from ${names.shop} will be ${is}`,
    body: `${why} ${free ? 'There is no shipping to pay.' : 'You pay it once the shop has your item and can send it.'}`, link,
  }, { except: actorId });
  await notify(repository, [order.sellerId], {
    kind, title: `Shipping on ${names.buyer}'s ${order.itemName} will be ${is}`, body: why, link,
  }, { except: actorId });
}

async function tellBoth(
  repository: Repo, order: Order, before: number, after: number, pricing: LinePricing, cause: RepriceCause, actorId?: string,
): Promise<void> {
  const names = await orderNames(repository, order);
  const down = after < before;
  const diff = rupees(Math.abs(after - before));
  const link = `/order/${encodeURIComponent(order.id)}`;
  const owed = order.offerRefundDueMinor ?? 0;
  const topUp = order.offerBalanceDueMinor ?? 0;
  const why = CAUSE_WORDS[cause];

  await notify(repository, [order.buyerId], {
    kind: down ? 'offer_applied' : 'offer_changed',
    title: down
      ? `Good news: ${order.itemName} from ${names.shop} is ${diff} cheaper`
      : `The price of ${order.itemName} from ${names.shop} went up by ${diff}`,
    body: down
      ? `Now ${rupees(after)}, ${why}: ${describe(pricing)}.${owed > 0 ? ` ${rupees(owed)} you already paid is yours back: choose a refund or store credit.` : ''}`
      : `Now ${rupees(after)}, ${why}. The offer it was under no longer applies.${topUp > 0 ? ` ${rupees(topUp)} is now due.` : ''}`,
    link,
  }, { except: actorId });
  await notify(repository, [order.sellerId], {
    kind: down ? 'offer_applied' : 'offer_changed',
    title: down
      ? `${names.buyer}'s ${order.itemName} dropped by ${diff}`
      : `${names.buyer}'s ${order.itemName} went up by ${diff}`,
    body: down
      ? `Now ${rupees(after)}, ${why}: ${describe(pricing)}.${owed > 0 ? ` ${rupees(owed)} they paid is owed back: they choose a refund or store credit, and you can offer more credit.` : ''}`
      : `Now ${rupees(after)}, ${why}.${topUp > 0 ? ` They owe ${rupees(topUp)} more.` : ''}`,
    link: owed > 0 ? '/shop?tab=refunds' : link,
  }, { except: actorId });
}

/**
 * What a buyer loses if this order is taken out of their basket: the extra
 * they would pay on the others. Shown before they cancel, so it is never a
 * surprise afterwards.
 */
export async function cancellationImpact(
  repository: Repo, order: Order,
): Promise<{ extraMinor: number; lost: string[] }> {
  const { orders, pricing } = await priceBuyerBasket(repository, order.sellerId, order.buyerId, { without: order.id });
  const { pricing: now } = await priceBuyerBasket(repository, order.sellerId, order.buyerId);
  let extra = 0;
  const lost = new Set<string>();
  for (const other of orders) {
    if (isStopped(other.status)) continue;
    const had = now.get(other.id);
    const would = pricing.get(other.id);
    if (!had || !would) continue;
    const diff = (would.shippingMinor - had.shippingMinor) - (would.discountMinor - had.discountMinor);
    if (diff > 0) {
      extra += diff;
      for (const offer of had.applied) {
        if (!would.applied.some((kept) => kept.offerId === offer.offerId)) lost.add(offer.label);
      }
    }
  }
  return { extraMinor: extra, lost: [...lost] };
}

/**
 * What paying the full amount saves on an order that otherwise takes an
 * advance - the pay-in-full offer, read before the buyer chooses.
 */
export async function prepaySavingMinor(repository: Repo, order: Order): Promise<number> {
  if (!hasAdvance(order) || !(order.offerRules ?? []).some((offer) => offer.kind === 'prepay')) return 0;
  const current = await priceBuyerBasket(repository, order.sellerId, order.buyerId, { include: [{ ...order, paidInFull: false }] });
  const full = await priceBuyerBasket(repository, order.sellerId, order.buyerId, { include: [{ ...order, paidInFull: true }] });
  const a = current.pricing.get(order.id);
  const b = full.pricing.get(order.id);
  if (!a || !b) return 0;
  // Shipping that is charged later is no part of what is paid now.
  return Math.max(0, (order.shippingLater ? 0 : a.shippingMinor - b.shippingMinor) + (b.discountMinor - a.discountMinor));
}
