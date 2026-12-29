import { randomUUID } from 'node:crypto';
import type { Order, User } from '../../shared/models.js';
import { creditLeft, methodOf, rupees } from '../../shared/payments.js';
import { affiliateStatus } from '../../shared/affiliate.js';
import { coverToReturnMinor, type ServiceRequest } from '../../shared/service-work.js';
import { refundPending } from '../../shared/studio-refund.js';
import { changeOrder } from './change.js';
import { StaleWriteError, inBatches } from './data/concurrency.js';
import type { getRepository } from './data/index.js';
import { notify } from './functions/notify.js';
import { reconcilePreOrder } from './functions/preorder.js';
import { consoleLink, crewIds, refOf } from './functions/service-work-routes.js';
import { studioCrew, studioJobsLink } from './studio-refunds.js';
import { alone } from './log.js';

/*
 * Money that can no longer reach the person it was for, because they closed
 * their account and chose to give it up. Written down as given up, never as
 * sent: whoever owed it has nothing left to do, is not warned about it, and
 * can close their own account.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * Closes everything still to go back to this order's buyer. Changes the order
 * it is given and saves nothing. Returns what was given up.
 *
 * A return the shop says it already sent, and nobody will now answer for,
 * counts as sent; the rest is given up.
 */
export function giveUpOrderMoney(order: Order, now = new Date().toISOString()): number {
  let total = 0;
  let sentMinor = 0;
  let reference: string | null = null;
  order.credits = (order.credits ?? []).map((credit) => {
    if (creditLeft(credit) <= 0) return credit;
    const sent = credit.status === 'refund_pending' ? credit.pendingRefund : null;
    const next = {
      ...credit, pendingRefund: null,
      refundedMinor: credit.refundedMinor + (sent?.amountMinor ?? 0),
      ...(sent ? { refundedAt: sent.sentAt, refundedBy: sent.sentBy } : {}),
    };
    sentMinor += sent?.amountMinor ?? 0;
    reference = reference ?? sent?.reference ?? null;
    const left = creditLeft(next);
    total += left;
    return left > 0 ? { ...next, status: 'given_up' as const, givenUpMinor: (credit.givenUpMinor ?? 0) + left } : { ...next, status: 'refunded' as const };
  });
  if (sentMinor > 0) {
    order.payments = [...(order.payments ?? []), {
      id: `pay_${randomUUID().slice(0, 12)}`, at: now, batchId: null, batchTotalMinor: null, reference,
      kind: 'refund', method: methodOf(order), amountMinor: sentMinor, recordedBy: 'system',
    }];
  }
  const pending = order.status === 'payment_reversal_pending';
  if (pending) {
    // From before refunds were kept as credits, the reversal alone said what was owed.
    if (!(order.credits ?? []).some((credit) => credit.origin === 'cancelled')) total += order.reversal?.amountMinor ?? 0;
    order.status = 'cancelled';
    if (order.reversal) order.reversal = { ...order.reversal, givenUpAt: now };
  }
  if (!pending && total === 0 && sentMinor === 0) return 0;
  if (total > 0) {
    order.stageHistory = [...order.stageHistory, {
      stage: order.stage, enteredAt: now, recordedBy: 'system',
      note: `The buyer closed their account and gave up ${rupees(total)}. There is nothing left to send back.`,
    }];
  }
  order.updatedAt = now;
  return total;
}

/** The same at the moment an order is called off, when its buyer has already gone. True when it was closed here. */
export async function giveUpIfBuyerGone(repository: Repo, order: Order): Promise<boolean> {
  if (await repository.getUserById(order.buyerId)) return false;
  giveUpOrderMoney(order);
  return true;
}

const owedOnOrder = (order: Order) => order.status === 'payment_reversal_pending'
  || (order.credits ?? []).some((credit) => creditLeft(credit) > 0);

/** The studio work, saved unless somebody changed it at that moment; the daily pass finds it again. */
async function saveWork(save: () => Promise<unknown>): Promise<boolean> {
  try {
    await save();
    return true;
  } catch (err) {
    if (err instanceof StaleWriteError) return false;
    throw err;
  }
}

/**
 * Everything owed to an account that has closed, or is closing: refunds from
 * shops and studios, cover money, and commissions. Whoever owed it is told
 * once that they no longer do. Returns how many debts were closed.
 */
