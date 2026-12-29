import { indiaDate } from './india-time.js';
import { shippingFor } from './shipping-bands.js';
/**
 * Seller offers: what a shop promises on an item, and how the price follows.
 *
 * One definition used by both sides. The API prices an order from it, and the
 * item page reads the very same text off it, so the offer a buyer was shown is
 * the offer they are charged by - never a promise the checkout then disagrees
 * with.
 *
 * Two rules shape everything here.
 *
 * The price on a card is the seller's price. Shipping is a separate, per-item
 * charge shown beside it ("Free shipping" or "+ ₹X shipping") and is never
 * folded into it. Offers only ever take shipping or money off; they cannot add
 * anything.
 *
 * Offers are decided by the *group* the buyer has built, not the single item.
 * "Same lot" means every item of the shop's that is travelling in one
 * shipment; "same order" means everything the buyer has from the shop, even
 * from different lots, because the shop may dispatch them together. The shop
 * says which, offer by offer. Lots are often decided after the sale, so an
 * order outside any lot yet is simply not counted toward a lot offer until it
 * is filed into one - and the price follows the moment it is.
 */

export const OFFER_KINDS = [
  'free_shipping',
  'discount',
  'bundle',
  'wholesale',
  'spend_free_shipping',
  'early_bird',
  'group_fill',
  'buy_x_get_y',
  'repeat_buyer',
  'first_order',
  'prepay',
  'fill_tiers',
] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];

/** Same shipment, or everything the buyer has from the shop. */
export type OfferScope = 'lot' | 'shop';

/** Money off: a fixed amount, or a percentage - optionally capped ("10% off, up to ₹120"). */
export type OfferValue = { type: 'fixed' | 'percent'; value: number; capMinor?: number };

export interface WholesaleTier {
  /** Units of this item in one order. */
  minQty: number;
  /** A percentage off, or a dropped price per unit (minor units). */
  type: 'percent' | 'price';
  value: number;
}

export interface ListingOffer {
  id: string;
  kind: OfferKind;
  /** free_shipping, discount: which group of items counts. */
  scope?: OfferScope;
  /** free_shipping, discount, buy_x_get_y, bundle: how many items it takes. */
  minItems?: number;
  /** Money off: a rupee amount per item, or a percentage of it. */
  discount?: OfferValue;
  /** spend_free_shipping: the order subtotal that unlocks it. */
  minSpendMinor?: number;
  /** bundle: what N of this item cost together. */
  bundlePriceMinor?: number;
  /** buy_x_get_y: how many come free. */
  freeQty?: number;
  /** wholesale: the price ladder. */
  tiers?: WholesaleTier[];
  /** early_bird: the first N orders, and/or until a date. */
  limit?: number;
  until?: string | null;
  /** group_fill: the reward is free shipping rather than money off. */
  freeShipping?: boolean;
}

export const MAX_OFFERS_PER_ITEM = 8;
export const MAX_WHOLESALE_TIERS = 4;

/** Every kind, in the order a seller picks from and a buyer reads. */
export const OFFER_KIND_INFO: Record<OfferKind, { name: string; blurb: string; groups: boolean }> = {
  free_shipping: { name: 'Free shipping on multiple items', blurb: 'Shipping is free when the buyer takes enough items together.', groups: true },
  discount: { name: 'Discount on multiple items', blurb: 'Money off each item when the buyer takes enough together.', groups: true },
  bundle: { name: 'Bundle price', blurb: 'Any N of this item for one price.', groups: false },
  wholesale: { name: 'Wholesale price', blurb: 'A lower price when buying in bulk.', groups: false },
  spend_free_shipping: { name: 'Free shipping over a spend', blurb: 'Shipping is free once the order reaches an amount.', groups: false },
  early_bird: { name: 'Early-bird price', blurb: 'A lower price for the first buyers, or until a date.', groups: false },
  group_fill: { name: 'Group-buy reward', blurb: 'A reward for everyone once the group buy fills.', groups: false },
  buy_x_get_y: { name: 'Buy X, get some free', blurb: 'Buy a number of this item and get some free.', groups: false },
  repeat_buyer: { name: 'Repeat-buyer perk', blurb: 'Money off for buyers who have bought from this shop before.', groups: false },
  first_order: { name: 'First-order offer', blurb: 'Money off a buyer\'s first purchase from this shop.', groups: false },
  prepay: { name: 'Pay-in-full discount', blurb: 'Money off for paying the whole amount instead of an advance.', groups: false },
  fill_tiers: { name: 'Price drops as it fills', blurb: 'A pre-order gets cheaper for everyone - early spots too - as more spots are booked.', groups: false },
};

/* ── Text ───────────────────────────────────────────────────────────────── */

