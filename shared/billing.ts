/**
 * How Figmark earns, and what a seller owes it.
 *
 * - **Platform fee** on every sale a shop or an artist makes, and per
 *   chargeable kg on every forwarder booking. Charged whether the buyer paid
 *   through the gateway (taken there, at once) or direct to the seller (owed,
 *   settled monthly through the gateway).
 * - **GST**, optional, on what Figmark itself charges: switched on, rated and
 *   scoped by the operators, included in the price or added on top.
 * - **Pro**, a subscription for 3, 6 or 12 months, or a voucher, that unlocks
 *   the Pro tools and gives bump points. Pro never lowers the platform fee.
 *
 * All of it is set in one document the operators edit (`pricing`), read by
 * the API and the app alike so a fee the seller is shown while listing is the
 * fee they are charged.
 *
 * Money in minor units, percentages in basis points (1% = 100).
 */

import { DEFAULT_LOYALTY, cleanLoyaltySettings, type LoyaltySettings } from './loyalty.js';
import { DEFAULT_LIMITS, cleanLimits, type WatchLimits } from './watch-limits.js';
import { DEFAULT_BEHAVIOUR, cleanBehaviourSettings, type BehaviourSettings } from './behaviour.js';

/* ── Platform fee ────────────────────────────────────────────────────────── */

export const FEE_MODES = ['percent', 'flat'] as const;
export type FeeMode = (typeof FEE_MODES)[number];

/**
 * One price band: up to `upToMinor` (inclusive; null for "and above") the fee
 * is a percentage (`value` in basis points) or a flat amount (`value` in minor
 * units, never more than the price itself).
 */
export interface FeeBand {
  upToMinor: number | null;
  mode: FeeMode;
  value: number;
}

/** What a sale is charged as: a shop's item, an artist's work, or a forwarder's booking. */
export const FEE_KINDS = ['shop', 'artist', 'forwarder'] as const;
export type FeeKind = (typeof FEE_KINDS)[number];

export const FEE_KIND_LABELS: Record<FeeKind, string> = {
  shop: 'Shop sales',
  artist: 'Artist work',
  forwarder: 'Freight forwarding',
};

export interface PlatformFees {
  shop: FeeBand[];
  artist: FeeBand[];
  /** Per chargeable kg on a forwarder's booking. */
  forwarderPerKgMinor: number;
}

/* ── GST ─────────────────────────────────────────────────────────────────── */

/** What Figmark charges that GST may apply to. */
export const GST_SCOPES = ['platform', 'protection', 'disputes', 'pro'] as const;
export type GstScope = (typeof GST_SCOPES)[number];

export const GST_SCOPE_LABELS: Record<GstScope, string> = {
  platform: 'Platform fees (sales, artist work, freight per kg)',
  protection: 'Buyer protection fee',
  disputes: 'Dispute and escalation fees',
  pro: 'Pro subscriptions',
};

export type GstMode = 'inclusive' | 'exclusive';

export interface GstSettings {
  /** Off until Figmark is registered: an unregistered business must not collect GST. */
  enabled: boolean;
  /** 18% is 1800. */
  rateBp: number;
  /** `inclusive` - the price already holds the tax. `exclusive` - the tax goes on top. */
  mode: GstMode;
  /** Shown on receipts once set. */
  gstin: string;
  applyTo: Record<GstScope, boolean>;
}

/** The GST that applies to one charge, or null. */
export type GstTerms = { rateBp: number; mode: GstMode } | null;

export function gstFor(gst: GstSettings, scope: GstScope): GstTerms {
  return gst.enabled && gst.applyTo[scope] && gst.rateBp > 0 ? { rateBp: gst.rateBp, mode: gst.mode } : null;
}

/**
 * Splits a charge into what it is for and the tax on it. Inclusive keeps the
 * total and carves the tax out of it; exclusive adds the tax on top.
 */
export function gstSplit(terms: GstTerms, amountMinor: number): { baseMinor: number; gstMinor: number; totalMinor: number } {
  if (!terms || amountMinor <= 0) return { baseMinor: Math.max(0, amountMinor), gstMinor: 0, totalMinor: Math.max(0, amountMinor) };
  if (terms.mode === 'inclusive') {
    const gstMinor = Math.round((amountMinor * terms.rateBp) / (10_000 + terms.rateBp));
    return { baseMinor: amountMinor - gstMinor, gstMinor, totalMinor: amountMinor };
  }
  const gstMinor = Math.round((amountMinor * terms.rateBp) / 10_000);
  return { baseMinor: amountMinor, gstMinor, totalMinor: amountMinor + gstMinor };
}

/* ── Pro ─────────────────────────────────────────────────────────────────── */

export const PRO_MONTHS = [3, 6, 12] as const;
export type ProMonths = (typeof PRO_MONTHS)[number];

