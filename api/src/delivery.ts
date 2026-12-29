import { bookReleaseFee, feeOnRelease } from './billing.js';
import { rupees } from '../../shared/payments.js';
import { inLot } from '../../shared/fulfilment.js';
import type { Order, StageEvent } from '../../shared/models.js';
import { CONFIRM_PROMPT_AFTER_DAYS, autoReleaseDue, awaitingBuyerConfirm, closesAt, daysFrom, daysLeft, isStopped, statusBeforeSent } from '../../shared/orders.js';
import { isClosed } from '../../shared/disputes.js';
import { changeOrder, changeUser } from './change.js';
import { StaleWriteError } from './data/concurrency.js';
import { alone, logError } from './log.js';
import { autoReleaseDays } from './settings.js';
import { coarseStage, lotEndIndex, routeOf } from '../../shared/routes.js';
import type { getRepository } from './data/index.js';
import { possessive } from '../../shared/notifications.js';
import { capital, notify, orderNames } from './functions/notify.js';
import { refreshSellerStats } from './seller-stats.js';

/**
 * The one way an item reaches its buyer, and the one way its money is let go.
 *
 * A lot travels as a crate until it lands; then it is unpacked and every item
 * goes to its own buyer. So "delivered" is always a fact about one order, and
 * several screens can state it - the seller's delivered tick, moving the item
 * to the last step of its route, the buyer's "It arrived", the auto-release
 * clock, a settled dispute. Each of those used to write the five or six fields
 * involved for itself, and they had drifted: some released the money and some
 * did not, some skipped cancelled orders and some delivered them. Every one of
 * them now calls into here.
 *
 * Two separate facts, kept separate:
 *
 * - **Delivered** is about the parcel. It unlocks reviews and the collection.
 *   The seller may say it; so may the buyer.
 * - **Released** is about the money held under buyer protection. Only the
 *   buyer confirming, the auto-release window passing with no dispute, or a
 *   dispute being settled may release it. A seller marking an item delivered
 *   starts that window if it was not running yet; it never skips it.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

export interface DeliverOptions {
  by: string;
  /** Appended to the buyer's timeline when given. */
  note?: string | null;
  /** The route step this lands on, when there is one to name. */
  step?: string;
  now?: string;
  /** Days for the auto-release window, when it has to be opened here. */
  releaseDays: number;
}

/**
 * Marks one order delivered, in memory. Returns false, changing nothing, for
 * an order that has left the road (cancelled, refunded, reversed, disputed).
 *
 * The first delivery date is kept: `completedAt` and the delivered checkpoint
 * are only written when empty, so a second screen saying the same thing later
 * does not move the day a collection card says it arrived.
 */
export function deliver(order: Order, options: DeliverOptions): boolean {
  if (isStopped(order.status) || order.managerClosure) return false;
  const now = options.now ?? new Date().toISOString();
  order.status = 'delivered';
  order.stage = 'delivered';
  order.completedAt = order.completedAt ?? now;
  order.checkpoints = { ...(order.checkpoints ?? {}), delivered: order.checkpoints?.delivered ?? now };
  // Held money waits for the buyer, or for the window. If nothing opened the
  // window (the item was never ticked dispatched), delivery opens it, so the
  // payment can never sit held forever with nobody left to press anything.
  // The clock runs from dispatch: the seller saying "delivered" does not move
  // it - it only asks the buyer to confirm.
  if (order.hold.state === 'held' && !order.hold.autoReleaseAt) {
    order.hold = { ...order.hold, autoReleaseAt: daysFrom(options.releaseDays, new Date(now)) };
  }
  order.updatedAt = now;
  if (options.note) appendEvent(order, { note: options.note, by: options.by, now, step: options.step });
  return true;
}

/**
 * Takes a delivered mark back - a tick pressed on the wrong row, an item moved
 * one step too far. Refused once the money has gone: after release the order
 * is finished, and walking it back would leave the seller paid for a parcel
 * the timeline says never arrived.
 */
export function undeliver(order: Order, options: { now?: string }): 'ok' | 'locked' | 'not_delivered' {
  if (order.status !== 'delivered') return 'not_delivered';
  if (isDeliveryLocked(order)) return 'locked';
  const now = options.now ?? new Date().toISOString();
  order.status = order.checkpoints?.dispatched ? 'shipped' : statusBeforeSent(order, inLot(order));
  order.completedAt = null;
  order.checkpoints = { ...(order.checkpoints ?? {}), delivered: null };
  order.updatedAt = now;
  return 'ok';
}

