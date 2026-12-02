/**
 * The offer planner: everything a shop gives away on one item, added up.
 *
 * A shop rewards people in four places that were set on four screens - item
 * offers, an affiliate commission (and the link discount that comes with it),
 * a Spread the word drive, and loyalty cards. Each is fine alone. Together,
 * one brand-new buyer arriving through a friend's link can collect a link
 * discount, a first-order discount and welcome credit, while the friend is
 * paid both a commission and drive credit for the same person. Nobody saw the
 * total, so shops lost money without meaning to.
 *
 * This works out, from the same pricing the checkout uses (`priceBasket`):
 *
 * - the worst case: the most one buyer can save on one unit, and the most the
 *   shop pays out for that sale, so what the shop keeps;
 * - overlaps: two rewards aimed at the same person, each with choices the
 *   seller picks from - never decided for them;
 * - suggestions: offers that suit the item and the shop as it stands, each
 *   checked so it does not push the shop below a safe share of the price.
 *
 * Pure, so the item form, the popup and the checks in scripts/ all agree.
 */

import { hasAdvance } from './payments.js';
import { AFFILIATE_MIN_MINOR, affiliateUnitMinor, linkDiscountMinor } from './affiliate.js';
import { rewardWords, type LoyaltyCard } from './loyalty.js';
import type { Listing } from './models.js';
import { OFFER_KIND_INFO, offerLabel, offerPerk, priceBasket, starterOffer, type ListingOffer, type OfferKind } from './offers.js';

/** Below this share of the price kept, in the worst case, the planner warns. */
export const KEEP_WARN_SHARE = 0.6;

/** A Spread the word drive that covers this item: the whole shop, or this item. */
export interface PlanDrive {
  /** Store credit to the sharer for each new buyer, in paise. */
  rewardMinor: number;
  /** Store credit the new buyer gets for joining, in paise. */
  welcomeMinor: number;
  /** What it points at, in words: "your shop", "this item". */
  label: string;
}

/** The biggest money reward on a loyalty card that covers this item. */
export interface PlanLoyalty {
  /** The card's name. */
  name: string;
  /** What the reward is worth on one unit at this price, in paise. */
  moneyMinor: number;
  /** The reward, in words. */
  words: string;
}

export interface PlanInput {
  priceMinor: number;
  /** Per item; 0 ships free, null says nothing. */
  shippingMinor: number | null;
  offers: readonly ListingOffer[];
  /** Affiliate commission per unit; 0 for off. */
  commissionMinor: number;
  /** Discount for a buyer who comes through a link; 0 for off. */
  linkOffMinor: number;
  /** A running or upcoming drive that covers the item; null for none. */
  drive: PlanDrive | null;
  /** Whether the shop runs any drive at all (one about another item does not cover this one). */
  anyDrive?: boolean;
  loyalty: PlanLoyalty | null;
  preOrder?: boolean;
  /** The item takes an advance, so a pay-in-full discount means something. */
  advance?: boolean;
  /** More than one to sell, so multi-item offers mean something. */
  multiple?: boolean;
  /** False where a commission cannot be offered (a private deal, a power sale item). */
  affiliateAllowed?: boolean;
  /** False while the shop's drives and cards are still loading: say nothing about them yet. */
  shopKnown?: boolean;
}

export interface PlanPart {
  label: string;
  minor: number;
}

export interface PlanCase {
  /** Who this is: "A new buyer through a shared link". */
  who: string;
  /** What the buyer saves on one unit, line by line. */
  buyerParts: PlanPart[];
  /** What the shop pays out to other people for the sale, line by line. */
  payoutParts: PlanPart[];
  buyerSaveMinor: number;
  payoutMinor: number;
  /** The price less everything above. Can be negative. */
  keptMinor: number;
  /** keptMinor / priceMinor. */
  keptShare: number;
}

/** What one choice does to the item's settings. The form applies it. */
export type PlanAction =
  | { type: 'keep' }
  | { type: 'remove_offer'; offerId: string }
  | { type: 'add_offer'; offer: ListingOffer }
  | { type: 'set_link_off'; minor: number }
  | { type: 'set_commission'; minor: number }
  | { type: 'start_spread' };

export interface PlanChoice {
  id: string;
  label: string;
  hint?: string;
  action: PlanAction;
}

export interface PlanOverlap {
  id: string;
  tone: 'info' | 'warn' | 'danger';
  title: string;
  body: string;
  choices: PlanChoice[];
}

export const PLAN_GOALS = ['item_sales', 'new_buyers', 'repeat', 'bigger_orders'] as const;
export type PlanGoal = (typeof PLAN_GOALS)[number];

