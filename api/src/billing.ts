import { indiaDate } from '../../shared/india-time.js';
import { randomUUID } from 'node:crypto';
import { storeCreditLeft } from '../../shared/play.js';
import {
  DEFAULT_PRICING, PRO_FEATURES, buildStatement, reconcileFeeBook, cleanPricing, feeTermsFor, gstFor, gstSplit, platformFee, proLocked, saleFee,
  type FeeBookEntry, type FeeKind, type ProFeatureId, type FeeLine, type FeeSettlement, type FeeStatement, type FeeTerms, type Pricing,
} from '../../shared/billing.js';
import type { Order, User } from '../../shared/models.js';
import { primeAfter, primeForAdmin, primeStatus, type PrimeStatus } from '../../shared/prime.js';
import { isOperator } from './auth/mock-provider.js';
import type { OrderStatus } from '../../shared/enums.js';
import { orderMoney, rupees } from '../../shared/payments.js';
import { STORE_KINDS, storeOf } from '../../shared/service-stores.js';
import { requestPartsMinor, storeKey, type ServiceRequest } from '../../shared/service-work.js';
import { addChunked, changeChunked, readChunked, type ChunkedList } from './chunked.js';
import { changeOrder } from './change.js';
import { StaleWriteError } from './data/concurrency.js';
import { alone } from './log.js';
import type { getRepository } from './data/index.js';
import { mapLimit } from './data/lot-view.js';
import { holdItems } from './suspension.js';
import { notify } from './functions/notify.js';
import { recordLedgerEntry } from './community.js';

/**
 * Figmark's own money: the pricing document, platform fees on every sale, the
 * monthly statement each seller settles, and the lock on an account that has
 * not.
 *
 * A sale's fee is never written as it happens. It is worked out from the sale
 * itself - the order or the booking, and the fee terms copied onto it when it
 * was made - every time the statement is read. A refund or a cancellation
 * after the fact then takes the fee off with it, with nothing to reverse.
 * What is written is what cannot be recomputed: each settlement the seller
 * paid, and whether the account is locked.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

export const PRICING_ID = 'pricing';

/* ── The pricing document ────────────────────────────────────────────────── */

/**
 * Cached for half a minute: it is read on every order placed and every form a
 * seller opens, and a fee an operator changes is not urgent to the second. A
 * save on this worker clears it at once.
 */
let cached: { at: number; value: Pricing } | null = null;
const CACHE_MS = 30_000;

export function forgetPricing(): void {
  cached = null;
}

export async function loadPricing(repository: Repo): Promise<Pricing> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const saved = await repository.getSiteContent(PRICING_ID);
  let value: Pricing = { ...structuredClone(DEFAULT_PRICING), updatedAt: null, updatedBy: null };
  if (saved) {
    // A stored copy that no longer passes (a rule tightened since) falls back
    // to the defaults rather than to nothing.
    const cleaned = cleanPricing(saved.data);
    if (!('error' in cleaned)) value = { ...cleaned.pricing, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy };
  }
  cached = { at: Date.now(), value };
  return value;
}

export async function savePricing(repository: Repo, pricing: Pricing, by: string): Promise<Pricing> {
  const now = new Date().toISOString();
  const existing = await repository.getSiteContent(PRICING_ID);
  const { updatedAt: _at, updatedBy: _by, ...data } = pricing;
  await repository.saveSiteContent({ id: PRICING_ID, data, updatedBy: by, createdAt: existing?.createdAt ?? now, updatedAt: now });
  forgetPricing();
  return loadPricing(repository);
}

/** The fee terms a new sale by this account is made on. */
export async function termsFor(repository: Repo, kind: FeeKind, owner: User | null): Promise<FeeTerms> {
  // The account goes on the daily check's list with its first sale.
  if (owner) await noteFeeAccount(repository, owner.id, owner.sellerProfile?.storefrontName || owner.displayName).catch(() => null);
  return feeTermsFor(await loadPricing(repository), kind, owner?.pro ?? null);
}