/**
 * Whether a delivery is final: the buyer has confirmed it arrived, or the
 * money held for it has been released. The same lock for direct and protected
 * orders - after either, the seller cannot take the delivery back.
 */
export function isDeliveryLocked(order: Pick<Order, 'receivedAt' | 'hold'>): boolean {
  return Boolean(order.receivedAt) || order.hold.state === 'released';
}

/** Why a locked delivery cannot be undone, in words for the seller. */
export function lockedReason(order: Pick<Order, 'receivedAt'>): string {
  return order.receivedAt
    ? 'The buyer has confirmed they received this item, so delivery cannot be undone.'
    : 'The payment for this item has already been released, so delivery cannot be undone.';
}

/**
 * The buyer says the item is in their hands - the last step of every
 * delivery, direct or protected.
 *
 * Under protection this is also what releases the held payment. Paid
 * directly, the money already went to the seller, so it only closes the
 * delivery and tells the seller. Either way an item not yet marked delivered
 * becomes delivered: the buyer holding it is the stronger fact.
 */
export async function confirmReceived(order: Order, by: string, repository: Repo): Promise<Order> {
  order.receivedAt = new Date().toISOString();
  if (order.hold.state === 'held') {
    return releaseHeld(order, 'Delivery confirmed by the buyer.', by, repository);
  }
  const saved = await releaseHeld(order, 'The buyer confirmed they received it.', by, repository);
  await refreshSellerStats(repository, order.sellerId).catch(() => null);
  // The buyer's hobby leaderboards move with every arrival, not an hour later.
  await import('./functions/board-routes.js').then(({ refreshScores }) => refreshScores(repository, order.buyerId)).catch(() => null);
  const named = await orderNames(repository, order);
  await notify(
    repository,
    [order.sellerId],
    {
      kind: 'order_received',
      title: `${named.buyer} received their order from ${named.forShop}`,
      body: order.itemName,
      link: `/order/${encodeURIComponent(order.id)}`,
    },
    { except: by },
  );
  return saved;
}

function appendEvent(order: Order, event: { note: string; by: string; now: string; step?: string }): void {
  const entry: StageEvent = {
    stage: order.stage,
    step: event.step,
    enteredAt: event.now,
    note: event.note,
    recordedBy: event.by,
  };
  order.stageHistory = [...order.stageHistory, entry];
}

/**
 * Counts a finished trade toward both people's record, exactly once.
 *
 * A protected order counts when its money is released; an unprotected one,
 * with no money held, counts when it is delivered. Either way the marker on
 * the order stops a redo or a late release counting it twice. The marker is
 * put on here and the count is what this returns, for once the order is saved:
 * of two that finish it at the same moment only one saves, and only it counts.
 */
export function countCompleted(order: Order, repository: Repo): () => Promise<void> {
  if (order.trustCountedAt) return async () => {};
  const now = new Date().toISOString();
  order.trustCountedAt = now;
  return async () => {
    for (const id of [order.buyerId, order.sellerId]) {
      await changeUser(repository, id, (person) => {
        const side = id === order.buyerId ? 'buyerTrust' as const : 'sellerTrust' as const;
        return { ...person, [side]: { ...person[side], completedTransactions: person[side].completedTransactions + 1 }, updatedAt: now };
      });
    }
  };
}

/** An order that has arrived stamps its buyer's loyalty cards with this shop. */
export async function stampCards(order: Order, repository: Repo): Promise<void> {
  await import('./loyalty.js').then(({ syncLoyalty }) => syncLoyalty(repository, order.buyerId, order.sellerId)).catch(() => null);
}

/**
 * After an order has been marked delivered and saved: refresh the shop's
 * numbers and tell the buyer what to do next. It does not close the order.
 */
