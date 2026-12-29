import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext, type Timer } from '@azure/functions';
import { DISPUTE_REASONS, type DisputeReason } from '../../../shared/enums.js';
import type {
  Dispute, DisputeEvidence, DisputeMessage, DisputeSanction, DisputeSanctionKind, DisputeSubjectRef,
  DisputeSubjectType, DisputeTopic, Order, SettlementKind, User,
} from '../../../shared/models.js';
import {
  DECISION_SANCTIONS, DISPUTE_SUBJECT_LABELS, MAX_ROUNDS, bothAgreed, communityActionsFor, currentRound, decisionOverdue, escalationOpen, releaseOverdue,
  holdsMoney, inDays, isClosed, isParty, offerFromManager, reasonsFor, roundsOf, standingDecision, subjectPartition,
  PARCEL_CUSTOMER_REASONS, PARCEL_STORE_REASONS, settlementLine, settlementNext, settlementOptions, subjectIsContent, subjectStaysUp,
} from '../../../shared/disputes.js';
import { asBuyerSees } from '../../../shared/fulfilment.js';
import { tooFast } from '../rate-limit.js';
import { REASON_MIN, REPORT_TARGETS, type ReportTarget } from '../../../shared/moderation.js';
import { actionsFor, isStopped, sideOf } from '../../../shared/orders.js';
import { personRef, sellerRef } from '../../../shared/parties.js';
import { roundFeeMinor } from '../../../shared/settings.js';
import { getAuthService } from '../auth/index.js';
import { staffMfaMissing } from '../auth/mock-provider.js';
import { changeOrder } from '../change.js';
import { StaleWriteError } from '../data/concurrency.js';
import { everyStep, seeThrough, writeAhead } from '../jobs.js';
import { logWarn } from '../log.js';
import { getRepository } from '../data/index.js';
import { stableId } from '../stable-id.js';
import { countCompleted, dropFromCollection, stampCards } from '../delivery.js';
import {
  Busy, Refusal, activeAlert, activeNotices, availableManagers, bringReleaseUpToDate, bringUpToDate, favouredName, feeGst, finalizeDecided,
  commit, holdSubject, isManager, loadLedger, settleSubject, takeDownSubject, managerName, newRound, openCaseCount, orderOf, payoutRef, personName, quoteFee, sideName, pickManager, entryOf, recordLedger, type LedgerEntry,
  pickManagerFor, recordSettled, releaseOrderFromDispute, saleLost, feeNow, worksWithParty, KEPT_FOR_PURCHASES, MAX_OPEN_CASES,
} from '../community.js';
import { rupees } from '../../../shared/payments.js';
import { carryOutSettlement } from '../settlement.js';
import { disputePurchase } from '../dispute-purchase.js';
import { marketSettings } from '../settings.js';
import { capital, notify, notifySides, type OrderNames } from './notify.js';
import { whose } from '../../../shared/notifications.js';
import { findTarget } from './report-routes.js';
import { parcelForDispute } from './service-work-routes.js';
import { error, handler, json } from './http.js';
import { appealsForManager, decideAppealAsManager } from '../behaviour-watch.js';
import { BEHAVIOUR_LABELS } from '../../../shared/behaviour.js';

/**
 * Disputes, decided by community managers.
 *
 * Anything can be disputed: a purchase, a review, a comment, a post in the
 * feed or a forum, or a person. Raising one opens a three-way thread - the
 * person raising it, the person it is against, and a community manager - and
 * the manager decides the round. The side the decision went against may
 * escalate twice, each time to a manager the system picks by availability;
 * the best of the decisions given is the result (see shared/disputes.ts).
 *
 * Money. Every round is paid through the gateway, by whoever raised or
 * escalated it, and nothing is refunded. A purchase made with buyer protection
 * is the exception for round one: the protection fee already bought it, and
 * the community manager assigned to the purchase hears it. That is also the
 * only kind of dispute that can move money. Figmark holds the payment; it is
 * released by the manager once all three agree - both parties agreeing with
 * the decision (or a party who never answered being taken to), or both
 * settling between themselves. A dispute over a purchase paid
 * directly can only flag and warn: the money has already gone.
 *
 * The two parties can settle between themselves at any point before it is
 * final. A settlement has no winner and no loser.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Both sides told a dispute ended, each in their own words. */
async function tellSettled(
  repository: Repo,
  order: Order,
  disputeId: string,
  how: 'settled' | 'withdrawn',
  decidedBy: string,
): Promise<void> {
  const settled = (title: string) => ({ kind: 'dispute_settled' as const, title, body: order.itemName, link: `/dispute/${disputeId}` });
  await notifySides(repository, order, {
    buyer: (n) => settled(`Your dispute with ${n.shop} was ${how}`),
    seller: (n) => settled(`${capital(whose(n.forShop))} dispute with ${n.buyer} was ${how}`),
  }, { except: decidedBy });
}

type Role = 'raiser' | 'respondent' | 'manager' | 'past_manager';

/** Who this viewer is to the dispute, or null when they have no business reading it. */
function roleOf(dispute: Dispute, viewerId: string): Role | null {
  if (dispute.raisedBy === viewerId) return 'raiser';
  if (dispute.againstUserId === viewerId) return 'respondent';
  if (currentRound(dispute)?.managerId === viewerId) return 'manager';
  // The manager handed the release reads the case they are releasing.
  if (dispute.releaseDuty?.managerId === viewerId) return 'manager';
  // A manager who held a round keeps reading it; one only reassigned away
  // for being slow, never having decided, does not.
  if (roundsOf(dispute).some((round) => round.managerId === viewerId)) return 'past_manager';
  return null;
}

/**
 * The dispute, its order if it has one, and who is asking - or the refusal.
 *
 * Brought up to date with the clock first, so a decision whose window has
 * closed is final and a slow manager has been replaced before anybody acts.
 */
async function loadDispute(
  request: HttpRequest,
  repository: Repo,
  viewerId: string,
): Promise<{ dispute: Dispute; order: Order | null; role: Role } | { refusal: ReturnType<typeof error> }> {
  const id = request.params.id;
  if (!id) return { refusal: error(400, 'invalid_request', 'A dispute id is required.') };

  const found = await repository.getDisputeById(id);
  if (!found) return { refusal: error(404, 'not_found', 'No such dispute.') };
  const order = await orderOf(repository, found);
  if (!found.subjectRef && !order) return { refusal: error(404, 'not_found', 'That dispute has no order behind it.') };

  const role = roleOf(found, viewerId);
  if (!role) return { refusal: error(403, 'forbidden', 'That dispute is not yours.') };
  const dispute = await bringReleaseUpToDate(repository, await bringUpToDate(repository, found));
  return { dispute, order: order ? (await repository.getOrder(order.id)) ?? order : null, role };
}

/** Evidence off the wire, with links checked before they are ever rendered. */
function evidenceFrom(raw: unknown, uploadedBy: string): DisputeEvidence[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;

  const now = new Date().toISOString();
  const items: DisputeEvidence[] = [];
  for (const entry of raw.slice(0, 8)) {
    if (!entry || typeof entry !== 'object') return null;
    const url = String((entry as { url?: unknown }).url ?? '').trim();
    // A dispute renders these as images on someone else's screen, so anything
    // that is not plainly an http(s) link - or a screenshot uploaded here - is
    // refused at the door rather than sanitised at the point of display.
    if (!/^https?:\/\/\S+$/i.test(url) && !/^\/api\/photos\/[\w.%-]+$/.test(url)) return null;
    items.push({
      url,
      blobName: null,
      caption: String((entry as { caption?: unknown }).caption ?? '').trim().slice(0, 200),
      uploadedBy,
      uploadedAt: now,
    });
  }
  return items;
}

function message(
  authorId: string,
  role: DisputeMessage['authorRole'],
  body: string,
  evidence: DisputeEvidence[],
): DisputeMessage {
  return {
    id: `dmsg_${randomUUID().slice(0, 10)}`,
    authorId,
    authorRole: role,
    body,
    evidence,
    createdAt: new Date().toISOString(),
  };
}

/** The role a message is written in. */
function voiceOf(dispute: Dispute, order: Order | null, userId: string): DisputeMessage['authorRole'] {
  if (!isParty(dispute, userId)) return 'manager';
  if (!order) return 'member';
  return sideOf(order, userId) ?? 'member';
}

/** Appends to the order's timeline, so the dispute shows up where the order is read. */
function note(order: Order, text: string, by: string): void {
  order.stageHistory = [
    ...order.stageHistory,
    { stage: order.stage, enteredAt: new Date().toISOString(), note: text, recordedBy: by },
  ];
}

async function bodyOf<T>(request: HttpRequest): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Moves money held under buyer protection: some or all to the buyer, the rest
 * to the seller. Through the gateway, and only ever on a protected purchase.
 *
 * One function for a settlement, a withdrawal and a release after a final
 * decision, because the three have to leave identical state behind.
 */
async function moveHeld(
  repository: Repo,
  dispute: Dispute,
  order: Order,
  toBuyerMinor: number,
  noteText: string,
  by: string,
): Promise<Order> {
  const now = new Date().toISOString();
  const held = order.hold.amountMinor;
  const toBuyer = Math.max(0, Math.min(held, Math.round(toBuyerMinor)));

  // Nothing back to the buyer means the seller keeps it, which is a release
  // like any other; anything back means the order ends refunded, whole or in
  // part. A part refund is still a completed sale for the seller.
  order.hold = {
    ...order.hold,
    state: toBuyer >= held ? 'refunded' : 'released',
    releasedAt: now,
    disputeId: dispute.id,
  };
  order.status = toBuyer >= held ? 'refunded' : 'delivered';
  order.paymentStatus = toBuyer >= held ? 'refunded' : toBuyer > 0 ? 'partially_paid' : 'paid';
  if (toBuyer < held) {
    order.stage = 'delivered';
    order.completedAt = order.completedAt ?? now;
  }
  order.updatedAt = now;
  note(order, noteText, by);

  // A refunded purchase is not something the buyer has; a card for it comes
  // off their collection. A seller-kept or split outcome is a finished trade.
  let count = async () => {};
  if (order.status === 'refunded') await dropFromCollection(repository, order.buyerId, order.id);
  else count = countCompleted(order, repository);

  dispute.release = {
    toBuyerMinor: toBuyer,
    toSellerMinor: held - toBuyer,
    requestedBy: by,
    requestedAt: now,
    gatewayRef: payoutRef(),
  };
  // The dispute is claimed first: if somebody else moved this money a moment
  // ago, this stops here with nothing paid twice.
  await commit(repository, dispute);
  const saved = await repository.updateOrder(order);
  await count();
  return saved;
}

