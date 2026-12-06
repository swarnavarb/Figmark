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

/**
 * Once bookings close, how long the seller has to accept or reject whoever is
 * still on the waitlist. After that the rest are turned away on their own:
 * nobody is left waiting on a pre-order that has moved on.
 */
export const WAITLIST_DECIDE_DAYS = 7;

/** The moment the waitlist is turned away if the seller has not decided. */
export const waitlistDecideBy = (preOrder: Pick<PreOrder, 'cutoffAt'>): string =>
  new Date(Date.parse(preOrder.cutoffAt) + WAITLIST_DECIDE_DAYS * 86_400_000).toISOString();

/** Somebody accepted after the seller's payment window has passed still gets this long. */
export const WAITLIST_LATE_PAY_HOURS = 24;

/** The most days a seller can give one accepted waitlist buyer to pay, from the moment they accept. */
export const MAX_WAITLIST_PAY_DAYS = 14;

/** The choices offered when accepting somebody off the waitlist: days from now to pay. */
export const WAITLIST_ACCEPT_DAY_CHOICES: readonly number[] = [1, 2, 3, 5, 7, 14];

/** Why this many days to pay cannot be given, or null. */
export function payDaysProblem(days: unknown): string | null {
  if (days === undefined || days === null) return null;
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > MAX_WAITLIST_PAY_DAYS) {
    return `Give them from 1 to ${MAX_WAITLIST_PAY_DAYS} days to pay.`;
  }
  return null;
}

/** The choices a seller has for how long accepted waitlist buyers get to pay. 0 is until bookings close. */
export const WAITLIST_PAY_CHOICES: readonly number[] = [0, 24, 48, 72, 168];

/** "Until bookings close", "1 day after bookings close"... */
export function waitlistPayLabel(hours: number | null | undefined): string {
  if (!hours) return 'Until bookings close';
  const days = hours / 24;
  return Number.isInteger(days) ? `${days} day${days === 1 ? '' : 's'} after bookings close` : `${hours} hours after bookings close`;
}

/**
 * When somebody accepted off the waitlist now must pay by: the seller's window
 * (bookings close, plus any extra time they chose), or - accepted after that -
 * WAITLIST_LATE_PAY_HOURS from now. Never past the seller's 7-day window to
 * decide, when that is later than the late-pay grace.
 */
export function waitlistPayBy(preOrder: Pick<PreOrder, 'cutoffAt' | 'waitlistPayHours'>, now: Date = new Date()): string {
  const windowEnds = Date.parse(preOrder.cutoffAt) + Math.max(0, preOrder.waitlistPayHours ?? 0) * 3_600_000;
  const late = now.getTime() + WAITLIST_LATE_PAY_HOURS * 3_600_000;
  return new Date(windowEnds > late ? windowEnds : late).toISOString();
}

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
  waitlist: 'Waitlist on',
  close: 'Stop taking anyone',
};

export interface PreOrderView {
  fillThreshold: number;
  /** Units somebody has actually ordered. */
  filledCount: number;
  /** Booked: what the threshold is measured against. */
  committed: number;
  /** How many more units it needs. Never negative. */
  toGo: number;
  cutoffAt: string;
  state: PreOrderState;
  closedAt: string | null;
  /** Units on the waitlist, accepted-and-not-bought included. Never part of `committed`. */
  waitlistCount: number;
  /** Of those, accepted by the seller and not bought yet. */
  acceptedCount: number;
  /** Units ordered and waiting on payment: not booked, but holding places meanwhile. */
  awaitingCount: number;
  /** Whether one buyer may book more than one place. */
  allowMultiple: boolean;
  whenShort: PreOrderShortRule;
  whenFull: PreOrderFullRule;
  decisionDueAt: string | null;
  /** The seller chose to go ahead below the threshold. */
  proceededShort: boolean;
  /** When the seller expects the item to be released (tentative), or null. */
  releaseAt: string | null;
  /** The item is already released. */
  released: boolean;
  /** How long accepted waitlist buyers get to pay (0: until bookings close). */
  waitlistPayHours: number;
  /** Buyers may take a refund instead when the release moves later. */
  slipRefund: boolean;
  /** When the release last moved later, and from what - for the "new date" notice on orders. */
  releaseSlippedAt: string | null;
  releaseWasAt: string | null;
}