export async function afterDelivered(
  order: Order, repository: Repo, by: string,
  /** Held while the delivery can still be undone: sent once that time has passed, withdrawn if it is undone. */
  hold?: { notBefore: string; undoId: string },
  /** A box's press: the box tells the buyer once, about every order in it (setBox). */
  options: { quiet?: boolean } = {},
): Promise<Order> {
  const saved = order;
  // Marking it delivered is the seller's word, not the buyer's: it does not
  // close the order. Held money counts when released, disputed money when the
  // dispute settles, and an order with nothing held when the buyer confirms it
  // arrived - or when the auto-release window passes without a word (settleDue).
  // The shop's on-time and repeat numbers move with every arrival.
  await refreshSellerStats(repository, order.sellerId).catch(() => null);
  // A delivered order stamps the buyer's loyalty cards with this shop.
  await stampCards(order, repository);
  // The buyer's hobby leaderboards move with every arrival, not an hour later.
  await import('./functions/board-routes.js').then(({ refreshScores }) => refreshScores(repository, order.buyerId)).catch(() => null);
  if (options.quiet) return saved;
  const held = order.hold.state === 'held';
  const named = await orderNames(repository, order);
  await notify(
    repository,
    [order.buyerId],
    {
      kind: 'order_delivered',
      title: `Your order from ${named.shop} was delivered`,
      body: held
        ? `${order.itemName}. Tap "Yes, it arrived" once it is in your hands to release the payment, or open a dispute if something is wrong. Confirming counts as a completed order on your record.`
        : `${order.itemName}. Tap "I received it" once it is in your hands - it counts as a completed order on your record - then rate the shop.`,
      link: `/order/${encodeURIComponent(order.id)}`,
    },
    { except: by, ...(hold ?? {}) },
  );
  return saved;
}

/**
 * Releases a held payment and completes the order.
 *
 * One function for both ways it happens - the buyer confirming, and the window
 * passing with no dispute - because the resulting state has to be identical.
 * An order that is not delivered yet is delivered by this too: the buyer
 * saying it arrived, or the clock running out, both mean the parcel is done.
 */
export async function releaseHeld(order: Order, reason: string, by: string, repository: Repo): Promise<Order> {
  const now = new Date().toISOString();
  const wasHeld = order.hold.state === 'held';
  if (wasHeld) order.hold = { ...order.hold, state: 'released', releasedAt: now };
  const newlyDelivered = order.status !== 'delivered' && deliver(order, { by, now, releaseDays: 0 });
  order.completedAt = order.completedAt ?? now;
  order.updatedAt = now;
  appendEvent(order, { note: reason, by, now });
  // Figmark's platform fee comes out of the money on its way through the
  // gateway: nothing for the seller to settle later. Said on the order in the
  // same write, so it is in the ledger in the end whatever happens next.
  const fee = wasHeld ? feeOnRelease(order) : null;
  if (fee) order.releaseFee = fee;
  const count = countCompleted(order, repository);
  let saved = await repository.updateOrder(order);
  await count();
  if (newlyDelivered && inLot(saved)) {
    await syncLotDelivery(saved, repository);
    saved = (await repository.getOrder(saved.id)) ?? saved;
  }
  // The buyer may say it arrived before the shop marks it delivered: it stamps then, not when they next look.
  if (newlyDelivered) await stampCards(saved, repository);
  if (wasHeld) {
    saved = await bookReleaseFee(repository, saved).catch((err: unknown) => {
      logError('A released order\'s fee is not in the ledger yet', err, { order: order.id });
      return saved;
    });
    const named = await orderNames(repository, order);
    await notify(
      repository,
      [order.sellerId],
      {
        kind: 'payment_released',
        title: `${capital(possessive(named.buyer))} payment released to ${named.forShop}`,
        body: `${order.itemName} · ${reason}${fee ? ` · ${rupees(fee.totalMinor)} platform fee taken` : ''}`,
        link: `/order/${encodeURIComponent(order.id)}`,
      },
      { except: by },
    );
  }
  return saved;
}

/**
 * Settles anything the clock has decided since this order was last touched.
 *
 * Called on reads, because a deadline that only exists inside a scheduled job
 * stops working the moment the job does - and there is no job here. A dispute
 * moves the held payment to `disputed`, which `autoReleaseDue` does not release, so
 * "released unless the buyer disputed" is the rule without saying it twice.
 */