/**
 * A withdrawn protection claim: the money goes back on hold exactly as it was
 * before, not to either side. Whoever withdrew, the buyer can still confirm
 * delivery, and the auto-release clock carries on once the item has left.
 */
async function backOnHold(repository: Repo, dispute: Dispute, order: Order, by: string): Promise<Order> {
  const settings = await marketSettings(repository);
  const shipped = ['shipped', 'out_for_delivery', 'delivered'].includes(order.status) || ['shipped', 'delivered'].includes(order.stage);
  order.hold = {
    ...order.hold,
    state: 'held',
    disputeId: null,
    autoReleaseAt: shipped ? inDays(settings.autoReleaseDays) : null,
  };
  order.updatedAt = new Date().toISOString();
  note(order, 'Dispute withdrawn. The payment is held again, as before.', by);
  await commit(repository, dispute);
  return repository.updateOrder(order);
}

/** Whether this order's protection is still holding its payment - the only time round one is free. */
function protectionActive(order: Order): boolean {
  return Boolean(order.protection && (order.hold.state === 'held' || order.hold.state === 'disputed'));
}

/**
 * Every dispute on an order starts here, whatever it is about.
 *
 * Creates the one record all three then work on the same page, with its first
 * round: on a protected payment, an available manager, free; otherwise the manager
 * the raiser picked (or, if they left it, the system's choice), paid through
 * the gateway. Indexes it on the order so it is never raised twice, and tells
 * the other side and the manager.
 *
 * The record is claimed first, then the order, and only then is the fee
 * taken: of two opened at the same moment, one is refused before it costs
 * anything. `mark` puts whatever else the dispute changes on the order, as the
 * order is when it is saved; false means it can no longer have this dispute.
 */
export async function openDisputeRecord(
  repository: Repo,
  order: Order,
  input: {
    raisedBy: string;
    side: 'buyer' | 'seller';
    topic: DisputeTopic;
    subject?: string;
    reasonCode: DisputeReason;
    reason: string;
    evidence?: DisputeEvidence[];
    amountMinor?: number | null;
    managerId?: string | null;
  },
  mark: (fresh: Order, record: Dispute) => void | false,
): Promise<{ dispute: Dispute; order: Order }> {
  // One matter, one dispute: nobody - either side - opens a second one on an
  // order while one is still being worked.
  const taken = () => new Refusal(409, 'already_disputed', 'This order already has a dispute open. Add to that one instead.');
  const before = await repository.listDisputesForOrder(order.id);
  if (before.some((entry) => !isClosed(entry))) throw taken();

  const settings = await marketSettings(repository);
  const parties = [order.buyerId, order.sellerId];
  const now = new Date().toISOString();
  // The order's next dispute, whoever opens it: two at once are the same one.
  const id = stableId('dsp', order.id, String(before.length));

  let round;
  let entry: LedgerEntry | null = null;
  if (protectionActive(order)) {
    // Bought with the protection: the manager assigned to the purchase hears
    // it, and the fee for that was paid at checkout. If they are no longer a
    // manager, or not taking cases, the system picks whoever is available.
    const assigned = await repository.getUserById(order.protection!.managerId);
    const usable = isManager(assigned) && assigned.managerRights!.available !== false && !await worksWithParty(repository, assigned, parties);
    const manager = usable ? assigned : await pickManager(repository, parties);
    if (!manager) throw new Refusal(409, 'no_manager', 'No community manager is available to take this right now.');
    round = newRound(1, manager, usable ? 'protection' : 'system', settings, null, null);
  } else {
    // Never the raiser's pick: a side choosing who judges its own case is no
    // judge at all. The system assigns whoever is available.
    const manager = await pickManager(repository, parties);
    if (!manager) throw new Refusal(409, 'no_manager', 'No community manager is available to take this right now.');
    const fee = {
      kind: 'dispute' as const, payerId: input.raisedBy, amountMinor: feeNow(settings.disputeFeeMinor), currency: order.currency,
      reference: id, managerId: manager.id,
    };
    const payment = quoteFee(fee, settings, await feeGst(repository, fee.kind));
    entry = entryOf({ input: fee, payment });
    round = newRound(1, manager, 'system', settings, payment, null);
  }
  // Round one cannot be decided until the other side has had its days, so
  // the manager's own days start after those.
  round.decideBy = inDays(settings.responseDays + settings.decisionDays);

  const record: Dispute = {
    id,
    orderId: order.id,
    topic: input.topic,
    subject: input.subject ?? id,
    amountMinor: input.amountMinor ?? null,
    raisedBy: input.raisedBy,
    againstUserId: input.side === 'buyer' ? order.sellerId : order.buyerId,
    raisedSide: input.side,
    reasonCode: input.reasonCode,
    reason: input.reason,
    status: 'awaiting_response',
    messages: [message(input.raisedBy, input.side, input.reason, input.evidence ?? [])],
    offer: null,
    respondByAt: inDays(settings.responseDays),
    escalatedAt: null,
    resolution: null,
    resolutionNote: null,
    resolvedAt: null,
    rounds: [round],
    managerIds: [round.managerId],
    escalateBy: null,
    result: null,
    release: null,
    createdAt: now,
    updatedAt: now,
  };
  // The dispute, the order that says it has one and the fee are three
  // documents. Cut short between them, the clock settles it: a dispute the
  // order never heard of goes, and one it has is paid for.
  const job = await writeAhead(repository, 'order-dispute', { orderId: order.id, id, entry } satisfies OrderDisputeJob);
  if (!await repository.createDispute(record)) {
    await job.done();
    throw taken();
  }

  const saved = await changeOrder(repository, order.id, (fresh) => {
    if (mark(fresh, record) === false) return null;
    fresh.disputeLinks = [...(fresh.disputeLinks ?? []), {
      id, topic: input.topic, subject: record.subject!, raisedBy: input.raisedBy, raisedSide: input.side, raisedAt: now,
    }];
    fresh.updatedAt = now;
    return fresh;
  }).catch(async (err: unknown) => {
    // Refused, so it is taken back below. On any other failure the order may
    // have been saved, and a held payment must not be frozen by a dispute that is gone.
    if (err instanceof StaleWriteError) return null;
    const now = await repository.getOrder(order.id);
    return now && hasDispute(now, id) ? now : null;
  });
  if (!saved) {
    // The order would not have it: nobody was told, and nothing was charged.
    await repository.deleteDispute(order.id, id);
    await job.done();
    throw new Refusal(409, 'changed_meanwhile', 'This order just changed. Reload it and try again.');
  }
  try {
    if (entry) await recordLedger(repository, entry);
    await job.done();
  } catch (err) {
    logWarn('A dispute fee was not in the ledger yet; the clock will add it', err, { dispute: id });
  }

  // The other end of the trade, and the manager deciding it: a dispute nobody
  // was told about is one that runs down its clock unanswered.
  const opened = (title: string) => ({ kind: 'dispute_opened' as const, title, body: `${order.itemName}: ${input.reason}`, link: `/dispute/${id}` });
  await notifySides(repository, order, {
    ...(record.againstUserId === order.sellerId
      ? { seller: (n: OrderNames) => opened(`${n.buyer} opened a dispute with ${n.forShop}`) }
      : { buyer: (n: OrderNames) => opened(`${n.shop} opened a dispute with you`) }),
  }, { except: input.raisedBy });
  await notify(repository, [round.managerId], {
    kind: 'dispute_assigned',
    title: 'You have a dispute to decide',
    body: `${order.itemName}: ${input.reason}`.slice(0, 160),
    link: `/dispute/${id}`,
  });
  // And the one who raised it: a receipt, with who is hearing it and where to follow it.
  await notify(repository, [input.raisedBy], {
    kind: 'dispute_assigned',
    title: `Your dispute is open · ${round.managerName} is the community manager`,
    body: `${order.itemName}: ${input.reason}`.slice(0, 160),
    link: `/dispute/${id}`,
  });

  return { dispute: record, order: saved };
}

const hasDispute = (order: Order, id: string) => (order.disputeLinks ?? []).some((link) => link.id === id);

/** A dispute being opened on an order, and the fee for it when there is one. */
export interface OrderDisputeJob { orderId: string; id: string; entry: LedgerEntry | null }

/** The clock's half of `openDisputeRecord`. */
export async function finishOrderDispute(repository: Repo, { orderId, id, entry }: OrderDisputeJob): Promise<void> {
  const [dispute, order] = await Promise.all([repository.getDispute(orderId, id), repository.getOrder(orderId)]);
  if (!dispute || !order) return;
  if (!hasDispute(order, id)) await repository.deleteDispute(orderId, id);
  // Another one may have taken its place, with a fee of its own.
  else if (entry && JSON.stringify(dispute).includes(entry.gatewayRef)) await recordLedger(repository, entry);
}

/* ── Raising ─────────────────────────────────────────────────────────────── */

