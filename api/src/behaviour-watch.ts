import {
  BEHAVIOUR_KINDS, BEHAVIOUR_LABELS, appealIsAutomatic, behaviourLimit, countBehaviour, needsReview, warningsFor,
  type BehaviourDecision, type BehaviourKind, type BehaviourWatch,
} from '../../shared/behaviour.js';
import type { Order, User } from '../../shared/models.js';
import { notifyOperators } from './community.js';
import { orderMoney } from '../../shared/payments.js';
import type { getRepository } from './data/index.js';
import { mapLimit } from './data/lot-view.js';
import { loadFeeIndex, loadPricing } from './billing.js';
import { notify } from './functions/notify.js';
import { bumpOpsStat, resolveOpsAlerts } from './ops-inbox.js';

/**
 * Warning signs, checked when something that counts happens: a payment claim
 * denied, an item set aside left unpaid, a waitlist spot lapsed - and, once a
 * day, for refunds left waiting. The person is warned each time; the operators
 * hear at the limit and decide what follows.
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

/** Where the person goes to put it right. */
const LINK: Record<BehaviourKind, string> = {
  fake_claims: '/purchases', unpaid_orders: '/purchases', waitlist_no_shows: '/purchases', unreturned_refunds: '/shop?tab=payments',
  denied_payments: '/shop?tab=orders',
};

/** What happened, and what to do, in the person's words. */
const WHAT: Record<BehaviourKind, { one: string; many: (n: number) => string; fix: string; risk: string }> = {
  fake_claims: {
    one: 'A seller says a payment you told them you had sent never reached them.',
    many: (n) => `Sellers say ${n} payments you told them you had sent never reached them.`,
    fix: 'Only tap "I have sent the payment" once the money has left your account.',
    risk: 'pausing your buying',
  },
  unpaid_orders: {
    one: 'An item a seller set aside for you ran out before you paid for it.',
    many: (n) => `${n} items sellers set aside for you ran out before you paid for them.`,
    fix: 'Tap Buy only when you are ready to pay.',
    risk: 'pausing your buying',
  },
  waitlist_no_shows: {
    one: 'A seller accepted you off a pre-order waitlist and the time to pay ran out.',
    many: (n) => `${n} times a seller accepted you off a pre-order waitlist and the time to pay ran out.`,
    fix: 'Leave a waitlist if you no longer want the item, so the next buyer gets the spot.',
    risk: 'pausing your buying',
  },
  unreturned_refunds: {
    one: 'A cancelled order is still waiting for its refund.',
    many: (n) => `${n} cancelled orders are still waiting for their refunds.`,
    fix: 'Send the money back and record it on the order.',
    risk: 'pausing your selling',
  },
  denied_payments: {
    one: 'You told a buyer their payment never reached you.',
    many: (n) => `You told ${n} different buyers their payment never reached you.`,
    fix: 'Check your bank or UPI app, including other linked accounts, before saying a payment has not arrived. If buyers really are sending false claims, you are fine: tell Figmark\'s team with an appeal.',
    risk: 'pausing your selling',
  },
};

/** The notice for one more of a kind: a warning below the limit, a review at or over it. */
export function warningNotice(kind: BehaviourKind, fresh: number, count: number, limit: number, days: number) {
  const what = WHAT[kind];
  const over = count >= limit;
  const label = BEHAVIOUR_LABELS[kind].label;
  const when = kind === 'unreturned_refunds' ? `more than ${days} days` : `in the last ${days} days`;
  const tally = kind === 'unreturned_refunds'
    ? `${count === 1 ? 'It has' : `${count} have`} waited ${when}.`
    : `That is ${count} ${when}; the limit is ${limit}.`;
  return {
    title: over ? `Warning: ${label.toLowerCase()} - Figmark's team is reviewing this` : `Warning: ${label.toLowerCase()} (${count} of ${limit})`,
    body: `${fresh === 1 ? what.one : what.many(fresh)} ${tally} ${what.fix} `
      + (over
        ? `Figmark's team has been told and will decide what happens next, which can include ${what.risk}.`
        : `At ${limit}, Figmark's team reviews your account and can decide on ${what.risk}.`),
    link: LINK[kind],
  };
}

/** The notice for a warning taken back, because what earned it was put right. */
export function clearedNotice(kind: BehaviourKind, count: number, limit: number) {
  const label = BEHAVIOUR_LABELS[kind].label.toLowerCase();
  return {
    title: count === 0 ? `Warning cleared: ${label} (0 of ${limit})` : `Warning reduced: ${label} (${count} of ${limit})`,
    body: kind === 'fake_claims'
      ? 'The seller has now confirmed your payment, so the earlier "payment not received" no longer counts against you.'
      : 'What it was about has been put right, so it no longer counts against you.',
    link: LINK[kind],
  };
}

const REVIEW_INDEX_ID = 'behaviour-reviews';

interface ReviewIndexEntry { name: string; at: string }