export async function giveUpWhatIsOwed(repository: Repo, id: string, person: User | null): Promise<number> {
  const now = new Date().toISOString();
  const name = person?.displayName ?? 'A buyer';
  let closed = 0;
  const tell = (audience: string[], amountMinor: number, what: string, link: string) => notify(repository, audience, {
    kind: 'refund_due', title: `You no longer owe ${name} ${rupees(amountMinor)}`,
    body: `${what}: they closed their account and gave it up. There is nothing to send.`, link,
  });

  const [bought, asked] = await Promise.all([repository.listOrdersForBuyer(id), repository.listServiceRequestsBy(id)]);
  await inBatches(bought.filter((order) => owedOnOrder(order) || refundPending(order.artistJob?.refund)), 10, async (order) => {
    let shopMinor = 0;
    let studioMinor = 0;
    const saved = await changeOrder(repository, order.id, (current) => {
      shopMinor = owedOnOrder(current) ? giveUpOrderMoney(current, now) : 0;
      const job = current.artistJob;
      studioMinor = refundPending(job?.refund) ? job!.refund!.amountMinor : 0;
      if (studioMinor > 0) {
        current.artistJob = {
          ...job!, refund: { ...job!.refund!, givenUpAt: now }, updatedAt: now,
          history: [...job!.history, { at: now, by: 'system', status: job!.status, note: 'The buyer closed their account and gave up the refund.' }],
        };
        current.updatedAt = now;
      }
      return current;
    });
    if (!saved) return;
    closed += 1;
    if (shopMinor > 0) await tell([saved.sellerId], shopMinor, saved.itemName, `/order/${saved.id}`);
    const artist = studioMinor > 0 ? await repository.getUserById(saved.artistJob!.artistId) : null;
    if (artist) await tell(studioCrew(artist), studioMinor, `${saved.artistJob!.offeringName} · ${saved.itemName}`, studioJobsLink(artist.id));
  });

  await inBatches(asked.filter((row) => refundPending(row.refund) || coverToReturnMinor(row) > 0), 10, async (row) => {
    const refundMinor = refundPending(row.refund) ? row.refund!.amountMinor : 0;
    const amountMinor = refundMinor + coverToReturnMinor(row);
    const done = await saveWork(() => repository.saveServiceWork<ServiceRequest>({
      ...row, updatedAt: now,
      ...(refundMinor > 0 ? { refund: { ...row.refund!, givenUpAt: now } } : {}),
      ...(coverToReturnMinor(row) > 0 ? { coverPayment: { ...row.coverPayment!, givenUpAt: now } } : {}),
      history: [...row.history, { at: now, by: 'system', byName: name, note: 'They closed their account and gave up the money owed to them.', status: row.status }].slice(-80),
    }));
    if (!done) return;
    closed += 1;
    const store = await repository.getUserById(row.ownerId);
    if (store) await tell(crewIds(store, row.kind), amountMinor, refOf(row), consoleLink(row));
  });

  await inBatches(person?.affiliateOrderIds ?? [], 10, async (orderId) => {
    const saved = await changeOrder(repository, orderId, (current) => (current.affiliate?.referrerId === id && ['pending', 'earned'].includes(affiliateStatus(current))
      ? { ...current, affiliate: { ...current.affiliate, givenUpAt: now }, updatedAt: now } : null));
    if (saved) closed += 1;
  });
  return closed;
}

/** Takes an account that is closing off every waitlist, and frees any spot being held for it. */
export async function leaveWaitlists(repository: Repo, id: string): Promise<number> {
  let left = 0;
  for (const listingId of new Set(await repository.listWaitlistListingIds(id))) {
    // A place already paid for is an order now, and stays counted as one.
    const mine = (await repository.listWaitlist(listingId)).filter((entry) => entry.userId === id && !entry.orderId);
    for (const entry of mine) await repository.deleteWaitlistEntry(entry.id, listingId);
    left += mine.length;
    const listing = mine.length > 0 ? await repository.getListing(listingId) : null;
    // The next read of the pre-order settles its count if this one could not.
    if (listing?.preOrder) await reconcilePreOrder(repository, listing).catch(() => undefined);
  }
  return left;
}

/**
 * Once a day: refunds still waiting on an account that is gone, whether it was
 * closed before this was written down or while somebody was changing the order.
 */
export async function sweepRefundsToNobody(repository: Repo): Promise<number> {
  const waiting = new Set([
    ...(await repository.listOrdersOwingRefund()).map((order) => order.buyerId),
    ...(await repository.listCommissionsOwingRefund()).map((order) => order.buyerId),
    ...(await repository.listRequestsOwingRefund()).map((row) => row.customerId).filter((id): id is string => Boolean(id)),
  ]);
  const here = new Set((await repository.listUsersByIds([...waiting])).map((user) => user.id));
  let closed = 0;
  for (const id of waiting) {
    if (!here.has(id)) closed += await alone('Refunds owed to a closed account were not settled', { user: id }, () => giveUpWhatIsOwed(repository, id, null), 0);
  }
  return closed;
}