/** POST /api/orders/{id}/dispute - a claim on a protected purchase, from either side. Free: protection paid for it. */
async function open(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const orderId = request.params.id;
  if (!orderId) return error(400, 'invalid_request', 'An order id is required.');
  const order = await repository.getOrder(orderId);
  if (!order) return error(404, 'not_found', 'No such order.');

  const side = sideOf(order, user.id);
  if (!side) return error(403, 'forbidden', 'That order is not yours.');

  const body = await bodyOf<{ reasonCode?: string; reason?: string; evidence?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');

  // The specific refusal first: an order that already has one is not "not
  // disputable", it is one to go and read, and the message should say so.
  if (order.hold.disputeId) {
    return error(409, 'already_disputed', 'This order already has a dispute open.');
  }
  if (!actionsFor(order, user.id).includes('dispute')) {
    return error(
      409,
      'not_disputable',
      order.protection
        ? 'There is no held payment on this order to dispute.'
        : 'This order was paid without buyer protection, so there is nothing held to settle. You can still raise a dispute with a community manager.',
    );
  }

  const reasonCode = body.reasonCode as DisputeReason | undefined;
  if (!reasonCode || !DISPUTE_REASONS.includes(reasonCode)) {
    return error(400, 'invalid_dispute', 'Pick a reason for the dispute.');
  }
  // A seller cannot claim a parcel never arrived, and a buyer cannot claim the
  // buyer is unresponsive. The reason set is per side for a reason.
  if (!reasonsFor(side).includes(reasonCode)) {
    return error(400, 'invalid_dispute', 'That reason is not one your side can give.');
  }
  // Figmark holds this payment, so the seller cannot have turned it down.
  if (reasonCode === 'payment_not_accepted') {
    return error(400, 'invalid_dispute', 'Figmark is holding this payment, so it cannot be one the seller did not receive. Pick another reason.');
  }

  const reason = body.reason?.trim();
  if (!reason) return error(400, 'invalid_dispute', 'Say what happened, in your own words.');
  if (reason.length > 2000) return error(400, 'invalid_dispute', 'Keep it under 2000 characters.');

  const evidence = evidenceFrom(body.evidence, user.id);
  if (evidence === null) return error(400, 'invalid_evidence', 'Evidence must be http(s) links or uploaded screenshots.');

  const { dispute } = await openDisputeRecord(repository, order, {
    raisedBy: user.id, side, topic: 'held_payment', reasonCode, reason, evidence, amountMinor: order.hold.amountMinor,
  }, (fresh, record) => {
    // Released or taken up by another dispute since it was read: nothing left to freeze.
    if (fresh.hold.disputeId || !actionsFor(fresh, user.id).includes('dispute')) return false;
    // The hold freezes: no auto-release can run while this is open, whichever
    // side opened it.
    fresh.hold = { ...fresh.hold, state: 'disputed', disputeId: record.id, autoReleaseAt: null };
    note(fresh, `${side === 'buyer' ? 'Buyer' : 'Seller'} opened a dispute.`, user.id);
  });

  return json(201, { dispute });
}

/**
 * What a dispute can be about besides an order: somebody's words. Not a
 * person as such - a grievance with somebody is about something they wrote
 * or sold, and one about the person would sidestep "one dispute per matter".
 */
const SUBJECT_TYPES: readonly DisputeSubjectType[] = [...REPORT_TARGETS.filter((type): type is Exclude<ReportTarget, 'listing'> => type !== 'listing'), 'parcel'];

/** Where a piece of content is opened, as the app routes it. */
async function linkFor(repository: Repo, type: DisputeSubjectType, id: string, parentId: string): Promise<string | null> {
  switch (type) {
    case 'comment': return `/listing/${parentId}`;
    case 'post': case 'forum_post': return `/social/p/${parentId}/${id}`;
    case 'post_comment': {
      const [channelId, postId] = parentId.split(':');
      return channelId && postId ? `/social/p/${channelId}/${postId}` : null;
    }
    default: {
      // A person, or a review on somebody's page: their page, by handle.
      const owner = await repository.getUserById(type === 'user' ? id : parentId);
      const handle = owner?.sellerProfile?.username ?? owner?.username;
      return handle ? `/${handle}` : null;
    }
  }
}

/** How many disputes about posts, reviews, comments or people one person may have open at a time. */
const MAX_OPEN_RAISED = 5;

/**
 * POST /api/disputes - raise one about anything that is not an order.
 *
 * The popup behind every "Raise a dispute": a review, a comment, a post in
 * the feed or a forum, or a person. The raiser says what happened, attaches
 * screenshots, picks a community manager and pays the fee through the
 * gateway. One open dispute per matter - nobody, either party included, opens
 * a second while one is being worked.
 */
async function raise(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const body = await bodyOf<{
    subject?: { type?: string; id?: string; parentId?: string };
    reason?: string; evidence?: unknown; managerId?: string; reasonCode?: string;
  }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');

  const type = body.subject?.type as DisputeSubjectType | undefined;
  const targetId = body.subject?.id?.trim();
  const parentId = body.subject?.parentId?.trim() ?? '';
  if (!type || !SUBJECT_TYPES.includes(type) || !targetId || (type !== 'user' && !parentId)) {
    return error(400, 'invalid_subject', 'Say what the dispute is about.');
  }

  const reason = body.reason?.trim() ?? '';
  if (reason.length < REASON_MIN) return error(400, 'invalid_dispute', `Say what happened (at least ${REASON_MIN} characters).`);
  if (reason.length > 2000) return error(400, 'invalid_dispute', 'Keep it under 2000 characters.');
  const evidence = evidenceFrom(body.evidence, user.id);
  if (evidence === null) return error(400, 'invalid_evidence', 'Evidence must be http(s) links or uploaded screenshots.');

  // What it is about, read fresh: whose it is, and what it said.
  let ownerId: string;
  let excerpt: string;
  let link: string | null = null;
  // A parcel says what went wrong from its own list; anything else is about words, and says it in the text.
  let reasonCode: DisputeReason = 'other';
  if (type === 'parcel') {
    const parcel = await parcelForDispute(repository, parentId, targetId, user.id);
    if (!parcel) return error(404, 'not_found', 'No such parcel of yours.');
    const allowed: readonly string[] = parcel.side === 'customer' ? PARCEL_CUSTOMER_REASONS : PARCEL_STORE_REASONS;
    if (!body.reasonCode || !allowed.includes(body.reasonCode)) return error(400, 'invalid_reason', 'Pick what went wrong.');
    reasonCode = body.reasonCode as DisputeReason;
    ownerId = parcel.againstId;
    excerpt = parcel.excerpt;
    link = parcel.link;
  } else if (type === 'user') {
    const person = await repository.getUserById(targetId);
    if (!person || person.suspended) return error(404, 'not_found', 'That member is not here.');
    ownerId = person.id;
    excerpt = personName(person);
  } else {
    const target = await findTarget(repository, type as ReportTarget, targetId, parentId);
    if (!target || !target.visible) return error(404, 'not_found', 'That is not there any more.');
    ownerId = target.authorId;
    excerpt = target.body.slice(0, 600);
  }
  if (ownerId === user.id) {
    return error(400, 'own_content', type === 'user' ? 'You cannot raise a dispute against yourself.' : 'That is yours. Ask for it to be validated instead.');
  }

  const partition = subjectPartition(type, targetId);
  const before = await repository.listDisputesForOrder(partition);
  const taken = () => error(409, 'already_disputed', 'This is already under dispute. Only one can be open at a time.');
  if (before.some((entry) => !isClosed(entry))) return taken();

  // A parcel is something they paid for. The rest is free to raise, and takes up
  // a manager's time and somebody else's words, so one person may only do so much of it.
  const free = type !== 'parcel';
  if (free) {
    const mine = (await repository.listDisputesForParty(user.id)).filter((entry) => entry.raisedBy === user.id
      && entry.subjectRef && entry.subjectRef.type !== 'parcel' && !isClosed(entry));
    if (mine.length >= MAX_OPEN_RAISED) {
      return error(409, 'too_many_open', `You already have ${MAX_OPEN_RAISED} disputes open. Wait for one of them to be sorted, or report this to Figmark instead.`);
    }
    const slow = await tooFast(user.id, 'dispute');
    if (slow) return slow;
  }

  const settings = await marketSettings(repository);
  // Assigned by the system, never picked by the raiser.
  const manager = await pickManager(repository, [user.id, ownerId], free ? { limit: MAX_OPEN_CASES - KEPT_FOR_PURCHASES } : {});
  if (!manager) return error(409, 'no_manager', 'No community manager is available to take this right now. Try again soon.');
  const now = new Date().toISOString();
  // Its next dispute, whoever raises it: two at once are the same one.
  const id = stableId('dsp', partition, String(before.length));
  const fee = {
    kind: 'dispute' as const, payerId: user.id, amountMinor: feeNow(settings.disputeFeeMinor), currency: 'INR', reference: id, managerId: manager.id,
  };
  const payment = quoteFee(fee, settings, await feeGst(repository, fee.kind));
  const round = newRound(1, manager, 'system', settings, payment, null);
  round.decideBy = inDays(settings.responseDays + settings.decisionDays);

  const subjectRef: DisputeSubjectRef = {
    type, id: targetId, parentId: type === 'user' ? targetId : parentId, ownerId, excerpt,
    link: type === 'parcel' ? link : await linkFor(repository, type, targetId, parentId),
  };
  const record: Dispute = {
    id,
    orderId: partition,
    topic: 'general',
    subject: partition,
    amountMinor: null,
    raisedBy: user.id,
    againstUserId: ownerId,
    raisedSide: 'member',
    reasonCode,
    reason,
    status: 'awaiting_response',
    messages: [message(user.id, 'member', reason, evidence)],
    offer: null,
    respondByAt: inDays(settings.responseDays),
    escalatedAt: null,
    resolution: null,
    resolutionNote: null,
    resolvedAt: null,
    subjectRef,
    ...(subjectIsContent(type) ? { subjectState: subjectStaysUp(type) ? 'disputed' as const : 'hidden' as const } : {}),
    rounds: [round],
    managerIds: [manager.id],
    escalateBy: null,
    result: null,
    release: null,
    createdAt: now,
    updatedAt: now,
  };
  // Claimed before the fee is taken or anything is hidden.
  // Hidden from the public from then until it is sorted; a review is marked instead.
  const job: SubjectDisputeJob = { partition, id, entry: entryOf({ input: fee, payment }), byId: user.id, byName: user.displayName ?? 'Someone' };
  const opened = await seeThrough(repository, 'subject-dispute', job,
    () => repository.createDispute(record), async (made) => { if (made) await finishSubjectDispute(repository, job); });
  if (!opened) return taken();

  const what = DISPUTE_SUBJECT_LABELS[type].toLowerCase();
  await notify(repository, [ownerId], {
    kind: 'dispute_opened',
    title: `${user.displayName ?? 'Someone'} raised a dispute about ${type === 'user' ? 'your account' : type === 'parcel' ? excerpt.split(' · ')[0]!.toLowerCase() : `your ${what}`}`,
    body: reason.slice(0, 160),
    link: `/dispute/${id}`,
  });
  await notify(repository, [manager.id], {
    kind: 'dispute_assigned',
    title: `You have a dispute to decide: ${what}`,
    body: reason.slice(0, 160),
    link: `/dispute/${id}`,
  });
  await notify(repository, [user.id], {
    kind: 'dispute_assigned',
    title: `Your dispute is open · ${managerName(manager)} is the community manager`,
    body: reason.slice(0, 160),
    link: `/dispute/${id}`,
  });

  return json(201, { dispute: record, payment, simulatedPayment: true });
}

/** A dispute about something other than an order, just opened: its fee, and what it is about held back. */
export interface SubjectDisputeJob { partition: string; id: string; entry: LedgerEntry; byId: string; byName: string }

export async function finishSubjectDispute(repository: Repo, job: SubjectDisputeJob): Promise<void> {
  const dispute = await repository.getDispute(job.partition, job.id);
  if (!dispute || !JSON.stringify(dispute).includes(job.entry.gatewayRef || job.id)) return;
  await everyStep([
    () => recordLedger(repository, job.entry),
    async () => { if (!isClosed(dispute) && !roundsOf(dispute).some((round) => round.decision)) await holdSubject(repository, dispute, job.byId, job.byName); },
  ]);
}

/* ── Reading and talking ─────────────────────────────────────────────────── */

/**
 * One side of a dispute, named and addressed the way the result is counted:
 * as the shop when it is the seller on the order (or, with no order, when the
 * account runs a shop), otherwise as the person.
 */
function partyOf(id: string, user: User | undefined, order: Order | null) {
  const shop = order ? order.sellerId === id : Boolean(user?.sellerProfile);
  const ref = shop ? sellerRef(user) : personRef(user);
  return { id, name: user ? ref.name : personName(user), shop, handle: ref.handle };
}

/** The order as this reader may see it: a buyer finds here what their order page shows, and no more. */
const seenBy = (order: Order | null | undefined, viewerId: string): Order | null =>
  (!order ? null : order.buyerId === viewerId ? asBuyerSees(order) : order);

/** GET /api/disputes/{id} - the whole thread, as any of the three sees it. */
async function read(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute, order, role } = found;

  const settings = await marketSettings(repository);
  const people = await repository.listUsersByIds([dispute.raisedBy, dispute.againstUserId]);
  const named = new Map(people.map((person) => [person.id, person]));
  const [buyer, seller] = order
    ? await Promise.all([repository.getUserById(order.buyerId), repository.getUserById(order.sellerId)])
    : [null, null];
  const money = order ? holdsMoney(dispute) : false;
  const nextRound = roundsOf(dispute).length + 1;

  return json(200, {
    dispute,
    order: seenBy(order, user.id),
    side: order ? sideOf(order, user.id) : null,
    role,
    actions: communityActionsFor(dispute, user.id, undefined, order),
    overdue: decisionOverdue(currentRound(dispute)),
    /** When the current round moves to another manager by itself. */
    reassignAt: currentRound(dispute) ? inDays(settings.reassignGraceDays, new Date(currentRound(dispute)!.decideBy)) : null,
    standing: standingDecision(dispute),
    escalation: {
      open: escalationOpen(dispute),
      nextRound: nextRound <= MAX_ROUNDS ? nextRound : null,
      feeMinor: nextRound <= MAX_ROUNDS ? feeNow(roundFeeMinor(settings, nextRound)) : null,
      by: dispute.escalateBy ?? null,
    },
    holdsMoney: money,
    heldMinor: money ? order!.hold.amountMinor : null,
    purchase: order ? await disputePurchase(repository, dispute, order, user.id) : null,
    currency: order?.currency ?? 'INR',
    parties: {
      raiser: partyOf(dispute.raisedBy, named.get(dispute.raisedBy), order),
      respondent: partyOf(dispute.againstUserId, named.get(dispute.againstUserId), order),
      ...(order ? { buyer: personRef(buyer, 'the buyer'), seller: sellerRef(seller) } : {}),
    },
  });
}