export async function settleDue(order: Order, repository: Repo): Promise<Order> {
  let current = order;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await settleNow(current, repository);
    } catch (err) {
      // The other side opened it at the same moment and settled it first: what
      // they saved is the answer, not a page that failed to open.
      if (!(err instanceof StaleWriteError) || attempt >= 5) throw err;
      current = (await repository.getOrder(order.id)) ?? order;
    }
  }
}

async function settleNow(order: Order, repository: Repo): Promise<Order> {
  if (!autoReleaseDue(order)) return closeIfQuiet(order, repository);
  // Worded without a number: the window this order was given may have been
  // set before an operator changed the setting.
  return releaseHeld(
    order,
    'Payment released automatically: no dispute was raised before the protection window closed.',
    'system',
    repository,
  );
}

/** A dispute on this order that nobody has settled or withdrawn yet. */
export async function openDisputeOn(order: Pick<Order, 'id' | 'disputeLinks'>, repository: Repo): Promise<boolean> {
  const found = await Promise.all((order.disputeLinks ?? []).map((link) => repository.getDispute(order.id, link.id)));
  return found.some((dispute) => dispute !== null && !isClosed(dispute));
}

/**
 * Closes a delivered order with nothing held once the buyer has had the
 * auto-release window to say otherwise and said nothing: the seller marked it
 * delivered, and silence that long is as good as "I received it". Until then
 * the seller's own Delivered does not finish it.
 */
async function closeIfQuiet(order: Order, repository: Repo): Promise<Order> {
  if ((order.status !== 'shipped' && order.status !== 'delivered') || !awaitingBuyerConfirm(order)) return order;
  // Counted from dispatch, whether or not the seller also said it was delivered.
  const sentAt = order.checkpoints?.dispatched ?? order.checkpoints?.delivered ?? order.completedAt;
  if (!sentAt) return order;
  const days = (await autoReleaseDays(repository)) + (order.closeExtraDays ?? 0);
  if (Date.parse(sentAt) + days * 86_400_000 > Date.now()) return order;
  // A dispute is the buyer saying otherwise: nothing closes until it is over.
  if (await openDisputeOn(order, repository)) return order;
  const now = new Date().toISOString();
  const newlyDelivered = order.status !== 'delivered' && deliver(order, { by: 'system', now, releaseDays: 0 });
  appendEvent(order, {
    note: order.disputeLinks?.length
      ? `Closed automatically: its dispute is over and ${days} days have passed since dispatch.`
      : `Closed automatically: the buyer reported no problem within ${days} days of dispatch.`,
    by: 'system', now,
  });
  order.completedAt = order.completedAt ?? now;
  order.updatedAt = now;
  const count = countCompleted(order, repository);
  let saved = await repository.updateOrder(order);
  await count();
  if (newlyDelivered && inLot(saved)) {
    await syncLotDelivery(saved, repository);
    saved = (await repository.getOrder(saved.id)) ?? saved;
  }
  if (newlyDelivered) await stampCards(saved, repository);
  return saved;
}

/** How long after one closing reminder the next may go: a day, give or take a run of the clock. */
const REMIND_EVERY_MS = 20 * 3_600_000;

/**
 * The buyer's daily word that an order closes on its own soon: "closes in N
 * days - tell us if it arrived". One row per order in their bell, the latest
 * count on top, until they confirm, say it has not come, or it closes.
 * Returns how many were sent.
 */
export async function sendClosingReminders(repository: Repo, now = Date.now()): Promise<number> {
  const days = await autoReleaseDays(repository);
  let sent = 0;
  // One order changed or unreadable that moment is one buyer's: everybody after it is still asked.
  for (const waiting of await repository.listOrdersAwaitingBuyerWord()) {
    if (await alone('A buyer was not asked whether an order arrived', { order: waiting.id }, () => remindClosing(repository, waiting.id, days, now), false)) sent += 1;
  }
  return sent;
}