/* ── Who has fees at all ─────────────────────────────────────────────────── */

/**
 * Every account that has made a sale with a fee on it, with where it stood
 * when last worked out - what the daily check walks and the console lists,
 * so neither reads every account on the marketplace.
 */
export const FEE_INDEX_ID = 'fee-accounts';

export interface FeeIndexEntry {
  name: string;
  owedMinor: number;
  overdueMinor: number;
  locked: boolean;
  nextDueAt: string | null;
  checkedAt: string;
  /** The month a "due soon" reminder went out for, so it goes once. */
  remindedFor?: string | null;
}

export async function loadFeeIndex(repository: Repo): Promise<Record<string, FeeIndexEntry>> {
  const saved = await repository.getSiteContent(FEE_INDEX_ID);
  const accounts = (saved?.data as { accounts?: Record<string, FeeIndexEntry> } | undefined)?.accounts;
  return accounts && typeof accounts === 'object' ? accounts : {};
}

async function writeIndex(repository: Repo, ownerId: string, entry: Partial<FeeIndexEntry> & { name: string }): Promise<void> {
  await repository.mutateSiteContent(FEE_INDEX_ID, (current) => {
    const now = new Date().toISOString();
    const accounts = { ...((current?.data as { accounts?: Record<string, FeeIndexEntry> } | undefined)?.accounts ?? {}) };
    const was = accounts[ownerId];
    accounts[ownerId] = {
      owedMinor: 0, overdueMinor: 0, locked: false, nextDueAt: null, checkedAt: now, remindedFor: null,
      ...was,
      ...entry,
    };
    return { id: FEE_INDEX_ID, data: { accounts }, updatedBy: 'system', createdAt: current?.createdAt ?? now, updatedAt: now };
  });
}

/** Puts an account on the list the first time it sells with a fee; a point read after that. */
export async function noteFeeAccount(repository: Repo, ownerId: string, name: string): Promise<void> {
  const index = await loadFeeIndex(repository);
  if (index[ownerId]) return;
  await writeIndex(repository, ownerId, { name });
}

/* ── The statement ───────────────────────────────────────────────────────── */

/** Orders that never turned into money kept: called off, turned down, or given back. */
const GONE: ReadonlySet<OrderStatus> = new Set<OrderStatus>([
  'cancelled', 'rejected', 'refunded', 'cancelled_reversed', 'payment_reversal_pending',
  // A reversal the buyer says never came: still a sale that was called off.
  'dispute_raised',
]);

/** The fee line for one order, or null when it owes nothing (yet). */
export function orderFeeLine(order: Order): FeeLine | null {
  if (!order.feeTerms || GONE.has(order.status) || order.placedAt === null) return null;
  const money = orderMoney(order);
  if (money.paidMinor <= 0) return null;
  const basis = order.quantity * order.unitPriceMinor;
  // Several things sold at once pay as if each were sold alone: the pieces
  // ticked from one photo, or every item in a lot sold together.
  const fee = saleFee(order.feeTerms, {
    amountMinor: basis,
    pieces: order.pieces ?? null,
    units: order.feeUnits ? order.feeUnits * order.quantity : null,
  });
  if (fee.totalMinor <= 0) return null;
  const firstPaid = (order.payments ?? []).filter((payment) => payment.kind !== 'refund').map((payment) => payment.at).sort()[0];
  return {
    id: `o:${order.id}`,
    kind: 'shop',
    label: order.pieces?.length
      ? `${order.itemName} · ${order.pieces.length} pieces`
      : order.feeUnits && order.feeUnits > 1
        ? `${order.itemName} · lot of ${order.feeUnits}${order.quantity > 1 ? ` ×${order.quantity}` : ''}`
        : order.quantity > 1 ? `${order.itemName} ×${order.quantity}` : order.itemName,
    link: `/order/${order.id}`,
    at: firstPaid ?? order.placedAt ?? order.createdAt,
    basisMinor: basis,
    kg: null,
    ...fee,
    via: order.paymentMethod === 'protected' ? 'gateway' : 'direct',
  };
}