/** POST /api/disputes/{id}/reply - say something, with what backs it up. Any of the three. */
async function reply(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  let found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;

  const body = await bodyOf<{ body?: string; evidence?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  const text = body.body?.trim();

  // Two people writing at once both get their say, so a reply that finds the
  // dispute changed is put on the end of what is there now. One that finds it
  // settled is refused like any other: a word never undoes a decision.
  let saved: Dispute;
  for (let attempt = 1; ; attempt += 1) {
    const { dispute, order } = found;
    if (!communityActionsFor(dispute, user.id).includes('reply')) {
      return error(409, 'closed', isClosed(dispute) ? 'This dispute is settled.'
        : dispute.status === 'decided' ? 'The chat closed when the decision was recorded. It opens again if the dispute is escalated.'
        : 'Only the two parties and the manager deciding it can write here.');
    }

    const evidence = evidenceFrom(body.evidence, user.id);
    if (evidence === null) return error(400, 'invalid_evidence', 'Evidence must be http(s) links or uploaded screenshots.');
    if (!text && evidence.length === 0) return error(400, 'invalid_reply', 'Write something, or attach something.');
    if ((text ?? '').length > 2000) return error(400, 'invalid_reply', 'Keep it under 2000 characters.');

    dispute.messages = [...dispute.messages, message(user.id, voiceOf(dispute, order, user.id), text ?? '', evidence)];

    // Answering is what turns a demand into a conversation.
    if (dispute.status === 'awaiting_response' && user.id === dispute.againstUserId) {
      dispute.status = 'in_discussion';
      dispute.respondByAt = null;
    }
    dispute.updatedAt = new Date().toISOString();
    try {
      saved = await commit(repository, dispute);
      break;
    } catch (err) {
      if (!(err instanceof Busy) || attempt >= 5) throw err;
    }
    found = await loadDispute(request, repository, user.id);
    if ('refusal' in found) return found.refusal;
  }
  const { dispute, order } = found;

  const audience = [dispute.raisedBy, dispute.againstUserId, currentRound(dispute)?.managerId];
  await notify(repository, audience, {
    kind: 'dispute_replied',
    title: `${isParty(dispute, user.id) ? sideName(dispute, await repository.getUserById(user.id)) : 'The community manager'} wrote on a dispute`,
    body: `${order?.itemName ?? dispute.subjectRef?.excerpt ?? ''}: ${text || 'Added evidence'}`.slice(0, 160),
    link: `/dispute/${dispute.id}`,
  }, { except: user.id });

  return json(200, { dispute: saved });
}

/* ── Settling between themselves ─────────────────────────────────────────── */

/**
 * POST /api/disputes/{id}/offer - propose a settlement. Any of the three may:
 * a party's own needs the other party to take it, the manager's needs both.
 *
 * `{ kind, amountMinor, returnItem, terms }`, where the kind is one the
 * dispute can carry out (see `settlementOptions`). Without a kind it is read
 * as it was before there was a choice: `refundMinor` out of held money, or
 * terms alone.
 */
async function offer(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute, order } = found;

  const body = await bodyOf<{
    refundMinor?: number; note?: string; terms?: string; kind?: string; amountMinor?: number; returnItem?: boolean;
  }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');

  if (!communityActionsFor(dispute, user.id).includes('propose_settlement')) {
    return error(409, 'cannot_offer', 'This dispute is not open to an offer.');
  }

  const options = settlementOptions(dispute, order);
  const money = options.held;
  let refundMinor = 0;
  let kind: SettlementKind | undefined;
  let amountMinor: number | undefined;
  if (body.kind !== undefined) {
    if (!options.kinds.includes(body.kind as SettlementKind)) {
      return error(400, 'invalid_offer', 'That is not something this dispute can settle with.');
    }
    kind = body.kind as SettlementKind;
    if (kind === 'refund' || kind === 'store_credit') {
      amountMinor = Math.round(Number(body.amountMinor));
      if (!Number.isFinite(amountMinor) || amountMinor <= 0 || amountMinor > options.maxMinor) {
        return error(400, 'invalid_offer', `Enter an amount up to ${rupees(options.maxMinor)}.`);
      }
      if (money && kind === 'refund') refundMinor = amountMinor;
    }
  } else if (money) {
    refundMinor = Math.round(Number(body.refundMinor));
    if (!Number.isFinite(refundMinor) || refundMinor < 0 || refundMinor > order!.hold.amountMinor) {
      return error(400, 'invalid_offer', 'Offer between nothing and the full amount held.');
    }
  }
  const terms = String(body.terms ?? body.note ?? '').trim().slice(0, 500);
  // An amount says it all; anything else has to be put into words.
  if ((kind ? !amountMinor && !(money && kind === 'other') : !money) && terms.length < 4) {
    return error(400, 'invalid_offer', 'Write the terms you are proposing.');
  }

  const now = new Date().toISOString();
  const fromManager = !isParty(dispute, user.id);
  dispute.offer = {
    id: `off_${randomUUID().slice(0, 10)}`, fromUserId: user.id, refundMinor, note: terms, terms, acceptedBy: [], createdAt: now,
    ...(kind ? { kind } : {}),
    ...(amountMinor ? { amountMinor } : {}),
    ...(amountMinor && body.returnItem === true ? { returnItem: true } : {}),
  };
  const line = settlementLine(dispute.offer, money, order ? sellerRef(await repository.getUserById(order.sellerId)).name : 'the shop');
  // Only the other side answering turns a demand into a conversation: the
  // raiser making an offer must not cut short the time the other side has.
  if (dispute.status === 'awaiting_response' && user.id === dispute.againstUserId) {
    dispute.status = 'in_discussion';
    dispute.respondByAt = null;
  }
  dispute.messages = [
    ...dispute.messages,
    message(user.id, voiceOf(dispute, order, user.id),
      `Proposed ${fromManager ? 'to both of you ' : ''}a settlement${line ? `: ${line}` : ''}. ${terms}`.trim(), []),
  ];
  dispute.updatedAt = now;
  const saved = await commit(repository, dispute);

  // An offer nobody hears about is one that sits there until the clock runs
  // out: the other side has to know there is something to take, and the
  // manager that the two of them may be about to settle without a decision.
  const who = fromManager ? 'The community manager' : sideName(dispute, await repository.getUserById(user.id));
  await notify(repository, [dispute.raisedBy, dispute.againstUserId, currentRound(dispute)?.managerId], {
    kind: 'dispute_replied',
    title: `${who} proposed a settlement`,
    body: `${order?.itemName ?? dispute.subjectRef?.excerpt ?? 'Dispute'}: ${line ? `${line}. ` : ''}${terms}`.slice(0, 160),
    link: `/dispute/${dispute.id}`,
  }, { except: user.id });

  return json(200, { dispute: saved });
}

