import type { Lot, Order } from '../../shared/models.js';
import { inLot } from '../../shared/fulfilment.js';
import { isStopped } from '../../shared/orders.js';
import { orderMoney, rupees } from '../../shared/payments.js';
import { currentStepOf, lotEndIndex, routeOf, stepButtonLabel, stepTickKey } from '../../shared/routes.js';
import { StaleWriteError } from './data/concurrency.js';
import type { getRepository } from './data/index.js';
import { mapLimit } from './data/lot-view.js';

/*
 * Shipping is charged when an item can be sent, not when it is bought.
 *
 * A buyer pays for the goods at checkout and is told what shipping will come
 * to. The charge itself falls due once the shop has the item: its lot has
 * landed, it was ticked received there, or - for one the shop already had -
 * it was packed. By then the lots are settled, so an offer that makes shipping
 * free has already done it and nothing has to be refunded.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Whether this lot has reached the shop: the step its route calls received, or its last move when it names none. */
export function lotReachedShop(lot: Pick<Lot, 'route' | 'currentStep' | 'stage'>, at = currentStepOf(lot)): boolean {
  const route = routeOf(lot);
  const received = route.steps.findIndex((step) => step.trigger === 'india_received');
  return at >= (received >= 0 ? received : lotEndIndex(route));
}

/** Whether this route says when the shop received the goods. */
export function namesReceiving(lot: Pick<Lot, 'route'>): boolean {
  return routeOf(lot).steps.some((step) => step.trigger === 'india_received');
}

/**
 * What stops an item in a lot going past its "received" step: every item is
 * received on its own before it is checked, packed or sent. Null when it may
 * go on - received already, a step before that one, or an older lot whose
 * route has no such step.
 */
export function receiveFirst(order: Order, lot: Lot | null, to: string | number): string | null {
  if (!lot || !inLot(order)) return null;
  const { steps } = routeOf(lot);
  const received = steps.findIndex((step) => step.trigger === 'india_received');
  if (received < 0) return null;
  const at = typeof to === 'number' ? to : steps.findIndex((step) => stepTickKey(step) === to);
  const later = at < 0 ? ['ready_to_dispatch', 'packed', 'dispatched', 'delivered'].includes(String(to)) : at > received;
  if (!later || readyToSend(order, lot)) return null;
  const vars = { origin: lot.originCountry, destination: lot.destinationCountry };
  return `It has not been received yet. Press “${stepButtonLabel(steps[received]!, vars)}” on it first.`;
}

/** Whether the shop has this item in hand and can send it. */
export function readyToSend(order: Order, lot: Lot | null): boolean {
  const ticks = order.checkpoints ?? {};
  if (ticks.india_received || ticks.ready_to_dispatch || ticks.packed || ticks.dispatched || ticks.delivered) return true;
  if (order.status === 'shipped' || order.status === 'delivered') return true;
  return lot !== null && inLot(order) && lotReachedShop(lot, order.currentStep ?? currentStepOf(lot));
}

/**
 * Charges an order's shipping once it can be sent, or takes the charge back
 * when the press that made it due is undone. In memory; true when it changed.
 * Shipping the buyer has already paid, or says they have, stays charged.
 */
export function syncShippingDue(order: Order, lot: Lot | null, now: string): boolean {
  if (!order.shippingLater || order.placedAt === null || isStopped(order.status)) return false;
  const ready = readyToSend(order, lot);
  if (ready === Boolean(order.shippingDueAt)) return false;
  if (ready) {
    order.shippingDueAt = now;
    if (order.paymentStatus === 'paid' && orderMoney(order).outstandingMinor > 0) order.paymentStatus = 'partially_paid';
    return true;
  }
  const { totalMinor, paidMinor } = orderMoney(order);
  if (order.paymentStatus === 'claimed' || ((order.shippingMinor ?? 0) > 0 && paidMinor > totalMinor - order.shippingMinor!)) return false;
  order.shippingDueAt = null;
  if (order.paymentStatus === 'partially_paid' && orderMoney(order).outstandingMinor === 0) order.paymentStatus = 'paid';
  return true;
}

/** The same for every order a lot's move reached, saved. Returns them as they now stand. */
export async function saveShippingDue(repository: Repo, lot: Lot, orders: readonly Order[], now: string): Promise<Order[]> {
  return mapLimit([...orders], 8, async (read) => {
    let order = read;
    for (let attempt = 0; ; attempt += 1) {
      if (!syncShippingDue(order, lot, now)) return order;
      try {
        return await repository.updateOrder(order);
      } catch (err) {
        // Somebody changed it at the same moment: charge it on what they left.
        const fresh = err instanceof StaleWriteError && attempt < 3 ? await repository.getOrder(order.id) : null;
        if (!fresh) throw err;
        order = fresh;
      }
    }
  });
}

/** What the buyer is told is due now that their items can be sent, or null when nothing is. */
export function shippingDueWords(orders: readonly Order[]): string | null {
  const theirs = orders.filter((order) => order.shippingLater && order.shippingDueAt);
  // A payment they already sent is the shop's to answer, not theirs to make again.
  const owing = theirs.filter((order) => order.paymentStatus !== 'claimed' && orderMoney(order).outstandingMinor > 0);
  const dueMinor = owing.reduce((sum, order) => sum + orderMoney(order).outstandingMinor, 0);
  if (dueMinor === 0) return null;
  const shippingMinor = owing.reduce((sum, order) => sum + Math.min(order.shippingMinor ?? 0, orderMoney(order).outstandingMinor), 0);
  const what = shippingMinor === dueMinor ? `${rupees(dueMinor)} shipping is now due`
    : shippingMinor > 0 ? `${rupees(dueMinor)} is now due, including ${rupees(shippingMinor)} shipping`
      : `${rupees(dueMinor)} is now due`;
  return `${what}. Pay it so the shop can send ${orders.length === 1 ? 'it' : 'them'} to you.`;
}

/**
 * The notice a buyer gets the moment the shop has their items. A route with no
 * step for receiving them reaches this at its last move, which is then named.
 */
export function receivedNotice(orders: readonly Order[], what: { items: string; shop: string }, step?: string | null): {
  kind: 'payment_reminder' | 'lot_moved'; title: string; body: string;
} {
  const due = shippingDueWords(orders);
  const free = orders.every((order) => order.shippingLater && (order.shipPerItemMinor ?? 0) > 0 && (order.shippingMinor ?? 0) === 0);
  return {
    kind: due ? 'payment_reminder' : 'lot_moved',
    title: step ? `${what.items.charAt(0).toUpperCase()}${what.items.slice(1)} from ${what.shop}: ${step}` : `${what.shop} has received ${what.items}`,
    body: due ?? `${free ? 'Shipping is free. ' : ''}${orders.length === 1 ? 'It goes' : 'They go'} out to you next.`,
  };
}
