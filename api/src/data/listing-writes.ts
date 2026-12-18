import type { Listing } from '../../../shared/models.js';
import type { Repository } from './repository.js';
import { listingNow } from './timed-view.js';

/**
 * Listings this host instance has written lately, kept so that a copy of the
 * catalogue read before the write (see `everyListing`) is read as it now is.
 *
 * The catalogue copy is up to a minute old, and past its minute it is still
 * answered from once while a fresh one is read. Without this, a seller who
 * changed a price from 999 to 899 saw the listing at 899 and its Product DNA
 * at 999, reload or not. Only this instance's writes are known here; pages
 * that must be exact about a few listings read those afresh as well.
 */

/** How long a write is remembered: past the catalogue copy's life and the refresh after it. */
const KEEP_MS = 5 * 60_000;

const written = new Map<string, { at: number; listing: Listing | null }>();

function note(id: string, listing: Listing | null): void {
  const now = Date.now();
  written.set(id, { at: now, listing });
  for (const [key, entry] of written) if (now - entry.at > KEEP_MS) written.delete(key);
}

/**
 * The catalogue as this instance last wrote it: each listing written since
 * `readAt` swapped for what was written (dropped when deleted), and listings
 * made since then added.
 */
export function withRecentWrites(listings: readonly Listing[], readAt: number): Listing[] {
  const fresh = [...written.entries()].filter(([, entry]) => entry.at >= readAt);
  if (fresh.length === 0) return listings as Listing[];
  const byId = new Map(fresh);
  const out: Listing[] = [];
  for (const listing of listings) {
    const entry = byId.get(listing.id);
    if (!entry) out.push(listing);
    else if (entry.listing) out.push(listingNow(entry.listing));
    byId.delete(listing.id);
  }
  for (const [, entry] of byId) if (entry.listing) out.push(listingNow(entry.listing));
  return out;
}

/** For tests. */
export function forgetRecentWrites(): void {
  written.clear();
}

/** The store, with every listing write it makes remembered here. */
export function withListingWrites(base: Repository): Repository {
  const overrides: Partial<Repository> = {
    async createListing(listing) {
      const saved = await base.createListing(listing);
      note(saved.id, saved);
      return saved;
    },
    async updateListing(listing) {
      const saved = await base.updateListing(listing);
      note(saved.id, saved);
      return saved;
    },
    async changeListing(id, sellerId, change) {
      const saved = await base.changeListing(id, sellerId, change);
      if (saved) note(saved.id, saved);
      return saved;
    },
    async deleteListing(sellerId, id) {
      await base.deleteListing(sellerId, id);
      note(id, null);
    },
  };
  return new Proxy(base, {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && prop in overrides) return (overrides as Record<string, unknown>)[prop];
      const value = Reflect.get(target, prop, receiver) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
