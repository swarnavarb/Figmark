import { GONE } from '../../../shared/parties.js';
import { clip } from '../../../shared/clip.js';
import { indiaDate } from '../../../shared/india-time.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { Message, User } from '../../../shared/models.js';
import { BEHAVIOUR_KINDS, BEHAVIOUR_LABELS, DECISION_LABELS, needsReview } from '../../../shared/behaviour.js';
import { currentRound, decisionOverdue, isClosed, releaseOverdue, repeatedTargets } from '../../../shared/disputes.js';
import { STORE_KINDS, statusOf, storeOf } from '../../../shared/service-stores.js';
import { DNA_REPORT_PREFIX, type DnaReport } from '../../../shared/dna.js';
import { HABIT_ADVICE } from '../../../shared/habits.js';
import { orderMoney } from '../../../shared/payments.js';
import { dailyCounts } from '../../../shared/overview.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { loadActions, loadLedger } from '../community.js';
import { loadReports } from '../moderation.js';
import { loadReviewIndex } from '../behaviour-watch.js';
import { cancelReport } from '../cancel-watch.js';
import { emailUsage } from '../verification/email-providers.js';
import { audited, loadAudit, recordAudit } from '../audit.js';
import { dailyOpsStat, loadOpsInbox, loadWarningsSent, markOpsRead, resolveOpsAlerts, type OpsAlert } from '../ops-inbox.js';
import { involves, voicesOf } from '../voices.js';
import { BANDS_MS, speedReport } from '../latency.js';
import { error, handler, json, decoded } from './http.js';

/**
 * The console's action centre and its inbox.
 *
 * The action centre gathers everything across Figmark that is waiting on an
 * operator, each said in plain words with what to do about it, beside a short
 * health report and a few charts. The inbox is where the marketplace's alerts
 * land - never in an operator's personal notifications.
 *
 * The person look-up reads one account's history and chats for an operator.
 * Reading a chat is recorded in the audit trail.
 */


async function operator(request: HttpRequest) {
  return (await getAuthService()).requireCapability(request, ['admin']);
}

const DAY_MS = 86_400_000;
const CHART_DAYS = 14;

async function settle<T>(context: InvocationContext, name: string, read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (err) {
    context.warn(`action centre: ${name} failed`, err);
    return null;
  }
}

export type ActionUrgency = 'now' | 'today' | 'soon';

export interface ActionItem {
  id: string;
  urgency: ActionUrgency;
  /** What it is, in a few words. */
  title: string;
  /** What happened, plainly. */
  what: string;
  /** What the operator should do. */
  todo: string;
  /** Console path to act on it. */
  link: string;
  /** The button's words. */
  button: string;
  at: string | null;
}

