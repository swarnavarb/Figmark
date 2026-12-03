import {
  BEHAVIOUR_KINDS, BEHAVIOUR_LABELS, behaviourLimit, countBehaviour, warningsFor,
  type BehaviourKind, type BehaviourWarning, type BehaviourWatch,
} from '../../shared/behaviour.js';
import type { Order } from '../../shared/models.js';
import { orderMoney } from '../../shared/payments.js';
import type { getRepository } from './data/index.js';
import { mapLimit } from './data/lot-view.js';
import { loadFeeIndex, loadPricing } from './billing.js';
import { notify } from './functions/notify.js';

/**
 * Warning signs, checked when something that counts happens: a payment claim
 * denied, an unpaid order ended, a waitlist spot lapsed - and, once a day, for
 * refunds left waiting. The standing warnings are kept on the person for the
 * console's list; the person is told once each time one is crossed.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

const counted = (order: Order) => ({ ...order, paidMinor: orderMoney(order).paidMinor });

/** The live counts and limits for one person, for the console's detail. */
export async function behaviourFor(repository: Repo, userId: string, now = Date.now()) {
  const [user, pricing, purchases, sales, listingIds] = await Promise.all([
    repository.getUserById(userId),
    loadPricing(repository),
    repository.listOrdersForBuyer(userId),
    repository.listOrdersForSeller(userId),
    repository.listWaitlistListingIds(userId),
  ]);
  const waitlists = await mapLimit([...new Set(listingIds)], 6, (id) => repository.listWaitlist(id));
  const entries = waitlists.flat().filter((entry) => entry.userId === userId);
  const settings = pricing.behaviour;
  const counts = countBehaviour({
    purchases: purchases.map(counted), sales: sales.map(counted), entries, holds: user?.unpaidHolds ?? [],
  }, settings, now);
  return {
    settings,
    counts,
    rows: BEHAVIOUR_KINDS.map((kind) => ({ kind, ...BEHAVIOUR_LABELS[kind], count: counts[kind], limit: behaviourLimit(settings, kind) })),
  };
}

const TOLD: Record<BehaviourKind, (warning: BehaviourWarning, days: number) => { title: string; body: string; link: string }> = {
  fake_claims: (warning, days) => ({
    title: 'Sellers say payments you reported never arrived',
    body: `${warning.count} times in the last ${days} days you told a seller you had paid and they did not receive it. `
      + 'Only tap "I have sent the payment" once the money has left your account. Figmark\'s team has been told.',
    link: '/purchases',
  }),
  unpaid_orders: (warning, days) => ({
    title: 'Items set aside for you went unpaid',
    body: `${warning.count} times in the last ${days} days a seller held an item for you to pay and the time ran out. `
      + 'Tap Buy only when you are ready to pay. Figmark\'s team has been told.',
    link: '/purchases',
  }),
  waitlist_no_shows: (warning, days) => ({
    title: 'You let held pre-order spots go unpaid',
    body: `${warning.count} times in the last ${days} days a seller accepted you off a waitlist and the spot ran out unpaid. `
      + 'Leave a waitlist if you no longer want the item, so the next buyer gets it. Figmark\'s team has been told.',
    link: '/purchases',
  }),
  unreturned_refunds: (warning, days) => ({
    title: `You owe ${warning.count === 1 ? 'a buyer a refund' : `${warning.count} buyers refunds`}`,
    body: `${warning.count === 1 ? 'A cancelled order has' : `${warning.count} cancelled orders have`} waited more than ${days} days for the money to go back. `
      + 'Send it and record it on the order. Figmark\'s team has been told.',
    link: '/shop?tab=payments',
  }),
};

/**
 * Bring one person's warnings up to date: store the ones standing, and tell
 * them about any newly crossed. Never throws - a warning is never worth
 * failing the action that prompted it.
 */
export async function checkBehaviour(repository: Repo, userId: string, now = Date.now()): Promise<BehaviourWatch | null> {
  try {
    const user = await repository.getUserById(userId);
    if (!user) return null;
    const { settings, counts } = await behaviourFor(repository, userId, now);
    const at = new Date(now).toISOString();
    const was = user.behaviour?.warnings ?? [];
    const warnings = warningsFor(counts, settings, was, at);
    const fresh = warnings.filter((warning) => !was.some((old) => old.kind === warning.kind));
    const same = warnings.length === was.length
      && warnings.every((warning) => was.some((old) => old.kind === warning.kind && old.count === warning.count));
    const watch: BehaviourWatch = { warnings, checkedAt: at };
    if (!same) await repository.updateUser({ ...user, behaviour: watch });
    for (const warning of fresh) {
      const days = warning.kind === 'unreturned_refunds' ? settings.refundOverdueDays : settings.windowDays;
      await notify(repository, [userId], { kind: 'behaviour_warning', ...TOLD[warning.kind](warning, days) });
    }
    return watch;
  } catch {
    return null;
  }
}

/** Note items that were set aside for a buyer and ran out unpaid, then check them. */
export async function noteUnpaidHolds(repository: Repo, holds: readonly { buyerId: string; orderId: string; at: string }[]): Promise<void> {
  for (const buyerId of new Set(holds.map((hold) => hold.buyerId))) {
    try {
      const user = await repository.getUserById(buyerId);
      if (!user) continue;
      const known = new Set((user.unpaidHolds ?? []).map((hold) => hold.orderId + hold.at));
      const fresh = holds.filter((hold) => hold.buyerId === buyerId && !known.has(hold.orderId + hold.at))
        .map(({ orderId, at }) => ({ orderId, at }));
      if (fresh.length === 0) continue;
      await repository.updateUser({ ...user, unpaidHolds: [...(user.unpaidHolds ?? []), ...fresh].slice(-50) });
      await checkBehaviour(repository, buyerId);
    } catch {
      // The next lapse notes it again.
    }
  }
}

/** Once a day: sellers whose refunds have waited too long, and those who have since sent them. */
export async function sweepOverdueRefunds(repository: Repo, now = Date.now()): Promise<number> {
  const index = await loadFeeIndex(repository);
  const warned = await mapLimit(Object.keys(index), 6, async (sellerId) => {
    const before = (await repository.getUserById(sellerId))?.behaviour?.warnings.some((w) => w.kind === 'unreturned_refunds') ?? false;
    const owing = (await repository.listOrdersForSeller(sellerId)).some((order) => order.status === 'payment_reversal_pending');
    if (!before && !owing) return 0;
    const watch = await checkBehaviour(repository, sellerId, now);
    return watch?.warnings.some((w) => w.kind === 'unreturned_refunds') && !before ? 1 : 0;
  });
  return warned.reduce<number>((total, n) => total + n, 0);
}
