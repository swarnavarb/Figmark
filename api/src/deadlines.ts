import { studioCrew, studioJobsLink, studioRequestLink } from './studio-refunds.js';
import type { StudioRefund } from '../../shared/studio-refund.js';
import {
  jobWorkStart, orderDueStage, refundReminderDue, requestWorkStart, toldStage, workDueStage,
} from '../../shared/deadlines.js';
import type { Order } from '../../shared/models.js';
import { isDispatched } from '../../shared/orders.js';
import { creditLeft, reversalCredit, rupees } from '../../shared/payments.js';
import type { ServiceRequest } from '../../shared/service-work.js';
import { loadPricing } from './billing.js';
import type { getRepository } from './data/index.js';
import { notify, orderNames, storeCrew, type NoticeDraft } from './functions/notify.js';

/**
 * Telling people before a deadline passes, and once when it has. Run by the
 * clock (clocks.ts), once a day each.
 *
 * Each order carries what was already said about its date. That is written
 * before the notice goes, so a run that dies halfway misses one rather than
 * sending it twice.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

const day = (iso: string | number) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
const orderLink = (order: Pick<Order, 'id'>) => `/order/${encodeURIComponent(order.id)}`;

/** One notice when it is about one order; one that counts them when there are more. */
async function tellAll(
  repository: Repo, rows: Map<string, { audience: string[]; drafts: NoticeDraft[] }>, many: (count: number) => Omit<NoticeDraft, 'kind'>,
): Promise<void> {
  for (const { audience, drafts } of rows.values()) {
    const first = drafts[0]!;
    await notify(repository, audience, drafts.length === 1 ? first : {
      kind: first.kind, ...many(drafts.length), body: `${drafts.slice(0, 3).map((draft) => draft.title).join('. ')}${drafts.length > 3 ? `. And ${drafts.length - 3} more` : ''}.`,
    });
  }
}

function put(rows: Map<string, { audience: string[]; drafts: NoticeDraft[] }>, key: string, audience: string[], draft: NoticeDraft): void {
  const row = rows.get(key) ?? { audience, drafts: [] };
  row.drafts.push(draft);
  rows.set(key, row);
}

/** Orders near or past the day they were promised by: the shop shortly before, both sides once late. */
export async function sweepDueOrders(repository: Repo, now = Date.now()): Promise<number> {
  const soon = new Map<string, { audience: string[]; drafts: NoticeDraft[] }>();
  const lateShop: typeof soon = new Map();
  const lateBuyer: typeof soon = new Map();
  const { limits } = await loadPricing(repository);
  let told = 0;
  for (const order of await repository.listOrdersAwaitingDelivery()) {
    const owed = orderDueStage(order, now, limits.orderDueDays);
    if (!owed) continue;
    try {
      await repository.updateOrder({ ...order, dueTold: toldStage(order.dueTold, owed.due, owed.stage, new Date(now).toISOString()) });
    } catch {
      continue; // Somebody is changing it this moment: the next run looks again.
    }
    told += 1;
    const [named, seller] = await Promise.all([orderNames(repository, order), repository.getUserById(order.sellerId)]);
    const crew = seller ? storeCrew(seller, 'lots') : [order.sellerId];
    const sent = isDispatched(order);
    if (owed.stage === 'soon') {
      put(soon, order.sellerId, crew, {
        kind: 'order_due', title: `Due by ${day(owed.due)}: ${order.itemName}`,
        body: sent ? `Check with the courier that it will reach ${named.buyer} in time.` : `${named.buyer} was promised it by then. Dispatch it now, or tell them about a delay.`,
        link: orderLink(order),
      });
    } else {
      put(lateShop, order.sellerId, crew, {
        kind: 'order_due', title: `Late: ${order.itemName} was due ${day(owed.due)}`,
        body: `${named.buyer} has been told it is late. ${sent ? 'Chase the courier and send them an update.' : 'Dispatch it, or message them with a new date.'} It counts against your on-time record until it arrives.`,
        link: orderLink(order),
      });
      put(lateBuyer, order.buyerId, [order.buyerId], {
        kind: 'order_due', title: `${order.itemName} is running late`,
        body: `It was due by ${day(owed.due)}. ${named.shop} has been reminded. Message them for an update; if it has already come, mark it received.`,
        link: orderLink(order),
      });
    }
  }
  await tellAll(repository, soon, (n) => ({ title: `${n} orders are due soon`, body: '', link: '/shop?tab=orders' }));
  await tellAll(repository, lateShop, (n) => ({ title: `${n} orders are past their promised date`, body: '', link: '/shop?tab=orders' }));
  await tellAll(repository, lateBuyer, (n) => ({ title: `${n} of your orders are running late`, body: '', link: '/purchases' }));
  return told;
}

/** Refunds not sent yet: early on, and just before they count as a warning sign. */
export async function sweepRefundReminders(repository: Repo, now = Date.now()): Promise<number> {
  const { behaviour, limits } = await loadPricing(repository);
  let told = 0;
  for (const order of await repository.listOrdersOwingRefund()) {
    const reversal = order.reversal;
    if (!reversal || reversal.reversedAt) continue;
    const stage = refundReminderDue(reversal.initiatedAt, reversal.remindedDay, behaviour.refundOverdueDays, now, limits);
    // Part of it may have been sent or spent already: only what is left is owed.
    const credit = reversalCredit(order);
    if (credit?.status === 'refund_pending') continue;
    const owedMinor = credit ? creditLeft(credit) : reversal.amountMinor;
    if (stage === null || owedMinor <= 0) continue;
    try {
      await repository.updateOrder({ ...order, reversal: { ...reversal, remindedDay: stage } });
    } catch {
      continue;
    }
    const named = await orderNames(repository, order);
    const by = day(Date.parse(reversal.initiatedAt) + behaviour.refundOverdueDays * 86_400_000);
    await notify(repository, [order.sellerId], {
      kind: 'refund_due',
      title: `${rupees(owedMinor)} is still owed to ${named.buyer}`,
      body: `${order.itemName} was cancelled on ${day(reversal.initiatedAt)}. Send the money back and record it on the order${behaviour.enabled ? ` before ${by}, or it counts as a warning on your account` : ` by ${by}`}.`,
      link: orderLink(order),
    });
    told += 1;
  }
  return told;
}