export interface HealthItem {
  label: string;
  state: 'good' | 'watch' | 'bad';
  says: string;
  /** What to do about it and where, when it is not already on the to-do list. */
  todo?: string;
  link?: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Straight to the one thing when there is one; to its list when there are more. */
const only = (tab: string, rows: readonly { id: string }[]) => (rows.length === 1 ? `${tab}/${rows[0]!.id}` : tab);
const ageDays = (at: string | null | undefined, now: number) => (at ? Math.floor((now - Date.parse(at)) / DAY_MS) : 0);

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** The accounts whose warnings wait for an operator's decision: the coach and the Warnings screen both list them. */
async function warningItems(
  repository: Repo, reviewIndex: Awaited<ReturnType<typeof loadReviewIndex>> | null, inbox: OpsAlert[] | null,
): Promise<ActionItem[]> {
  const items: ActionItem[] = [];

  // People over a warning-sign limit.
  if (reviewIndex) {
    const ids = Object.entries(reviewIndex).sort(([, a], [, b]) => a.at.localeCompare(b.at)).map(([id]) => id);
    const users = (await Promise.all(ids.map((id) => repository.getUserById(id).catch(() => null))))
      .filter((user): user is User => Boolean(user) && needsReview(user!.behaviour));
    for (const user of users) {
      const worst = [...(user.behaviour?.warnings ?? [])].sort((a, b) => b.count - a.count)[0];
      const label = worst ? BEHAVIOUR_LABELS[worst.kind].label.toLowerCase() : 'warning signs';
      const appeal = user.behaviour?.appeal;
      if (appeal) {
        // A paid appeal is the assigned community manager's to decide; it only
        // needs an operator once the manager is past their deadline.
        const late = Boolean(appeal.decideBy && Date.parse(appeal.decideBy) < Date.now());
        if (appeal.managerId && !late) continue;
        items.push({
          id: `behaviour:${user.id}`,
          urgency: 'today',
          title: appeal.managerId ? `${user.displayName}'s appeal is overdue with ${appeal.managerName ?? 'its manager'}` : `${user.displayName} raised an appeal`,
          what: `They appealed: “${clip(appeal.text, 200)}”${worst ? ` They have ${label}: ${worst.count} (limit ${worst.limit}).` : ''}`
            + (appeal.managerId ? ' They paid for it and the community manager has not decided in time.' : ''),
          todo: 'Open their account, check both sides of what happened, then decide - handing back their buying and selling if they were right.',
          link: `users/${user.id}`,
          button: 'Investigate',
          at: appeal.at,
        });
        continue;
      }
      items.push({
        id: `behaviour:${user.id}`,
        urgency: 'today',
        title: `${user.displayName} keeps breaking a rule`,
        what: worst
          ? `${user.displayName} has ${label}: ${worst.count} times (the limit is ${worst.limit}). We already warned them each time.`
          : `${user.displayName} went over a warning-sign limit. We already warned them.`,
        todo: 'Open their account, look at what happened, then choose: no action, a final warning, or pause their buying or selling.',
        link: `users/${user.id}`,
        button: 'Decide now',
        at: reviewIndex[user.id]?.at ?? null,
      });
    }
  }

  // Habits in Social, freight, studios and reviews (habits.ts), one entry per account, newest first.
  const watched = new Set(items.map((item) => item.link));
  for (const alert of (inbox ?? []).filter((row) => row.habit && !row.doneAt)) {
    if (watched.has(alert.link)) continue;
    watched.add(alert.link);
    items.push({
      id: `habit:${alert.id}`, urgency: 'today', title: alert.title, what: alert.body,
      todo: (alert.habitKind && HABIT_ADVICE[alert.habitKind])
        ?? 'Open their account and look at what happened, then choose. It may be innocent, and they may not have been told.',
      link: alert.link, button: 'Look into it', at: alert.at,
    });
  }
  return items;
}

/** GET /api/ops/action-centre - everything waiting on an operator, the health report and the charts. */
async function actionCentre(request: HttpRequest, context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const now = Date.now();
  const since = new Date(now - CHART_DAYS * DAY_MS).toISOString();

  const [
    reviewIndex, disputes, actions, reports, dnaOpen, owners, verifyAsks, businessAsks, cancels, email, ledger, signups,
    warningsSent, alertsRaised, decisions, people, inbox, speed,
  ] = await Promise.all([
    settle(context, 'warnings', () => loadReviewIndex(repository)),
    settle(context, 'disputes', () => repository.listDisputes()),
    settle(context, 'actions', () => loadActions(repository)),
    settle(context, 'reports', () => loadReports(repository)),
    settle(context, 'dna', async () => (await repository.listSiteContentRange(DNA_REPORT_PREFIX, 'dnarep;'))
      .map((row) => row.data as DnaReport | null).filter((report): report is DnaReport => report?.status === 'open')),
    settle(context, 'stores', () => repository.listServiceStoreOwners()),
    settle(context, 'verify', () => repository.listReviewRequests()),
    settle(context, 'business', () => repository.listBusinessRequests()),
    settle(context, 'cancels', () => cancelReport(repository, now)),
    settle(context, 'email', () => emailUsage(repository)),
    settle(context, 'ledger', () => loadLedger(repository)),
    settle(context, 'signups', () => repository.listSignupTimes(since)),
    settle(context, 'warnings sent', () => dailyOpsStat(repository, 'warnings', CHART_DAYS, now)),
    settle(context, 'alerts', () => dailyOpsStat(repository, 'alerts', CHART_DAYS, now)),
    settle(context, 'decisions', () => dailyOpsStat(repository, 'decisions', CHART_DAYS, now)),
    settle(context, 'people', async () => (await repository.pageUsers({ limit: 1 })).total),
    settle(context, 'inbox', () => loadOpsInbox(repository)),
    settle(context, 'speed', () => speedReport(repository, new Date(now))),
  ]);

  const items: ActionItem[] = [];

  items.push(...await warningItems(repository, reviewIndex, inbox));

  // Disputes: late managers first, then held payments waiting to be released, then the rest.
  if (disputes) {
    const open = disputes.filter((dispute) => !isClosed(dispute));
    const late = open.filter((dispute) => decisionOverdue(currentRound(dispute), new Date(now)));
    for (const dispute of late.slice(0, 10)) {
      const round = currentRound(dispute)!;
      items.push({
        id: `dispute-late:${dispute.id}`,
        urgency: 'now',
        title: 'A dispute is late',
        what: `${round.managerName} had to decide a dispute by ${indiaDate(round.decideBy)} and has not.`,
        todo: 'Give it to another manager so the buyer and seller are not kept waiting.',
        link: `disputes/${dispute.id}`,
        button: 'Reassign',
        at: round.decideBy,
      });
    }
    const releases = disputes.filter((dispute) => dispute.status === 'resolved' && !dispute.release);
    const lateRelease = releases.filter((dispute) => releaseOverdue(dispute.releaseDuty, new Date(now)));
    if (lateRelease.length) {
      items.push({
        id: 'release-late',
        urgency: 'now',
        title: 'Held money is late to be paid out',
        what: `${plural(lateRelease.length, 'decided dispute')} still ${lateRelease.length === 1 ? 'has' : 'have'} money waiting past the day it was due.`,
        todo: 'Give the payout to another manager so the money reaches the right person.',
        link: only('disputes', lateRelease),
        button: 'Open disputes',
        at: lateRelease[0]?.releaseDuty?.dueBy ?? null,
      });
    }
    const calm = open.length - late.length;
    if (calm > 0) {
      items.push({
        id: 'disputes-open',
        urgency: 'soon',
        title: `${plural(calm, 'dispute')} in progress`,
        what: `A manager is working on ${calm === 1 ? 'it' : 'them'} and ${calm === 1 ? 'it is' : 'they are'} on time.`,
        todo: 'Nothing to do yet. Check in if one looks stuck.',
        link: only('disputes', open.filter((dispute) => !late.includes(dispute))),
        button: 'Look',
        at: null,
      });
    }
  }

  const pendingActions = actions?.filter((action) => action.status === 'pending') ?? [];
  // The same account asked about from more than one dispute is a pattern, not
  // a coincidence: said first, and on its own, so it is not lost in the queue.
  const repeated = repeatedTargets(pendingActions);
  if (repeated.length) {
    const names = repeated.slice(0, 3).map((entry) => `${entry.targetName} (${entry.disputes} disputes)`).join(', ');
    items.push({
      id: 'approvals-repeated',
      urgency: 'now',
      title: repeated.length === 1
        ? `${repeated[0]!.targetName} has action requests from ${repeated[0]!.disputes} disputes`
        : `${repeated.length} accounts have action requests from more than one dispute`,
      what: `Community managers on separate disputes asked for action against the same account: ${names}${repeated.length > 3 ? ' and more' : ''}.`,
      todo: 'Read the disputes together and decide what to do about the account as a whole.',
      link: 'approvals',
      button: 'Review',
      at: pendingActions.filter((action) => repeated.some((entry) => entry.targetUserId === action.sanction.targetUserId))
        .map((action) => action.createdAt).sort()[0] ?? null,
    });
  }
  if (pendingActions.length) {
    items.push({
      id: 'approvals',
      urgency: 'today',
      title: `${plural(pendingActions.length, 'action request')} to decide`,
      what: `Community managers asked for action against ${pendingActions.length === 1 ? 'someone' : 'some people'} after a dispute (a warning, a rating cut, a banner or XP taken away). Nothing happens until you approve it.`,
      todo: 'Read each one and approve it or turn it down.',
      link: only('approvals', pendingActions),
      button: 'Review',
      at: pendingActions.map((action) => action.createdAt).sort()[0] ?? null,
    });
  }

  const openReports = reports?.filter((report) => report.status === 'open') ?? [];
  if (openReports.length) {
    items.push({
      id: 'reports',
      urgency: ageDays(openReports.map((report) => report.createdAt).sort()[0], now) >= 2 ? 'today' : 'soon',
      title: `${plural(openReports.length, 'report')} from people`,
      what: 'People reported a review, a comment or a listing as wrong or unfair.',
      todo: 'Read each report and keep the content or take it down.',
      link: only('reports', openReports),
      button: 'Review',
      at: openReports.map((report) => report.createdAt).sort()[0] ?? null,
    });
  }

  if (dnaOpen?.length) {
    items.push({
      id: 'dna',
      urgency: 'soon',
      title: `${plural(dnaOpen.length, 'listing')} may be on the wrong product`,
      what: 'Buyers said these listings do not match the product page they sit on.',
      todo: 'Check each one and move it, or mark it as right.',
      link: only('dna', dnaOpen),
      button: 'Check',
      at: dnaOpen.map((report) => report.updatedAt).sort()[0] ?? null,
    });
  }

  const applied = owners?.flatMap((owner) => STORE_KINDS.filter((kind) => statusOf(storeOf(owner, kind)) === 'pending')
    .map((kind) => ({ id: `${kind}/${owner.id}` }))) ?? [];
  const storesWaiting = applied.length;
  if (storesWaiting) {
    items.push({
      id: 'stores',
      urgency: 'soon',
      title: `${plural(storesWaiting, 'shop application')} waiting`,
      what: 'People asked to open a forwarding or art store.',
      todo: 'Look at each application and approve it or say no.',
      link: only('stores', applied),
      button: 'Review',
      at: null,
    });
  }

  for (const person of (verifyAsks ?? []).slice(0, 10)) {
    items.push({
      id: `verify:${person.id}`,
      urgency: 'today',
      title: `${person.displayName} cannot finish verifying`,
      what: `${person.displayName} asked us to check their identity by hand.`,
      todo: 'Open their account and choose who may buy and sell, or send them back to verify.',
      link: `users/${person.id}/rights`,
      button: 'Open',
      at: person.reviewRequest?.at ?? null,
    });
  }

  for (const person of (businessAsks ?? []).slice(0, 10)) {
    items.push({
      id: `business:${person.id}`,
      urgency: 'today',
      title: `${person.displayName} asked to be a verified business`,
      what: `${person.verification.business?.legalName ?? 'Their business'} is waiting for its registration to be checked.`,
      todo: 'Look the number up in its public register, then approve it or say why not.',
      link: `users/${person.id}/business`,
      button: 'Check',
      at: person.verification.business?.askedAt ?? null,
    });
  }

  for (const row of (cancels ?? []).filter((r) => r.flag && (r.flag.status === 'appealed' || (r.flag.status === 'flagged' && !r.flag.decidedAt))).slice(0, 10)) {
    const appealed = row.flag!.status === 'appealed';
    items.push({
      id: `cancel:${row.userId}`,
      urgency: appealed ? 'today' : 'soon',
      title: appealed ? `${row.name} is asking you to look again` : `${row.name} cancels a lot of orders`,
      what: appealed
        ? `${row.name} was flagged for cancelling orders and has written to explain.`
        : `${row.name} cancelled ${row.flag!.cancelled} of ${row.flag!.orders} orders (${row.flag!.ratePct}%).`,
      todo: 'Read it, then clear the flag, keep it, or pause direct payments.',
      link: `cancels/${row.userId}`,
      button: 'Decide',
      at: row.flag!.appeal?.at ?? row.flag!.at,
    });
  }

  const rank: Record<ActionUrgency, number> = { now: 0, today: 1, soon: 2 };
  items.sort((a, b) => rank[a.urgency] - rank[b.urgency] || (a.at ?? '~').localeCompare(b.at ?? '~'));

  // The health report: a handful of plain checks.
  const health: HealthItem[] = [];
  const lateCount = items.filter((item) => item.urgency === 'now').length;
  health.push(lateCount
    ? { label: 'Disputes on time', state: 'bad', says: `${plural(lateCount, 'thing')} ${lateCount === 1 ? 'is' : 'are'} late. Fix these first.` }
    : { label: 'Disputes on time', state: 'good', says: disputes ? 'Every dispute is on time.' : 'Could not check right now.' });
  const decide = items.filter((item) => item.urgency === 'today');
  const oldest = decide.map((item) => ageDays(item.at, now)).reduce((max, days) => Math.max(max, days), 0);
  health.push(decide.length === 0
    ? { label: 'Your to-do list', state: 'good', says: 'Nothing is waiting for your decision.' }
    : { label: 'Your to-do list', state: oldest >= 2 ? 'bad' : 'watch', says: `${plural(decide.length, 'thing')} waiting for you${oldest >= 1 ? `, the oldest for ${plural(oldest, 'day')}` : ''}.` });
  const warnedWeek = (warningsSent ?? []).slice(-7).reduce((sum, n) => sum + n, 0);
  const warnedBefore = (warningsSent ?? []).slice(-14, -7).reduce((sum, n) => sum + n, 0);
  health.push({
    label: 'Rule breaking',
    state: warnedWeek === 0 ? 'good' : warnedWeek > warnedBefore ? 'watch' : 'good',
    says: warnedWeek === 0 ? 'No warnings sent this week.'
      : `${plural(warnedWeek, 'warning')} sent to people this week${warnedWeek > warnedBefore ? `, up from ${warnedBefore} the week before` : ''}.`,
    ...(warnedWeek > warnedBefore ? { todo: 'See who was warned and what for.', link: 'warnings/sent' } : {}),
  });
  const usedUp = email?.filter((provider) => provider.exhaustedToday) ?? [];
  const nearly = email?.filter((provider) => !provider.exhaustedToday && provider.dailyLimit > 0 && provider.today / provider.dailyLimit >= 0.9) ?? [];
  health.push(!email ? { label: 'Emails', state: 'watch', says: 'Could not check right now.' }
    : email.length === 0 ? { label: 'Emails', state: 'watch', says: 'No email service is set up, so people get no emails.' }
    : usedUp.length === email.length ? { label: 'Emails', state: 'bad', says: 'Every email service is used up for today. Emails will not go out.' }
    : usedUp.length || nearly.length ? { label: 'Emails', state: 'watch', says: `${[...usedUp, ...nearly].map((p) => p.name).join(', ')} ${usedUp.length + nearly.length === 1 ? 'is' : 'are'} nearly used up for today.` }
    : { label: 'Emails', state: 'good', says: 'Emails are going out.' });
  const mail = health.at(-1)!;
  if (mail.state !== 'good') Object.assign(mail, { todo: 'Check the email services and their daily limits.', link: 'overview/email' });
  const fees = ledger ? dailyCounts(ledger.map((entry) => entry.paidAt), 60, now) : null;
  const feesNow = fees ? fees.slice(-30).reduce((sum, n) => sum + n, 0) : 0;
  const feesBefore = fees ? fees.slice(0, 30).reduce((sum, n) => sum + n, 0) : 0;
  health.push(!fees ? { label: 'Payments', state: 'watch', says: 'Could not check right now.' }
    : { label: 'Payments', state: feesNow < feesBefore ? 'watch' : 'good',
      says: `${plural(feesNow, 'payment')} to Figmark in the last 30 days${feesBefore ? ` (${feesBefore} the 30 days before)` : ''}.`,
      ...(feesNow < feesBefore ? { todo: 'Compare the two months and see what dropped.', link: 'payments' } : {}) });

  // Said only once there is enough to go on; a quiet site is not a slow one.
  if (speed) {
    const words = speed.p95 === Infinity ? `more than ${BANDS_MS.at(-1)! / 1000} seconds` : speed.p95 < 1000 ? 'less than a second' : `${speed.p95 / 1000} seconds or less`;
    const often = speed.failed / speed.answers >= 0.01;
    const state = often || speed.p95 > 5000 ? 'bad' : speed.p95 > 2000 ? 'watch' : 'good';
    health.push({
      label: 'Speed',
      state,
      says: `95 of every 100 answers take ${words}${speed.failed ? `, and ${plural(speed.failed, 'answer')} of ${speed.answers} failed` : ''}, today and yesterday.`
        + (state === 'good' || speed.slowest.length === 0 ? '' : ` Slowest: ${speed.slowest.map((row) => row.route).join(', ')}.`),
    });
  }

  const score = health.some((item) => item.state === 'bad') ? 'bad' : health.some((item) => item.state === 'watch') ? 'watch' : 'good';

  // Charts: one value per day, oldest first.
  const money = ledger ? Array.from({ length: CHART_DAYS }, (_, index) => {
    const start = Math.floor(now / DAY_MS) * DAY_MS - (CHART_DAYS - 1 - index) * DAY_MS;
    return ledger.filter((entry) => {
      const at = Date.parse(entry.paidAt);
      return at >= start && at < start + DAY_MS;
    }).reduce((sum, entry) => sum + entry.amountMinor, 0);
  }) : null;
  const opened = disputes ? dailyCounts(disputes.map((dispute) => dispute.createdAt), CHART_DAYS, now) : null;

  return json(200, {
    at: new Date(now).toISOString(),
    items,
    health: { score, items: health },
    totals: { people, waiting: items.filter((item) => item.urgency !== 'soon').length },
    charts: {
      days: CHART_DAYS,
      signups: signups ? dailyCounts(signups, CHART_DAYS, now) : null,
      warnings: warningsSent,
      decisions,
      alerts: alertsRaised,
      disputes: opened,
      moneyMinor: money,
    },
  });
}

/** GET /api/ops/warnings - whose warnings wait for a decision, and every warning lately sent to somebody. */
async function warnings(request: HttpRequest, context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const [index, alerts, sent] = await Promise.all([
    settle(context, 'warnings', () => loadReviewIndex(repository)),
    settle(context, 'inbox', () => loadOpsInbox(repository)),
    loadWarningsSent(repository),
  ]);
  if (!index || !alerts) return error(503, 'unavailable', 'Could not load the warnings. Try again in a moment.');
  const latest = sent.slice(0, 100);
  const [waiting, people] = await Promise.all([
    warningItems(repository, index, alerts),
    repository.listUsersByIds([...new Set(latest.map((row) => row.userId))]),
  ]);
  const names = new Map(people.map((person) => [person.id, person.displayName]));
  return json(200, { waiting, sent: latest.map((row) => ({ ...row, name: names.get(row.userId) ?? GONE })) });
}

/** POST /api/ops/inbox/done - { id }: a habit alert looked into, with nothing to decide. A crossed limit still needs its decision. */
async function inboxDone(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const { id } = ((await request.json().catch(() => null)) ?? {}) as { id?: unknown };
  const repository = await getRepository();
  const alert = (await loadOpsInbox(repository)).find((row) => row.id === id);
  if (!alert) return error(404, 'not_found', 'No such alert.');
  if (!alert.habit) return error(400, 'needs_decision', 'Open their account and decide on this one.');
  await resolveOpsAlerts(repository, alert.link);
  return json(200, { ok: true });
}

/** GET /api/ops/inbox - the operators' alerts, newest first, with this operator's unread ones marked. */
async function inbox(request: HttpRequest, _context: InvocationContext) {
  const me = await operator(request);
  const items = await loadOpsInbox(await getRepository());
  const read = (item: (typeof items)[number]) => Boolean(item.doneAt) || item.readBy.includes(me.id);
  const view = items.slice(0, 100).map(({ readBy: _readBy, doneAt, ...item }) => ({ ...item, done: Boolean(doneAt), read: read({ ...item, readBy: _readBy, doneAt }) }));
  return json(200, { items: view, unread: items.filter((item) => !read(item)).length });
}

/** POST /api/ops/inbox/read - { ids? }: mark alerts read for this operator; all of them without ids. */
async function inboxRead(request: HttpRequest, _context: InvocationContext) {
  const me = await operator(request);
  let body: { ids?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // No body: all of them.
  }
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id): id is string => typeof id === 'string').slice(0, 200) : null;
  await markOpsRead(await getRepository(), me.id, ids);
  return json(200, { ok: true });
}

