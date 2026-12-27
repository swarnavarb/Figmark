import {
  BUYER_DISPUTE_REASONS,
  SELLER_DISPUTE_REASONS,
  DISPUTE_STATUS_LABELS,
  type DisputeReason,
  type DisputeStatus,
} from './enums.js';
import type {
  Dispute, DisputeDecision, DisputeRound, ReleaseDuty, DisputeSanctionKind, DisputeSubjectType, DisputeTopic, DisputeOffer,
} from './models.js';
import { ACTION_XP } from './quest.js';
import type { OrderSide } from './orders.js';
import type { Order, SettlementKind } from './models.js';
import { rupees } from './money.js';
import { creditLeft, orderMoney, reversalCredit } from './payments.js';

/**
 * How a contested order gets settled.
 *
 * Three things shape all of it.
 *
 * Either side can open one. A seller has grievances too — a buyer who will not
 * confirm delivery of a parcel the courier says it delivered has the seller's
 * money and their silence, and "wait for the clock" is not an answer.
 *
 * Most disputes are not contested. The seller often knows the corner was
 * crushed and would rather refund half than argue about it, so an offer the
 * other side accepts in one tap settles it without the company hearing about
 * it at all. That is the outcome to design for.
 *
 * The company decides last, not first. A missed deadline escalates a dispute to
 * mediation; it never decides one. Auto-refunding on silence would be farmable
 * by anyone patient enough to say nothing.
 */

/** Every topic, in the words both sides read. */
export const DISPUTE_TOPIC_LABELS: Record<DisputeTopic, string> = {
  held_payment: 'Held payment',
  payment_rejected: 'Payment not acknowledged',
  refund_rejected: 'Refund not acknowledged',
  reversal_rejected: 'Reversal not acknowledged',
  general: 'About the order',
};

/** Only a held-payment dispute is about money Figmark is holding, so only it can settle by moving money. */
export function holdsMoney(dispute: Pick<Dispute, 'topic'>): boolean {
  return (dispute.topic ?? 'held_payment') === 'held_payment';
}


/** The reasons each side may give. A seller cannot claim a parcel never arrived. */
export function reasonsFor(side: OrderSide): readonly DisputeReason[] {
  return side === 'buyer' ? BUYER_DISPUTE_REASONS : SELLER_DISPUTE_REASONS;
}





/* ── Community disputes: rounds, escalation and the final result ────────── */

/**
 * The rules every dispute now runs on, whatever it is about.
 *
 * A community manager decides each round, and there are at most three: the
 * dispute as raised, and two escalations. Every round is paid - raising by the
 * person raising it (free on a protected purchase, whose protection fee
 * already bought it), an escalation by whoever escalates - and nothing is
 * refunded, whatever the outcome.
 *
 * The final result is the best of the decisions given: two that agree stand,
 * whatever came before or after. When the first two agree a third round could
 * not change anything, so it is not offered. When nobody escalates in time,
 * the latest decision stands.
 *
 * Either party may settle with the other at any point before it is final,
 * without the manager. A settlement has no winner and no loser, and voids
 * every decision before it.
 */

export const MAX_ROUNDS = 3;

const DAY_MS = 86_400_000;

export const DISPUTE_SUBJECT_LABELS: Record<DisputeSubjectType, string> = {
  review: 'Trade review',
  store_review: 'Page review',
  comment: 'Listing comment',
  post_comment: 'Post comment',
  post: 'Feed post',
  forum_post: 'Forum post',
  user: 'Member',
  parcel: 'Parcel',
};

/** Whether a dispute's subject is something written, which can be hidden and taken down. A person or a parcel is not. */
export function subjectIsContent(type: DisputeSubjectType): boolean {
  return type !== 'user' && type !== 'parcel';
}

/**
 * Actions a community manager can ask for on the losing side's profile - or
 * their shop page, when the dispute was with the shop.
 *
 * The manager only asks: ticking one records the request, and nothing happens
 * to anybody until the result is final and a Figmark admin approves it (the
 * admin writes or adjusts the wording, days and severity on the way through).
 * There is no "dispute lost" flag: every dispute won or lost is counted on the
 * profile or shop page automatically.
 */