export interface ProPlan {
  months: ProMonths;
  priceMinor: number;
  /** Bump points added to the shop when bought. */
  bumpPoints: number;
  enabled: boolean;
}

/** Every tool Pro unlocks, as the subscribe page lists it and a locked box names it. */
export const PRO_FEATURES = [
  {
    id: 'insights', icon: '✨', title: 'Insights', punch: 'See what sells, and why',
    line: 'Easy reports on your shop: profit, trends, buyers and what to buy next.',
    benefit: 'All your shop numbers in one place, in easy reports. See your real profit, what is trending, who saved your items and who stopped at Buy. Find your best time to post and what to buy in your next lot. Stop guessing.',
  },
  {
    id: 'coach', icon: '💬', title: 'Ask Figgy, the coach chat', punch: 'Ask any selling question',
    line: 'Chat with Figgy, the AI coach that knows your shop, inside the shop coach.',
    benefit: 'Ask Figgy how to list, price, ship or market anything, and get answers that know your shop. The shop coach itself is free with followers: every 20 followers unlocks it for 15 days, and 100 followers unlocks it forever.',
  },
  {
    id: 'calculator', icon: '🧮', title: 'Profit calculator', punch: 'Set the right price fast',
    line: 'Type what you paid. See your cost, your profit and a good price.',
    benefit: 'Type the price you paid. See your total cost, your profit and a good selling price. It uses your own shipping and exchange rates.',
  },
  {
    id: 'costs', icon: '🧾', title: 'Item cost sheets', punch: 'Know your real profit',
    line: 'Add all the costs of each item to see your real profit.',
    benefit: 'Add shipping, customs, packing and fees for each item. Then see how much you really made, and which items lose money.',
  },
  {
    id: 'customers', icon: '🎯', title: 'Customer signals & messaging', punch: 'Message buyers who want it',
    line: 'See who wants an item, and send them a message.',
    benefit: 'See who saved or asked for an item. When it arrives, send a message to just those people.',
  },
  {
    id: 'powerSale', icon: '⚡', title: 'Power sales & exclusive drops', punch: 'Run a power sale',
    line: 'A power sale or live drop with a timer, just for your followers.',
    benefit: 'Schedule a power sale or a live drop with a timer. All your followers hear about it at once, so items sell fast. Offer special discounts for a limited time, exclusive to your channel, and then the items are listed automatically.',
  },
  {
    id: 'loyalty', icon: '🎟️', title: 'Loyalty cards', punch: 'Bring buyers back',
    line: 'Buyers collect stamps and win rewards you choose.',
    benefit: 'Buyers get a stamp for every order. You choose the rewards: cashback, a free item or money off.',
  },
] as const;
export type ProFeatureId = (typeof PRO_FEATURES)[number]['id'];
export const PRO_FEATURE_IDS = PRO_FEATURES.map((feature) => feature.id) as ProFeatureId[];

export interface ProSettings {
  /** Off: every tool is open to every shop, as before Pro was sold. */
  enabled: boolean;
  plans: ProPlan[];
  /** Free Pro days a shop gets the first time it opens. 0 for none. */
  trialDays: number;
  /** Which tools are Pro. A tool switched off here is free for everybody. */
  features: Record<ProFeatureId, boolean>;
}

/** One stretch of Pro an account was given. */
export interface ProGrant {
  id: string;
  at: string;
  source: 'purchase' | 'voucher' | 'admin' | 'trial';
  days: number;
  months?: number | null;
  code?: string | null;
  amountMinor?: number;
  gstMinor?: number;
  gatewayRef?: string | null;
  bumpPoints?: number;
  by: string;
}

/** Kept on the account: every store the account owns is Pro while it lasts. */
export interface ProState {
  until: string | null;
  /** Whether the free trial was used. */
  trialUsed?: boolean;
  history: ProGrant[];
}

export function isProActive(pro: Pick<ProState, 'until'> | null | undefined, now = Date.now()): boolean {
  return Boolean(pro?.until && Date.parse(pro.until) > now);
}

export function proDaysLeft(pro: Pick<ProState, 'until'> | null | undefined, now = Date.now()): number {
  if (!pro?.until) return 0;
  return Math.max(0, Math.ceil((Date.parse(pro.until) - now) / 86_400_000));
}

/** Whether this tool is shut for this account. */
export function proLocked(feature: ProFeatureId, settings: ProSettings, pro: ProState | null | undefined, now = Date.now()): boolean {
  return settings.enabled && settings.features[feature] !== false && !isProActive(pro, now);
}

const DAY = 86_400_000;

/** Adds days onto what is left, or onto now when nothing is. */
export function extendPro(pro: ProState | null | undefined, days: number, grant: ProGrant, now = Date.now()): ProState {
  const from = Math.max(now, pro?.until ? Date.parse(pro.until) : 0);
  const until = new Date(from + days * DAY).toISOString();
  return {
    until,
    trialUsed: pro?.trialUsed || grant.source === 'trial',
    history: [...(pro?.history ?? []), grant].slice(-50),
  };
}