export const GOAL_INFO: Record<PlanGoal, { icon: string; label: string; advice: string }> = {
  item_sales: {
    icon: '🏷️', label: 'Sell more of this item',
    advice: 'Use affiliate commission. People share their own link to this item, and you only pay when it sells.',
  },
  new_buyers: {
    icon: '📣', label: 'Get new people to my shop',
    advice: 'Use Spread the word. For a set time you pay store credit for each new buyer people bring. Pick one welcome for new buyers - welcome credit, a link discount or a first-order offer - not all three.',
  },
  repeat: {
    icon: '🔁', label: 'Bring buyers back',
    advice: 'Use a repeat-buyer perk or a loyalty card. Commission and Spread the word are for finding new people, not keeping them.',
  },
  bigger_orders: {
    icon: '📦', label: 'Bigger orders, clear stock',
    advice: 'Use a discount on several items, a bundle or free shipping over a number of items. Buyers only get them when they take more.',
  },
};

export interface PlanSuggestion {
  id: string;
  icon: string;
  title: string;
  why: string;
  action: PlanAction;
  goals: PlanGoal[];
}

export interface Plan {
  /** A buyer who comes on their own, getting the best offer they can. */
  regular: PlanCase;
  /** The most one sale can cost: a new buyer through a link, everything stacked. */
  worst: PlanCase;
  overlaps: PlanOverlap[];
  suggestions: PlanSuggestion[];
  /** Everything switched on, in words, for the summary on the form. */
  on: string[];
}

/* ── Money ──────────────────────────────────────────────────────────────── */

/** Whole rupees: these are a plan's estimates, said in a sentence, not a bill. */
const rupees = (minor: number): string => `₹${Math.round(minor / 100).toLocaleString('en-IN')}`;

/** Rounded to whole rupees, to the nearest `step` rupees, never under `min` paise. */
const roundRupees = (minor: number, step = 5, min = AFFILIATE_MIN_MINOR): number =>
  Math.max(min, Math.round(minor / (step * 100)) * step * 100);

/** How many units it takes for this offer to give its best. */
function qualifyingQty(offer: ListingOffer): number {
  switch (offer.kind) {
    case 'discount':
    case 'free_shipping':
    case 'bundle':
      return Math.max(1, offer.minItems ?? 2);
    case 'buy_x_get_y':
      return Math.max(1, (offer.minItems ?? 1) + (offer.freeQty ?? 1));
    case 'wholesale':
      return Math.max(1, ...(offer.tiers ?? []).map((tier) => tier.minQty));
    default:
      return 1;
  }
}

/** What one money offer takes off one unit at its best, priced exactly as the checkout prices it. */
export function offerPerUnitMinor(offer: ListingOffer, unitPriceMinor: number): number {
  if (offerPerk(offer) === 'shipping') return 0;
  const quantity = qualifyingQty(offer);
  const priced = priceBasket([{
    id: 'plan', listingId: 'plan', lotId: 'plan-lot', quantity, items: quantity, unitPriceMinor,
    shippingPerItemMinor: 0, offers: [offer], lockedOfferIds: [offer.id], groupFilled: true, paidInFull: true, active: true,
  }], { repeatBuyer: offer.kind === 'repeat_buyer' }).get('plan');
  return priced ? Math.round(priced.discountMinor / quantity) : 0;
}

/** The single best money offer for a buyer, as the checkout picks it: offers never stack. */
function bestMoney(offers: readonly ListingOffer[], unitPriceMinor: number, allow: (offer: ListingOffer) => boolean): { offer: ListingOffer; minor: number; label?: string } | null {
  let best: { offer: ListingOffer; minor: number; label?: string } | null = null;
  for (const offer of offers) {
    if (!allow(offer)) continue;
    const minor = offerPerUnitMinor(offer, unitPriceMinor);
    if (minor > 0 && (!best || minor > best.minor)) best = { offer, minor };
  }
  // A group-buy's money off comes on top of the wholesale price: priced together, the way the checkout does.
  const wholesale = offers.find((offer) => offer.kind === 'wholesale' && allow(offer));
  const group = offers.find((offer) => offer.kind === 'group_fill' && !offer.freeShipping && allow(offer));
  if (wholesale && group) {
    const quantity = qualifyingQty(wholesale);
    const priced = priceBasket([{
      id: 'plan', listingId: 'plan', lotId: 'plan-lot', quantity, items: quantity, unitPriceMinor,
      shippingPerItemMinor: 0, offers: [wholesale, group], groupFilled: true, active: true,
    }], { repeatBuyer: false }).get('plan');
    const minor = priced ? Math.round(priced.discountMinor / quantity) : 0;
    if (minor > (best?.minor ?? 0)) best = { offer: wholesale, minor, label: `Wholesale price + ${offerLabel(group)}` };
  }
  return best;
}