export const SANCTION_LABELS: Record<DisputeSanctionKind, string> = {
  remove_content: 'Take it down',
  warning_post: 'Warning post in the feed or a forum',
  /** Older decisions only: no longer offered. */
  flag: 'Flag as "dispute lost"',
  rating_reduction: 'Reduce their rating',
  alert_banner: 'Alert banner on their profile',
  xp_deduction: 'Take XP away',
};

/**
 * What a manager may ask the admin for, in the order the form lists them.
 *
 * Taking the disputed review, comment or post down is not among them: that
 * is the manager's own call, carried out when the result is final (see
 * `subjectTakenDown`). Otherwise it is put back up with a new date.
 */
export const REQUESTABLE_SANCTIONS: readonly DisputeSanctionKind[] = [
  'warning_post', 'rating_reduction', 'alert_banner', 'xp_deduction',
];

/** What a decision may carry: the admin's requests, and the manager's own take-down. */
export const DECISION_SANCTIONS: readonly DisputeSanctionKind[] = ['remove_content', ...REQUESTABLE_SANCTIONS];

/** Whether the decision that stands takes the disputed content down. */
export function subjectTakenDown(decision: Pick<DisputeDecision, 'sanctions'> | null | undefined): boolean {
  return Boolean(decision?.sanctions.some((sanction) => sanction.kind === 'remove_content'));
}

/** The label for an action on a shop's page rather than a person's profile. */
export function sanctionLabel(kind: DisputeSanctionKind, shop = false): string {
  if (shop && kind === 'alert_banner') return 'Alert banner on their shop page';
  if (shop && kind === 'rating_reduction') return 'Reduce their shop rating';
  return SANCTION_LABELS[kind];
}

/** Actions an admin must put words to before approving, if the manager left none. */
export const NEEDS_WORDS: readonly DisputeSanctionKind[] = ['warning_post', 'alert_banner'];

/**
 * Accounts with requests from more than one dispute waiting on an admin.
 *
 * One decision asking for two things is one request; two managers on two
 * different disputes asking about the same account is a pattern, and the
 * admin is told about it on the dashboard.
 */
export function repeatedTargets<T extends {
  status: string; disputeId: string; targetName: string; sanction: { targetUserId: string };
}>(actions: readonly T[]): { targetUserId: string; targetName: string; disputes: number; actions: number }[] {
  const byTarget = new Map<string, { targetName: string; disputes: Set<string>; actions: number }>();
  for (const action of actions) {
    if (action.status !== 'pending') continue;
    const entry = byTarget.get(action.sanction.targetUserId)
      ?? { targetName: action.targetName, disputes: new Set<string>(), actions: 0 };
    entry.disputes.add(action.disputeId);
    entry.actions += 1;
    byTarget.set(action.sanction.targetUserId, entry);
  }
  return [...byTarget.entries()]
    .filter(([, entry]) => entry.disputes.size > 1)
    .map(([targetUserId, entry]) => ({ targetUserId, targetName: entry.targetName, disputes: entry.disputes.size, actions: entry.actions }))
    .sort((a, b) => b.disputes - a.disputes || b.actions - a.actions);
}

/** XP taken for each severity: lost disputes cost a store severely, as they should. */
export const XP_PENALTY = { light: ACTION_XP * 10, severe: ACTION_XP * 40 } as const;

/** Every round, old disputes included: one from before rounds existed reads as having none yet. */
export function roundsOf(dispute: Pick<Dispute, 'rounds'>): DisputeRound[] {
  return dispute.rounds ?? [];
}

export function currentRound(dispute: Pick<Dispute, 'rounds'>): DisputeRound | null {
  const rounds = roundsOf(dispute);
  return rounds[rounds.length - 1] ?? null;
}

/**
 * A dispute's status in the words of whoever is reading it. "Waiting on the
 * other side" is only true for the one who raised it: the person it is
 * against is the one being waited on, and has to be told it is their turn.
 */
export function disputeStatusLabel(status: DisputeStatus, role: 'raiser' | 'respondent' | string | null): string {
  if (status === 'awaiting_response') {
    if (role === 'respondent') return 'Your turn to answer';
    if (role !== 'raiser') return 'Waiting on the respondent';
  }
  return DISPUTE_STATUS_LABELS[status];
}

export function isClosed(dispute: Pick<Dispute, 'status'>): boolean {
  return dispute.status === 'resolved' || dispute.status === 'withdrawn';
}

