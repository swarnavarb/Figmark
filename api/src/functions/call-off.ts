import { randomUUID } from 'node:crypto';
import type { Order } from '../../../shared/models.js';
import { orderMoney, reversalCredit, rupees } from '../../../shared/payments.js';
import { isOfferChoice } from '../offer-refund.js';

/**
 * Calling off an order on the seller's side, as state: what it becomes, and
 * what is owed back.
 *
 * One function for a seller cancelling one order and a pre-order closing on
 * forty, because the two must leave identical state behind - nothing paid is
 * simply cancelled; anything paid becomes a reversal the seller owes, on their
 * Refunds list like every other refund. Saves nothing and tells nobody: the
 * callers do both, in their own words.
 *
 * Returns what is owed back, zero when nothing was paid.
 */
export function callOffOrder(order: Order, reason: string, actorId: string, by = 'seller'): number {
  const money = orderMoney(order);
  const now = new Date().toISOString();
  order.cancelReason = reason;
  order.updatedAt = now;

  // What was paid, less what already has a way back of its own: a part refund
  // the seller sent, an offer's money back once chosen, or the money of an
  // earlier call-off. An offer's money back not yet chosen is still part of
  // this, and an extra payment was never counted as paid.
  const settled = (order.credits ?? [])
    .filter((credit) => credit.origin && credit.origin !== 'overpaid' && !isOfferChoice(credit))
    .reduce((sum, credit) => sum + credit.amountMinor, 0);
  const back = Math.max(0, money.paidMinor - settled);

  if (back <= 0) {
    order.status = 'cancelled';
    // Paid, and all of it already refunded. A claim nobody answered stays open.
    if (money.paidMinor > 0 && order.paymentStatus !== 'claimed') order.paymentStatus = 'refunded';
    note(order, `Order cancelled by ${by}: ${reason}`, actorId);
    return 0;
  }

  order.status = 'payment_reversal_pending';
  order.reversal = {
    reasonForCancel: reason,
    initiatedAt: now,
    amountMinor: back,
    buyerConfirmedDetailsAt: null,
    reference: null,
    screenshot: null,
    reversedAt: null,
    reversedBy: null,
    buyerResponse: null,
    buyerRespondedAt: null,
    disputeRaisedAt: null,
  };
  // What was paid is now owed back, and it goes where every refund goes: onto
  // the seller's Refunds list, to return in one go or in parts, or to put
  // towards another of this buyer's orders.
  order.credits = [...(order.credits ?? []).filter((credit) => !isOfferChoice(credit)), {
    id: `crd_${randomUUID().slice(0, 12)}`, createdAt: now, amountMinor: back, batchId: null,
    refundedMinor: 0, refundedAt: null, refundedBy: null, status: 'open', origin: 'cancelled', reason,
  }];
  note(order, `Order cancelled by ${by}, payment reversal pending: ${reason}`, actorId);
  note(order, `Payment reversal initiated — ${rupees(back)}`, actorId);
  return back;
}

/**
 * A payment the seller confirms after calling the order off: owed back with
 * the rest, on the reversal already open. Returns what it added.
 */
export function addToReversal(order: Order, amountMinor: number, actorId: string): number {
  if (order.status !== 'payment_reversal_pending' || amountMinor <= 0) return 0;
  const open = reversalCredit(order);
  if (open) {
    open.amountMinor += amountMinor;
    // Everything before it had already gone back: this part has not.
    if (open.status === 'refunded' || open.status === 'applied') open.status = 'open';
  }
  if (order.reversal) order.reversal = { ...order.reversal, amountMinor: order.reversal.amountMinor + amountMinor };
  note(order, `Payment arrived after the order was called off — ${rupees(amountMinor)} more to return.`, actorId);
  return amountMinor;
}

function note(order: Order, text: string, by: string): void {
  order.stageHistory = [
    ...order.stageHistory,
    { stage: order.stage, enteredAt: new Date().toISOString(), note: text, recordedBy: by },
  ];
}
