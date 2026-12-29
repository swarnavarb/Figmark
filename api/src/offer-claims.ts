import { limitedOffers } from '../../shared/offers.js';
import type { Listing, Order } from '../../shared/models.js';
import { isStopped } from '../../shared/orders.js';
import { inRound } from '../../shared/preorder.js';
import { priceKept } from '../../shared/stock-holds.js';
import type { getRepository } from './data/index.js';

/**
 * Offers and rewards only so many orders may have: the first N of an item's
 * early birds, a buyer's one first order with a shop, a loyalty reward earned
 * once.
 *
 * Counting the orders already placed settles all of them - except between two
 * orders placed at the same moment, which each count before the other is
 * there to be counted. So whoever takes one writes it down first, in one
 * document and one checked write: of two at once, the second sees the first.
 *
 * A row matters only until its order can be counted like any other, so rows
 * go as soon as they are not needed and the document goes by itself after.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

interface ClaimRow { key: string; orderId: string; at: string }

const PREFIX = 'offer-claims-';
/** Long enough for an order to be placed, or a checkout set aside, after its row is written. */
const PLACING_MS = 60_000;
/** Long enough for a placed order to be found by every search for it. */
const COUNTED_MS = 10 * 60_000;
const KEEP_SECONDS = 24 * 3600;

const itemDoc = (listing: Pick<Listing, 'id'>) => `${PREFIX}item:${listing.id}`;
const buyerDoc = (order: Pick<Order, 'sellerId' | 'buyerId'>) => `${PREFIX}buyer:${order.sellerId}:${order.buyerId}`;
const FIRST_ORDER = 'first_order';

const rowsOf = (data: unknown): ClaimRow[] => {
  const rows = (data as { rows?: ClaimRow[] } | undefined)?.rows;
  return Array.isArray(rows) ? rows : [];
};

/** Orders of this item already placed, in the pre-order run now open. */
export async function placedOnItem(repository: Repo, listing: Listing, except: string): Promise<Order[]> {
  return (await repository.listOrdersForListing(listing.id)).filter((other) => other.id !== except && other.placedAt !== null
    && !isStopped(other.status) && inRound(listing.preOrder, other.placedAt ?? other.createdAt));
}

/** Checkouts of this item with an early-bird price their buyer has been told to send: each holds one of the spots. */
export async function heldOnItem(repository: Repo, listing: Listing, except: string): Promise<string[]> {
  const rows = rowsOf((await repository.getSiteContent(itemDoc(listing)))?.data).filter((row) => row.orderId !== except);
  const orders = await Promise.all([...new Set(rows.map((row) => row.orderId))].map((id) => repository.getOrder(id)));
  return orders.filter((order): order is Order => Boolean(order && order.placedAt === null && priceKept(order))).map((order) => order.id);
}

/** Whether another order of this buyer's came first with the shop: placed, or being paid for at the first-order price. */
export const cameFirst = (other: Order): boolean => !isStopped(other.status) && (other.placedAt !== null || (priceKept(other)
  && (other.offerRules ?? []).some((offer) => offer.kind === 'first_order' && (other.lockedOfferIds ?? []).includes(offer.id))));

/**
 * Takes `wanted` for this order in one document, each key up to its limit, and
 * says which had none left. `counted` is the orders already known to have
 * taken each key.
 */