/** The decisions given so far, in round order. */
export function decisionsOf(dispute: Pick<Dispute, 'rounds'>): { round: number; decision: DisputeDecision }[] {
  return roundsOf(dispute)
    .filter((round) => round.decision)
    .map((round) => ({ round: round.n, decision: round.decision! }));
}

/**
 * Where the decisions point: two that agree, or else the latest.
 *
 * `finalRound` is the round whose decision stands - the latest of the two that
 * agree - so its sanctions and its refund are the ones carried out.
 */
export function standingDecision(dispute: Pick<Dispute, 'rounds'>): { favour: 'raiser' | 'respondent'; finalRound: number; decision: DisputeDecision } | null {
  const given = decisionsOf(dispute);
  if (given.length === 0) return null;
  for (const favour of ['raiser', 'respondent'] as const) {
    const agreeing = given.filter((entry) => entry.decision.favour === favour);
    if (agreeing.length >= 2) {
      const last = agreeing[agreeing.length - 1]!;
      return { favour, finalRound: last.round, decision: last.decision };
    }
  }
  const latest = given[given.length - 1]!;
  return { favour: latest.decision.favour, finalRound: latest.round, decision: latest.decision };
}

/** True once two decisions agree: nothing a further round decides could change it. */
export function majorityReached(dispute: Pick<Dispute, 'rounds'>): boolean {
  const given = decisionsOf(dispute);
  return (['raiser', 'respondent'] as const).some(
    (favour) => given.filter((entry) => entry.decision.favour === favour).length >= 2,
  );
}

/** The parties: who raised it, and who it is against. */
export function partiesOf(dispute: Pick<Dispute, 'raisedBy' | 'againstUserId'>): [string, string] {
  return [dispute.raisedBy, dispute.againstUserId];
}

export function isParty(dispute: Pick<Dispute, 'raisedBy' | 'againstUserId'>, userId: string): boolean {
  return dispute.raisedBy === userId || dispute.againstUserId === userId;
}

/** Who the latest decision went against - the only person who may escalate it. */
export function losingPartyOfLatest(dispute: Pick<Dispute, 'rounds' | 'raisedBy' | 'againstUserId'>): string | null {
  const latest = [...decisionsOf(dispute)].pop();
  if (!latest) return null;
  return latest.decision.favour === 'raiser' ? dispute.againstUserId : dispute.raisedBy;
}

/** Whether another round can be had at all, whoever asks. */
export function escalationOpen(
  dispute: Pick<Dispute, 'status' | 'rounds' | 'escalateBy'>,
  now = new Date(),
): boolean {
  if (dispute.status !== 'decided') return false;
  const rounds = roundsOf(dispute);
  if (rounds.length >= MAX_ROUNDS) return false;
  // The first two agreeing settles it: a third could not change the result.
  if (majorityReached(dispute)) return false;
  return Boolean(dispute.escalateBy && new Date(dispute.escalateBy).getTime() > now.getTime());
}

/**
 * Whether a decided dispute is now final: both parties agreed with the
 * decision, no further round can be had, or the window to ask for one has
 * closed - a party who never answered is taken to agree with the manager.
 * Read from the clock, the way auto-release is, so no scheduler has to
 * remember to do it.
 */
export function finalDue(
  dispute: Pick<Dispute, 'status' | 'rounds' | 'escalateBy' | 'raisedBy' | 'againstUserId'> & Partial<Pick<Dispute, 'agreements'>>,
  now = new Date(),
): boolean {
  if (dispute.status !== 'decided') return false;
  return bothAgreed(dispute) || !escalationOpen(dispute, now);
}

/** A manager past their deadline, waiting on an operator to reassign. */
export function decisionOverdue(round: Pick<DisputeRound, 'decideBy' | 'decision'> | null, now = new Date()): boolean {
  return Boolean(round && !round.decision && new Date(round.decideBy).getTime() <= now.getTime());
}

/** The grace days (`reassignGraceDays`) past the deadline with no operator acting: the system reassigns. */
export function autoReassignDue(round: Pick<DisputeRound, 'decideBy' | 'decision'> | null, graceDays: number, now = new Date()): boolean {
  return Boolean(round && !round.decision
    && new Date(round.decideBy).getTime() + graceDays * DAY_MS <= now.getTime());
}

/**
 * When a round is due under the settings as they are now, if that is sooner
 * than the date it was given: shortening the decision window reaches rounds
 * already open, instead of leaving them on the old, longer clock. Round one as
 * first assigned also waits out the other side's days to answer.
 */