export function requestFeeLine(request: ServiceRequest): FeeLine | null {
  if (!request.feeTerms || !request.payment?.confirmedAt || request.status === 'cancelled' || request.status === 'declined') return null;
  const kg = request.bill?.chargeableKg ?? request.chargeableKg ?? null;
  const basis = request.payment.amountMinor + requestPartsMinor(request);
  const fee = platformFee(request.feeTerms, { amountMinor: basis, kg });
  if (fee.totalMinor <= 0) return null;
  return {
    id: `r:${request.id}`,
    kind: request.kind,
    label: `${request.number} · ${request.subject?.label ?? request.title ?? 'Request'}${request.kind === 'forwarder' && kg ? ` · ${kg} kg` : ''}`,
    link: `/services/store/${request.kind}/${request.ownerId}?tab=requests&r=${request.id}`,
    at: request.payment.confirmedAt,
    basisMinor: basis,
    kg: request.kind === 'forwarder' ? kg : null,
    ...fee,
    // Customers pay a store direct; the fee is the store's to settle.
    via: 'direct',
  };
}

const SETTLEMENTS_PREFIX = 'fee-settlements-';

export async function loadSettlements(repository: Repo, ownerId: string): Promise<FeeSettlement[]> {
  const saved = await repository.getSiteContent(`${SETTLEMENTS_PREFIX}${ownerId}`);
  const list = (saved?.data as { settlements?: FeeSettlement[] } | undefined)?.settlements;
  return Array.isArray(list) ? list : [];
}

export async function feeLinesFor(repository: Repo, owner: User): Promise<FeeLine[]> {
  const kinds = STORE_KINDS.filter((kind) => storeOf(owner, kind));
  const [orders, ...requests] = await Promise.all([
    repository.listOrdersForSeller(owner.id),
    ...kinds.map((kind) => repository.listServiceWork<ServiceRequest>(storeKey(kind, owner.id), 'request')),
  ]);
  return [
    ...orders.map(orderFeeLine),
    ...requests.flat().map(requestFeeLine),
  ].filter((line): line is FeeLine => line !== null);
}

const BOOK_PREFIX = 'fee-book-';

/** The book as it is kept: entries by id, over as many documents as they need (see `chunked.ts`). */
const FEE_BOOK: ChunkedList<[string, FeeBookEntry]> = {
  read: (data) => Object.entries((data?.entries ?? {}) as Record<string, FeeBookEntry>),
  write: (rows) => ({ entries: Object.fromEntries(rows) }),
  same: ([a], [b]) => a === b,
};

export async function loadFeeBook(repository: Repo, ownerId: string): Promise<Record<string, FeeBookEntry>> {
  return Object.fromEntries(await readChunked(repository, `${BOOK_PREFIX}${ownerId}`, FEE_BOOK));
}

/** Writes down what moved between two readings of the book, and nothing else. */
async function saveFeeBook(repository: Repo, ownerId: string, was: Record<string, FeeBookEntry>, now: Record<string, FeeBookEntry>): Promise<void> {
  const id = `${BOOK_PREFIX}${ownerId}`;
  const moved = Object.keys(was).some((key) => was[key] !== now[key]);
  if (moved) {
    await changeChunked(repository, id, FEE_BOOK, (row) => {
      const [key] = row;
      if (!(key in was) || was[key] === now[key]) return row;
      const next = now[key];
      return next ? [key, next] satisfies [string, FeeBookEntry] : null;
    });
  }
  const fresh = Object.entries(now).filter(([key]) => !(key in was));
  if (fresh.length > 0) await addChunked(repository, id, FEE_BOOK, fresh);
}

/**
 * The statement, with closed months held as they were: see `reconcileFeeBook`.
 * The book is written only when something in it moved.
 */