function hasShippingOffer(offers: readonly ListingOffer[]): boolean {
  return offers.some((offer) => offerPerk(offer) === 'shipping');
}

function makeCase(who: string, priceMinor: number, buyerParts: PlanPart[], payoutParts: PlanPart[]): PlanCase {
  const buyer = buyerParts.filter((part) => part.minor > 0);
  const payout = payoutParts.filter((part) => part.minor > 0);
  const buyerSaveMinor = buyer.reduce((sum, part) => sum + part.minor, 0);
  const payoutMinor = payout.reduce((sum, part) => sum + part.minor, 0);
  const keptMinor = priceMinor - buyerSaveMinor - payoutMinor;
  return { who, buyerParts: buyer, payoutParts: payout, buyerSaveMinor, payoutMinor, keptMinor, keptShare: priceMinor > 0 ? keptMinor / priceMinor : 0 };
}

/** Free shipping costs the shop the fee it would have charged. */
const shippingPart = (input: PlanInput): PlanPart => ({
  label: 'Free shipping (you pay the courier)',
  minor: input.shippingMinor && input.shippingMinor > 0 && hasShippingOffer(input.offers) ? input.shippingMinor : 0,
});

/** A buyer who found the item on their own and gets the best offer going. */
export function regularCase(input: PlanInput): PlanCase {
  const best = bestMoney(input.offers, input.priceMinor, (offer) => offer.kind !== 'first_order');
  const loyalty = input.loyalty && input.loyalty.moneyMinor > (best?.minor ?? 0) ? input.loyalty : null;
  return makeCase('A buyer who finds it on their own', input.priceMinor, [
    loyalty ? { label: `Loyalty reward: ${loyalty.words}`, minor: loyalty.moneyMinor } : { label: best ? best.label ?? offerLabel(best.offer) : 'Offer', minor: best?.minor ?? 0 },
    shippingPart(input),
  ], []);
}

/**
 * The most one sale can cost the shop: a brand-new buyer, through somebody's
 * link, while a drive covers the item. The link discount comes off the price
 * first and the best offer comes off what is left - the order the checkout
 * applies them in - and a loyalty money reward only replaces the offer if it
 * is bigger, because the buyer picks one of the two.
 */
export function worstCase(input: PlanInput): PlanCase {
  const linkOff = input.commissionMinor > 0 ? Math.min(input.linkOffMinor, Math.max(0, input.priceMinor - 100)) : 0;
  const unit = Math.max(100, input.priceMinor - linkOff);
  const best = bestMoney(input.offers, unit, (offer) => offer.kind !== 'repeat_buyer');
  const loyalty = input.loyalty && input.loyalty.moneyMinor > (best?.minor ?? 0) ? input.loyalty : null;
  return makeCase('A new buyer through a shared link', input.priceMinor, [
    { label: 'Link discount', minor: linkOff },
    loyalty ? { label: `Loyalty reward: ${loyalty.words}`, minor: Math.min(loyalty.moneyMinor, unit - 100) } : { label: best ? best.label ?? offerLabel(best.offer) : 'Offer', minor: best?.minor ?? 0 },
    shippingPart(input),
    { label: 'Welcome credit (Spread the word)', minor: input.drive?.welcomeMinor ?? 0 },
  ], [
    { label: 'Affiliate commission to the sharer', minor: input.commissionMinor },
    { label: 'Spread the word credit to the sharer', minor: input.drive?.rewardMinor ?? 0 },
  ]);
}

/* ── Overlaps ───────────────────────────────────────────────────────────── */

const KEEP: PlanAction = { type: 'keep' };

/**
 * Two rewards aimed at the same person, and a worst case that leaves the shop
 * too little. Each comes with choices; the seller picks one, including keeping
 * both. The planner never changes anything on its own.
 */
