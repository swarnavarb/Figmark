import { affiliateCommissionMinor, affiliateStatus } from '../../shared/affiliate.js';
import { creditStoreId, type GiverKind } from '../../shared/billing.js';
import type { ArtistJob, Order, User } from '../../shared/models.js';
import { awaitingBuyerConfirm, isOpenUnpaid, isPlaced, isStopped } from '../../shared/orders.js';
import { creditLeft, rupees } from '../../shared/payments.js';
import { storeCreditLeft, type StoreCredit } from '../../shared/play.js';
import { coverToReturnMinor, storeKey, type ServiceRequest } from '../../shared/service-work.js';
import { STORE_KINDS, storeOf } from '../../shared/service-stores.js';
import { refundPending, refundToSend, type StudioRefund } from '../../shared/studio-refund.js';
import { statementFor } from './billing.js';
import { simulatedMoneyAllowed } from './simulated-money.js';
import { ordersAt } from './data/batch.js';
import type { getRepository } from './data/index.js';
import { giftsFrom } from './functions/billing-routes.js';

/*
 * The unfinished business an account would leave behind if it were deleted:
 * what it still owes other people, which has to be dealt with first, and what
 * other people still owe it, which it may give up.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

export interface AccountHolds {
  /** What other people are waiting on this account for. It cannot be deleted until these are dealt with. */
  owes: string[];
  /** What this account is waiting on others for. Deleting it gives these up. */
  owed: string[];
}

const DAY_MS = 86_400_000;
/** Money sent and never answered for, or a delivery nobody confirmed, stops holding the account after this. */
const UNANSWERED_DAYS = 14;

const since = (at: string | null | undefined, now: number) => Boolean(at) && now - Date.parse(at!) < UNANSWERED_DAYS * DAY_MS;

/** Sent on its way or being made: something of the customer's is with the store, or on the way to them. */
const IN_HAND: ReadonlySet<ServiceRequest['status']> = new Set(['sent_in', 'paid', 'received', 'in_progress', 'arrived', 'billed', 'shipped']);
const OVER: ReadonlySet<ServiceRequest['status']> = new Set(['delivered', 'declined', 'cancelled']);
const JOB_OVER: ReadonlySet<ArtistJob['status']> = new Set(['completed', 'declined', 'cancelled']);

/** Paid for, or in the store's hands: more than a question that can simply be closed. */
const requestUnderWay = (request: ServiceRequest) => !OVER.has(request.status)
  && (IN_HAND.has(request.status) || Boolean(request.payment) || (request.paidParts?.length ?? 0) > 0 || Boolean(request.coverPayment));
const jobUnderWay = (job: ArtistJob) => !JOB_OVER.has(job.status) && job.payments.length > 0;

/** Asked, quoted or agreed, with nothing paid and nothing sent: closed along with the account. */
export const requestIsOpen = (request: ServiceRequest) => !OVER.has(request.status) && !requestUnderWay(request);
export const jobIsOpen = (job: ArtistJob) => !JOB_OVER.has(job.status) && !jobUnderWay(job);

const studioOwes = (refund: StudioRefund | null | undefined, now: number) =>
  refundToSend(refund) || (refundPending(refund) && since(refund!.sentAt, now));

/** A sale the shop still has to see through. */
function saleUnfinished(order: Order, now: number): boolean {
  if (!isPlaced(order) || isStopped(order.status) || order.managerClosure || order.closure) return false;
  if (order.status !== 'delivered') return !order.receivedAt;
  return awaitingBuyerConfirm(order) && since(order.checkpoints?.delivered ?? order.completedAt, now);
}

/** Money of the buyer's the shop still has: to send back, sent and not confirmed yet, or kept as credit. */
function saleOwesMoney(order: Order, now: number): boolean {
  if (!isPlaced(order)) return false;
  if (order.status === 'payment_reversal_pending') return true;
  if (order.status === 'cancelled_reversed' && order.reversal && order.reversal.buyerResponse !== 'received'
    && since(order.reversal.buyerRespondedAt ?? order.reversal.reversedAt, now)) return true;
  return (order.credits ?? []).some((credit) => creditLeft(credit) > 0 && (
    credit.status === 'open' || credit.status === 'held' || credit.status === 'choosing'
    || (credit.status === 'refund_pending' && since(credit.pendingRefund?.sentAt, now))));
}