export async function statementFor(repository: Repo, owner: User, now = Date.now()): Promise<FeeStatement> {
  const [live, settlements, pricing, book] = await Promise.all([
    feeLinesFor(repository, owner),
    loadSettlements(repository, owner.id),
    loadPricing(repository),
    loadFeeBook(repository, owner.id),
  ]);
  const reconciled = reconcileFeeBook(live, book, now);
  if (reconciled.changed) await saveFeeBook(repository, owner.id, book, reconciled.book);
  return buildStatement(reconciled.lines, settlements, pricing.graceDays, now);
}

/* ── The lock ────────────────────────────────────────────────────────────── */

/**
 * Brings the account's lock in line with its statement: locked while
 * anything is past due, open the moment it is paid. Locking hides every
 * listing and closes every store the account owns; unlocking puts them back.
 */
export async function syncFeeLock(repository: Repo, owner: User, statement: FeeStatement): Promise<User> {
  const shouldLock = statement.locked;
  const isLocked = Boolean(owner.feeLock);
  const now = new Date().toISOString();
  let account = owner;

  if (shouldLock !== isLocked || (shouldLock && owner.feeLock?.overdueMinor !== statement.overdueMinor)) {
    const fresh = (await repository.getUserById(owner.id)) ?? owner;
    const next: User = { ...fresh, feeLock: shouldLock ? { since: fresh.feeLock?.since ?? now, overdueMinor: statement.overdueMinor } : null };
    for (const kind of STORE_KINDS) {
      const store = storeOf(next, kind);
      if (!store) continue;
      const held = { ...store, feeHold: shouldLock };
      if (kind === 'forwarder') next.forwarderProfile = held as typeof next.forwarderProfile;
      else next.artistProfile = held as typeof next.artistProfile;
    }
    account = await repository.updateUser(next);
  }

  if (shouldLock !== isLocked) {
    // Paid up but suspended: the items stay out of sight until that is lifted.
    await holdItems(repository, account);
    await notify(repository, [owner.id], shouldLock
      ? {
        kind: 'platform_fees',
        title: `Your shop is paused: ${rupees(statement.overdueMinor)} in platform fees is overdue`,
        body: 'Nobody can see your listings or book your services until it is paid. Pay it now and everything comes back at once.',
        link: '/fees',
      }
      : {
        kind: 'platform_fees',
        title: 'Platform fees paid - your shop is open again',
        body: 'Your listings and services are back where buyers can see them.',
        link: '/fees',
      });
  }

  await writeIndex(repository, owner.id, {
    name: owner.sellerProfile?.storefrontName || owner.displayName,
    owedMinor: statement.owedMinor,
    overdueMinor: statement.overdueMinor,
    locked: shouldLock,
    nextDueAt: statement.nextDueAt,
    checkedAt: now,
  });
  return account;
}

/** Works the statement out and applies its lock: what the seller's page and every payment run. */
export async function refreshFees(repository: Repo, owner: User, now = Date.now()): Promise<{ statement: FeeStatement; owner: User }> {
  const statement = await statementFor(repository, owner, now);
  const account = await syncFeeLock(repository, owner, statement);
  return { statement, owner: account };
}

/* ── Paying ──────────────────────────────────────────────────────────────── */

/**
 * The seller pays what they owe through the gateway (simulated until a live
 * one is wired, like every other charge here). Recorded twice: against the
 * account, which clears its months oldest first, and in Figmark's ledger.
 *
 * `seen` is the statement the amount was worked out from. Another payment
 * landing since then means the amount is no longer what is owed, so this one is
 * refused rather than taken twice.
 */