export function planOverlaps(input: PlanInput): PlanOverlap[] {
  const out: PlanOverlap[] = [];
  const firstOrder = input.offers.find((offer) => offer.kind === 'first_order');
  const linkOff = input.commissionMinor > 0 ? input.linkOffMinor : 0;
  const drive = input.drive;
  const firstWorth = firstOrder ? offerPerUnitMinor(firstOrder, Math.max(100, input.priceMinor - linkOff)) : 0;

  if (firstOrder && linkOff > 0) {
    out.push({
      id: 'link_first_order',
      tone: 'warn',
      title: 'New buyers get two welcomes',
      body: `A new buyer who comes through a shared link gets the ${rupees(linkOff)} link discount and your first-order offer (${rupees(firstWorth)}), together ${rupees(linkOff + firstWorth)} off. Both are meant to welcome new people. Which should they get?`,
      choices: [
        { id: 'keep_link', label: 'Only the link discount', hint: 'Remove the first-order offer. People who come on their own pay the usual price.', action: { type: 'remove_offer', offerId: firstOrder.id } },
        { id: 'keep_first', label: 'Only the first-order offer', hint: 'Turn off the link discount. Sharers still earn their commission.', action: { type: 'set_link_off', minor: 0 } },
        { id: 'keep_both', label: 'Both', hint: `I am happy to give up to ${rupees(linkOff + firstWorth)} to a new buyer.`, action: KEEP },
      ],
    });
  }

  if (drive && drive.rewardMinor > 0 && input.commissionMinor > 0) {
    out.push({
      id: 'commission_drive',
      tone: 'warn',
      title: 'Sharers can be paid twice',
      body: `Spread the word on ${drive.label} pays ${rupees(drive.rewardMinor)} credit for each new buyer. This item also pays ${rupees(input.commissionMinor)} commission. When someone brings a new buyer who buys this, they get both - ${rupees(drive.rewardMinor + input.commissionMinor)} for one person.`,
      choices: [
        { id: 'drop_commission', label: 'Turn off commission on this item', hint: 'The drive already rewards sharers for new buyers. Turn commission back on once it ends.', action: { type: 'set_commission', minor: 0 } },
        { id: 'keep_both', label: 'Keep both', hint: 'Commission rewards the sale; the drive rewards the new person.', action: KEEP },
      ],
    });
  }

  if (drive && drive.welcomeMinor > 0 && (firstOrder || linkOff > 0)) {
    const extras = [firstOrder ? `your first-order offer (${rupees(firstWorth)})` : null, linkOff > 0 ? `the ${rupees(linkOff)} link discount` : null].filter(Boolean).join(' and ');
    const choices: PlanChoice[] = [];
    if (firstOrder) choices.push({ id: 'drop_first', label: 'Remove the first-order offer', hint: 'The welcome credit already welcomes them.', action: { type: 'remove_offer', offerId: firstOrder.id } });
    if (linkOff > 0) choices.push({ id: 'drop_link', label: 'Turn off the link discount', hint: 'Sharers still earn commission; new buyers still get welcome credit.', action: { type: 'set_link_off', minor: 0 } });
    choices.push({ id: 'keep_both', label: 'Keep everything', action: KEEP });
    out.push({
      id: 'welcome_stack',
      tone: 'warn',
      title: 'Welcome credit on top of a discount',
      body: `New buyers from your Spread the word get ${rupees(drive.welcomeMinor)} welcome credit. On this item they also get ${extras}.`,
      choices,
    });
  }

  const worst = worstCase(input);
  if (input.priceMinor > 0 && worst.keptShare < KEEP_WARN_SHARE) {
    const target = Math.ceil(input.priceMinor * KEEP_WARN_SHARE);
    const short = target - worst.keptMinor;
    const choices: PlanChoice[] = [];
    if (linkOff > 0) {
      const next = linkOff - short;
      choices.push(next >= AFFILIATE_MIN_MINOR
        ? { id: 'lower_link', label: `Lower the link discount to ${rupees(roundRupees(next, 1))}`, action: { type: 'set_link_off', minor: roundRupees(next, 1) } }
        : { id: 'drop_link', label: 'Turn off the link discount', action: { type: 'set_link_off', minor: 0 } });
    }
    if (input.commissionMinor > 0) {
      const next = input.commissionMinor - short;
      choices.push(next >= AFFILIATE_MIN_MINOR
        ? { id: 'lower_commission', label: `Lower the commission to ${rupees(roundRupees(next, 1))}`, action: { type: 'set_commission', minor: roundRupees(next, 1) } }
        : { id: 'drop_commission', label: 'Turn off the commission', action: { type: 'set_commission', minor: 0 } });
    }
    const biggest = worst.buyerParts.find((part) => input.offers.some((offer) => offerLabel(offer) === part.label));
    const offer = biggest ? input.offers.find((entry) => offerLabel(entry) === biggest.label) : undefined;
    if (offer) choices.push({ id: 'drop_offer', label: `Remove "${OFFER_KIND_INFO[offer.kind].name}"`, action: { type: 'remove_offer', offerId: offer.id } });
    choices.push({ id: 'keep', label: 'Keep as it is', hint: 'I know my costs.', action: KEEP });
    out.push({
      id: 'thin_margin',
      tone: worst.keptMinor <= 0 ? 'danger' : 'warn',
      title: worst.keptMinor <= 0 ? 'You could lose money on a sale' : 'A lot of the price goes on rewards',
      body: `In the worst case - ${worst.who.toLowerCase()} - you keep ${rupees(Math.max(0, worst.keptMinor))} of ${rupees(input.priceMinor)} (${Math.max(0, Math.round(worst.keptShare * 100))}%). Most shops keep at least ${Math.round(KEEP_WARN_SHARE * 100)}%.`,
      choices,
    });
  }

  if (input.loyalty && input.loyalty.moneyMinor > 0 && input.offers.some((offer) => offerPerk(offer) === 'money')) {
    out.push({
      id: 'loyalty_money',
      tone: 'info',
      title: 'Loyalty reward or offer, not both',
      body: `${input.loyalty.name} gives ${input.loyalty.words}. It and this item's money-off offers don't add up: on an order that reaches the stamp, the buyer picks one. Keep loyalty rewards bigger than offers so coming back feels worth it.`,
      choices: [{ id: 'ok', label: 'Got it', action: KEEP }],
    });
  }

  return out;
}