/** Money on its way back to the buyer. Credit a shop keeps for them is not: it is counted on its own. */
const buyerIsOwed = (order: Order) => order.status === 'payment_reversal_pending'
  || (order.credits ?? []).some((credit) => creditLeft(credit) > 0 && ['open', 'choosing', 'refund_pending'].includes(credit.status));

/** Paid for, or said to be, and not here yet. */
const buyerIsWaiting = (order: Order) => isPlaced(order) && !isStopped(order.status) && order.status !== 'delivered' && !order.receivedAt
  && !order.managerClosure && order.paymentStatus !== 'unpaid';

/** Sent to them, or with them, and not paid for in full. A payment the shop has yet to check is not a debt. */
const buyerOwes = (order: Order) => isPlaced(order) && !order.managerClosure && (isOpenUnpaid(order)
  || (order.status === 'shipped' && !order.closure && (order.paymentStatus === 'unpaid' || order.paymentStatus === 'partially_paid')));

/** Money of theirs a store kept for them as credit, and still has. */
const refundCredit = (credits: readonly StoreCredit[] | undefined, at: (storeId: string) => boolean) => (credits ?? [])
  .filter((credit) => credit.refund && at(credit.storeId))
  .reduce((sum, credit) => sum + storeCreditLeft(credit), 0);

/** Who is still here to be owed anything: an account that closed gave up what it was due. */
async function stillHere(repository: Repo, ids: Iterable<string | null | undefined>): Promise<Set<string>> {
  const asked = [...new Set([...ids].filter((id): id is string => Boolean(id)))];
  return new Set((asked.length > 0 ? await repository.listUsersByIds(asked) : []).map((user) => user.id));
}

const count = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);