export function tightenedDecideBy(
  round: Pick<DisputeRound, 'n' | 'assignedAt' | 'reassigned' | 'decideBy'>,
  settings: { responseDays: number; decisionDays: number },
): string {
  const firstHolder = round.n === 1 && !(round.reassigned ?? []).length;
  const due = inDays(settings.decisionDays + (firstHolder ? settings.responseDays : 0), new Date(round.assignedAt));
  return Date.parse(due) < Date.parse(round.decideBy) ? due : round.decideBy;
}

/** The release is past due: the operators are told. */
export function releaseOverdue(duty: Pick<ReleaseDuty, 'dueBy'> | null | undefined, now = new Date()): boolean {
  return Boolean(duty && new Date(duty.dueBy).getTime() <= now.getTime());
}

/** The same grace days past the release deadline with no operator acting: another manager takes it. */
export function releaseReassignDue(duty: Pick<ReleaseDuty, 'dueBy'> | null | undefined, graceDays: number, now = new Date()): boolean {
  return Boolean(duty && new Date(duty.dueBy).getTime() + graceDays * DAY_MS <= now.getTime());
}

/** Whether a settlement on the table came from the manager, and so needs both parties to take it. */
export function offerFromManager(dispute: Pick<Dispute, 'offer' | 'raisedBy' | 'againstUserId'>): boolean {
  return Boolean(dispute.offer && !isParty(dispute, dispute.offer.fromUserId));
}

/** Whether this party has agreed with the decision now on the table. */
export function hasAgreed(dispute: Pick<Dispute, 'rounds' | 'agreements'>, userId: string): boolean {
  const round = currentRound(dispute);
  if (!round?.decision) return false;
  return (dispute.agreements ?? []).some((entry) => entry.userId === userId && entry.round === round.n);
}

/** Both parties agreed with the current decision: nobody is left to escalate it. */
export function bothAgreed(dispute: Pick<Dispute, 'rounds' | 'agreements' | 'raisedBy' | 'againstUserId'>): boolean {
  return partiesOf(dispute).every((party) => hasAgreed(dispute, party));
}

export type CommunityAction =
  | 'reply' | 'propose_settlement' | 'accept_settlement' | 'withdraw' | 'escalate' | 'decide' | 'agree' | 'release'
  | 'close_order' | 'take_down';

/** A disputed review stays public, marked, until it is decided. Posts and comments are hidden meanwhile. */
export const subjectStaysUp = (type: string): boolean => type === 'review' || type === 'store_review';

/**
 * Whether this manager may take the disputed review, comment or post down
 * now: the manager who made the latest decision, when it went against whoever
 * wrote it. While the decision can still be escalated it stays hidden and
 * marked as taken down, and an escalation puts it back under review; once the
 * result is final it is removed for good.
 */
export function canTakeDown(
  dispute: Pick<Dispute, 'status' | 'rounds' | 'subjectRef' | 'raisedBy' | 'againstUserId'> & Partial<Pick<Dispute, 'subjectState' | 'result'>>,
  viewerId: string,
): boolean {
  const subject = dispute.subjectRef;
  if (!subject || !subjectIsContent(subject.type)) return false;
  if (dispute.subjectState === 'taken_down') return false;
  if (dispute.status === 'resolved' ? dispute.result?.how !== 'decided' : dispute.status !== 'decided') return false;
  const latest = [...roundsOf(dispute)].reverse().find((round) => round.decision);
  if (!latest || latest.managerId !== viewerId) return false;
  const loser = latest.decision!.favour === 'raiser' ? dispute.againstUserId : dispute.raisedBy;
  return loser === subject.ownerId;
}

/**
 * Whether this manager may close the disputed order now: once a decision has
 * been made, by the manager who made the latest one, while the order is not
 * already closed. Escalating reopens it; the next round's manager may close it
 * again once they decide.
 */
export function canCloseOrder(
  dispute: Pick<Dispute, 'status' | 'rounds'>,
  order: Pick<Order, 'managerClosure'> | null | undefined,
  viewerId: string,
): boolean {
  if (!order || order.managerClosure) return false;
  if (dispute.status !== 'decided' && !(dispute.status === 'resolved' && decisionsOf(dispute).length > 0)) return false;
  const latest = [...roundsOf(dispute)].reverse().find((round) => round.decision);
  return latest?.managerId === viewerId;
}

