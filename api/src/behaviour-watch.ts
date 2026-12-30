import { clip } from '../../shared/clip.js';
import {
  APPEAL_ATTACHMENTS_MAX, BEHAVIOUR_KINDS, BEHAVIOUR_LABELS, FREE_APPEAL_REVIEW_MINUTES, appealIsFree, behaviourLimit,
  countBehaviour, needsReview, sameItemAgain, warningsFor,
  type AppealAttachment, type BehaviourAppeal, type BehaviourDecision, type BehaviourKind, type BehaviourWatch,
} from '../../shared/behaviour.js';
import { inDays } from '../../shared/disputes.js';
import type { Order, User } from '../../shared/models.js';
import { availableManagers, feeGst, feeNow, managerName, notifyOperators, pickManager, quoteFee, saveCharged } from './community.js';
import { marketSettings } from './settings.js';
import { orderMoney } from '../../shared/payments.js';
import type { getRepository } from './data/index.js';
import { mapLimit } from './data/lot-view.js';
import { loadFeeIndex, loadPricing } from './billing.js';
import { notify } from './functions/notify.js';
import { bumpOpsStat, noteWarningSent, resolveOpsAlerts } from './ops-inbox.js';
import { alone, logError } from './log.js';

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
  const studioRefunds = user?.artistProfile ? [
    ...(await repository.listRequestsOwingRefund(userId)).map((row) => row.refund!.startedAt),
    ...(await repository.listCommissionsOwingRefund(userId)).map((order) => order.artistJob!.refund!.startedAt),
  ] : [];
  const waitlists = await mapLimit([...new Set(listingIds)], 6, (id) => repository.listWaitlist(id));
  const entries = waitlists.flat().filter((entry) => entry.userId === userId);
  const settings = pricing.behaviour;
  const counts = countBehaviour({
    purchases: purchases.map(counted), sales: sales.map(counted), entries, holds: user?.unpaidHolds ?? [], studioRefunds,
  }, settings, now);
  return {
    /** Refunds owed by their studio and none by a shop of theirs: the warning opens the studio. */
    studioOwes: studioRefunds.length > 0 && !sales.some((order) => order.status === 'payment_reversal_pending'),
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
    fix: 'Buy the same item and this warning is removed. Tap Buy only when you are ready to pay.',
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
export function clearedNotice(kind: BehaviourKind, count: number, limit: number, item?: string) {
  const label = BEHAVIOUR_LABELS[kind].label.toLowerCase();
  return {
    title: count === 0 ? `Warning cleared: ${label} (0 of ${limit})` : `Warning reduced: ${label} (${count} of ${limit})`,
    body: kind === 'fake_claims'
      ? 'The seller has now confirmed your payment, so the earlier "payment not received" no longer counts against you.'
      : kind === 'unpaid_orders'
        ? `You went on to buy ${item ?? 'the item'}, so the time it ran out before you paid no longer counts against you.`
      : 'What it was about has been put right, so it no longer counts against you.',
    link: LINK[kind],
  };
}

/** Nothing of a kind stands any more: its unread warnings stop alarming the bell. */
async function readWarnings(repository: Repo, userId: string, kind: BehaviourKind): Promise<void> {
  const about = `Warning: ${BEHAVIOUR_LABELS[kind].label.toLowerCase()}`;
  const readAt = new Date().toISOString();
  const rows = (await repository.listNotifications(userId, 100))
    .filter((row) => row.kind === 'behaviour_warning' && row.readAt === null && row.title.startsWith(about));
  await Promise.all(rows.map((row) => repository.saveNotification({ ...row, readAt, updatedAt: readAt })));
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
    const { settings, counts, studioOwes } = await behaviourFor(repository, userId, now);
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
          if (counts[kind] === 0) await readWarnings(repository, userId, kind);
          continue;
        }
        if (fresh <= 0) continue;
        const limit = behaviourLimit(settings, kind);
        const days = kind === 'unreturned_refunds' ? settings.refundOverdueDays : settings.windowDays;
        const notice = { ...warningNotice(kind, fresh, counts[kind], limit, days),
          ...(kind === 'unreturned_refunds' && studioOwes ? { link: `/services/store/artist/${userId}?tab=requests` } : {}) };
        await notify(repository, [userId], { kind: 'behaviour_warning', ...notice });
        await noteWarningSent(repository, userId, notice, new Date(now));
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
 *
 * Also how an appeal is answered - by an operator, by the community manager
 * assigned to a paid one, or by the clock on a free one. `recorded` replaces
 * the note kept on the console when it should say more than the person is
 * told; `appealNote` is what a person whose appeal is turned down is sent.
 */
export async function decideBehaviour(
  repository: Repo, userId: string, operator: { id: string; email?: string | null },
  decision: BehaviourDecision, note: string, recorded?: string, appealNote?: string,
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
    behaviour: { ...watch, appeal: null, review: { decision, note: recorded ?? note, by: operator.id, byEmail: operator.email ?? null, at, counts } },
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
  const appeal = watch.appeal ?? null;
  if (appeal?.reviewAt) await noteFreeAppeal(repository, userId, null);
  await bumpOpsStat(repository, 'decisions');
  // Decided: the alerts that asked for it are done, for every operator.
  await resolveOpsAlerts(repository, `users/${encodeURIComponent(userId)}`);
  await markReview(repository, userId, user.displayName, false, at);
  // Who answered an appeal, as the person is told: the manager on a paid one, Figmark otherwise.
  const who = appeal?.managerName ?? 'Figmark';
  if (decision === 'restore') {
    await notify(repository, [userId], {
      kind: 'behaviour_warning',
      title: appeal ? `${who} reviewed your appeal: your buying and selling are back` : 'Figmark\'s team looked into it: your buying and selling are back',
      body: note,
      link: '/',
    });
  } else if (decision === 'none' && appeal) {
    await notify(repository, [userId], {
      kind: 'behaviour_warning',
      title: `${who} reviewed your appeal: things stay as they are`,
      body: appealNote || 'After looking into it, nothing changes for now.',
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

type UnpaidHold = NonNullable<User['unpaidHolds']>[number];

/** Whether this order is the buyer going on to buy what that lapsed hold was for. */
async function boughtBy(repository: Repo, hold: UnpaidHold, order: Order): Promise<boolean> {
  if (hold.orderId === order.id) return true;
  if (!order.placedAt || order.placedAt <= hold.at) return false;
  const { listingId } = hold;
  if (!listingId) {
    // Noted before the item was kept with it, so what it was for cannot be told
    // for certain. The doubt goes to the buyer: paying the same shop makes up
    // for it, or paying anybody once that checkout is gone, as an edit leaves it.
    const checkout = await repository.getOrder(hold.orderId);
    return !checkout || checkout.sellerId === order.sellerId;
  }
  if (listingId === order.listingId) return true;
  const bought = await repository.getListing(order.listingId);
  if (!bought) return false;
  const held = await repository.getListing(listingId);
  if (held) return sameItemAgain(held, bought);
  // Deleted, and sent again as a new deal: what was kept of it still says what it was.
  const { sellerId, title } = hold;
  return Boolean(sellerId && title && sameItemAgain({ id: listingId, sellerId, title }, bought));
}

/**
 * A buyer paid for something: any time the same item ran out on them before
 * stops counting, and they are told so. The payment may be on a new checkout,
 * because the shop edited the deal or sent it again. Never throws.
 */
export async function settleUnpaidHolds(repository: Repo, order: Order): Promise<void> {
  try {
    const user = await repository.getUserById(order.buyerId);
    const open = (user?.unpaidHolds ?? []).filter((hold) => !hold.boughtAt);
    if (!user || open.length === 0) return;
    const bought = new Set<UnpaidHold>();
    for (const hold of open) if (await boughtBy(repository, hold, order)) bought.add(hold);
    if (bought.size === 0) return;
    const at = new Date().toISOString();
    await repository.updateUser({
      ...user, unpaidHolds: (user.unpaidHolds ?? []).map((hold) => (bought.has(hold) ? { ...hold, boughtAt: at } : hold)),
    });
    await tellHoldsBought(repository, order.buyerId, order.itemName);
  } catch (err) {
    // Looked for again when the shop confirms the money, or they open the bell.
    logError('Could not clear an unpaid warning after a purchase', err);
  }
}

/**
 * Tell a buyer that lapses they have since bought no longer count. Said for
 * the purchase itself, not for the count falling just now: another check may
 * have lowered the count already without a word.
 */
async function tellHoldsBought(repository: Repo, userId: string, item?: string): Promise<void> {
  const now = Date.now();
  await checkBehaviour(repository, userId, now);
  const { settings, counts } = await behaviourFor(repository, userId, now);
  const user = await repository.getUserById(userId);
  const untold = (user?.unpaidHolds ?? []).filter((hold) => hold.boughtAt && !hold.toldAt);
  if (!user || untold.length === 0) return;
  // Marked first, so two pages opening together say it once.
  const told = new Set(untold);
  await repository.updateUser({
    ...user,
    unpaidHolds: (user.unpaidHolds ?? []).map((hold) => (told.has(hold) ? { ...hold, toldAt: new Date(now).toISOString() } : hold)),
  });
  const from = new Date(now - settings.windowDays * 86_400_000).toISOString();
  const about = BEHAVIOUR_LABELS.unpaid_orders.label.toLowerCase();
  const rows = (await repository.listNotifications(userId, 200)).filter((row) => row.kind === 'behaviour_warning');
  const since = (title: string, hold: UnpaidHold) => rows.some((row) => row.title.startsWith(title) && row.createdAt >= hold.at);
  // Only what they were warned about, still in the window, and not already taken back.
  const owed = untold.some((hold) => hold.at >= from && since(`Warning: ${about}`, hold)
    && !rows.some((row) => /^Warning (cleared|reduced): /.test(row.title) && row.title.includes(about) && row.createdAt >= hold.boughtAt!));
  if (!settings.enabled || !owed) return;
  await notify(repository, [userId], {
    kind: 'behaviour_warning', ...clearedNotice('unpaid_orders', counts.unpaid_orders, behaviourLimit(settings, 'unpaid_orders'), item),
  });
  if (counts.unpaid_orders === 0) await readWarnings(repository, userId, 'unpaid_orders');
}

/** What an artwork set aside is kept under, beside the items shops set aside. */
export const pieceHoldId = (pieceId: string) => `piece:${pieceId}`;

/** A buyer paid a studio for an artwork that ran out on them before: that no longer counts. Never throws. */
export async function settlePieceHolds(repository: Repo, userId: string, pieceId: string, title: string): Promise<void> {
  try {
    const user = await repository.getUserById(userId);
    const mine = (hold: UnpaidHold) => hold.listingId === pieceHoldId(pieceId) && !hold.boughtAt;
    if (!user || !(user.unpaidHolds ?? []).some(mine)) return;
    const boughtAt = new Date().toISOString();
    await repository.updateUser({ ...user, unpaidHolds: (user.unpaidHolds ?? []).map((hold) => (mine(hold) ? { ...hold, boughtAt } : hold)) });
    await tellHoldsBought(repository, userId, title);
  } catch (err) {
    logError('Could not clear an unpaid artwork after a purchase', err);
  }
}

/** One person's own look back, at most this often per instance: opening the bell is not worth a read every time. */
const CATCH_UP_EVERY_MS = 60 * 60_000;
const caughtUp = new Map<string, number>();

/**
 * Lapses put right by a purchase nobody matched to them at the time - one paid
 * for before that was done, or whose check failed. Looked for as the person
 * opens their notifications, so the notice is there to read. Never throws.
 */
export async function catchUpUnpaidHolds(repository: Repo, userId: string, now = Date.now()): Promise<void> {
  if (now - (caughtUp.get(userId) ?? 0) < CATCH_UP_EVERY_MS) return;
  if (caughtUp.size > 10_000) caughtUp.clear();
  caughtUp.set(userId, now);
  try {
    const user = await repository.getUserById(userId);
    const holds = user?.unpaidHolds ?? [];
    if (holds.length === 0 && !user?.behaviour) return;
    if (holds.some((hold) => hold.boughtAt && !hold.toldAt)) await tellHoldsBought(repository, userId);
    const paid = (await repository.listOrdersForBuyer(userId)).filter((order) => order.placedAt && counted(order).paidMinor > 0);
    const open = holds.filter((hold) => !hold.boughtAt);
    for (const order of paid) if (open.some((hold) => order.placedAt! > hold.at)) await settleUnpaidHolds(repository, order);
    await answerStandingWarning(repository, userId, paid, now);
  } catch (err) {
    caughtUp.delete(userId); // Looked for again next time.
    logError('Could not look back over unpaid warnings', err);
  }
}

/**
 * The last word on it: a warning in the bell that nothing took back, though
 * they have paid for something since and nothing counts any more, is answered
 * however it came to be cleared.
 */
async function answerStandingWarning(repository: Repo, userId: string, paid: readonly Order[], now: number): Promise<void> {
  const about = BEHAVIOUR_LABELS.unpaid_orders.label.toLowerCase();
  const last = (await repository.listNotifications(userId, 200))
    .filter((row) => row.kind === 'behaviour_warning' && row.title.toLowerCase().includes(about))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!last || !last.title.startsWith(`Warning: ${about}`)) return;
  if (!paid.some((order) => order.placedAt! > last.createdAt)) return;
  const { settings, counts } = await behaviourFor(repository, userId, now);
  const inWindow = Date.parse(last.createdAt) >= now - settings.windowDays * 86_400_000;
  if (!settings.enabled || counts.unpaid_orders > 0 || !inWindow) return;
  await checkBehaviour(repository, userId, now);
  // Keyed by the warning it answers, so two pages opening together write one.
  await notify(repository, [userId], {
    kind: 'behaviour_warning', ...clearedNotice('unpaid_orders', 0, behaviourLimit(settings, 'unpaid_orders')),
  }, { key: `cleared_${last.id}` });
  await readWarnings(repository, userId, 'unpaid_orders');
}

/** Note items that were set aside for a buyer and ran out unpaid, then check them. */
export async function noteUnpaidHolds(
  repository: Repo, holds: readonly { buyerId: string; orderId: string; at: string; listingId?: string; sellerId?: string; title?: string }[],
): Promise<void> {
  for (const buyerId of new Set(holds.map((hold) => hold.buyerId))) {
    try {
      const user = await repository.getUserById(buyerId);
      if (!user) continue;
      const known = new Set((user.unpaidHolds ?? []).map((hold) => hold.orderId + hold.at));
      const fresh = holds.filter((hold) => hold.buyerId === buyerId && !known.has(hold.orderId + hold.at))
        .map(({ buyerId: _buyer, ...hold }): UnpaidHold => hold);
      if (fresh.length === 0) continue;
      // The clock can get here after they bought it another way - the shop sent the deal again: never a warning then.
      for (const order of (await repository.listOrdersForBuyer(buyerId)).filter((entry) => entry.placedAt)) {
        for (const hold of fresh) {
          if (!hold.boughtAt && order.placedAt! > hold.at && await boughtBy(repository, hold, order)) {
            hold.boughtAt = order.placedAt!;
            hold.toldAt = order.placedAt!; // Never warned about, so nothing to take back.
          }
        }
      }
      await repository.updateUser({ ...user, unpaidHolds: [...(user.unpaidHolds ?? []), ...fresh].slice(-50) });
      if (fresh.some((hold) => !hold.boughtAt)) await checkBehaviour(repository, buyerId, Date.now(), 'unpaid_orders');
    } catch {
      // The next lapse notes it again.
    }
  }
}

/** Once a day: sellers whose refunds have waited too long, and those who have since sent them. */
export async function sweepOverdueRefunds(repository: Repo, now = Date.now()): Promise<number> {
  const index = await loadFeeIndex(repository);
  // Artists may never have been billed a fee, so those who owe a refund are added by name.
  const studios = [...(await repository.listRequestsOwingRefund()).map((row) => row.ownerId),
    ...(await repository.listCommissionsOwingRefund()).map((order) => order.artistJob!.artistId)];
  const warned = await mapLimit([...new Set([...Object.keys(index), ...studios])], 6, (sellerId) => alone('A seller\'s refunds were not looked at', { seller: sellerId }, async () => {
    const before = (await repository.getUserById(sellerId))?.behaviour?.warnings.some((w) => w.kind === 'unreturned_refunds') ?? false;
    const owing = (await repository.listOrdersForSeller(sellerId)).some((order) => order.status === 'payment_reversal_pending');
    if (!before && !owing && !studios.includes(sellerId)) return 0;
    const watch = await checkBehaviour(repository, sellerId, now, 'unreturned_refunds');
    return watch?.warnings.some((w) => w.kind === 'unreturned_refunds') && !before ? 1 : 0;
  }, 0));
  return warned.reduce<number>((total, n) => total + n, 0);
}

/** The appeal on the table for this person: free or paid, and what a paid one costs. */
export async function appealQuote(repository: Repo, userId: string): Promise<{ free: boolean; feeMinor: number; currency: string; managers: number }> {
  const user = await repository.getUserById(userId);
  const settings = await marketSettings(repository);
  return {
    free: appealIsFree(user?.behaviour),
    feeMinor: feeNow(settings.disputeFeeMinor),
    currency: 'INR',
    managers: (await availableManagers(repository, [userId])).length,
  };
}

/** Attachments off the wire: uploaded screenshots or plain http(s) links only, as a dispute takes them. */
export function appealAttachments(raw: unknown): AppealAttachment[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: AppealAttachment[] = [];
  for (const entry of raw.slice(0, APPEAL_ATTACHMENTS_MAX)) {
    if (!entry || typeof entry !== 'object') return null;
    const url = String((entry as { url?: unknown }).url ?? '').trim();
    if (!/^https?:\/\/\S+$/i.test(url) && !/^\/api\/photos\/[\w.%-]+$/.test(url)) return null;
    out.push({ url, caption: clip(String((entry as { caption?: unknown }).caption ?? '').trim(), 200) });
  }
  return out;
}

/**
 * A warned or paused person raising an appeal.
 *
 * The first is free and is reviewed by Figmark: it waits a while and is then
 * handed back, unless an operator decides it first. The person is only ever
 * told Figmark is reviewing it, and later what Figmark decided.
 *
 * From the second on, it is paid through the gateway, like a dispute, and the
 * system assigns the community manager carrying the fewest cases to decide it.
 */
export async function appealBehaviour(
  repository: Repo, userId: string, text: string, attachments: AppealAttachment[] = [], now = new Date(),
): Promise<{ refused: string; code?: string } | { free: boolean; managerName: string | null; feeMinor: number }> {
  const user = await repository.getUserById(userId);
  if (!user) return { refused: 'No such account.' };
  const paused = Boolean(user.tradeOverride && (user.tradeOverride.buy === 'block' || user.tradeOverride.sell === 'block'));
  const watch = user.behaviour ?? null;
  if (!paused && !(watch?.warnings.length)) return { refused: 'There is nothing to appeal.' };
  if (watch?.appeal) return { refused: 'Your appeal is being reviewed already.' };
  const at = now.toISOString();
  const base: BehaviourWatch = watch ?? { warnings: [], checkedAt: at };
  const appeals = (base.appeals ?? 0) + 1;

  if (appealIsFree(watch)) {
    const reviewAt = new Date(now.getTime() + FREE_APPEAL_REVIEW_MINUTES * 60_000).toISOString();
    await repository.updateUser({
      ...user, behaviour: { ...base, appeals, appeal: { text, at, attachments, reviewAt } }, updatedAt: at,
    });
    await noteFreeAppeal(repository, userId, reviewAt);
    await notify(repository, [userId], {
      kind: 'behaviour_warning',
      title: 'Figmark is reviewing your appeal',
      body: 'Your first appeal is free. Figmark will tell you what they decide.',
      link: '/',
    });
    return { free: true, managerName: null, feeMinor: 0 };
  }

  // Paid: a manager first, so nobody pays for an appeal nobody can hear.
  const manager = await pickManager(repository, [userId]);
  if (!manager) return { refused: 'No community manager is free to hear an appeal right now. Try again in a little while.', code: 'no_manager' };
  const settings = await marketSettings(repository);
  const reference = `apl_${userId}_${appeals}`;
  const fee = {
    kind: 'appeal' as const, payerId: userId, amountMinor: feeNow(settings.disputeFeeMinor), currency: 'INR', reference, managerId: manager.id,
  };
  const payment = quoteFee(fee, settings, await feeGst(repository, fee.kind));
  const appeal: BehaviourAppeal = {
    text, at, attachments,
    managerId: manager.id, managerName: managerName(manager), decideBy: inDays(settings.appealDays, now),
    feeMinor: payment.amountMinor, gatewayRef: payment.gatewayRef,
  };
  // On the account first, then charged: a second tap loses here, before it costs anything.
  await saveCharged(repository, { input: fee, payment }, { type: 'account', id: userId },
    () => repository.updateUser({ ...user, behaviour: { ...base, appeals, appeal }, updatedAt: at }));
  // The operators keep an eye on it from their queue, in case the manager is slow.
  await markReview(repository, userId, user.displayName, true, at);
  await notify(repository, [manager.id], {
    kind: 'dispute_assigned',
    title: `You have an appeal to decide: ${user.displayName}`,
    body: clip(text, 160),
    link: '/community-service#appeals',
  });
  await notify(repository, [userId], {
    kind: 'behaviour_warning',
    title: `Your appeal is with ${managerName(manager)}, a community manager`,
    body: 'They look into both sides and tell you what they decide.',
    link: '/',
  });
  return { free: false, managerName: managerName(manager), feeMinor: payment.amountMinor };
}

/**
 * Free appeals whose review time has come: handed back, exactly as an
 * operator's "Hand back buying and selling" would be. Run by the clock, and on
 * the person's own session read so a host without timers is slower, not stuck.
 */
export async function settleFreeAppeal(repository: Repo, userId: string, now = Date.now()): Promise<boolean> {
  const user = await repository.getUserById(userId);
  const appeal = user?.behaviour?.appeal;
  if (!user || !appeal?.reviewAt || Date.parse(appeal.reviewAt) > now) return false;
  await decideBehaviour(repository, userId, { id: 'system', email: null }, 'restore',
    'We looked into your appeal and have handed back your buying and selling.',
    `First appeal, free; approved automatically after ${FREE_APPEAL_REVIEW_MINUTES} minutes. They wrote: ${clip(appeal.text, 300)}`);
  return true;
}

const FREE_APPEALS_ID = 'behaviour-free-appeals';

/** Remember who has a free appeal waiting, so the clock need not read everyone. */
async function noteFreeAppeal(repository: Repo, userId: string, reviewAt: string | null): Promise<void> {
  const at = new Date().toISOString();
  await repository.mutateSiteContent(FREE_APPEALS_ID, (current) => {
    const due = { ...((current?.data as { due?: Record<string, string> } | undefined)?.due ?? {}) };
    if (reviewAt) due[userId] = reviewAt;
    else delete due[userId];
    return { id: FREE_APPEALS_ID, data: { due }, updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at };
  });
}

/** The clock: every free appeal past its review time is handed back. */
export async function sweepFreeAppeals(repository: Repo, now = Date.now()): Promise<number> {
  const saved = await repository.getSiteContent(FREE_APPEALS_ID);
  const due = (saved?.data as { due?: Record<string, string> } | undefined)?.due ?? {};
  let settled = 0;
  for (const [userId, reviewAt] of Object.entries(due)) {
    if (Date.parse(reviewAt) > now) continue;
    try {
      if (await settleFreeAppeal(repository, userId, now)) settled += 1;
      else await noteFreeAppeal(repository, userId, null);
    } catch {
      // The next run tries again.
    }
  }
  return settled;
}

/**
 * The community manager assigned to a paid appeal decides it: hand buying and
 * selling back, or keep things as they are. Either way the person is sent the
 * manager's note.
 */
export async function decideAppealAsManager(
  repository: Repo, managerId: string, userId: string, outcome: 'restore' | 'keep', note: string,
): Promise<{ refused: string; status: number } | { user: User }> {
  const user = await repository.getUserById(userId);
  const appeal = user?.behaviour?.appeal;
  if (!user || !appeal || appeal.managerId !== managerId) return { refused: 'That appeal is not yours to decide.', status: 404 };
  const manager = await repository.getUserById(managerId);
  const saved = await decideBehaviour(repository, userId, { id: managerId, email: manager?.email ?? null },
    outcome === 'restore' ? 'restore' : 'none', note, undefined, note);
  return saved ? { user: saved } : { refused: 'No such account.', status: 404 };
}

/** Paid appeals assigned to this manager and not yet decided. */
export async function appealsForManager(repository: Repo, managerId: string): Promise<User[]> {
  const ids = Object.keys(await loadReviewIndex(repository));
  const users = await Promise.all(ids.map((id) => repository.getUserById(id).catch(() => null)));
  return users.filter((user): user is User => Boolean(user?.behaviour?.appeal && user.behaviour.appeal.managerId === managerId));
}

