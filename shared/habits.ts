/**
 * Habits: repeated behaviour outside shop orders - social, freight forwarders,
 * artist studios and reviews. (Shop orders have their own counts: behaviour.ts.)
 *
 * Three strengths, never more:
 *
 *  - a tip: friendly, for something that breaks no rule (`friendly_tip`);
 *  - a warning: what keeps happening and how to put it right;
 *  - a team alert: possible fraud. The person is not told, and nothing is
 *    ever paused on its own - an operator looks and decides.
 */
import type { Review, StoreReview } from './models.js';
import type { ServiceRequest } from './service-work.js';
import type { HabitLimit, WatchLimits } from './watch-limits.js';

export const HABIT_KINDS = [
  'spam', 'removed_content', 'rejected_reports', 'copied_photos', 'referral_pair',
  'bill_over_estimate', 'store_denied_payments', 'reused_tracking', 'parcels_not_received',
  'portfolio_copies', 'review_burst',
] as const;
export type HabitKind = (typeof HABIT_KINDS)[number];

export interface HabitRule {
  label: string;
  hint: string;
  /** Days counted back from now. */
  days: number;
  /** Times before the person hears about it; null when they never do. */
  warnAt: number | null;
  /** Times before the operators hear about it; null when they never do. */
  alertAt: number | null;
  /** Counted by person on the other side, not by event: one customer twice is one customer. */
  byPerson?: boolean;
}

/** What an operator should check first, for the kinds they are told about. */
export const HABIT_ADVICE: Partial<Record<HabitKind, string>> = {
  spam: 'Read their latest posts and chats. If it is the same message to many people, warn them or pause them.',
  removed_content: 'Read what was taken down in their history. If it is abuse, not a one-off, send a final warning.',
  referral_pair: 'Compare the two accounts: name, address and chats. If it is one person, warn them or pause their selling.',
  store_denied_payments: 'Read the chats with those customers and ask for payment proof. If the money did arrive, tell the store to confirm it.',
  parcels_not_received: 'Ask the store for proof of delivery on those parcels, and check in with the customers waiting.',
  portfolio_copies: 'Compare the two photos and see who posted first. Ask the artist for a work-in-progress photo if unsure.',
  review_burst: 'Check who left the ratings. If the accounts are new or linked, the store is being targeted: protect it, not punish it.',
};

/** What each kind is, with the numbers it starts from: operators change those (watch-limits.ts). */
export const HABITS: Record<HabitKind, HabitRule> = {
  spam: { label: 'Posting or messaging too fast', hint: 'Stopped by the speed limit on posts, comments or messages, again and again.', days: 7, warnAt: 3, alertAt: 5 },
  removed_content: { label: 'Posts or comments removed', hint: 'What they wrote was disputed and taken down.', days: 90, warnAt: 2, alertAt: 3 },
  rejected_reports: { label: 'Reports turned down', hint: 'Reported something that was looked at and kept up.', days: 90, warnAt: 3, alertAt: null },
  copied_photos: { label: 'Copied competition photos', hint: 'Entered a photo somebody else already put on Figmark.', days: 90, warnAt: 2, alertAt: null },
  referral_pair: { label: 'Same buyer through their link', hint: 'One buyer keeps buying through this person\'s affiliate link. It may be a second account.', days: 90, warnAt: null, alertAt: 3 },
  bill_over_estimate: { label: 'Bills far above the estimate', hint: 'Final parcel bills well above what the customer was shown when booking.', days: 30, warnAt: 3, alertAt: null },
  store_denied_payments: { label: 'Payments denied to customers', hint: 'Different customers told their payment never arrived, and not confirmed since.', days: 30, warnAt: 2, alertAt: 3, byPerson: true },
  reused_tracking: { label: 'Tracking numbers reused', hint: 'Booked parcels with a tracking number already on another parcel.', days: 90, warnAt: 2, alertAt: null },
  parcels_not_received: { label: 'Parcels not received', hint: 'Different customers say a dispatched parcel has not reached them.', days: 30, warnAt: null, alertAt: 3, byPerson: true },
  portfolio_copies: { label: 'Portfolio photos seen elsewhere', hint: 'A portfolio photo matches one somebody else put on Figmark. They were asked whether it is theirs.', days: 90, warnAt: null, alertAt: 1 },
  review_burst: { label: 'Sudden run of ratings', hint: 'Many one-star or five-star page ratings in a short time. The store may be the victim.', days: 7, warnAt: null, alertAt: 1 },
};

/** One thing that happened: `ref` names it, so it is never counted twice; `who` is the other side. */
export interface HabitEvent { at: string; ref: string; who?: string }

/** Kept per person: what happened, and when they and the operators last heard. */
export interface HabitRecord {
  events: Partial<Record<HabitKind, HabitEvent[]>>;
  /** By kind, or by `kind:who` for a pair. */
  told: Record<string, { warnedAt?: string; alertedAt?: string }>;
  /** When the balanced-feedback tip last went. */
  tipAt?: string | null;
}

export const emptyHabits = (): HabitRecord => ({ events: {}, told: {}, tipAt: null });
const HABIT_EVENTS_MAX = 60;
const DAY_MS = 86_400_000;
/** Kept this long whatever the window, so widening it finds what already happened. */
const KEEP_DAYS = 180;