export async function accountHolds(repository: Repo, id: string, now = Date.now()): Promise<AccountHolds> {
  const owner: User | null = await repository.getUserById(id);
  const kinds = owner ? STORE_KINDS.filter((kind) => storeOf(owner, kind)) : [];
  const [bought, sold, asked, jobsForMe, ...books] = await Promise.all([
    repository.listOrdersForBuyer(id),
    repository.listOrdersForSeller(id),
    repository.listServiceRequestsBy(id),
    repository.listOrdersCommissionedFrom(id),
    ...kinds.map((kind) => repository.listServiceWork<ServiceRequest>(storeKey(kind, id), 'request', 10_000)),
  ]);
  const requests = books.flat();
  const owes: string[] = [];
  const owed: string[] = [];

  const sales = sold.filter((order) => saleUnfinished(order, now)).length;
  if (sales > 0) {
    owes.push(`${count(sales, 'One order from your shop is', 'orders from your shop are')} not finished. Deliver, reject or cancel ${sales === 1 ? 'it' : 'them'} first.`);
  }
  const owing = sold.filter((order) => saleOwesMoney(order, now));
  const commissions = sold.filter((order) => affiliateStatus(order) === 'earned' && affiliateCommissionMinor(order) > 0);
  const jobsOwing = requests.filter((request) => studioOwes(request.refund, now) || coverToReturnMinor(request) > 0);
  const commissionsOwing = jobsForMe.filter((order) => studioOwes(order.artistJob!.refund, now));
  const here = await stillHere(repository, [
    ...[...owing, ...commissionsOwing].map((order) => order.buyerId), ...commissions.map((order) => order.affiliate!.referrerId),
    ...jobsOwing.map((request) => request.customerId),
  ]);
  const refunds = owing.filter((order) => here.has(order.buyerId)).length;
  if (refunds > 0) {
    owes.push(`Your shop still has money to return on ${count(refunds, 'one order', 'orders')}. Send it back, and give the buyer time to confirm it.`);
  }
  const shares = commissions.filter((order) => here.has(order.affiliate!.referrerId));
  if (shares.length > 0) {
    owes.push(`You owe ${rupees(shares.reduce((sum, order) => sum + affiliateCommissionMinor(order), 0))} in commission on ${count(shares.length, 'one order', 'orders')} `
      + `people brought you. Pay it and mark it paid on ${shares.length === 1 ? 'the order' : 'each order'}.`);
  }
  // Only where they can be paid: a site with no payments yet must not trap an account behind a bill it cannot settle.
  const fees = owner && simulatedMoneyAllowed() ? (await statementFor(repository, owner, now)).owedMinor : 0;
  if (fees > 0) owes.push(`You owe Figmark ${rupees(fees)} in platform fees. Pay them on your Fees page first.`);
  const stores = [...(owner?.sellerProfile ? ['shop' as const] : []), ...kinds] as GiverKind[];
  const storeIds = stores.map((kind) => creditStoreId(kind, id));
  const holders = (await repository.listUsersByIds(await repository.listUserIdsWithRefundCredit(storeIds))).filter((user) => user.id !== id);
  const kept = holders.reduce((sum, user) => sum + refundCredit(user.storeCredits, (storeId) => storeIds.includes(storeId)), 0);
  if (kept > 0) {
    owes.push(`${count(holders.length, 'One customer still has', 'customers still have')} ${rupees(kept)} of refund money with you as store credit. `
      + 'Pay it back under Pay or credit someone, on your Refunds page.');
  }
  // Said to be paid back, and they have not answered yet.
  const unanswered = (await giftsFrom(repository, id)).filter((gift) => gift.fromCredit && gift.status === 'sent' && since(gift.at, now));
  const answering = await stillHere(repository, unanswered.map((gift) => gift.recipientId));
  const asking = unanswered.filter((gift) => answering.has(gift.recipientId)).length;
  if (asking > 0) owes.push(`${count(asking, 'One customer has', 'customers have')} not said yet whether the credit you paid back arrived. Give them time to confirm it.`);
  const debts = bought.filter(buyerOwes).length;
  if (debts > 0) {
    owes.push(`You have ${count(debts, 'one order', 'orders')} sent to you and not fully paid for. Pay the rest first.`);
  }
  const jobs = requests.filter(requestUnderWay).length + jobsForMe.filter((order) => jobUnderWay(order.artistJob!)).length;
  if (jobs > 0) {
    owes.push(`${count(jobs, 'One job your studio or forwarding store took on is', 'jobs your studio or forwarding store took on are')} not finished. Complete or cancel ${jobs === 1 ? 'it' : 'them'} first.`);
  }
  // An order placed without an account names nobody to be gone.
  const jobRefunds = jobsOwing.filter((request) => !request.customerId || here.has(request.customerId)).length
    + commissionsOwing.filter((order) => here.has(order.buyerId)).length;
  if (jobRefunds > 0) {
    owes.push(`You owe a customer money back on ${count(jobRefunds, 'one cancelled job', 'cancelled jobs')}. Send it, and give them time to confirm it.`);
  }
  const bills = asked.filter((request) => request.status === 'billed').length;
  if (bills > 0) owes.push(`You have ${count(bills, 'one parcel', 'parcels')} waiting on your payment. Pay for ${bills === 1 ? 'it' : 'them'} first.`);

  const waiting = bought.filter(buyerIsWaiting).length
    + asked.filter((request) => request.status !== 'billed' && requestUnderWay(request)).length
    + bought.filter((order) => order.artistJob && jobUnderWay(order.artistJob)).length;
  if (waiting > 0) owed.push(`${count(waiting, 'One thing you paid for has', 'things you paid for have')} not reached you yet.`);
  const back = bought.filter(buyerIsOwed).length
    + asked.filter((request) => refundPending(request.refund) || coverToReturnMinor(request) > 0).length
    + bought.filter((order) => refundPending(order.artistJob?.refund)).length;
  if (back > 0) owed.push(`Money is still on its way back to you for ${count(back, 'one cancelled order', 'cancelled orders')}.`);
  // Kept as store credit, or on an order for the next one: either way it goes with the account.
  const credit = refundCredit(owner?.storeCredits, () => true)
    + bought.flatMap((order) => order.credits ?? []).filter((entry) => entry.status === 'held').reduce((sum, entry) => sum + creditLeft(entry), 0);
  if (credit > 0) owed.push(`You have ${rupees(credit)} of refund money kept as store credit.`);
  const earned = (await ordersAt(repository, owner?.affiliateOrderIds ?? []))
    .filter((order): order is Order => Boolean(order && order.affiliate?.referrerId === id && ['pending', 'earned'].includes(affiliateStatus(order))))
    .reduce((sum, order) => sum + affiliateCommissionMinor(order), 0);
  if (earned > 0) owed.push(`You are owed ${rupees(earned)} in commission that has not been paid to you yet.`);
  return { owes, owed };
}
