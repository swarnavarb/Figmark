/**
 * Warning signs: patterns of behaviour the operators want to hear about.
 *
 * Seller cancellations have their own flag (see `cancelStats` in billing.ts),
 * with an appeal and a pause on direct buying. These are counts over a window:
 * each new one warns the person; at the operators' limit the operators are
 * told and the person waits on the console's queue until one decides - no
 * action, a final warning, or a pause. Nothing is paused on its own.
 *
 *  - fake_claims: the buyer said they paid, the seller said it never arrived,
 *    and the order was never paid after all.
 *  - unpaid_orders: items set aside for the buyer to pay the seller directly
 *    that ran out unpaid, and were not bought after all.
 *  - waitlist_no_shows: accepted off a pre-order waitlist, then the time to
 *    pay ran out.
 *  - unreturned_refunds (sellers): a cancelled paid order whose money has not
 *    gone back after the operators' number of days.
 *  - denied_payments (sellers): different buyers whose "I paid" the seller
 *    said never arrived, on orders never paid since. One buyer lying is the
 *    buyer's warning; many buyers in a row is worth a look at the seller.
 *
 * Either side can appeal: a person warned or paused writes to the team, goes
 * back on the queue, and an operator investigates and decides - which can be
 * handing their buying and selling back.
 */

export const BEHAVIOUR_KINDS = ['fake_claims', 'unpaid_orders', 'waitlist_no_shows', 'unreturned_refunds', 'denied_payments'] as const;
export type BehaviourKind = (typeof BEHAVIOUR_KINDS)[number];

export interface BehaviourSettings {
  enabled: boolean;
  /** Days counted back from now, for every count but overdue refunds. */
  windowDays: number;
  /** Denied payment claims, never paid after, before a warning. */
  fakeClaims: number;
  /** Items set aside and not paid for, before a warning. */
  unpaidOrders: number;
  /** Lapsed accepted waitlist spots, before a warning. */
  waitlistNoShows: number;
  /** Days a refund may wait before it counts as unreturned. One such refund is a warning. */
  refundOverdueDays: number;
  /** Different buyers whose payment a seller said never arrived, before a warning. */
  deniedPayments: number;
}

export const DEFAULT_BEHAVIOUR: BehaviourSettings = {
  enabled: true, windowDays: 30, fakeClaims: 5, unpaidOrders: 3, waitlistNoShows: 2, refundOverdueDays: 7, deniedPayments: 5,
};

export const BEHAVIOUR_LABELS: Record<BehaviourKind, { label: string; hint: string }> = {
  fake_claims: { label: 'Payment claims not received', hint: 'Said they paid; the seller said it never arrived, and it was never paid.' },
  unpaid_orders: { label: 'Orders left unpaid', hint: 'Items set aside for them to pay, then not paid for in time.' },
  waitlist_no_shows: { label: 'Waitlist spots not paid', hint: 'Accepted off a pre-order waitlist, then let the time to pay run out.' },
  unreturned_refunds: { label: 'Refunds not returned', hint: 'Cancelled a paid order and has not sent the money back in time.' },
  denied_payments: { label: 'Payments denied to many buyers', hint: 'Said the payment never arrived to several different buyers, and none of those orders was paid after.' },
};

/** How many of a kind make a warning. */
export function behaviourLimit(settings: BehaviourSettings, kind: BehaviourKind): number {
  switch (kind) {
    case 'fake_claims': return settings.fakeClaims;
    case 'unpaid_orders': return settings.unpaidOrders;
    case 'waitlist_no_shows': return settings.waitlistNoShows;
    case 'unreturned_refunds': return 1;
    case 'denied_payments': return settings.deniedPayments ?? DEFAULT_BEHAVIOUR.deniedPayments;
  }
}

/** One warning on a person, from when it was first crossed. */
export interface BehaviourWarning {
  kind: BehaviourKind;
  count: number;
  limit: number;
  /** When it crossed the limit. */
  at: string;
}

/** What an operator decided about someone's warnings. */
export const BEHAVIOUR_DECISIONS = ['none', 'warn', 'pause_buying', 'pause_selling', 'pause_both', 'restore'] as const;
export type BehaviourDecision = (typeof BEHAVIOUR_DECISIONS)[number];