/**
 * POST /api/disputes/{id}/accept - take the other side's settlement, and it is over.
 *
 * Nobody won and nobody lost, every decision before it is void, and no
 * sanction from one is carried out. On a protected purchase the money still
 * waits for the third agreement: the community manager on the case releases
 * the agreed split.
 */
async function accept(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute } = found;
  let { order } = found;

  if (!communityActionsFor(dispute, user.id).includes('accept_settlement')) {
    return error(409, 'nothing_to_accept', 'There is no offer from the other side to accept.');
  }

  // Accept exactly the offer that was read: one replaced a moment ago is not
  // the one this person agreed to.
  const body = await bodyOf<{ offerId?: string; refundMinor?: number }>(request);
  const proposed = dispute.offer!;
  const seen = body?.offerId ?? null;
  if ((proposed.id && seen !== proposed.id) || (!proposed.id && body?.refundMinor !== undefined && body.refundMinor !== proposed.refundMinor)) {
    return error(409, 'offer_changed', 'The offer changed since you read it. Look at it again before accepting.');
  }
  // The money may have moved since it was proposed - a refund sent in the
  // meantime - and nobody should agree to more than there is left to give.
  const options = settlementOptions(dispute, order);
  if ((proposed.kind === 'refund' || proposed.kind === 'store_credit')
    && (proposed.amountMinor ?? 0) > options.maxMinor) {
    return error(409, 'offer_stale', options.maxMinor > 0
      ? `Only ${rupees(options.maxMinor)} is left to give back on this order now. Propose a new settlement.`
      : 'Nothing is left to give back on this order now. Propose a new settlement.');
  }
  const now = new Date().toISOString();
  const shopName = order ? sellerRef(await repository.getUserById(order.sellerId)).name : 'the shop';
  const line = settlementLine(proposed, options.held, shopName);
  const terms = [proposed.kind ? line : '', proposed.terms ?? proposed.note ?? ''].filter(Boolean).join('. ');

  // The manager's proposal needs both of them. The first to take it is
  // recorded and the other is told; only the second settles it.
  if (offerFromManager(dispute)) {
    const taken = [...new Set([...(proposed.acceptedBy ?? []), user.id])];
    const waitingOn = [dispute.raisedBy, dispute.againstUserId].find((party) => !taken.includes(party));
    if (waitingOn) {
      dispute.offer = { ...proposed, acceptedBy: taken };
      const named = sideName(dispute, await repository.getUserById(user.id));
      const other = sideName(dispute, await repository.getUserById(waitingOn));
      dispute.messages = [...dispute.messages,
        message(user.id, voiceOf(dispute, order, user.id), `Accepted the community manager's proposal. Waiting on ${other}.`, [])];
      dispute.updatedAt = now;
      const saved = await commit(repository, dispute);
      await notify(repository, [waitingOn, proposed.fromUserId], {
        kind: 'dispute_replied',
        title: `${named} accepted the proposed settlement`,
        body: `${order?.itemName ?? dispute.subjectRef?.excerpt ?? 'Dispute'}: ${terms || 'the terms proposed'}`.slice(0, 160),
        link: `/dispute/${dispute.id}`,
      }, { except: user.id });
      return json(200, { dispute: saved, order: seenBy(order, user.id) });
    }
  }

  dispute.status = 'resolved';
  dispute.resolvedAt = now;
  dispute.escalateBy = null;
  dispute.respondByAt = null;
  dispute.resolutionNote = 'Both sides agreed a settlement.';
  dispute.result = { how: 'settled', winnerId: null, loserId: null, favour: null, finalRound: null, terms, at: now };
  dispute.messages = [...dispute.messages, message(user.id, voiceOf(dispute, order, user.id), 'Accepted the settlement.', [])];
  // Said in the chat, where all three read it: who does what now.
  const next = settlementNext(proposed, options.held, shopName).replace('Once accepted, ', '');
  if (next) dispute.messages = [...dispute.messages, message('system', 'company', `Settled. ${capital(next)}`, [])];

  if (order && holdsMoney(dispute) && order.hold.state === 'disputed') {
    const held = order.hold.amountMinor;
    dispute.resolution = {
      outcome: proposed.refundMinor >= held ? 'refund_buyer' : proposed.refundMinor === 0 ? 'release_seller' : 'split',
      refundMinor: proposed.refundMinor, note: 'Both sides agreed a settlement.', decidedBy: user.id, byCompany: false, decidedAt: now,
    };
  }
  dispute.offer = null;
  dispute.updatedAt = now;
  let saved = await bringReleaseUpToDate(repository, await commit(repository, dispute));
  await recordSettled(repository, saved, order);
  if (order && proposed.kind) await carryOutSettlement(repository, saved, proposed, options.held);
  saved = (await settleSubject(repository, saved, user.id, sideName(saved, await repository.getUserById(user.id)))) ?? saved;
  order = await releaseOrderFromDispute(repository, saved, order && ((await repository.getOrder(order.id)) ?? order));

  if (order) await tellSettled(repository, order, dispute.id, 'settled', user.id);
  // The two sides of an order have just been told in their own words; a dispute with no order has only this.
  await notify(repository, [currentRound(dispute)?.managerId, ...(order ? [] : [dispute.raisedBy, dispute.againstUserId])], {
    kind: 'dispute_settled',
    title: 'A dispute was settled between the parties',
    body: terms.slice(0, 160) || 'Nobody won or lost.',
    link: `/dispute/${dispute.id}`,
  }, { except: user.id });

  return json(200, { dispute: saved, order: seenBy(order, user.id) });
}

/** POST /api/disputes/{id}/withdraw - the person who raised it drops it, before anyone has decided. */
async function withdraw(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute } = found;
  let { order } = found;

  if (!communityActionsFor(dispute, user.id).includes('withdraw')) {
    return error(409, 'cannot_withdraw', dispute.raisedBy === user.id
      ? 'A decision has been given, so it can no longer be withdrawn.'
      : 'Only whoever raised this may withdraw it.');
  }

  // Dropping it puts everything back where it was: the money stays held and
  // the order carries on. A withdrawal is not a finding against anyone, and
  // the fee paid for it is not refunded.
  const now = new Date().toISOString();
  dispute.status = 'withdrawn';
  dispute.resolvedAt = now;
  dispute.respondByAt = null;
  dispute.offer = null;
  dispute.resolutionNote = 'Withdrawn by whoever raised it.';
  dispute.result = { how: 'withdrawn', winnerId: null, loserId: null, favour: null, finalRound: null, terms: null, at: now };
  dispute.resolution = { outcome: 'withdrawn', refundMinor: 0, note: 'Withdrawn by whoever raised it.', decidedBy: user.id, byCompany: false, decidedAt: now };
  dispute.updatedAt = now;
  let saved: Dispute;
  if (order && holdsMoney(dispute) && order.hold.state === 'disputed') {
    order = await backOnHold(repository, dispute, order, user.id);
    saved = dispute;
  } else {
    saved = await commit(repository, dispute);
    order = await releaseOrderFromDispute(repository, saved, order);
    saved = (await settleSubject(repository, saved, user.id, sideName(saved, await repository.getUserById(user.id)))) ?? saved;
  }
  if (order) await tellSettled(repository, order, dispute.id, 'withdrawn', user.id);
  await notify(repository, [currentRound(dispute)?.managerId, ...(order ? [] : [dispute.againstUserId])], {
    kind: 'dispute_settled', title: 'A dispute was withdrawn', body: dispute.reason.slice(0, 160), link: `/dispute/${dispute.id}`,
  }, { except: user.id });

  return json(200, { dispute: saved, order: seenBy(order, user.id) });
}

/* ── Deciding and escalating ─────────────────────────────────────────────── */

/**
 * Sanctions off the wire, each checked against what this dispute can do.
 *
 * These are requests: a manager ticks what they think should happen, with
 * words if they have them, and a Figmark admin decides each one once the
 * result is final. The "dispute lost" flag is no longer one of them - every
 * result is counted on the profile or shop page automatically.
 */
async function sanctionsFrom(
  raw: unknown, dispute: Dispute, favour: 'raiser' | 'respondent', repository: Repo,
): Promise<DisputeSanction[] | string> {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return 'Sanctions must be a list.';
  // Actions fall on the side the decision goes against, never the winner.
  const loserId = favour === 'raiser' ? dispute.againstUserId : dispute.raisedBy;
  const out: DisputeSanction[] = [];
  const seen = new Set<string>();
  for (const entry of raw.slice(0, 8) as unknown[]) {
    if (!entry || typeof entry !== 'object') return 'Each action must be an object.';
    const fields = entry as Record<string, unknown>;
    const kind = fields.kind as DisputeSanctionKind;
    if (!DECISION_SANCTIONS.includes(kind)) return 'That is not an action a community manager can ask for.';
    if (seen.has(kind)) return 'Each action can be taken once per decision.';
    seen.add(kind);
    const targetUserId = String(fields.targetUserId ?? loserId);
    if (targetUserId !== loserId) return 'Actions can only be taken against the side the decision goes against.';
    const messageText = String(fields.message ?? '').trim().slice(0, 300);
    const sanction: DisputeSanction = { kind, targetUserId, message: messageText };

    if (kind === 'remove_content') {
      const subject = dispute.subjectRef;
      if (!subject || !subjectIsContent(subject.type) || subject.ownerId !== targetUserId) {
        return 'Only the disputed content can be removed, and only its author\'s.';
      }
    }
    if (kind === 'warning_post' || kind === 'alert_banner') {
      const days = Number(fields.days ?? 7);
      if (!Number.isInteger(days) || days < 1 || days > 60) return 'Show it for between 1 and 60 days.';
      sanction.days = days;
    }
    if (kind === 'warning_post' && fields.forumId) {
      const forum = await repository.getForum(String(fields.forumId));
      if (!forum) return 'No such forum.';
      sanction.forumId = forum.id;
    }
    if (kind === 'xp_deduction') {
      if (fields.severity !== 'light' && fields.severity !== 'severe') return 'Say how severe the XP deduction is.';
      sanction.severity = fields.severity;
    }
    if (kind === 'rating_reduction') {
      const points = Number(fields.points ?? 5);
      if (!Number.isInteger(points) || points < 1 || points > 50) return 'Take between 1 and 50 rating points.';
      sanction.points = points;
    }
    out.push(sanction);
  }
  return out;
}

