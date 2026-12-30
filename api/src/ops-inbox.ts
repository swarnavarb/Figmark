import { clip } from '../../shared/clip.js';
import { randomUUID } from 'node:crypto';
import type { HabitKind } from '../../shared/habits.js';
import type { getRepository } from './data/index.js';
import { withinBudget } from './site-log.js';

/**
 * The operators' own inbox: alerts about the marketplace, kept apart from the
 * personal notifications an operator gets as a buyer or a seller. Read in the
 * console's bell; each operator marks their own as read.
 *
 * Also a small day-by-day tally of things the action centre charts and that
 * nothing else stores by day (warnings sent to people, alerts raised).
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

export type OpsAlertKind = 'behaviour' | 'dispute' | 'dna' | 'other';

export interface OpsAlert {
  id: string;
  kind: OpsAlertKind;
  title: string;
  body: string;
  /** Where in the console to act, as a hash path ("users/usr_1"). */
  link: string;
  /** About a habit (shared/habits.ts): the action centre asks for a decision until one is made. */
  habit?: boolean;
  /** Which one, so the coach can say what to check. */
  habitKind?: HabitKind;
  at: string;
  /** Operators who have read it. */
  readBy: string[];
  /** Set once an operator has acted on it: then it is read for everyone. */
  doneAt?: string | null;
}

const INBOX_ID = 'ops-inbox';
const STATS_ID = 'ops-daily-stats';
const KEEP = 300;
/** Alerts nobody has decided on are kept past `KEEP`, up to this many: well inside one document. */
const KEEP_OPEN = 1_000;
const STAT_DAYS = 60;

export async function loadOpsInbox(repository: Repo): Promise<OpsAlert[]> {
  const saved = await repository.getSiteContent(INBOX_ID);
  const items = (saved?.data as { items?: OpsAlert[] } | undefined)?.items;
  return Array.isArray(items) ? items : [];
}

/** The newest alerts, and older ones the action centre still asks a decision on: those go only once somebody has made it. */
function kept(items: OpsAlert[]): OpsAlert[] {
  let open = 0;
  return withinBudget(items.filter((item, at) => {
    if (item.habit && !item.doneAt) return (open += 1) <= KEEP_OPEN;
    return at < KEEP;
  }).reverse()).reverse();
}

/** Raise an alert for every operator. Never throws. */
export async function addOpsAlert(
  repository: Repo, draft: { kind?: OpsAlertKind; title: string; body: string; link: string; habit?: boolean; habitKind?: HabitKind }, now = new Date(),
): Promise<void> {
  try {
    const at = now.toISOString();
    const alert: OpsAlert = {
      id: `opsa_${randomUUID()}`, kind: draft.kind ?? 'other', title: clip(draft.title, 200),
      body: clip(draft.body, 600), link: draft.link, ...(draft.habit ? { habit: true } : {}), ...(draft.habitKind ? { habitKind: draft.habitKind } : {}), at, readBy: [],
    };
    await repository.mutateSiteContent(INBOX_ID, (current) => {
      const items = (current?.data as { items?: OpsAlert[] } | undefined)?.items ?? [];
      return { id: INBOX_ID, data: { items: kept([alert, ...items]) }, updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at };
    });
    await bumpOpsStat(repository, 'alerts', now);
  } catch {
    // An alert is never worth failing the action that raised it.
  }
}

/** Mark alerts read for one operator: the ones named, or all of them. */
export async function markOpsRead(repository: Repo, operatorId: string, ids: readonly string[] | null): Promise<void> {
  const at = new Date().toISOString();
  const pick = ids ? new Set(ids) : null;
  await repository.mutateSiteContent(INBOX_ID, (current) => {
    const items = ((current?.data as { items?: OpsAlert[] } | undefined)?.items ?? []).map((item) =>
      (!pick || pick.has(item.id)) && !item.readBy.includes(operatorId) ? { ...item, readBy: [...item.readBy, operatorId] } : item);
    return { id: INBOX_ID, data: { items }, updatedBy: operatorId, createdAt: current?.createdAt ?? at, updatedAt: at };
  });
}