export const DECISION_LABELS: Record<BehaviourDecision, { label: string; hint: string }> = {
  none: { label: 'No action', hint: 'Keep watching. The person is not told; a new warning asks you again.' },
  warn: { label: 'Send a final warning', hint: 'Your note is sent to them as a warning from Figmark\'s team.' },
  pause_buying: { label: 'Pause buying', hint: 'They cannot buy until you hand it back under Buying and selling.' },
  pause_selling: { label: 'Pause selling', hint: 'They cannot list or sell until you hand it back under Buying and selling.' },
  pause_both: { label: 'Pause buying and selling', hint: 'Both, until you hand them back under Buying and selling.' },
  restore: { label: 'Hand back buying and selling', hint: 'After looking into it: lift any pause. They are sent your note.' },
};

/** A screenshot or photo sent with an appeal. */
export interface AppealAttachment {
  url: string;
  caption: string;
}

/**
 * A warned or paused person raising an appeal.
 *
 * The first anybody raises is free and reviewed by Figmark: it is approved on
 * its own at `reviewAt`, unless an operator decides first. The person is told
 * only that Figmark is reviewing it. From the second on, they pay the appeal
 * fee and the community manager the system picks decides it.
 */
export interface BehaviourAppeal {
  text: string;
  at: string;
  attachments?: AppealAttachment[];
  /** A free appeal: when it is approved, if nobody has decided it by then. */
  reviewAt?: string | null;
  /** A paid appeal: the community manager deciding it, and by when. */
  managerId?: string | null;
  managerName?: string | null;
  decideBy?: string | null;
  /** A paid appeal: the fee, as charged through the gateway. */
  feeMinor?: number | null;
  gatewayRef?: string | null;
}

export const APPEAL_ATTACHMENTS_MAX = 6;
/** How long a free appeal sits with Figmark before it is handed back on its own. */
export const FREE_APPEAL_REVIEW_MINUTES = 60;

/** Whether this appeal waits on the operators' console: a paid one, which a manager decides, waits there too, in case they are slow. */
export function appealWaitsOnTeam(appeal: BehaviourAppeal | null | undefined): boolean {
  return Boolean(appeal && !appeal.reviewAt);
}

export const APPEAL_MIN = 20;
export const APPEAL_MAX = 1000;

/** The last decision, with the counts it was made on. */
export interface BehaviourReview {
  decision: BehaviourDecision;
  note: string;
  by: string;
  byEmail?: string | null;
  at: string;
  counts: Partial<Record<BehaviourKind, number>>;
}

/** What is stored on the person: the warnings standing at the last check. */
export interface BehaviourWatch {
  warnings: BehaviourWarning[];
  checkedAt: string;
  /** Every count at the last check, so the next one can tell what is new. */
  counts?: Partial<Record<BehaviourKind, number>>;
  /** The operators' last decision. */
  review?: BehaviourReview | null;
  /** An appeal waiting on the operators; cleared by their next decision. */
  appeal?: BehaviourAppeal | null;
  /** How many appeals this person has raised. The first is free. */
  appeals?: number;
}

/** Whether the next appeal is the free one: only the first. */
export function appealIsFree(watch: BehaviourWatch | null | undefined): boolean {
  return (watch?.appeals ?? 0) === 0;
}

/**
 * Whether the operators owe a decision: a warning stands that no decision has
 * seen yet - a new kind, or more of one than when they last decided.
 */
export function needsReview(watch: BehaviourWatch | null | undefined): boolean {
  if (watch?.appeal) return appealWaitsOnTeam(watch.appeal);
  if (!watch || watch.warnings.length === 0) return false;
  const seen = watch.review?.counts;
  if (!seen) return true;
  return watch.warnings.some((warning) => warning.count > (seen[warning.kind] ?? 0));
}

interface CountedOrder {
  id: string;
  buyerId?: string;
  placedAt?: string | null;
  status: string;
  claimsDeniedAt?: string[] | null;
  reversal?: { initiatedAt: string } | null;
  paidMinor: number;
}

interface CountedEntry {
  rejectedWhy?: string | null;
  rejectedAt?: string | null;
}

/**
 * The counts, from what the person bought, sold and waited for. Orders come
 * with `paidMinor` already worked out, so this stays free of the money rules.
 */