/* ── One person ─────────────────────────────────────────────────────────── */

export interface HistoryEvent {
  at: string;
  kind: 'joined' | 'bought' | 'sold' | 'listed' | 'review' | 'dispute' | 'warning' | 'decision' | 'team';
  text: string;
  tone?: 'bad' | 'good';
}

const statusWords = (status: string) => status.replace(/_/g, ' ');

/** GET /api/ops/users/{id}/history - what this person has done, and what was done about them, newest first. */
async function history(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const id = request.params.id ?? '';
  const user = await repository.getUserById(id);
  if (!user) return error(404, 'not_found', 'No such account.');
  const [purchases, sales, listings, reviews, disputes, notices, audit] = await Promise.all([
    repository.listOrdersForBuyer(id),
    repository.listOrdersForSeller(id),
    repository.listListings({ sellerId: id, includeHidden: true }),
    repository.listReviewsAbout(id),
    repository.listDisputesForParty(id).catch(() => []),
    repository.listNotifications(id, 200).catch(() => []),
    loadAudit(90).catch(() => []),
  ]);
  const events: HistoryEvent[] = [{ at: user.createdAt, kind: 'joined', text: 'Joined Figmark' }];
  const money = (minor: number, currency: string) => `${currency === 'INR' ? '₹' : `${currency} `}${(minor / 100).toLocaleString('en-IN')}`;
  for (const order of purchases) {
    events.push({ at: order.createdAt, kind: 'bought', text: `Bought “${order.itemName}” for ${money(orderMoney(order).totalMinor, order.currency)} - now ${statusWords(order.status)}` });
  }
  for (const order of sales) {
    events.push({ at: order.createdAt, kind: 'sold', text: `Sold “${order.itemName}” for ${money(orderMoney(order).totalMinor, order.currency)} - now ${statusWords(order.status)}` });
  }
  for (const listing of listings) events.push({ at: listing.createdAt, kind: 'listed', text: `Listed “${listing.title}” (${statusWords(listing.status)})` });
  for (const review of reviews) {
    events.push({ at: review.createdAt, kind: 'review', text: `Got a ${review.rating}-star review${review.body ? `: “${clip(review.body, 120)}”` : ''}`, tone: review.rating <= 2 ? 'bad' : review.rating >= 4 ? 'good' : undefined });
  }
  for (const dispute of disputes) {
    const raised = dispute.raisedBy === id;
    events.push({ at: dispute.createdAt, kind: 'dispute', text: `${raised ? 'Opened a dispute' : 'Had a dispute opened against them'}: ${clip(dispute.reason, 120)} (${statusWords(dispute.status)})`, tone: raised ? undefined : 'bad' });
  }
  // One taken back or made less is not another warning.
  const isLifted = (notice: { title: string }) => /^warning (cleared|reduced)/i.test(notice.title);
  for (const notice of notices.filter((n) => n.kind === 'behaviour_warning')) {
    events.push({ at: notice.createdAt, kind: 'warning', text: `We sent: ${notice.title}`, tone: isLifted(notice) ? 'good' : 'bad' });
  }
  const review = user.behaviour?.review;
  if (review) {
    events.push({ at: review.at, kind: 'decision', text: `Admin decision: ${DECISION_LABELS[review.decision].label}${review.note ? ` - “${review.note}”` : ''}${review.byEmail ? ` (by ${review.byEmail})` : ''}` });
  }
  for (const entry of audit.filter((e) => e.target?.id === id)) {
    events.push({ at: entry.at, kind: 'team', text: `Figmark's team: ${entry.action.replace(/\./g, ' ')}${entry.actorEmail ? ` by ${entry.actorEmail}` : ''}` });
  }
  // Newest first; joining is always the oldest, even in the same instant as something else.
  events.sort((a, b) => b.at.localeCompare(a.at) || Number(a.kind === 'joined') - Number(b.kind === 'joined'));

  const counts = user.behaviour?.counts ?? {};
  return json(200, {
    events: events.slice(0, 300),
    summary: {
      purchases: purchases.length,
      sales: sales.length,
      listings: listings.length,
      disputesRaised: disputes.filter((d) => d.raisedBy === id).length,
      disputesAgainst: disputes.filter((d) => d.againstUserId === id).length,
      warningsSent: notices.filter((n) => n.kind === 'behaviour_warning' && !isLifted(n)).length,
      averageRating: reviews.length ? Math.round((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length) * 10) / 10 : null,
      signs: BEHAVIOUR_KINDS.map((kind) => ({ kind, label: BEHAVIOUR_LABELS[kind].label, count: counts[kind] ?? 0 })),
    },
  });
}

