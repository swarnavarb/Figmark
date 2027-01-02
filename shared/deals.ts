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

interface Clocked {
  createdAt: string;
  expiresAt?: string | null;
  dealMinutes?: number | null;
}

/** How long a deal was opened for, in minutes: what "start the timer again" gives it. */
export function dealLength(deal: Clocked): number {
  const span = deal.dealMinutes ?? (deal.expiresAt ? (Date.parse(deal.expiresAt) - Date.parse(deal.createdAt)) / 60_000 : Number.NaN);
  if (!Number.isFinite(span)) return DEAL_DEFAULT_HOURS * 60;
  return Math.round(Math.min(DEAL_MAX_HOURS * 60, Math.max(DEAL_MIN_MINUTES, span)));
}

/**
 * The clock of a deal the shop just edited: always a full one, from now. As
 * long as the shop asked for, or as long as it was first opened for when it
 * asked for nothing new - the end it already had, sent back, is not new.
 */
export function restartedClock(deal: Clocked, asked: string | null | undefined, now = Date.now()): { expiresAt: string; dealMinutes: number } {
  const at = asked ? Date.parse(asked) : Number.NaN;
  const picked = !Number.isNaN(at) && at > now && asked !== deal.expiresAt;
  const expiresAt = dealEndsAt(picked ? asked : new Date(now + dealLength(deal) * 60_000).toISOString(), now);
  return { expiresAt, dealMinutes: Math.round((Date.parse(expiresAt) - now) / 60_000) };
}

/** Said to a buyer whose checkout was opened before the shop edited the deal. */
export const DEAL_EDITED_REFUSAL = 'The shop edited this deal. Open it and start again from the new one.';

/** Whether a checkout was opened on a private deal as it was before the shop edited it. */
export function dealMovedOn(
  listing: { privateFor?: string | null; dealEditedAt?: string | null },
  order: { dealEditedAt?: string | null },
): boolean {
  return Boolean(listing.privateFor) && (listing.dealEditedAt ?? null) !== (order.dealEditedAt ?? null);
}

/** "2 hours", "30 minutes", "1 hour 30 minutes". */
export function dealLengthText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const said = [hours ? `${hours} hour${hours === 1 ? '' : 's'}` : '', rest ? `${rest} minute${rest === 1 ? '' : 's'}` : ''];
  return said.filter(Boolean).join(' ');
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

interface Priced {
  priceMinor: number;
  advanceFlatMinor?: number | null;
  afterDeal?: { at: string; priceMinor: number } | null;
}

/**
 * The amounts on a listing that only make sense beside its price, after the
 * price moved on its own: a booking amount the new price no longer leaves room
 * for keeps the share of the price it was, and a deal's "then" price the new
 * one has overtaken moves up in step, so a deal never ends in a price cut. Ones
 * that still fit are left as the seller set them.
 */
export function inStepWithPrice<T extends Priced>(listing: T, wasMinor: number): T {
  const price = listing.priceMinor;
  const step = (minor: number) => (wasMinor > 0 ? Math.round((minor * price) / wasMinor / 100) * 100 : 0);
  const next = { ...listing };
  const flat = listing.advanceFlatMinor;
  if (flat && flat >= price) {
    const share = step(flat);
    next.advanceFlatMinor = share >= 100 && share < price ? share : null;
  }
  const after = listing.afterDeal;
  if (after && after.priceMinor <= price) {
    const then = Math.min(MAX_PRICE_MINOR, step(after.priceMinor));
    next.afterDeal = then > price ? { ...after, priceMinor: then } : null;
  }
  return next;
}
