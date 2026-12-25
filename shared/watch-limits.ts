/**
 * The numbers behind the reminders and the habit warnings, as operators set
 * them in the console under Warning limits. Stored with the pricing document;
 * what is set is never sent to the public, since how many times before the team looks is not
 * something to plan around.
 *
 * Zero turns the thing off. A warning or alert a habit never had stays null:
 * whether somebody may be told at all is a rule, not a number.
 */
import { HABITS, HABIT_KINDS, type HabitKind } from './habits.js';

export interface HabitLimit { days: number; warnAt: number | null; alertAt: number | null }

const NUMBERS = {
  orderDueDays: [2, 0, 14, 'Remind a shop 0 to 14 days before an order is due.'],
  workDueDays: [3, 0, 14, 'Remind an artist 0 to 14 days before their finish date.'],
  disputeHours: [24, 0, 72, 'Remind about a dispute 0 to 72 hours before its deadline.'],
  refundFirstDay: [3, 0, 59, 'The first refund reminder is on day 1 to 59, or 0 for none.'],
  refundLastDays: [1, 0, 59, 'The last refund reminder is 1 to 59 days before the deadline, or 0 for none.'],
  billTellPct: [10, 0, 500, 'Tell the customer about a bill 1% to 500% above the estimate, or 0 for never.'],
  billFarPct: [25, 1, 500, 'A bill counts against the forwarder from 1% to 500% above the estimate.'],
  burstHours: [48, 1, 168, 'A run of ratings is counted over 1 to 168 hours.'],
  burstCount: [5, 0, 100, 'A run of ratings is 1 to 100 of them, or 0 for off.'],
  burstNewCount: [3, 0, 100, 'A run of ratings from new accounts is 1 to 100 of them, or 0 for off.'],
  newAccountDays: [14, 1, 90, 'An account is new for 1 to 90 days.'],
  tipMinReviews: [5, 0, 100, 'The feedback tip needs 1 to 100 reviews, or 0 for off.'],
  tipLowPct: [80, 1, 100, 'The feedback tip looks for 1% to 100% low reviews.'],
  tipMinShops: [3, 1, 50, 'The feedback tip needs low reviews of 1 to 50 different shops.'],
  tipEveryDays: [90, 7, 365, 'The feedback tip goes at most once every 7 to 365 days.'],
} as const satisfies Record<string, readonly [value: number, low: number, high: number, message: string]>;

export type WatchNumber = keyof typeof NUMBERS;
export type WatchLimits = Record<WatchNumber, number> & { habits: Record<HabitKind, HabitLimit> };
const NUMBER_KEYS = Object.keys(NUMBERS) as WatchNumber[];

/** Days a habit may be counted over, and the most times before somebody hears. */
export const HABIT_DAYS_MAX = 180;
export const HABIT_TIMES_MAX = 50;

export const DEFAULT_LIMITS: WatchLimits = {
  ...(Object.fromEntries(NUMBER_KEYS.map((key) => [key, NUMBERS[key][0]])) as Record<WatchNumber, number>),
  habits: Object.fromEntries(HABIT_KINDS.map((kind) => {
    const { days, warnAt, alertAt } = HABITS[kind];
    return [kind, { days, warnAt, alertAt }];
  })) as Record<HabitKind, HabitLimit>,
};

const whole = (raw: unknown, low: number, high: number): number | null => {
  const value = raw === '' || raw === null || typeof raw === 'boolean' ? NaN : Number(raw);
  return Number.isInteger(value) && value >= low && value <= high ? value : null;
};

/** Why these limits cannot be saved, or the cleaned limits: anything not sent keeps what `base` has. */
export function cleanLimits(raw: unknown, base: WatchLimits): { limits: WatchLimits } | { error: string } {
  const input = (raw ?? {}) as Record<string, unknown>;
  const limits: WatchLimits = { ...base, habits: { ...base.habits } };
  for (const key of NUMBER_KEYS) {
    if (input[key] === undefined) continue;
    const [, low, high, message] = NUMBERS[key];
    const value = whole(input[key], low, high);
    if (value === null) return { error: message };
    limits[key] = value;
  }
  const habits = (input.habits ?? {}) as Record<string, Record<string, unknown> | undefined>;
  for (const kind of HABIT_KINDS) {
    const row = { ...base.habits[kind] };
    const sent = habits[kind] ?? {};
    const { label } = HABITS[kind];
    if (sent.days !== undefined) {
      const days = whole(sent.days, 1, HABIT_DAYS_MAX);
      if (days === null) return { error: `${label}: count over 1 to ${HABIT_DAYS_MAX} days.` };
      row.days = days;
    }
    for (const side of ['warnAt', 'alertAt'] as const) {
      if (row[side] === null || sent[side] === undefined) continue;
      const times = whole(sent[side], 0, HABIT_TIMES_MAX);
      if (times === null) return { error: `${label}: from 1 to ${HABIT_TIMES_MAX} times, or 0 for off.` };
      row[side] = times;
    }
    limits.habits[kind] = row;
  }
  return { limits };
}
