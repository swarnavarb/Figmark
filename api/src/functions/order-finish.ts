import { randomUUID } from 'node:crypto';
import { threadIdFor } from '../../../shared/handles.js';
import type { Message, Order, User } from '../../../shared/models.js';
import { countsAsSale } from '../../../shared/orders.js';
import { stockBack } from '../../../shared/stock-moves.js';
import { noteSellerCancel } from '../cancel-watch.js';
import type { getRepository } from '../data/index.js';
import { everyStep, seeThrough } from '../jobs.js';
import { logWarn } from '../log.js';
import { repriceBasket } from '../offers.js';
import { keptVoice, orderVoice } from '../voices.js';
import { notify, type NoticeDraft } from './notify.js';
import { giveCreditBack } from './placement.js';
import { tellRestocked } from './stock-alert-routes.js';

/**
 * Calling an order off, and everything that sets off.
 *
 * The order says it is over in one write, and the rest is in other documents:
 * its stock on the item, its credit in the buyer's wallet, what the rest of
 * their basket costs, and the buyer hearing about it. Cut short between any
 * two of those, the shop could not press Cancel again - it is cancelled - so
 * what was left would never be done. It is written down first instead, and the
 * clock finishes whatever this request does not (see `seeThrough`).
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Somebody to tell, in words already chosen: whoever finishes it was not there. */
export interface EndNotice { to: string[]; draft: Pick<NoticeDraft, 'kind' | 'title' | 'body' | 'link'> }

export interface EndedJob {
  orderId: string;
  /** This calling-off and no other: the order carries it. */
  endId: string;
  at: string;
  actorId: string;
  /** Whether its units go back on the shelf. Null: its item's numbers stand, as when a pre-order closes on everybody in it. */
  restock: boolean | null;
  /** Turned down rather than cancelled: money the shop was keeping for the buyer goes back to being kept. */
  keptCredit: boolean;
  notices: EndNotice[];
  /** From the shop, in its chat with the buyer. */
  message?: string;
}

/** Saves an order that was just called off, with what follows from it. `end.at` is when. */
export async function endOrder(repository: Repo, order: Order, end: Omit<EndedJob, 'orderId' | 'endId'>): Promise<void> {
  const job: EndedJob = { ...end, orderId: order.id, endId: randomUUID() };
  order.endId = job.endId;
  await seeThrough(repository, 'order-ended', job, () => repository.updateOrder(order), () => afterEnding(repository, order, job));
}

/** The clock's half of `endOrder`. */
export async function finishEnding(repository: Repo, job: EndedJob): Promise<void> {
  const order = await repository.getOrder(job.orderId);
  // Never saved: this calling-off did not happen.
  if (order?.endId === job.endId) await afterEnding(repository, order, job, true);
}

/** Each step looks before it does anything, so all of it may run again. */
async function afterEnding(repository: Repo, order: Order, job: EndedJob, again = false): Promise<void> {
  await everyStep([
    () => giveCreditBack(repository, order, job.at, job.keptCredit ? job.actorId : null),
    async () => { if (job.restock !== null) await restock(repository, order, job.at, job.restock); },
    async () => { if (order.sellerCancelledAt) await noteSellerCancel(repository, order.sellerId); },
    // The rest of this buyer's basket loses whatever this item was earning it.
    async () => { if (job.restock !== null) await repriceBasket(repository, order.sellerId, order.buyerId, 'cancelled', { actorId: job.actorId }); },
    ...job.notices.map(({ to, draft }, at) => () => notify(repository, to, draft, { key: `end:${job.endId}:${at}`, once: again })),
    async () => {
      if (!job.message) return;
      const [seller, buyer] = await Promise.all([repository.getUserById(order.sellerId), repository.getUserById(order.buyerId)]);
      if (seller && buyer) await systemMessage(repository, seller, buyer, job.message, order.sellerId, `msg_end_${job.endId}`);
    },
  ]);
}

/**
 * Puts back what a called-off order took from its item: its units, when they
 * go back on sale, its place in a pre-order, and its part of "N sold". Worked
 * out from the item as it is written, so orders of one item cancelled at the
 * same moment each put back their own, and once each.
 */
async function restock(repository: Repo, order: Order, now: string, units: boolean): Promise<void> {
  const listing = await repository.getListing(order.listingId);
  if (listing) {
    let before = listing;
    const back = await repository.changeListing(listing.id, listing.sellerId, (current) => {
      before = structuredClone(current);
      return stockBack(current, order, now, units);
    });
    // Units handed back can put a sold-out item on sale again: whoever asked hears.
    if (back) await tellRestocked(repository, before, back);
  }
  const counted = countsAsSale(order);
  if (order.soldCounted === counted) return;
  order.soldCounted = counted;
  await repository.updateOrder(order).catch(() => null);
}

/**
 * Sends one message as the platform speaking for `from`, to `to`.
 *
 * The same `Message` shape the ordinary inbox writes, so it shows up in the
 * same thread a person would message this counterparty from by hand - a
 * cancellation notice is not a different kind of conversation, it is one more
 * message in the one they already have (or the start of it, if they do not).
 * Falls back to the account id as a handle for whichever side has not
 * claimed a username yet, so a system message never fails to send for want
 * of one.
 *
 * What it is about is already done, so failing to send it is logged and never
 * passed on: told that a refund failed, a shop would send it again. `id` names
 * one that may be sent twice, which then goes once - and does say it failed,
 * to whoever is trying again.
 */
export async function systemMessage(repository: Repo, from: User, to: User, body: string, sellerId: string, id?: string): Promise<void> {
  // The order's seller speaks as their storefront, not as the person behind it:
  // the buyer bought from the shop, and the shop's inbox is where the seller
  // (and anyone helping run it) will look for the reply.
  const party = (user: User) => keptVoice(orderVoice(user, sellerId));
  try {
    const fromParty = party(from);
    const toParty = party(to);
    const threadId = threadIdFor(fromParty.handle, toParty.handle);
    if (id && await repository.getMessage(threadId, id)) return;
    const now = new Date().toISOString();
    const message: Message = {
      id: id ?? `msg_${randomUUID().slice(0, 12)}`, threadId, from: fromParty, to: toParty, body, readAt: null, createdAt: now, updatedAt: now,
    };
    await repository.sendMessage(message);
  } catch (err) {
    if (id) throw err;
    logWarn('A message about an order was not sent', err);
  }
}
