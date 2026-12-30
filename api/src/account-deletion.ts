import { currentRound, isClosed } from '../../shared/disputes.js';
import { storeKey, type CustomQuote, type ServiceRequest } from '../../shared/service-work.js';
import { STORE_KINDS, storeOf } from '../../shared/service-stores.js';
import { accountHolds, jobIsOpen, requestIsOpen } from './account-holds.js';
import { getRepository } from './data/index.js';
import { giveUpWhatIsOwed, leaveWaitlists } from './given-up.js';
import { eraseHabits } from './habits.js';
import { forgetName } from './public-name.js';
import { eraseWarningsSent } from './ops-inbox.js';
import { StaleWriteError, inBatches } from './data/concurrency.js';
import { notify } from './functions/notify.js';
import { consoleLink, crewIds, customerLink, refOf, settlePiece } from './functions/service-work-routes.js';
import { stopLiveSales } from './functions/power-sale.js';
import { releaseListingPhotos, releasePostPhotos } from './storage/release.js';

/*
 * Erasing an account, shared by the operations console and the account's own
 * "Delete my account": the same blockers and the same erasure either way.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * What stands between this account and deletion.
 *
 * `blockers` is money held, open disputes, and what the account still owes
 * others: none of it can be left behind. `givesUp` is what others owe the
 * account, which only its owner may choose to lose.
 *
 * Checked before the button is offered and again before it acts, because the
 * state can change between the two and the second check is the one that
 * matters.
 */
export async function deletionBlockers(id: string, repository: Repo): Promise<{ blockers: string[]; givesUp: string[] }> {
  const [purchases, sales, asParty, asManager] = await Promise.all([
    repository.listOrdersForBuyer(id),
    repository.listOrdersForSeller(id),
    repository.listDisputesForParty(id),
    repository.listDisputesForManager(id),
  ]);

  const blockers: string[] = [];
  const live = [...purchases, ...sales].filter(
    (order) => order.hold.state === 'held' || order.hold.state === 'disputed',
  );
  if (live.length > 0) {
    blockers.push(live.length === 1
      ? 'One order still holds money. Settle or release it before deleting the account.'
      : `${live.length} orders still hold money. Settle or release them before deleting the account.`);
  }
  const open = [...asParty, ...asManager.filter((dispute) => currentRound(dispute)?.managerId === id)]
    .filter((dispute) => !isClosed(dispute));
  if (open.length > 0) {
    const count = new Set(open.map((dispute) => dispute.id)).size;
    blockers.push(count === 1
      ? 'One dispute this account is part of or deciding is still open. It has to close first.'
      : `${count} disputes this account is part of or deciding are still open. They have to close first.`);
  }
  const { owes, owed } = await accountHolds(repository, id);
  return { blockers: [...blockers, ...owes], givesUp: owed };
}

/**
 * Closes the studio and forwarding work nobody has paid for: what the account
 * asked for, and what was asked of it. The other side is told, rather than
 * left waiting on somebody who has gone.
 */