export const daysForMonths = (months: number) => Math.round(months * 30.44);

/** A code an operator made, good for some days of Pro. */
export interface ProVoucher {
  code: string;
  days: number;
  /** How many accounts may use it. */
  maxUses: number;
  expiresAt: string | null;
  disabled: boolean;
  /** For the console only: why the code was made. */
  note: string;
  /**
   * What the code is, in the words the person claiming it reads in the popup
   * before they apply it. Empty: a plain line made from the days.
   */
  title?: string;
  details?: string;
  createdAt: string;
  createdBy: string;
  /** Uses from before each was kept on its own (see `used`). None is added any more. */
  redeemed: VoucherUse[];
  /**
   * Uses since. Only counted here: who they were is one small record each, so
   * a code used by a hundred thousand people is no bigger than any other.
   */
  used?: number;
  /** The last few uses, for the console to name. */
  recent?: VoucherUse[];
}

export interface VoucherUse { userId: string; name: string; at: string }

/** How many accounts have used a code. */
export const voucherUses = (voucher: Pick<ProVoucher, 'redeemed' | 'used'>): number => voucher.redeemed.length + (voucher.used ?? 0);

export function voucherProblem(voucher: ProVoucher | undefined, userId: string, now = Date.now()): string | null {
  if (!voucher) return 'That code does not exist.';
  if (voucher.disabled) return 'That code has been switched off.';
  if (voucher.expiresAt && Date.parse(voucher.expiresAt) <= now) return 'That code has expired.';
  if (voucher.redeemed.some((entry) => entry.userId === userId)) return 'You have already used that code.';
  if (voucherUses(voucher) >= voucher.maxUses) return 'That code has been used up.';
  return null;
}

/** What a person sees about a code before they apply it - never who used it. */
export interface ProVoucherPreview {
  code: string;
  title: string;
  details: string;
  days: number;
  expiresAt: string | null;
}

export const VOUCHER_TITLE_MAX = 80;
export const VOUCHER_DETAILS_MAX = 600;

export function voucherPreview(voucher: ProVoucher): ProVoucherPreview {
  return {
    code: voucher.code,
    title: voucher.title?.trim() || `${voucher.days} days of Pro, free`,
    details: voucher.details?.trim() || '',
    days: voucher.days,
    expiresAt: voucher.expiresAt,
  };
}

export const cleanVoucherCode = (raw: unknown) =>
  typeof raw === 'string' ? raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32) : '';

/* ── The document ────────────────────────────────────────────────────────── */

export interface Pricing {
  fees: PlatformFees;
  /** Days into the next month a month's direct-sale fees may still be paid before the account locks. */
  graceDays: number;
  gst: GstSettings;
  pro: ProSettings;
  cancels: CancelSettings;
  /** Warning signs on buyers and sellers: see behaviour.ts. */
  behaviour: BehaviourSettings;
  /** Reminders and habit warnings: see watch-limits.ts. Never in the public copy. */
  limits: WatchLimits;
  loyalty: LoyaltySettings;
  updatedAt?: string | null;
  updatedBy?: string | null;
}

export const DEFAULT_PRICING: Pricing = {
  fees: {
    shop: [
      { upToMinor: 50_000, mode: 'flat', value: 1_000 },
      { upToMinor: null, mode: 'percent', value: 300 },
    ],
    artist: [{ upToMinor: null, mode: 'percent', value: 100 }],
    forwarderPerKgMinor: 1_000,
  },
  graceDays: 7,
  gst: {
    enabled: false,
    rateBp: 1_800,
    mode: 'exclusive',
    gstin: '',
    applyTo: { platform: true, protection: true, disputes: true, pro: true },
  },
  pro: {
    enabled: true,
    plans: [
      { months: 3, priceMinor: 49_900, bumpPoints: 5, enabled: true },
      { months: 6, priceMinor: 89_900, bumpPoints: 12, enabled: true },
      { months: 12, priceMinor: 1_59_900, bumpPoints: 30, enabled: true },
    ],
    trialDays: 0,
    features: { insights: true, coach: true, calculator: true, costs: true, customers: true, powerSale: true, loyalty: true },
  },
  cancels: { enabled: true, windowDays: 30, maxPct: 20, minOrders: 5, minCancels: 10, pauseDirect: true },
  behaviour: { ...DEFAULT_BEHAVIOUR },
  limits: DEFAULT_LIMITS,
  loyalty: DEFAULT_LOYALTY,
};

export const PRICE_MAX_MINOR = 1_00_00_000;
const int = (value: unknown): number | null => {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isInteger(number) ? number : null;
};