/**
 * POST /api/disputes/{id}/decide - the manager on the current round decides.
 *
 * In favour of the person who raised it, or against them, with the reasoning
 * all three read and whatever actions the manager wants carried out if this
 * decision ends up standing. On held money, how much goes back to the buyer.
 *
 * Round one waits for the other side to answer or for their days to run out:
 * a manager who rules the moment a dispute opens has heard one side.
 */
async function decide(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute, order } = found;
  const round = currentRound(dispute);

  if (isClosed(dispute)) return error(409, 'already_resolved', 'That dispute is already closed.');
  if (!round || round.managerId !== user.id) {
    return error(403, 'forbidden', 'Only the community manager on the current round decides it.');
  }
  // Appointed today, not just when the round was handed over.
  if (!isManager(await repository.getUserById(user.id))) {
    return error(403, 'not_a_manager', 'You are no longer a community manager, so this round is being handed on.');
  }
  if (user.mfaRequired) throw staffMfaMissing();
  // Loading it hands the round on when somebody else is free; until then nobody judges their own side.
  if (await worksWithParty(repository, (await repository.getUserById(user.id))!, [dispute.raisedBy, dispute.againstUserId])) {
    return error(403, 'own_side', 'You work with one of the two sides, so somebody else has to decide this one.');
  }
  if (round.decision) return error(409, 'already_decided', 'You have already decided this round.');
  if (round.n === 1 && dispute.status === 'awaiting_response'
    && !(dispute.respondByAt && Date.parse(dispute.respondByAt) <= Date.now())) {
    return error(409, 'too_early', 'Let the other side answer first, or wait for their response window to run out.');
  }

  const body = await bodyOf<{ favour?: string; reasoning?: string; note?: string; refundMinor?: number; sanctions?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  if (body.favour !== 'raiser' && body.favour !== 'respondent') {
    return error(400, 'invalid_decision', 'Decide in favour of whoever raised it, or against them.');
  }
  const reasoning = (body.reasoning ?? body.note ?? '').trim();
  if (!reasoning) return error(400, 'invalid_decision', 'Write the reasoning. Both parties read it.');

  let refundMinor: number | null = null;
  if (order && holdsMoney(dispute)) {
    const held = order.hold.amountMinor;
    const buyerWins = (body.favour === 'raiser') === (dispute.raisedBy === order.buyerId);
    refundMinor = body.refundMinor === undefined || body.refundMinor === null
      ? (buyerWins ? held : 0)
      : Math.round(Number(body.refundMinor));
    if (!Number.isFinite(refundMinor) || refundMinor < 0 || refundMinor > held) {
      return error(400, 'invalid_decision', 'What goes back to the buyer is between nothing and the full amount held.');
    }
  }

  const sanctions = await sanctionsFrom(body.sanctions, dispute, body.favour, repository);
  if (typeof sanctions === 'string') return error(400, 'invalid_sanction', sanctions);

  const settings = await marketSettings(repository);
  const now = new Date().toISOString();
  round.decision = { favour: body.favour, reasoning: reasoning.slice(0, 2000), refundMinor, sanctions, decidedAt: now };
  // A new decision is a new question for both parties.
  dispute.agreements = [];
  dispute.status = 'decided';
  dispute.respondByAt = null;
  dispute.escalateBy = inDays(settings.escalationWindowDays);
  const favoured = await favouredName(repository, dispute, body.favour);
  dispute.messages = [...dispute.messages, message(user.id, 'manager',
    `Decision (round ${round.n}): in favour of ${favoured}. ${reasoning}`, [])];
  dispute.updatedAt = now;

  // Final at once when nothing further could change it: three rounds given,
  // or the first two agreeing.
  let saved: Dispute;
  if (!escalationOpen(dispute)) {
    saved = await bringReleaseUpToDate(repository, await finalizeDecided(repository, dispute));
  } else {
    saved = await commit(repository, dispute);
    await notify(repository, [dispute.raisedBy, dispute.againstUserId], {
      kind: 'dispute_decided',
      title: `Round ${round.n} decided in favour of ${favoured}`,
      body: reasoning.slice(0, 160),
      link: `/dispute/${dispute.id}`,
    });
  }

  return json(200, { dispute: saved, order: order ? seenBy(await repository.getOrder(order.id), user.id) : null });
}

/**
 * POST /api/disputes/{id}/escalate - the side a decision went against asks
 * for another round, and pays for it.
 *
 * The system picks the next manager by availability - never one who already
 * held a round, never a party. Two escalations at most, and none once the
 * first two decisions agree.
 */
async function escalate(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute, order } = found;

  if (!communityActionsFor(dispute, user.id).includes('escalate')) {
    const decided = dispute.status === 'decided';
    return error(409, 'cannot_escalate', !decided
      ? 'There is no decision to escalate yet. A community manager decides first.'
      : 'Only the side the decision went against can escalate it, inside the escalation window.');
  }

  const settings = await marketSettings(repository);
  const n = roundsOf(dispute).length + 1;
  const manager = await pickManagerFor(repository, dispute);
  if (!manager) return error(409, 'no_manager', 'No other community manager is available right now. Try again soon.');

  const round = newRound(n, manager, 'system', settings, null, user.id);
  const now = new Date().toISOString();
  dispute.rounds = [...roundsOf(dispute), round];
  dispute.managerIds = [...new Set([...(dispute.managerIds ?? []), manager.id])];
  dispute.status = 'in_discussion';
  dispute.escalateBy = null;
  dispute.escalatedAt = now;
  // A pending offer belongs to the round that is over.
  dispute.offer = null;
  dispute.messages = [...dispute.messages,
    message(user.id, voiceOf(dispute, order, user.id), `Escalated to round ${n}. ${round.managerName} will decide it.`, [])];
  dispute.updatedAt = now;
  // A post taken down on the last decision is under review again: still hidden.
  if (dispute.subjectState === 'taken_down') {
    dispute.subjectState = 'hidden';
  }
  const fee = {
    kind: 'escalation' as const, payerId: user.id, amountMinor: feeNow(roundFeeMinor(settings, n)),
    currency: order?.currency ?? 'INR', reference: dispute.id, managerId: manager.id,
  };
  const payment = quoteFee(fee, settings, await feeGst(repository, fee.kind));
  round.payment = payment;
  // The round is claimed, in one save, before the fee is taken: two presses at
  // once charge once and open one round, and a reply cannot land halfway.
  const job: EscalatedJob = { partition: dispute.orderId, id: dispute.id, n, entry: entryOf({ input: fee, payment }), at: now };
  const saved = await seeThrough(repository, 'escalated', job, () => commit(repository, dispute), () => finishEscalation(repository, job));

  await notify(repository, [manager.id], {
    kind: 'dispute_assigned', title: `You have an escalated dispute to decide (round ${n})`,
    body: dispute.reason.slice(0, 160), link: `/dispute/${dispute.id}`,
  });
  await notify(repository, [dispute.raisedBy, dispute.againstUserId], {
    kind: 'dispute_escalated', title: `A dispute you are in was escalated to round ${n}`,
    body: `${round.managerName} will decide it.`, link: `/dispute/${dispute.id}`,
  }, { except: user.id });

  return json(200, { dispute: saved, payment, simulatedPayment: true });
}

/** Round `n` of a dispute, just asked and paid for. */
export interface EscalatedJob { partition: string; id: string; n: number; entry: LedgerEntry; at: string }

/** The fee for it in the ledger, and the order open again if it was closed on the round before. */
export async function finishEscalation(repository: Repo, { partition, id, n, entry, at }: EscalatedJob): Promise<void> {
  const dispute = await repository.getDispute(partition, id);
  const round = dispute && roundsOf(dispute).find((row) => row.n === n);
  // Two pressed at once are two of the same round: only the one that was saved was paid for.
  if (!round || (round.payment?.gatewayRef ?? '') !== entry.gatewayRef) return;
  await everyStep([
    () => recordLedger(repository, entry),
    async () => {
      const opened = await changeOrder(repository, partition, (fresh) => {
        // Closed on this round's own decision by now: that closing stands.
        if (fresh.managerClosure?.disputeId !== id || fresh.managerClosure.round >= n) return null;
        const before = fresh.managerClosure.before;
        if (before) {
          fresh.status = before.status;
          fresh.stage = before.stage;
          fresh.completedAt = before.completedAt;
          fresh.checkpoints = { ...(fresh.checkpoints ?? {}), delivered: before.delivered };
        }
        fresh.managerClosure = null;
        if (fresh.buyerWonDispute === id) fresh.buyerWonDispute = null;
        fresh.updatedAt = at;
        note(fresh, `Reopened: the dispute was escalated to round ${n}, so the community manager's closing no longer stands.`, 'system');
        return fresh;
      });
      if (opened) await notify(repository, [opened.buyerId, opened.sellerId], {
        kind: 'dispute_escalated', title: 'An order is open again',
        body: `${opened.itemName}: its dispute went to round ${n}, so the order is active again until it is decided.`,
        link: `/order/${opened.id}`,
      });
    },
  ]);
}

/**
 * POST /api/disputes/{id}/close-order - the manager who made the latest
 * decision closes the disputed order.
 *
 * Nothing more can be done on it by either side. It moves no money: held
 * money is still released as the result says. Escalating the dispute reopens
 * the order automatically.
 */