async function closeOpenWork(id: string, repository: Repo): Promise<void> {
  const owner = await repository.getUserById(id);
  if (!owner) return;
  const now = new Date().toISOString();
  const kinds = STORE_KINDS.filter((kind) => storeOf(owner, kind));
  const [asked, quotes, bought, forMe, ...books] = await Promise.all([
    repository.listServiceRequestsBy(id),
    repository.listServiceQuotesFor(id),
    repository.listOrdersForBuyer(id),
    repository.listOrdersCommissionedFrom(id),
    ...kinds.map((kind) => repository.listServiceWork<ServiceRequest>(storeKey(kind, id), 'request')),
  ]);
  const ofMine = await Promise.all(kinds.map((kind) => repository.listServiceWork<CustomQuote>(storeKey(kind, id), 'quote')));

  await inBatches([...asked, ...books.flat()].filter(requestIsOpen), 10, async (request) => {
    const mine = request.ownerId !== id;
    const status = mine ? 'cancelled' as const : 'declined' as const;
    const note = mine ? 'The customer closed their account.' : 'The store closed its account.';
    try {
      await repository.saveServiceWork<ServiceRequest>({
        ...request, status, updatedAt: now,
        history: [...request.history, { at: now, by: 'system', byName: mine ? request.customerName : request.storeName, note, status }].slice(-80),
      });
    } catch (err) {
      // Somebody moved it at that moment: it is theirs now, as it stands.
      if (err instanceof StaleWriteError) return;
      throw err;
    }
    if (mine && request.work === 'piece') await settlePiece(repository, request.ownerId, request, 'release');
    const store = mine ? await repository.getUserById(request.ownerId) : null;
    const audience = mine ? (store ? crewIds(store, request.kind) : []) : request.customerId ? [request.customerId] : [];
    await notify(repository, audience, {
      kind: 'service_store',
      title: mine ? `${request.customerName} closed their account` : `${request.storeName} closed its account`,
      body: `${refOf(request)}: nothing was paid, so it is closed.`,
      link: mine ? consoleLink(request) : customerLink(request),
    });
  });
  await inBatches([...quotes, ...ofMine.flat()], 10, (quote) => repository.deleteServiceWork(quote.storeId, quote.id));
  await inBatches([...bought, ...forMe].filter((order) => order.artistJob && jobIsOpen(order.artistJob)), 10, async (order) => {
    const job = order.artistJob!;
    const mine = order.buyerId === id;
    const status = mine ? 'cancelled' as const : 'declined' as const;
    const note = mine ? 'The buyer closed their account.' : 'The artist closed their account.';
    await repository.updateOrder({
      ...order, updatedAt: now,
      artistJob: { ...job, status, updatedAt: now, history: [...job.history, { at: now, by: 'system', status, note }] },
    }).catch((err: unknown) => { if (!(err instanceof StaleWriteError)) throw err; });
    const artist = mine ? await repository.getUserById(job.artistId) : null;
    await notify(repository, mine ? (artist ? crewIds(artist, 'artist') : []) : [order.buyerId], {
      kind: 'commission', title: `${job.offeringName} is off`, body: `${note} Nothing was paid for it.`,
      link: mine ? `/services/store/artist/${job.artistId}` : `/order/${encodeURIComponent(order.id)}`,
    });
  });
}

/**
 * Deletes the account and what it made. Orders deliberately stay: they are
 * the counterparty's record too, and erasing one side of a completed
 * transaction takes the other side's history with it. Its comments and reviews
 * on other people's pages stay without its name. Call only once
 * `deletionBlockers` finds none.
 */
export async function eraseAccount(id: string, repository: Repo): Promise<{ user: string; listings: number; lots: number; posts: number }> {
  await closeOpenWork(id, repository);
  // What was owed to it is given up, its places in line go to the next person, and a sale it had running stops.
  await giveUpWhatIsOwed(repository, id, await repository.getUserById(id));
  await leaveWaitlists(repository, id);
  await stopLiveSales(repository, id);
  const [listings, lots, posts] = await Promise.all([
    repository.listListings({ sellerId: id, includeHidden: true }),
    repository.listLots({ sellerId: id }),
    repository.listPostsByAuthor(id),
  ]);
  await inBatches(listings, 10, (listing) => repository.deleteListing(id, listing.id));
  await inBatches(lots, 10, (lot) => repository.deleteLot(id, lot.id));
  await inBatches(posts, 10, (post) => repository.deletePost(post.channelId, post.id));
  await releasePostPhotos(posts, repository);
  await releaseListingPhotos(listings, repository);
  // Before the account goes, so a deletion cut short here still finds it when it is tried again.
  await forgetName(repository, id, new Set(posts.map((post) => post.id)));
  await eraseHabits(repository, id).catch(() => undefined);
  await eraseWarningsSent(repository, id).catch(() => undefined);
  await repository.deleteUser(id);
  return { user: id, listings: listings.length, lots: lots.length, posts: posts.length };
}
