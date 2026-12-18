import { MAX_PRICE_MINOR, PRICE_RANGE_MESSAGE } from './catalog.js';

/**
 * Private deals are short. A price made for one buyer in a chat is an answer
 * to that conversation, not a standing offer - so every deal has a clock,
 * two hours unless the shop says otherwise, and never more than a day.
 */
export const DEAL_DEFAULT_HOURS = 2;
export const DEAL_MAX_HOURS = 24;
/** The shortest clock worth setting: long enough to get to checkout. */
export const DEAL_MIN_MINUTES = 15;
/** What the deal form offers, in hours. */
export const DEAL_HOUR_CHOICES = [0.5, 1, 2, 4, 6, 12, 24] as const;

/**
 * When a deal made now ends: what was asked for, held between a quarter of an
 * hour and a day, or the default when nothing sensible was asked.
 */
export function dealEndsAt(asked: string | null | undefined, now = Date.now()): string {
  const at = asked ? Date.parse(asked) : Number.NaN;
  const end = Number.isNaN(at) ? now + DEAL_DEFAULT_HOURS * 3_600_000 : at;
  const clamped = Math.min(now + DEAL_MAX_HOURS * 3_600_000, Math.max(now + DEAL_MIN_MINUTES * 60_000, end));
  return new Date(clamped).toISOString();
}

/** Where a deal, or an item talked about in a chat, stands right now. */
export type DealState = 'live' | 'bought' | 'expired' | 'gone';

/* ── A limited time deal that ends in a price rise ─────────────────────── */

/** The longest a deal price can run before the item goes back to its full price. */
export const AFTER_DEAL_MAX_DAYS = 365;

interface Settleable {
  priceMinor: number;
  createdAt: string;
  afterDeal?: { at: string; priceMinor: number } | null;
  priceHistory?: { priceMinor: number; at: string }[];
}

/**
 * The item as it stands now: once a deal's end has passed, at its full price
 * with the deal gone. Read from the clock like expiry is, so a buyer is never
 * charged the deal price after it ended because a job had not run.
 */
export function settleDeal<T extends Settleable>(listing: T, now = Date.now()): T {
  const after = listing.afterDeal;
  if (!after || Date.parse(after.at) > now) return listing;
  const history = listing.priceHistory?.length ? listing.priceHistory : [{ priceMinor: listing.priceMinor, at: listing.createdAt }];
  return {
    ...listing,
    priceMinor: after.priceMinor,
    afterDeal: null,
    priceHistory: [...history, { priceMinor: after.priceMinor, at: after.at }].slice(-20),
  };
}

/** Why this after-deal price cannot be saved, or null when it can. */
export function afterDealProblem(after: { at?: unknown; priceMinor?: unknown }, dealPriceMinor: number, now = Date.now()): string | null {
  const at = typeof after.at === 'string' ? Date.parse(after.at) : Number.NaN;
  if (Number.isNaN(at) || at <= now) return 'Pick when the deal ends, in the future.';
  if (at - now > AFTER_DEAL_MAX_DAYS * 86_400_000) return `A deal can run for at most ${AFTER_DEAL_MAX_DAYS} days.`;
  const price = Number(after.priceMinor);
  if (!Number.isInteger(price) || price <= dealPriceMinor) return 'The price after the deal has to be higher than the deal price.';
  if (price > MAX_PRICE_MINOR) return PRICE_RANGE_MESSAGE;
  return null;
}