/* ── Suggestions ────────────────────────────────────────────────────────── */

/** These settings with one change made, for checking a suggestion before it is shown. */
export function applyPlanAction(input: PlanInput, action: PlanAction): PlanInput {
  switch (action.type) {
    case 'remove_offer': return { ...input, offers: input.offers.filter((offer) => offer.id !== action.offerId) };
    case 'add_offer': return { ...input, offers: [...input.offers, action.offer] };
    case 'set_link_off': return { ...input, linkOffMinor: action.minor };
    case 'set_commission': return { ...input, commissionMinor: action.minor, linkOffMinor: action.minor > 0 ? input.linkOffMinor : 0 };
    default: return input;
  }
}

const has = (input: PlanInput, ...kinds: OfferKind[]) => input.offers.some((offer) => kinds.includes(offer.kind));

/**
 * What else would suit this item, best first. Each one is checked against the
 * worst case: nothing is suggested that would leave the shop under the safe
 * share, or that sets up an overlap the shop does not already have.
 */
export function planSuggestions(input: PlanInput): PlanSuggestion[] {
  const price = input.priceMinor;
  if (price <= 0) return [];
  const out: PlanSuggestion[] = [];
  const add = (kind: OfferKind, patch: Partial<ListingOffer> = {}): PlanAction => ({ type: 'add_offer', offer: { ...starterOffer(kind, price), ...patch } });
  const welcomed = input.linkOffMinor > 0 || has(input, 'first_order') || Boolean(input.drive?.welcomeMinor);

  if (input.affiliateAllowed !== false && input.commissionMinor === 0 && !input.drive && price >= 20_000) {
    const commission = Math.min(roundRupees(price * 0.08), price - 200);
    out.push({
      id: 'affiliate', icon: '🤝', goals: ['item_sales'],
      title: `Pay ${rupees(commission)} affiliate commission`,
      why: 'Anyone can share their own link to this item. You only pay when it sells and is delivered.',
      action: { type: 'set_commission', minor: commission },
    });
  }
  if (input.shopKnown && !input.anyDrive) {
    out.push({
      id: 'spread', icon: '📣', goals: ['new_buyers'],
      title: 'Start Spread the word for this item',
      why: 'For a few days, pay store credit for each new buyer people bring by sharing this item. Good for a new shop or a fresh listing.',
      action: { type: 'start_spread' },
    });
  }
  if (!welcomed && !has(input, 'first_order')) {
    out.push({ id: 'first_order', icon: '👋', goals: ['new_buyers'], title: '5% off a first order', why: 'A small welcome for people who have never bought from you.', action: add('first_order') });
  }
  if (input.multiple && !has(input, 'discount', 'bundle', 'wholesale', 'buy_x_get_y')) {
    out.push({ id: 'discount', icon: '🛍️', goals: ['bigger_orders'], title: `${rupees(starterOfferValue(price))} off each when they buy 2+`, why: 'Only applies when a buyer takes more, so each order is worth more to you.', action: add('discount') });
  }
  if (input.shippingMinor && input.shippingMinor > 0 && !hasShippingOffer(input.offers)) {
    out.push({ id: 'free_shipping', icon: '🚚', goals: ['bigger_orders'], title: 'Free shipping on 3+ items', why: 'Buyers add more to save the shipping; one parcel costs you less than three.', action: add('free_shipping', { minItems: 3 }) });
  }
  if (input.advance && !has(input, 'prepay')) {
    out.push({ id: 'prepay', icon: '💳', goals: ['item_sales'], title: '3% off for paying in full', why: 'Fewer buyers stop at the advance, and you get the money sooner.', action: add('prepay') });
  }
  if (input.preOrder && !has(input, 'group_fill')) {
    out.push({ id: 'group_fill', icon: '👥', goals: ['new_buyers', 'item_sales'], title: 'Free shipping when the group buy fills', why: 'Buyers share the pre-order to fill it faster.', action: add('group_fill', { freeShipping: !(input.shippingMinor === 0) }) });
  }
  // Reach, for a pre-order: it only happens if enough people hear about it.
  if (input.preOrder && !has(input, 'wholesale')) {
    out.push({ id: 'wholesale', icon: '📦', goals: ['bigger_orders', 'item_sales'], title: 'Wholesale price for bulk buyers', why: 'Shops and resellers book several at once, so the pre-order fills faster.', action: add('wholesale') });
  }
  if (input.preOrder && !has(input, 'early_bird')) {
    out.push({ id: 'early_bird', icon: '🐦', goals: ['item_sales'], title: '10% off for the first 10 buyers', why: 'Gets the first orders in early, so others see it moving.', action: add('early_bird') });
  }
  if (!input.loyalty && !has(input, 'repeat_buyer')) {
    out.push({ id: 'repeat_buyer', icon: '🔁', goals: ['repeat'], title: '5% off for repeat buyers', why: 'Thanks people who come back. A loyalty card does the same over several orders.', action: add('repeat_buyer') });
  }

  const before = new Set(planOverlaps(input).map((overlap) => overlap.id));
  return out.filter((suggestion) => {
    if (suggestion.action.type === 'start_spread') return true;
    const next = applyPlanAction(input, suggestion.action);
    if (worstCase(next).keptShare < KEEP_WARN_SHARE) return false;
    return planOverlaps(next).every((overlap) => overlap.tone === 'info' || before.has(overlap.id));
  });
}

