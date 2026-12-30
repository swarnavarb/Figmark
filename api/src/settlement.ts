import { clip } from '../../shared/clip.js';
import { StaleWriteError } from './data/concurrency.js';
import { randomUUID } from 'node:crypto';
import { creditStoreId } from '../../shared/billing.js';
import { lostReversalMinor, settlementLine } from '../../shared/disputes.js';
import type { CreditRecord, Dispute, DisputeOffer, Order } from '../../shared/models.js';
import { creditIsLive, creditLeft, rupees } from '../../shared/payments.js';
import type { StoreCredit } from '../../shared/play.js';
import { sellerRef } from '../../shared/parties.js';
import type { getRepository } from './data/index.js';
import { notify } from './functions/notify.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Money the shop owes back for the order itself, rather than an extra payment. */
const owedForOrder = (credit: CreditRecord) => creditIsLive(credit) && Boolean(credit.origin) && credit.origin !== 'overpaid';

/**
 * Makes what the shop owes on this order exactly the amount agreed.
 *
 * A cancelled order may already owe all of it, some of it, or more than the
 * two of them settled for, so the agreement adjusts what is owed rather than
 * adding a second debt beside it. Money the shop is keeping as the buyer's
 * credit is not up for agreement: the amount can come out of it, and the rest
 * stays the buyer's. Returns the ids that make up the amount.
 */
function oweAgreed(order: Order, dispute: Dispute, amountMinor: number, now: string): Set<string> {
  // A return the buyer says never came is owed again.
  const lost = lostReversalMinor(order);
  if (lost > 0) {
    order.credits = (order.credits ?? []).map((credit) => (credit.origin !== 'cancelled' ? credit
      : { ...credit, refundedMinor: credit.refundedMinor - lost, status: 'open' as const }));
    order.reversal = { ...order.reversal!, redoneFor: dispute.id };
  }

  const ids = new Set<string>();
  let left = amountMinor;
  // What is owed back already goes first; kept credit only makes up the rest.
  order.credits = (order.credits ?? []).map((credit) => {
    if (!owedForOrder(credit) || credit.status === 'held') return credit;
    const keep = Math.min(left, creditLeft(credit));
    const next = { ...credit, amountMinor: credit.amountMinor - creditLeft(credit) + keep };
    left -= keep;
    if (keep > 0) ids.add(credit.id);
    return { ...next, status: keep > 0 ? 'open' as const : credit.refundedMinor > 0 || !credit.appliedMinor ? 'refunded' as const : 'applied' as const };
  });
  order.credits = order.credits.map((credit) => {
    if (left === 0 || !owedForOrder(credit) || credit.status !== 'held') return credit;
    const all = creditLeft(credit);
    const take = Math.min(left, all);
    if (take === 0) return credit;
    if (take === all) {
      left -= take;
      ids.add(credit.id);
      return { ...credit, status: 'open' as const };
    }
    // The part agreed is written below as money to send; this stays their credit.
    return { ...credit, amountMinor: credit.amountMinor - take };
  });
  if (left > 0) {
    const id = `crd_${randomUUID().slice(0, 12)}`;
    order.credits = [...order.credits, {
      id, createdAt: now, amountMinor: left, batchId: null, refundedMinor: 0, refundedAt: null, refundedBy: null,
      status: 'open', origin: 'manual', reason: 'Agreed in a dispute settlement',
    }];
    ids.add(id);
  }
  return ids;
}

/**
 * Carries out a settlement both sides have just agreed.
 *
 * A refund out of held money is left to the community manager's release. A
 * refund on a direct payment goes onto the shop's Refunds list, to be sent
 * with proof and confirmed by the buyer like any other. Store credit is in the
 * buyer's wallet at once, and written on the order so all three can see it.
 *
 * Called after the dispute is committed as settled, so it runs once.
 */
export async function carryOutSettlement(repository: Repo, dispute: Dispute, offer: DisputeOffer, held: boolean): Promise<void> {
  // The dispute is already settled, so this must land: a change to the order at
  // the same moment means doing it again on what won. The credit has its own id,
  // so it is only ever given once.
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await settleOnce(repository, dispute, offer, held);
    } catch (err) {
      if (!(err instanceof StaleWriteError) || attempt >= 5) throw err;
    }
  }
}

