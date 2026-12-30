import { clip } from '../../shared/clip.js';
import { indiaDate } from '../../shared/india-time.js';
import type { HabitKind } from '../../shared/habits.js';
import { disputeDueSoon } from '../../shared/deadlines.js';
import { addOpsAlert, type OpsAlertKind } from './ops-inbox.js';
import { randomUUID } from 'node:crypto';
import {
  XP_PENALTY, inDays, autoReassignDue, currentRound, decisionOverdue, finalDue, holdsMoney, isClosed,
  releaseOverdue, releaseReassignDue, roundsOf, standingDecision, subjectIsContent, subjectStaysUp, subjectTakenDown, tightenedDecideBy,
} from '../../shared/disputes.js';
import type { ContentReport, ReportTarget } from '../../shared/moderation.js';
import type {
  CommunityStanding, Dispute, DisputeDecision, DisputeRound, DisputeSanction, FeePayment, Order, User,
} from '../../shared/models.js';
import { splitFee, type MarketSettings } from '../../shared/settings.js';
import { gstFor, gstSplit, type GstTerms } from '../../shared/billing.js';
import { loadPricing } from './billing.js';
import type { getRepository } from './data/index.js';
import { loadReports, changeReports } from './moderation.js';
import { changeOrder, changeUser } from './change.js';
import { logWarn } from './log.js';
import { seeThrough, writeAhead } from './jobs.js';
import { rescore, takeDownReview } from './review-standing.js';
import { worksFor } from './crew.js';
import { simulatedMoneyAllowed } from './simulated-money.js';
import { marketSettings } from './settings.js';
import { appendToLog, readLog, withinBudget } from './site-log.js';
import { notify } from './functions/notify.js';
import { AuthError } from './auth/errors.js';

/** A refusal thrown from deep in a flow, answered like any other by the route's handler. */
export class Refusal extends AuthError {}

/**
 * Community managers, and what their decisions do.
 *
 * A community manager is an account an operator has appointed (the stored
 * grant is `managerRights`). The system assigns one to every purchase bought
 * with buyer protection; they decide disputes round by round and release the
 * held payment once a result is agreed - but never hold money themselves:
 * Figmark holds every protected payment. This module holds what every route
 * needs around that - who may be assigned, the gateway the fees go through,
 * the clock that tells the operators about a slow manager and then reassigns
 * them, the clock that makes a decision final, and the sanctions a final
 * decision carries out.
 *
 * The queues an operator works (sanctions awaiting approval, the fee ledger,
 * the warnings shown to everyone) are site-content documents, like content
 * reports: the database is at its container ceiling, and each is small and
 * read whole.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** How many open cases a manager carries before the system stops assigning them more. */
export const MAX_OPEN_CASES = 25;

/**
 * Of those, how many are kept for purchases and parcels. A dispute about a post
 * or a person costs nothing to raise, so those alone must never use up every
 * manager and leave somebody who paid for something with nobody to turn to.
 */
export const KEPT_FOR_PURCHASES = 10;

/** A manager is shown by their profile name; there is no separate listing name. */
export function managerName(user: Pick<User, 'displayName'>): string {
  return user.displayName;
}

export function personName(user: Pick<User, 'displayName' | 'sellerProfile'> | null | undefined): string {
  return user?.sellerProfile?.storefrontName ?? user?.displayName ?? 'Someone';
}

/** The name of the side a decision favours, for messages and notifications. */
/**
 * One side of a dispute by name: the buyer as the person they are, even when
 * they also run a shop, and the seller as their shop.
 */
export function sideName(
  dispute: Pick<Dispute, 'raisedBy' | 'raisedSide'>,
  user: Pick<User, 'id' | 'displayName' | 'sellerProfile'> | null | undefined,
): string {
  if (!user) return 'Someone';
  const buying = dispute.raisedSide === (user.id === dispute.raisedBy ? 'buyer' : 'seller');
  return buying ? user.displayName : personName(user);
}

export async function favouredName(repository: Repo, dispute: Pick<Dispute, 'raisedBy' | 'raisedSide' | 'againstUserId'>, favour: 'raiser' | 'respondent'): Promise<string> {
  const id = favour === 'raiser' ? dispute.raisedBy : dispute.againstUserId;
  return id ? sideName(dispute, await repository.getUserById(id)) : 'the other side';
}

export function isManager(user: Pick<User, 'managerRights' | 'suspended'> | null | undefined): user is User {
  return Boolean(user?.managerRights && !user.suspended);
}

/** Someone else changed the dispute between reading it and writing it. */
export class Busy extends Refusal {
  constructor() {
    super(409, 'dispute_changed', 'This dispute just changed. Reload it and try again.');
  }
}

/**
 * Saves a dispute only if nobody wrote it since it was read, and moves its
 * version on. Every write that decides anything goes through here, so two
 * people pressing at once - two releases, two accepts, two escalations - get
 * one success and one "reload", never a double payout or a double count.
 */
export async function commit(repository: Repo, dispute: Dispute): Promise<Dispute> {
  const expected = dispute.version ?? 0;
  const saved = await repository.saveDisputeIfVersion({ ...dispute, version: expected + 1 }, expected);
  if (!saved) throw new Busy();
  dispute.version = expected + 1;
  return saved;
}

/* ── The gateway ─────────────────────────────────────────────────────────── */

/**
 * What a dispute, escalation or appeal costs here and now. With no gateway to
 * take it, a real site charges nothing: writing down money nobody paid would
 * put it on the payer's record and in the manager's earnings.
 */
export const feeNow = (amountMinor: number): number => (simulatedMoneyAllowed() ? amountMinor : 0);

export type FeeInput = { kind: FeePayment['kind']; payerId: string; amountMinor: number; currency: string; reference: string; managerId: string | null };

/**
 * A fee worked out and given its gateway reference, not yet charged.
 *
 * Split from the charge so a caller can first commit whatever the fee is for -
 * and lose that race cleanly - before any money moves: two `pay` calls at once
 * must not both charge for protection.
 */
export function quoteFee(input: FeeInput, settings: MarketSettings, gst: GstTerms = null): FeePayment {
  // GST, when it applies, is Figmark's to pass on: worked out on the fee and
  // kept out of the split, so the manager's share is never taxed twice.
  const taxed = gstSplit(gst, input.amountMinor);
  const { commissionMinor, managerShareMinor } = splitFee(taxed.baseMinor, settings.commissionBasisPoints);
  return {
    id: `fee_${randomUUID().slice(0, 12)}`,
    kind: input.kind,
    payerId: input.payerId,
    amountMinor: taxed.totalMinor,
    ...(taxed.gstMinor > 0 ? { gstMinor: taxed.gstMinor } : {}),
    currency: input.currency,
    commissionMinor,
    managerShareMinor,
    gatewayRef: taxed.totalMinor > 0 ? `gw_${randomUUID().replace(/-/g, '').slice(0, 16)}` : '',
    paidAt: new Date().toISOString(),
  };
}

