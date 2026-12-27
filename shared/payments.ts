import type { CreditRecord, Listing, Order, PaymentWay, PreOrder, SellerPaymentDetails } from './models.js';
import { bookingsClosed } from './preorder.js';
import { orderTotalMinor } from './service-stores.js';
import { rupees } from './money.js';

/**
 * Stock, expiry and money-in-instalments, shared by the API and the app.
 *
 * The same discipline as `shared/orders.ts`: the screen and the server read one
 * rule, so a Buy button is never shown on something the server will refuse and
 * an allocation preview never differs from the allocation that is recorded.
 */

/* ── Stock ─────────────────────────────────────────────────────────────── */

/** A seller who cannot count the shelf says "multiple" rather than inventing a number. */
export function isMultiple(listing: Pick<Listing, 'quantityMode'>): boolean {
  return listing.quantityMode === 'multiple';
}

/** "10 available" or "Multiple available" - never a made-up figure. */
export function availabilityLabel(listing: Pick<Listing, 'quantityMode' | 'quantityAvailable'>): string {
  return isMultiple(listing) ? 'Multiple available' : `${listing.quantityAvailable} available`;
}

/** At or under this many left, a counted item is running low. */
export const LOW_STOCK_AT = 2;

/** On sale with a count, and nearly out: worth a restock before it sells out. */
export function isLowStock(listing: Pick<Listing, 'quantityMode' | 'quantityAvailable' | 'status'>): boolean {
  return listing.status === 'active' && !isMultiple(listing)
    && listing.quantityAvailable > 0 && listing.quantityAvailable <= LOW_STOCK_AT;
}

/* ── Expiry ────────────────────────────────────────────────────────────── */

/** Within this long of its expiry an item is flagged as closing soon. */
export const EXPIRY_WARNING_HOURS = 48;

/**
 * Expired is read from the clock rather than written by a job, for the same
 * reason held-payment auto-release is: a deadline kept by a scheduler silently stops
 * the day the scheduler does.
 */
export function isExpired(listing: Pick<Listing, 'expiresAt'>, now = new Date()): boolean {
  return Boolean(listing.expiresAt && new Date(listing.expiresAt).getTime() <= now.getTime());
}

/**
 * Off sale to the public: expired, or a pre-order whose bookings have closed.
 *
 * A pre-order's listing deliberately outlives its cutoff (somebody accepted off
 * the waitlist can still pay for their place), so its expiry alone would keep
 * it in the feed, and on the seller's Available shelf, with nothing to buy.
 * The listing page itself stays reachable; it says bookings closed.
 */
export function isOffSale(
  listing: { expiresAt?: string | null; preOrder?: Pick<PreOrder, 'closedAt' | 'cutoffAt'> | null },
  now = new Date(),
): boolean {
  return isExpired({ expiresAt: listing.expiresAt ?? null }, now)
    || Boolean(listing.preOrder && bookingsClosed(listing.preOrder, now.getTime()));
}

export function expiresSoon(listing: Pick<Listing, 'expiresAt'>, now = new Date()): boolean {
  if (!listing.expiresAt || isExpired(listing, now)) return false;
  return new Date(listing.expiresAt).getTime() - now.getTime() <= EXPIRY_WARNING_HOURS * 3_600_000;
}

