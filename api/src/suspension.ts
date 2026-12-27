import type { User } from '../../shared/models.js';
import { changeUser } from './change.js';
import type { getRepository } from './data/index.js';
import { mapLimit } from './data/lot-view.js';
import { stopLiveSales } from './functions/power-sale.js';
import { loadSuspendedIds, saveSuspended } from './moderation.js';

/**
 * What suspending an account closes, and what lifting it opens again.
 *
 * The owner is signed out by `suspended` alone. Their shop is not the owner,
 * though: its items, page, channel and posts have to go out of sight too, or
 * buyers go on paying somebody who cannot answer them. Items use the same hold
 * an unpaid shop's do; everything else reads the short list kept beside the
 * content reports. Nothing is deleted, so lifting puts it all back - except a
 * channel sale still to run or running, which is called off for good: the shop
 * schedules it again once it is back.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Whether this account's items should be out of sight: it owes overdue fees, or it is suspended. */
export const itemsHeld = (owner: Pick<User, 'suspended' | 'feeLock'>): boolean => Boolean(owner.feeLock) || owner.suspended;

/** Puts every item of an account out of sight, or back, as the account now stands. */
export async function holdItems(repository: Repo, owner: Pick<User, 'id' | 'suspended' | 'feeLock'>): Promise<void> {
  const held = itemsHeld(owner);
  const listings = await repository.listListings({ sellerId: owner.id, includeHidden: true, limit: 10_000 });
  const change = listings.filter((listing) => Boolean(listing.feeHold) !== held && (held ? listing.status !== 'archived' : true));
  // Each as it is when saved: a sale at the same moment must not be undone by this.
  await mapLimit(change, 8, (listing) => repository.changeListing(listing.id, owner.id, (current) => ({ ...current, feeHold: held })));
}

/** Suspends an account, or lifts it. Null when there is no such account. */
export async function setSuspended(repository: Repo, id: string, suspended: boolean, by: string): Promise<User | null> {
  const saved = await changeUser(repository, id, (user) => ({ ...user, suspended, updatedAt: new Date().toISOString() }));
  if (!saved) return null;
  await saveSuspended(repository, by, (ids) => (suspended ? [...ids, id] : ids.filter((entry) => entry !== id)));
  if (suspended) await stopLiveSales(repository, id);
  await holdItems(repository, saved);
  return saved;
}

/**
 * Accounts and the list brought back in step, once a day: accounts suspended
 * before their shops were closed with them, and any change that was cut short.
 */
export async function settleSuspensions(repository: Repo): Promise<number> {
  const listed = new Set(await loadSuspendedIds(repository));
  const suspended = (await repository.listAllUsers()).filter((user) => user.suspended);
  const now = new Set(suspended.map((user) => user.id));
  const missed = suspended.filter((user) => !listed.has(user.id));
  const lifted = [...listed].filter((id) => !now.has(id));
  if (missed.length + lifted.length === 0) return 0;
  await saveSuspended(repository, 'system', (ids) => [...ids.filter((id) => !lifted.includes(id)), ...missed.map((user) => user.id)]);
  for (const owner of [...missed, ...(await repository.listUsersByIds(lifted))]) await holdItems(repository, owner);
  return missed.length + lifted.length;
}
