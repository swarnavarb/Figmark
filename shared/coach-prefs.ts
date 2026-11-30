import type { CoachPrefsView } from './coach.js';

/**
 * What a shop chose for its coach, kept on the shop's own account: a monthly
 * sales goal, the daily brief, the kinds of tip it said were not useful, the
 * days it cleared everything urgent, and its health once a week.
 *
 * The shop's own: never read for anybody else, never counted across shops.
 */
export interface CoachPrefs {
  /** Monthly sales goal in paise; null or absent for none. */
  goalMinor?: number | null;
  /** The daily brief, as a push notification. */
  brief?: boolean;
  /** Indian hour (0-23) the brief goes at: the shop's best hour to post, as last worked out. */
  briefHour?: number;
  /** The Indian day the last brief went, so it goes once a day. */
  briefSentDay?: string | null;
  /** Tip kinds hidden, each until a moment. */
  dismissed?: Record<string, string>;
  /** Indian days with nothing urgent left, newest last. */
  days?: string[];
  /** The longest run of such days. */
  best?: number;
  /** Health once a week, by the week's Monday. */
  health?: { week: string; health: number }[];
}

/** How long "not useful" hides a kind of tip. */
export const DISMISS_DAYS = 21;
/** The largest goal a shop can set, in paise: ₹1 crore a month. */
export const MAX_GOAL_MINOR = 1_000_000_000;
const KEEP_DAYS = 120;
const KEEP_WEEKS = 8;
const DAY_MS = 86_400_000;

/** The Indian day key of a moment, "2026-11-29". */
export function istDay(at: number | string | Date): string {
  return new Date(new Date(at).getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** The Monday that starts the Indian week of a day key. */
export function weekOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const back = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - back * DAY_MS).toISOString().slice(0, 10);
}

const previousDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);

/** Days in a row ending today, or yesterday when today is not cleared yet. */
export function streakOf(days: readonly string[], today: string): number {
  const set = new Set(days);
  let day = set.has(today) ? today : previousDay(today);
  let run = 0;
  while (set.has(day)) {
    run += 1;
    day = previousDay(day);
  }
  return run;
}

/** The kinds still hidden at `now`. */
export function hiddenKinds(prefs: CoachPrefs | undefined, now: number): string[] {
  return Object.entries(prefs?.dismissed ?? {}).filter(([, until]) => Date.parse(until) > now).map(([kind]) => kind);
}

/**
 * Notes today's state on the prefs: a cleared day when nothing urgent is left,
 * this week's health, and the hour the brief goes at. Returns null when
 * nothing changed, so the account is only written when it must be.
 */
export function notePrefs(prefs: CoachPrefs | undefined, at: { now: number; urgent: number; health: number; postHour: number }): CoachPrefs | null {
  const next: CoachPrefs = { ...(prefs ?? {}) };
  let changed = false;
  const today = istDay(at.now);
  if (at.urgent === 0 && !(next.days ?? []).includes(today)) {
    const cutoff = istDay(at.now - KEEP_DAYS * DAY_MS);
    next.days = [...(next.days ?? []).filter((day) => day >= cutoff), today];
    next.best = Math.max(next.best ?? 0, streakOf(next.days, today));
    changed = true;
  }
  const week = weekOf(today);
  const weeks = next.health ?? [];
  if (!weeks.some((entry) => entry.week === week)) {
    next.health = [...weeks, { week, health: at.health }].slice(-KEEP_WEEKS);
    changed = true;
  }
  if (next.brief && next.briefHour !== at.postHour) {
    next.briefHour = at.postHour;
    changed = true;
  }
  // Hidden kinds whose time is up are let go.
  const dismissed = Object.fromEntries(Object.entries(next.dismissed ?? {}).filter(([, until]) => Date.parse(until) > at.now));
  if (Object.keys(dismissed).length !== Object.keys(next.dismissed ?? {}).length) {
    next.dismissed = dismissed;
    changed = true;
  }
  return changed ? next : null;
}

/** What the panel shows of the prefs. */
export function prefsView(prefs: CoachPrefs | undefined, now: number): CoachPrefsView {
  const today = istDay(now);
  const lastWeek = weekOf(istDay(now - 7 * DAY_MS));
  return {
    goalMinor: prefs?.goalMinor ?? null,
    brief: prefs?.brief === true,
    dismissed: hiddenKinds(prefs, now),
    streak: streakOf(prefs?.days ?? [], today),
    bestStreak: prefs?.best ?? 0,
    healthLastWeek: prefs?.health?.find((entry) => entry.week === lastWeek)?.health ?? null,
  };
}

/** A change the seller asked for, checked. */
export type PrefsChange =
  | { goalMinor: number | null }
  | { brief: boolean }
  | { dismiss: string }
  | { restore: string };

/** Reads a change from a request body; an error string when it makes no sense. */
export function cleanPrefsChange(body: unknown): PrefsChange | string {
  if (!body || typeof body !== 'object') return 'Say what to change.';
  const raw = body as Record<string, unknown>;
  if ('goalMinor' in raw) {
    if (raw.goalMinor === null) return { goalMinor: null };
    const value = Number(raw.goalMinor);
    if (!Number.isInteger(value) || value < 100 || value > MAX_GOAL_MINOR) return 'Set a goal between ₹1 and ₹1 crore.';
    return { goalMinor: value };
  }
  if ('brief' in raw) return typeof raw.brief === 'boolean' ? { brief: raw.brief } : 'Say whether to send the brief.';
  const kind = (key: string) => (typeof raw[key] === 'string' && /^[a-z]{2,24}$/.test(raw[key] as string) ? raw[key] as string : null);
  if ('dismiss' in raw) return kind('dismiss') ? { dismiss: kind('dismiss')! } : 'That is not a kind of tip.';
  if ('restore' in raw) return kind('restore') ? { restore: kind('restore')! } : 'That is not a kind of tip.';
  return 'Say what to change.';
}

/** The prefs with a change applied. */
export function applyPrefsChange(prefs: CoachPrefs | undefined, change: PrefsChange, now: number, postHour: number): CoachPrefs {
  const next: CoachPrefs = { ...(prefs ?? {}) };
  if ('goalMinor' in change) next.goalMinor = change.goalMinor;
  if ('brief' in change) {
    next.brief = change.brief;
    next.briefHour = postHour;
  }
  if ('dismiss' in change) next.dismissed = { ...(next.dismissed ?? {}), [change.dismiss]: new Date(now + DISMISS_DAYS * DAY_MS).toISOString() };
  if ('restore' in change) {
    const { [change.restore]: _gone, ...rest } = next.dismissed ?? {};
    next.dismissed = rest;
  }
  return next;
}