/**
 * What this person may do now, on the dispute page.
 *
 * The parties talk, settle, agree with a decision or escalate it; the manager
 * on the current round talks and decides. Once the result is agreed, the
 * manager responsible releases the held money - Figmark holds it, the
 * manager says where it goes.
 */
export function communityActionsFor(
  dispute: Pick<Dispute, 'status' | 'raisedBy' | 'againstUserId' | 'offer' | 'rounds' | 'escalateBy' | 'topic'>
    & Partial<Pick<Dispute, 'respondByAt' | 'agreements' | 'releaseDuty' | 'release' | 'subjectRef' | 'subjectState' | 'result'>>,
  viewerId: string,
  now = new Date(),
  /** The disputed order, when there is one: its manager may close it once they decide. */
  order?: Pick<Order, 'managerClosure'> | null,
): CommunityAction[] {
  const round = currentRound(dispute);
  const actions: CommunityAction[] = [];
  const party = isParty(dispute, viewerId);
  const managing = round?.managerId === viewerId;
  if (canCloseOrder(dispute, order, viewerId)) actions.push('close_order');
  if (canTakeDown({ ...dispute, subjectRef: dispute.subjectRef ?? null }, viewerId)) actions.push('take_down');

  if (isClosed(dispute)) {
    if (dispute.status === 'resolved' && dispute.releaseDuty?.managerId === viewerId && !dispute.release) {
      actions.push('release');
    }
    return actions;
  }

  // The chat closes once a decision is recorded: what is left is acting on
  // it - agreeing, escalating, settling - and an escalation opens it again.
  const decided = dispute.status === 'decided';
  if ((party || managing) && !decided) actions.push('reply');
  // The manager may put terms to both of them too - a mediator's proposal,
  // which settles only once both parties take it.
  if (managing && !decided) actions.push('propose_settlement');
  if (party) {
    actions.push('propose_settlement');
    if (dispute.offer && dispute.offer.fromUserId !== viewerId && !(dispute.offer.acceptedBy ?? []).includes(viewerId)) {
      actions.push('accept_settlement');
    }
    // Withdrawing is for before anyone has decided anything: afterwards it
    // would be a way out of a decision that went against you.
    if (dispute.raisedBy === viewerId && decisionsOf(dispute).length === 0) actions.push('withdraw');
    if (dispute.status === 'decided' && !hasAgreed(dispute, viewerId)) actions.push('agree');
    if (escalationOpen(dispute, now) && losingPartyOfLatest(dispute) === viewerId) actions.push('escalate');
  }
  // Round one waits for the other side to answer, or for their days to run out.
  const heard = !(round?.n === 1 && dispute.status === 'awaiting_response'
    && dispute.respondByAt && new Date(dispute.respondByAt).getTime() > now.getTime());
  if (managing && round && !round.decision && heard) actions.push('decide');
  return actions;
}

/* ── Settlements ─────────────────────────────────────────────────────────── */

/** One thing given back to the buyer, or still owed to them. */
export interface MoneyBack {
  id: string;
  at: string;
  /** `moved` - put towards another of the buyer's orders. */
  kind: 'refund' | 'store_credit' | 'moved';
  amountMinor: number;
  status: 'awaiting' | 'received' | 'not_received' | 'credited' | 'owed' | 'kept' | 'choosing';
  why: string;
  reference: string | null;
  proofUrl: string | null;
  /** Given by the shop without naming this order when false. */
  onOrder: boolean;
  /** After the dispute was raised, rather than before. */
  during: boolean;
}

/** The purchase behind a dispute, for the two sides and the community manager alike. */
export interface DisputePurchase {
  itemName: string;
  /** The item's page, when this viewer can open it. */
  link: string | null;
  photoUrl: string | null;
  condition: Order['condition'];
  quantity: number;
  unitPriceMinor: number;
  boughtAt: string;
  method: 'direct' | 'protected';
  protectionFeeMinor: number | null;
  /** What the total is made of, the goods first. */
  lines: { label: string; amountMinor: number }[];
  totalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  payments: { id: string; at: string; label: string; amountMinor: number; reference: string | null }[];
  /** The buyer's last word that they paid, and what the shop said to it. */
  claim: {
    at: string; amountMinor: number | null; reference: string | null; proofUrl: string | null;
    decision: 'accepted' | 'denied' | null; reason: string | null;
  } | null;
  /** Every refund and credit, before the dispute and during it, oldest first. */
  back: MoneyBack[];
  settle: SettlementOptions;
}