export async function settleFees(
  repository: Repo, owner: User, amountMinor: number, by: string, seen: Pick<FeeStatement, 'settlements'>,
  options: { waived?: boolean; note?: string | null } = {},
): Promise<FeeSettlement> {
  const now = new Date().toISOString();
  const settlement: FeeSettlement = {
    id: `fs_${randomUUID().slice(0, 12)}`,
    at: now,
    amountMinor,
    gatewayRef: options.waived ? null : `gw_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
    by,
    ...(options.waived ? { waived: true } : {}),
    note: options.note ?? null,
  };
  await repository.mutateSiteContent(`${SETTLEMENTS_PREFIX}${owner.id}`, (current) => {
    const list = (current?.data as { settlements?: FeeSettlement[] } | undefined)?.settlements ?? [];
    const known = new Set(seen.settlements.map((entry) => entry.id));
    if (list.some((entry) => !known.has(entry.id))) throw new StaleWriteError('These fees were just paid. Reload to see what is left.');
    return {
      id: `${SETTLEMENTS_PREFIX}${owner.id}`,
      data: { settlements: [...list, settlement] },
      updatedBy: by,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
  });
  if (!options.waived) {
    const pricing = await loadPricing(repository);
    // The statement already holds the GST it charged; the ledger keeps the share.
    const gst = gstFor(pricing.gst, 'platform');
    const split = gst?.mode === 'exclusive'
      ? { gstMinor: Math.round((amountMinor * gst.rateBp) / (10_000 + gst.rateBp)) }
      : gstSplit(gst, amountMinor);
    await recordEarning(repository, {
      kind: 'platform', payerId: owner.id, amountMinor, gstMinor: split.gstMinor, reference: `fees:${owner.id}`, gatewayRef: settlement.gatewayRef!,
    });
  }
  return settlement;
}

/**
 * Figmark's own earnings - a platform fee, Pro - written to the same ledger
 * as the dispute and protection fees, all of it Figmark's (no manager share).
 */
export async function recordEarning(
  repository: Repo,
  entry: {
    kind: 'platform' | 'pro'; payerId: string; amountMinor: number; gstMinor: number; reference: string; gatewayRef: string;
    /** For an earning that may be written twice: the same id on the same day is one entry. */
    id?: string; paidAt?: string;
  },
): Promise<void> {
  const paidAt = entry.paidAt ?? new Date().toISOString();
  await recordLedgerEntry(repository, {
    id: entry.id ?? `fee_${randomUUID().slice(0, 12)}`,
    kind: entry.kind,
    payerId: entry.payerId,
    amountMinor: entry.amountMinor,
    currency: 'INR',
    commissionMinor: entry.amountMinor - entry.gstMinor,
    managerShareMinor: 0,
    gstMinor: entry.gstMinor,
    gatewayRef: entry.gatewayRef,
    paidAt,
    reference: entry.reference,
    managerId: null,
  });
}

/** The fee on a protected order, taken from the money as the gateway releases it. Saved on the order with the release. */
export function feeOnRelease(order: Order): Order['releaseFee'] {
  const line = orderFeeLine(order);
  return line && line.via === 'gateway' ? { totalMinor: line.totalMinor, gstMinor: line.gstMinor } : null;
}

/**
 * Writes a released order's fee in the ledger and crosses it off the order.
 * Named by the order and dated by its release, so doing it twice is one entry.
 */
export async function bookReleaseFee(repository: Repo, order: Order): Promise<Order> {
  const fee = order.releaseFee;
  if (!fee) return order;
  await recordEarning(repository, {
    id: `fee_rel_${order.id}`, paidAt: order.hold.releasedAt ?? order.updatedAt,
    kind: 'platform', payerId: order.sellerId, amountMinor: fee.totalMinor, gstMinor: fee.gstMinor,
    reference: order.id, gatewayRef: `gw_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
  });
  return (await changeOrder(repository, order.id, (current) => (current.releaseFee ? { ...current, releaseFee: null } : null)))
    ?? (await repository.getOrder(order.id)) ?? order;
}

/** Fees of released orders that did not reach the ledger at the time. Returns how many were written. */
export async function sweepReleaseFees(repository: Repo): Promise<number> {
  let booked = 0;
  for (const order of await repository.listOrdersOwingReleaseFee()) {
    if (await alone('A released order\'s fee is not in the ledger yet', { order: order.id }, () => bookReleaseFee(repository, order), null)) booked += 1;
  }
  return booked;
}