/** Who a person writes as: themselves and their shop. */
const chatVoices = (user: User) => voicesOf(user).filter((voice) => !voice.service);

/** GET /api/ops/users/{id}/chats - this person's conversations, latest first. */
async function chats(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const user = await repository.getUserById(request.params.id ?? '');
  if (!user) return error(404, 'not_found', 'No such account.');
  const voices = chatVoices(user);
  const mine = voices.map((voice) => voice.handle);
  if (mine.length === 0) return json(200, { threads: [] });
  const messages = (await repository.listMessagesForHandles(mine, 500)).filter((message) => involves(message, voices));
  const threads = new Map<string, { threadId: string; with: string; withHandle: string; asShop: boolean; count: number; last: string; lastAt: string }>();
  for (const message of messages) {
    const fromMe = mine.includes(message.from.handle.toLowerCase());
    const other = fromMe ? message.to : message.from;
    const me = fromMe ? message.from : message.to;
    const seen = threads.get(message.threadId);
    if (seen) {
      seen.count += 1;
      continue;
    }
    threads.set(message.threadId, {
      threadId: message.threadId, with: other.displayName, withHandle: other.handle, asShop: me.isStore,
      count: 1, last: preview(message), lastAt: message.createdAt,
    });
  }
  return json(200, { threads: [...threads.values()] });
}