async function closeOrder(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute, order } = found;
  if (!order) return error(409, 'no_order', 'This dispute has no order to close.');
  if (!communityActionsFor(dispute, user.id, undefined, order).includes('close_order')) {
    return error(409, 'cannot_close', order.managerClosure
      ? 'This order is already closed.'
      : 'Only the community manager who made the latest decision can close the order, once they have decided.');
  }
  if (isStopped(order.status) && order.status !== 'dispute_raised') {
    return error(409, 'cannot_close', 'This order has already ended.');
  }
  const round = [...roundsOf(dispute)].reverse().find((entry) => entry.decision)!;
  const now = new Date().toISOString();
  const fresh = (await repository.getOrder(order.id)) ?? order;
  if (fresh.managerClosure) return error(409, 'cannot_close', 'This order is already closed.');
  // The decision stands until it is escalated, so the order is finished:
  // delivered and settled, and its lot can complete. Where it stood is kept,
  // so an escalation can put it back.
  fresh.managerClosure = {
    disputeId: dispute.id, round: round.n, at: now, by: user.id, byName: round.managerName,
    before: { status: fresh.status, stage: fresh.stage, completedAt: fresh.completedAt, delivered: fresh.checkpoints?.delivered ?? null },
  };
  // Decided for the buyer: closed, but not a sale that came good (see `buyerWonDispute`).
  if (saleLost(fresh, dispute, round.decision!)) fresh.buyerWonDispute = dispute.id;
  if (!isStopped(fresh.status)) {
    fresh.status = 'delivered';
    fresh.stage = 'delivered';
    fresh.completedAt = fresh.completedAt ?? now;
    fresh.checkpoints = { ...(fresh.checkpoints ?? {}), delivered: fresh.checkpoints?.delivered ?? now };
  }
  fresh.updatedAt = now;
  note(fresh, `The community manager ${round.managerName} closed the order after the round ${round.n} decision. It is complete unless the dispute is escalated.`, user.id);
  const saved = await repository.updateOrder(fresh);
  if (!saved.buyerWonDispute) await stampCards(saved, repository);

  dispute.messages = [...dispute.messages, message(user.id, 'company',
    `${round.managerName} closed the order. It reopens if the dispute is escalated.`, [])];
  dispute.updatedAt = now;
  const committed = await commit(repository, dispute);
  await notify(repository, [order.buyerId, order.sellerId], {
    kind: 'dispute_action', title: 'The community manager closed an order',
    body: `${order.itemName}: closed after the round ${round.n} decision. Escalating the dispute reopens it.`,
    link: `/order/${order.id}`,
  });
  return json(200, { dispute: committed, order: seenBy(saved, user.id) });
}

/**
 * POST /api/disputes/{id}/take-down - the manager who made the latest decision
 * takes the disputed review, comment or post down.
 *
 * Their decision stands until it is escalated: until then it stays hidden and
 * marked as taken down, and an escalation puts it back under review. Once the
 * result is final it is removed for good.
 */
async function takeDown(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute } = found;
  if (!communityActionsFor(dispute, user.id).includes('take_down')) {
    return error(409, 'cannot_take_down', dispute.subjectState === 'taken_down'
      ? 'It is already taken down.'
      : 'Only the community manager whose decision went against its author can take it down.');
  }
  const round = [...roundsOf(dispute)].reverse().find((entry) => entry.decision)!;
  const what = DISPUTE_SUBJECT_LABELS[dispute.subjectRef!.type].toLowerCase();
  const now = new Date().toISOString();
  const saved = await takeDownSubject(repository, dispute, round.managerId, round.managerName);
  saved.messages = [...saved.messages, message(user.id, 'company',
    isClosed(saved)
      ? `${round.managerName} took the ${what} down.`
      : `${round.managerName} took the ${what} down. It stays down unless the dispute is escalated.`, [])];
  saved.updatedAt = now;
  const committed = await commit(repository, saved);
  await notify(repository, [dispute.subjectRef!.ownerId], {
    kind: 'dispute_action', title: `A community manager took your ${what} down`,
    body: isClosed(saved) ? 'The dispute about it went against you.' : 'The decision on its dispute went against you. Escalating it puts it back under review.',
    link: `/dispute/${dispute.id}`,
  });
  return json(200, { dispute: committed });
}

/**
 * POST /api/disputes/{id}/agree - a party agrees with the decision on the table.
 *
 * When both have, nobody is left to escalate it and it is final at once; the
 * manager then releases any held money. A party who never answers is taken
 * to agree when the escalation window closes.
 */
async function agree(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute, order } = found;

  if (!communityActionsFor(dispute, user.id).includes('agree')) {
    return error(409, 'cannot_agree', dispute.status === 'decided'
      ? 'You have already agreed with this decision.'
      : 'There is no decision to agree with right now.');
  }
  const round = currentRound(dispute)!;
  const now = new Date().toISOString();
  dispute.agreements = [...(dispute.agreements ?? []), { userId: user.id, round: round.n, at: now }];
  dispute.messages = [...dispute.messages, message(user.id, voiceOf(dispute, order, user.id), `Agreed with the round ${round.n} decision.`, [])];
  dispute.updatedAt = now;

  let saved: Dispute;
  if (bothAgreed(dispute)) {
    saved = await bringReleaseUpToDate(repository, await finalizeDecided(repository, dispute));
  } else {
    saved = await commit(repository, dispute);
    const other = dispute.raisedBy === user.id ? dispute.againstUserId : dispute.raisedBy;
    await notify(repository, [other, round.managerId], {
      kind: 'dispute_replied',
      title: 'The other side agreed with the decision',
      body: dispute.reason.slice(0, 140),
      link: `/dispute/${dispute.id}`,
    });
  }
  return json(200, { dispute: saved, order: order ? seenBy(await repository.getOrder(order.id), user.id) : null });
}

/**
 * POST /api/disputes/{id}/release - the community manager releases the held
 * payment as agreed: some or all to the buyer, the rest to the seller.
 *
 * The third agreement. Only the manager the release is with, only once the
 * result is agreed, and only once. Figmark moves the money through the
 * gateway; the manager never holds it.
 */
async function release(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const found = await loadDispute(request, repository, user.id);
  if ('refusal' in found) return found.refusal;
  const { dispute, order } = found;

  if (!order || dispute.releaseDuty?.managerId !== user.id) {
    return error(403, 'forbidden', 'Only the community manager this release is with can release it.');
  }
  if (!isManager(await repository.getUserById(user.id))) {
    return error(403, 'not_a_manager', 'You are no longer a community manager, so this release is being handed on.');
  }
  if (user.mfaRequired) throw staffMfaMissing();
  if (!communityActionsFor(dispute, user.id).includes('release') || order.hold.state !== 'disputed') {
    return error(409, 'not_releasable', dispute.release
      ? 'This payment has already been released.'
      : 'The result is not agreed yet, so the payment stays held.');
  }

  const toBuyer = dispute.resolution?.refundMinor ?? 0;
  dispute.updatedAt = new Date().toISOString();
  dispute.messages = [...dispute.messages, message(user.id, 'manager', 'Released the held payment as agreed.', [])];
  const saved = await moveHeld(repository, dispute, order, toBuyer,
    `Dispute settled: released by ${managerName((await repository.getUserById(user.id))!)} as agreed.`, user.id);
  await notify(repository, [order.buyerId, order.sellerId], {
    kind: 'payment_released',
    title: 'The held payment was released as agreed',
    body: order.itemName,
    link: `/dispute/${dispute.id}`,
  });
  return json(200, { dispute, order: seenBy(saved, user.id) });
}

/* ── The community manager's workspace ───────────────────────────────────── */

/** The person asking, if they are an appointed community manager. */
async function asManager(request: HttpRequest, repository: Repo) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const me = await repository.getUserById(user.id);
  return me?.managerRights ? me : null;
}

/**
 * GET /api/community/cases - Services → My Job → Community Service.
 *
 * Every dispute this manager has held a round of, with the ones waiting on
 * them first; what they have earned; and how their decisions have stood up.
 */
async function cases(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const me = await asManager(request, repository);
  if (!me) return error(403, 'not_a_manager', 'Only community managers have a Community Service desk.');

  const all = await Promise.all((await repository.listDisputesForManager(me.id))
    .map(async (entry) => bringReleaseUpToDate(repository, await bringUpToDate(repository, entry))));
  const people = new Map((await repository.listUsersByIds([
    ...new Set(all.flatMap((dispute) => [dispute.raisedBy, dispute.againstUserId])),
  ])).map((person) => [person.id, person]));

  const rows = all.map((dispute) => {
    const round = currentRound(dispute);
    const mine = roundsOf(dispute).filter((entry) => entry.managerId === me.id);
    const deciding = !isClosed(dispute) && round?.managerId === me.id && !round.decision;
    const releasing = dispute.status === 'resolved' && !dispute.release && dispute.releaseDuty?.managerId === me.id;
    const waiting = deciding || releasing;
    return {
      id: dispute.id,
      reason: dispute.reason,
      status: dispute.status,
      about: dispute.subjectRef ? DISPUTE_SUBJECT_LABELS[dispute.subjectRef.type] : 'Purchase',
      protected: holdsMoney(dispute) && !dispute.subjectRef,
      raiser: sideName(dispute, people.get(dispute.raisedBy)),
      respondent: sideName(dispute, people.get(dispute.againstUserId)),
      round: round?.n ?? 1,
      myRounds: mine.map((entry) => entry.n),
      waitingOnMe: waiting,
      decideBy: deciding ? round!.decideBy : releasing ? dispute.releaseDuty!.dueBy : null,
      overdue: deciding ? decisionOverdue(round) : releasing && releaseOverdue(dispute.releaseDuty),
      /** Agreed by all, waiting for this manager to release the held payment. */
      releaseDue: releasing,
      result: dispute.result ?? null,
      updatedAt: dispute.updatedAt,
    };
  }).sort((a, b) => Number(b.waitingOnMe) - Number(a.waitingOnMe) || b.updatedAt.localeCompare(a.updatedAt));

  // Overturned: a round they decided whose decision did not end up standing.
  let decided = 0;
  let overturned = 0;
  let totalHours = 0;
  for (const dispute of all) {
    const standing = dispute.result?.how === 'decided' ? standingDecision(dispute) : null;
    for (const round of roundsOf(dispute)) {
      if (round.managerId !== me.id || !round.decision) continue;
      decided += 1;
      totalHours += (Date.parse(round.decision.decidedAt) - Date.parse(round.assignedAt)) / 3_600_000;
      if (standing && round.decision.favour !== standing.favour) overturned += 1;
    }
  }
  const earned = (await loadLedger(repository)).filter((entry) => entry.managerId === me.id);

  // Paid appeals against a pause or warning, assigned to this manager.
  const appeals = (await appealsForManager(repository, me.id)).map((person) => {
    const appeal = person.behaviour!.appeal!;
    const pause = person.tradeOverride;
    return {
      userId: person.id,
      name: personName(person),
      text: appeal.text,
      attachments: appeal.attachments ?? [],
      at: appeal.at,
      decideBy: appeal.decideBy ?? null,
      overdue: Boolean(appeal.decideBy && Date.parse(appeal.decideBy) < Date.now()),
      paused: {
        buy: pause?.buy === 'block', sell: pause?.sell === 'block', reason: pause?.buy === 'block' || pause?.sell === 'block' ? pause.reason : null,
      },
      warnings: (person.behaviour!.warnings ?? []).map((warning) => ({
        label: BEHAVIOUR_LABELS[warning.kind]?.label ?? warning.kind, count: warning.count, limit: warning.limit,
      })),
      appealNumber: person.behaviour!.appeals ?? 1,
    };
  });

  return json(200, {
    appeals,
    manager: { id: me.id, name: managerName(me), available: me.managerRights!.available !== false, since: me.managerRights!.grantedAt },
    openCases: await openCaseCount(repository, me.id),
    cases: rows,
    stats: {
      decided,
      overturned,
      averageHoursToDecide: decided ? Math.round(totalHours / decided) : null,
    },
    earnings: {
      totalMinor: earned.reduce((sum, entry) => sum + entry.managerShareMinor, 0),
      payments: earned.slice(-50).reverse().map((entry) => ({
        id: entry.id, kind: entry.kind, amountMinor: entry.amountMinor, shareMinor: entry.managerShareMinor,
        reference: entry.reference, paidAt: entry.paidAt, currency: entry.currency,
      })),
    },
  });
}

