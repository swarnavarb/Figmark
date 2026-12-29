import { soldForMinor } from '../../shared/service-stores.js';
import type { Listing, Order } from '../../shared/models.js';
import type { CostStep } from '../../shared/profit.js';

/**
 * The lines an order makes in the shop's sums, and what each cost.
 *
 * One line - or, for pieces ticked off one photo and checked out together,
 * one per piece, each with its share of the order's price, so two figures
 * bought at once are costed apart. The profit book and a lot's costs both
 * read orders this way, so the two never give one order two profits.
 */
export interface BookLine {
  /** What the line's own costs and book figures are kept under. */
  key: string;
  pieceId: string | null;
  itemName: string;
  unitPriceMinor: number;
  quantity: number;
  share: number;
}

const lineKey = (orderId: string, pieceId: string | null) => (pieceId ? `${orderId}~${pieceId}` : orderId);

export function bookLines(order: Order): BookLine[] {
  const pieces = order.pieces ?? [];
  // What it was really sold for: an offer or a reward taken off the price is money the shop never had.
  const whole = soldForMinor(order);
  if (pieces.length < 2) {
    // One piece bought alone keeps the order's own key, and is still a piece: the photo's costs are not its costs.
    return [{
      key: order.id, pieceId: pieces[0]?.id ?? null, itemName: order.itemName,
      unitPriceMinor: Math.round(whole / Math.max(1, order.quantity)), quantity: order.quantity, share: 1,
    }];
  }
  const listed = pieces.reduce((sum, piece) => sum + piece.priceMinor, 0);
  let left = whole;
  return pieces.map((piece, at) => {
    const share = listed > 0 ? piece.priceMinor / listed : 1 / pieces.length;
    // The last piece takes what rounding leaves, so the lines add up to the order.
    const price = at === pieces.length - 1 ? left : Math.round(whole * share);
    left -= price;
    return { key: lineKey(order.id, piece.id), pieceId: piece.id, itemName: piece.title, unitPriceMinor: price, quantity: 1, share };
  });
}

/** A line's selling price per unit and quantity as the profit book counts them: the seller's, else the order's. */
export function bookFigures(line: BookLine, listing: Listing | undefined): { unitPriceMinor: number; quantity: number } {
  const own = listing?.orderBook?.[line.key];
  return { unitPriceMinor: own?.unitPriceMinor ?? line.unitPriceMinor, quantity: own?.quantity ?? line.quantity };
}

/**
 * What one unit of a line cost, step by step: its own costs where the seller
 * gave it some, else the item's. A piece never takes the item's, which are for
 * the whole photo.
 */
export function lineSteps(line: BookLine, listing: Listing | undefined): CostStep[] {
  return listing?.orderCosts?.[line.key] ?? (line.pieceId ? [] : listing?.costSheet?.steps ?? []);
}

/** What everything on an order cost the shop, in paise, or null while any of it has no costs. */
export function orderCostMinor(order: Order, listing: Listing | undefined): number | null {
  let total = 0;
  for (const line of bookLines(order)) {
    const steps = lineSteps(line, listing);
    if (steps.length === 0) return null;
    total += steps.reduce((sum, step) => sum + step.amountMinor, 0) * bookFigures(line, listing).quantity;
  }
  return total;
}