/** How many of a kind stand in its window; `who` narrows a pair to one person. */
export function habitCount(record: HabitRecord, kind: HabitKind, now: number, days: number, who?: string): number {
  const rule = HABITS[kind];
  const from = now - days * DAY_MS;
  const live = (record.events[kind] ?? []).filter((event) => Date.parse(event.at) >= from && (who === undefined || event.who === who));
  return rule.byPerson ? new Set(live.map((event) => event.who ?? event.ref)).size : live.length;
}

/**
 * The record with one more event, and who should hear of it now. Each side
 * hears once per window, so a bad week is one message and not ten. Pure:
 * safe to run again when a write loses a race.
 */
export function addHabit(record: HabitRecord, kind: HabitKind, event: HabitEvent, limit: HabitLimit): { record: HabitRecord; count: number; warn: boolean; alert: boolean } {
  const now = Date.parse(event.at);
  const pair = kind === 'referral_pair' ? event.who : undefined;
  const known = record.events[kind] ?? [];
  if (known.some((row) => row.ref === event.ref)) return { record, count: habitCount(record, kind, now, limit.days, pair), warn: false, alert: false };
  const from = now - limit.days * DAY_MS;
  const events = [...known.filter((row) => Date.parse(row.at) >= now - KEEP_DAYS * DAY_MS), event].slice(-HABIT_EVENTS_MAX);
  const next: HabitRecord = { ...record, events: { ...record.events, [kind]: events }, told: { ...record.told } };
  const count = habitCount(next, kind, now, limit.days, pair);
  const key = pair ? `${kind}:${pair}` : kind;
  const told = next.told[key] ?? {};
  // Zero is off, like null.
  const due = (times: number | null, last?: string) => Boolean(times) && count >= times! && !(last && Date.parse(last) >= from);
  const warn = due(limit.warnAt, told.warnedAt);
  const alert = due(limit.alertAt, told.alertedAt);
  if (warn || alert) next.told[key] = { ...told, ...(warn ? { warnedAt: event.at } : {}), ...(alert ? { alertedAt: event.at } : {}) };
  return { record: next, count, warn, alert };
}

/** The record without one event: it was put right. */
export function dropHabit(record: HabitRecord, kind: HabitKind, ref: string): HabitRecord {
  const events = record.events[kind];
  if (!events?.some((row) => row.ref === ref)) return record;
  return { ...record, events: { ...record.events, [kind]: events.filter((row) => row.ref !== ref) } };
}

/* ── Reviews ─────────────────────────────────────────────────────────── */

const TIP_LOOKBACK_DAYS = 365;

export interface GivenReview { subjectId: string; stars: number; at: string }

/**
 * Whether somebody's reviews are nearly all one and two stars, across several
 * shops. It earns a friendly tip and nothing else: no count against them, no
 * review hidden, no word to anybody. Some people really are unlucky.
 */
export function mostlyHarsh(
  reviews: readonly GivenReview[], now: number, limits: Pick<WatchLimits, 'tipMinReviews' | 'tipLowPct' | 'tipMinShops'>,
): boolean {
  if (!limits.tipMinReviews) return false;
  const recent = reviews.filter((review) => Date.parse(review.at) >= now - TIP_LOOKBACK_DAYS * DAY_MS);
  const low = recent.filter((review) => review.stars <= 2);
  return recent.length >= limits.tipMinReviews && low.length * 100 >= limits.tipLowPct * recent.length
    && new Set(low.map((review) => review.subjectId)).size >= limits.tipMinShops;
}

export const tipDue = (record: HabitRecord, now: number, everyDays: number): boolean =>
  !record.tipAt || now - Date.parse(record.tipAt) >= everyDays * DAY_MS;

/** Everything one person wrote, in one shape. */
export function givenReviews(trade: readonly Review[], pages: readonly StoreReview[], requests: readonly ServiceRequest[]): GivenReview[] {
  return [
    ...trade.filter((row) => row.direction === 'buyer_to_seller').map((row) => ({ subjectId: row.subjectId, stars: row.rating, at: row.createdAt })),
    // A product's own reviews say nothing about how somebody treats shops.
    ...pages.filter((row) => row.side).map((row) => ({ subjectId: row.subjectId, stars: row.rating, at: row.createdAt })),
    ...requests.filter((row) => row.review).map((row) => ({ subjectId: row.storeId, stars: row.review!.stars, at: row.review!.at })),
  ];
}

/** A run of same-way extreme page ratings: enough of them close together, or fewer from brand-new accounts. */
export function reviewBurst(
  reviews: readonly { authorId: string; rating: number; createdAt: string }[], newAuthors: ReadonlySet<string>, now: number,
  limits: Pick<WatchLimits, 'burstHours' | 'burstCount' | 'burstNewCount'>,
): { stars: 1 | 5; count: number; fresh: number } | null {
  const recent = reviews.filter((review) => Date.parse(review.createdAt) >= now - limits.burstHours * 3_600_000);
  for (const stars of [1, 5] as const) {
    const same = recent.filter((review) => review.rating === stars);
    const fresh = same.filter((review) => newAuthors.has(review.authorId)).length;
    if ((limits.burstCount && same.length >= limits.burstCount) || (limits.burstNewCount && fresh >= limits.burstNewCount)) return { stars, count: same.length, fresh };
  }
  return null;
}

/* ── Bills ───────────────────────────────────────────────────────────── */

/** How far a bill is above the estimate shown at booking, in whole percent; null when there was no fair estimate. */
export function overEstimatePct(estimateMinor: number, billedMinor: number): number | null {
  if (estimateMinor <= 0 || billedMinor <= estimateMinor) return null;
  return Math.round(((billedMinor - estimateMinor) / estimateMinor) * 100);
}