function cleanBands(raw: unknown, label: string): { feeBands: FeeBand[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: `${label}: add at least one band.` };
  if (raw.length > 8) return { error: `${label}: eight price tiers at most.` };
  const feeBands: FeeBand[] = [];
  for (const [index, entry] of raw.entries()) {
    const row = (entry ?? {}) as Record<string, unknown>;
    const last = index === raw.length - 1;
    const mode = row.mode === 'flat' ? 'flat' : row.mode === 'percent' ? 'percent' : null;
    const value = int(row.value);
    const upTo = last ? null : int(row.upToMinor);
    if (!mode) return { error: `${label}: each band is a percentage or a flat fee.` };
    if (value === null || value < 0) return { error: `${label}: each fee is a whole number, zero or more.` };
    if (mode === 'percent' && value > 5_000) return { error: `${label}: a percentage fee is 50% at most.` };
    if (mode === 'flat' && value > PRICE_MAX_MINOR) return { error: `${label}: that flat fee is too large.` };
    if (!last) {
      if (upTo === null || upTo <= 0) return { error: `${label}: every band but the last needs an upper price.` };
      const previous = feeBands[feeBands.length - 1]?.upToMinor ?? 0;
      if (upTo <= previous) return { error: `${label}: each price band starts above the one before it.` };
    }
    feeBands.push({ upToMinor: upTo, mode, value });
  }
  return { feeBands };
}

/** Checks a pricing document an operator sent, or a stored one on its way out. */
export function cleanPricing(input: unknown): { pricing: Pricing } | { error: string } {
  if (!input || typeof input !== 'object') return { error: 'Pricing must be an object.' };
  const raw = input as Record<string, unknown>;
  const pricing: Pricing = JSON.parse(JSON.stringify(DEFAULT_PRICING)) as Pricing;

  const fees = (raw.fees ?? {}) as Record<string, unknown>;
  for (const kind of ['shop', 'artist'] as const) {
    if (fees[kind] === undefined) continue;
    const cleaned = cleanBands(fees[kind], FEE_KIND_LABELS[kind]);
    if ('error' in cleaned) return cleaned;
    pricing.fees[kind] = cleaned.feeBands;
  }
  if (fees.forwarderPerKgMinor !== undefined) {
    const value = int(fees.forwarderPerKgMinor);
    if (value === null || value < 0 || value > 1_00_000) return { error: 'The per-kg fee must be between ₹0 and ₹1,000.' };
    pricing.fees.forwarderPerKgMinor = value;
  }
  if (raw.graceDays !== undefined) {
    const value = int(raw.graceDays);
    if (value === null || value < 0 || value > 28) return { error: 'The grace period is 0 to 28 days.' };
    pricing.graceDays = value;
  }

  const gst = (raw.gst ?? {}) as Record<string, unknown>;
  if (gst.enabled !== undefined) pricing.gst.enabled = gst.enabled === true;
  if (gst.rateBp !== undefined) {
    const value = int(gst.rateBp);
    if (value === null || value < 0 || value > 4_000) return { error: 'GST is 0% to 40%.' };
    pricing.gst.rateBp = value;
  }
  if (gst.mode !== undefined) pricing.gst.mode = gst.mode === 'inclusive' ? 'inclusive' : 'exclusive';
  if (gst.gstin !== undefined) {
    const gstin = typeof gst.gstin === 'string' ? gst.gstin.trim().toUpperCase() : '';
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) return { error: 'A GSTIN is 15 characters: two digits, then letters and numbers.' };
    pricing.gst.gstin = gstin;
  }
  const scopes = (gst.applyTo ?? {}) as Record<string, unknown>;
  for (const scope of GST_SCOPES) if (scopes[scope] !== undefined) pricing.gst.applyTo[scope] = scopes[scope] === true;

  const pro = (raw.pro ?? {}) as Record<string, unknown>;
  if (pro.enabled !== undefined) pricing.pro.enabled = pro.enabled === true;
  if (pro.plans !== undefined) {
    if (!Array.isArray(pro.plans)) return { error: 'Plans must be a list.' };
    const plans: ProPlan[] = [];
    for (const months of PRO_MONTHS) {
      const row = (pro.plans as Record<string, unknown>[]).find((entry) => int(entry?.months) === months);
      const fallback = DEFAULT_PRICING.pro.plans.find((plan) => plan.months === months)!;
      if (!row) {
        plans.push({ ...fallback });
        continue;
      }
      const price = int(row.priceMinor);
      const bumps = int(row.bumpPoints);
      if (price === null || price < 0 || price > PRICE_MAX_MINOR) return { error: `The ${months}-month price is not a valid amount.` };
      if (bumps === null || bumps < 0 || bumps > 1_000) return { error: `Bump points for ${months} months are 0 to 1,000.` };
      plans.push({ months, priceMinor: price, bumpPoints: bumps, enabled: row.enabled !== false });
    }
    pricing.pro.plans = plans;
  }
  if (pro.trialDays !== undefined) {
    const value = int(pro.trialDays);
    if (value === null || value < 0 || value > 90) return { error: 'The free trial is 0 to 90 days.' };
    pricing.pro.trialDays = value;
  }
  const features = (pro.features ?? {}) as Record<string, unknown>;
  for (const id of PRO_FEATURE_IDS) if (features[id] !== undefined) pricing.pro.features[id] = features[id] !== false;

  const cancels = (raw.cancels ?? {}) as Record<string, unknown>;
  if (cancels.enabled !== undefined) pricing.cancels.enabled = cancels.enabled === true;
  if (cancels.pauseDirect !== undefined) pricing.cancels.pauseDirect = cancels.pauseDirect === true;
  for (const [key, low, high, message] of [
    ['windowDays', 7, 180, 'Cancellations are counted over 7 to 180 days.'],
    ['maxPct', 1, 100, 'The cancellation limit is 1% to 100%.'],
    ['minOrders', 1, 1_000, 'Count a seller from 1 to 1,000 orders.'],
    ['minCancels', 1, 1_000, 'Flag a seller from 1 to 1,000 cancellations.'],
  ] as const) {
    if (cancels[key] === undefined) continue;
    const value = int(cancels[key]);
    if (value === null || value < low || value > high) return { error: message };
    pricing.cancels[key] = value;
  }

  const behaviour = cleanBehaviourSettings(raw.behaviour, pricing.behaviour);
  if ('error' in behaviour) return behaviour;
  pricing.behaviour = behaviour.behaviour;

  const limits = cleanLimits(raw.limits, pricing.limits);
  if ('error' in limits) return limits;
  pricing.limits = limits.limits;

  const loyalty = cleanLoyaltySettings(raw.loyalty, pricing.loyalty);
  if ('error' in loyalty) return loyalty;
  pricing.loyalty = loyalty.loyalty;

  return { pricing };
}

