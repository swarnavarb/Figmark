import type { Listing, Order, StockHold } from './models.js';

/**
 * Setting stock aside while a buyer pays the seller directly.
 *
 * A direct payment leaves the app: the buyer sends money by UPI, then comes
 * back to say so. Checking the stock only when they come back meant somebody
 * else could buy the last one in between, and the first buyer had already
 * paid. So the stock is set aside before the payment details are shown, for
 * a few minutes, and nobody else can start paying for it meanwhile.
 *
 * A hold needs nobody to end it: past `until` it simply stops counting.
 */

/** How long a buyer has to pay once the item is set aside for them. */
export const HOLD_MINUTES = 8;

/** Most items one buyer may have set aside at once. */
export const MAX_LIVE_HOLDS = 3;

/** Holds let run out within this many hours that pause a buyer from holding more. */
export const LAPSE_WINDOW_HOURS = 24;
export const MAX_LAPSES = 3;

const live = (hold: StockHold, now: number) => Date.parse(hold.until) > now;

/** Holds still counting, other than this order's own. */
export function otherHolds(listing: Pick<Listing, 'stockHolds'>, orderId: string | null, now = Date.now()): StockHold[] {
  return (listing.stockHolds ?? []).filter((hold) => hold.orderId !== orderId && live(hold, now));
}

/** Units somebody else has set aside. */
export function heldUnits(listing: Pick<Listing, 'stockHolds'>, orderId: string | null, now = Date.now()): number {
  return otherHolds(listing, orderId, now).reduce((sum, hold) => sum + hold.units, 0);
}

/** Pieces somebody else has set aside. */
export function heldPieceIds(listing: Pick<Listing, 'stockHolds'>, orderId: string | null, now = Date.now()): Set<string> {
  return new Set(otherHolds(listing, orderId, now).flatMap((hold) => hold.pieceIds ?? []));
}

/** Units this order could still have: what is left, less what others have set aside. */
export function freeUnits(listing: Pick<Listing, 'stockHolds' | 'quantityAvailable'>, orderId: string | null, now = Date.now()): number {
  return Math.max(0, listing.quantityAvailable - heldUnits(listing, orderId, now));
}

/**
 * Whether this order cannot have what it asks for only because somebody else
 * is paying for it right now: there would be enough, but for their hold.
 */
export function blockedByHold(
  listing: Pick<Listing, 'stockHolds' | 'quantityAvailable' | 'quantityMode'>,
  order: Pick<Order, 'id' | 'quantity'> & { pieces?: Order['pieces'] },
  now = Date.now(),
): boolean {
  if (order.pieces?.length) {
    const held = heldPieceIds(listing, order.id, now);
    return order.pieces.some((piece) => held.has(piece.id));
  }
  if (listing.quantityMode === 'multiple') return false;
  return order.quantity <= listing.quantityAvailable && order.quantity > freeUnits(listing, order.id, now);
}

/** When the soonest hold in the way ends: what "check back" means. */
export function soonestHoldEnd(listing: Pick<Listing, 'stockHolds'>, orderId: string | null, now = Date.now()): string | null {
  const ends = otherHolds(listing, orderId, now).map((hold) => hold.until).sort();
  return ends[0] ?? null;
}

/** The listing without holds that have stopped counting and this order's own. */
export function pruneHolds<T extends Pick<Listing, 'stockHolds'>>(listing: T, dropOrderId: string | null, now = Date.now()): T {
  if (!listing.stockHolds?.length) return listing;
  const kept = listing.stockHolds.filter((hold) => hold.orderId !== dropOrderId && (live(hold, now) || !hold.toldAt));
  return { ...listing, stockHolds: kept };
}

/** Whether this order holds stock right now. */
export function holdsStock(order: Pick<Order, 'stockHold'>, now = Date.now()): boolean {
  return Boolean(order.stockHold && Date.parse(order.stockHold.until) > now);
}

/**
 * How long after the clock runs out an "I paid" still counts at the price the
 * buyer was told to send: the money may have left before the time was up, and
 * telling the seller about it takes a minute.
 */
export const PRICE_GRACE_MINUTES = 30;

/**
 * Whether this checkout's price is fixed: its buyer has been told what to
 * send, so a price edited meanwhile is for the next buyer, not this one.
 */
export function priceHeld(order: Pick<Order, 'placedAt' | 'priceHeldUntil'>, now = Date.now()): boolean {
  return order.placedAt === null && Boolean(order.priceHeldUntil && Date.parse(order.priceHeldUntil) > now);
}

/** Whether this checkout's buyer may still say they paid at the price they were told: the time to pay, and the grace after it. */
export function priceKept(order: Pick<Order, 'placedAt' | 'priceHeldUntil'>, now = Date.now()): boolean {
  return order.placedAt === null && Boolean(order.priceHeldUntil && Date.parse(order.priceHeldUntil) + PRICE_GRACE_MINUTES * 60_000 > now);
}

/** Keeps the price through a claim made just after the time ran out. Does not save. */
export function keepPriceForClaim(order: Pick<Order, 'placedAt' | 'priceHeldUntil'>, now = Date.now()): void {
  if (order.placedAt !== null || !order.priceHeldUntil || priceHeld(order, now)) return;
  if (Date.parse(order.priceHeldUntil) + PRICE_GRACE_MINUTES * 60_000 > now) order.priceHeldUntil = new Date(now + 60_000).toISOString();
}

export const HOLD_MESSAGE = 'Someone is buying this right now.';