export function countBehaviour(
  input: {
    purchases: readonly CountedOrder[];
    sales: readonly CountedOrder[];
    entries: readonly CountedEntry[];
    holds?: readonly { orderId: string; at: string; boughtAt?: string | null }[];
    /** When each studio order this artist cancelled, and has not refunded yet, was cancelled. */
    studioRefunds?: readonly string[];
  },
  settings: BehaviourSettings,
  now = Date.now(),
): Record<BehaviourKind, number> {
  const from = new Date(now - settings.windowDays * 86_400_000).toISOString();
  const overdue = new Date(now - settings.refundOverdueDays * 86_400_000).toISOString();
  return {
    // A denial followed by a payment was a slow bank, not a false claim.
    fake_claims: input.purchases
      .filter((order) => order.paidMinor === 0)
      .reduce((total, order) => total + (order.claimsDeniedAt ?? []).filter((at) => at >= from).length, 0),
    // A hold that ran out on an order bought in the end was a slow payment, not an abandoned one.
    unpaid_orders: (input.holds ?? []).filter((hold) => hold.at >= from && !hold.boughtAt
      && !input.purchases.some((order) => order.id === hold.orderId && order.placedAt)).length,
    waitlist_no_shows: input.entries.filter((entry) => entry.rejectedWhy === 'lapsed' && entry.rejectedAt && entry.rejectedAt >= from).length,
    unreturned_refunds: input.sales.filter((order) => order.status === 'payment_reversal_pending'
      && order.reversal?.initiatedAt && order.reversal.initiatedAt <= overdue).length
      + (input.studioRefunds ?? []).filter((at) => at <= overdue).length,
    // Different buyers, not denials: one buyer claiming twice is one buyer.
    denied_payments: new Set(input.sales
      .filter((order) => order.paidMinor === 0 && (order.claimsDeniedAt ?? []).some((at) => at >= from))
      .map((order) => order.buyerId ?? order.id)).size,
  };
}

interface DealtItem {
  id: string;
  sellerId: string;
  title: string;
  privateFor?: string | null;
  dealFrom?: { listingId: string } | null;
}

/**
 * Whether buying one listing is buying what was set aside on another. The
 * same listing always is. A private deal sent again is a new listing, so it
 * is matched to the earlier one, or to the shop's own item both came from -
 * by that item, or by name when a deal was written from scratch.
 */
export function sameItemAgain(held: DealtItem, bought: DealtItem): boolean {
  if (held.id === bought.id) return true;
  if (held.sellerId !== bought.sellerId || !(held.privateFor || bought.privateFor)) return false;
  const source = (item: DealtItem) => item.dealFrom?.listingId ?? item.id;
  const name = (item: DealtItem) => item.title.trim().toLowerCase().replace(/\s+/g, ' ');
  return source(held) === source(bought) || name(held) === name(bought);
}

/** The warnings the counts make now, keeping when each standing one was first crossed. */
export function warningsFor(
  counts: Record<BehaviourKind, number>, settings: BehaviourSettings, was: readonly BehaviourWarning[], at: string,
): BehaviourWarning[] {
  if (!settings.enabled) return [];
  return BEHAVIOUR_KINDS.flatMap((kind) => {
    const limit = behaviourLimit(settings, kind);
    if (counts[kind] < limit) return [];
    return [{ kind, count: counts[kind], limit, at: was.find((warning) => warning.kind === kind)?.at ?? at }];
  });
}

/** Why these settings cannot be saved, or the cleaned settings. */
export function cleanBehaviourSettings(raw: unknown, base: BehaviourSettings): { behaviour: BehaviourSettings } | { error: string } {
  const next = { ...base };
  const input = (raw ?? {}) as Record<string, unknown>;
  if (input.enabled !== undefined) next.enabled = input.enabled === true;
  for (const [key, low, high, message] of [
    ['windowDays', 7, 180, 'Warning signs are counted over 7 to 180 days.'],
    ['fakeClaims', 1, 100, 'Warn after 1 to 100 payment claims not received.'],
    ['unpaidOrders', 1, 100, 'Warn after 1 to 100 orders left unpaid.'],
    ['waitlistNoShows', 1, 100, 'Warn after 1 to 100 waitlist spots not paid.'],
    ['refundOverdueDays', 1, 60, 'A refund counts as not returned after 1 to 60 days.'],
    ['deniedPayments', 1, 100, 'Warn after 1 to 100 buyers told their payment never arrived.'],
  ] as const) {
    if (input[key] === undefined) continue;
    const value = Number(input[key]);
    if (!Number.isInteger(value) || value < low || value > high) return { error: message };
    next[key] = value;
  }
  return { behaviour: next };
}
