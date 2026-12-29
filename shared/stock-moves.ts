/**
 * Which orders took their stock off an item, or gave it back, lately.
 *
 * An order and its item are two documents. When a request is cut short between
 * the two, whoever finishes the job has to know whether the item already moved:
 * without it a second go takes the last one twice, or puts back one too many.
 * So each move is written on the item in the same write as the count.
 */
import type { Listing, Order } from './models.js';
import { countsAsSale, isStopped, unitsOf } from './orders.js';
import { releasePieces } from './pieces.js';

export interface StockMove {
  order: string;
  way: 'out' | 'back';
  /** Whether "N sold" on the item has this order's units in it. */
  sold: boolean;
  at: string;
}

/** Work cut short is picked up within minutes; these are only for that. */
const KEEP = 40;
const KEEP_MS = 2 * 86_400_000;

type Moved = Pick<Listing, 'stockMoves'>;

/** What this order last did to the item's stock, as far back as the item remembers. */
export const lastMove = (listing: Moved, orderId: string): StockMove | null =>
  (listing.stockMoves ?? []).find((move) => move.order === orderId) ?? null;

export const withMove = (listing: Moved, orderId: string, way: StockMove['way'], at: string, sold = way === 'out'): StockMove[] => [
  ...(listing.stockMoves ?? []).filter((move) => move.order !== orderId && Date.parse(at) - Date.parse(move.at) < KEEP_MS),
  { order: orderId, way, sold, at },
].slice(-KEEP);

/**
 * The item once an order that was called off is off it, or null when that was
 * done already. Its place in a pre-order is free, and its units come off "N
 * sold" when it no longer counts as a sale - both whether or not (`units`)
 * they go back on the shelf.
 */
export function stockBack(listing: Listing, order: Order, at: string, units: boolean): Listing | null {
  const before = lastMove(listing, order.id);
  if (before?.way === 'back') return null;
  // Cut short before it took anything: there is nothing of its to put back.
  if (order.placing && before?.way !== 'out') return null;
  const inSold = before?.sold ?? order.soldCounted !== false;
  const counted = inSold && (Boolean(order.placing) || !countsAsSale(order));
  const next: Listing = {
    ...listing,
    soldCount: counted ? Math.max(0, (listing.soldCount ?? 0) - unitsOf(order)) : listing.soldCount,
    stockMoves: withMove(listing, order.id, 'back', at, inSold && !counted),
    updatedAt: at,
  };
  // Pieces go back on sale one by one: their crosses come off the photo.
  if (order.pieces?.length) return units ? { ...next, ...releasePieces(next, order.id) } : next;
  return {
    ...next,
    // An item sold without a count never had one taken off.
    quantityAvailable: listing.quantityAvailable + (units ? order.quantity : 0),
    status: units && listing.status === 'sold_out' ? 'active' : listing.status,
    preOrder: listing.preOrder
      ? { ...listing.preOrder, filledCount: Math.max(0, listing.preOrder.filledCount - order.quantity) } : null,
  };
}

/** The item with an order's units in "N sold", or out of it; null when it says so already. */
export function withSold(listing: Listing, order: Order, sold: boolean, counted: boolean, at: string): Listing | null {
  const move = lastMove(listing, order.id);
  if ((move?.sold ?? counted) === sold) return null;
  return {
    ...listing,
    soldCount: Math.max(0, (listing.soldCount ?? 0) + (sold ? unitsOf(order) : -unitsOf(order))),
    stockMoves: withMove(listing, order.id, move?.way ?? (isStopped(order.status) ? 'back' : 'out'), at, sold),
    updatedAt: at,
  };
}