/** The GST on a protection or dispute fee, as the operators set it. */
export async function feeGst(repository: Repo, kind: FeePayment['kind']): Promise<GstTerms> {
  const pricing = await loadPricing(repository);
  return gstFor(pricing.gst, kind === 'protection' ? 'protection' : kind === 'pro' ? 'pro' : kind === 'platform' ? 'platform' : 'disputes');
}

/** Where what a fee was for is written down: the fee's gateway reference is somewhere on it. */
export type ChargedOn =
  | { type: 'order'; id: string } | { type: 'dispute'; partition: string; id: string }
  | { type: 'account'; id: string } | { type: 'site'; id: string };

export interface ChargedJob { entry: LedgerEntry; on: ChargedOn }

export const entryOf = (fee: { input: FeeInput; payment: FeePayment }): LedgerEntry =>
  ({ ...fee.payment, reference: fee.input.reference, managerId: fee.input.managerId });

/**
 * Charges a fee quoted by `quoteFee`, saving what it is for (`save`) and the
 * fee in the ledger with it. Every fee goes through the payment gateway;
 * nothing is paid person to person. There is no live gateway wired yet, so a
 * charge is simulated and recorded with a reference, the way checkout's own
 * payment is (`simulatedPayment`).
 *
 * The two are different documents, so the ledger's half is written down first:
 * a fee that was charged is never missing from it, and nobody is told it
 * failed and charged again.
 */
export async function saveCharged<T>(repository: Repo, fee: { input: FeeInput; payment: FeePayment } | LedgerEntry, on: ChargedOn, save: () => Promise<T>): Promise<T> {
  const entry = 'input' in fee ? entryOf(fee) : fee;
  if (entry.amountMinor === 0) return save();
  return seeThrough(repository, 'charged', { entry, on } satisfies ChargedJob, save, () => recordLedger(repository, entry));
}

/** The same, for a fee saved in somebody else's write: written down now, and in the ledger once `done` is called. */
export async function chargeAhead(repository: Repo, fee: { input: FeeInput; payment: FeePayment }, on: ChargedOn): Promise<{ done: () => Promise<void> }> {
  const entry = entryOf(fee);
  if (entry.amountMinor === 0) return { done: async () => undefined };
  const job = await writeAhead(repository, 'charged', { entry, on } satisfies ChargedJob);
  return {
    done: () => recordLedger(repository, entry).then(job.done)
      .catch((err: unknown) => logWarn('A fee was not in the ledger yet; the clock will add it', err, { fee: entry.id })),
  };
}

/** The clock's half of `saveCharged`: the fee goes in the ledger if what it was for was saved. An entry already there stays one entry. */
export async function finishCharged(repository: Repo, { entry, on }: ChargedJob): Promise<void> {
  const saved = on.type === 'order' ? await repository.getOrder(on.id)
    : on.type === 'account' ? await repository.getUserById(on.id)
    : on.type === 'site' ? await repository.getSiteContent(on.id)
    : await repository.getDispute(on.partition, on.id);
  if (saved && JSON.stringify(saved).includes(entry.gatewayRef)) await recordLedger(repository, entry);
}

