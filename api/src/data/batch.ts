import type { Listing, Order } from '../../../shared/models.js';
import type { Repository } from './repository.js';

/**
 * Many rows by id as one read, where asking for each by itself sent the
 * database a request apiece. The answers line up with `ids`: null where there
 * is no such row.
 */
export async function listingsAt(repository: Repository, ids: readonly string[]): Promise<(Listing | null)[]> {
  if (ids.length === 0) return [];
  const byId = new Map((await repository.listListingsByIds(ids)).map((listing) => [listing.id, listing]));
  return ids.map((id) => byId.get(id) ?? null);
}

export async function ordersAt(repository: Repository, ids: readonly string[]): Promise<(Order | null)[]> {
  if (ids.length === 0) return [];
  const byId = new Map((await repository.listOrdersByIds(ids)).map((order) => [order.id, order]));
  return ids.map((id) => byId.get(id) ?? null);
}