/** The amount a starter "discount on 2+" takes off: 5% in whole rupees. */
function starterOfferValue(priceMinor: number): number {
  return Math.max(100, Math.round(priceMinor * 0.05 / 100) * 100);
}

/* ── All of it ──────────────────────────────────────────────────────────── */

/** Everything on, in short words: offers, commission, link discount, drive, loyalty. */
export function planOn(input: PlanInput): string[] {
  const on = input.offers.map((offer) => OFFER_KIND_INFO[offer.kind].name);
  if (input.commissionMinor > 0) on.push(`Affiliate ${rupees(input.commissionMinor)}`);
  if (input.commissionMinor > 0 && input.linkOffMinor > 0) on.push(`Link discount ${rupees(input.linkOffMinor)}`);
  if (input.drive) on.push('Spread the word');
  if (input.loyalty) on.push('Loyalty card');
  return on;
}

export function planOffers(input: PlanInput): Plan {
  return {
    regular: regularCase(input),
    worst: worstCase(input),
    overlaps: planOverlaps(input),
    suggestions: planSuggestions(input),
    on: planOn(input),
  };
}

/* ── Spread the word, from the drive's side ─────────────────────────────── */

/** One of the shop's items, as a new drive would meet it. */
export interface DriveItem {
  title: string;
  commissionMinor: number;
  linkOffMinor: number;
  firstOrder: boolean;
}

export type DriveAction = 'keep' | 'no_welcome' | 'no_per_buyer';

export interface DriveOverlap {
  id: string;
  title: string;
  body: string;
  choices: { id: DriveAction; label: string; hint?: string }[];
}

/**
 * What a drive about to start overlaps with on the items it covers: welcome
 * credit on top of link discounts and first-order offers, and per-buyer credit
 * on top of commission. The shop picks; nothing changes until it does.
 */
export function driveOverlaps(drive: { rewardMinor: number; welcomeMinor: number }, items: readonly DriveItem[]): DriveOverlap[] {
  const out: DriveOverlap[] = [];
  const welcomed = items.filter((item) => item.firstOrder || (item.commissionMinor > 0 && item.linkOffMinor > 0));
  if (drive.welcomeMinor > 0 && welcomed.length > 0) {
    out.push({
      id: 'welcome_stack',
      title: 'New buyers may be welcomed twice',
      body: `${countWords(welcomed)} already ${welcomed.length === 1 ? 'gives' : 'give'} new buyers a first-order offer or a link discount. With ${rupees(drive.welcomeMinor)} welcome credit on top, one new buyer gets both.`,
      choices: [
        { id: 'no_welcome', label: 'No welcome credit', hint: 'Your item offers already welcome new buyers.' },
        { id: 'keep', label: 'Keep welcome credit too' },
      ],
    });
  }
  const paid = items.filter((item) => item.commissionMinor > 0);
  if (drive.rewardMinor > 0 && paid.length > 0) {
    out.push({
      id: 'commission_drive',
      title: 'Sharers may be paid twice',
      body: `${countWords(paid)} also ${paid.length === 1 ? 'pays' : 'pay'} affiliate commission. A sharer who brings a new buyer who then buys one gets ${rupees(drive.rewardMinor)} credit and the commission.`,
      choices: [
        { id: 'no_per_buyer', label: 'No credit per new buyer', hint: 'Reward sharers with the goals and the top bonus instead; commission covers sales.' },
        { id: 'keep', label: 'Keep both', hint: 'Credit is for the new person, commission for the sale.' },
      ],
    });
  }
  return out;
}