/** A payout of held money, through the same gateway. */
export function payoutRef(): string {
  return `gw_out_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

/* ── Site-content queues ─────────────────────────────────────────────────── */

/**
 * The fee ledger is one document per calendar month (`fee-ledger-2026-10`),
 * split further only if a month outgrows a document - see site-log.ts. It is a
 * financial record, so nothing is ever trimmed from it.
 */
const LEDGER_PREFIX = 'fee-ledger-';
const ledgerMonthId = (paidAt: string) => `${LEDGER_PREFIX}${paidAt.slice(0, 7)}`;
export const ACTIONS_ID = 'dispute-actions';
export const NOTICES_ID = 'community-notices';
const ACTIONS_KEEP = 2_000;
const NOTICES_KEEP = 500;

export interface LedgerEntry extends FeePayment {
  /** The dispute or order it was paid on. */
  reference: string;
  managerId: string | null;
}

/** A sanction waiting on an operator, or decided by one. */
export interface PendingAction {
  id: string;
  disputeId: string;
  sanction: DisputeSanction;
  targetName: string;
  managerId: string;
  managerName: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  note: string | null;
}

/** A warning a manager put in front of everybody: in the feed, or in one forum. */
export interface CommunityNotice {
  id: string;
  disputeId: string;
  targetUserId: string;
  targetName: string;
  message: string;
  /** Null means the feed. */
  forumId: string | null;
  managerName: string;
  createdAt: string;
  until: string;
}

async function loadList<T>(repository: Repo, id: string, key: string): Promise<T[]> {
  const saved = await repository.getSiteContent(id);
  const list = (saved?.data as Record<string, unknown> | undefined)?.[key];
  return Array.isArray(list) ? (list as T[]) : [];
}

/**
 * Changes one of the lists against what is stored at that moment, so two fees
 * paid at once both reach the ledger and two decisions both queue their
 * actions. The change may refuse by throwing; nothing is written then.
 */
export async function mutateList<T>(
  repository: Repo, id: string, key: string, keep: number, by: string, change: (list: T[]) => T[],
): Promise<void> {
  await repository.mutateSiteContent(id, (current) => {
    const now = new Date().toISOString();
    const list = (current?.data as Record<string, unknown> | undefined)?.[key];
    return {
      id,
      data: { [key]: withinBudget(change(Array.isArray(list) ? (list as T[]) : []).slice(-keep)) },
      updatedBy: by,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
  });
}

/** Every fee ever paid, oldest first. */
export async function loadLedger(repository: Repo): Promise<LedgerEntry[]> {
  const entries = await readLog<LedgerEntry>(repository, LEDGER_PREFIX, `${LEDGER_PREFIX}~`, 'entries');
  return entries.sort((a, b) => a.paidAt.localeCompare(b.paidAt));
}

/** One fee in the ledger. Nothing paid is nothing to remember, and an entry already there stays one entry. */
export async function recordLedger(repository: Repo, entry: LedgerEntry): Promise<void> {
  if (entry.amountMinor === 0) return;
  await appendToLog(repository, ledgerMonthId(entry.paidAt), 'entries', [entry], entry.payerId);
}

export const loadActions = (repository: Repo) => loadList<PendingAction>(repository, ACTIONS_ID, 'actions');
export const mutateActions = (repository: Repo, by: string, change: (actions: PendingAction[]) => PendingAction[]) =>
  mutateList<PendingAction>(repository, ACTIONS_ID, 'actions', ACTIONS_KEEP, by, change);

export const loadNotices = (repository: Repo) => loadList<CommunityNotice>(repository, NOTICES_ID, 'notices');

/** Warnings still showing, for the feed (no forum) or one forum. */
export async function activeNotices(repository: Repo, forumId: string | null, now = Date.now()): Promise<CommunityNotice[]> {
  return (await loadNotices(repository))
    .filter((notice) => Date.parse(notice.until) > now && notice.forumId === forumId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/* ── Who may be assigned ─────────────────────────────────────────────────── */

/** Cases a manager currently holds: open disputes whose current round is theirs. */
export async function openCaseCount(repository: Repo, managerId: string): Promise<number> {
  const mine = await repository.listDisputesForManager(managerId);
  return mine.filter((dispute) => !isClosed(dispute) && currentRound(dispute)?.managerId === managerId).length;
}

/**
 * Whether a manager and one of the parties work together: the manager is on
 * the crew of a party's shop or store, or the party is on the manager's. They
 * would be judging their own side, so they never hear it.
 */
export async function worksWithParty(repository: Repo, manager: User, parties: readonly string[]): Promise<boolean> {
  return tiedTo(await repository.listUsersByIds([...new Set(parties)].filter(Boolean)))(manager);
}

const tiedTo = (parties: readonly User[]) => (manager: User) =>
  parties.some((party) => worksFor(party, manager.id) || worksFor(manager, party.id));

/** `parties` when `exclude` holds more than the parties; `limit` for a case that may not fill a manager up. */
type PickOptions = { parties?: readonly string[]; limit?: number };

/**
 * Managers who could take a new case: appointed, not suspended, switched on,
 * under their case limit, not anybody in `exclude`, and neither a party nor
 * somebody who works with one.
 */
export async function availableManagers(
  repository: Repo,
  exclude: readonly string[],
  { parties = exclude, limit = MAX_OPEN_CASES }: PickOptions = {},
): Promise<{ user: User; open: number }[]> {
  const [managers, sides] = await Promise.all([
    repository.listManagers(), repository.listUsersByIds([...new Set(parties)].filter(Boolean)),
  ]);
  const tied = tiedTo(sides);
  const all = managers.filter(
    (user) => isManager(user) && user.managerRights!.available !== false && !exclude.includes(user.id) && !tied(user),
  );
  const counted = await Promise.all(all.map(async (user) => ({ user, open: await openCaseCount(repository, user.id) })));
  return counted.filter((entry) => entry.open < limit);
}

/**
 * The system's choice, based on availability: whoever is carrying the fewest
 * open cases, the longest-serving first on a tie. Never anybody who has
 * already held a round of this dispute, and never a party.
 */
export async function pickManager(repository: Repo, exclude: readonly string[], options: PickOptions = {}): Promise<User | null> {
  const candidates = await availableManagers(repository, exclude, options);
  candidates.sort((a, b) => a.open - b.open
    || a.user.managerRights!.grantedAt.localeCompare(b.user.managerRights!.grantedAt)
    || a.user.id.localeCompare(b.user.id));
  return candidates[0]?.user ?? null;
}

/** Everybody who may never decide a round of this dispute: the parties, and every manager who already held one. */
export function excludedFrom(dispute: Pick<Dispute, 'raisedBy' | 'againstUserId' | 'rounds'>, extra: readonly string[] = []): string[] {
  const held = roundsOf(dispute).flatMap((round) => [round.managerId, ...(round.reassigned ?? []).map((entry) => entry.fromId)]);
  return [dispute.raisedBy, dispute.againstUserId, ...held, ...extra];
}

/**
 * The next manager for this dispute. First anybody who has never touched it;
 * if that leaves nobody, a manager who was only reassigned away for being
 * slow may come back - a dispute stuck with no possible manager helps nobody.
 * Never a party, never the one holding the round now, never one who decided.
 */
export async function pickManagerFor(repository: Repo, dispute: Dispute): Promise<User | null> {
  const parties = [dispute.raisedBy, dispute.againstUserId];
  const strict = await pickManager(repository, excludedFrom(dispute), { parties });
  if (strict) return strict;
  const decided = roundsOf(dispute).filter((round) => round.decision).map((round) => round.managerId);
  return pickManager(repository, [...parties, ...decided, currentRound(dispute)?.managerId ?? ''], { parties });
}

export function newRound(
  n: number,
  manager: User,
  assignedBy: DisputeRound['assignedBy'],
  settings: MarketSettings,
  payment: FeePayment | null,
  escalatedBy: string | null,
): DisputeRound {
  return {
    n,
    managerId: manager.id,
    managerName: managerName(manager),
    assignedAt: new Date().toISOString(),
    assignedBy,
    decideBy: inDays(settings.decisionDays),
    payment,
    escalatedBy,
    decision: null,
    reassigned: [],
  };
}

/**
 * The notices a change to a dispute calls for, sent once it is saved. Several
 * people opening a late dispute at once each work out the same change and one
 * of them saves it; only that one tells anybody.
 */
export type Tell = () => Promise<void>;

/** Hands the current round to another manager: an operator's choice, or the system's after the grace days. */
export async function reassignRound(
  repository: Repo,
  dispute: Dispute,
  to: User,
  by: 'admin' | 'system',
  /** Why the system moved it: the manager ran out of time, stopped being a manager, or works with one of the sides. */
  why: 'late' | 'gone' | 'tied' = 'late',
): Promise<Tell> {
  const settings = await marketSettings(repository);
  const round = currentRound(dispute)!;
  const now = new Date().toISOString();
  round.reassigned = [...(round.reassigned ?? []), { fromId: round.managerId, fromName: round.managerName, at: now, by }];
  round.managerId = to.id;
  round.managerName = managerName(to);
  round.assignedAt = now;
  round.assignedBy = by;
  round.decideBy = inDays(settings.decisionDays);
  round.adminNotifiedAt = null;
  dispute.managerIds = [...new Set([...(dispute.managerIds ?? []), to.id])];
  dispute.messages = [...dispute.messages, {
    id: `dmsg_${randomUUID().slice(0, 10)}`,
    authorId: by === 'admin' ? 'figmark' : 'system',
    authorRole: 'company',
    body: `Round ${round.n} was reassigned to ${round.managerName}${by === 'admin' ? ' by Figmark'
      : why === 'gone' ? ' automatically, as the previous manager is no longer taking cases'
      : why === 'tied' ? ' automatically, as the previous manager works with one of the two sides'
      : ' automatically, as the previous manager did not decide in time'}.`,
    evidence: [],
    createdAt: now,
  }];
  dispute.updatedAt = now;
  const { n, managerName: name } = round;
  return async () => {
    await notify(repository, [to.id], {
      kind: 'dispute_assigned',
      title: `You have a dispute to decide (round ${n})`,
      body: clip(dispute.reason, 140),
      link: `/dispute/${dispute.id}`,
    });
    // The two parties are talking to whoever holds the round: they need to know it changed hands.
    await notify(repository, [dispute.raisedBy, dispute.againstUserId], {
      kind: 'dispute_assigned',
      title: `${name} is now the community manager on your dispute`,
      body: clip(dispute.reason, 140),
      link: `/dispute/${dispute.id}`,
    });
  };
}

/**
 * Tells the operators something needs them: the accounts named in
 * ADMIN_EMAILS, resolved to whoever signs in with those addresses.
 */
export async function notifyOperators(
  repository: Repo,
  draft: { title: string; body: string; link: string; kind?: OpsAlertKind; habit?: boolean; habitKind?: HabitKind },
): Promise<void> {
  // The console's own inbox, never the operators' personal notifications.
  await addOpsAlert(repository, draft);
}

/** A deadline as a person reads it: "24 Dec, 6:00 pm". */
const dueWords = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
/** "in 2 days", for how long an operator has before the system reassigns. */
const graceWords = (days: number) => (days <= 0 ? 'now' : days === 1 ? 'in a day' : `in ${days} days`);

/* ── The clock ───────────────────────────────────────────────────────────── */

/**
 * Brings a dispute up to date with the clock before anybody reads or acts on it.
 *
 * Three things happen on their own. A manager past their deadline is reported
 * to the operators; `reassignGraceDays` later, if no operator has reassigned the round,
 * it goes to another available manager. A decision both parties agreed with,
 * whose escalation window has closed, or which no further round could change
 * becomes final, and its consequences run.
 */
export async function bringUpToDate(repository: Repo, dispute: Dispute, now = new Date()): Promise<Dispute> {
  if (isClosed(dispute)) return dispute;
  let changed = false;
  const news: Tell[] = [];

  // Opened before disputes had rounds: give it its first one now, with the
  // system's choice. No fee - it was raised before there was one.
  if (roundsOf(dispute).length === 0) {
    const manager = await pickManager(repository, [dispute.raisedBy, dispute.againstUserId]);
    if (manager) {
      const round = newRound(1, manager, 'system', await marketSettings(repository), null, null);
      if (dispute.status === 'under_mediation') dispute.status = 'in_discussion';
      dispute.rounds = [round];
      dispute.managerIds = [manager.id];
      dispute.updatedAt = now.toISOString();
      changed = true;
    }
  }

  const round = currentRound(dispute);
  const settings = await marketSettings(repository);
  if (round && !round.decision) {
    const due = tightenedDecideBy(round, settings);
    if (due !== round.decideBy) {
      round.decideBy = due;
      dispute.updatedAt = now.toISOString();
      changed = true;
    }
  }
  // A manager whose appointment was taken away, or who was suspended, does not
  // keep the round until the grace days run out: it moves now.
  const holder = round && !round.decision ? await repository.getUserById(round.managerId) : null;
  const gone = round && !round.decision && !isManager(holder);
  // Nor does one who has since joined a side's crew.
  const tied = Boolean(holder && !gone && await worksWithParty(repository, holder, [dispute.raisedBy, dispute.againstUserId]));
  if (round && (gone || tied || autoReassignDue(round, settings.reassignGraceDays, now))) {
    const next = await pickManagerFor(repository, dispute);
    if (next) {
      news.push(await reassignRound(repository, dispute, next, 'system', gone ? 'gone' : tied ? 'tied' : 'late'));
      changed = true;
    }
  }
  const { disputeHours } = (await loadPricing(repository)).limits;
  // Shortly before a deadline, whoever must act is reminded once. Named by the
  // deadline, so two readers arriving together write one notice.
  if (dispute.status === 'awaiting_response' && dispute.respondRemindedFor !== dispute.respondByAt
    && disputeDueSoon(dispute.respondByAt, dispute.createdAt, now.getTime(), disputeHours)) {
    dispute.respondRemindedFor = dispute.respondByAt;
    changed = true;
    await notify(repository, [dispute.againstUserId], {
      kind: 'dispute_due',
      title: `Reply to your dispute by ${dueWords(dispute.respondByAt!)}`,
      body: 'After that it can be decided without your side. Say what happened and add any photos or proof.',
      link: `/dispute/${dispute.id}`,
    }, { key: `respond_${dispute.id}_${Date.parse(dispute.respondByAt!)}` });
  }
  const deciding = currentRound(dispute);
  if (deciding && !deciding.decision && deciding.remindedFor !== deciding.decideBy
    && disputeDueSoon(deciding.decideBy, deciding.assignedAt, now.getTime(), disputeHours)) {
    deciding.remindedFor = deciding.decideBy;
    changed = true;
    await notify(repository, [deciding.managerId], {
      kind: 'dispute_due',
      title: `Decide this dispute by ${dueWords(deciding.decideBy)}`,
      body: 'Both sides are waiting on you. After that, Figmark is told and it can move to another manager.',
      link: `/dispute/${dispute.id}`,
    }, { key: `decide_${dispute.id}_${deciding.n}_${Date.parse(deciding.decideBy)}` });
  }
  // Past the deadline: the operators hear about it once, and have the grace days to
  // reassign it themselves before the system does.
  const late = currentRound(dispute);
  if (late && decisionOverdue(late, now) && !late.adminNotifiedAt) {
    late.adminNotifiedAt = now.toISOString();
    dispute.updatedAt = now.toISOString();
    news.push(() => notifyOperators(repository, {
      title: `${late.managerName} has not decided a dispute in time`,
      body: `Round ${late.n} was due ${indiaDate(late.decideBy)}. Reassign it, or it moves to another manager ${graceWords(settings.reassignGraceDays)}.`,
      kind: 'dispute',
      link: 'disputes',
    }));
    changed = true;
  }

  try {
    const saved = finalDue(dispute, now) ? await finalizeDecided(repository, dispute)
      : changed ? await commit(repository, dispute) : dispute;
    for (const tell of news) await tell();
    return saved;
  } catch (error) {
    // Someone else brought it up to date first: theirs stands.
    if (error instanceof Busy) return (await repository.getDisputeById(dispute.id)) ?? dispute;
    throw error;
  }
}

/* ── Final results ───────────────────────────────────────────────────────── */

type Tally = 'disputesLost' | 'disputesWon' | 'disputesSettled';

/**
 * Which record a dispute counts on: a parcel dispute on the forwarder's or
 * studio's own store when it is the store's side; otherwise the side of the
 * trade they were on, or their shop if they have one.
 */
async function bump(repository: Repo, userId: string | null, field: Tally, order: Order | null, dispute?: Dispute): Promise<void> {
  if (!userId) return;
  const subject = dispute?.subjectRef;
  if (subject?.type === 'parcel') {
    const [kind, ownerId] = subject.parentId.split(':');
    if (kind === 'forwarder' || kind === 'artist') {
      const owner = ownerId ? await repository.getUserById(ownerId) : null;
      const store = owner ? (kind === 'forwarder' ? owner.forwarderProfile : owner.artistProfile) : null;
      // The store's side is its owner or anybody on its team who raised it for the store.
      const onStore = owner && store && (userId === owner.id || (store.team ?? []).some((member) => member.userId === userId));
      if (owner && store && onStore) {
        const profile = kind === 'forwarder' ? 'forwarderProfile' as const : 'artistProfile' as const;
        await changeUser(repository, owner.id, (current) => {
          const mine = current[profile];
          if (!mine) return null;
          const at = new Date().toISOString();
          const trust = mine.trust ?? { score: 0, completedTransactions: 0, disputesLost: 0, computedAt: null };
          return { ...current, [profile]: { ...mine, trust: { ...trust, [field]: (trust[field] ?? 0) + 1, computedAt: at } }, updatedAt: at };
        });
        return;
      }
    }
  }
  await changeUser(repository, userId, (person) => {
    const asSeller = order ? order.sellerId === userId : subject?.type === 'parcel' ? false : Boolean(person.sellerProfile);
    const side = asSeller ? 'sellerTrust' as const : 'buyerTrust' as const;
    return { ...person, [side]: { ...person[side], [field]: (person[side][field] ?? 0) + 1 }, updatedAt: new Date().toISOString() };
  });
}

export async function orderOf(repository: Repo, dispute: Dispute): Promise<Order | null> {
  return dispute.subjectRef ? null : repository.getOrder(dispute.orderId);
}

/**
 * Whether this decision, for the buyer, undoes the sale: not when it only
 * sends part of the held money back and leaves the rest with the shop.
 */
export function saleLost(order: Pick<Order, 'buyerId' | 'hold'>, dispute: Pick<Dispute, 'raisedBy' | 'againstUserId'>, decision: DisputeDecision): boolean {
  const winnerId = decision.favour === 'raiser' ? dispute.raisedBy : dispute.againstUserId;
  const partial = decision.refundMinor !== null && decision.refundMinor > 0 && decision.refundMinor < order.hold.amountMinor;
  return winnerId === order.buyerId && !partial;
}

/**
 * Makes a decided dispute final, from the decision that stands.
 *
 * Counts the result on both records, queues the standing decision's requested
 * actions for an admin to approve, and
 * tells everybody. Held money does not move here: the manager whose decision
 * stands is given the release, and releases it as decided.
 */
export async function finalizeDecided(repository: Repo, dispute: Dispute): Promise<Dispute> {
  const standing = standingDecision(dispute);
  if (!standing) return dispute;
  const now = new Date().toISOString();
  const winnerId = standing.favour === 'raiser' ? dispute.raisedBy : dispute.againstUserId;
  const loserId = standing.favour === 'raiser' ? dispute.againstUserId : dispute.raisedBy;

  dispute.status = 'resolved';
  dispute.escalateBy = null;
  dispute.offer = null;
  dispute.resolvedAt = now;
  dispute.resolutionNote = standing.decision.reasoning;
  dispute.result = {
    how: 'decided', winnerId, loserId, favour: standing.favour, finalRound: standing.finalRound, terms: null, at: now,
  };
  dispute.updatedAt = now;

  const order = await orderOf(repository, dispute);
  if (order) {
    // The record the order screens already read, so a finished dispute
    // reads the same wherever it is shown.
    const buyerWon = winnerId === order.buyerId;
    const refund = standing.decision.refundMinor;
    dispute.resolution = {
      outcome: refund !== null && refund > 0 && refund < order.hold.amountMinor ? 'split' : buyerWon ? 'refund_buyer' : 'release_seller',
      refundMinor: refund ?? (buyerWon ? order.hold.amountMinor : 0),
      note: standing.decision.reasoning,
      decidedBy: roundsOf(dispute).find((round) => round.n === standing.finalRound)?.managerId ?? 'system',
      byCompany: false,
      decidedAt: now,
    };
  }

  // Claimed before anything is counted or carried out, so a result is only
  // ever made final once, however many readers arrive at the same moment.
  const saved = await commit(repository, dispute);
  await releaseOrderFromDispute(repository, saved, order);
  if (order) {
    const lost = saleLost(order, dispute, standing.decision);
    if (lost || order.buyerWonDispute === dispute.id) {
      await changeOrder(repository, order.id, (current) => ({ ...current, buyerWonDispute: lost ? dispute.id : null }));
    }
  }
  await bump(repository, loserId, 'disputesLost', order, dispute);
  // A win counts on a profile only if the other side took part. Otherwise a
  // second account that never answers would be a way to buy a record of wins.
  const contested = [dispute.raisedBy, dispute.againstUserId].every((party) =>
    dispute.messages.some((entry) => entry.authorId === party));
  if (contested) await bump(repository, winnerId, 'disputesWon', order, dispute);

  const finalRound = roundsOf(dispute).find((round) => round.n === standing.finalRound)!;
  // Taking the disputed content down is the manager's own call, carried out
  // here; everything against the person waits for an admin.
  await carryOut(repository, saved, standing.decision.sanctions.filter((entry) => entry.kind !== 'remove_content'), finalRound);
  const sorted = await settleSubject(repository, dispute, finalRound.managerId, finalRound.managerName);
  // Raised about somebody's words, and turned down.
  if (dispute.subjectRef && subjectIsContent(dispute.subjectRef.type) && loserId === dispute.raisedBy) {
    const { noteHabit } = await import('./habits.js');
    await noteHabit(repository, loserId, { kind: 'rejected_reports', ref: dispute.id });
  }

  await notify(repository, [dispute.raisedBy, dispute.againstUserId], {
    kind: 'dispute_settled',
    title: 'A dispute you are in is final',
    body: clip(`Decided in favour of ${await favouredName(repository, dispute, standing.favour)}. ${standing.decision.reasoning}`, 200),
    link: `/dispute/${dispute.id}`,
  });
  return sorted ?? saved;
}

/* ── Releasing held money ─────────────────────────────────────────────────── */

/**
 * Who releases a resolved dispute's held money: the manager whose decision
 * stands, or - for a settlement the parties agreed - the manager on the round
 * it was agreed in. Their release is the third agreement.
 */
function releaserOf(dispute: Dispute): string | null {
  if (dispute.result?.how === 'decided') {
    return roundsOf(dispute).find((round) => round.n === dispute.result!.finalRound)?.managerId ?? null;
  }
  return currentRound(dispute)?.managerId ?? null;
}

/** Hands the release to a manager, with the decision deadline to do it in. */
async function assignRelease(
  repository: Repo,
  dispute: Dispute,
  to: User,
  by: 'admin' | 'system' | null,
  now = new Date(),
): Promise<Tell> {
  const settings = await marketSettings(repository);
  const previous = dispute.releaseDuty ?? null;
  dispute.releaseDuty = {
    managerId: to.id,
    managerName: managerName(to),
    assignedAt: now.toISOString(),
    dueBy: inDays(settings.releaseDays, now),
    adminNotifiedAt: null,
    reassigned: previous && by
      ? [...(previous.reassigned ?? []), { fromId: previous.managerId, fromName: previous.managerName, at: now.toISOString(), by }]
      : previous?.reassigned ?? [],
  };
  dispute.managerIds = [...new Set([...(dispute.managerIds ?? []), to.id])];
  if (previous && by) {
    dispute.messages = [...dispute.messages, {
      id: `dmsg_${randomUUID().slice(0, 10)}`,
      authorId: by === 'admin' ? 'figmark' : 'system',
      authorRole: 'company',
      body: `Releasing the payment was handed to ${managerName(to)}${by === 'system' ? ' automatically, as the previous manager did not release it in time' : ' by Figmark'}.`,
      evidence: [],
      createdAt: now.toISOString(),
    }];
  }
  dispute.updatedAt = now.toISOString();
  return () => notify(repository, [to.id], {
    kind: 'dispute_assigned',
    title: 'The result is agreed - release the held payment',
    body: clip(dispute.reason, 140),
    link: `/dispute/${dispute.id}`,
  });
}

/** An operator hands a pending release to another manager. */
export async function reassignRelease(repository: Repo, dispute: Dispute, to: User): Promise<Dispute> {
  const tell = await assignRelease(repository, dispute, to, 'admin');
  const saved = await commit(repository, dispute);
  await tell();
  return saved;
}

/**
 * Brings the release of a resolved dispute's held money up to date.
 *
 * Once a result is agreed - both parties and the manager's decision, or a
 * settlement the parties made - the money is released by a community
 * manager, never on its own. The responsible manager is given the release
 * with `releaseDays` to do it; missed, the operators are told; the grace days later
 * it moves to another active manager.
 */
export async function bringReleaseUpToDate(repository: Repo, dispute: Dispute, now = new Date()): Promise<Dispute> {
  if (dispute.status !== 'resolved' || dispute.release || !holdsMoney(dispute)) return dispute;
  const order = await orderOf(repository, dispute);
  if (!order || order.hold.state !== 'disputed' || order.hold.disputeId !== dispute.id) return dispute;
  const parties = [dispute.raisedBy, dispute.againstUserId];
  let changed = false;
  const news: Tell[] = [];

  const settings = await marketSettings(repository);
  const duty = dispute.releaseDuty ?? null;
  if (!duty) {
    const responsible = releaserOf(dispute);
    const holder = responsible ? await repository.getUserById(responsible) : null;
    const manager = isManager(holder) ? holder : await pickManager(repository, parties);
    if (!manager) return dispute;
    news.push(await assignRelease(repository, dispute, manager, null, now));
    changed = true;
  } else {
    const due = inDays(settings.releaseDays, new Date(duty.assignedAt));
    if (Date.parse(due) < Date.parse(duty.dueBy)) {
      duty.dueBy = due;
      dispute.updatedAt = now.toISOString();
      changed = true;
    }
    const gone = !isManager(await repository.getUserById(duty.managerId));
    if (gone || releaseReassignDue(duty, settings.reassignGraceDays, now)) {
      const next = await pickManager(repository, [...parties, duty.managerId], { parties });
      if (next) {
        news.push(await assignRelease(repository, dispute, next, 'system', now));
        changed = true;
      }
    }
    const current = dispute.releaseDuty!;
    if (releaseOverdue(current, now) && !current.adminNotifiedAt) {
      current.adminNotifiedAt = now.toISOString();
      dispute.updatedAt = now.toISOString();
      news.push(() => notifyOperators(repository, {
        title: `${current.managerName} has not released a held payment in time`,
        body: `It was due ${indiaDate(current.dueBy)}. Reassign it, or it moves to another manager ${graceWords(settings.reassignGraceDays)}.`,
        kind: 'dispute',
        link: 'disputes',
      }));
      changed = true;
    }
  }

  if (!changed) return dispute;
  try {
    const saved = await commit(repository, dispute);
    for (const tell of news) await tell();
    return saved;
  } catch (error) {
    if (error instanceof Busy) return (await repository.getDisputeById(dispute.id)) ?? dispute;
    throw error;
  }
}

/**
 * A closed dispute hands its order back. The order a buyer disputed because
 * a reversal never arrived sat in `dispute_raised` while the dispute was
 * worked; once it is settled, withdrawn or decided there is nothing left
 * for that state to wait on, so the order goes back to the reversal it came
 * from, already answered, with nobody left a button to press.
 */
export async function releaseOrderFromDispute(repository: Repo, dispute: Dispute, order: Order | null): Promise<Order | null> {
  if (!order || order.status !== 'dispute_raised') return order;
  if (!(order.disputeLinks ?? []).some((link) => link.id === dispute.id)) return order;
  const fresh = (await repository.getOrder(order.id)) ?? order;
  if (fresh.status !== 'dispute_raised') return fresh;
  const now = new Date().toISOString();
  fresh.status = 'cancelled_reversed';
  fresh.updatedAt = now;
  const how = dispute.status === 'withdrawn' ? 'withdrawn' : dispute.result?.how === 'decided' ? 'decided' : 'settled';
  fresh.stageHistory = [
    ...fresh.stageHistory,
    { stage: fresh.stage, enteredAt: now, note: `Dispute ${how}. The order is closed.`, recordedBy: 'system' },
  ];
  return repository.updateOrder(fresh);
}

/** The settlement both parties agreed: nobody won, nobody lost, and both records say so. */
export async function recordSettled(repository: Repo, dispute: Dispute, order: Order | null): Promise<void> {
  await bump(repository, dispute.raisedBy, 'disputesSettled', order, dispute);
  await bump(repository, dispute.againstUserId, 'disputesSettled', order, dispute);
}

/* ── The disputed review, comment or post ───────────────────────────────── */

/** Reviews stay up while they are disputed, marked as such; everything else is hidden. */
const staysUp = (target: ReportTarget): boolean => subjectStaysUp(target);

/** This dispute's standing entry in the moderation index: hidden, or marked as under dispute. */
const heldBy = (dispute: Dispute) => (report: ContentReport): boolean =>
  report.disputeId === dispute.id && (report.status === 'removed' || report.status === 'disputed');

/**
 * Hides what a dispute is about from the public the moment it is raised - or,
 * for a review, leaves it up marked as under dispute, unless `hide` says a
 * manager has decided against it. A shop could otherwise make a bad review
 * vanish for days just by disputing it.
 *
 * Recorded as a removal in the moderation index, which every reader of
 * reviews, comments and posts already honours, tagged with the dispute so it
 * can be lifted again. A trade review is hidden on the review itself too,
 * because its readers go by whether it is revealed.
 */
export async function holdSubject(repository: Repo, dispute: Dispute, byId: string, byName: string, hide = false): Promise<void> {
  const subject = dispute.subjectRef;
  const target = subject ? reportTargetOf(subject.type) : null;
  if (!subject || !target) return;
  const now = new Date().toISOString();
  const up = staysUp(target) && !hide;
  if (target === 'review' && !up) {
    const review = (await repository.listReviewsAbout(subject.parentId)).find((entry) => entry.id === subject.id);
    if (review) {
      await repository.updateReview({ ...review, heldFor: dispute.id, updatedAt: now });
      // Hidden from everybody, so not counted either, until it is put back.
      await rescore(subject.parentId, repository, review.direction as 'buyer_to_seller' | 'seller_to_buyer');
    }
  }
  const hold: ContentReport = {
    id: `rpt_${randomUUID().slice(0, 12)}`,
    kind: 'dispute',
    targetType: target,
    targetId: subject.id,
    parentId: subject.parentId,
    authorId: subject.ownerId,
    excerpt: subject.excerpt,
    reporterId: byId,
    reporterName: byName,
    reason: `${up ? 'Marked' : 'Hidden'} while dispute ${dispute.id} is open.`,
    status: up ? 'disputed' : 'removed',
    createdAt: now,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
    disputeId: dispute.id,
  };
  // One entry per dispute: hiding a review replaces the mark it carried.
  await changeReports(repository, byId, (reports) => [...reports.filter((report) => !heldBy(dispute)(report)), hold]);
  dispute.subjectState = up ? 'disputed' : 'hidden';
}

/**
 * The dispute is sorted: the disputed content is taken down, if the decision
 * that stands says so, or put back up with today's date.
 *
 * Settled and withdrawn disputes put it back up - nobody decided against it.
 * A dispute from before content was hidden on raising was never hidden, so it
 * is only ever taken down, never re-dated.
 */
export async function releaseSubject(repository: Repo, dispute: Dispute, byId: string, byName: string): Promise<void> {
  const subject = dispute.subjectRef;
  const target = subject ? reportTargetOf(subject.type) : null;
  if (!subject || !target) return;
  const standing = dispute.result?.how === 'decided' ? standingDecision(dispute) : null;
  // Taken down by the manager after deciding, or ticked in the decision itself.
  const takeDown = standing !== null && (dispute.subjectState === 'taken_down' || subjectTakenDown(standing.decision));
  const reports = await loadReports(repository);
  const hold = reports.find(heldBy(dispute));
  const now = new Date().toISOString();

  if (takeDown) {
    await removeForGood(repository, dispute, byId, byName);
    return;
  }

  if (!hold) return;
  // It never went away, so it keeps its date and its author has nothing to be told.
  if (hold.status === 'disputed') {
    await changeReports(repository, byId, (current) => current.map((report) => (report.id === hold.id ? {
      ...report, status: 'kept' as const, resolvedAt: now, resolvedBy: byName, resolutionNote: 'Stayed up once the dispute was sorted.',
    } : report)));
    dispute.subjectState = 'kept';
    return;
  }
  await changeReports(repository, byId, (current) => current.map((report) => (report.id === hold.id ? {
    ...report, status: 'kept' as const, resolvedAt: now, resolvedBy: byName,
    resolutionNote: 'Put back up once the dispute was sorted.',
  } : report)));
  await republish(repository, target, subject.id, subject.parentId, now);
  dispute.subjectState = 'republished';
  await notify(repository, [subject.ownerId], {
    kind: 'dispute_action',
    title: 'Your post is back up',
    body: 'The dispute about it is sorted, so it is public again with today\'s date.',
    link: `/dispute/${dispute.id}`,
  });
}

/** Removes the disputed content for good: the result is final and went against its author. */
async function removeForGood(repository: Repo, dispute: Dispute, byId: string, byName: string): Promise<void> {
  const subject = dispute.subjectRef!;
  const reports = await loadReports(repository);
  const hold = reports.find(heldBy(dispute));
  const now = new Date().toISOString();
  if (hold) {
    await changeReports(repository, byId, (current) => current.map((report) => (report.id === hold.id ? {
      ...report, status: 'removed' as const, resolvedAt: now, resolvedBy: byName,
      resolutionNote: 'Taken down by the community manager\'s decision.',
    } : report)));
  }
  await applySanction(repository, dispute, { kind: 'remove_content', targetUserId: subject.ownerId, message: '' }, byName, byId, { hold: Boolean(hold) });
  dispute.subjectState = 'taken_down';
  const { noteHabit } = await import('./habits.js');
  await noteHabit(repository, subject.ownerId, { kind: 'removed_content', ref: subject.id });
}

/**
 * The manager takes the disputed content down after deciding against its
 * author. While the decision can still be escalated it stays hidden (an
 * escalation puts it back under review); once the result is final it goes for
 * good. Returns the dispute, not yet saved.
 */
export async function takeDownSubject(repository: Repo, dispute: Dispute, byId: string, byName: string): Promise<Dispute> {
  if (isClosed(dispute)) {
    // Final, and already put back up: it comes down again, for good.
    const reports = await loadReports(repository);
    const back = [...reports].reverse().find((report) => report.disputeId === dispute.id);
    if (back && back.status === 'kept') {
      await changeReports(repository, byId, (current) => current.map((report) => (report.id === back.id ? { ...report, status: 'removed' as const } : report)));
    }
    await removeForGood(repository, dispute, byId, byName);
    return dispute;
  }
  // Still open to escalation: make sure it is hidden, and mark it taken down.
  const reports = await loadReports(repository);
  if (!reports.some((report) => report.disputeId === dispute.id && report.status === 'removed')) {
    await holdSubject(repository, dispute, byId, byName, true);
  }
  dispute.subjectState = 'taken_down';
  return dispute;
}

/** Takes it down or puts it back up, and saves what happened on the dispute. Null when there was nothing to do. */
export async function settleSubject(repository: Repo, dispute: Dispute, byId: string, byName: string): Promise<Dispute | null> {
  if (!dispute.subjectRef || !subjectIsContent(dispute.subjectRef.type)) return null;
  const before = dispute.subjectState ?? null;
  await releaseSubject(repository, dispute, byId, byName);
  return dispute.subjectState === before && before !== 'taken_down' ? null : commit(repository, dispute);
}

/** Puts it back where people read it, dated today. */
async function republish(repository: Repo, target: ReportTarget, id: string, parentId: string, now: string): Promise<void> {
  if (target === 'review') {
    const review = (await repository.listReviewsAbout(parentId)).find((entry) => entry.id === id);
    if (review) {
      await repository.updateReview({ ...review, heldFor: null, createdAt: now, updatedAt: now });
      await rescore(parentId, repository);
    }
    return;
  }
  if (target === 'store_review') {
    const review = (await repository.listStoreReviews(parentId)).find((entry) => entry.id === id);
    if (review) await repository.saveStoreReview({ ...review, createdAt: now, updatedAt: now });
    return;
  }
  if (target === 'comment') {
    await repository.mutateComment(parentId, id, (comment) => ({ ...comment, createdAt: now, updatedAt: now }));
    return;
  }
  if (target === 'post' || target === 'forum_post') {
    await repository.mutatePost(parentId, id, (post) => ({
      ...post, createdAt: now, updatedAt: now, ...(post.visibleAt ? { visibleAt: now } : {}),
    }));
    return;
  }
  if (target === 'post_comment') {
    const [channelId, postId] = parentId.split(':');
    if (!channelId || !postId) return;
    await repository.mutatePost(channelId, postId, (post) => ({
      ...post,
      comments: (post.comments ?? []).map((comment) => (comment.id === id ? { ...comment, createdAt: now } : comment)),
    }));
  }
}

/* ── Sanctions ───────────────────────────────────────────────────────────── */

function standingOf(user: User): CommunityStanding {
  return { ...(user.standing ?? { xpPenalty: 0, ratingPenalty: 0, alert: null, flags: [] }) };
}

/** Which report target a subject is, for hiding it through the moderation index. */
function reportTargetOf(type: string): ReportTarget | null {
  return (['review', 'store_review', 'comment', 'post_comment', 'post', 'forum_post'] as const)
    .find((target) => target === type) ?? null;
}

/**
 * Records what the standing decision asked for, for an admin to decide. A
 * manager never carries out an action alone: every one waits in the admin's
 * approvals queue, and runs only when approved.
 */
async function carryOut(repository: Repo, dispute: Dispute, sanctions: DisputeSanction[], round: DisputeRound): Promise<void> {
  if (sanctions.length === 0) return;
  const now = new Date().toISOString();
  const queued: PendingAction[] = [];
  for (const sanction of sanctions) {
    const target = await repository.getUserById(sanction.targetUserId);
    queued.push({
      id: `act_${randomUUID().slice(0, 12)}`,
      disputeId: dispute.id,
      sanction,
      targetName: personName(target),
      managerId: round.managerId,
      managerName: round.managerName,
      status: 'pending',
      createdAt: now,
      decidedAt: null,
      decidedBy: null,
      note: null,
    });
  }
  await mutateActions(repository, round.managerId, (actions) => [...actions, ...queued]);
}

/**
 * Carries out one sanction, once an admin approves it. A "dispute lost" flag
 * only arrives from requests queued before flags were retired.
 */
export async function applySanction(
  repository: Repo,
  dispute: Dispute,
  sanction: DisputeSanction,
  byName: string,
  byId: string,
  /** `hold`: the content is already recorded as removed by its dispute's hold. */
  options: { hold?: boolean } = {},
): Promise<void> {
  const now = new Date();
  const target = await repository.getUserById(sanction.targetUserId);
  if (!target) return;
  switch (sanction.kind) {
    case 'remove_content': {
      const subject = dispute.subjectRef;
      const reportTarget = subject ? reportTargetOf(subject.type) : null;
      if (!subject || !reportTarget) return;
      if (reportTarget === 'review') await takeDownReview(repository, subject.parentId, subject.id);
      if (reportTarget === 'post' || reportTarget === 'forum_post') await repository.deletePost(subject.parentId, subject.id);
      if (options.hold) return;
      // Recorded as a removal the moderation index reads, so whatever cannot
      // be deleted outright is hidden from every reader instead.
      const removal: ContentReport = {
        id: `rpt_${randomUUID().slice(0, 12)}`,
        kind: 'dispute',
        targetType: reportTarget,
        targetId: subject.id,
        parentId: subject.parentId,
        authorId: subject.ownerId,
        excerpt: subject.excerpt,
        reporterId: byId,
        reporterName: byName,
        reason: `Removed by a community manager's decision on dispute ${dispute.id}.`,
        status: 'removed',
        createdAt: now.toISOString(),
        resolvedAt: now.toISOString(),
        resolvedBy: byName,
        resolutionNote: sanction.message || null,
      };
      await changeReports(repository, byId, (reports) => [...reports, removal]);
      return;
    }
    case 'warning_post': {
      await mutateList<CommunityNotice>(repository, NOTICES_ID, 'notices', NOTICES_KEEP, byId, (notices) => [...notices, {
        id: `ntc_${randomUUID().slice(0, 12)}`,
        disputeId: dispute.id,
        targetUserId: target.id,
        targetName: personName(target),
        message: sanction.message,
        forumId: sanction.forumId ?? null,
        managerName: byName,
        createdAt: now.toISOString(),
        until: inDays(sanction.days ?? 7, now),
      }]);
      return;
    }
    default:
  }
  // On top of whatever else is being written on the account at this moment.
  await changeUser(repository, target.id, (current) => {
    const standing = standingOf(current);
    if (sanction.kind === 'flag') {
      standing.flags = [{ disputeId: dispute.id, message: sanction.message, at: now.toISOString() }, ...standing.flags].slice(0, 50);
    } else if (sanction.kind === 'rating_reduction') {
      standing.ratingPenalty = Math.min(100, standing.ratingPenalty + (sanction.points ?? 5));
    } else if (sanction.kind === 'alert_banner') {
      standing.alert = { message: sanction.message, until: inDays(sanction.days ?? 7, now), disputeId: dispute.id };
    } else if (sanction.kind === 'xp_deduction') {
      standing.xpPenalty += XP_PENALTY[sanction.severity ?? 'light'];
    }
    return { ...current, standing, updatedAt: now.toISOString() };
  });
  await notify(repository, [target.id], {
    kind: 'dispute_action',
    title: 'A community manager\'s decision was applied to your account',
    body: clip(sanction.message, 160),
    link: `/dispute/${dispute.id}`,
  });
}

/** The alert on someone's page, if one is still showing. */
export function activeAlert(user: Pick<User, 'standing'>, now = Date.now()): CommunityStanding['alert'] {
  const alert = user.standing?.alert ?? null;
  return alert && Date.parse(alert.until) > now ? alert : null;
}