const rupees = (minor: number): string => {
  const value = minor / 100;
  return `₹${Number.isInteger(value) ? value.toLocaleString('en-IN') : value.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
};

const moneyOff = (value: OfferValue | undefined): string =>
  !value ? 'money off'
    : value.type === 'percent' ? `${value.value}% off${value.capMinor ? ` up to ${rupees(value.capMinor)}` : ''}` : `${rupees(value.value)} off`;

/** Where the items have to be for this offer to count them. */
export const scopeWords = (scope: OfferScope | undefined): string =>
  scope === 'shop' ? 'from this shop in one order, even from different lots' : 'in the same lot';

/** The headline on the chip: short, because the row it sits in scrolls sideways. */
export function offerLabel(offer: ListingOffer): string {
  switch (offer.kind) {
    case 'free_shipping': return `Free shipping on ${offer.minItems ?? 2}+`;
    case 'discount': return `${moneyOff(offer.discount)} on ${offer.minItems ?? 2}+`;
    case 'bundle': return `Any ${offer.minItems ?? 2} for ${rupees(offer.bundlePriceMinor ?? 0)}`;
    case 'wholesale': return 'Wholesale price';
    case 'spend_free_shipping': return `Free shipping over ${rupees(offer.minSpendMinor ?? 0)}`;
    case 'early_bird': return offer.limit ? `Early bird: first ${offer.limit}` : 'Early-bird price';
    case 'group_fill': return offer.freeShipping ? 'Free shipping when it fills' : `${moneyOff(offer.discount)} when it fills`;
    case 'buy_x_get_y': return `Buy ${offer.minItems ?? 2}, get ${offer.freeQty ?? 1} free`;
    case 'repeat_buyer': return `${moneyOff(offer.discount)} for repeat buyers`;
    case 'first_order': return `${moneyOff(offer.discount)} on your first order`;
    case 'prepay': return `${moneyOff(offer.discount)} if you pay in full`;
    case 'fill_tiers': return 'Price drops as it fills';
  }
}

/** One plain sentence: what the buyer gets and what it takes. */
export function offerSummary(offer: ListingOffer): string {
  switch (offer.kind) {
    case 'free_shipping':
      return `Free shipping when you buy ${offer.minItems ?? 2} or more items ${scopeWords(offer.scope)}.`;
    case 'discount':
      return offer.discount?.type === 'percent' && offer.discount.capMinor
        ? `${offer.discount.value}% off each item, up to ${rupees(offer.discount.capMinor)} in all, when you buy ${offer.minItems ?? 2} or more items ${scopeWords(offer.scope)}.`
        : `${moneyOff(offer.discount)} each item when you buy ${offer.minItems ?? 2} or more items ${scopeWords(offer.scope)}.`;
    case 'bundle':
      return `Buy ${offer.minItems ?? 2} of this item for ${rupees(offer.bundlePriceMinor ?? 0)} together.`;
    case 'wholesale':
      return (offer.tiers ?? []).map((tier) =>
        `${tier.minQty}+ units: ${tier.type === 'percent' ? `${tier.value}% off` : `${rupees(tier.value)} each`}`).join(' · ');
    case 'spend_free_shipping':
      return `Free shipping when your order from this shop comes to ${rupees(offer.minSpendMinor ?? 0)} or more.`;
    case 'early_bird': {
      const parts = [
        offer.limit ? `the first ${offer.limit} orders` : null,
        offer.until ? `orders placed by ${indiaDate(offer.until)}` : null,
      ].filter(Boolean);
      return `${moneyOff(offer.discount)} for ${parts.join(' and ') || 'early buyers'}.`;
    }
    case 'group_fill':
      return offer.freeShipping
        ? 'Everyone in this group buy gets free shipping once it fills.'
        : `Everyone in this group buy gets ${moneyOff(offer.discount)} once it fills.`;
    case 'buy_x_get_y':
      return `Buy ${offer.minItems ?? 2} of this item and get ${offer.freeQty ?? 1} free.`;
    case 'repeat_buyer':
      return `${moneyOff(offer.discount)} if you have bought from this shop before.`;
    case 'first_order':
      return `${moneyOff(offer.discount)} if this is your first purchase from this shop.`;
    case 'prepay':
      return `${moneyOff(offer.discount)} when you pay the full amount rather than an advance.`;
    case 'fill_tiers':
      return (offer.tiers ?? []).map((tier) =>
        `${tier.minQty}+ spots booked: ${tier.type === 'percent' ? `${tier.value}% off` : `${rupees(tier.value)} each`}`).join(' · ') + ' - for everyone in it.';
  }
}

/** When shipping is paid, wherever its price is shown to a buyer. */
export const SHIPPING_LATER = 'You pay shipping later, once the shop has your item and can send it. We will tell you when.';

/**
 * The terms, shown on the offer, at checkout and on the order.
 *
 * The cancellation line is the one that matters: an offer is earned by the
 * group, so taking one item out can lose it for the rest, and nobody should
 * learn that after the fact.
 */
export function offerTerms(offer: ListingOffer): string[] {
  const terms: string[] = [];
  if (offer.kind === 'free_shipping' || offer.kind === 'discount') {
    terms.push(offer.scope === 'shop'
      ? 'Counts every item you order from this shop, even if they travel in different lots, as long as the shop dispatches them together.'
      : 'Counts items that are in the same lot. If a lot is not decided yet, the offer applies as soon as the shop puts your items in the same one, and your price updates automatically.');
    terms.push('If you cancel an item, or an item is called off, and the rest no longer qualify, this offer ends and the price of the remaining items goes back up.');
  }
  if (givesFreeShipping(offer)) {
    terms.push('Shipping is worked out when the shop can send your item. Shipping you have already paid by then is not returned if you order more later.');
  }
  if (offer.kind === 'spend_free_shipping') {
    terms.push('The spend is worked out on the price of your items before shipping. If cancelling an item brings you under it, shipping is charged again.');
  }
  if (offer.kind === 'bundle' || offer.kind === 'buy_x_get_y' || offer.kind === 'wholesale') {
    terms.push('Applies to the quantity you order of this item. Lowering the quantity below the minimum removes the offer.');
  }
  if (offer.kind === 'early_bird') {
    terms.push('Decided when you place your order and kept for it, even if the limit fills afterwards. A cancelled order does not hand its place to anyone.');
  }
  if (offer.kind === 'group_fill') {
    terms.push('Given only if the group buy goes ahead. If it does not, the order is handled under the pre-order rules instead.');
    if (!offer.freeShipping) terms.push(STACKS_ON_WHOLESALE);
  }
  if (offer.kind === 'repeat_buyer' || offer.kind === 'first_order') {
    terms.push('Based on your completed orders with this shop at the time you order.');
  }
  if (offer.kind === 'prepay') {
    terms.push('Applies only if you choose to pay the full amount up front.');
  }
  if (offer.kind === 'fill_tiers') {
    terms.push('Counts spots booked and paid for by everyone. When a step is reached, everyone already in pays the lower price too - anything paid over it comes back as a refund or store credit, your choice.');
    terms.push('If people drop out and the count falls below a step, the price goes back up for orders not yet paid.');
  }
  terms.push('One discount from each offer. If more than one offer gives money off, you get the best one for each item rather than all of them added together - except a group-buy reward, which comes on top of a wholesale price.');
  terms.push('Offers can be changed or removed by the shop for future orders, but never for an order you have already placed.');
  terms.push(`Shipping is charged per item unless an offer says otherwise. ${SHIPPING_LATER}`);
  return terms;
}

/* ── Validation ─────────────────────────────────────────────────────────── */

const whole = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function cleanValue(raw: unknown): OfferValue | null {
  if (!raw || typeof raw !== 'object') return null;
  const { type, value, capMinor } = raw as { type?: unknown; value?: unknown; capMinor?: unknown };
  if (type === 'percent') {
    if (!whole(value, 1, 90)) return null;
    // No cap, or one of ₹1 or more.
    if (capMinor === undefined || capMinor === null || capMinor === 0) return { type, value };
    return whole(capMinor, 100, 100_000_000) ? { type, value, capMinor } : null;
  }
  if (type === 'fixed') return whole(value, 100, 100_000_000) ? { type, value } : null;
  return null;
}

/**
 * The offers a seller sent, checked and cleaned, or the first thing wrong.
 *
 * Strict on purpose: an offer with a missing number is a promise nobody can
 * price, so it is refused rather than guessed at.
 */
/** Said wherever a group-buy reward and a wholesale price meet. */
export const STACKS_ON_WHOLESALE = 'If you also buy at a wholesale price, this comes off on top of the wholesale price once the group fills.';

/**
 * Offers that cannot go on a pre-order. "Discount on multiple items" counts
 * items in the same lot or order, and a pre-order books one place at a time -
 * the bulk saving on a pre-order is the wholesale price.
 */
export const NOT_ON_PRE_ORDER: readonly OfferKind[] = ['discount'];

/** What the seller is told when a pre-order turns away an offer. */
export const PRE_ORDER_REFUSES = `${OFFER_KIND_INFO.discount.name} can't be used on a pre-order. Use a wholesale price for bulk buyers instead.`;

/** Why these offers cannot go on a pre-order, or null when they can. */
export function preOrderOfferClash(offers: readonly Pick<ListingOffer, 'kind'>[] | null | undefined, preOrder: boolean): string | null {
  if (!preOrder && (offers ?? []).some((offer) => offer.kind === 'fill_tiers')) return `${OFFER_KIND_INFO.fill_tiers.name} is for pre-orders only.`;
  return preOrder && (offers ?? []).some((offer) => NOT_ON_PRE_ORDER.includes(offer.kind)) ? PRE_ORDER_REFUSES : null;
}

/** What the buyer is told when an item already ships free. */
export const FREE_SHIPPING_TAKEN = "Free shipping is already selected for this item, so free shipping can't be an offer.";

/** An offer whose reward is free shipping. */
export function givesFreeShipping(offer: Pick<ListingOffer, 'kind' | 'freeShipping'>): boolean {
  return offer.kind === 'free_shipping' || offer.kind === 'spend_free_shipping' || (offer.kind === 'group_fill' && offer.freeShipping === true);
}

/** Offers as a buyer reads them: free shipping always first, the rest in the shop's order. */
export function offersInOrder<T extends Pick<ListingOffer, 'kind' | 'freeShipping'>>(offers: readonly T[]): T[] {
  return [...offers.filter(givesFreeShipping), ...offers.filter((offer) => !givesFreeShipping(offer))];
}

/** The way an item's paid shipping becomes free, in a card's few words: "Free ship on 2+". Null when there is none. */
export function freeShipShort(offers: readonly ListingOffer[] | null | undefined): string | null {
  const ship = (offers ?? []).filter((offer) => offer.kind === 'free_shipping')
    .sort((a, b) => (a.minItems ?? 2) - (b.minItems ?? 2))[0];
  if (ship) return `Free ship on ${ship.minItems ?? 2}+`;
  const spend = (offers ?? []).find((offer) => offer.kind === 'spend_free_shipping');
  return spend ? `Free ship over ${rupees(spend.minSpendMinor ?? 0)}` : null;
}

/** Free shipping on the item and free shipping as an offer: the offer gives nothing. Null when there is no clash. */
export function shippingOfferClash(offers: readonly Pick<ListingOffer, 'kind' | 'freeShipping'>[] | null | undefined, shippingMinor: number | null | undefined): string | null {
  return shippingMinor === 0 && (offers ?? []).some(givesFreeShipping) ? FREE_SHIPPING_TAKEN : null;
}

export function cleanOffers(raw: unknown, unitPriceMinor?: number): { offers: ListingOffer[]; error: string | null } {
  if (raw === undefined || raw === null) return { offers: [], error: null };
  if (!Array.isArray(raw)) return { offers: [], error: 'Offers must be a list.' };
  if (raw.length > MAX_OFFERS_PER_ITEM) return { offers: [], error: `An item can carry at most ${MAX_OFFERS_PER_ITEM} offers.` };

  const offers: ListingOffer[] = [];
  const seen = new Set<string>();
  for (const [index, item] of raw.entries()) {
    const source = (item ?? {}) as Record<string, unknown>;
    const kind = source.kind as OfferKind;
    if (!OFFER_KINDS.includes(kind)) return { offers: [], error: `Offer ${index + 1}: pick what kind of offer it is.` };
    if (seen.has(kind) && kind !== 'discount' && kind !== 'free_shipping') {
      return { offers: [], error: `${OFFER_KIND_INFO[kind].name} can only be added once per item.` };
    }
    seen.add(kind);
    const where = `${OFFER_KIND_INFO[kind].name}:`;
    const offer: ListingOffer = {
      id: typeof source.id === 'string' && source.id.length > 0 && source.id.length <= 40 ? source.id : `${kind}_${index + 1}`,
      kind,
    };

    if (kind === 'free_shipping' || kind === 'discount') {
      if (!whole(source.minItems, 2, 100)) return { offers: [], error: `${where} say how many items it takes (2 or more).` };
      offer.minItems = source.minItems;
      offer.scope = source.scope === 'shop' ? 'shop' : 'lot';
    }
    if (kind === 'discount' || kind === 'early_bird' || kind === 'repeat_buyer' || kind === 'first_order' || kind === 'prepay'
      || (kind === 'group_fill' && source.freeShipping !== true)) {
      const discount = cleanValue(source.discount);
      if (!discount) return { offers: [], error: `${where} give an amount off (₹1 or more) or a percentage (1 to 90).` };
      if (discount.type === 'fixed' && unitPriceMinor !== undefined && discount.value >= unitPriceMinor) {
        return { offers: [], error: `${where} the amount off has to be less than the item's price.` };
      }
      offer.discount = discount;
    }
    if (kind === 'group_fill') offer.freeShipping = source.freeShipping === true;
    if (kind === 'bundle') {
      if (!whole(source.minItems, 2, 100)) return { offers: [], error: `${where} say how many items make a bundle (2 or more).` };
      if (!whole(source.bundlePriceMinor, 100, 1_000_000_000)) return { offers: [], error: `${where} give the bundle price.` };
      if (unitPriceMinor !== undefined && source.bundlePriceMinor >= unitPriceMinor * source.minItems) {
        return { offers: [], error: `${where} the bundle price has to be less than buying them one by one.` };
      }
      offer.minItems = source.minItems;
      offer.bundlePriceMinor = source.bundlePriceMinor;
    }
    if (kind === 'buy_x_get_y') {
      if (!whole(source.minItems, 1, 100)) return { offers: [], error: `${where} say how many to buy.` };
      if (!whole(source.freeQty, 1, 100)) return { offers: [], error: `${where} say how many come free.` };
      offer.minItems = source.minItems;
      offer.freeQty = source.freeQty;
    }
    if (kind === 'spend_free_shipping') {
      if (!whole(source.minSpendMinor, 100, 1_000_000_000)) return { offers: [], error: `${where} give the spend that unlocks it.` };
      offer.minSpendMinor = source.minSpendMinor;
    }
    if (kind === 'early_bird') {
      const limit = source.limit === undefined || source.limit === null ? null : source.limit;
      const until = typeof source.until === 'string' && source.until ? source.until : null;
      if (limit === null && !until) return { offers: [], error: `${where} set a number of buyers, a date, or both.` };
      if (limit !== null) {
        if (!whole(limit, 1, 10_000)) return { offers: [], error: `${where} the number of early buyers must be a whole number.` };
        offer.limit = limit;
      }
      if (until) {
        if (!Number.isFinite(Date.parse(until))) return { offers: [], error: `${where} that date is not valid.` };
        offer.until = until;
      }
    }
    if (kind === 'wholesale' || kind === 'fill_tiers') {
      const tiers = Array.isArray(source.tiers) ? source.tiers : [];
      if (tiers.length === 0 || tiers.length > MAX_WHOLESALE_TIERS) {
        return { offers: [], error: `${where} add between 1 and ${MAX_WHOLESALE_TIERS} price steps.` };
      }
      const cleaned: WholesaleTier[] = [];
      for (const tier of tiers as Record<string, unknown>[]) {
        if (!whole(tier.minQty, 2, 100_000)) return { offers: [], error: `${where} each step needs a quantity of 2 or more.` };
        if (tier.type === 'percent') {
          if (!whole(tier.value, 1, 90)) return { offers: [], error: `${where} a percentage step is 1 to 90.` };
        } else if (tier.type === 'price') {
          if (!whole(tier.value, 100, 1_000_000_000)) return { offers: [], error: `${where} give each dropped price.` };
          if (unitPriceMinor !== undefined && tier.value >= unitPriceMinor) {
            return { offers: [], error: `${where} a dropped price has to be lower than the normal price.` };
          }
        } else {
          return { offers: [], error: `${where} each step is a percentage or a dropped price.` };
        }
        cleaned.push({ minQty: tier.minQty as number, type: tier.type, value: tier.value as number });
      }
      cleaned.sort((a, b) => a.minQty - b.minQty);
      for (let i = 1; i < cleaned.length; i += 1) {
        if (cleaned[i]!.minQty === cleaned[i - 1]!.minQty) return { offers: [], error: `${where} each step needs a different quantity.` };
      }
      offer.tiers = cleaned;
    }
    offers.push(offer);
  }
  // Stored with free shipping first, so every place that lists them shows it first.
  return { offers: offersInOrder(offers), error: null };
}

/** The headline for a card: the lowest wholesale price, when the item has one. */
export function wholesaleHint(
  offers: readonly ListingOffer[] | undefined,
  unitPriceMinor: number,
): { minQty: number; priceMinor: number } | null {
  const wholesale = (offers ?? []).find((offer) => offer.kind === 'wholesale');
  if (!wholesale?.tiers?.length) return null;
  const best = [...wholesale.tiers]
    .map((tier) => ({ minQty: tier.minQty, priceMinor: tier.type === 'price' ? tier.value : Math.round(unitPriceMinor * (100 - tier.value) / 100) }))
    .sort((a, b) => a.priceMinor - b.priceMinor)[0];
  return best ?? null;
}

/* ── Pricing ────────────────────────────────────────────────────────────── */

/**
 * Whether an early-bird offer is still open for an order being placed now.
 * `ordersBefore` is how many orders the item already has.
 */
export function earlyBirdOpen(offer: ListingOffer, ordersBefore: number, now: number = Date.now()): boolean {
  if (offer.kind !== 'early_bird') return false;
  if (offer.limit && ordersBefore >= offer.limit) return false;
  if (offer.until && Date.parse(offer.until) < now) return false;
  return true;
}

/** Offers settled by when the order is placed and what came before it. */
export const TIMED_OFFER_KINDS: ReadonlySet<OfferKind> = new Set<OfferKind>(['early_bird', 'first_order', 'repeat_buyer']);

/** Early birds with a number of spots, which orders placed at the same moment compete for. */
export const limitedOffers = (offers: readonly ListingOffer[]): ListingOffer[] =>
  offers.filter((offer) => offer.kind === 'early_bird' && Boolean(offer.limit));

/** One order line, as the pricing sees it. */
export interface OfferLine {
  id: string;
  listingId: string;
  /** The real lot it is travelling in, or null while it waits for one. */
  lotId: string | null;
  quantity: number;
  /**
   * How many things the line holds, for offers that count items ("2 or more"):
   * the quantity, or - for several items picked from one photo, which is one
   * line of quantity 1 - how many were picked. They ship together in one
   * parcel, so they count together whether or not a lot holds them yet.
   */
  items?: number;
  /**
   * What each item costs, when the line holds different ones: the pieces picked
   * from one photo. Together they come to `unitPriceMinor`, and an offer "off
   * each item" is worked out on every one of them.
   */
  piecePrices?: readonly number[] | null;
  unitPriceMinor: number;
  /** What the shop charges to ship one of it, before any offer. */
  shippingPerItemMinor: number;
  /** Shipping by quantity, when the shop set it that way (see shared/shipping-bands.ts). */
  shippingBands?: readonly number[] | null;
  offers: readonly ListingOffer[];
  /** Offers earned at the moment of ordering - early bird, first order, repeat buyer - and kept. */
  lockedOfferIds?: readonly string[];
  /** The group buy this line belongs to has filled. */
  groupFilled?: boolean;
  /** Spots booked in the pre-order this line belongs to, for a price that drops as it fills. */
  groupBooked?: number;
  /** The buyer is paying the full amount rather than an advance. */
  paidInFull?: boolean;
  /** When it was ordered; empty for a checkout still open. */
  placedAt?: string | null;
  /** When it reached the buyer; empty while it is on its way. */
  finishedAt?: string | null;
  /** Called off or cancelled lines are left out of every count. */
  active: boolean;
}

export interface OfferWho {
  /** Has completed an order with this shop before. */
  repeatBuyer: boolean;
}

/**
 * What kind of thing an offer or a loyalty reward gives. Two of the same kind
 * on one order clash - money and money, a free item and a free item, free
 * shipping and free shipping - and the buyer picks one. Different kinds go
 * together.
 */
export type Perk = 'money' | 'freebie' | 'shipping';

export const PERK_WORDS: Record<Perk, string> = { money: 'money off or back', freebie: 'a free item', shipping: 'free shipping' };

export function offerPerk(offer: Pick<ListingOffer, 'kind'> & { freeShipping?: boolean }): Perk {
  if (offer.kind === 'free_shipping' || offer.kind === 'spend_free_shipping') return 'shipping';
  if (offer.kind === 'buy_x_get_y') return 'freebie';
  if (offer.kind === 'group_fill' && offer.freeShipping) return 'shipping';
  return 'money';
}

/** The kinds of thing the offers on an order gave. */
export function appliedPerks(applied: readonly Pick<AppliedOffer, 'kind' | 'savedMinor' | 'perk'>[] | undefined): Perk[] {
  return [...new Set((applied ?? []).filter((offer) => offer.savedMinor > 0).map((offer) => offer.perk ?? offerPerk(offer)))];
}

export interface AppliedOffer {
  offerId: string;
  kind: OfferKind;
  /** Money off, or free shipping: `group_fill` can be either. */
  perk?: Perk;
  label: string;
  /** What it took off this line: money and shipping together. */
  savedMinor: number;
}

export interface LinePricing {
  /** What shipping this line costs the buyer now. */
  shippingMinor: number;
  /** What every offer together took off the goods. */
  discountMinor: number;
  applied: AppliedOffer[];
}

const percentOf = (amount: number, percent: number): number => Math.round(amount * percent / 100);

/** The items on a line that cost the same: how many, and what one costs. Pieces picked from one photo each have their own price. */
type PricedItems = readonly { unitMinor: number; count: number }[];

function pricedItems(line: OfferLine): PricedItems {
  return line.piecePrices?.length
    ? line.piecePrices.map((unitMinor) => ({ unitMinor, count: line.quantity }))
    : [{ unitMinor: line.unitPriceMinor, count: line.quantity }];
}

/** What `per` takes off every item, never taking one below ₹1. */
const offEach = (items: PricedItems, per: (unitMinor: number) => number): number =>
  items.reduce((sum, { unitMinor, count }) => sum + Math.min(Math.max(0, per(unitMinor)), Math.max(0, unitMinor - 100)) * count, 0);

/** What the `howMany` cheapest items cost: the ones that come free, or make up a set. */
function cheapest(items: PricedItems, howMany: number): number {
  let left = howMany;
  let sum = 0;
  for (const { unitMinor, count } of [...items].sort((a, b) => a.unitMinor - b.unitMinor)) {
    const take = Math.min(left, count);
    sum += take * unitMinor;
    left -= take;
  }
  return sum;
}

function valueOff(value: OfferValue, items: PricedItems): number {
  const off = offEach(items, (unitMinor) => (value.type === 'percent' ? percentOf(unitMinor, value.value) : value.value));
  // A capped percentage stops at the cap, for the whole line.
  return value.type === 'percent' && value.capMinor ? Math.min(off, value.capMinor) : off;
}

/** Items counted toward a line's group offer, by the scope the shop chose. */
/**
 * Whether two orders were ever open at the same time. One that had already
 * reached the buyer before the other was placed is a finished purchase, not
 * part of the same one: it neither earns the new order an offer nor gets one
 * from it.
 */
function boughtTogether(a: OfferLine, b: OfferLine): boolean {
  const doneBefore = (one: OfferLine, other: OfferLine) =>
    Boolean(one.finishedAt && (!other.placedAt || one.finishedAt <= other.placedAt));
  return a.id === b.id || (!doneBefore(a, b) && !doneBefore(b, a));
}

function groupCount(line: OfferLine, lines: readonly OfferLine[], scope: OfferScope | undefined): number {
  const inGroup = scope === 'shop'
    ? lines.filter((other) => other.active && boughtTogether(line, other))
    : line.lotId
      ? lines.filter((other) => other.active && other.lotId === line.lotId)
      : [line];
  return inGroup.reduce((sum, other) => sum + (other.items ?? other.quantity), 0);
}

/**
 * Prices every line of one buyer's basket from one shop.
 *
 * Pure: the same lines always price the same, so the item page can show
 * progress, the checkout can show the total and the server can reprice when a
 * lot is filled, all from this one function.
 *
 * Money off: of every offer that qualifies, a line gets the single best one -
 * offers are not stacked, which keeps both the maths and the promise simple.
 * The one exception: a group-buy reward's money off comes on top of the
 * wholesale price (see `STACKS_ON_WHOLESALE`).
 * Shipping: free if any qualifying offer says so.
 */
export function priceBasket(
  lines: readonly OfferLine[],
  who: OfferWho,
): Map<string, LinePricing> {
  const result = new Map<string, LinePricing>();

  for (const line of lines) {
    const base = line.unitPriceMinor * line.quantity;
    const items = pricedItems(line);
    const count = items.reduce((sum, item) => sum + item.count, 0);
    if (!line.active) {
      result.set(line.id, { shippingMinor: 0, discountMinor: 0, applied: [] });
      continue;
    }

    let shipFree: { offer: ListingOffer } | null = null;
    const moneyOffers: { offer: ListingOffer; off: number }[] = [];
    const freeShip = (offer: ListingOffer) => { shipFree ??= { offer }; };

    for (const offer of line.offers) {
      switch (offer.kind) {
        case 'free_shipping':
          if (groupCount(line, lines, offer.scope) >= (offer.minItems ?? 2)) freeShip(offer);
          break;
        case 'discount':
          if (offer.discount && groupCount(line, lines, offer.scope) >= (offer.minItems ?? 2)) {
            moneyOffers.push({ offer, off: valueOff(offer.discount, items) });
          }
          break;
        case 'bundle': {
          const size = offer.minItems ?? 2;
          const sets = Math.floor(count / size);
          const off = cheapest(items, sets * size) - sets * (offer.bundlePriceMinor ?? 0);
          if (sets > 0 && off > 0) moneyOffers.push({ offer, off });
          break;
        }
        case 'fill_tiers':
        case 'wholesale': {
          const reached = offer.kind === 'fill_tiers' ? line.groupBooked ?? 0 : count;
          const tier = [...(offer.tiers ?? [])].filter((t) => reached >= t.minQty).sort((a, b) => b.minQty - a.minQty)[0];
          if (!tier) break;
          const off = offEach(items, (unitMinor) => (tier.type === 'percent' ? percentOf(unitMinor, tier.value) : unitMinor - tier.value));
          if (off > 0) moneyOffers.push({ offer, off });
          break;
        }
        case 'spend_free_shipping': {
          const spent = lines.filter((other) => other.active && boughtTogether(line, other))
            .reduce((sum, other) => sum + other.unitPriceMinor * other.quantity, 0);
          if (spent >= (offer.minSpendMinor ?? Infinity)) freeShip(offer);
          break;
        }
        case 'early_bird':
          // Earned at the moment of ordering (see `earlyBirdOpen`) and kept.
          if (offer.discount && line.lockedOfferIds?.includes(offer.id)) {
            moneyOffers.push({ offer, off: valueOff(offer.discount, items) });
          }
          break;
        case 'group_fill':
          if (line.groupFilled) {
            if (offer.freeShipping) freeShip(offer);
            else if (offer.discount) moneyOffers.push({ offer, off: valueOff(offer.discount, items) });
          }
          break;
        case 'buy_x_get_y': {
          const set = (offer.minItems ?? 1) + (offer.freeQty ?? 1);
          const free = Math.floor(count / set) * (offer.freeQty ?? 1);
          if (free > 0) moneyOffers.push({ offer, off: cheapest(items, free) });
          break;
        }
        case 'repeat_buyer':
        case 'first_order': {
          // Settled when the order was made and kept, so finishing one order
          // never takes a first-order offer off another still on its way.
          const qualifies = line.lockedOfferIds
            ? line.lockedOfferIds.includes(offer.id)
            : offer.kind === 'repeat_buyer' ? who.repeatBuyer : !who.repeatBuyer;
          if (qualifies && offer.discount) moneyOffers.push({ offer, off: valueOff(offer.discount, items) });
          break;
        }
        case 'prepay':
          if (line.paidInFull && offer.discount) moneyOffers.push({ offer, off: valueOff(offer.discount, items) });
          break;
      }
    }

    // The one exception to "never stacked": a group-buy's money off is given
    // on top of the wholesale price, worked out on that lower price - buying
    // in bulk and filling the group are two different things a buyer did.
    const wholesale = moneyOffers.find((entry) => entry.offer.kind === 'wholesale');
    const groupOff = moneyOffers.find((entry) => entry.offer.kind === 'group_fill');
    const candidates: { parts: { offer: ListingOffer; off: number }[]; off: number }[] =
      moneyOffers.map((entry) => ({ parts: [entry], off: entry.off }));
    if (wholesale && groupOff?.offer.discount) {
      const unitAfter = Math.round(line.unitPriceMinor - wholesale.off / line.quantity);
      const extra = valueOff(groupOff.offer.discount, [{ unitMinor: unitAfter, count: line.quantity }]);
      if (extra > 0) candidates.push({ parts: [wholesale, { offer: groupOff.offer, off: extra }], off: wholesale.off + extra });
    }
    const best = candidates.sort((a, b) => b.off - a.off)[0];
    const discountMinor = Math.min(best?.off ?? 0, Math.max(0, base - 100 * count));
    const fullShipping = shippingFor(line.shippingPerItemMinor, line.shippingBands, line.quantity);
    const free = shipFree as { offer: ListingOffer } | null;
    const applied: AppliedOffer[] = [];
    if (best && discountMinor > 0) {
      // Split what came off between the parts, the last taking any trim to the ₹1 floor.
      let left = discountMinor;
      best.parts.forEach((part, index) => {
        const savedMinor = index === best.parts.length - 1 ? left : Math.min(part.off, left);
        left -= savedMinor;
        if (savedMinor > 0) {
          applied.push({ offerId: part.offer.id, kind: part.offer.kind, perk: offerPerk(part.offer) === 'freebie' ? 'freebie' : 'money', label: offerLabel(part.offer), savedMinor });
        }
      });
    }
    if (free && fullShipping > 0) {
      applied.push({ offerId: free.offer.id, kind: free.offer.kind, perk: 'shipping', label: offerLabel(free.offer), savedMinor: fullShipping });
    }
    result.set(line.id, { shippingMinor: free ? 0 : fullShipping, discountMinor, applied });
  }
  return result;
}

/**
 * How close a buyer is to an offer they have not got yet, in generic words.
 *
 * Lots are often decided later, so this never promises a lot: it says what is
 * still needed and where it counts.
 */
export function nextStepFor(offer: ListingOffer, have: { items: number; spendMinor: number }): string | null {
  if (offer.kind === 'free_shipping' || offer.kind === 'discount') {
    const need = (offer.minItems ?? 2) - have.items;
    if (need <= 0) return null;
    return `Add ${need} more ${need === 1 ? 'item' : 'items'} ${offer.scope === 'shop' ? 'from this shop' : 'to the same lot'} to get this.`;
  }
  if (offer.kind === 'spend_free_shipping') {
    const need = (offer.minSpendMinor ?? 0) - have.spendMinor;
    return need > 0 ? `Spend ${rupees(need)} more with this shop to get this.` : null;
  }
  return null;
}

/* ── Starters ───────────────────────────────────────────────────────────── */

const newOfferId = (kind: OfferKind): string => `${kind}_${Math.random().toString(36).slice(2, 8)}`;

/** A new offer of this kind with sensible numbers for an item at this price, for the seller to adjust. */
export function starterOffer(kind: OfferKind, priceMinor: number): ListingOffer {
  const id = newOfferId(kind);
  switch (kind) {
    case 'free_shipping': return { id, kind, scope: 'lot', minItems: 2 };
    case 'discount': return { id, kind, scope: 'lot', minItems: 2, discount: { type: 'fixed', value: Math.max(100, Math.round(priceMinor * 0.05 / 100) * 100) } };
    case 'bundle': return { id, kind, minItems: 3, bundlePriceMinor: Math.max(100, Math.round(priceMinor * 3 * 0.9 / 100) * 100) };
    case 'wholesale': return { id, kind, tiers: [{ minQty: 10, type: 'percent', value: 10 }] };
    case 'spend_free_shipping': return { id, kind, minSpendMinor: Math.max(100, priceMinor * 2) };
    case 'early_bird': return { id, kind, limit: 10, discount: { type: 'percent', value: 10 } };
    case 'group_fill': return { id, kind, freeShipping: true };
    case 'buy_x_get_y': return { id, kind, minItems: 2, freeQty: 1 };
    case 'repeat_buyer': return { id, kind, discount: { type: 'percent', value: 5 } };
    case 'first_order': return { id, kind, discount: { type: 'percent', value: 5 } };
    case 'prepay': return { id, kind, discount: { type: 'percent', value: 3 } };
    case 'fill_tiers': return { id, kind, tiers: [{ minQty: 10, type: 'percent', value: 5 }, { minQty: 20, type: 'percent', value: 10 }] };
  }
}

/* ── Price that drops as it fills ───────────────────────────────────────── */

/** The steps of a pre-order's "price drops as it fills" offer, as prices per spot, lowest count first. */
export function fillTierSteps(offers: readonly ListingOffer[] | null | undefined, unitPriceMinor: number): { atCount: number; priceMinor: number }[] {
  const offer = (offers ?? []).find((entry) => entry.kind === 'fill_tiers');
  return [...(offer?.tiers ?? [])]
    .sort((a, b) => a.minQty - b.minQty)
    .map((tier) => ({
      atCount: tier.minQty,
      priceMinor: tier.type === 'price' ? tier.value : Math.max(100, unitPriceMinor - Math.round(unitPriceMinor * tier.value / 100)),
    }));
}

/** Which step a count has reached: -1 before the first. Moving it reprices everybody in the pre-order. */
export function fillTierIndex(offers: readonly ListingOffer[] | null | undefined, booked: number): number {
  const offer = (offers ?? []).find((entry) => entry.kind === 'fill_tiers');
  if (!offer?.tiers?.length) return -1;
  return [...offer.tiers].sort((a, b) => a.minQty - b.minQty).filter((tier) => booked >= tier.minQty).length - 1;
}

