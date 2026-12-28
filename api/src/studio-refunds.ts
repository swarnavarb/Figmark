import type { Order, User } from '../../shared/models.js';
import { rightsIn, storeOf } from '../../shared/service-stores.js';
import type { ServiceRequest } from '../../shared/service-work.js';
import { refundUnsent, type StudioRefund } from '../../shared/studio-refund.js';
import { rupees } from '../../shared/payments.js';
import type { getRepository } from './data/index.js';
import { notify } from './functions/notify.js';
import { dropPublicCopy, keepUploadedProof, type ProofOwner } from './storage/proofs.js';

/**
 * An artist sending back what was paid on an order they cancelled.
 *
 * The same rules as a shop's refund (order-routes `submitReversal`), shared by
 * studio orders and by commissions on something bought from a shop: nothing is
 * marked sent until the customer has said where to send it and there is proof.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;
type Refusal = { refusal: [status: number, code: string, message: string] };

/** The artist and whoever on their team works the orders. */
export function studioCrew(owner: User): string[] {
  return [owner.id, ...(storeOf(owner, 'artist')?.team ?? [])
    .filter((member) => rightsIn(owner, 'artist', member.userId).includes('work')).map((member) => member.userId)];
}

/** The refund as sent, or why it cannot be marked so. `sent` runs once the order is saved. */
export async function sendRefund(
  repository: Repo, refund: StudioRefund, customerId: string, proof: ProofOwner, by: string,
  input: { reference: string; screenshotUrl?: unknown }, at: string,
): Promise<Refusal | { refund: StudioRefund; sent: () => Promise<unknown> }> {
  const customer = await repository.getUserById(customerId);
  if (!customer?.reversalDetails) {
    return { refusal: [409, 'buyer_details_missing', 'They have not said where to send it yet. Ask them first.'] };
  }
  if (!input.screenshotUrl) return { refusal: [400, 'no_screenshot', 'Attach a screenshot of the transfer. The transaction reference is optional.'] };
  const shot = await keepUploadedProof(input.screenshotUrl, proof, by);
  if (!shot) return { refusal: [400, 'bad_photo', 'That screenshot did not upload properly - attach it again.'] };
  return {
    refund: { ...refund, sentAt: at, sentBy: by, reference: input.reference || null, screenshotUrl: shot, answer: null, answeredAt: null },
    sent: () => dropPublicCopy(input.screenshotUrl, by),
  };
}

/** How long after asking where a refund goes before a shop or studio may ask again. */
export const ASK_AGAIN_MS = 6 * 3_600_000;

/** Asks the customer where to send it. Refused when they have said, or were asked a moment ago. */
export async function askForDetails(
  repository: Repo, refund: StudioRefund, customerId: string, at: string,
): Promise<Refusal | { refund: StudioRefund }> {
  if ((await repository.getUserById(customerId))?.reversalDetails) {
    return { refusal: [409, 'has_details', 'They have already said where to send it. Refresh to see it.'] };
  }
  if (refund.askedAt && Date.parse(at) - Date.parse(refund.askedAt) < ASK_AGAIN_MS) {
    return { refusal: [409, 'asked_already', 'You asked them a little while ago. Give them time to answer, or message them.'] };
  }
  return { refund: { ...refund, askedAt: at } };
}

/** "Where should it go?", to a customer who has never said. */
export function tellNeedsDetails(repository: Repo, customerId: string, studio: string, what: string, amountMinor: number): Promise<unknown> {
  return notify(repository, [customerId], {
    kind: 'reversal_details_needed', title: `Tell ${studio} where to send your ${rupees(amountMinor)}`,
    body: `Add your payment reversal details so the refund for ${what} can go out.`, link: '/wallet?tab=details',
  });
}

/** One refund as the customer's wallet lists it. */
export interface StudioRefundRow { id: string; studio: string; title: string; link: string; refund: StudioRefund }

/** Every refund an artist owes or has sent this customer. */
export async function studioRefundsFor(repository: Repo, customerId: string, orders: readonly Order[]): Promise<StudioRefundRow[]> {
  const requests = await repository.listServiceRequestsBy(customerId);
  return [
    ...requests.filter((row) => row.refund).map((row) => ({
      id: row.id, studio: row.storeName, title: row.title || row.subject?.label || row.number,
      link: `/services/requests/${row.kind}/${row.ownerId}/${row.id}`, refund: row.refund!,
    })),
    ...orders.filter((order) => order.artistJob?.refund).map((order) => ({
      id: `job_${order.id}`, studio: order.artistJob!.artistName, title: `${order.artistJob!.offeringName} · ${order.itemName}`,
      link: `/order/${encodeURIComponent(order.id)}`, refund: order.artistJob!.refund!,
    })),
  ].sort((a, b) => b.refund.startedAt.localeCompare(a.refund.startedAt));
}

export const studioRequestLink = (row: Pick<ServiceRequest, 'ownerId' | 'id'>) => `/services/store/artist/${row.ownerId}?tab=requests&r=${row.id}`;
export const studioJobsLink = (artistId: string) => `/services/store/artist/${artistId}?tab=work`;

/** The customer has said where to send their money: every artist who owes them some is told. */
export async function tellStudiosDetailsReady(repository: Repo, customer: User, orders: readonly Order[]): Promise<number> {
  const owed = [
    ...(await repository.listServiceRequestsBy(customer.id)).filter((row) => refundUnsent(row.refund))
      .map((row) => ({ ownerId: row.ownerId, amountMinor: row.refund!.amountMinor, what: row.title || row.subject?.label || row.number, link: studioRequestLink(row) })),
    ...orders.filter((order) => refundUnsent(order.artistJob?.refund))
      .map((order) => ({ ownerId: order.artistJob!.artistId, amountMinor: order.artistJob!.refund!.amountMinor, what: order.itemName, link: studioJobsLink(order.artistJob!.artistId) })),
  ];
  for (const row of owed) {
    const owner = await repository.getUserById(row.ownerId);
    if (!owner) continue;
    await notify(repository, studioCrew(owner), {
      kind: 'reversal_details_updated', title: `${customer.displayName} said where to send their ${rupees(row.amountMinor)}`,
      body: `${row.what} · you can send the refund now`, link: row.link,
    });
  }
  return owed.length;
}