function countWords(items: readonly DriveItem[]): string {
  if (items.length === 1) return `"${items[0]!.title}"`;
  return `${items.length} of your items`;
}

/* ── From a listing ─────────────────────────────────────────────────────── */

/** The biggest money reward an active card covering this item gives on one unit. */
export function loyaltyFor(cards: readonly LoyaltyCard[], listingId: string | undefined, priceMinor: number, money: (minor: number) => string = rupees): PlanLoyalty | null {
  let best: PlanLoyalty | null = null;
  for (const card of cards) {
    if (!card.active || (card.listingIds && !(listingId && card.listingIds.includes(listingId)))) continue;
    for (const reward of card.rewards) {
      if (!reward) continue;
      let worth = 0;
      if (reward.kind === 'cashback_flat') worth = reward.amountMinor ?? 0;
      if (reward.kind === 'cashback_percent' || reward.kind === 'percent_off') {
        worth = Math.round(priceMinor * (reward.bp ?? 0) / 10_000);
        if (reward.capMinor) worth = Math.min(worth, reward.capMinor);
      }
      if (worth > 0 && (!best || worth > best.moneyMinor)) best = { name: card.name, moneyMinor: worth, words: rewardWords(reward, money) };
    }
  }
  return best;
}

export type PlanListing = Pick<Listing, 'id' | 'title' | 'priceMinor' | 'offers' | 'affiliate' | 'preOrder' | 'advancePercent' | 'advanceFlatMinor' | 'quantityMode' | 'quantityAvailable' | 'privateFor'>
  & { shippingMinor?: number | null };

/** A saved listing as the planner reads it, with no drive yet. */
export function listingPlanInput(listing: PlanListing, cards: readonly LoyaltyCard[] = [], money?: (minor: number) => string): PlanInput {
  const commissionMinor = listing.privateFor ? 0 : affiliateUnitMinor(listing.affiliate, listing.priceMinor);
  return {
    priceMinor: listing.priceMinor,
    shippingMinor: listing.shippingMinor ?? null,
    offers: listing.offers ?? [],
    commissionMinor,
    linkOffMinor: commissionMinor > 0 ? linkDiscountMinor(listing.affiliate) : 0,
    drive: null,
    loyalty: loyaltyFor(cards, listing.id, listing.priceMinor, money),
    preOrder: Boolean(listing.preOrder),
    advance: hasAdvance(listing),
    multiple: listing.quantityMode === 'multiple' || listing.quantityAvailable > 1,
    affiliateAllowed: !listing.privateFor,
    shopKnown: true,
  };
}

/* ── A drive across the shop's items ────────────────────────────────────── */

/** What a drive is about: the whole shop, or one item. A drop is checked like the shop. */
export type DriveTarget = { kind: 'shop' } | { kind: 'listing'; listingId: string };

export interface DriveAmounts {
  rewardMinor: number;
  welcomeMinor: number;
}

export interface ItemPlan {
  id: string;
  title: string;
  input: PlanInput;
}

export interface ItemImpact {
  id: string;
  title: string;
  priceMinor: number;
  /** Whether the drive covers it. */
  covered: boolean;
  worst: PlanCase;
  /** What needs the seller's choice on this item, the drive counted in. */
  overlaps: PlanOverlap[];
}

export interface DriveImpact {
  rows: ItemImpact[];
  /** Items under the safe share in the worst case. */
  under: number;
  /** Items that could lose money. */
  losing: number;
  /** Items with something to choose about. */
  overlapping: number;
}

const coversItem = (target: DriveTarget, id: string) => target.kind === 'shop' || target.listingId === id;

/**
 * Every item, priced with this drive on top of what it already gives, lowest
 * share kept first. The same sums and overlaps as the item's own popup.
 */