/** "2d 4h left", "5h left", "40m left". */
export function timeLeft(expiresAt: string, now = new Date()): string {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (ms <= 0) return 'Expired';
  const minutes = Math.floor(ms / 60_000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days}d ${hours}h left`;
  if (hours > 0) return `${hours}h left`;
  return `${Math.max(1, minutes)}m left`;
}

/* ── Advance ───────────────────────────────────────────────────────────── */

/**
 * The advance on an order, rounded up to a whole rupee so the balance is never
 * the larger surprise - and so the advance and balance shown, which are always
 * whole rupees, add up to the total (₹499.50 shown as ₹500 beside a ₹1,499
 * balance did not).
 */
export function advanceMinor(totalMinor: number, percent: number | null | undefined): number {
  if (!percent || percent <= 0 || percent >= 100) return totalMinor;
  return Math.min(totalMinor, Math.ceil((totalMinor * percent) / 100 / 100) * 100);
}

/**
 * How an advance is asked for: a share of the price, or a flat amount per item.
 * A flat amount, when set, wins.
 */
export interface AdvanceTerms {
  advancePercent?: number | null;
  /** In paise, per item. */
  advanceFlatMinor?: number | null;
}

/** Whether these terms take an advance at all. */
export function hasAdvance(terms: AdvanceTerms | null | undefined): boolean {
  if (!terms) return false;
  if (terms.advanceFlatMinor && terms.advanceFlatMinor > 0) return true;
  return Boolean(terms.advancePercent && terms.advancePercent > 0 && terms.advancePercent < 100);
}

/**
 * The advance on `totalMinor` for `quantity` items: the flat amount per item
 * (never more than the total), or the percentage, rounded up to a whole rupee.
 * The full total when the terms take no advance.
 */
export function advanceDueMinor(totalMinor: number, terms: AdvanceTerms | null | undefined, quantity = 1): number {
  if (terms?.advanceFlatMinor && terms.advanceFlatMinor > 0) {
    return Math.min(totalMinor, terms.advanceFlatMinor * Math.max(1, quantity));
  }
  return advanceMinor(totalMinor, terms?.advancePercent);
}

/** The advance in a few words: "20%" or "₹500 per item". Null when there is none. */
export function advanceLabel(terms: AdvanceTerms | null | undefined): string | null {
  if (!hasAdvance(terms)) return null;
  if (terms!.advanceFlatMinor && terms!.advanceFlatMinor > 0) return `${rupees(terms!.advanceFlatMinor)} per item`;
  return `${terms!.advancePercent}%`;
}

/* ── Money on an order ─────────────────────────────────────────────────── */

export interface OrderMoney {
  totalMinor: number;
  /** Sum of every payment allocated to this item. */
  paidMinor: number;
  /** What the buyer is still asked for: nothing once the seller closed it unpaid. */
  outstandingMinor: number;
  /** What was never paid, closed or not. */
  shortMinor: number;
  /** Paid over the balance and not yet handed back. */
  creditMinor: number;
  refundedMinor: number;
}

type MoneyShape = Pick<Order, 'unitPriceMinor' | 'quantity' | 'paymentStatus' | 'payments' | 'credits'> & Partial<Pick<Order, 'addOns' | 'closure' | 'shippingMinor' | 'shippingLater' | 'shippingDueAt' | 'offerDiscountMinor' | 'loyaltyOffMinor'>>;

/**
 * What has already gone back to the buyer because the price went down after
 * they paid, or is on its way: chosen, so no longer theirs to claim. The shop
 * no longer has it, so if the price goes up again it is owed once more.
 */
export function priceDropSettledMinor(order: { credits?: readonly Pick<CreditRecord, 'origin' | 'status' | 'amountMinor'>[] | null }): number {
  return (order.credits ?? [])
    .filter((credit) => credit.origin === 'offer' && credit.status !== 'choosing')
    .reduce((sum, credit) => sum + credit.amountMinor, 0);
}

/**
 * What an order is worth, what has come in and what is left.
 *
 * Summed from the individual dated payments rather than kept as a running
 * number, so the history and the balance can never disagree. Orders paid before
 * payment records existed are treated as paid in full when they say so. An
 * order the seller closed unpaid owes nothing more: what was left is written
 * off, and kept on the closure itself.
 */
export function orderMoney(order: MoneyShape): OrderMoney {
  // Cover the buyer added is owed like the goods are, so it counts here.
  const totalMinor = orderTotalMinor(order);
  const records = order.payments ?? [];
  const paidMinor = records.length
    ? records.filter((p) => p.kind !== 'refund').reduce((sum, p) => sum + p.amountMinor, 0)
    : order.paymentStatus === 'paid' ? totalMinor : 0;
  const credits = order.credits ?? [];
  const creditMinor = credits.reduce((sum, c) => sum + creditLeft(c), 0);
  const refundedMinor = credits.reduce((sum, c) => sum + c.refundedMinor, 0);
  const shortMinor = Math.max(0, totalMinor - (paidMinor - priceDropSettledMinor(order)));
  return {
    totalMinor,
    paidMinor,
    outstandingMinor: order.closure ? 0 : shortMinor,
    shortMinor,
    creditMinor,
    refundedMinor,
  };
}

export interface AllocationLine {
  orderId: string;
  amountMinor: number;
  /** This payment clears the item. */
  completes: boolean;
  /** Not chosen by the buyer: the remainder spilled onto it. */
  spill: boolean;
}

export interface Allocation {
  lines: AllocationLine[];
  /** Left over once every eligible item is clear: kept as credit, never lost. */
  extraMinor: number;
}

/**
 * Splits one payment across items, in order.
 *
 * Each selected item is cleared before the next is touched. What is left then
 * spills onto the other outstanding items in the same group, and anything left
 * after that is extra - recorded as credit for the seller to refund.
 */
export function allocatePayment(
  amountMinor: number,
  selected: readonly { id: string; outstandingMinor: number }[],
  others: readonly { id: string; outstandingMinor: number }[] = [],
): Allocation {
  let left = Math.max(0, Math.round(amountMinor));
  const lines: AllocationLine[] = [];
  const walk = (items: readonly { id: string; outstandingMinor: number }[], spill: boolean) => {
    for (const item of items) {
      if (left <= 0) return;
      if (item.outstandingMinor <= 0) continue;
      const take = Math.min(left, item.outstandingMinor);
      left -= take;
      lines.push({ orderId: item.id, amountMinor: take, completes: take === item.outstandingMinor, spill });
    }
  };
  walk(selected, false);
  const chosen = new Set(selected.map((item) => item.id));
  walk(others.filter((item) => !chosen.has(item.id)), true);
  return { lines, extraMinor: left };
}

/** Rupees for timeline notes the server writes: money.ts, passed on for those who read it here. */
export { rupees };

/** The method an order was first paid by. Older orders are read from whether protection was bought. */
export function methodOf(order: Pick<Order, 'paymentMethod' | 'protection'>): 'direct' | 'protected' {
  return order.paymentMethod ?? (order.protection ? 'protected' : 'direct');
}

export const PAYMENT_KIND_LABELS = {
  full: 'Full payment',
  advance: 'Advance',
  additional: 'Additional payment',
  refund: 'Refund',
  credit: 'Extra payment applied',
} as const;

/** Why a refund is owed, in the words both screens use. */
export const REFUND_ORIGIN_LABELS = {
  overpaid: 'Extra payment',
  cancelled: 'Cancelled order',
  manual: 'Refund started by seller',
  offer: 'Price went down after payment',
} as const;

/** The most store credit a shop can offer instead of an offer's money back: five times it. */
export const CREDIT_OFFER_MAX_TIMES = 5;

/** What is still the buyer's on one credit: neither returned nor moved onto another order. */
export function creditLeft(credit: Pick<CreditRecord, 'amountMinor' | 'refundedMinor' | 'appliedMinor' | 'givenUpMinor'>): number {
  return Math.max(0, credit.amountMinor - credit.refundedMinor - (credit.appliedMinor ?? 0) - (credit.givenUpMinor ?? 0));
}

/** A cancelled order's money the seller is keeping as credit, rather than reversing. */
export function keptCreditMinor(order: { credits?: CreditRecord[] | null }): number {
  return (order.credits ?? [])
    .filter((credit) => credit.origin === 'cancelled' && credit.status === 'held')
    .reduce((sum, credit) => sum + creditLeft(credit), 0);
}

/**
 * The money a call-off left owed: the one the reversal on the order is about.
 * The latest, since a payment confirmed after an earlier one was dealt with
 * (kept as credit, moved to another order) raises its own.
 */
export function reversalCredit<T extends Pick<CreditRecord, 'origin'>>(order: { credits?: T[] | null }): T | undefined {
  return (order.credits ?? []).filter((credit) => credit.origin === 'cancelled').at(-1);
}

/**
 * Still nothing the buyer sent: no payment at all, or only credit the seller
 * already held. An order like this is kept alive by its claim alone.
 */
export function onlyCreditPaid(order: Pick<Order, 'payments'>): boolean {
  return (order.payments ?? []).every((payment) => payment.kind === 'credit');
}

/** Still the seller's to decide about: return it, move it, or keep holding it. */
export function creditIsLive(credit: Pick<CreditRecord, 'status'>): boolean {
  return credit.status === 'open' || credit.status === 'held';
}

export const PAYMENT_METHOD_LABELS = {
  direct: 'Direct to seller (UPI / bank)',
  protected: 'Buyer Protection',
} as const;

/**
 * Whether a shop has said where buyers send money: a UPI id, a QR code, or a
 * bank account with its IFSC. Without one, a direct sale has nowhere to go -
 * and with Buyer Protection not open yet, nothing can be bought at all.
 */
export function hasPaymentDetails(payment: SellerPaymentDetails | null | undefined): boolean {
  return paymentWays(payment).some(isPayable);
}

function isPayable(way: PaymentWay): boolean {
  return Boolean(way.upiId?.trim() || way.qrUrl || (way.accountNumber?.trim() && way.ifsc?.trim()));
}

/** Whether a way to pay has anything in it at all. */
export function isPaymentWayEmpty(way: PaymentWay): boolean {
  return !(way.label?.trim() || way.upiId?.trim() || way.qrUrl || way.accountName?.trim()
    || way.accountNumber?.trim() || way.ifsc?.trim() || way.instructions?.trim());
}

/** Every way a seller takes money, the first one first, with the empty ones left out. */
export function paymentWays(payment: SellerPaymentDetails | null | undefined): PaymentWay[] {
  if (!payment) return [];
  const { more, ...first } = payment;
  return [first, ...(more ?? [])].filter((way) => !isPaymentWayEmpty(way));
}

/** The record a list of ways is saved as: the first on the record, the rest in `more`. */
export function paymentFromWays(ways: PaymentWay[]): SellerPaymentDetails {
  const [first = {}, ...rest] = ways;
  return { ...first, more: rest };
}

/**
 * The part of a UPI ID after the @: the app or bank it belongs to. Only
 * handles a UPI app actually issues are taken - anything else (a typo, or a
 * made-up "@nobank") is an address no buyer's money can ever reach.
 */
export const UPI_HANDLES: ReadonlySet<string> = new Set([
  // Payment apps
  'ybl', 'ibl', 'axl', 'okaxis', 'okhdfcbank', 'okicici', 'oksbi', 'paytm', 'ptyes', 'ptaxis', 'pthdfc', 'ptsbi',
  'apl', 'yapl', 'rapl', 'upi', 'waaxis', 'wahdfcbank', 'waicici', 'wasbi', 'amazonpay', 'axisbank', 'jupiteraxis',
  'fam', 'freecharge', 'ikwik', 'mbk', 'airtel', 'jio', 'slice', 'naviaxis', 'superyes', 'abfspay', 'axisb', 'kiwi',
  'tapicici', 'timecosmos', 'pingpay', 'yesg', 'icici', 'fifederal', 'goaxb', 'dhani', 'postbank', 'mahb',
  // Banks
  'sbi', 'hdfcbank', 'icicibank', 'myicici', 'kotak', 'kmbl', 'yesbank', 'yesbankltd', 'idfcbank', 'idfcfirst',
  'idfcfirstbank', 'indus', 'federal', 'fbl', 'aubank', 'rbl', 'pnb', 'barodampay', 'boi', 'cnrb', 'canarabank',
  'unionbank', 'uboi', 'unionbankofindia', 'centralbank', 'cbin', 'iob', 'indianbank', 'idbi', 'idbibank', 'dlb',
  'kbl', 'kvb', 'cub', 'tmb', 'sib', 'csbpay', 'csbcash', 'equitas', 'esaf', 'ujjivan', 'ujjivansfb', 'dbs', 'hsbc',
  'sc', 'citi', 'citigold', 'bandhan', 'pockets', 'payzapp', 'hdfcbankjd', 'aubankupi', 'jkb', 'kaypay', 'lvb',
  'obc', 'psb', 'ucobank', 'uco', 'vijb', 'denabank', 'allbank', 'andb', 'syndicate', 'scb', 'nsdl', 'finobank',
  'airtelpaymentsbank', 'ippb', 'utbi', 'sliceaxis', 'mairtel', 'paytmbank', 'pz', 'bob', 'mahabank',
]);

/**
 * What is wrong with a UPI ID as typed, or null when it reads as one a buyer
 * could pay: a name of letters, digits, dots, dashes or underscores, an @, and
 * a handle a UPI app issues. It cannot tell whether the account exists - only
 * the bank can - but it stops IDs that cannot.
 */
export function upiProblem(raw: string | null | undefined): string | null {
  const id = (raw ?? '').trim();
  if (!id) return null;
  const match = /^([a-zA-Z0-9][a-zA-Z0-9._-]{1,255})@([a-zA-Z][a-zA-Z0-9]{1,63})$/.exec(id);
  if (!match) return 'That is not a UPI ID. It looks like name@bank, for example shopname@okaxis.';
  if (!UPI_HANDLES.has(match[2]!.toLowerCase())) {
    return `"@${match[2]}" is not a UPI app or bank handle. Copy your UPI ID exactly as your UPI app shows it.`;
  }
  return null;
}
