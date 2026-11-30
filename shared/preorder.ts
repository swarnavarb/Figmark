import type { PreOrder, PreOrderFullRule, PreOrderShortRule } from './models.js';

/**
 * Where a pre-order has got to, from the two counts it keeps.
 *
 * One definition, used by the API when it answers and by the app when it draws
 * a feed card from the counters denormalised onto the listing. Two copies of
 * this rule would drift, and the symptom would be a card that says "going
 * ahead" opening a page that says "2 to go".
 */

/**
 * `deciding` is the pause between coming up short and the seller saying what
 * happens next - only under `whenShort: 'ask'`.
 */
export type PreOrderState = 'open' | 'nearly' | 'called' | 'going' | 'deciding' | 'closed';

/** How full it has to get before everyone in it is told it nearly made it. */
export const NEARLY_FRACTION = 0.9;

/** How long a seller has to decide about a short campaign before it cancels itself. */
export const DECISION_HOURS = 72;

/** The most a campaign can ask for, and the furthest out its cutoff can be. */
export const MAX_THRESHOLD = 10_000;
export const MAX_CUTOFF_DAYS = 365;
/** The furthest out a tentative release can be. */
export const MAX_RELEASE_DAYS = 730;

export const SHORT_RULES: readonly PreOrderShortRule[] = ['cancel', 'proceed', 'ask'];
export const FULL_RULES: readonly PreOrderFullRule[] = ['keep_open', 'waitlist', 'close'];

export const SHORT_RULE_LABELS: Record<PreOrderShortRule, string> = {
  cancel: 'Cancel and refund everyone',
  proceed: 'Go ahead with whoever is in',
  ask: 'Ask me first',
};

export const FULL_RULE_LABELS: Record<PreOrderFullRule, string> = {
  keep_open: 'Keep taking bookings',
  waitlist: 'Put them on a waitlist',
  close: 'Stop taking anyone',
};

export interface PreOrderView {
  fillThreshold: number;
  /** Units somebody has actually ordered. */
  filledCount: number;
  /** Units somebody said they would take if enough others did. */
  pledgedCount: number;
  /** The two together, which is what the threshold is measured against. */
  committed: number;
  /** How many more units it needs. Never negative. */
  toGo: number;
  cutoffAt: string;
  state: PreOrderState;
  pledgeDueAt: string | null;
  closedAt: string | null;
  /** Units queued behind a full campaign. Never part of `committed`. */
  waitlistCount: number;
  whenShort: PreOrderShortRule;
  whenFull: PreOrderFullRule;
  decisionDueAt: string | null;
  /** The seller chose to go ahead below the threshold. */
  proceededShort: boolean;
  /** When the seller expects the item to be released (tentative), or null. */
  releaseAt: string | null;
  /** The item is already released. */
  released: boolean;
}

export const shortRuleOf = (preOrder: Pick<PreOrder, 'whenShort'>): PreOrderShortRule => preOrder.whenShort ?? 'cancel';
export const fullRuleOf = (preOrder: Pick<PreOrder, 'whenFull'>): PreOrderFullRule => preOrder.whenFull ?? 'keep_open';

/** The seller has said it goes ahead - by filling, or by choosing to with fewer. */
export const isGoingAhead = (preOrder: PreOrder): boolean =>
  !preOrder.closedAt && Boolean(preOrder.filledAt || preOrder.proceededShortAt);

/**
 * Still taking bookings, as far as a card can tell from the stored campaign.
 *
 * Closing at the cutoff is done by the API when it next reconciles the
 * campaign, so a stored copy can still say open for a while after it is not.
 * Badges ask this rather than whether there is a pre-order at all, so a card
 * stops advertising one the moment its cutoff passes.
 */