/** What may be proposed on this dispute, and up to how much. */
export interface SettlementOptions {
  kinds: SettlementKind[];
  /** The most a refund or store credit can be. */
  maxMinor: number;
  /** Figmark holds the payment, so a refund comes out of it. */
  held: boolean;
  /** The buyer's credit the shop is keeping from this order: what a settlement does not use stays theirs. */
  keptMinor?: number;
  /** Already owed back on this order. Settling for less means the rest is not owed any more. */
  owedMinor?: number;
}

/**
 * A return the buyer said never arrived, on an order whose record already
 * counts it as sent: money still to come back, whatever the record says.
 */
export function lostReversalMinor(order: Pick<Order, 'reversal' | 'credits'>): number {
  const { reversal } = order;
  if (!reversal?.reversedAt || reversal.buyerResponse !== 'not_received' || reversal.redoneFor) return 0;
  const cancelled = reversalCredit(order);
  return cancelled ? Math.min(reversal.amountMinor, cancelled.refundedMinor) : 0;
}

/**
 * What the shop could still give back on an order paid directly: everything
 * paid, less what has gone back, is on its way back, or was moved elsewhere.
 * Money owed but not sent yet still counts - agreeing on it is the point. An
 * extra payment is not part of the price, so it is left out both ways.
 */
export function refundableMinor(order: Order): number {
  const gone = (order.credits ?? []).filter((credit) => credit.origin && credit.origin !== 'overpaid')
    .reduce((sum, credit) => sum + (credit.status === 'choosing' ? credit.amountMinor
      : credit.amountMinor - creditLeft(credit) + (credit.pendingRefund?.amountMinor ?? 0)), 0);
  return Math.max(0, orderMoney(order).paidMinor - gone + lostReversalMinor(order));
}

export function settlementOptions(dispute: Pick<Dispute, 'topic'>, order: Order | null): SettlementOptions {
  if (!order) return { kinds: ['other'], maxMinor: 0, held: false };
  const held = holdsMoney(dispute) && order.hold.state === 'disputed';
  // Held, but not by this dispute: neither side has it to give.
  const elsewhere = !held && (order.hold.state === 'held' || order.hold.state === 'disputed');
  const maxMinor = held ? order.hold.amountMinor : elsewhere ? 0 : refundableMinor(order);
  const live = (status: 'open' | 'held') => (order.credits ?? [])
    .filter((credit) => credit.status === status && credit.origin && credit.origin !== 'overpaid')
    .reduce((sum, credit) => sum + creditLeft(credit), 0);
  return {
    kinds: maxMinor > 0 ? ['refund', 'store_credit', 'replacement', 'other'] : ['replacement', 'other'], maxMinor, held,
    keptMinor: live('held'), owedMinor: live('open') + lostReversalMinor(order),
  };
}

/**
 * What a settlement does to the other money between them on this order: said
 * before anybody accepts, so nothing disappears unannounced.
 */
export function settlementRest(
  offer: Pick<DisputeOffer, 'kind' | 'amountMinor'>, options: Pick<SettlementOptions, 'held' | 'keptMinor' | 'owedMinor'>,
): string {
  const amount = offer.amountMinor ?? 0;
  if (amount <= 0 || (offer.kind !== 'store_credit' && (offer.kind !== 'refund' || options.held))) return '';
  const owed = options.owedMinor ?? 0;
  const kept = options.keptMinor ?? 0;
  const said: string[] = [];
  if (owed > amount) said.push(`${rupees(owed)} is owed back on this order now. This settles it for ${rupees(amount)}, so the other ${rupees(owed - amount)} is no longer owed.`);
  if (kept > 0) {
    const used = Math.min(kept, Math.max(0, amount - owed));
    if (used === 0) said.push(`The buyer's ${rupees(kept)} credit with the shop stays theirs.`);
    else if (used === kept) said.push(`It comes out of the ${rupees(kept)} the shop is keeping as the buyer's credit.`);
    else said.push(`${rupees(used)} of it comes out of the buyer's ${rupees(kept)} credit with the shop. The other ${rupees(kept - used)} stays theirs.`);
  }
  return said.join(' ');
}

