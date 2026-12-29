import { dnaDocId, type ProductDna } from '../../../shared/dna.js';
import type { Order, StoreReview } from '../../../shared/models.js';
import { accessFor } from '../../../shared/stores.js';
import type { getRepository } from '../data/index.js';
import { dnaIndex, getDna, saveDna } from '../dna.js';
import { moderation } from '../moderation.js';
import { everyListing } from './catalog-routes.js';

/**
 * What people say about a product, and the stars that come of it.
 *
 * The stars are kept on the product too, for every card that shows them, so
 * anything that changes which reviews count - one written, one taken down or
 * put back, two products folded together - works them out again (`rescoreDna`).
 * A review by somebody who sells the product is shown as that and does not
 * count, unless they bought theirs here from another shop.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Orders that mean somebody bought it: placed and not called off. */
export const BOUGHT = new Set<Order['status']>(['confirmed', 'in_fulfilment', 'shipped', 'delivered']);

/** All the reviews left on a DNA and on any DNA folded into it, one per person, newest kept. */
async function reviewsOf(repository: Repo, dna: ProductDna): Promise<StoreReview[]> {
  const index = await dnaIndex(repository);
  const ids = [dna.id, ...[...index.byId.values()].filter((other) => other.mergedInto === dna.id).map((other) => other.id)];
  const [moderated, ...lists] = await Promise.all([
    moderation(repository), ...ids.map((id) => repository.listStoreReviews(dnaDocId(id))),
  ]);
  const byAuthor = new Map<string, StoreReview>();
  for (const review of lists.flat()) {
    if (moderated.isRemoved('store_review', review.id)) continue;
    const kept = byAuthor.get(review.authorId);
    if (!kept || kept.updatedAt < review.updatedAt) byAuthor.set(review.authorId, review);
  }
  return [...byAuthor.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The listings on a product, and the accounts that listed them. */
async function sellersOf(repository: Repo, dna: ProductDna): Promise<{ listingIds: Set<string>; sellers: Set<string> }> {
  const listingIds = new Set(dna.links.filter((link) => link.kind === 'listing').map((link) => link.id));
  const sellers = new Set((await everyListing(repository)).filter((listing) => listingIds.has(listing.id)).map((listing) => listing.sellerId));
  return { listingIds, sellers };
}

const boughtIt = async (repository: Repo, userId: string, listingIds: ReadonlySet<string>): Promise<boolean> =>
  (await repository.listOrdersForBuyer(userId)).some((order) => listingIds.has(order.listingId) && BOUGHT.has(order.status));

/** Whether they sell this product, themselves or on a shop's crew, and did not buy one here first. */
export async function sellsIt(repository: Repo, dna: ProductDna, userId: string): Promise<boolean> {
  const { listingIds, sellers } = await sellersOf(repository, dna);
  if (sellers.size === 0) return false;
  const sells = sellers.has(userId)
    || (await repository.listUsersByIds([...sellers])).some((shop) => accessFor(shop, userId) !== null);
  return sells && !(await boughtIt(repository, userId, listingIds));
}

export interface ProductReviews {
  /** Every review, newest first. */
  all: StoreReview[];
  /** Whoever wrote one and sells the product: shown, not counted. */
  sellers: Set<string>;
  score: { total: number; count: number };
}

export async function productReviews(repository: Repo, dna: ProductDna): Promise<ProductReviews> {
  const all = await reviewsOf(repository, dna);
  if (all.length === 0) return { all, sellers: new Set(), score: { total: 0, count: 0 } };
  const { listingIds, sellers } = await sellersOf(repository, dna);
  const writers = all.map((review) => review.authorId).filter((id) => sellers.has(id));
  const selling = new Set((await Promise.all(writers.map(async (id) => (await boughtIt(repository, id, listingIds) ? [] : [id])))).flat());
  const counted = all.filter((review) => !selling.has(review.authorId));
  return { all, sellers: selling, score: { total: counted.reduce((sum, review) => sum + review.rating, 0), count: counted.length } };
}

/** Puts the stars on a product's cards right, when they are not already. */
export async function keepScore(repository: Repo, dna: ProductDna, score: ProductReviews['score']): Promise<void> {
  const same = (was: ProductDna['score']) => (was?.total ?? 0) === score.total && (was?.count ?? 0) === score.count;
  if (same(dna.score)) return;
  await saveDna(repository, dna.id, (current) => (current && !same(current.score) ? { ...current, score } : null));
}

/** Works a product's stars out again from the reviews that count now. `id` may be a product folded into another. */
export async function rescoreDna(repository: Repo, id: string): Promise<void> {
  const dna = await getDna(repository, id);
  if (dna) await keepScore(repository, dna, (await productReviews(repository, dna)).score);
}