export const isTakingBookings = (preOrder: PreOrder | null | undefined, now = Date.now()): boolean => {
  if (!preOrder || preOrder.closedAt || preOrder.decisionDueAt) return false;
  // The same rule booking is refused by (preOrderRefusal), seen by a stranger:
  // once it has gone ahead a waitlist still takes names past the cutoff.
  if (isGoingAhead(preOrder)) {
    const rule = fullRuleOf(preOrder);
    if (rule === 'close') return false;
    if (rule === 'waitlist') return true;
  }
  return Date.parse(preOrder.cutoffAt) > now;
};

/**
 * The states, in the order they exclude each other.
 *
 * `going` before `called` because enough money has actually arrived, which is a
 * stronger claim than enough people having promised - and the difference is the
 * whole reason the two counts are kept apart. A campaign the seller took ahead
 * short is measured against what is in it rather than the threshold it missed.
 */
export function stateOf(preOrder: PreOrder, filledCount: number, committed: number): PreOrderState {
  if (preOrder.closedAt) return 'closed';
  if (preOrder.decisionDueAt) return 'deciding';
  if (preOrder.proceededShortAt) return filledCount >= committed ? 'going' : 'called';
  if (filledCount >= preOrder.fillThreshold) return 'going';
  if (committed >= preOrder.fillThreshold) return 'called';
  if (committed >= Math.ceil(preOrder.fillThreshold * NEARLY_FRACTION)) return 'nearly';
  return 'open';
}

/**
 * The view, from the counters as stored.
 *
 * `counts` overrides them where something authoritative is to hand - the API
 * counts the pledges and orders themselves rather than trusting a denormalised
 * number it is about to rewrite.
 */
export function preOrderView(
  preOrder: PreOrder,
  counts?: { filledCount: number; pledgedCount: number; waitlistCount?: number },
): PreOrderView {
  const filledCount = counts?.filledCount ?? preOrder.filledCount;
  const pledgedCount = counts?.pledgedCount ?? preOrder.pledgedCount ?? 0;
  const committed = filledCount + pledgedCount;

  return {
    fillThreshold: preOrder.fillThreshold,
    filledCount,
    pledgedCount,
    committed,
    toGo: Math.max(0, preOrder.fillThreshold - committed),
    cutoffAt: preOrder.cutoffAt,
    state: stateOf(preOrder, filledCount, committed),
    pledgeDueAt: preOrder.pledgeDueAt ?? null,
    closedAt: preOrder.closedAt ?? null,
    waitlistCount: counts?.waitlistCount ?? preOrder.waitlistCount ?? 0,
    whenShort: shortRuleOf(preOrder),
    whenFull: fullRuleOf(preOrder),
    decisionDueAt: preOrder.decisionDueAt ?? null,
    proceededShort: Boolean(preOrder.proceededShortAt),
    releaseAt: preOrder.released ? null : preOrder.releaseAt ?? null,
    released: preOrder.released === true,
  };
}

/*
 * The release is a month, never a day: a launch is not the seller's to
 * promise to the day. It is stored as the first of that month (UTC) and read
 * back in UTC, so no timezone moves it into the month before. Buyers are told
 * a two-month window - the month and the one after - because launches slip.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A month as a number that counts up: year * 12 + month. */
const monthIndex = (at: Date): number => at.getUTCFullYear() * 12 + at.getUTCMonth();

/** "2026-11" (as the month picker holds it) as the stored time: the first of that month, UTC. */
export function monthIso(month: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)).toISOString() : month;
}

/** The stored time back as "2026-11", for the picker. */
export function monthOf(iso: string | null | undefined): string {
  if (!iso) return '';
  const at = new Date(iso);
  return Number.isFinite(at.getTime()) ? `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}` : '';
}

/** "Nov 2026": a picker option. */
export function monthLabel(month: string): string {
  const at = new Date(monthIso(month));
  return Number.isFinite(at.getTime()) ? `${MONTHS[at.getUTCMonth()]} ${at.getUTCFullYear()}` : month;
}