/** The same for artists who cancelled something paid for and have not sent the money back. */
export async function sweepStudioRefunds(repository: Repo, now = Date.now()): Promise<number> {
  const { behaviour, limits } = await loadPricing(repository);
  let told = 0;
  const remind = async (refund: StudioRefund, ownerId: string, what: string, customer: string, link: string, save: (next: StudioRefund) => Promise<unknown>) => {
    const stage = refundReminderDue(refund.startedAt, refund.remindedDay, behaviour.refundOverdueDays, now, limits);
    if (stage === null) return;
    try {
      await save({ ...refund, remindedDay: stage });
    } catch {
      return;
    }
    const owner = await repository.getUserById(ownerId);
    if (!owner) return;
    const by = day(Date.parse(refund.startedAt) + behaviour.refundOverdueDays * 86_400_000);
    await notify(repository, studioCrew(owner), {
      kind: 'refund_due', title: `${rupees(refund.amountMinor)} is still owed to ${customer}`,
      body: `You cancelled ${what} on ${day(refund.startedAt)}. Send the money back and attach the proof on the order${behaviour.enabled ? ` before ${by}, or it counts as a warning on your account` : ` by ${by}`}.`,
      link,
    });
    told += 1;
  };
  for (const row of await repository.listRequestsOwingRefund()) {
    await remind(row.refund!, row.ownerId, row.title || row.subject?.label || row.number, row.customerName, studioRequestLink(row),
      (refund) => repository.saveServiceWork({ ...row, refund }));
  }
  for (const order of await repository.listCommissionsOwingRefund()) {
    const job = order.artistJob!;
    await remind(job.refund!, job.artistId, `${job.offeringName} · ${order.itemName}`, (await orderNames(repository, order)).buyer, studioJobsLink(job.artistId),
      (refund) => repository.updateOrder({ ...order, artistJob: { ...job, refund } }));
  }
  return told;
}

/** Studio work near or past the finish date it was quoted with. */
export async function sweepStudioWork(repository: Repo, now = Date.now()): Promise<number> {
  const at = new Date(now).toISOString();
  const { workDueDays } = (await loadPricing(repository)).limits;
  let told = 0;
  const say = async (stage: 'soon' | 'late', due: string, what: string, studio: { name: string; crew: string[]; link: string }, customer: { id: string | null; name: string; link: string; kind: NoticeDraft['kind'] }) => {
    told += 1;
    await notify(repository, studio.crew, stage === 'soon' ? {
      kind: customer.kind, title: `Finish by ${day(due)}: ${what}`,
      body: `You told ${customer.name} it would be ready by then. If it needs longer, tell them today.`, link: studio.link,
    } : {
      kind: customer.kind, title: `Late: ${what} was due ${day(due)}`,
      body: `${customer.name} has been told it is late. Send them a new date and a photo of where it stands.`, link: studio.link,
    });
    if (stage === 'late') {
      await notify(repository, [customer.id], {
        kind: customer.kind, title: `${what} is taking longer than planned`,
        body: `${studio.name} said it would be ready by ${day(due)}. They have been reminded; message them for an update.`, link: customer.link,
      });
    }
  };

  for (const row of await repository.listStudioWorkInHand()) {
    const owed = workDueStage(requestWorkStart(row), row.turnaroundDays, row.dueTold, now, workDueDays);
    if (!owed) continue;
    const next: ServiceRequest = { ...row, dueTold: toldStage(row.dueTold, owed.due, owed.stage, at) };
    try {
      await repository.saveServiceWork(next);
    } catch {
      continue;
    }
    const owner = await repository.getUserById(row.ownerId);
    const team = (owner?.artistProfile?.team ?? []).filter((member) => member.rights.includes('work')).map((member) => member.userId);
    await say(owed.stage, owed.due, row.title || row.subject?.label || row.number,
      { name: row.storeName, crew: [row.ownerId, ...team], link: `/services/store/artist/${row.ownerId}?tab=requests&r=${row.id}` },
      { id: row.customerId, name: row.customerName, link: `/services/requests/artist/${row.ownerId}/${row.id}`, kind: 'service_store' });
  }

  for (const order of await repository.listOrdersWithStudioWork()) {
    const job = order.artistJob!;
    const owed = workDueStage(jobWorkStart(job), job.turnaroundDays, job.dueTold, now, workDueDays);
    if (!owed) continue;
    try {
      await repository.updateOrder({ ...order, artistJob: { ...job, dueTold: toldStage(job.dueTold, owed.due, owed.stage, at) } });
    } catch {
      continue;
    }
    const named = await orderNames(repository, order);
    await say(owed.stage, owed.due, `${job.offeringName} · ${order.itemName}`,
      { name: job.artistName, crew: [job.artistId], link: `/services/store/artist/${job.artistId}` },
      { id: order.buyerId, name: named.buyer, link: orderLink(order), kind: 'commission' });
  }
  return told;
}