export const shortRuleOf = (preOrder: Pick<PreOrder, 'whenShort'>): PreOrderShortRule => preOrder.whenShort ?? 'cancel';
export const fullRuleOf = (preOrder: Pick<PreOrder, 'whenFull'>): PreOrderFullRule => preOrder.whenFull ?? 'keep_open';
/** Whether one buyer may book more than one place: on unless the seller turned it off. */
export const allowsMultiple = (preOrder: Pick<PreOrder, 'allowMultiple'>): boolean => preOrder.allowMultiple !== false;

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
  // The same rule booking is refused by (preOrderRefusal), seen by a stranger.
  // A full campaign with the waitlist on takes names until the cutoff too.
  if (isGoingAhead(preOrder) && fullRuleOf(preOrder) === 'close') return false;
  return Date.parse(preOrder.cutoffAt) > now;
};

/** Whether a row made at `at` (an order, a waitlist entry) belongs to the campaign's current run. */
export const inRound = (preOrder: Pick<PreOrder, 'roundFrom'> | null | undefined, at: string): boolean =>
  !preOrder?.roundFrom || at >= preOrder.roundFrom;

/**
 * Bookings have closed for good: the cutoff passed, or the campaign ended.
 *
 * The same moment the buy check starts refusing ("Bookings for this pre-order
 * have closed"). Unlike isTakingBookings, a campaign that is merely full or
 * paused before its cutoff is not closed.
 */
export const bookingsClosed = (preOrder: Pick<PreOrder, 'closedAt' | 'cutoffAt'>, now = Date.now()): boolean =>
  Boolean(preOrder.closedAt) || Date.parse(preOrder.cutoffAt) <= now;

/**
 * When a listing's countdown runs out, in epoch ms, or null when it shows none.
 *
 * Its offer end - except that a pre-order refuses bookings from its cutoff,
 * and the listing usually outlives the cutoff (moving the cutoff only ever
 * pushes `expiresAt` later). So a pre-order's clock runs to whichever comes
 * first, and stops the moment it stops taking bookings: a clock still running
 * over a buy box that says "closed" is a promise the app cannot keep.
 */
export function clockEndsAt(
  listing: { expiresAt?: string | null; preOrder?: PreOrder | null },
  now = Date.now(),
): number | null {
  const end = listing.expiresAt ? Date.parse(listing.expiresAt) : null;
  const preOrder = listing.preOrder;
  if (!preOrder) return end;
  if (!isTakingBookings(preOrder, now)) return null;
  // Its cutoff is a real deadline even on a listing with no end of its own.
  return Math.min(end ?? Infinity, Date.parse(preOrder.cutoffAt));
}

/**
 * The states, in the order they exclude each other.
 *
 * `going` when everything booked has been bought; `called` when it is full but
 * somebody accepted off the waitlist has still to buy their place. A campaign
 * the seller took ahead short is measured against what is in it rather than
 * the threshold it missed.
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
 * counts the waitlist and orders themselves rather than trusting a
 * denormalised number it is about to rewrite.
 */
export function preOrderView(
  preOrder: PreOrder,
  counts?: { filledCount: number; waitlistCount?: number; acceptedCount?: number; awaitingCount?: number },
): PreOrderView {
  const filledCount = counts?.filledCount ?? preOrder.filledCount;
  const committed = filledCount;

  return {
    fillThreshold: preOrder.fillThreshold,
    filledCount,
    committed,
    toGo: Math.max(0, preOrder.fillThreshold - committed),
    cutoffAt: preOrder.cutoffAt,
    state: stateOf(preOrder, filledCount, committed),
    closedAt: preOrder.closedAt ?? null,
    waitlistCount: counts?.waitlistCount ?? preOrder.waitlistCount ?? 0,
    acceptedCount: counts?.acceptedCount ?? 0,
    awaitingCount: counts?.awaitingCount ?? 0,
    allowMultiple: allowsMultiple(preOrder),
    whenShort: shortRuleOf(preOrder),
    whenFull: fullRuleOf(preOrder),
    decisionDueAt: preOrder.decisionDueAt ?? null,
    proceededShort: Boolean(preOrder.proceededShortAt),
    releaseAt: preOrder.released ? null : preOrder.releaseAt ?? null,
    released: preOrder.released === true,
    waitlistPayHours: preOrder.waitlistPayHours ?? 0,
    slipRefund: preOrder.slipRefund === true,
    releaseSlippedAt: preOrder.releaseSlippedAt ?? null,
    releaseWasAt: preOrder.releaseWasAt ?? null,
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