async function settleOnce(repository: Repo, dispute: Dispute, offer: DisputeOffer, held: boolean): Promise<void> {
  const order = await repository.getOrder(dispute.orderId);
  if (!order || !offer.kind) return;
  const now = new Date().toISOString();
  const amount = offer.amountMinor ?? 0;
  const [buyer, seller] = await Promise.all([repository.getUserById(order.buyerId), repository.getUserById(order.sellerId)]);
  const shop = sellerRef(seller).name;

  if (offer.kind === 'refund' && !held && amount > 0) {
    oweAgreed(order, dispute, amount, now);
  }
  if (offer.kind === 'store_credit' && amount > 0 && buyer) {
    const gift: StoreCredit = {
      id: `dsp_${offer.id ?? dispute.id}`,
      storeId: creditStoreId('shop', order.sellerId),
      storeName: shop,
      amountMinor: amount,
      spentMinor: 0,
      reason: `Agreed in the dispute about ${order.itemName}`,
      link: `/${seller?.sellerProfile?.username ?? seller?.username ?? ''}`,
      createdAt: now,
      spends: [],
      kind: 'shop',
      given: true,
      expiresAt: null,
      refund: true,
    };
    if (!(buyer.storeCredits ?? []).some((entry) => entry.id === gift.id)) {
      await repository.updateUser({ ...buyer, storeCredits: [...(buyer.storeCredits ?? []), gift] });
    }
    // It stands in for the money, so nothing is left owing on the order.
    const paid = oweAgreed(order, dispute, amount, now);
    order.credits = (order.credits ?? []).map((credit) => {
      if (!paid.has(credit.id)) return credit;
      const part = creditLeft(credit);
      return {
        ...credit, status: 'refunded' as const, refundedMinor: credit.refundedMinor + part, refundedAt: now, refundedBy: order.sellerId,
        refundLog: [...(credit.refundLog ?? []), {
          id: `rfl_${randomUUID().slice(0, 12)}`, amountMinor: part, reference: null,
          sentAt: now, sentBy: order.sellerId, status: 'received' as const, answeredAt: now, storeCreditMinor: part,
        }],
      };
    });
    if (order.status === 'payment_reversal_pending') {
      order.status = 'cancelled_reversed';
      order.paymentStatus = 'refunded';
    }
  }

  const line = settlementLine(offer, held, shop);
  order.stageHistory = [...order.stageHistory, {
    stage: order.stage, enteredAt: now, recordedBy: 'system',
    note: clip(`🤝 Dispute settled. ${line || (offer.terms ?? '')}`.trim(), 400),
  }];
  order.updatedAt = now;
  await repository.updateOrder(order);

  if (offer.kind === 'refund' && !held && amount > 0) {
    await notify(repository, [order.sellerId], {
      kind: 'refund_started', title: `Send the ${rupees(amount)} refund you agreed`,
      body: `For ${order.itemName}. Send it from Refunds, with a screenshot.`, link: '/shop?tab=refunds',
    });
    if (buyer && !buyer.reversalDetails) {
      await notify(repository, [order.buyerId], {
        kind: 'reversal_details_needed', title: `Tell ${shop} where to send your ${rupees(amount)}`,
        body: `Add your payment reversal details so the refund for ${order.itemName} can go out.`, link: '/wallet?tab=details',
      });
    }
  }
  if (offer.kind === 'store_credit' && amount > 0) {
    await notify(repository, [order.buyerId], {
      kind: 'store_gift', title: `${rupees(amount)} store credit from ${shop} is in your wallet`,
      body: `Agreed in the dispute about ${order.itemName}. It comes off your next order there, and never expires.`, link: '/wallet?tab=gifts',
    });
    await notify(repository, [order.sellerId], {
      kind: 'store_gift', title: `${rupees(amount)} store credit was added to the buyer's wallet`,
      body: `Done automatically for you, as agreed on ${order.itemName}. You have nothing to send.`, link: `/order/${order.id}`,
    });
  }
}