/** Close every open alert pointing at `link` - someone has acted on it. Never throws. */
export async function resolveOpsAlerts(repository: Repo, link: string, now = new Date()): Promise<void> {
  try {
    const at = now.toISOString();
    const items = await loadOpsInbox(repository);
    if (!items.some((item) => item.link === link && !item.doneAt)) return;
    await repository.mutateSiteContent(INBOX_ID, (current) => {
      const list = ((current?.data as { items?: OpsAlert[] } | undefined)?.items ?? [])
        .map((item) => (item.link === link && !item.doneAt ? { ...item, doneAt: at } : item));
      return { id: INBOX_ID, data: { items: list }, updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at };
    });
  } catch {
    // Left unread: the operator can still mark it.
  }
}

/** A warning the system sent somebody, as the console lists it. Their name is looked up when read. */
export interface WarningSent { id: string; userId: string; title: string; body: string; at: string }

const SENT_ID = 'ops-warnings-sent';
const sentIn = (data: unknown) => (data as { items?: WarningSent[] } | undefined)?.items ?? [];

export async function loadWarningsSent(repository: Repo): Promise<WarningSent[]> {
  return sentIn((await repository.getSiteContent(SENT_ID))?.data);
}

async function changeSent(repository: Repo, change: (items: WarningSent[]) => WarningSent[]): Promise<void> {
  const at = new Date().toISOString();
  await repository.mutateSiteContent(SENT_ID, (current) => (
    { id: SENT_ID, data: { items: change(sentIn(current?.data)) }, updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at }));
}

/** Keep a warning just sent, and count it for the day. Never throws. */
export async function noteWarningSent(repository: Repo, userId: string, notice: { title: string; body: string }, now = new Date()): Promise<void> {
  try {
    const row: WarningSent = { id: `warn_${randomUUID()}`, userId, title: notice.title, body: clip(notice.body, 600), at: now.toISOString() };
    await changeSent(repository, (items) => [row, ...items].slice(0, KEEP));
  } catch {
    // The person has it either way; only the console's list is short of one.
  }
  await bumpOpsStat(repository, 'warnings', now);
}

/** Gone with the account they were sent to. */
export async function eraseWarningsSent(repository: Repo, userId: string): Promise<void> {
  if (!(await loadWarningsSent(repository)).some((row) => row.userId === userId)) return;
  await changeSent(repository, (items) => items.filter((row) => row.userId !== userId));
}

export type OpsStat = 'alerts' | 'warnings' | 'decisions';

type DailyStats = Record<string, Partial<Record<OpsStat, number>>>;

const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/** Count one more of something for today. Never throws. */
export async function bumpOpsStat(repository: Repo, stat: OpsStat, now = new Date()): Promise<void> {
  try {
    const day = dayOf(now);
    await repository.mutateSiteContent(STATS_ID, (current) => {
      const days: DailyStats = { ...((current?.data as { days?: DailyStats } | undefined)?.days ?? {}) };
      days[day] = { ...days[day], [stat]: (days[day]?.[stat] ?? 0) + 1 };
      const keep = Object.keys(days).sort().slice(-STAT_DAYS);
      const kept = Object.fromEntries(keep.map((key) => [key, days[key]!]));
      const at = now.toISOString();
      return { id: STATS_ID, data: { days: kept }, updatedBy: 'system', createdAt: current?.createdAt ?? at, updatedAt: at };
    });
  } catch {
    // A missed tally only makes a chart a little low.
  }
}

/** One stat per day for the last `days` days, oldest first. */
export async function dailyOpsStat(repository: Repo, stat: OpsStat, days: number, now = Date.now()): Promise<number[]> {
  const saved = await repository.getSiteContent(STATS_ID);
  const all = (saved?.data as { days?: DailyStats } | undefined)?.days ?? {};
  return Array.from({ length: days }, (_, index) => {
    const day = dayOf(new Date(now - (days - 1 - index) * 86_400_000));
    return all[day]?.[stat] ?? 0;
  });
}