const preview = (message: Message) => message.body?.trim() ? clip(message.body, 140)
  : message.photos?.length ? '📷 Photo' : message.deal ? 'A deal card' : '…';

/** GET /api/ops/users/{id}/chats/{thread} - one conversation, oldest first. Recorded in the audit trail. */
async function chat(request: HttpRequest, _context: InvocationContext) {
  const me = await operator(request);
  const repository = await getRepository();
  const user = await repository.getUserById(request.params.id ?? '');
  if (!user) return error(404, 'not_found', 'No such account.');
  const threadId = decoded(request.params.thread).toLowerCase();
  const voices = chatVoices(user);
  const mine = voices.map((voice) => voice.handle);
  if (!threadId.split('|').some((handle) => mine.includes(handle))) return error(404, 'not_found', 'This person is not in that chat.');
  const messages = (await repository.listMessages(threadId, 300)).filter((message) => involves(message, voices));
  // Always on the audit trail, even with the trail switched off: a private chat was read.
  await recordAudit({
    actorId: me.id, actorEmail: me.email ?? null, action: 'user.chat.read',
    target: { id: user.id, thread: threadId }, detail: null, status: 200,
  }, new Date(), true);
  return json(200, {
    messages: messages.map((message) => ({
      id: message.id, at: message.createdAt, fromName: message.from.displayName, fromHandle: message.from.handle,
      mine: mine.includes(message.from.handle.toLowerCase()), body: message.body ?? '', photos: message.photos?.length ?? 0,
      deal: Boolean(message.deal),
    })),
  });
}