/* ── The daily check ─────────────────────────────────────────────────────── */

const DAY = 86_400_000;

/**
 * Which reminder is due for an account today, or null: a week, three days,
 * one day before and on the due day itself, then every other day while it
 * stays overdue. Keyed so each one goes out once, however often the clock runs.
 */
export function feeReminderStage(
  statement: Pick<FeeStatement, 'owedMinor' | 'overdueMinor' | 'nextDueAt' | 'locked'>,
  lockedSince: string | null,
  now = Date.now(),
): { key: string; overdue: boolean; daysLeft: number } | null {
  if (statement.overdueMinor > 0) {
    const since = lockedSince ? Date.parse(lockedSince) : now;
    const late = Math.max(0, Math.floor((now - since) / DAY));
    // The day it locks has its own notice (syncFeeLock); the nudges start the day after.
    if (late < 1) return null;
    return { key: `late:${lockedSince ?? 'now'}:${Math.floor((late - 1) / 2)}`, overdue: true, daysLeft: -late };
  }
  const due = statement.nextDueAt;
  if (!due || statement.owedMinor <= 0) return null;
  const left = Math.ceil((Date.parse(due) - now) / DAY);
  const stage = [0, 1, 3, 7].find((mark) => left <= mark);
  if (stage === undefined) return null;
  return { key: `due:${due}:${stage}`, overdue: false, daysLeft: left };
}

/**
 * Every account with fees, once a day: lock what is overdue, open what was
 * paid, and keep reminding until it is paid (see `feeReminderStage`).
 */
export async function sweepFees(repository: Repo, now = Date.now()): Promise<number> {
  const index = await loadFeeIndex(repository);
  let changed = 0;
  await mapLimit(Object.keys(index), 4, (ownerId) => alone('A shop\'s fees were not looked at', { owner: ownerId }, async () => {
    const owner = await repository.getUserById(ownerId);
    if (!owner) return;
    const wasLocked = Boolean(owner.feeLock);
    const { statement, owner: after } = await refreshFees(repository, owner, now);
    if (statement.locked !== wasLocked) changed += 1;
    const stage = feeReminderStage(statement, after.feeLock?.since ?? null, now);
    if (!stage || index[ownerId]?.remindedFor === stage.key) return;
    const due = statement.nextDueAt ? indiaDate(statement.nextDueAt) : '';
    await notify(repository, [ownerId], stage.overdue
      ? {
        kind: 'platform_fees',
        title: `Reminder: ${rupees(statement.overdueMinor)} in platform fees is overdue`,
        body: 'Your shop stays paused - listings hidden, no new orders - until it is paid. Pay now to reopen at once.',
        link: '/fees',
      }
      : {
        kind: 'platform_fees',
        title: stage.daysLeft <= 0
          ? `${rupees(statement.owedMinor)} in platform fees is due today`
          : `${rupees(statement.owedMinor)} in platform fees is due ${stage.daysLeft === 1 ? 'tomorrow' : `in ${stage.daysLeft} days`}`,
        body: `Pay it before ${due} to keep your shop open. Miss it and your listings are hidden until it is paid.`,
        link: '/fees',
      });
    await writeIndex(repository, ownerId, { name: index[ownerId]!.name, remindedFor: stage.key });
  }, undefined));
  return changed;
}

/* ── Store credit a store gave ───────────────────────────────────────────── */

/**
 * Spends this person's credit at one store, oldest first, up to `owing`.
 * Saves the person; returns what was spent.
 */