/* ── Sellers who cancel too often ────────────────────────────────────────── */

/**
 * A seller who calls off too many of their orders is flagged for the
 * operators, and - when `pauseDirect` - can only take protected (gateway)
 * payments until an operator clears them. Cancelling a direct sale is the
 * cheapest way round a platform fee; a gateway sale cannot dodge it.
 */
export interface CancelSettings {
  enabled: boolean;
  /** Days counted back from now. */
  windowDays: number;
  /** Seller cancellations as a share of orders placed, at or above which they are flagged. */
  maxPct: number;
  /** Too few orders to judge below this. */
  minOrders: number;
  /**
   * Cancellations in the window before a seller can be flagged at all, however
   * high the rate: a couple of honest call-offs on a quiet shop are not a pattern.
   */
  minCancels: number;
  /** Pause direct buying for a flagged seller. */
  pauseDirect: boolean;
}

export interface CancelFlag {
  status: 'flagged' | 'appealed' | 'cleared';
  at: string;
  ratePct: number;
  cancelled: number;
  orders: number;
  /** Whether direct buying is paused while flagged. */
  directPaused: boolean;
  appeal: { text: string; at: string } | null;
  decidedAt: string | null;
  decidedBy: string | null;
  note: string | null;
}

export const directPaused = (flag: CancelFlag | null | undefined) => Boolean(flag && flag.status !== 'cleared' && flag.directPaused);

export interface CancelStats { orders: number; cancelled: number; ratePct: number; over: boolean }

/** A seller's cancellation rate over the window, from their orders. */
export function cancelStats(
  orders: { placedAt?: string | null; sellerCancelledAt?: string | null }[], settings: CancelSettings, now = Date.now(),
): CancelStats {
  const from = new Date(now - settings.windowDays * 86_400_000).toISOString();
  const placed = orders.filter((order) => Boolean(order.placedAt) && order.placedAt! >= from);
  const cancelled = placed.filter((order) => order.sellerCancelledAt).length;
  const ratePct = placed.length ? Math.round((cancelled / placed.length) * 1000) / 10 : 0;
  return {
    orders: placed.length, cancelled, ratePct,
    over: settings.enabled && placed.length >= settings.minOrders && cancelled >= (settings.minCancels ?? 1) && ratePct >= settings.maxPct,
  };
}

/* ── Fee terms, fixed on each sale ───────────────────────────────────────── */

/**
 * The fee as agreed when a sale was made: copied onto the order or the
 * booking, so a later change of rate never moves what a past sale owes.
 */
export interface FeeTerms {
  kind: FeeKind;
  feeBands?: FeeBand[];
  perKgMinor?: number;
  /**
   * Basis points off the fee. Always 0 now - Pro no longer lowers the fee -
   * but kept so a sale made while it did still owes what it was agreed at.
   */
  discountBp: number;
  gst: GstTerms;
  at: string;
}

