import { priceBasket, type AppliedOffer, type ListingOffer } from '@shared/offers';

/**
 * What one line of an item costs, worked out the way the server prices it:
 * goods, the offer that applies, shipping by quantity - and, for a pre-order
 * still filling, what it comes to once it fills. One rule, so the buy box,
 * the checkout and the order all say the same numbers.
 */
export interface LineInput {
  unitPriceMinor: number;
  quantity: number;
  shippingPerItemMinor: number | null | undefined;
  shippingBands?: readonly number[] | null;
  offers: readonly ListingOffer[] | null | undefined;
  /** For a pre-order: whether it has gone ahead, and how many spots are booked. */
  filled?: boolean;
  booked?: number;
  lockedOfferIds?: readonly string[];
  paidInFull?: boolean;
}

export interface LinePrice {
  goodsMinor: number;
  discountMinor: number;
  /** What shipping will come to. Paid later, so it is no part of the total. */
  shippingMinor: number;
  totalMinor: number;
  applied: AppliedOffer[];
}

export function priceLine(input: LineInput): LinePrice {
  const quantity = Math.max(1, input.quantity);
  const pricing = priceBasket([{
    id: 'line', listingId: 'item', lotId: null, quantity,
    unitPriceMinor: input.unitPriceMinor,
    shippingPerItemMinor: Math.max(0, input.shippingPerItemMinor ?? 0),
    shippingBands: input.shippingBands ?? null,
    offers: input.offers ?? [],
    lockedOfferIds: input.lockedOfferIds,
    groupFilled: input.filled === true,
    groupBooked: input.booked ?? 0,
    paidInFull: input.paidInFull,
    active: true,
  }], { repeatBuyer: false }).get('line')!;
  const goodsMinor = input.unitPriceMinor * quantity;
  return {
    goodsMinor,
    discountMinor: pricing.discountMinor,
    shippingMinor: pricing.shippingMinor,
    totalMinor: goodsMinor - pricing.discountMinor,
    applied: pricing.applied,
  };
}

/**
 * For a pre-order still filling: how much more comes off once it fills (a
 * group-buy reward, or the price step reached at the threshold), and the total
 * then, and whether shipping becomes free. Null when filling changes nothing.
 */
export function ifItFills(input: LineInput, threshold: number): { savedMinor: number; totalMinor: number; freeShipping: boolean } | null {
  const now = priceLine(input);
  const then = priceLine({ ...input, filled: true, booked: Math.max(input.booked ?? 0, threshold) });
  const savedMinor = now.totalMinor - then.totalMinor;
  const freeShipping = now.shippingMinor > 0 && then.shippingMinor === 0;
  return savedMinor > 0 || freeShipping ? { savedMinor: Math.max(0, savedMinor), totalMinor: then.totalMinor, freeShipping } : null;
}