/** The months a seller can pick, as "2026-11", from this month on. */
export function releaseMonths(now = Date.now()): string[] {
  const start = monthIndex(new Date(now));
  const count = Math.floor(MAX_RELEASE_DAYS / 30.5);
  return Array.from({ length: count }, (_, i) => {
    const index = start + i;
    return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}

/**
 * The window buyers are told: "Nov–Dec 2026", or "Dec 2026–Jan 2027" across a
 * year, and when it ends - the last moment of the second month.
 */
export function releaseWindow(releaseAt: string | null | undefined): { label: string; endsAt: string } | null {
  const at = releaseAt ? new Date(releaseAt) : null;
  if (!at || !Number.isFinite(at.getTime())) return null;
  const year = at.getUTCFullYear();
  const month = at.getUTCMonth();
  const next = new Date(Date.UTC(year, month + 1, 1));
  const label = next.getUTCFullYear() === year
    ? `${MONTHS[month]}–${MONTHS[next.getUTCMonth()]} ${year}`
    : `${MONTHS[month]} ${year}–${MONTHS[next.getUTCMonth()]} ${next.getUTCFullYear()}`;
  return { label, endsAt: new Date(Date.UTC(year, month + 2, 1) - 1).toISOString() };
}

/** Why a release month cannot be this, or null when it can. Empty is allowed. */
export function releaseProblem(releaseAt: unknown, now = Date.now()): string | null {
  if (releaseAt === undefined || releaseAt === null || releaseAt === '') return null;
  const at = typeof releaseAt === 'string' ? new Date(releaseAt) : null;
  if (!at || !Number.isFinite(at.getTime())) return 'Pick the month it is expected to release.';
  if (monthIndex(at) < monthIndex(new Date(now))) return 'The expected release month has to be this month or later.';
  if (at.getTime() > now + MAX_RELEASE_DAYS * 86_400_000) return `The expected release can be at most ${MAX_RELEASE_DAYS / 365} years away.`;
  return null;
}

/**
 * When it comes, in one line a buyer reads. With the item's delivery time:
 * "Arrives in 41–48 days, after the release around Nov–Dec 2026", or
 * "Already released · arrives in 41–48 days from booking". Never a day: the
 * release is a month and said as a window. Null when the seller said nothing.
 */
export function releaseLine(view: Pick<PreOrderView, 'releaseAt' | 'released'>, eta?: string | null): string | null {
  if (view.released) return eta ? `Already released · arrives in ${eta} from booking` : 'Already released';
  const window = releaseWindow(view.releaseAt);
  if (!window) return null;
  return eta ? `Arrives in ${eta}, after the release around ${window.label}` : `Expected to release around ${window.label}`;
}

/**
 * Where a pre-order's delivery time starts counting: the end of its release
 * window, when the item is not out yet. Null when it counts from the booking.
 */
export function etaStartOf(preOrder: Pick<PreOrder, 'releaseAt' | 'released'> | null | undefined): string | null {
  if (!preOrder || preOrder.released) return null;
  return releaseWindow(preOrder.releaseAt)?.endsAt ?? null;
}

/**
 * Why a cutoff cannot be this, or null when it can: a real date, in the
 * future, and within a year. Shared so the sell form says the same thing the
 * API refuses with.
 */
export function cutoffProblem(cutoffAt: unknown, now = Date.now()): string | null {
  const at = typeof cutoffAt === 'string' ? Date.parse(cutoffAt) : NaN;
  if (!Number.isFinite(at)) return 'Pick a date for bookings to close.';
  if (at <= now) return 'Bookings have to close in the future.';
  if (at > now + MAX_CUTOFF_DAYS * 86_400_000) return `Bookings can stay open for at most ${MAX_CUTOFF_DAYS} days.`;
  return null;
}

/** Why a threshold cannot be this, or null when it can. */
export function thresholdProblem(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Bookings needed must be a number.';
  const n = Math.round(value);
  if (n < 2) return 'A pre-order needs at least 2 bookings.';
  if (n > MAX_THRESHOLD) return `A pre-order can ask for at most ${MAX_THRESHOLD.toLocaleString('en-IN')} bookings.`;
  return null;
}