export function feeTermsFor(pricing: Pricing, kind: FeeKind, pro: ProState | null | undefined, now = Date.now()): FeeTerms {
  return {
    kind,
    ...(kind === 'forwarder' ? { perKgMinor: pricing.fees.forwarderPerKgMinor } : { feeBands: pricing.fees[kind] }),
    discountBp: 0,
    gst: gstFor(pricing.gst, 'platform'),
    at: new Date(now).toISOString(),
  };
}

export function bandFor(feeBands: readonly FeeBand[], amountMinor: number): FeeBand | null {
  return feeBands.find((band) => band.upToMinor === null || amountMinor <= band.upToMinor) ?? feeBands[feeBands.length - 1] ?? null;
}

/** The platform fee on one sale, after any Pro discount, and the GST on it. */
export function platformFee(
  terms: FeeTerms,
  basis: { amountMinor: number; kg?: number | null },
): { feeMinor: number; gstMinor: number; totalMinor: number; beforeDiscountMinor: number } {
  let fee = 0;
  if (terms.kind === 'forwarder') {
    // A forwarder pays per chargeable kg, on every parcel - custom quotes included.
    fee = Math.round((terms.perKgMinor ?? 0) * Math.max(0, basis.kg ?? 0));
  } else {
    const band = bandFor(terms.feeBands ?? [], basis.amountMinor);
    if (band) fee = band.mode === 'percent' ? Math.round((basis.amountMinor * band.value) / 10_000) : Math.min(band.value, basis.amountMinor);
  }
  const beforeDiscountMinor = Math.max(0, fee);
  const discounted = Math.max(0, Math.round(beforeDiscountMinor * (1 - terms.discountBp / 10_000)));
  const split = gstSplit(terms.gst, discounted);
  return { feeMinor: split.baseMinor, gstMinor: split.gstMinor, totalMinor: split.totalMinor, beforeDiscountMinor };
}

type Fee = ReturnType<typeof platformFee>;

function addFees(parts: { fee: Fee; times: number }[]): Fee {
  return parts.reduce<Fee>((sum, { fee, times }) => ({
    feeMinor: sum.feeMinor + fee.feeMinor * times,
    gstMinor: sum.gstMinor + fee.gstMinor * times,
    totalMinor: sum.totalMinor + fee.totalMinor * times,
    beforeDiscountMinor: sum.beforeDiscountMinor + fee.beforeDiscountMinor * times,
  }), { feeMinor: 0, gstMinor: 0, totalMinor: 0, beforeDiscountMinor: 0 });
}

/**
 * The platform fee on a sale of several things, as if each were sold on its
 * own - which is what it would have cost to list them one by one.
 *
 * - `pieces`: things sold separately from one photo, each at its own price.
 * - `units`: things in a lot sold all together, the price shared out evenly.
 *
 * With neither it is `platformFee` on the amount. See shared/pieces.ts.
 */
export function saleFee(
  terms: FeeTerms,
  sale: { amountMinor: number; pieces?: readonly { priceMinor: number; units?: number }[] | null; units?: number | null },
): Fee {
  if (terms.kind !== 'forwarder' && sale.pieces && sale.pieces.length > 0) {
    // A piece holding several different things pays for each of them.
    return addFees(sale.pieces.map((piece) => ({ fee: saleFee(terms, { amountMinor: piece.priceMinor, units: piece.units ?? 1 }), times: 1 })));
  }
  const units = Math.max(1, Math.round(sale.units ?? 1));
  if (terms.kind === 'forwarder' || units <= 1 || sale.amountMinor <= 0) return platformFee(terms, { amountMinor: sale.amountMinor });
  // Shared out in whole paise: some units carry one paisa more, so the shares add back up.
  const share = Math.floor(sale.amountMinor / units);
  const over = sale.amountMinor - share * units;
  return addFees([
    { fee: platformFee(terms, { amountMinor: share }), times: units - over },
    { fee: platformFee(terms, { amountMinor: share + 1 }), times: over },
  ]);
}

/** "3%", "₹10 flat", "₹10 per kg" - a band in words, for a hint under a price. */
export function bandWords(band: FeeBand, money: (minor: number) => string): string {
  return band.mode === 'percent' ? `${(band.value / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}%` : `${money(band.value)} flat`;
}

/* ── The monthly statement ───────────────────────────────────────────────── */

/** One sale's fee, as the statement lists it. */
export interface FeeLine {
  id: string;
  kind: FeeKind;
  /** What it was for: an item, a booking. */
  label: string;
  link: string;
  /** When the money for it arrived: the month it belongs to. */
  at: string;
  basisMinor: number;
  kg: number | null;
  feeMinor: number;
  gstMinor: number;
  totalMinor: number;
  /** `gateway` - taken from the payment as it passed through. `direct` - owed by the seller. */
  via: 'gateway' | 'direct';
  /**
   * A minus line: the sale `reversalOf` names was cancelled or refunded after
   * its month had closed. Its month stays as it was; the fee comes off the
   * month the cancellation landed in instead.
   */
  reversalOf?: string;
}