export const opsActionCentreRoute = handler(actionCentre);
export const opsInboxRoute = handler(inbox);
export const opsWarningsRoute = handler(warnings);
export const opsInboxDoneRoute = audited('alert.done', handler(inboxDone));
export const opsInboxReadRoute = handler(inboxRead);
export const opsUserHistoryRoute = handler(history);
export const opsUserChatsRoute = handler(chats);
export const opsUserChatRoute = handler(chat);

const anon = { authLevel: 'anonymous' as const };
app.http('ops-action-centre', { ...anon, methods: ['GET'], route: 'ops/action-centre', handler: opsActionCentreRoute });
app.http('ops-inbox', { ...anon, methods: ['GET'], route: 'ops/inbox', handler: opsInboxRoute });
app.http('ops-warnings', { ...anon, methods: ['GET'], route: 'ops/warnings', handler: opsWarningsRoute });
app.http('ops-inbox-done', { ...anon, methods: ['POST'], route: 'ops/inbox/done', handler: opsInboxDoneRoute });
app.http('ops-inbox-read', { ...anon, methods: ['POST'], route: 'ops/inbox/read', handler: opsInboxReadRoute });
app.http('ops-user-history', { ...anon, methods: ['GET'], route: 'ops/users/{id}/history', handler: opsUserHistoryRoute });
app.http('ops-user-chats', { ...anon, methods: ['GET'], route: 'ops/users/{id}/chats', handler: opsUserChatsRoute });
app.http('ops-user-chat', { ...anon, methods: ['GET'], route: 'ops/users/{id}/chats/{thread}', handler: opsUserChatRoute });