export function driveImpact(amounts: DriveAmounts, target: DriveTarget, items: readonly ItemPlan[]): DriveImpact {
  const drive: PlanDrive = { ...amounts, label: target.kind === 'shop' ? 'your shop' : 'this item' };
  const rows = items.map((item) => {
    const covered = coversItem(target, item.id) && (amounts.rewardMinor > 0 || amounts.welcomeMinor > 0);
    const input = { ...item.input, drive: covered ? drive : item.input.drive };
    return {
      id: item.id, title: item.title, priceMinor: item.input.priceMinor, covered,
      worst: worstCase(input),
      overlaps: planOverlaps(input).filter((overlap) => overlap.tone !== 'info'),
    };
  }).sort((a, b) => a.worst.keptShare - b.worst.keptShare);
  return {
    rows,
    under: rows.filter((row) => row.worst.keptShare < KEEP_WARN_SHARE).length,
    losing: rows.filter((row) => row.worst.keptMinor <= 0).length,
    overlapping: rows.filter((row) => row.overlaps.length > 0).length,
  };
}

export interface DriveSuggestion {
  target: DriveTarget;
  /** The item, when it targets one. */
  title?: string;
  rewardMinor: number;
  welcomeMinor: number;
  /** Why these numbers, in short sentences. */
  why: string[];
}

/** The most a drive may cost on one sale of this item and still leave the safe share. */
function driveRoom(item: ItemPlan): number {
  const price = item.input.priceMinor;
  return Math.max(0, worstCase({ ...item.input, drive: null }).keptMinor - Math.ceil(price * KEEP_WARN_SHARE));
}

/** A drive is paid per new person, not per item: a tenth of a typical item's price is plenty to ask people to share. */
function typicalCap(items: readonly ItemPlan[]): number {
  const prices = items.map((item) => item.input.priceMinor).sort((a, b) => a - b);
  return Math.round(prices[Math.floor(prices.length / 2)]! * 0.1);
}

const floor5 = (minor: number) => Math.floor(minor / 500) * 500;
const pays = (item: ItemPlan) => item.input.commissionMinor > 0;
const welcomes = (item: ItemPlan) => item.input.linkOffMinor > 0 || item.input.offers.some((offer) => offer.kind === 'first_order');

/** Split a budget into sharer credit and welcome credit, leaving out whichever would double up. */
function split(budget: number, noWelcome: boolean): DriveAmounts {
  if (noWelcome) return { rewardMinor: budget, welcomeMinor: 0 };
  const reward = Math.max(1_000, floor5(budget * 0.6));
  return { rewardMinor: reward, welcomeMinor: Math.max(0, floor5(budget - reward)) };
}

/**
 * A Spread the word that suits the shop's listed items: the whole shop when
 * every item can afford it, otherwise the one item with most room. Amounts
 * are the most every covered item can give and still keep the safe share,
 * and a credit that would double up - welcome credit where items already
 * welcome new buyers, a drive over items that pay commission - is left out.
 * Null when no item has room for even ₹10.
 */
export function suggestDrive(items: readonly ItemPlan[]): DriveSuggestion | null {
  if (items.length === 0) return null;
  const why: string[] = [];
  const paying = items.filter(pays);
  const shopBudget = floor5(Math.min(typicalCap(items), ...items.map(driveRoom)));
  const anyWelcomes = items.some(welcomes);

  if (paying.length === 0 && shopBudget >= 1_000) {
    const amounts = split(shopBudget, anyWelcomes);
    why.push(`Every listed item still keeps at least ${Math.round(KEEP_WARN_SHARE * 100)}% of its price in the worst case.`);
    if (anyWelcomes) why.push('No welcome credit: some items already welcome new buyers with a link discount or a first-order offer.');
    return { target: { kind: 'shop' }, ...amounts, why };
  }

  const pool = items.filter((item) => !pays(item)).map((item) => ({ item, room: floor5(Math.min(driveRoom(item), Math.round(item.input.priceMinor * 0.1))) }))
    .filter((entry) => entry.room >= 1_000).sort((a, b) => b.room - a.room);
  const best = pool[0];
  if (!best) return null;
  if (paying.length > 0) {
    why.push(`${paying.length === 1 ? 'One item pays' : `${paying.length} items pay`} affiliate commission, so a drive on the whole shop would pay sharers twice there. This one is on a single item that doesn't.`);
  } else {
    why.push('Some items have too little room for a drive across the whole shop, so this one is on the item with the most.');
  }
  const amounts = split(best.room, welcomes(best.item));
  if (welcomes(best.item)) why.push('No welcome credit: this item already welcomes new buyers.');
  return { target: { kind: 'listing', listingId: best.item.id }, title: best.item.title, ...amounts, why };
}