/**
 * POST /api/community/appeals/{id}/decide - `{ outcome: 'restore' | 'keep', note }`:
 * the community manager assigned to a paid appeal decides it.
 */
async function decideAppeal(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const me = await asManager(request, repository);
  if (!me) return error(403, 'not_a_manager', 'Only community managers decide appeals.');
  const body = await bodyOf<{ outcome?: string; note?: string }>(request);
  const outcome = body?.outcome;
  if (outcome !== 'restore' && outcome !== 'keep') return error(400, 'invalid_outcome', 'Hand it back, or keep things as they are.');
  const note = (body?.note ?? '').trim().slice(0, 500);
  if (note.length < 10) return error(400, 'note_required', 'Tell them why, in a sentence or two. They are sent it.');
  const done = await decideAppealAsManager(repository, me.id, String(request.params.id ?? ''), outcome, note);
  if ('refused' in done) return error(done.status, 'not_found', done.refused);
  return json(200, { decided: outcome });
}

/** POST /api/community/availability - a manager switches themselves on or off for new cases. */
async function availability(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const me = await asManager(request, repository);
  if (!me) return error(403, 'not_a_manager', 'Only community managers set their availability.');
  const body = await bodyOf<{ available?: boolean }>(request);
  if (!body || typeof body.available !== 'boolean') return error(400, 'invalid_request', 'Say whether you are available.');
  me.managerRights = { ...me.managerRights!, available: body.available };
  me.updatedAt = new Date().toISOString();
  await repository.updateUser(me);
  return json(200, { available: body.available });
}

/**
 * GET /api/community/managers - who could hear a new dispute, for the picker.
 *
 * `against` leaves out the person it would be against, as well as the asker:
 * neither party can decide it.
 */
async function managers(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const against = request.query.get('against');
  const settings = await marketSettings(repository);
  const open = await availableManagers(repository, [user.id, ...(against ? [against] : [])]);
  return json(200, {
    feeMinor: feeNow(settings.disputeFeeMinor),
    currency: 'INR',
    managers: open.map(({ user: manager, open: openNow }) => ({
      id: manager.id,
      name: managerName(manager),
      since: manager.managerRights!.grantedAt,
      openCases: openNow,
    })),
  });
}

/**
 * GET /api/community/team - every appointed community manager, for the badge.
 *
 * Public: the badge sits beside their name wherever it appears, signed in or
 * not. Ids and their own handle only - not their shop's: the role is a
 * person's, and a shop is not labelled with it - plus the date they were
 * appointed.
 */
async function team(_request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const people = (await repository.listManagers()).filter((person) => person.managerRights && !person.suspended);
  return json(200, {
    managers: people.map((person) => ({
      id: person.id,
      handles: [person.username].filter((handle): handle is string => !!handle),
      since: person.managerRights!.grantedAt,
    })),
  });
}

/** GET /api/community/notices?forum= - the warnings managers have put in front of everybody. */
async function notices(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  return json(200, { notices: await activeNotices(repository, request.query.get('forum') || null) });
}

/** GET /api/community/standing/{id} - the alert on a page, and its "dispute lost" flags. Public. */
async function standing(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const id = request.params.id;
  const person = id ? await repository.getUserById(id) : null;
  if (!person) return error(404, 'not_found', 'No such member.');
  return json(200, {
    alert: activeAlert(person),
    flags: person.standing?.flags ?? [],
    disputes: {
      won: (person.buyerTrust.disputesWon ?? 0) + (person.sellerTrust.disputesWon ?? 0),
      lost: person.buyerTrust.disputesLost + person.sellerTrust.disputesLost,
      settled: (person.buyerTrust.disputesSettled ?? 0) + (person.sellerTrust.disputesSettled ?? 0),
    },
  });
}

/**
 * Every hour, every open dispute is brought up to date: a manager past their
 * deadline is reported to the operators and, a day later, loses the round
 * to the next available one; a decision both parties agreed with, or whose
 * escalation window closed, becomes final; and a release left undone is
 * reported, then reassigned, the same way. Reads do the same, so this only
 * matters for disputes nobody opens.
 */
async function clock(_timer: Timer, context: InvocationContext): Promise<void> {
  /* Each on its own: one record that cannot be read or saved is logged, and
     must not leave every dispute after it past its deadline. */
  const each = async (disputes: Dispute[], work: (dispute: Dispute) => Promise<unknown>) => {
    for (const dispute of disputes) {
      try {
        await work(dispute);
      } catch (err) {
        context.error(`dispute clock failed on ${dispute.id}`, err);
      }
    }
  };
  try {
    const repository = await getRepository();
    for (const status of ['awaiting_response', 'in_discussion', 'decided', 'under_mediation']) {
      await each(await repository.listDisputes(status), async (dispute) => bringReleaseUpToDate(repository, await bringUpToDate(repository, dispute)));
    }
    // Agreed results whose held money nobody has released yet.
    await each((await repository.listDisputes('resolved')).filter((dispute) => !dispute.release && holdsMoney(dispute)),
      (dispute) => bringReleaseUpToDate(repository, dispute));
  } catch (err) {
    context.error('dispute clock failed', err);
  }
}

export const openDisputeRoute = handler(open);
export const raiseSubjectDisputeRoute = handler(raise);
export const decideAppealRoute = handler(decideAppeal);
export const readDisputeRoute = handler(read);
export const replyDisputeRoute = handler(reply);
export const offerDisputeRoute = handler(offer);
export const acceptDisputeRoute = handler(accept);
export const withdrawDisputeRoute = handler(withdraw);
export const escalateDisputeRoute = handler(escalate);
export const decideDisputeRoute = handler(decide);
export const agreeDisputeRoute = handler(agree);
export const closeOrderDisputeRoute = handler(closeOrder);
export const takeDownDisputeRoute = handler(takeDown);
export const releaseDisputeRoute = handler(release);
export const communityCasesRoute = handler(cases);
export const communityAvailabilityRoute = handler(availability);
export const communityManagersRoute = handler(managers);
export const communityNoticesRoute = handler(notices);
export const communityTeamRoute = handler(team);
export const communityStandingRoute = handler(standing);
export const disputeClock = clock;

const anon = { authLevel: 'anonymous' } as const;

app.http('order-dispute', { ...anon, methods: ['POST'], route: 'orders/{id}/dispute', handler: openDisputeRoute });
app.http('dispute-raise', { ...anon, methods: ['POST'], route: 'disputes', handler: raiseSubjectDisputeRoute });
app.http('dispute-read', { ...anon, methods: ['GET'], route: 'disputes/{id}', handler: readDisputeRoute });
app.http('dispute-reply', { ...anon, methods: ['POST'], route: 'disputes/{id}/reply', handler: replyDisputeRoute });
app.http('dispute-offer', { ...anon, methods: ['POST'], route: 'disputes/{id}/offer', handler: offerDisputeRoute });
app.http('dispute-accept', { ...anon, methods: ['POST'], route: 'disputes/{id}/accept', handler: acceptDisputeRoute });
app.http('dispute-withdraw', { ...anon, methods: ['POST'], route: 'disputes/{id}/withdraw', handler: withdrawDisputeRoute });
app.http('dispute-escalate', { ...anon, methods: ['POST'], route: 'disputes/{id}/escalate', handler: escalateDisputeRoute });
app.http('dispute-decide', { ...anon, methods: ['POST'], route: 'disputes/{id}/decide', handler: decideDisputeRoute });
app.http('dispute-agree', { ...anon, methods: ['POST'], route: 'disputes/{id}/agree', handler: agreeDisputeRoute });
app.http('dispute-close-order', { ...anon, methods: ['POST'], route: 'disputes/{id}/close-order', handler: closeOrderDisputeRoute });
app.http('dispute-take-down', { ...anon, methods: ['POST'], route: 'disputes/{id}/take-down', handler: takeDownDisputeRoute });
app.http('dispute-release', { ...anon, methods: ['POST'], route: 'disputes/{id}/release', handler: releaseDisputeRoute });
app.http('community-cases', { ...anon, methods: ['GET'], route: 'community/cases', handler: communityCasesRoute });
app.http('community-appeal-decide', { ...anon, methods: ['POST'], route: 'community/appeals/{id}/decide', handler: decideAppealRoute });
app.http('community-availability', { ...anon, methods: ['POST'], route: 'community/availability', handler: communityAvailabilityRoute });
app.http('community-managers', { ...anon, methods: ['GET'], route: 'community/managers', handler: communityManagersRoute });
app.http('community-team', { ...anon, methods: ['GET'], route: 'community/team', handler: communityTeamRoute });
app.http('community-notices', { ...anon, methods: ['GET'], route: 'community/notices', handler: communityNoticesRoute });
app.http('community-standing', { ...anon, methods: ['GET'], route: 'community/standing/{id}', handler: communityStandingRoute });
