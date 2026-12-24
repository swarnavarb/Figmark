/**
 * Deadlines somebody is about to miss: when to say so, worked out from the
 * record alone. The sweeps that send them are in api/src/deadlines.ts.
 */
import { dueBy, placedAtOf, punctuality } from './delivery-eta.js';
import type { ArtistJob, Order } from './models.js';
import type { ServiceRequest } from './service-work.js';

const DAY_MS = 86_400_000;

/** Days before the promised date that the shop is reminded. */
export const ORDER_DUE_SOON_DAYS = 2;
/** Older misses than this are left alone, so switching reminders on does not dig up history. */
export const LATE_NEWS_DAYS = 14;
/** Days before a studio's own finish date that it is reminded. */
export const WORK_DUE_SOON_DAYS = 3;
/** Hours before a dispute deadline that whoever must act is reminded. */
export const DISPUTE_DUE_SOON_HOURS = 24;

/** What was already said about one due date. A new date starts again. */
export interface DueTold { due: string; soonAt?: string | null; lateAt?: string | null }

/** Which reminder a due date is owed now, given what was said about it. */
function owed(due: string, startedAt: string, soonDays: number, late: boolean, told: DueTold | null | undefined, now: number): 'soon' | 'late' | null {
  const said = told?.due === due ? told : null;
  const at = Date.parse(due);
  if (late) return !said?.lateAt && now - at <= LATE_NEWS_DAYS * DAY_MS ? 'late' : null;
  // A promise shorter than the notice itself needs no reminder: it was only just made.
  const soonFrom = at - soonDays * DAY_MS;
  return now >= soonFrom && now < at && Date.parse(startedAt) < soonFrom && !said?.soonAt ? 'soon' : null;
}

/** The reminder an order is owed about its promised delivery date. */
export function orderDueStage(
  order: Pick<Order, 'deliveryEta' | 'placedAt' | 'createdAt' | 'etaFromAt' | 'checkpoints' | 'completedAt' | 'receivedAt' | 'status' | 'paymentStatus' | 'hold' | 'dueTold'>,
  now: number,
): { stage: 'soon' | 'late'; due: string } | null {
  const due = dueBy(order);
  const placed = placedAtOf(order);
  // Waiting on the buyer's money, or on a dispute, is not the shop running late.
  if (!due || !placed || order.paymentStatus === 'unpaid' || order.paymentStatus === 'claimed' || order.hold.state === 'disputed') return null;
  const state = punctuality(order, new Date(now));
  if (state !== 'pending' && state !== 'overdue') return null;
  const stage = owed(due, placed, ORDER_DUE_SOON_DAYS, state === 'overdue', order.dueTold, now);
  return stage && { stage, due };
}

/** The days after a cancellation that an unsent refund is mentioned: midway, and the day before it counts. */
export function refundReminderDays(overdueDays: number): number[] {
  return [...new Set([Math.floor(overdueDays / 2), overdueDays - 1])].filter((day) => day > 0);
}

/** The refund reminder owed now, as its day, or null. */
export function refundReminderDue(initiatedAt: string, remindedDay: number | null | undefined, overdueDays: number, now: number): number | null {
  const days = Math.floor((now - Date.parse(initiatedAt)) / DAY_MS);
  if (days >= overdueDays) return null;
  const day = refundReminderDays(overdueDays).filter((entry) => entry <= days).at(-1);
  return day !== undefined && day > (remindedDay ?? 0) ? day : null;
}

/**
 * When a studio's work started its clock: the day it was paid for something
 * made from scratch, the day the piece arrived for something sent in. Null
 * while the studio is not the one being waited on.
 */
export function requestWorkStart(request: Pick<ServiceRequest, 'kind' | 'work' | 'status' | 'payment' | 'history'>): string | null {
  if (request.kind !== 'artist' || request.work === 'piece') return null;
  if (request.work === 'commission') {
    return request.status === 'paid' || request.status === 'in_progress' ? request.payment?.confirmedAt ?? null : null;
  }
  if (request.status !== 'received' && request.status !== 'in_progress') return null;
  return request.history.find((event) => event.status === 'received' || event.status === 'in_progress')?.at ?? null;
}

/** The same for a commission on something bought in a shop: it starts when the studio has the piece. */
export function jobWorkStart(job: Pick<ArtistJob, 'status' | 'history'>): string | null {
  return job.status === 'working' ? job.history.find((event) => event.status === 'working')?.at ?? null : null;
}

/** The reminder a piece of studio work is owed about its finish date. */
export function workDueStage(startedAt: string | null, days: number | null, told: DueTold | null | undefined, now: number): { stage: 'soon' | 'late'; due: string } | null {
  if (!startedAt || !days) return null;
  const due = new Date(Date.parse(startedAt) + days * DAY_MS).toISOString();
  const stage = owed(due, startedAt, WORK_DUE_SOON_DAYS, now >= Date.parse(due), told, now);
  return stage && { stage, due };
}

/** What was said, with one more stage. */
export function toldStage(told: DueTold | null | undefined, due: string, stage: 'soon' | 'late', at: string): DueTold {
  return { ...(told?.due === due ? told : { due }), ...(stage === 'soon' ? { soonAt: at } : { lateAt: at }) };
}

/** Whether a dispute deadline is a day away, on a window long enough for the reminder to be news. */
export function disputeDueSoon(due: string | null | undefined, setAt: string, now: number): boolean {
  if (!due) return false;
  const left = Date.parse(due) - now;
  const notice = DISPUTE_DUE_SOON_HOURS * 3_600_000;
  return left > 0 && left <= notice && Date.parse(due) - Date.parse(setAt) > notice * 1.5;
}