/** People with warnings the operators have not decided on, for the console's queue. */
export async function loadReviewIndex(repository: Repo): Promise<Record<string, ReviewIndexEntry>> {
  const saved = await repository.getSiteContent(REVIEW_INDEX_ID);
  const pending = (saved?.data as { pending?: Record<string, ReviewIndexEntry> } | undefined)?.pending;
  return pending && typeof pending === 'object' ? pending : {};
}

/** Put someone on the queue, or take them off it, when that changes. */
async function markReview(repository: Repo, userId: string, name: string, waiting: boolean, at: string): Promise<void> {
  const index = await loadReviewIndex(repository);
  if (Boolean(index[userId]) === waiting) return;
  await repository.mutateSiteContent(REVIEW_INDEX_ID, (current) => {
    const pending = { ...((current?.data as { pending?: Record<string, ReviewIndexEntry> } | undefined)?.pending ?? {}) };
    if (waiting) pending[userId] = pending[userId] ?? { name, at };
    else delete pending[userId];
    return { id: REVIEW_INDEX_ID, data: { pending }, updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at };
  });
}

/**
 * Bring one person's warnings up to date. Each new thing that counts warns the
 * person straight away; at or over a limit the operators are told too, and
 * the person waits on the console's queue until an operator decides. Never
 * throws - a warning is never worth failing the action that prompted it.
 *
 * `cause` is the kind the caller has just seen happen: on someone checked for
 * the first time, it is the only one taken as new, so history from before
 * the counts were kept is not warned about all at once.
 */
export async function checkBehaviour(
  repository: Repo, userId: string, now = Date.now(), cause?: BehaviourKind,
): Promise<BehaviourWatch | null> {
  try {
    const user = await repository.getUserById(userId);
    if (!user) return null;
    const { settings, counts } = await behaviourFor(repository, userId, now);
    const at = new Date(now).toISOString();
    const was = user.behaviour ?? null;
    const before = (kind: BehaviourKind) => was?.counts?.[kind]
      ?? (kind === cause ? Math.max(0, counts[kind] - 1) : counts[kind]);
    const warnings = warningsFor(counts, settings, was?.warnings ?? [], at);
    const watch: BehaviourWatch = {
      warnings, checkedAt: at, counts: { ...counts }, review: was?.review ?? null,
      // A waiting appeal and how many have been raised outlive a recount.
      ...(was?.appeal ? { appeal: was.appeal } : {}),
      ...(was?.appeals ? { appeals: was.appeals } : {}),
    };
    const changed = JSON.stringify([was?.warnings ?? [], was?.counts ?? null]) !== JSON.stringify([warnings, watch.counts]);
    if (changed) await repository.updateUser({ ...user, behaviour: watch });

    if (settings.enabled) {
      for (const kind of BEHAVIOUR_KINDS) {
        const fresh = counts[kind] - before(kind);
        // Put right by the very thing the caller saw happen - a payment once
        // turned down, now confirmed - so the warning it earned is taken back
        // and the person is told the count is lower again. Not for counts
        // that only aged out of the window: nobody did anything to say so about.
        if (fresh < 0 && kind === cause && was?.counts?.[kind] !== undefined) {
          await notify(repository, [userId], { kind: 'behaviour_warning', ...clearedNotice(kind, counts[kind], behaviourLimit(settings, kind)) });
          continue;
        }
        if (fresh <= 0) continue;
        const limit = behaviourLimit(settings, kind);
        const days = kind === 'unreturned_refunds' ? settings.refundOverdueDays : settings.windowDays;
        await notify(repository, [userId], { kind: 'behaviour_warning', ...warningNotice(kind, fresh, counts[kind], limit, days) });
        await bumpOpsStat(repository, 'warnings', new Date(now));
        if (counts[kind] >= limit) {
          const label = BEHAVIOUR_LABELS[kind].label;
          await notifyOperators(repository, {
            kind: 'behaviour',
            title: `${user.displayName}: ${label.toLowerCase()} (${counts[kind]}, limit ${limit})`,
            body: `${BEHAVIOUR_LABELS[kind].hint} They have been warned. Open their account to decide what happens next.`,
            link: `users/${encodeURIComponent(userId)}`,
          });
        }
      }
    }
    await markReview(repository, userId, user.displayName, needsReview(watch), at);
    return watch;
  } catch {
    return null;
  }
}

/**
 * An operator's decision on someone's warnings. Pausing uses the same
 * override as the rights panel, so it is lifted there; a final warning or a
 * pause is sent to the person with the operator's note.
 */