export async function spendStoreCredit(
  repository: Repo, userId: string, storeId: string, owing: number, spend: { orderId: string; itemName: string },
): Promise<number> {
  if (owing <= 0) return 0;
  const person = await repository.getUserById(userId);
  const credits = person?.storeCredits ?? [];
  // Lapsed credit is left as it is: there is nothing in it to spend.
  if (!person || !credits.some((credit) => credit.storeId === storeId && storeCreditLeft(credit) > 0)) return 0;
  const at = new Date().toISOString();
  let left = owing;
  let spent = 0;
  const next = [...credits].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((credit) => {
    if (left <= 0 || credit.storeId !== storeId) return credit;
    const take = Math.min(storeCreditLeft(credit), left);
    if (take <= 0) return credit;
    left -= take;
    spent += take;
    return { ...credit, spentMinor: credit.spentMinor + take, spends: [...credit.spends, { ...spend, amountMinor: take, at }] };
  });
  if (spent > 0) await repository.updateUser({ ...person, storeCredits: next });
  return spent;
}

/**
 * Puts back credit spent on one request or order whose payment fell through.
 * Saves the person; returns what went back.
 */
export async function unspendStoreCredit(repository: Repo, userId: string, storeId: string, orderId: string): Promise<number> {
  const person = await repository.getUserById(userId);
  if (!person?.storeCredits?.length) return 0;
  let back = 0;
  const next = person.storeCredits.map((credit) => {
    if (credit.storeId !== storeId) return credit;
    const mine = credit.spends.filter((spend) => spend.orderId === orderId);
    if (mine.length === 0) return credit;
    const amount = mine.reduce((sum, spend) => sum + spend.amountMinor, 0);
    back += amount;
    return { ...credit, spentMinor: Math.max(0, credit.spentMinor - amount), spends: credit.spends.filter((spend) => spend.orderId !== orderId) };
  });
  if (back > 0) await repository.updateUser({ ...person, storeCredits: next });
  return back;
}

/* ── Pro, enforced ───────────────────────────────────────────────────────── */

/**
 * Why a Pro tool is shut for this shop, as an HTTP refusal, or null when it
 * is open. Checked by the server as well as hidden by the app: a locked box
 * is a request away from being opened otherwise.
 */
export async function proRefusal(
  repository: Repo, shopOwnerId: string, feature: ProFeatureId,
): Promise<{ status: number; jsonBody: { error: string; message: string } } | null> {
  const [owner, pricing] = await Promise.all([repository.getUserById(shopOwnerId), loadPricing(repository)]);
  if (!proLocked(feature, pricing.pro, owner?.pro ?? null)) return null;
  const title = PRO_FEATURES.find((entry) => entry.id === feature)?.title ?? 'This';
  return { status: 402, jsonBody: { error: 'pro_required', message: `${title} is part of Pro. Subscribe to Pro to unlock it.` } };
}

/* ── Prime, enforced ─────────────────────────────────────────────────────── */

/**
 * Whether the shop coach is open for this shop (shared/prime.ts). A shop
 * that passed a follower milestone before Prime existed, or whose count was
 * put right since, is caught up here, so the status never lags the count.
 */
export async function primeFor(repository: Repo, owner: User, now = Date.now()): Promise<PrimeStatus> {
  const profile = owner.sellerProfile;
  if (!profile) return primeStatus(null, 0, now);
  const followers = profile.followerCount ?? 0;
  // An operator's own shop has the coach as an exception; followers still count up underneath.
  if (isOperator(owner)) return primeForAdmin(followers);
  const next = primeAfter(profile.prime, followers, now);
  if (next.changed) {
    profile.prime = next.prime;
    await repository.updateUser(owner).catch(() => undefined);
  }
  return primeStatus(profile.prime, followers, now);
}

/** Why the shop coach is shut for this shop, as an HTTP refusal, or null when it is open. */
export async function primeRefusal(repository: Repo, owner: User) {
  const status = await primeFor(repository, owner);
  if (status.open) return null;
  return {
    status: 402,
    jsonBody: {
      error: 'prime_required',
      message: `The shop coach is free with followers. Every 20 followers unlocks it for 15 days, and 100 followers unlocks it forever.`,
    },
  };
}
