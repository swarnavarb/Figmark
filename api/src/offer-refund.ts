import { alone } from './log.js';
import { randomUUID } from 'node:crypto';
import type { CreditRecord, Message, MessageLink, MessageParty, Order, User } from '../../shared/models.js';
import { threadIdFor } from '../../shared/handles.js';
import { keptVoice, orderVoice } from './voices.js';
import { orderMoney, priceDropSettledMinor, rupees } from '../../shared/payments.js';
import type { getRepository } from './data/index.js';

/**
 * Money owed back because an offer lowered the price after it was paid.
 *
 * It is not the shop's to decide how it goes back, nor the buyer's alone: the
 * shop may offer store credit instead - never less than what is owed, and
 * raised as many times as it likes - and the buyer chooses between that and a
 * refund. Until they do, the amount sits on the order as a `choosing` refund,
 * on both Refunds screens and in their chat. Once chosen it is an ordinary
 * refund (sent, then confirmed) or credit already in the buyer's wallet.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

export { CREDIT_OFFER_MAX_TIMES } from '../../shared/payments.js';

export const isOfferChoice = (credit: Pick<CreditRecord, 'origin' | 'status'>) =>
  credit.origin === 'offer' && credit.status === 'choosing';

/** Why money is owed back, when it is not an offer that lowered the price. */
export const COVER_REMOVED = 'Transit cover removed after it was paid';

/**
 * Brings an order that was already paid on into line with what it costs now:
 * what is owed back or owed on top, its payment status, and the buyer's open
 * choice about money coming back. The caller changed the price and saves it.
 *
 * What an earlier drop already gave back - a refund the buyer chose, or store
 * credit they took instead - is no longer theirs to claim on this order.
 */
export function settlePriceChange(order: Order, at: string, reason?: string): ReturnType<typeof syncOfferChoice> {
  const money = orderMoney(order);
  const kept = money.paidMinor - priceDropSettledMinor(order);
  if (money.paidMinor > 0) {
    order.offerRefundDueMinor = Math.max(0, kept - money.totalMinor);
    order.offerBalanceDueMinor = Math.max(0, money.totalMinor - kept);
    if (order.hold.state === 'none' || (order.shippingDueAt && order.hold.state === 'held')) {
      if (order.paymentStatus === 'paid' && kept < money.totalMinor) order.paymentStatus = 'partially_paid';
      else if (order.paymentStatus === 'partially_paid' && kept >= money.totalMinor) order.paymentStatus = 'paid';
    }
  } else {
    order.offerRefundDueMinor = 0;
    order.offerBalanceDueMinor = 0;
  }
  // Owed back: the buyer chooses a refund or the shop's store credit.
  return syncOfferChoice(order, at, reason);
}

/**
 * Keeps the one open choice on an order in step with what is owed back
 * (`order.offerRefundDueMinor`). Says whether it opened, changed or closed.
 */
export function syncOfferChoice(order: Order, at: string, reason = 'An offer lowered the price after it was paid'): 'opened' | 'changed' | 'closed' | null {
  const due = order.offerRefundDueMinor ?? 0;
  const credits = order.credits ?? [];
  const open = credits.find(isOfferChoice);
  if (due <= 0) {
    if (!open) return null;
    order.credits = credits.filter((credit) => credit !== open);
    return 'closed';
  }
  if (open) {
    if (open.amountMinor === due) return null;
    open.amountMinor = due;
    open.storeCreditOfferMinor = Math.max(open.storeCreditOfferMinor ?? 0, due);
    return 'changed';
  }
  order.credits = [...credits, {
    id: `crd_${randomUUID().slice(0, 12)}`, createdAt: at, amountMinor: due, batchId: null,
    refundedMinor: 0, refundedAt: null, refundedBy: null, status: 'choosing', origin: 'offer',
    reason,
    storeCreditOfferMinor: due, creditOffers: [{ amountMinor: due, at }], chosen: null, chosenAt: null,
  }];
  return 'opened';
}

/**
 * A line in the two sides' own chat, said by the seller's shop or by the
 * buyer, with a button into the app. What it is about is done already, so one
 * that cannot be sent is logged and never fails that.
 */
export const orderMessage = (repository: Repo, order: Order, from: 'seller' | 'buyer', body: string, link?: MessageLink): Promise<void> =>
  alone('A message about an order was not sent', { order: order.id }, () => sendOrderMessage(repository, order, from, body, link), undefined);

async function sendOrderMessage(
  repository: Repo, order: Order, from: 'seller' | 'buyer', body: string, link?: MessageLink,
): Promise<void> {
  const [seller, buyer] = await Promise.all([repository.getUserById(order.sellerId), repository.getUserById(order.buyerId)]);
  if (!seller || !buyer) return;
  const party = (user: User) => keptVoice(orderVoice(user, order.sellerId));
  const [a, b] = from === 'seller' ? [party(seller), party(buyer)] : [party(buyer), party(seller)];
  const now = new Date().toISOString();
  const message: Message = {
    id: `msg_${randomUUID().slice(0, 12)}`, threadId: threadIdFor(a.handle, b.handle), from: a, to: b, body,
    readAt: null, createdAt: now, updatedAt: now, ...(link ? { link } : {}),
  };
  await repository.sendMessage(message);
}

/** The shop's words to the buyer when an amount to choose about opens or moves. */
export function choiceMessage(order: Order, credit: CreditRecord): string {
  const offer = credit.storeCreditOfferMinor ?? credit.amountMinor;
  const why = credit.reason === COVER_REMOVED
    ? `The transit cover on "${order.itemName}" was removed after you paid for it`
    : `An offer lowered the price of "${order.itemName}" after you paid`;
  return `${why}, so ${rupees(credit.amountMinor)} is yours back. `
    + `Choose how you'd like it: a refund of ${rupees(credit.amountMinor)}, or ${rupees(offer)} store credit with us.`;
}

export const choiceLink = (order: Pick<Order, 'id'>): MessageLink =>
  ({ href: `/order/${encodeURIComponent(order.id)}`, label: 'Choose refund or store credit' });