export async function decideBehaviour(
  repository: Repo, userId: string, operator: { id: string; email?: string | null },
  decision: BehaviourDecision, note: string,
): Promise<User | null> {
  const user = await repository.getUserById(userId);
  if (!user) return null;
  const at = new Date().toISOString();
  const watch: BehaviourWatch = user.behaviour ?? { warnings: [], checkedAt: at };
  const counts = { ...(watch.counts ?? {}) };
  for (const warning of watch.warnings) counts[warning.kind] = Math.max(counts[warning.kind] ?? 0, warning.count);
  const next: User = {
    ...user,
    // The decision answers any appeal waiting with it.
    behaviour: { ...watch, appeal: null, review: { decision, note, by: operator.id, byEmail: operator.email ?? null, at, counts } },
    updatedAt: at,
  };
  // Looked into and found fine: whatever pause stood is lifted.
  if (decision === 'restore') next.tradeOverride = null;
  if (decision.startsWith('pause_')) {
    const kept = user.tradeOverride;
    next.tradeOverride = {
      buy: decision === 'pause_buying' || decision === 'pause_both' ? 'block' : kept?.buy ?? 'auto',
      sell: decision === 'pause_selling' || decision === 'pause_both' ? 'block' : kept?.sell ?? 'auto',
      reason: note,
      by: operator.id,
      at,
    };
  }
  const saved = await repository.updateUser(next);
  await bumpOpsStat(repository, 'decisions');
  // Decided: the alerts that asked for it are done, for every operator.
  await resolveOpsAlerts(repository, `users/${encodeURIComponent(userId)}`);
  await markReview(repository, userId, user.displayName, false, at);
  if (decision === 'restore') {
    await notify(repository, [userId], {
      kind: 'behaviour_warning',
      title: 'Figmark\'s team looked into it: your buying and selling are back',
      body: note,
      link: '/',
    });
  } else if (decision !== 'none') {
    const paused = decision === 'pause_both' ? 'buying and selling' : decision === 'pause_buying' ? 'buying' : 'selling';
    await notify(repository, [userId], {
      kind: 'behaviour_warning',
      title: decision === 'warn' ? 'A final warning from Figmark\'s team' : `Figmark's team has paused your ${paused}`,
      body: decision === 'warn'
        ? `${note} If it happens again, your buying or selling can be paused.`
        : `${note} If you think it is a mistake, raise an appeal from the notice at the top of the app.`,
      link: decision === 'pause_buying' ? '/purchases' : decision === 'warn' ? '/purchases' : '/shop',
    });
  }
  return saved;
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
      await checkBehaviour(repository, buyerId, Date.now(), 'unpaid_orders');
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
    const watch = await checkBehaviour(repository, sellerId, now, 'unreturned_refunds');
    return watch?.warnings.some((w) => w.kind === 'unreturned_refunds') && !before ? 1 : 0;
  });
  return warned.reduce<number>((total, n) => total + n, 0);
}

/**
 * A warned or paused person raising an appeal. The first one anybody raises is
 * approved straight away: any pause is lifted and the warnings standing are
 * taken as seen, as if the team had handed them back. From the second on,
 * the appeal waits on the team, who investigate both sides and decide.
 */
export async function appealBehaviour(
  repository: Repo, userId: string, text: string,
): Promise<{ refused: string } | { approved: boolean }> {
  const user = await repository.getUserById(userId);
  if (!user) return { refused: 'No such account.' };
  const paused = Boolean(user.tradeOverride && (user.tradeOverride.buy === 'block' || user.tradeOverride.sell === 'block'));
  const watch = user.behaviour ?? null;
  if (!paused && !(watch?.warnings.length)) return { refused: 'There is nothing to appeal.' };
  if (watch?.appeal) return { refused: 'Your appeal is with Figmark\'s team already.' };
  const at = new Date().toISOString();
  const base: BehaviourWatch = watch ?? { warnings: [], checkedAt: at };
  const appeals = (base.appeals ?? 0) + 1;

  if (appealIsAutomatic(watch)) {
    const counts = { ...(base.counts ?? {}) };
    for (const warning of base.warnings) counts[warning.kind] = Math.max(counts[warning.kind] ?? 0, warning.count);
    const note = `First appeal, approved automatically. They wrote: ${text.slice(0, 300)}${text.length > 300 ? '…' : ''}`;
    await repository.updateUser({
      ...user,
      behaviour: { ...base, appeal: null, appeals, review: { decision: 'restore', note, by: 'system', byEmail: null, at, counts } },
      tradeOverride: null,
      updatedAt: at,
    });
    // Nothing is left for the team to decide on what stood today.
    await resolveOpsAlerts(repository, `users/${encodeURIComponent(userId)}`);
    await markReview(repository, userId, user.displayName, false, at);
    await notify(repository, [userId], {
      kind: 'behaviour_warning',
      title: 'Your appeal is approved: your buying and selling are back',
      body: 'This was your first appeal, so it is approved straight away. If it happens again, an appeal goes to Figmark\'s team, who look into both sides before deciding.',
      link: '/',
    });
    return { approved: true };
  }

  await repository.updateUser({ ...user, behaviour: { ...base, appeal: { text, at }, appeals }, updatedAt: at });
  await markReview(repository, userId, user.displayName, true, at);
  await notifyOperators(repository, {
    kind: 'behaviour',
    title: `${user.displayName} raised an appeal (their ${ordinal(appeals)})`,
    body: `"${text.slice(0, 160)}${text.length > 160 ? '…' : ''}" Open their account to investigate and decide.`,
    link: `users/${encodeURIComponent(userId)}`,
  });
  await notify(repository, [userId], {
    kind: 'behaviour_warning',
    title: 'Your appeal is with Figmark\'s team',
    body: 'They will look into it and tell you what they decide.',
    link: '/',
  });
  return { approved: false };
}

function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${tail}`;
}
