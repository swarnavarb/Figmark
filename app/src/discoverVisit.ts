/**
 * Discover as it was left, so coming back draws it at once.
 *
 * Kept apart from the page: pageLoaders.ts asks whether there is one before
 * reading Discover ahead, and must not pull the page's own code in to do so.
 * In memory only, and only for a while - an old stream is news to nobody.
 */
const KEEP_MS = 10 * 60_000;

interface Visit {
  /** Whose Discover it is: an account id, or null for a guest. */
  who: string | null;
  /** When its posts were read. */
  at: number;
  state: unknown;
}

let left: Visit | null = null;

export function keepVisit(who: string | null, at: number, state: unknown): void {
  left = { who, at, state };
}

export function hasVisit(): boolean {
  return left !== null && Date.now() - left.at < KEEP_MS;
}

export function lastVisit<T>(who: string | null): { at: number; state: T } | null {
  return left && hasVisit() && left.who === who ? { at: left.at, state: left.state as T } : null;
}