/** A settlement in one line, the same words in the chat, the bell and the button that accepts it. */
export function settlementLine(
  offer: Pick<DisputeOffer, 'kind' | 'amountMinor' | 'refundMinor' | 'returnItem'>, held: boolean, shop: string,
): string {
  const amount = rupees(offer.amountMinor ?? offer.refundMinor);
  const back = offer.returnItem ? '. The buyer sends the item back' : '';
  const kept = held ? '. The held payment goes to the shop' : '';
  switch (offer.kind) {
    case 'refund': return held
      ? `${amount} back to the buyer from the payment Figmark holds${back}`
      : `${amount} refund, sent by ${shop} to the buyer's UPI or bank${back}`;
    case 'store_credit': return `${amount} store credit from ${shop}, added to the buyer's wallet automatically${kept}${back}`;
    case 'replacement': return `${shop} sends a replacement${kept}${back}`;
    case 'other': return held ? 'No money back. The held payment goes to the shop' : '';
    // From before there was a choice.
    default: return held ? `${amount} back to the buyer, the rest to the seller` : '';
  }
}

/** What happens once it is accepted, and who has to do it: said to both sides before they agree, and again after. */
export function settlementNext(offer: Pick<DisputeOffer, 'kind'>, held: boolean, shop: string): string {
  if (offer.kind === 'store_credit') {
    return `Once accepted, the credit is added to the buyer's wallet automatically on behalf of ${shop}. ${shop} sends nothing, and it never expires.`;
  }
  if (offer.kind === 'refund') {
    return held
      ? 'Once accepted, the community manager releases it from the payment Figmark holds.'
      : `Once accepted, ${shop} sends the refund directly to the buyer, with a screenshot. The buyer then confirms it was received.`;
  }
  return '';
}

/** The synthetic partition a dispute about something other than an order lives in. */
export function subjectPartition(type: DisputeSubjectType, id: string): string {
  return `subject:${type}:${id}`;
}


/** Days from now, as an ISO date: deadlines are stored, never re-derived. */
export function inDays(days: number, from = new Date()): string {
  return new Date(from.getTime() + days * DAY_MS).toISOString();
}

/* ── Disputes about a parcel with a freight forwarder ───────────────────── */

/** What a customer can raise about a parcel, in the order the popup lists them. */
export const PARCEL_CUSTOMER_REASONS = ['payment_not_accepted', 'delayed', 'overcharged', 'not_received', 'damaged', 'wrong_item', 'other'] as const;
/** What the forwarder can raise about a customer's parcel. */
export const PARCEL_STORE_REASONS = ['buyer_unresponsive', 'false_claim', 'other'] as const;

/** The same reasons in a parcel's words. */
export const PARCEL_REASON_LABELS: Partial<Record<DisputeReason, string>> = {
  payment_not_accepted: 'Payment dispute - they say my payment did not arrive',
  delayed: 'Taking too long, or no update',
  overcharged: 'Charged too much - the weight or the bill is wrong',
  not_received: 'Dispatched, but it never reached me',
  damaged: 'Arrived damaged',
  wrong_item: 'Items missing or wrong',
  buyer_unresponsive: 'Customer will not pay or reply',
  false_claim: 'The claim against us is untrue',
  other: 'Something else',
};

/**
 * The reason a parcel's stage points to, picked for the raiser before they
 * open the list: a bill they say is wrong once it is sent, "never arrived"
 * once it is dispatched, and so on. They can still pick another.
 */
export function parcelDisputeReason(
  request: { status: string; history: { note: string }[]; payment?: { confirmedAt: string | null } | null },
  side: 'customer' | 'store',
): DisputeReason {
  const last = request.history[request.history.length - 1]?.note ?? '';
  if (side === 'store') {
    if (request.status === 'billed' || request.status === 'shipped') return 'buyer_unresponsive';
    return 'other';
  }
  if (/payment has not arrived/.test(last)) return 'payment_not_accepted';
  switch (request.status) {
    case 'billed': return request.payment && !request.payment.confirmedAt ? 'payment_not_accepted' : 'overcharged';
    case 'paid': return 'delayed';
    case 'shipped': return 'not_received';
    case 'delivered': return 'damaged';
    case 'booked': case 'sent_in': case 'received': case 'in_progress': case 'arrived': return 'delayed';
    default: return 'other';
  }
}