async function take(
  repository: Repo, id: string, order: Order, wanted: readonly { key: string; limit: number; counted: ReadonlySet<string> }[], sure: boolean,
): Promise<Set<string>> {
  const now = Date.now();
  // Rows whose order never came to anything, or is counted like any other by now.
  const before = rowsOf((await repository.getSiteContent(id))?.data);
  const over = new Set<string>();
  const others = [...new Set(before.map((row) => row.orderId))].filter((other) => other !== order.id);
  await Promise.all(others.map(async (other) => {
    const found = await repository.getOrder(other);
    const written = Math.max(...before.filter((row) => row.orderId === other).map((row) => Date.parse(row.at)));
    const needed = found && !isStopped(found.status) && (found.placedAt !== null
      ? Date.parse(found.placedAt ?? found.createdAt) > now - COUNTED_MS
      : priceKept(found) || written > now - PLACING_MS);
    if (!needed) over.add(other);
  }));
  let none = new Set<string>();
  await repository.mutateSiteContent(id, (current) => {
    none = new Set();
    const at = new Date().toISOString();
    const rows = rowsOf(current?.data).filter((row) => !over.has(row.orderId) && !(row.orderId === order.id && wanted.some((want) => want.key === row.key)));
    for (const { key, limit, counted } of wanted) {
      const taken = new Set([...counted, ...rows.filter((row) => row.key === key).map((row) => row.orderId)]);
      taken.delete(order.id);
      if (!sure && taken.size >= limit) none.add(key);
      else rows.push({ key, orderId: order.id, at });
    }
    return { id, data: { rows }, updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at, ttl: KEEP_SECONDS };
  });
  return none;
}

/**
 * Takes the limited offers and rewards on this checkout for it, as it is
 * placed or set aside to be paid for. What it says was already gone comes
 * back; the caller prices the checkout again without them.
 *
 * A checkout whose buyer has been told what to send keeps what it was told.
 */
export async function claimLimited(
  repository: Repo, order: Order, listing: Listing, kept: boolean,
): Promise<{ offers: Set<string>; rewards: Set<string> }> {
  const rules = kept ? order.offerRules ?? [] : listing.offers ?? [];
  const locked = rules.filter((offer) => (order.lockedOfferIds ?? []).includes(offer.id));
  const early = limitedOffers(locked);
  const firsts = locked.filter((offer) => offer.kind === 'first_order');
  const rewards = [...new Set((order.loyaltyApplied ?? []).map((row) => row.rewardId))];
  const gone = { offers: new Set<string>(), rewards: new Set<string>() };

  if (firsts.length || rewards.length) {
    const theirs = (await repository.listOrdersForBuyer(order.buyerId))
      .filter((other) => other.sellerId === order.sellerId && other.id !== order.id && other.placedAt !== null && !isStopped(other.status));
    const none = await take(repository, buyerDoc(order), order, [
      ...(firsts.length ? [{ key: FIRST_ORDER, limit: 1, counted: new Set(theirs.map((other) => other.id)) }] : []),
      ...rewards.map((reward) => ({
        key: `reward:${reward}`, limit: 1,
        counted: new Set(theirs.filter((other) => (other.loyaltyApplied ?? []).some((row) => row.rewardId === reward)).map((other) => other.id)),
      })),
    ], kept);
    if (none.has(FIRST_ORDER)) for (const offer of firsts) gone.offers.add(offer.id);
    for (const reward of rewards) if (none.has(`reward:${reward}`)) gone.rewards.add(reward);
  }
  if (early.length) {
    // Every order of the item counts towards its early birds, whatever it was priced at.
    const counted = new Set((await placedOnItem(repository, listing, order.id)).map((other) => other.id));
    const none = await take(repository, itemDoc(listing), order,
      early.map((offer) => ({ key: `early:${offer.id}`, limit: offer.limit!, counted })), kept);
    for (const offer of early) if (none.has(`early:${offer.id}`)) gone.offers.add(offer.id);
  }
  return gone;
}

/** Gives back what `claimLimited` took, for a checkout that was not placed or set aside after all. Never the reason a request fails. */
export async function unclaimLimited(repository: Repo, order: Order, listing: Listing): Promise<void> {
  const drop = async (id: string) => {
    if (!rowsOf((await repository.getSiteContent(id))?.data).some((row) => row.orderId === order.id)) return;
    await repository.mutateSiteContent(id, (current) => {
      const at = new Date().toISOString();
      return {
        id, data: { rows: rowsOf(current?.data).filter((row) => row.orderId !== order.id) },
        updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at, ttl: KEEP_SECONDS,
      };
    });
  };
  // Left behind, a row stops counting by itself a minute later.
  await Promise.all([drop(itemDoc(listing)), drop(buyerDoc(order))]).catch(() => undefined);
}