export interface FeeSettlement {
  id: string;
  at: string;
  amountMinor: number;
  gatewayRef: string | null;
  by: string;
  /** An operator wrote the amount off instead of it being paid. */
  waived?: boolean;
  note?: string | null;
}

export interface FeeMonth {
  month: string;
  dueAt: string;
  directMinor: number;
  gatewayMinor: number;
  gstMinor: number;
  sales: number;
}

export interface FeeStatement {
  lines: FeeLine[];
  months: FeeMonth[];
  settlements: FeeSettlement[];
  /** Everything owed on direct sales, less what was paid. */
  owedMinor: number;
  /** The part of it past its due date: the account is locked while this is above zero. */
  overdueMinor: number;
  /** When the oldest unpaid month falls due. */
  nextDueAt: string | null;
  locked: boolean;
  graceDays: number;
}

/** Months are India's: a sale at 1 am on the 1st belongs to that month, not the last. */
const IST = 330 * 60_000;
export const feeMonthOf = (at: string) => new Date(Date.parse(at) + IST).toISOString().slice(0, 7);

/**
 * What the statement has already counted, per account. A month is closed once
 * it has ended: from then on its lines are read from here, never from the
 * sales, so a sale cancelled later cannot shrink a month that was due or paid.
 */
export interface FeeBookEntry {
  line: FeeLine;
  month: string;
  /** The month a late cancellation took this fee off in, and when. */
  reversedIn?: string | null;
  reversedAt?: string | null;
}

/**
 * Lines as the statement should show them: live ones for the open month, the
 * book's copies for closed months, and a minus line for every sale that went
 * away after its month closed. Returns the updated book and whether it changed.
 */
export function reconcileFeeBook(
  live: FeeLine[], book: Record<string, FeeBookEntry>, now = Date.now(),
): { lines: FeeLine[]; book: Record<string, FeeBookEntry>; changed: boolean } {
  const current = feeMonthOf(new Date(now).toISOString());
  const nowIso = new Date(now).toISOString();
  const next: Record<string, FeeBookEntry> = { ...book };
  const seen = new Set<string>();
  let changed = false;
  const lines: FeeLine[] = [];
  /* A sale that went away and came back after its month closed is owed again
     as an entry of its own, `<sale>#<month>`. All of a sale's entries, oldest
     first: at most one of them is owed at a time. */
  const entriesOf = new Map<string, string[]>();
  const saleOf = (id: string) => id.split('#')[0]!;
  for (const id of Object.keys(book).sort()) entriesOf.set(saleOf(id), [...(entriesOf.get(saleOf(id)) ?? []), id]);
  /** Takes an entry's fee off: as if never counted in its own month, as a minus line after. */
  const takeOff = (id: string) => {
    const entry = next[id]!;
    if (entry.month >= current) delete next[id];
    else next[id] = { ...entry, reversedIn: current, reversedAt: nowIso };
    changed = true;
  };

  for (const line of live) {
    // Gateway fees come out of the payment as it is released; nothing to hold.
    if (line.via !== 'direct') { lines.push(line); continue; }
    seen.add(line.id);
    const month = feeMonthOf(line.at);
    const ids = entriesOf.get(line.id) ?? [];
    const owed = ids.filter((id) => !next[id]!.reversedIn);
    // One sale, one fee: any owed more than once comes off again.
    for (const extra of owed.slice(1)) takeOff(extra);
    const id = owed[0] ?? ids.at(-1);
    if (id === undefined) {
      next[line.id] = { line, month };
      changed = true;
      continue;
    }
    const was = next[id]!;
    if (was.reversedIn) {
      // Back again (a cancellation undone): drop the minus line while its
      // month is still open; a closed one stands, and the fee is owed anew now.
      if (was.reversedIn === current) next[id] = { line: was.line, month: was.month };
      else next[`${line.id}#${current}`] = { line: { ...line, id: `${line.id}#${current}`, at: nowIso }, month: current };
      changed = true;
    } else if (was.month === current) {
      // Owed anew this month, it keeps its own id and date.
      const fresh = id === line.id ? line : { ...line, id, at: was.line.at };
      if (JSON.stringify(was.line) !== JSON.stringify(fresh)) {
        next[id] = { line: fresh, month: id === line.id ? month : was.month };
        changed = true;
      }
    }
  }

  for (const [id, entry] of Object.entries(next)) {
    if (!seen.has(saleOf(id)) && !entry.reversedIn) takeOff(id);
  }

  const liveById = new Map(live.map((line) => [line.id, line]));
  for (const [id, entry] of Object.entries(next)) {
    if (entry.line.via !== 'direct') continue;
    // Closed months read from the book, the open month from the sale.
    if (entry.month < current || id.includes('#') || entry.reversedIn) lines.push(entry.line);
    else if (!seen.has(id)) continue;
    else lines.push(liveById.get(id)!);
    if (entry.reversedIn && entry.reversedAt) {
      lines.push({
        ...entry.line,
        id: `rev:${id}`,
        label: `Cancelled after ${entry.month} closed · ${entry.line.label}`,
        at: entry.reversedAt,
        feeMinor: -entry.line.feeMinor,
        gstMinor: -entry.line.gstMinor,
        totalMinor: -entry.line.totalMinor,
        reversalOf: id,
      });
    }
  }
  return { lines, book: next, changed };
}