/** One buyer's reminder, on the order as it is now: they may have answered since the list was read. */
async function remindClosing(repository: Repo, id: string, days: number, now: number): Promise<boolean> {
  const read = await repository.getOrder(id);
  if (!read) return false;
  const order = await settleDue(read, repository);
  const closes = closesAt(order, days);
  if (!closes || Date.parse(closes) <= now) return false;
  // Nothing is counting down while they argue it out, and they have already said it is wrong.
  if (await openDisputeOn(order, repository)) return false;
  // Asked from the third day after dispatch; before that it may simply still be on its way.
  const sentAt = order.checkpoints?.dispatched ?? order.checkpoints?.delivered;
  if (sentAt && now - Date.parse(sentAt) < CONFIRM_PROMPT_AFTER_DAYS * 86_400_000) return false;
  if (order.closeRemindedAt && now - Date.parse(order.closeRemindedAt) < REMIND_EVERY_MS) return false;
  const left = Math.max(1, daysLeft(closes, now));
  const named = await orderNames(repository, order);
  const held = order.hold.state === 'held';
  const title = `Your order from ${named.shop} closes in ${left} ${left === 1 ? 'day' : 'days'}`;
  await notify(repository, [order.buyerId], {
    kind: 'order_closing',
    title,
    body: `${order.itemName}. Did it arrive? Tap "${held ? 'Yes, it arrived' : 'I received it'}", or "Not received yet" if it has not - `
      + `${held ? 'otherwise the payment goes to the seller' : 'otherwise it closes as received'}. Something wrong? Raise a dispute.`,
    link: `/order/${encodeURIComponent(order.id)}`,
    group: { key: `closing:${order.id}`, actor: named.shop, title: () => title },
  });
  await changeOrder(repository, order.id, (current) => ({ ...current, closeRemindedAt: new Date(now).toISOString() }));
  return true;
}

/** Settles every order in a list whose window has run out, keeping the order of the list. */
export async function settleAll(orders: Order[], repository: Repo): Promise<Order[]> {
  return Promise.all(orders.map((order) => settleDue(order, repository)));
}

/**
 * Closes a lot once every live item in it has reached its buyer, and opens it
 * again if one of them is taken back. Called after any single item's delivery
 * changes, since the lot itself no longer moves onto its final step.
 *
 * Returns the lot's orders as they now stand, which the board wants anyway.
 */
export async function syncLotDelivery(order: Order, repository: Repo): Promise<Order[]> {
  if (!inLot(order)) return [order];
  const lot = await repository.getLot(order.sellerId, order.lotId);
  if (!lot) return repository.listOrdersForLot(order.lotId);
  const route = routeOf(lot);

  // The item's own position first. A delivered item is at the end of its
  // route whatever the crate is doing; one taken back returns to where the
  // crate stops, so its timeline does not keep saying "Delivered".
  const last = route.steps.length - 1;
  if (order.status === 'delivered' && order.currentStep !== last) {
    await repository.updateOrder({ ...order, currentStep: last });
  } else if (order.status !== 'delivered' && order.currentStep === last) {
    await repository.updateOrder({ ...order, currentStep: lotEndIndex(route) });
  }

  const siblings = await repository.listOrdersForLot(order.lotId);
  const live = siblings.filter((sibling) => !isStopped(sibling.status));
  const allDelivered = live.length > 0 && live.every((sibling) => sibling.status === 'delivered');
  const now = new Date().toISOString();

  if (allDelivered && lot.stage !== 'delivered') {
    await repository.updateLot({
      ...lot,
      stage: 'delivered',
      status: 'closed',
      currentStep: last,
      stageHistory: [...lot.stageHistory, {
        stage: 'delivered',
        step: route.steps[last]?.name,
        enteredAt: now,
        note: `Every item in this lot has reached its buyer.`,
        recordedBy: 'system',
      }],
      updatedAt: now,
    });
  } else if (!allDelivered && lot.stage === 'delivered') {
    const end = lotEndIndex(route);
    await repository.updateLot({
      ...lot,
      stage: coarseStage(route, end),
      status: lot.status === 'closed' ? 'open' : lot.status,
      currentStep: end,
      updatedAt: now,
    });
  }
  return siblings;
}

/**
 * Takes a card off the buyer's collection when the purchase behind it no
 * longer stands - taken back, refunded. The collection is only ever things
 * that actually arrived and stayed.
 */
export async function dropFromCollection(repository: Repo, buyerId: string, orderId: string): Promise<void> {
  const buyer = await repository.getUserById(buyerId);
  if (!buyer?.collection?.some((item) => item.orderId === orderId)) return;
  buyer.collection = buyer.collection.filter((item) => item.orderId !== orderId);
  buyer.updatedAt = new Date().toISOString();
  await repository.updateUser(buyer);
}
