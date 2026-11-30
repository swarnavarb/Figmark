import type { Listing } from '../../shared/models.js';
import { dayKey, viewsBetween } from '../../shared/seller-data.js';
import type { Repository } from './data/repository.js';

/**
 * Shops like yours: how shops that mostly sell the same kind of thing are
 * doing, as middle values only.
 *
 * Anonymous by construction. Only medians are kept, only for categories with
 * at least `MIN_SHOPS` shops behind them, and never a shop's name, id or own
 * figure - so nobody can read one shop out of them. Worked out from public
 * listings once a day and kept as one site document.
 */

export const BENCH_ID = 'coach-bench';
/** Fewest shops in a category before its medians are shown. */
export const MIN_SHOPS = 5;
const STALE_MS = 24 * 3_600_000;
const DAY_MS = 86_400_000;

export interface BenchRow {
  shops: number;
  onSale: number;
  viewsPerItem: number;
  savesPerItem: number;
  followers: number;
}

interface BenchTable { at: string; categories: Record<string, BenchRow> }

/** One shop's own figures, worked out the same way the medians are. */
export interface BenchShop { category: string; onSale: number; viewsPerItem: number; savesPerItem: number; followers: number }

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
};

/** A shop's main category and figures, from its public listings. */
export function shopFigures(listings: readonly Listing[], followers: number, now = Date.now()): BenchShop | null {
  if (listings.length === 0) return null;
  const counts = new Map<string, number>();
  for (const listing of listings) counts.set(listing.category, (counts.get(listing.category) ?? 0) + 1);
  const category = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  const from = dayKey(now - 29 * DAY_MS);
  const to = dayKey(now);
  const views = listings.reduce((sum, listing) => sum + viewsBetween(listing.viewLog, from, to), 0);
  const saves = listings.reduce((sum, listing) => sum + listing.likeCount, 0);
  return {
    category, onSale: listings.length, followers,
    viewsPerItem: Math.round(views / listings.length),
    savesPerItem: Math.round((saves / listings.length) * 10) / 10,
  };
}

async function buildTable(repository: Repository, now: number): Promise<BenchTable> {
  const listings = await repository.listListings({ limit: 20_000 });
  const bySeller = new Map<string, Listing[]>();
  for (const listing of listings) {
    if (listing.status !== 'active' || listing.privateFor || listing.unlisted) continue;
    bySeller.set(listing.sellerId, [...(bySeller.get(listing.sellerId) ?? []), listing]);
  }
  const owners = await repository.listUsersByIds([...bySeller.keys()]);
  const followersOf = new Map(owners.map((user) => [user.id, user.sellerProfile?.followerCount ?? 0]));
  const grouped = new Map<string, BenchShop[]>();
  for (const [sellerId, rows] of bySeller) {
    const figures = shopFigures(rows, followersOf.get(sellerId) ?? 0, now);
    if (figures) grouped.set(figures.category, [...(grouped.get(figures.category) ?? []), figures]);
  }
  const categories: Record<string, BenchRow> = {};
  for (const [category, shops] of grouped) {
    if (shops.length < MIN_SHOPS) continue;
    categories[category] = {
      shops: shops.length,
      onSale: median(shops.map((shop) => shop.onSale)),
      viewsPerItem: median(shops.map((shop) => shop.viewsPerItem)),
      savesPerItem: median(shops.map((shop) => Math.round(shop.savesPerItem * 10))) / 10,
      followers: median(shops.map((shop) => shop.followers)),
    };
  }
  return { at: new Date(now).toISOString(), categories };
}

/** The medians table, worked out again when it is a day old. */
async function table(repository: Repository, now: number): Promise<BenchTable> {
  const saved = await repository.getSiteContent(BENCH_ID).catch(() => null);
  const data = saved?.data as BenchTable | undefined;
  if (data && now - Date.parse(data.at) < STALE_MS) return data;
  const fresh = await buildTable(repository, now);
  const at = new Date(now).toISOString();
  await repository.saveSiteContent({ id: BENCH_ID, data: fresh, updatedBy: null, createdAt: saved?.createdAt ?? at, updatedAt: at })
    .catch(() => undefined);
  return fresh;
}

/** The shop's own figures beside the medians of shops like it, or why there is nothing to compare. */
export async function shopBench(repository: Repository, storeId: string, followers: number, now = Date.now()) {
  const own = await repository.listListings({ sellerId: storeId, limit: 2_000 });
  const mine = shopFigures(own.filter((listing) => listing.status === 'active' && !listing.privateFor && !listing.unlisted), followers, now);
  if (!mine) return { you: null, shops: null, reason: 'List a few items first. Then you can compare with similar shops.' } as const;
  const row = (await table(repository, now)).categories[mine.category] ?? null;
  if (!row) return { you: mine, shops: null, reason: `Not enough shops sell mostly ${mine.category} yet to compare fairly.` } as const;
  return { you: mine, shops: row, reason: null } as const;
}
