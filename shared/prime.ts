/**
 * Prime: the shop coach, earned with followers rather than bought.
 *
 * Every 20 followers a shop reaches opens the coach for 15 days; reaching
 * 100 opens it for good. A milestone counts once: a shop that drops to 39
 * and climbs back to 40 does not earn 40 twice. Only followers open it:
 * Pro does not, and the coach's AI chat inside it is Pro on top.
 */

export const PRIME_STEP = 20;
export const PRIME_DAYS = 15;
export const PRIME_FOREVER = 100;

const DAY = 86_400_000;

/** Kept on the shop's profile. */
export interface PrimeState {
  /** When the current window closes; null when none was ever opened. */
  until: string | null;
  /** The highest follower milestone already paid for (20, 40, 60, 80). */
  reached: number;
  /** When the shop passed 100 followers: open for good from then on. */
  foreverAt?: string | null;
}

export interface PrimeStatus {
  open: boolean;
  /** Why it is open: unlocked forever, a follower window, or an operator's own shop. */
  via: 'forever' | 'followers' | 'admin' | null;
  until: string | null;
  daysLeft: number;
  followers: number;
  /** The next follower count that opens more days, or 100; null once open for good. */
  next: number | null;
}

/**
 * The state after the shop reaches `followers`: each new milestone adds 15
 * days onto what is left. `changed` says whether anything is worth saving,
 * and `unlocked` what to tell the shop.
 */
export function primeAfter(
  prime: PrimeState | null | undefined, followers: number, now = Date.now(),
): { prime: PrimeState; changed: boolean; unlocked: 'days' | 'forever' | null } {
  const was: PrimeState = prime ?? { until: null, reached: 0, foreverAt: null };
  if (was.foreverAt) return { prime: was, changed: false, unlocked: null };
  if (followers >= PRIME_FOREVER) {
    return { prime: { ...was, reached: PRIME_FOREVER, foreverAt: new Date(now).toISOString() }, changed: true, unlocked: 'forever' };
  }
  const milestone = Math.floor(Math.max(0, followers) / PRIME_STEP) * PRIME_STEP;
  if (milestone <= was.reached) return { prime: was, changed: false, unlocked: null };
  // One window per milestone crossed; a shop that jumps several at once
  // (one already past them when Prime began) is given one window, not a pile.
  const steps = was.reached === 0 && milestone > PRIME_STEP ? 1 : (milestone - was.reached) / PRIME_STEP;
  const from = Math.max(now, was.until ? Date.parse(was.until) : 0);
  const until = new Date(from + steps * PRIME_DAYS * DAY).toISOString();
  return { prime: { ...was, until, reached: milestone }, changed: true, unlocked: 'days' };
}

/** The coach for a shop run by a Figmark operator: open as an exception, not earned. */
export function primeForAdmin(followers: number): PrimeStatus {
  return { open: true, via: 'admin', until: null, daysLeft: 0, followers, next: null };
}

export function primeStatus(prime: PrimeState | null | undefined, followers: number, now = Date.now()): PrimeStatus {
  const forever = Boolean(prime?.foreverAt) || followers >= PRIME_FOREVER;
  const until = prime?.until ?? null;
  const windowOpen = Boolean(until && Date.parse(until) > now);
  const daysLeft = windowOpen ? Math.max(1, Math.ceil((Date.parse(until!) - now) / DAY)) : 0;
  const via = forever ? 'forever' : windowOpen ? 'followers' : null;
  const reached = Math.max(prime?.reached ?? 0, Math.floor(followers / PRIME_STEP) * PRIME_STEP);
  return {
    open: via !== null,
    via,
    until: windowOpen ? until : null,
    daysLeft,
    followers,
    next: forever ? null : Math.min(PRIME_FOREVER, reached + PRIME_STEP),
  };
}