/** A month's fees fall due on day `graceDays` of the next month (India time). */
export function monthDueAt(month: string, graceDays: number): string {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, mon, 1 + graceDays) - IST).toISOString();
}

export function buildStatement(lines: FeeLine[], settlements: FeeSettlement[], graceDays: number, now = Date.now()): FeeStatement {
  const byMonth = new Map<string, FeeMonth>();
  for (const line of lines) {
    const month = feeMonthOf(line.at);
    const row = byMonth.get(month) ?? { month, dueAt: monthDueAt(month, graceDays), directMinor: 0, gatewayMinor: 0, gstMinor: 0, sales: 0 };
    if (line.via === 'direct') row.directMinor += line.totalMinor;
    else row.gatewayMinor += line.totalMinor;
    row.gstMinor += line.gstMinor;
    if (!line.reversalOf) row.sales += 1;
    byMonth.set(month, row);
  }
  const months = [...byMonth.values()].sort((a, b) => b.month.localeCompare(a.month));
  const paid = settlements.reduce((sum, entry) => sum + entry.amountMinor, 0);
  const owedTotal = months.reduce((sum, month) => sum + month.directMinor, 0);
  // A month that came out below zero (late cancellations) pays like a settlement.
  const credit = months.reduce((sum, month) => sum + Math.max(0, -month.directMinor), 0);
  // Payments go to the oldest month first.
  let left = paid + credit;
  let overdue = 0;
  let nextDueAt: string | null = null;
  for (const month of [...months].reverse()) {
    const due = Math.max(0, month.directMinor);
    const take = Math.min(left, due);
    left -= take;
    const unpaid = due - take;
    if (unpaid <= 0) continue;
    if (Date.parse(month.dueAt) <= now) overdue += unpaid;
    else if (!nextDueAt) nextDueAt = month.dueAt;
  }
  return {
    lines: [...lines].sort((a, b) => b.at.localeCompare(a.at)),
    months,
    settlements: [...settlements].sort((a, b) => b.at.localeCompare(a.at)),
    owedMinor: Math.max(0, owedTotal - paid),
    overdueMinor: overdue,
    nextDueAt,
    locked: overdue > 0,
    graceDays,
  };
}

/* ── Paying or crediting anybody ─────────────────────────────────────────── */

/** A shop, a forwarder or an artist: whoever gives the money. */
export const GIVER_KINDS = ['shop', 'forwarder', 'artist'] as const;
export type GiverKind = (typeof GIVER_KINDS)[number];

/**
 * Where store credit can be spent: the shop's own id for a shop (as credit
 * won in games always was), `kind:ownerId` for a forwarder or an artist.
 */
export const creditStoreId = (kind: GiverKind, ownerId: string) => (kind === 'shop' ? ownerId : `${kind}:${ownerId}`);

export const GIFT_METHODS = ['direct', 'gateway', 'credit'] as const;
export type GiftMethod = (typeof GIFT_METHODS)[number];

export const GIFT_METHOD_LABELS: Record<GiftMethod, string> = {
  direct: 'Paid directly (UPI, bank)',
  gateway: 'Through the payment gateway',
  credit: 'As store credit',
};

/** Money a store sent or credited to somebody, refund or goodwill. */
export interface StoreGift {
  id: string;
  at: string;
  /** Credit: a refund, which never lapses. */
  refund?: boolean;
  /** Credit: when it lapses, as the store set it; absent or null for never. */
  expiresAt?: string | null;
  giverKind: GiverKind;
  ownerId: string;
  storeName: string;
  recipientId: string;
  recipientName: string;
  amountMinor: number;
  method: GiftMethod;
  /** Refund, goodwill, compensation… in the store's words. */
  reason: string;
  /** The UPI or bank reference for a direct payment. */
  reference: string | null;
  gatewayRef: string | null;
  orderId: string | null;
  by: string;
  byName: string;
  /** Refund credit they held here, paid back as money: off their credit once sent, and back on it if it never arrives. */
  fromCredit?: boolean;
  /** Direct payments wait on the person saying it arrived. */
  status: 'sent' | 'received' | 'not_received' | 'credited';
  answeredAt: string | null;
}
