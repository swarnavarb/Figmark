import type { MoneyBack, DisputePurchase } from '../../shared/disputes.js';
import { settlementOptions } from '../../shared/disputes.js';
import type { Dispute, Listing, Order } from '../../shared/models.js';
import { PAYMENT_KIND_LABELS, REFUND_ORIGIN_LABELS, creditLeft, methodOf, orderMoney } from '../../shared/payments.js';
import { goodsMinor, liveAddOns, shippingNotYetDueMinor } from '../../shared/service-stores.js';
import type { getRepository } from './data/index.js';
import { GIFTS_IN_PREFIX, loadGifts } from './functions/billing-routes.js';
import { claimForList } from './storage/proofs.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * The purchase a dispute is about, as all three of them see it: what was
 * bought, what it cost, what was paid, and everything given back - so a
 * community manager decides on the money as it stands, not as either side
 * tells it. Read fresh every time: a refund sent mid-dispute shows at once.
 */
export async function disputePurchase(repository: Repo, dispute: Dispute, order: Order, viewerId: string): Promise<DisputePurchase> {
  const [listing, gifts] = await Promise.all([
    repository.getListing(order.listingId),
    loadGifts(repository, `${GIFTS_IN_PREFIX}${order.buyerId}`),
  ]);
  const money = orderMoney(order);
  const claim = claimForList(order);

  const back: Omit<MoneyBack, 'during'>[] = [];
  for (const credit of order.credits ?? []) {
    const why = credit.reason || REFUND_ORIGIN_LABELS[credit.origin ?? 'overpaid'];
    const log = credit.refundLog ?? [];
    for (const entry of log) {
      back.push({
        id: entry.id, at: entry.sentAt, why, reference: entry.reference, proofUrl: entry.screenshotUrl ?? null, onOrder: true,
        ...(entry.storeCreditMinor
          ? { kind: 'store_credit', amountMinor: entry.storeCreditMinor, status: 'credited' }
          : { kind: 'refund', amountMinor: entry.amountMinor, status: entry.status }),
      });
    }
    // Refunded before each return was logged.
    if (!log.length && credit.refundedMinor > 0) {
      back.push({ id: `${credit.id}:sent`, at: credit.refundedAt ?? credit.createdAt, why, reference: null, proofUrl: null, onOrder: true,
        kind: 'refund', amountMinor: credit.refundedMinor, status: 'received' });
    }
    for (const [index, moved] of (credit.applications ?? []).entries()) {
      back.push({ id: `${credit.id}:moved${index}`, at: moved.at, why: `Put towards ${moved.itemName}`, reference: null, proofUrl: null, onOrder: true,
        kind: 'moved', amountMinor: moved.amountMinor, status: 'credited' });
    }
    const left = creditLeft(credit) - (credit.pendingRefund?.amountMinor ?? 0);
    if (left > 0) {
      back.push({ id: `${credit.id}:left`, at: credit.createdAt, why, reference: null, proofUrl: null, onOrder: true,
        kind: 'refund', amountMinor: left, status: credit.status === 'held' ? 'kept' : credit.status === 'choosing' ? 'choosing' : 'owed' });
    }
  }
  // Cancelled and reversed before reversals were kept with the refunds.
  if (order.reversal?.reversedAt && !(order.credits ?? []).some((credit) => credit.origin === 'cancelled')) {
    back.push({ id: 'reversal', at: order.reversal.reversedAt, why: order.reversal.reasonForCancel, reference: order.reversal.reference,
      proofUrl: null, onOrder: true, kind: 'refund', amountMinor: order.reversal.amountMinor, status: order.reversal.buyerResponse ?? 'awaiting' });
  }
  if (dispute.release && dispute.release.toBuyerMinor > 0) {
    back.push({ id: 'release', at: dispute.release.requestedAt, why: 'Held payment released by the community manager',
      reference: dispute.release.gatewayRef, proofUrl: null, onOrder: true, kind: 'refund', amountMinor: dispute.release.toBuyerMinor, status: 'received' });
  }
  // What the shop gave this buyer by hand since they bought: against this
  // order, or against none in particular, which is said so.
  for (const gift of gifts) {
    if (gift.giverKind !== 'shop' || gift.ownerId !== order.sellerId) continue;
    if (gift.orderId ? gift.orderId !== order.id : gift.at < (order.placedAt ?? order.createdAt)) continue;
    back.push({ id: gift.id, at: gift.at, why: gift.reason, reference: gift.reference ?? gift.gatewayRef, proofUrl: null, onOrder: Boolean(gift.orderId),
      kind: gift.method === 'credit' ? 'store_credit' : 'refund', amountMinor: gift.amountMinor, status: gift.status === 'sent' ? 'awaiting' : gift.status });
  }

  const lines = [
    { label: order.quantity > 1 ? `Items (${order.quantity})` : 'Item', amountMinor: goodsMinor(order) },
    { label: 'Offers', amountMinor: -(order.offerDiscountMinor ?? 0) },
    { label: 'Loyalty', amountMinor: -(order.loyaltyOffMinor ?? 0) },
    { label: 'Shipping', amountMinor: (order.shippingMinor ?? 0) - shippingNotYetDueMinor(order) },
    ...liveAddOns(order).map((addOn) => ({ label: addOn.planName, amountMinor: addOn.premiumMinor })),
  ].filter((line, index) => index === 0 || line.amountMinor !== 0);

  return {
    itemName: order.itemName,
    link: listing && canOpen(listing, viewerId) ? `/listing/${listing.id}` : null,
    photoUrl: listing?.photos?.[0]?.thumbUrl ?? listing?.photos?.[0]?.url ?? null,
    condition: order.condition,
    quantity: order.quantity,
    unitPriceMinor: order.unitPriceMinor,
    boughtAt: order.placedAt ?? order.createdAt,
    method: methodOf(order),
    protectionFeeMinor: order.protection?.feeMinor ?? null,
    lines,
    totalMinor: money.totalMinor,
    paidMinor: money.paidMinor,
    outstandingMinor: money.outstandingMinor,
    payments: (order.payments ?? []).filter((payment) => payment.kind !== 'refund').map((payment) => ({
      id: payment.id, at: payment.at, label: PAYMENT_KIND_LABELS[payment.kind], amountMinor: payment.amountMinor, reference: payment.reference,
    })),
    claim: claim ? {
      at: claim.claimedAt, amountMinor: claim.amountMinor ?? null, reference: claim.reference, proofUrl: claim.screenshot,
      decision: claim.decision, reason: claim.decidedReason,
    } : null,
    back: back.map((entry) => ({ ...entry, during: entry.at >= dispute.createdAt })).sort((a, b) => a.at.localeCompare(b.at)),
    settle: settlementOptions(dispute, order),
  };
}

/** A private deal opens only for the buyer it was made for and its shop. */
function canOpen(listing: Listing, viewerId: string): boolean {
  return !listing.privateFor || [listing.privateFor, listing.sellerId].includes(viewerId);
}
