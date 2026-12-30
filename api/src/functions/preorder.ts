import { clip } from '../../../shared/clip.js';
import { randomUUID } from 'node:crypto';
import { AWAITING_LOT_ID, DIRECT_LOT_ID } from '../../../shared/fulfilment.js';
import { repriceBasket } from '../offers.js';
import { fillTierIndex } from '../../../shared/offers.js';
import { takeOffStoreCredit } from './placement.js';
import type { Listing, Order, WaitlistEntry, PreOrder, PreOrderFullRule, PreOrderShortRule } from '../../../shared/models.js';
import { isCancelledLike, isStopped } from '../../../shared/orders.js';
import { deliveredAtOf, dueBy } from '../../../shared/delivery-eta.js';
import { personRef, type PartyRef } from '../../../shared/parties.js';
import { orderMoney, rupees } from '../../../shared/payments.js';
import {
  DECISION_HOURS, FULL_RULES, WAITLIST_DECIDE_DAYS, waitlistDecideBy, waitlistPayBy, NEARLY_FRACTION, SHORT_RULES, cutoffProblem, fullRuleOf, isGoingAhead, preOrderView,
  shortRuleOf, thresholdProblem, releaseProblem, releaseWindow, etaStartOf, monthIso, type PreOrderState, type PreOrderView,
  inRound, payDaysProblem,
} from '../../../shared/preorder.js';
import { mapLimit } from '../data/lot-view.js';
import { StaleWriteError } from '../data/concurrency.js';
import type { getRepository } from '../data/index.js';
import { callOffOrder } from './call-off.js';
import { endOrder } from './order-finish.js';
import { logWarn } from '../log.js';
import { giveUpIfBuyerGone } from '../given-up.js';
import { capital, notify, shopLink, storeCrew } from './notify.js';
import { checkBehaviour } from '../behaviour-watch.js';
import { actorName, gistOf } from '../../../shared/notifications.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * A pre-order as a group rather than a progress bar.
 *
 * Buyers book a place by buying it, and the threshold is met by bookings.
 * Once it has filled, a seller with the waitlist on queues whoever comes next
 * and accepts or rejects each of them. Somebody accepted holds a place - and
 * counts as booked, so "7 of 5 booked" is a seller who said yes to two more -
 * while they buy it, and loses it if they do not in time.
 */

export { WAITLIST_DECIDE_DAYS, waitlistDecideBy };

/** How close to the cutoff the one last call goes out. */
export const LAST_CALL_HOURS = 24;

export type { PreOrderState, PreOrderView };

/** One person in a campaign, as the roster shows them. */
export interface PreOrderMember {
  /** Null when they chose to be counted rather than named. */
  ref: PartyRef | null;
  units: number;
  /** They have an order; false is accepted off the waitlist, not bought yet. */
  booked: boolean;
  /**
   * The money has actually arrived.
   *
   * Distinct from `booked` because an order is created unpaid - the buyer
   * chooses how to pay on the next screen - and a roster that says "Paid" next
   * to somebody who has not paid tells the other nineteen people something
   * false about how safe this campaign is.
   */
  paid: boolean;
  joinedAt: string;
}

/** Somebody waiting for a place, as the seller sees them to accept or reject. */
export interface WaitlistView {
  id: string;
  ref: PartyRef;
  units: number;
  joinedAt: string;
  /** Accepted and not bought yet: still counted on the waitlist until they buy. */
  acceptedAt: string | null;
  /** When an accepted place must be bought by. */
  dueAt: string | null;
  /** When the time to pay began, to show how much of it is gone. */
  payFrom: string | null;
  /** How many the buyer asked for: the seller can accept them for fewer, never more. */
  requestedUnits: number;
  /** What the seller last changed the spots from, or null when they never did. */
  unitsWas: number | null;
}

export interface PreOrderRoster {
  preOrder: PreOrderView;
  /**
   * Named members, oldest first. Whoever is reading is always in this list;
   * whoever runs the campaign sees everybody, because they ship to them.
   */
  people: PreOrderMember[];
  /** How many are in it but not named. */
  unlisted: number;
  /** The reader's own place in it, or null when they have none. */
  mine: {
    booked: number; units: number;
    /** Places they ordered that the seller has not been paid for yet: not booked until then. */
    awaitingPayment: number;
    /** Accepted off the waitlist and not bought yet. */
    accepted: boolean;
    /** Their place in the waitlist, from 1, or null when they are not waiting. */
    waitlisted: number | null;
    /** How many spots they were accepted for and have not bought yet. */
    acceptedUnits: number;
    /** How many they asked for when they joined the waitlist. */
    requestedUnits: number;
    /** Spots they are waiting for now - fewer than asked when the seller changed it. */
    waitingUnits: number;
    /** What the seller changed their spots from, or null when unchanged. */
    unitsWas: number | null;
    /** When an accepted place must be bought by. */
    dueAt: string | null;
    /** When their time to pay began. */
    payFrom: string | null;
  } | null;
  /** Everybody accepted and not bought, then everybody waiting - only for whoever runs the campaign. */
  waitlist: WaitlistView[] | null;
  /** For whoever runs it: who is in, what calling it off would refund, and payments to check. */
  seller: SellerSide | null;
}

/** One buyer in a campaign, as its seller lists, exports and messages them. */
export interface PreOrderBuyer {
  buyerId: string;
  ref: PartyRef;
  orderId: string;
  units: number;
  /** paid: money in; claimed: the buyer says they paid and the seller has not checked; unpaid: nothing yet. */
  payment: 'paid' | 'deposit' | 'claimed' | 'unpaid' | 'refund_due';
  paidMinor: number;
  totalMinor: number;
  placedAt: string;
}

export interface SellerSide {
  buyers: PreOrderBuyer[];
  /** What calling it off now would put on the Refunds list, and to how many. */
  refundMinor: number;
  refundBuyers: number;
  /** Spots whose buyers say they paid, waiting on the seller to confirm. */
  claimedUnits: number;
}

/** Accepted off the waitlist and not paid for yet: holds a place. */
export const holdsPlace = (entry: WaitlistEntry): boolean =>
  Boolean(entry.admittedAt) && !entry.orderId && !entry.rejectedAt;

/** Queued behind a full campaign, for the seller to accept or reject. */
export const isWaiting = (entry: WaitlistEntry): boolean =>
  !entry.admittedAt && !entry.orderId && !entry.rejectedAt;

/** How many spots somebody asked for: the most the seller can accept them for. */
export const askedUnits = (entry: Pick<WaitlistEntry, 'units' | 'requestedUnits'>): number =>
  Math.max(entry.units, entry.requestedUnits ?? 0);

/** "1 spot", "2 spots". */
const spotsWord = (units: number): string => `${units} spot${units === 1 ? '' : 's'}`;

/** A day as people in India read it: "17 Jun 2027". */
const dayOf = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

/** Orders a buyer can still swap for a refund after a release slip: not shipped yet. */
export const SLIP_REFUNDABLE: ReadonlySet<Order['status']> = new Set(['pending_payment', 'confirmed', 'in_fulfilment']);

/**
 * Whether this order can still be swapped for a refund after the release
 * slipped: not on its way, and not yet packed into a real lot. "Direct" and
 * "awaiting a lot" are placeholders, not lots.
 */
export function slipRefundOpen(order: Pick<Order, 'status' | 'lotId'>): boolean {
  if (!SLIP_REFUNDABLE.has(order.status)) return false;
  return !order.lotId || order.lotId === DIRECT_LOT_ID || order.lotId === AWAITING_LOT_ID;
}

/** Why this waitlist payment window cannot be saved, or null. */
export function waitlistPayProblem(hours: unknown): string | null {
  if (hours === undefined || hours === null) return null;
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours > 24 * 14) {
    return 'Accepted waitlist buyers can be given up to 14 days after bookings close to pay.';
  }
  return null;
}

/** Order statuses a closing campaign can still call off: nothing has shipped. */
const CALLABLE: ReadonlySet<Order['status']> = new Set(['pending_payment', 'confirmed', 'in_fulfilment']);

/**
 * Orders that book a place: placed, not called off, and with money received -
 * paid in full or an advance the seller has. A checkout, a booking the seller
 * has not been paid for, or a payment the buyer says they sent and the seller
 * has not confirmed, does not hold a place.
 */
export const booking = (order: Order): boolean =>
  order.placedAt !== null && !isStopped(order.status) && orderMoney(order).paidMinor > 0;

/** Placed and not called off, but no money received yet: waiting on payment. */
const unpaidBooking = (order: Order): boolean =>
  order.placedAt !== null && !isStopped(order.status) && orderMoney(order).paidMinor === 0;
/** How many spots are ordered and waiting on payment. */
export const awaitingUnits = (orders: readonly Order[]): number =>
  orders.filter(unpaidBooking).reduce((total, order) => total + order.quantity, 0);
// Stopped, not just cancelled: a paid order called off waits on the seller to
// return the money ('payment_reversal_pending'), and it no longer holds a spot.

/**
 * Money arrived on some orders: bring their pre-orders up to date, so the count,
 * the "it filled" notices and the accepted places move now rather than on the
 * next read. Never fails the payment that called it.
 */
/**
 * The waitlist and orders of the campaign's current run. A reopened campaign
 * counts, closes and refunds only what came after it opened; earlier runs'
 * orders go on as they were.
 */
export async function roundRows(repository: Repo, listing: Pick<Listing, 'id' | 'preOrder'>): Promise<{ entries: WaitlistEntry[]; orders: Order[] }> {
  const [entries, orders] = await Promise.all([repository.listWaitlist(listing.id), repository.listOrdersForListing(listing.id)]);
  return {
    entries: entries.filter((entry) => inRound(listing.preOrder, entry.createdAt)),
    // An order belongs to the run it was placed in: a checkout started before
    // a reopen and placed after it is a booking in the new run.
    orders: orders.filter((order) => inRound(listing.preOrder, order.placedAt ?? order.createdAt)),
  };
}

export async function preOrderMoneyMoved(repository: Repo, orders: readonly Pick<Order, 'listingId'>[]): Promise<void> {
  for (const listingId of new Set(orders.map((order) => order.listingId))) {
    try {
      const listing = await repository.getListing(listingId);
      if (listing?.preOrder) await reconcilePreOrder(repository, listing);
    } catch {
      // The next read settles it.
    }
  }
}

function counts(entries: readonly WaitlistEntry[], orders: readonly Order[]) {
  const live = entries.filter(holdsPlace);
  const waiting = entries.filter(isWaiting).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // Accepted off the waitlist and not bought yet: still on the waitlist as far
  // as the numbers go. A place is booked when it is bought, not when it is offered.
  const acceptedCount = live.reduce((total, entry) => total + entry.units, 0);
  const waitlistCount = waiting.reduce((total, entry) => total + entry.units, 0) + acceptedCount;
  // Orders are the truth about what has been bought; the denormalised counter
  // on the listing is a cache of it. A checkout nobody finished is not a
  // booking, and somebody who pulled out is not still holding a place.
  const filledCount = orders.filter(booking).reduce((total, order) => total + order.quantity, 0);
  // Ordered and waiting on payment: not booked, but holding places meanwhile.
  const awaitingCount = awaitingUnits(orders);
  return { live, waiting, acceptedCount, waitlistCount, filledCount, awaitingCount, committed: filledCount };
}

/** A moment as people in India read it: "5 Dec, 3:53 am". Notices never say UTC. */
export const when = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

/** How long before an accepted place's payment deadline the one reminder goes out. */
const PAY_REMINDER_HOURS = 6;

const hoursFrom = (now: Date, hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString();
const later = (a: string | null | undefined, b: string): string => (a && Date.parse(a) > Date.parse(b) ? a : b);

/** Who a campaign's notices name, worked out once per reconcile. */
async function namesFor(repository: Repo, listing: Listing) {
  const seller = await repository.getUserById(listing.sellerId);
  const shopName = seller?.sellerProfile?.storefrontName ?? seller?.displayName ?? null;
  return {
    shopName,
    // Named in every notice: somebody in three pre-orders needs to know whose.
    shop: shopName ? actorName(shopName, seller?.sellerProfile?.username) : 'The shop',
    crew: seller?.sellerProfile ? storeCrew(seller, 'lots') : [listing.sellerId],
    item: gistOf(listing.title, 'the pre-order', 40),
    link: `/listing/${listing.id}`,
  };
}

type Names = Awaited<ReturnType<typeof namesFor>>;

/**
 * One reconcile's working state: the campaign as it is becoming, and the rows
 * it is read from. Steps below change it in place and the caller saves once.
 */
interface Working {
  repository: Repo;
  listing: Listing;
  next: PreOrder;
  entries: WaitlistEntry[];
  orders: Order[];
  names: Names;
  now: Date;
  iso: string;
  actorId?: string;
  /** The listing's expiry, pushed out when somebody is given time past it to book. */
  expiresAt: string | null;
  /** What to tell people once the campaign is saved: a run that loses the race for it says nothing. */
  after: (() => Promise<unknown>)[];
  /** This run took the campaign to close it (see `claimClosing`), so its save must land. */
  claimed?: boolean;
}

/** Said once the campaign is saved. Who hears it is settled now, before anything moves them out of it. */
function tell(work: Working, ...[to, notice, options]: Parameters<typeof notify> extends [unknown, ...infer Rest] ? Rest : never): void {
  work.after.push(() => notify(work.repository, to, notice, options));
}

/** How long one run has a closing campaign to itself. Past it, that run died and the next one finishes the job. */
const CLOSING_LEASE_MS = 60_000;

const beingClosed = (preOrder: PreOrder, now: number) =>
  !preOrder.closedAt && Boolean(preOrder.closing && Date.parse(preOrder.closing.until) > now);

/**
 * Takes the campaign before calling its bookings off. Closing touches every
 * order in it, and several people can have the page open as the date passes:
 * one of them does it, once, and the rest are shown the campaign meanwhile.
 */
async function claimClosing(work: Working, terms: Omit<NonNullable<PreOrder['closing']>, 'by' | 'until'>): Promise<NonNullable<PreOrder['closing']>> {
  const current = work.listing.preOrder!;
  if (beingClosed(current, Date.now())) throw new StaleWriteError('That pre-order is being closed right now.');
  // One that was cut short is finished as it was begun: the same words, the same count, the same name.
  const closing = {
    ...(current.closing?.how ? current.closing : { ...terms, by: randomUUID() }),
    until: new Date(Date.now() + CLOSING_LEASE_MS + work.orders.length * 500).toISOString(),
  };
  work.listing = await work.repository.updateListing({ ...work.listing, preOrder: { ...current, closing } });
  work.claimed = true;
  work.next.closing = null;
  return closing;
}

const audienceOf = (work: Working) => {
  const { live, waiting } = counts(work.entries, work.orders);
  return [
    ...live.map((entry) => entry.userId),
    ...waiting.map((entry) => entry.userId),
    // Everybody with an order hears about it, paid for yet or not.
    ...work.orders.filter((order) => booking(order) || unpaidBooking(order)).map((order) => order.buyerId),
  ];
};

/** A booking deadline past the listing's own expiry would be a deadline nobody can meet. */
function keepOpenUntil(work: Working, dueAt: string) {
  if (work.expiresAt) work.expiresAt = later(work.expiresAt, dueAt);
}

/** When an accepted place's time to pay began: older entries began when accepted. */
export function payFromOf(entry: WaitlistEntry): string | null {
  return entry.payFrom ?? entry.admittedAt ?? null;
}

/**
 * Change one place on the waitlist, if it is still as this reconcile read it.
 *
 * False when it is not: they left, or somebody else decided about them at the
 * same moment. What was decided first stands - somebody who has left is never
 * put back by an acceptance that crossed with it - and `entries` is brought
 * in line, so whoever asked can say so and tell nobody anything untrue.
 */
async function changeEntry(repository: Repo, entries: WaitlistEntry[], entry: WaitlistEntry, fields: Partial<WaitlistEntry>): Promise<boolean> {
  let mine = false;
  const { createdAt, updatedAt } = entry;
  const saved = await repository.mutateWaitlistEntry(entry.id, entry.listingId, (current) => {
    // `createdAt` too: leaving and joining again is a new place at the back.
    mine = current.createdAt === createdAt && current.updatedAt === updatedAt;
    return mine ? { ...current, ...fields } : null;
  });
  if (saved) Object.assign(entry, saved);
  else if (entries.includes(entry)) entries.splice(entries.indexOf(entry), 1);
  return Boolean(saved) && mine;
}

/**
 * Accept somebody off the waitlist: they hold a place until `payBy`, and are
 * told to pay before then. If they do not, the place goes back by itself (see
 * `minderWaitlist`); the seller can also reject them sooner.
 */
async function admit(work: Working, entry: WaitlistEntry, payUntil?: string, units?: number): Promise<boolean> {
  const payBy = payUntil ?? waitlistPayBy(work.next, work.now);
  const done = await changeEntry(work.repository, work.entries, entry, {
    ...(units !== undefined && units !== entry.units
      ? { requestedUnits: askedUnits(entry), unitsWas: entry.units, units, changedAt: work.iso }
      : {}),
    admittedAt: work.iso, payBy, payFrom: work.iso, remindedAt: null, updatedAt: work.iso,
  });
  if (!done) return false;
  // The listing stays up for them until they have had their time to pay.
  keepOpenUntil(work, payBy);
  const spots = entry.units === 1 ? 'Your spot is' : `Your ${entry.units} spots are`;
  const fewer = entry.units < askedUnits(entry) ? ` You asked for ${askedUnits(entry)}; ${work.names.shop} accepted ${entry.units}.` : '';
  await notify(work.repository, [entry.userId], {
    kind: 'preorder_offer',
    title: `Pay by ${when(payBy)}: ${work.names.shop} accepted you for ${work.names.item}`,
    body: `${spots} held for you until ${when(payBy)}.${fewer} Pay before then - if you do not, ${entry.units === 1 ? 'it goes' : 'they go'} to the next buyer on the waitlist.`,
    link: work.names.link,
  });
  return true;
}

/** Turn somebody on the waitlist away - or an accepted buyer who has not paid. */
async function reject(work: Working, entry: WaitlistEntry, why: 'seller' | 'auto' | 'lapsed' = 'seller'): Promise<boolean> {
  const done = await changeEntry(work.repository, work.entries, entry, { rejectedAt: work.iso, rejectedWhy: why, updatedAt: work.iso });
  if (!done) return false;
  await notify(work.repository, [entry.userId], {
    kind: 'preorder_changed',
    title: why === 'lapsed'
      ? `Your held spot for ${work.names.item} has gone to the next buyer`
      : `${work.names.shop} could not take you for ${work.names.item}`,
    body: why === 'lapsed'
      ? `It was held until ${when(entry.payBy ?? work.iso)} and was not paid for, so it was released. Nothing was charged.`
      : why === 'auto'
        ? 'Bookings closed and your spot was not paid for or confirmed in time, so you were let go from the waitlist. Nothing was charged.'
        : 'The spots are all taken this round, so you were let go from the waitlist. Nothing was charged.',
    link: work.names.link,
  });
  return true;
}

/**
 * Accepted places whose time to pay ran out go back: the buyer is told, the
 * seller is told who is next in line. Then one reminder to anybody accepted
 * whose deadline is close, and a word to everybody waiting who moved up.
 */
async function minderWaitlist(work: Working): Promise<void> {
  const { names, repository } = work;
  // A place accepted before every acceptance carried a deadline still needs
  // one: the buyer is shown a clock, and the place must go back if it is not
  // paid. It runs from now, so nobody loses a place they were never timed on.
  for (const entry of counts(work.entries, work.orders).live) {
    if (entry.payBy) continue;
    const payBy = waitlistPayBy(work.next, work.now);
    if (await changeEntry(repository, work.entries, entry, { payBy, payFrom: work.iso, updatedAt: work.iso })) keepOpenUntil(work, payBy);
  }
  const lapsed: WaitlistEntry[] = [];
  for (const entry of counts(work.entries, work.orders).live) {
    if (entry.payBy && Date.parse(entry.payBy) <= work.now.getTime() && await reject(work, entry, 'lapsed')) lapsed.push(entry);
  }
  // Each lapse counts towards that buyer's warning signs.
  for (const userId of new Set(lapsed.map((entry) => entry.userId))) await checkBehaviour(repository, userId, Date.now(), 'waitlist_no_shows');
  if (lapsed.length > 0) {
    const units = lapsed.reduce((total, entry) => total + entry.units, 0);
    const next = counts(work.entries, work.orders).waiting[0];
    await notify(repository, names.crew, {
      kind: 'preorder_waitlist',
      title: `${units} accepted spot${units === 1 ? '' : 's'} for ${names.item} ${units === 1 ? 'was' : 'were'} not paid in time`,
      body: next
        ? `Released automatically. ${counts(work.entries, work.orders).waiting.length} still waiting - accept the next under Orders.`
        : 'Released automatically. Nobody else is waiting.',
      link: '/shop?tab=payments',
    }, { linkFor: shopLink(work.listing.sellerId, '?tab=payments') });
  }

  for (const entry of counts(work.entries, work.orders).live) {
    if (!entry.payBy || entry.remindedAt) continue;
    const left = Date.parse(entry.payBy) - work.now.getTime();
    if (left <= 0 || left > PAY_REMINDER_HOURS * 3_600_000) continue;
    if (!(await changeEntry(repository, work.entries, entry, { remindedAt: work.iso, updatedAt: work.iso }))) continue;
    await notify(repository, [entry.userId], {
      kind: 'preorder_offer',
      title: `Reminder: pay for ${names.item} by ${when(entry.payBy)}`,
      body: `${names.shop} is holding ${entry.units === 1 ? 'your spot' : `your ${entry.units} spots`} until then. After that ${entry.units === 1 ? 'it goes' : 'they go'} to the next buyer.`,
      link: names.link,
    });
  }

  // Moving up the line is news; standing still is not.
  const waiting = counts(work.entries, work.orders).waiting;
  for (const [index, entry] of waiting.entries()) {
    const position = index + 1;
    const told = entry.toldPosition;
    if (told === position) continue;
    // Not stamped: their place in line is only what they were last told, never a decision about them.
    if (!(await changeEntry(repository, work.entries, entry, { toldPosition: position }))) continue;
    if (told !== undefined && told !== null && position < told) {
      await notify(repository, [entry.userId], {
        kind: 'preorder_changed',
        title: position === 1 ? `You're next in line for ${names.item}` : `You moved up to #${position} for ${names.item}`,
        body: `${names.shop} accepts the waitlist in order. Nothing is charged until you are accepted and pay.`,
        link: names.link,
      });
    }
  }
}

/** It goes ahead below the threshold, because the seller said so - in advance, or when asked. */
async function goAheadShort(work: Working): Promise<void> {
  const { next, names } = work;
  const { committed } = counts(work.entries, work.orders);
  next.proceededShortAt = work.iso;
  next.decisionDueAt = null;
  next.filledAt = next.filledAt ?? work.iso;
  tell(work, audienceOf(work), {
    kind: 'preorder_filled',
    title: `${names.item} at ${names.shop} is going ahead`,
    body: `${names.shop} is going ahead with the ${committed} booked, short of ${next.fillThreshold}.`,
    link: names.link,
  }, { except: work.actorId });
}

/**
 * It is over without going ahead: every booking that has not shipped is called
 * off - refunded through the seller's Refunds list where money was paid - and
 * everybody in it is told, with what happens to their money.
 */
async function closeCampaign(work: Working, how: 'short' | 'called_off' | 'undecided' | 'emptied', why = ''): Promise<void> {
  const resumed = Boolean(work.listing.preOrder!.closing?.how);
  const { names, next, repository } = work;
  const closing = await claimClosing(work, { how, why, actorId: work.actorId ?? null, ...countedNow(work) });
  // Booked while this was being decided: called off with the rest.
  work.orders = (await roundRows(repository, work.listing)).orders;
  const actorId = closing.actorId ?? undefined;
  const filledCount = closing.filledCount ?? 0;
  const committed = closing.committed ?? 0;
  next.closedAt = work.iso;
  // The count at the moment it closed stays the record: the call-offs below
  // stop every order, and a closed campaign should still say how far it got.
  next.filledCount = filledCount;
  next.decisionDueAt = null;

  const reason = how === 'called_off'
    ? `${names.shop} called off the pre-order for ${names.item}.${why ? ` Reason: ${why}` : ''}`
    : `The pre-order for ${names.item} closed ${Math.max(0, next.fillThreshold - committed)} short.`;
  // Ones an earlier run called off before it was cut short are part of this closing too.
  const stoppedHere = (order: Order) => order.cancelReason === reason && isStopped(order.status);
  const audience = [...audienceOf(work), ...work.orders.filter(stoppedHere).map((order) => order.buyerId)];
  const by = how === 'called_off' ? 'seller' : 'the pre-order closing';
  const actor = actorId ?? work.listing.sellerId;
  const callOff = async (read: Order, index: number): Promise<void> => {
    // A buyer paying, or the seller answering a payment, at this very moment
    // wins; the booking is then called off as they left it.
    for (let attempt = 1, order: Order | null = read; order; attempt += 1) {
      // A checkout never placed is not a booking; the guard keeps it from becoming one.
      if (order.placedAt === null || !CALLABLE.has(order.status)) return;
      const at = new Date().toISOString();
      // Store credit spent on it goes back as credit, with the time it was held; the rest is a refund.
      await takeOffStoreCredit(repository, order, actor, at);
      let owed = callOffOrder(order, reason, actor, by);
      if (owed > 0 && await giveUpIfBuyerGone(repository, order)) owed = 0;
      try {
        await endOrder(repository, order, {
          // Nothing of the round is on sale any more, and what each buyer's basket costs is settled once, below.
          at, actorId: actor, restock: null, keptCredit: false,
          notices: owed <= 0 ? [] : [{
            to: [order.buyerId],
            draft: {
              kind: 'payment_reversal_pending',
              title: `${names.shop} is returning ${rupees(owed)} for ${names.item}`,
              body: reason,
              link: `/order/${order.id}`,
            },
          }],
        });
        work.orders[index] = order;
        return;
      } catch (err) {
        if (!(err instanceof StaleWriteError) || attempt >= SAVE_TRIES) throw err;
        order = await repository.getOrder(read.id);
      }
    }
  };
  // One that cannot be called off this moment does not keep the rest waiting; the clock comes back for it.
  const failed: unknown[] = [];
  await mapLimit([...work.orders.entries()], 4, ([index, order]) => callOff(order, index).catch((err: unknown) => { failed.push(err); }));
  if (failed.length > 0) throw failed[0];

  // Whatever those bookings were earning the same buyers elsewhere is gone too.
  await mapLimit([...new Set(work.orders.map((order) => order.buyerId))], 4, (buyerId) =>
    repriceBasket(repository, work.listing.sellerId, buyerId, 'cancelled')
      .catch((err: unknown) => logWarn('A basket was not priced again after a pre-order closed', err)));

  const stopped = work.orders.filter(stoppedHere);
  const owing = stopped.filter((order) => order.reversal);
  const refunds = owing.length;
  const refundTotal = owing.reduce((sum, order) => sum + order.reversal!.amountMinor, 0);
  const unchecked = stopped.filter((order) => !order.reversal && order.paymentClaim && !order.paymentClaim.decision).length;
  const short = Math.max(0, next.fillThreshold - committed);
  const title = how === 'called_off'
    ? `${names.item} at ${names.shop} was called off`
    : how === 'emptied' ? `The pre-order for ${names.item} at ${names.shop} has closed`
    : `${names.item} at ${names.shop} closed ${short} short`;
  // Told before the campaign is saved as closed, which nobody else can do
  // meanwhile: cut short in between, the clock comes back and tells the rest.
  await notify(repository, audience, {
    kind: 'preorder_closed',
    title,
    body:
      filledCount > 0
        ? `${names.shop} placed no order. Every booking is refunded in full.${how === 'called_off' && why ? ` Reason: ${why}` : ''}`
        : `${names.shop} placed no order. Nothing was charged.`,
    link: names.link,
  }, { except: actorId, key: `closed:${closing.by}`, once: resumed });
  await notify(repository, names.crew, {
    kind: 'preorder_closed',
    title: how === 'called_off'
      ? `Your pre-order was called off`
      : how === 'emptied' ? 'Your pre-order closed: nobody is left in it'
      : `Your pre-order closed ${short} short${how === 'undecided' ? ' (no decision in time)' : ''}`,
    body: how === 'emptied' ? `${names.item}: every booking was cancelled after bookings closed, so there is nothing to order. Any refunds still to send are on your Refunds list.` : [
      refunds > 0 ? `${names.item}: refund ${rupees(refundTotal)} to ${refunds} buyer${refunds === 1 ? '' : 's'} - it is on your Refunds list.` : `${names.item}: nothing confirmed was charged.`,
      unchecked > 0 ? `${unchecked} buyer${unchecked === 1 ? ' says they' : 's say they'} paid and you have not checked yet - open Orders and answer "Did this payment arrive?". If it did, it goes straight onto your Refunds list.` : '',
    ].filter(Boolean).join(' '),
    link: names.link,
    // Cancelling the last booking is not the same as knowing it closed the pre-order.
  }, { except: how === 'emptied' ? undefined : actorId, key: `closed_shop:${closing.by}`, once: resumed });
}

const countedNow = (work: Working) => {
  const { filledCount, committed } = counts(work.entries, work.orders);
  return { filledCount, committed };
};

/** Short at the cutoff: do what the seller chose. */
async function whenShort(work: Working): Promise<void> {
  const { committed } = counts(work.entries, work.orders);
  const rule = shortRuleOf(work.next);
  if (rule === 'cancel' || committed === 0) {
    await closeCampaign(work, 'short');
    return;
  }
  if (rule === 'proceed') {
    await goAheadShort(work);
    return;
  }
  // Ask. Paused, and the seller has a few days to say; silence cancels it,
  // because a campaign nobody is running should not hold anybody's money.
  work.next.decisionDueAt = hoursFrom(work.now, DECISION_HOURS);
  const { names } = work;
  tell(work, names.crew, {
    kind: 'preorder_decide',
    title: `Your pre-order is ${work.next.fillThreshold - committed} short: go ahead?`,
    body: `${names.item}: ${committed} of ${work.next.fillThreshold} booked. Go ahead, extend or cancel within ${DECISION_HOURS / 24} days, or it cancels and refunds.`,
    link: names.link,
  });
  tell(work, audienceOf(work), {
    kind: 'preorder_changed',
    title: `${names.item} at ${names.shop} came up short`,
    body: `${committed} of ${work.next.fillThreshold}. ${names.shop} is deciding whether to go ahead; nothing more is charged meanwhile.`,
    link: names.link,
  });
}

/**
 * Bring a campaign's stored state up to date, telling whoever is in it.
 *
 * Called after anything that can move the number, on the reads that display
 * it, and by the pre-order clock (closeDuePreOrders) for a cutoff or deadline
 * that passed with nobody looking - otherwise the feed keeps advertising a
 * campaign that is over, and the people in it are never told or refunded.
 *
 * Every notice goes out at most once, guarded by a timestamp on the listing
 * rather than by remembering whether we sent it. Sending "two more to go" every
 * time somebody opens the page is how a helpful nudge becomes a reason to turn
 * notifications off.
 */
export async function reconcilePreOrder(
  repository: Repo,
  listing: Listing,
  options: { actorId?: string; now?: Date } = {},
): Promise<{ listing: Listing; entries: WaitlistEntry[]; orders: Order[] }> {
  let current = listing;
  for (let attempt = 1; attempt <= SAVE_TRIES; attempt += 1) {
    try {
      return await reconcileOnce(repository, current, options);
    } catch (err) {
      if (!(err instanceof StaleWriteError)) throw err;
      // Somebody else brought it up to date at the same moment. Theirs stands,
      // and this looks again at what, if anything, is left to do.
      current = (await repository.getListing(listing.id)) ?? current;
    }
  }
  return { listing: current, ...await roundRows(repository, current) };
}

/** How often work that lost a race is done again on top of what won. */
const SAVE_TRIES = 8;

async function reconcileOnce(
  repository: Repo,
  listing: Listing,
  options: { actorId?: string; now?: Date },
): Promise<{ listing: Listing; entries: WaitlistEntry[]; orders: Order[] }> {
  const { entries, orders } = await roundRows(repository, listing);

  const preOrder = listing.preOrder;
  if (!preOrder) return { listing, entries, orders };

  const now = options.now ?? new Date();
  // Another page is closing it this moment: show it as it is, and leave it to them.
  if (beingClosed(preOrder, Date.now())) return { listing, entries, orders };
  // Whoever was closing it was cut short: some of its bookings are called off, so the rest have to be.
  const unfinished = preOrder.closedAt ? null : preOrder.closing;
  const work: Working = {
    after: [],
    repository, listing, entries, orders, now,
    next: { ...preOrder },
    names: await namesFor(repository, listing),
    iso: now.toISOString(),
    actorId: options.actorId,
    expiresAt: listing.expiresAt ?? null,
  };
  const { next, names } = work;
  const settled = () => Boolean(next.closedAt);

  if (unfinished?.how) {
    await closeCampaign(work, unfinished.how, unfinished.why);
    return save(work, preOrder);
  }
  if (unfinished) next.closing = null;

  // Accepted, and now paid for: the place has become the order.
  // Accepted for several and bought some: the rest stay held for them.
  for (const entry of counts(entries, orders).live) {
    const counted = new Set(entry.paidOrderIds ?? []);
    const bought = orders.filter((order) => order.buyerId === entry.userId && booking(order) && !counted.has(order.id)
      && (!entry.admittedAt || order.createdAt >= entry.admittedAt));
    if (bought.length === 0) continue;
    const got = bought.reduce((total, order) => total + order.quantity, 0);
    await changeEntry(repository, entries, entry, {
      paidOrderIds: [...counted, ...bought.map((order) => order.id)],
      ...(got >= entry.units ? { orderId: bought[0]!.id } : { units: entry.units - got }),
      updatedAt: work.iso,
    });
  }
  if (!settled()) await minderWaitlist(work);

  // Bookings have closed and people are still on the waitlist: the seller has
  // WAITLIST_DECIDE_DAYS to accept or reject them, told once when the window
  // opens. When it ends, whoever is still waiting - or was accepted and has
  // not paid - is cleared, so the pre-order can move on.
  const stillWaiting = [...counts(entries, orders).waiting, ...counts(entries, orders).live];
  const decideBy = waitlistDecideBy(next);
  if (stillWaiting.length > 0 && !settled() && Date.parse(next.cutoffAt) <= now.getTime()) {
    if (Date.parse(decideBy) <= now.getTime()) {
      let cleared = 0;
      for (const entry of stillWaiting) if (await reject(work, entry, 'auto')) cleared += 1;
      if (cleared > 0) await notify(repository, names.crew, {
        kind: 'preorder_waitlist',
        title: `${cleared} waitlist request${cleared === 1 ? '' : 's'} for ${names.item} cleared`,
        body: `${WAITLIST_DECIDE_DAYS} days after bookings closed, everyone still waiting or accepted and not paid was rejected automatically.`,
        link: '/shop?tab=payments',
      }, { linkFor: shopLink(listing.sellerId, '?tab=payments') });
    } else if (!next.waitlistNoticeAt) {
      next.waitlistNoticeAt = work.iso;
      tell(work, names.crew, {
        kind: 'preorder_waitlist',
        title: `Bookings closed: ${stillWaiting.length} on the waitlist for ${names.item}`,
        body: `Accept or reject them by ${when(decideBy)} under Orders. Anyone still waiting, or accepted and not paid, is then rejected automatically.`,
        link: '/shop?tab=payments',
      }, { linkFor: shopLink(listing.sellerId, '?tab=payments') });
    }
  }

  const { committed } = counts(entries, orders);

  // Going ahead is final: everybody in it was told, and their spots are paid
  // for. A spot the shop frees afterwards is only that spot, open to the next
  // buyer - it never pauses or cancels everybody else's. Only one with nobody
  // left in it at all starts filling afresh while bookings are open, and once
  // they are not is over, if those who paid for a spot have all been cancelled.
  // One the shop took ahead before anybody booked is still its to extend.
  if (isGoingAhead(next)) {
    next.decisionDueAt = null;
    const { live, waiting, awaitingCount } = counts(entries, orders);
    const empty = committed === 0 && awaitingCount === 0 && live.length === 0 && waiting.length === 0;
    if (empty && Date.parse(next.cutoffAt) > now.getTime()) {
      next.filledAt = null;
      next.proceededShortAt = null;
      next.fillRepricedAt = null;
    } else if (empty && !settled() && orders.some((order) => order.placedAt !== null && isStopped(order.status) && (order.payments ?? []).length > 0)) {
      await closeCampaign(work, 'emptied');
    }
  }

  // Nearly there. The one moment the app asks everybody for something, so it
  // has to be worth the interruption: it names the gap, not the deadline.
  const nearlyAt = Math.ceil(next.fillThreshold * NEARLY_FRACTION);
  if (
    !next.nearlyNotifiedAt && !next.filledAt && !settled() && !next.decisionDueAt &&
    committed >= nearlyAt && committed < next.fillThreshold
  ) {
    next.nearlyNotifiedAt = work.iso;
    tell(work, audienceOf(work), {
      kind: 'preorder_nearly',
      title: `${next.fillThreshold - committed} more and ${names.item} at ${names.shop} goes ahead`,
      body: `${committed} of ${next.fillThreshold} booked at ${names.shop}. Share it and they place the order.`,
      link: names.link,
    });
  }

  // Last call: one day left and still short. Said once, to the people in it
  // and the people who saved it - the ones who already said they cared.
  const cutoff = Date.parse(next.cutoffAt);
  if (
    !next.lastCallAt && !next.filledAt && !next.proceededShortAt && !settled() && !next.decisionDueAt &&
    committed < next.fillThreshold && cutoff > now.getTime() && cutoff - now.getTime() <= LAST_CALL_HOURS * 3_600_000
  ) {
    next.lastCallAt = work.iso;
    const savers = (await repository.listLikesForListings([listing.id])).map((like) => like.userId);
    tell(work, [...new Set([...audienceOf(work), ...savers])].filter((id) => id !== listing.sellerId), {
      kind: 'preorder_last_call',
      title: `Last day: ${names.item} at ${names.shop} needs ${next.fillThreshold - committed} more`,
      body: `${committed} of ${next.fillThreshold} booked, and bookings close ${when(new Date(cutoff).toISOString())}.`,
      link: names.link,
    });
  }

  // It filled. Everyone in it is told it is happening.
  if (!next.filledAt && !settled() && committed >= next.fillThreshold) {
    next.filledAt = work.iso;
    next.decisionDueAt = null;
    tell(work, audienceOf(work), {
      kind: 'preorder_filled',
      title: `${names.item} at ${names.shop} is going ahead`,
      body: `${committed} of ${next.fillThreshold} booked. ${names.shop} places the order now.`,
      link: names.link,
    });
    // The shop is the one with something to do now.
    tell(work, names.crew, {
      kind: 'preorder_filled',
      title: `Your pre-order filled`,
      body: `${names.item}: ${committed} of ${next.fillThreshold} booked. Place the order with your supplier.`,
      link: names.link,
    }, { except: options.actorId });
  }

  // The cutoff passed and it did not make it: whatever the seller chose.
  if (!settled() && !next.filledAt && !next.proceededShortAt && !next.decisionDueAt && cutoff <= now.getTime()) {
    await whenShort(work);
  }

  // Asked, and no answer in time.
  if (!settled() && next.decisionDueAt && Date.parse(next.decisionDueAt) <= now.getTime()) {
    await closeCampaign(work, 'undecided');
  }

  return save(work, preOrder);
}

/** The most campaigns one tick of the clock settles; the rest wait for the next. */
const CLOCK_BATCH = 25;

/**
 * The pre-order clock: settle every campaign whose deadline has passed.
 *
 * Asks only for the due ones, so a tick with nothing due is one small query
 * however many campaigns are running. One that fails is left for the next
 * tick rather than holding up the others. Returns how many were settled.
 */
export async function closeDuePreOrders(repository: Repo, now = new Date()): Promise<number> {
  const due = await repository.listPreOrdersDue(now.toISOString(), CLOCK_BATCH);
  let settled = 0;
  for (const listing of due) {
    try {
      await reconcilePreOrder(repository, listing, { now });
      settled += 1;
    } catch {
      // Still due; the next tick tries again.
    }
  }
  return settled;
}

let lastTick = 0;

/**
 * The clock, run on a read rather than a timer - the same arrangement as held
 * pushes (see sendHeldPushesSoon), for a host without timer triggers. At most
 * once a minute per instance, and never waited on by the read that called it.
 */
export function closeDuePreOrdersSoon(repository: Repo, now = Date.now()): void {
  if (now - lastTick < 60_000) return;
  lastTick = now;
  void closeDuePreOrders(repository, new Date(now)).catch(() => undefined);
}

/**
 * The write itself. A run that has just called every booking off has to say
 * so on the campaign, whatever else was written on the listing meanwhile, so
 * it puts what it changed on top of that; any other run gives way.
 */
async function write(work: Working, was: PreOrder, next: PreOrder): Promise<Listing> {
  const expiry = work.expiresAt ? { expiresAt: work.expiresAt } : {};
  let onto = work.listing;
  let preOrder = next;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work.repository.updateListing({ ...onto, preOrder, ...expiry });
    } catch (err) {
      if (!work.claimed || !(err instanceof StaleWriteError) || attempt >= SAVE_TRIES) throw err;
      const latest = await work.repository.getListing(work.listing.id);
      if (!latest?.preOrder) throw err;
      const mine = Object.fromEntries(Object.entries(next).filter(([key, value]) => (value ?? null) !== (was[key as keyof PreOrder] ?? null)));
      onto = latest;
      preOrder = { ...latest.preOrder, ...mine, closing: null };
    }
  }
}

/** Write the campaign back when anything about it moved. */
async function save(work: Working, was: PreOrder): Promise<{ listing: Listing; entries: WaitlistEntry[]; orders: Order[] }> {
  const counted = counts(work.entries, work.orders);
  const { waitlistCount, waiting, live } = counted;
  const filledCount = work.next.closedAt ? work.next.filledCount ?? counted.filledCount : counted.filledCount;
  // When the clock next has something to do for the waitlist: tell the seller
  // bookings closed, then turn away whoever is still waiting.
  const offerCheckAt = waiting.length + live.length > 0 && !work.next.closedAt
    ? work.next.waitlistNoticeAt ? waitlistDecideBy(work.next) : work.next.cutoffAt
    : null;
  // It is going ahead and its buyers have not been repriced for that yet: a
  // reward for filling is owed to everybody already in it, not just to whoever
  // orders next. Marked here so it is written with the rest, and done once.
  const goingAhead = Boolean(work.next.filledAt || work.next.proceededShortAt);
  const repriceForFill = goingAhead && !work.next.fillRepricedAt;
  const next: PreOrder = {
    ...work.next, filledCount, waitlistCount, offerCheckAt,
    ...(repriceForFill ? { fillRepricedAt: work.iso } : {}),
  };
  const keys = new Set([...Object.keys(was), ...Object.keys(next)]) as Set<keyof PreOrder>;
  const changed = [...keys].some((key) => (next[key] ?? null) !== (was[key] ?? null))
    || (work.expiresAt ?? null) !== (work.listing.expiresAt ?? null);
  if (!changed) return { listing: work.listing, entries: work.entries, orders: work.orders };

  const saved = await write(work, was, next);
  for (const step of work.after.splice(0)) await step();
  // A price that drops as it fills: crossing a step reprices everybody in it,
  // the early ones included - what they paid over comes back to them. Going
  // ahead does the same, for a reward given once it fills.
  const tierMoved = fillTierIndex(saved.offers, was.filledCount) !== fillTierIndex(saved.offers, filledCount);
  if (repriceForFill || tierMoved) {
    for (const buyerId of new Set(work.orders.filter((order) => order.placedAt !== null && !isCancelledLike(order.status)).map((order) => order.buyerId))) {
      try {
        await repriceBasket(work.repository, saved.sellerId, buyerId, repriceForFill ? 'filled' : 'tier');
      } catch {
        // The next reprice catches it up.
      }
    }
  }
  return { listing: saved, entries: work.entries, orders: work.orders };
}

/** How often a count that lost a race is worked out again before giving up. */
const COUNT_TRIES = 5;

/**
 * `save`, for a decision that is already written on the waitlist itself. The
 * listing only carries the count of it, so losing a race for the listing means
 * counting again on top of what won - never telling the seller it failed.
 */
async function saveCounts(work: Working, was: PreOrder): Promise<{ listing: Listing; entries: WaitlistEntry[]; orders: Order[] }> {
  let before = was;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await save(work, before);
    } catch (err) {
      if (!(err instanceof StaleWriteError) || attempt >= COUNT_TRIES) throw err;
      const listing = await work.repository.getListing(work.listing.id);
      if (!listing?.preOrder) throw err;
      Object.assign(work, await roundRows(work.repository, listing), { listing, next: { ...listing.preOrder } });
      before = listing.preOrder;
      if (listing.expiresAt) work.expiresAt = later(work.expiresAt, listing.expiresAt);
    }
  }
}

/* ── What the seller can do ───────────────────────────────────────────── */

export type SellerAction =
  | { action: 'proceed' }
  | { action: 'cancel'; reason?: string }
  | { action: 'extend'; cutoffAt: string }
  /**
   * Accept one person off the waitlist by `entryId`, or everybody waiting. `payDays`
   * gives them that many days from now to pay, in place of the campaign's own
   * window; `units` accepts one person for fewer spots than they asked for.
   */
  | { action: 'admit'; entryId?: string; payDays?: number; units?: number }
  /**
   * Change one person's request before they pay: how many spots (never more than
   * they asked for), and - once accepted - how many days from now they have to pay.
   */
  | { action: 'adjust'; entryId: string; units?: number; payDays?: number }
  /** Reject one person off the waitlist by `entryId`, or everybody waiting. */
  | { action: 'dismiss'; entryId?: string }
  /**
   * Spots a cancelled booking freed, offered to the people next in line: each
   * accepted whose request fits, with `payDays` to pay. Internal only - asked
   * for when the seller cancels, never sent straight from the client.
   */
  | { action: 'offer'; spots: number; payDays: number }
  /** A fresh run of bookings on the same listing, once the last one closed. */
  | { action: 'reopen'; cutoffAt: string };

/**
 * Open bookings again on the same listing, as a new run.
 *
 * Only once bookings have closed: before that, more time is the cutoff moved,
 * which keeps everything booked. The new run starts at nothing - its count,
 * its notices, its early birds - while every order from earlier runs carries
 * on untouched: shipped if it went ahead, refunded if it did not. Never a
 * second listing: the item, its link, its saves and its reviews stay one.
 */
async function reopenPreOrder(
  repository: Repo,
  fresh: { listing: Listing; entries: WaitlistEntry[]; orders: Order[] },
  cutoffAt: string,
  actorId: string,
): Promise<{ refusal: string } | { listing: Listing; entries: WaitlistEntry[]; orders: Order[] }> {
  const { listing } = fresh;
  const preOrder = listing.preOrder!;
  const now = new Date();
  if (!preOrder.closedAt && Date.parse(preOrder.cutoffAt) > now.getTime()) {
    return { refusal: 'Bookings are still open. To give it more time, move the date bookings close.' };
  }
  if (!preOrder.closedAt && preOrder.decisionDueAt) {
    return { refusal: 'It came up short and is waiting on you: go ahead, give it more time, or cancel.' };
  }
  const { live, waiting } = counts(fresh.entries, fresh.orders);
  if (live.length + waiting.length > 0) {
    return { refusal: 'Accept or reject everybody on the waitlist first: they joined this run.' };
  }
  const problem = cutoffProblem(cutoffAt, now.getTime());
  if (problem) return { refusal: problem };

  const iso = now.toISOString();
  const next: PreOrder = {
    ...preOrder,
    cutoffAt: new Date(cutoffAt).toISOString(),
    roundFrom: iso,
    round: (preOrder.round ?? 1) + 1,
    filledCount: 0, waitlistCount: 0,
    filledAt: null, closedAt: null, proceededShortAt: null, decisionDueAt: null,
    nearlyNotifiedAt: null, lastCallAt: null, waitlistNoticeAt: null, offerCheckAt: null,
    // This run's buyers earn what filling gives when this run fills.
    fillRepricedAt: null,
    pastRuns: [...(preOrder.pastRuns ?? []), { until: iso, filledCount: preOrder.filledCount }],
  };
  const saved = await repository.updateListing({
    ...listing,
    preOrder: next,
    // It comes down with its new bookings, and reads as back on sale meanwhile.
    expiresAt: next.cutoffAt,
    status: listing.status === 'sold_out' ? 'active' : listing.status,
    restockedAt: iso,
    updatedAt: iso,
  });
  return reconcilePreOrder(repository, saved, { actorId, now });
}

/**
 * A seller's decision, applied and told to the people it affects. Returns a
 * refusal message when it does not apply to the campaign as it stands.
 */
export async function sellerDecides(
  repository: Repo,
  listing: Listing,
  decision: SellerAction,
  actorId: string,
): Promise<{ refusal: string } | { listing: Listing; entries: WaitlistEntry[]; orders: Order[] }> {
  // Brought up to date first: a decision about a campaign is a decision about
  // it as it is now, not as somebody last looked at it.
  const fresh = await reconcilePreOrder(repository, listing, { actorId });
  const preOrder = fresh.listing.preOrder;
  if (!preOrder) return { refusal: 'This item is not being pre-ordered.' };
  if (decision.action === 'reopen') return reopenPreOrder(repository, fresh, decision.cutoffAt, actorId);
  if (preOrder.closedAt) return { refusal: 'That pre-order is over. Reopen it to take bookings again.' };

  const now = new Date();
  const work: Working = {
    after: [],
    repository, listing: fresh.listing, entries: fresh.entries, orders: fresh.orders, now,
    next: { ...preOrder },
    names: await namesFor(repository, fresh.listing),
    iso: now.toISOString(),
    actorId,
    expiresAt: fresh.listing.expiresAt ?? null,
  };
  const { next, names } = work;
  const { committed, waiting, live } = counts(work.entries, work.orders);

  switch (decision.action) {
    case 'proceed': {
      if (isGoingAhead(next)) {
        return { refusal: 'It is already going ahead.' };
      }
      if (committed === 0) return { refusal: 'Nobody has booked yet, so there is nothing to go ahead with.' };
      await goAheadShort(work);
      break;
    }
    case 'cancel': {
      await closeCampaign(work, 'called_off', typeof decision.reason === 'string' ? clip(decision.reason.trim(), 300) : '');
      break;
    }
    case 'extend': {
      // Going ahead with spots free can still take more time to fill them; it goes ahead either way.
      if (isGoingAhead(next) && committed >= next.fillThreshold) return { refusal: 'It is already going ahead; there is nothing to extend.' };
      const problem = cutoffProblem(decision.cutoffAt, now.getTime());
      if (problem) return { refusal: problem };
      next.cutoffAt = new Date(decision.cutoffAt).toISOString();
      next.decisionDueAt = null;
      next.waitlistNoticeAt = null;
      next.lastCallAt = null;
      keepOpenUntil(work, next.cutoffAt);
      tell(work, audienceOf(work), {
        kind: 'preorder_changed',
        title: `${names.item} at ${names.shop} has more time`,
        body: `Bookings now close ${when(next.cutoffAt)}. ${committed} of ${next.fillThreshold} booked.${isGoingAhead(next) ? ' It is still going ahead.' : ''}`,
        link: names.link,
      }, { except: actorId });
      break;
    }
    case 'offer': {
      const chosen = nextInLine(waiting, decision.spots);
      if (chosen.length === 0) return { refusal: 'Nobody waiting fits the freed spots.' };
      const payBy = new Date(now.getTime() + decision.payDays * 86_400_000).toISOString();
      let admitted = 0;
      for (const entry of chosen) if (await admit(work, entry, payBy)) admitted += 1;
      if (admitted === 0) return { refusal: 'That person is no longer on the waitlist.' };
      break;
    }
    case 'admit':
    case 'dismiss': {
      // Rejecting reaches an accepted buyer who has not paid too: their place goes to the next one.
      const pool = decision.action === 'dismiss' ? [...live, ...waiting] : waiting;
      if (pool.length === 0) return { refusal: 'Nobody is on the waitlist.' };
      const chosen = decision.entryId === undefined
        ? waiting
        : pool.filter((entry) => entry.id === decision.entryId);
      if (chosen.length === 0) return { refusal: 'That person is no longer on the waitlist.' };
      if (decision.action === 'admit') {
        const days = decision.payDays;
        const dayProblem = payDaysProblem(days);
        if (dayProblem) return { refusal: dayProblem };
        const units = decision.units;
        if (units !== undefined) {
          if (decision.entryId === undefined) return { refusal: 'Say whose spots to change.' };
          const problem = unitsProblem(units, chosen[0]!);
          if (problem) return { refusal: problem };
        }
        const payBy = days ? new Date(now.getTime() + days * 86_400_000).toISOString() : undefined;
        let done = 0;
        for (const entry of chosen) if (await admit(work, entry, payBy, units)) done += 1;
        if (done === 0) return { refusal: 'That person is no longer on the waitlist.' };
      } else {
        let done = 0;
        for (const entry of chosen) if (await reject(work, entry)) done += 1;
        if (done === 0) return { refusal: 'That person is no longer on the waitlist.' };
      }
      break;
    }
    case 'adjust': {
      const entry = [...live, ...waiting].find((one) => one.id === decision.entryId);
      if (!entry) return { refusal: 'That person is no longer on the waitlist - they may have paid already.' };
      const { units, payDays } = decision;
      if (units === undefined && payDays === undefined) return { refusal: 'Nothing to change.' };
      if (units !== undefined) {
        const problem = unitsProblem(units, entry);
        if (problem) return { refusal: problem };
      }
      const dayProblem = payDaysProblem(payDays);
      if (dayProblem) return { refusal: dayProblem };
      if (payDays !== undefined && !holdsPlace(entry)) return { refusal: 'Accept them first, then give them time to pay.' };
      // An order they placed and have not paid for is theirs to finish or cancel:
      // its spots and price are already in front of them, and maybe their bank.
      const placed = holdsPlace(entry) && units !== undefined && units !== entry.units
        && work.orders.some((order) => order.buyerId === entry.userId && order.placedAt !== null && !isStopped(order.status)
          && (!entry.admittedAt || order.createdAt >= entry.admittedAt) && !(entry.paidOrderIds ?? []).includes(order.id));
      if (placed) return { refusal: 'They have already placed their order for these spots. Wait for their payment, or reject them.' };
      if (!(await adjust(work, entry, units, payDays))) return { refusal: 'That person is no longer on the waitlist - they may have paid already.' };
      break;
    }
  }
  return ON_THE_WAITLIST.has(decision.action) ? saveCounts(work, preOrder) : save(work, preOrder);
}

/** Decisions about people waiting, written on their own rows before the listing is. */
const ON_THE_WAITLIST: ReadonlySet<SellerAction['action']> = new Set(['offer', 'admit', 'dismiss', 'adjust'] as const);

/** Why this person cannot be given `units` spots, or null. */
function unitsProblem(units: unknown, entry: WaitlistEntry): string | null {
  if (typeof units !== 'number' || !Number.isInteger(units) || units < 1) return 'Spots must be a whole number, at least 1.';
  const asked = askedUnits(entry);
  if (units > asked) return `They asked for ${spotsWord(asked)} - you can accept fewer, never more.`;
  return null;
}

/**
 * The seller changes somebody's spots, or their time to pay, before they pay.
 * The buyer is told what changed; a checkout they already opened for the
 * spots follows the new number, at the price as it is now.
 */
async function adjust(work: Working, entry: WaitlistEntry, units?: number, payDays?: number): Promise<boolean> {
  const { repository, names } = work;
  const said: string[] = [];
  const fields: Partial<WaitlistEntry> = {};
  if (units !== undefined && units !== entry.units) {
    Object.assign(fields, { requestedUnits: askedUnits(entry), unitsWas: entry.units, units });
    said.push(`changed your spots from ${entry.units} to ${units}`);
  }
  if (payDays !== undefined) {
    const payBy = new Date(work.now.getTime() + payDays * 86_400_000).toISOString();
    Object.assign(fields, { payBy, payFrom: work.iso, remindedAt: null });
    said.push(`gave you until ${when(payBy)} to pay`);
  }
  if (said.length === 0) return true;
  if (!(await changeEntry(repository, work.entries, entry, { ...fields, changedAt: work.iso, updatedAt: work.iso }))) return false;
  if (fields.payBy) keepOpenUntil(work, fields.payBy);

  // A checkout already open for these spots buys exactly what is held now.
  if (units !== undefined && holdsPlace(entry)) {
    const open = (await repository.listOrdersForBuyer(entry.userId)).filter((order) =>
      order.listingId === work.listing.id && order.placedAt === null && order.status === 'pending_payment');
    for (const order of open) {
      if (order.quantity === entry.units) continue;
      order.quantity = entry.units;
      order.hold = { ...order.hold, amountMinor: order.unitPriceMinor * entry.units };
      order.updatedAt = work.iso;
      await repository.updateOrder(order);
      try {
        await repriceBasket(repository, order.sellerId, order.buyerId, 'placed', { include: [order], quiet: true });
      } catch {
        // The checkout reprices itself when it is opened.
      }
    }
  }

  const held = holdsPlace(entry);
  await notify(repository, [entry.userId], {
    kind: held ? 'preorder_offer' : 'preorder_changed',
    title: `${names.shop} ${said.join(' and ')} for ${names.item}`,
    body: held
      ? `${entry.units === 1 ? 'Your spot is' : `Your ${entry.units} spots are`} held until ${when(entry.payBy ?? work.iso)}. Pay for exactly ${spotsWord(entry.units)} before then.`
      : `You are still on the waitlist, now for ${spotsWord(entry.units)}. Nothing is charged until you are accepted and pay.`,
    link: names.link,
  });
  return true;
}

/** The people next in line whose requests fit into `spots`, in the order they joined. */
function nextInLine(waiting: readonly WaitlistEntry[], spots: number): WaitlistEntry[] {
  const chosen: WaitlistEntry[] = [];
  let left = spots;
  for (const entry of waiting) {
    if (entry.units > left) continue;
    chosen.push(entry);
    left -= entry.units;
  }
  return chosen;
}

/** What a seller can do with the spots a booking frees when they cancel it. */
export interface FreedSpots {
  /** Spots the booking held; 0 when it is not a booking in a running pre-order. */
  spots: number;
  /** People on the waitlist, not yet accepted. */
  waiting: number;
  /** How many of the freed spots the people next in line fit into. */
  offerable: number;
  /** Whether new buyers could book the spots: bookings are open and it is below the number. */
  canOpen: boolean;
}

export async function freedSpots(repository: Repo, order: Order): Promise<FreedSpots> {
  const none: FreedSpots = { spots: 0, waiting: 0, offerable: 0, canOpen: false };
  if (order.placedAt === null || isStopped(order.status)) return none;
  const listing = await repository.getListing(order.listingId);
  const preOrder = listing?.preOrder;
  if (!listing || !preOrder || preOrder.closedAt) return none;
  const { entries, orders } = await roundRows(repository, listing);
  if (!orders.some((other) => other.id === order.id)) return none;
  const { waiting, acceptedCount, filledCount, awaitingCount } = counts(entries, orders);
  const spots = order.quantity;
  const offerable = nextInLine(waiting, spots).reduce((total, entry) => total + entry.units, 0);
  // Every place still taken once this one goes: booked, waiting on payment, or held for somebody accepted.
  const taken = filledCount + awaitingCount + acceptedCount - spots;
  const bookingsOpen = Date.parse(preOrder.cutoffAt) > Date.now() && !preOrder.decisionDueAt;
  const canOpen = bookingsOpen && (fullRuleOf(preOrder) === 'keep_open' || taken < preOrder.fillThreshold);
  return { spots, waiting: waiting.length, offerable, canOpen };
}

/** What a seller may change on a running campaign. */
export interface PreOrderEdit {
  fillThreshold?: number;
  cutoffAt?: string;
  whenShort?: PreOrderShortRule;
  whenFull?: PreOrderFullRule;
  /** Tentative release date; null clears it. Changeable at any time: launches slip. */
  releaseAt?: string | null;
  /** Already released: clears any release date. */
  released?: boolean;
  /** How long accepted waitlist buyers get to pay, in hours after bookings close (0: until they close). */
  waitlistPayHours?: number | null;
  /** Buyers may take a refund instead when the release moves later. */
  slipRefund?: boolean;
}

/**
 * Change a campaign's terms. The threshold and cutoff only until it has gone
 * ahead - after that they describe something that already happened - and the
 * rules at any time. Everybody in it hears about a change to the terms they
 * joined on.
 */
export async function editPreOrder(
  repository: Repo,
  listing: Listing,
  edit: PreOrderEdit,
  actorId: string,
): Promise<{ refusal: string } | { listing: Listing; entries: WaitlistEntry[]; orders: Order[] }> {
  const preOrder = listing.preOrder;
  if (!preOrder) return { refusal: 'This item is not being pre-ordered.' };
  if (preOrder.closedAt) return { refusal: 'That pre-order is over.' };

  const terms = edit.fillThreshold !== undefined || edit.cutoffAt !== undefined;
  // Going ahead with spots still free: the date can move to fill them. It goes ahead either way.
  const short = isGoingAhead(preOrder) && preOrder.filledCount < preOrder.fillThreshold;
  if (terms && isGoingAhead(preOrder) && !short) {
    return { refusal: 'It is already going ahead, so the number and the date are settled.' };
  }
  if (edit.fillThreshold !== undefined) {
    const problem = thresholdProblem(edit.fillThreshold);
    if (problem) return { refusal: problem };
  }
  if (edit.cutoffAt !== undefined) {
    const problem = cutoffProblem(edit.cutoffAt);
    if (problem) return { refusal: problem };
  }
  if (edit.whenShort !== undefined && !SHORT_RULES.includes(edit.whenShort)) return { refusal: 'Pick what happens if it comes up short.' };
  if (edit.whenFull !== undefined && !FULL_RULES.includes(edit.whenFull)) return { refusal: 'Pick what happens once it fills.' };
  if (edit.released !== undefined && typeof edit.released !== 'boolean') return { refusal: 'Say whether it is already released.' };
  const payProblem = waitlistPayProblem(edit.waitlistPayHours);
  if (payProblem) return { refusal: payProblem };
  if (edit.slipRefund !== undefined && typeof edit.slipRefund !== 'boolean') return { refusal: 'Say whether buyers may take a refund if the release moves.' };
  const dateProblem = edit.releaseAt !== undefined && edit.released !== true ? releaseProblem(edit.releaseAt) : null;
  if (dateProblem) return { refusal: dateProblem };

  const next: PreOrder = { ...preOrder };
  if (edit.fillThreshold !== undefined) next.fillThreshold = Math.round(edit.fillThreshold);
  if (edit.cutoffAt !== undefined) {
    next.cutoffAt = new Date(edit.cutoffAt).toISOString();
    next.lastCallAt = null;
    if (short) next.waitlistNoticeAt = null;
  }
  // A new date answers the question a paused campaign was waiting on; a lower
  // number that is already met answers it too, when the reconcile below fills it.
  if (edit.cutoffAt !== undefined) next.decisionDueAt = null;
  // A higher bar can make "nearly" untrue again; it may be said again when true.
  if (edit.fillThreshold !== undefined && next.fillThreshold > preOrder.fillThreshold) next.nearlyNotifiedAt = null;
  if (edit.whenShort !== undefined) next.whenShort = edit.whenShort;
  if (edit.whenFull !== undefined) next.whenFull = edit.whenFull;
  if (edit.released !== undefined) next.released = edit.released;
  if (edit.waitlistPayHours !== undefined) next.waitlistPayHours = edit.waitlistPayHours ? Math.round(edit.waitlistPayHours) : 0;
  if (edit.slipRefund !== undefined) next.slipRefund = edit.slipRefund;
  if (edit.releaseAt !== undefined) next.releaseAt = edit.releaseAt ? monthIso(new Date(edit.releaseAt).toISOString()) : null;
  // A released item has no date to wait for; a date given means it is not out yet.
  if (next.released) next.releaseAt = null;
  else if (edit.releaseAt) next.released = false;
  const releaseMoved = (next.releaseAt ?? null) !== (preOrder.releaseAt ?? null)
    || Boolean(next.released) !== Boolean(preOrder.released);
  // Later than it was: a slip. Remembered, so each order can show the new date
  // and - where the seller allows it - offer a refund instead.
  const slipped = Boolean(preOrder.releaseAt && next.releaseAt && Date.parse(next.releaseAt) > Date.parse(preOrder.releaseAt));
  if (slipped) {
    next.releaseSlippedAt = new Date().toISOString();
    next.releaseWasAt = preOrder.releaseAt ?? null;
  } else if (preOrder.releaseSlippedAt && preOrder.releaseWasAt
    && (next.released || (next.releaseAt && Date.parse(next.releaseAt) <= Date.parse(preOrder.releaseWasAt)))) {
    // Brought forward to the date buyers ordered against, or out already: nobody
    // waits longer than they signed up for, so the refund offer closes.
    next.releaseSlippedAt = null;
    next.releaseWasAt = null;
  }

  // The listing comes down with its bookings: a new cutoff, earlier or later,
  // is its new end. Only somebody accepted off the waitlist keeps it up longer,
  // to pay for their place.
  const holding = edit.cutoffAt !== undefined
    && (await roundRows(repository, listing)).entries.some((entry) => holdsPlace(entry));
  const expiresAt = edit.cutoffAt === undefined ? listing.expiresAt
    : holding && listing.expiresAt ? later(listing.expiresAt, next.cutoffAt) : next.cutoffAt;
  const saved = await repository.updateListing({ ...listing, preOrder: next, expiresAt });

  if (terms || releaseMoved) {
    const names = await namesFor(repository, saved);
    const { entries, orders } = await roundRows(repository, saved);
    const audience = [
      ...entries.filter((entry) => holdsPlace(entry) || isWaiting(entry)).map((entry) => entry.userId),
      ...orders.filter((order) => booking(order) || unpaidBooking(order)).map((order) => order.buyerId),
    ];
    // Bought in an earlier run and still on its way: the release is theirs too, the number and the date are not.
    const earlier = releaseMoved
      ? (await repository.listOrdersForListing(saved.id)).filter((order) => !orders.some((other) => other.id === order.id)
        && order.placedAt !== null && !isStopped(order.status) && !deliveredAtOf(order))
      : [];
    const releaseSaid = releaseMoved
      ? next.released ? 'it is now released' : next.releaseAt ? `it is now expected to release around ${releaseWindow(next.releaseAt)?.label}` : 'the release month is to be confirmed'
      : null;
    const said = [
      edit.fillThreshold !== undefined && next.fillThreshold !== preOrder.fillThreshold
        ? `it now needs ${next.fillThreshold}` : null,
      edit.cutoffAt !== undefined && next.cutoffAt !== preOrder.cutoffAt
        ? `bookings close ${when(next.cutoffAt)}` : null,
      releaseSaid,
    ].filter(Boolean);
    // The delivery time of every order still on its way counts from the new release.
    if (releaseMoved) {
      const from = etaStartOf(next);
      const moving = [...orders, ...earlier].filter((order) => order.placedAt && !isCancelledLike(order.status) && !deliveredAtOf(order) && (order.etaFromAt ?? null) !== from);
      await Promise.all(moving.map((order) => repository.updateOrder({ ...order, etaFromAt: from })));
      // A slip is told to every buyer about their own order: the new date, and
      // the way out where the seller offers one.
      if (slipped) {
        for (const order of moving) {
          const due = dueBy({ ...order, etaFromAt: from });
          const refundable = next.slipRefund === true && slipRefundOpen(order);
          await notify(repository, [order.buyerId], {
            kind: 'preorder_changed',
            title: `${names.item} is delayed: now around ${releaseWindow(next.releaseAt)?.label}`,
            body: [
              due ? `New delivery date: by ${dayOf(due)}.` : `Expected to release around ${releaseWindow(next.releaseAt)?.label}.`,
              refundable ? 'Rather not wait? Open your order and tap "I\'d like a refund instead".' : null,
            ].filter(Boolean).join(' '),
            link: `/order/${order.id}`,
          }, { except: actorId });
        }
      }
    }
    if (slipped) {
      // Everybody with an order has been told on their own; the waitlist hears the general news.
      const orderBuyers = new Set(orders.filter((order) => order.placedAt && !isCancelledLike(order.status)).map((order) => order.buyerId));
      audience.splice(0, audience.length, ...audience.filter((id) => !orderBuyers.has(id)));
    }
    if (said.length > 0 && audience.length > 0) {
      await notify(repository, audience, {
        kind: 'preorder_changed',
        title: `${names.shop} changed ${names.item}`,
        body: `${capital(said.join(', and '))}.`,
        link: names.link,
      }, { except: actorId });
    }
    // A slip has been told to each of them on their own order; other news of the release goes here.
    const heard = new Set(audience);
    const others = slipped ? [] : earlier.map((order) => order.buyerId).filter((id) => !heard.has(id));
    if (releaseSaid && others.length > 0) {
      await notify(repository, others, {
        kind: 'preorder_changed',
        title: `${names.shop} changed ${names.item}`,
        body: `${capital(releaseSaid)}.`,
        link: names.link,
      }, { except: actorId });
    }
  }

  // A lower bar may already be met.
  return reconcilePreOrder(repository, saved, { actorId });
}

/**
 * Who gets the credit for bringing somebody in.
 *
 * Nobody credits themselves, and the seller is not a recruiter of their own
 * campaign: both would turn the count into something to be gamed rather than
 * something to be proud of.
 */
export function referrer(via: unknown, selfId: string, sellerId: string): string | null {
  const id = typeof via === 'string' ? via.trim() : '';
  if (!id || id.length > 100 || id === selfId || id === sellerId) return null;
  return id;
}

/**
 * The same, checked against the record: a link only credits somebody who is
 * actually in the thing they are recommending - ordered it, or holds a place.
 * Otherwise anybody could put any id in `?via=` and hand out credit.
 */
export async function verifiedReferrer(
  repository: Repo,
  via: unknown,
  selfId: string,
  listing: Pick<Listing, 'id' | 'sellerId'>,
): Promise<string | null> {
  const id = referrer(via, selfId, listing.sellerId);
  if (!id) return null;
  const [entries, orders] = await Promise.all([
    repository.listWaitlist(listing.id),
    repository.listOrdersForListing(listing.id),
  ]);
  const inIt = entries.some((entry) => entry.userId === id && holdsPlace(entry))
    || orders.some((entry) => entry.buyerId === id && !isCancelledLike(entry.status));
  return inIt ? id : null;
}

/**
 * The campaign as a meter reads it.
 *
 * Counted from the waitlist and orders rather than from the numbers cached on
 * the listing: this is the read that draws the roster beside it, and a bar that
 * disagrees with the list under it is worse than no bar.
 */
export function viewOf(listing: Listing, entries: readonly WaitlistEntry[], orders: readonly Order[]): PreOrderView | null {
  if (!listing.preOrder) return null;
  const counted = counts(entries, orders);
  const { waitlistCount, acceptedCount, awaitingCount } = counted;
  // Closed: how far it got, frozen when it closed - its orders are all called off now.
  const filledCount = listing.preOrder.closedAt ? listing.preOrder.filledCount ?? counted.filledCount : counted.filledCount;
  return preOrderView(listing.preOrder, { filledCount, waitlistCount, acceptedCount, awaitingCount });
}

/** One pre-order's waitlist as the shop's Orders and coach list it. */
export interface ShopWaitlistGroup {
  listingId: string;
  title: string;
  photo: string | null;
  priceMinor: number;
  currency: string;
  /** Set once bookings have closed: the seller decides by then, or the rest are rejected. */
  decideBy: string | null;
  /** The pre-order's standard time to pay after accepting, in hours after bookings close. */
  waitlistPayHours: number;
  /** Waiting for a decision, oldest first. */
  waiting: WaitlistView[];
  /** Accepted and not paid yet. */
  accepted: WaitlistView[];
}

/**
 * Every waitlist in a shop that needs the seller: people waiting for a
 * decision, and accepted buyers who have not paid yet. Most urgent first -
 * a closing window, then the longest wait.
 */
export async function shopWaitlist(repository: Repo, listings: readonly Listing[]): Promise<ShopWaitlistGroup[]> {
  const groups = (await mapLimit(listings, 6, async (listing): Promise<ShopWaitlistGroup[]> => {
    const pre = listing.preOrder;
    if (!pre || pre.closedAt || !(pre.waitlistCount ?? 0)) return [];
    const { entries } = await roundRows(repository, listing);
    const waiting = entries.filter(isWaiting).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const accepted = entries.filter(holdsPlace);
    if (waiting.length === 0 && accepted.length === 0) return [];
    const people = await repository.listUsersByIds([...new Set([...waiting, ...accepted].map((entry) => entry.userId))]);
    const personOf = new Map(people.map((person) => [person.id, person]));
    const toEntry = (entry: WaitlistEntry): WaitlistView => ({
      id: entry.id,
      ref: personRef(personOf.get(entry.userId), 'Someone'),
      units: entry.units,
      joinedAt: entry.createdAt,
      acceptedAt: holdsPlace(entry) ? entry.admittedAt ?? entry.updatedAt : null,
      dueAt: holdsPlace(entry) ? entry.payBy ?? null : null,
      payFrom: holdsPlace(entry) ? payFromOf(entry) : null,
      requestedUnits: askedUnits(entry),
      unitsWas: entry.unitsWas ?? null,
    });
    const photos = listing.photos ?? [];
    return [{
      listingId: listing.id,
      title: listing.title,
      photo: (photos.find((photo) => photo.isPrimary) ?? photos[0])?.url ?? null,
      priceMinor: listing.priceMinor,
      currency: listing.currency,
      decideBy: Date.parse(pre.cutoffAt) <= Date.now() ? waitlistDecideBy(pre) : null,
      waitlistPayHours: pre.waitlistPayHours ?? 0,
      waiting: waiting.map(toEntry),
      accepted: accepted.map(toEntry),
    }];
  })).flat();
  return groups.sort((a, b) => (a.decideBy ?? '9').localeCompare(b.decideBy ?? '9')
    || (a.waiting[0]?.joinedAt ?? '9').localeCompare(b.waiting[0]?.joinedAt ?? '9'));
}

/**
 * The roster: how many are in, never who.
 *
 * Nobody who booked is named - not to strangers, not to each other. Each
 * reader learns only their own place in it; whoever runs the campaign also
 * gets the waitlist, by name, to accept or reject each person on it.
 */
export async function rosterOf(
  repository: Repo,
  listing: Listing,
  entries: readonly WaitlistEntry[],
  orders: readonly Order[],
  viewerId: string | null,
  canRun = false,
): Promise<PreOrderRoster | null> {
  const view = viewOf(listing, entries, orders);
  if (!view) return null;

  const { live, waiting } = counts(entries, orders);
  const placed = orders.filter(booking);

  const myBooked = viewerId
    ? placed.filter((order) => order.buyerId === viewerId).reduce((total, order) => total + order.quantity, 0)
    : 0;
  const myUnpaid = viewerId
    ? orders.filter((order) => order.buyerId === viewerId && unpaidBooking(order)).reduce((total, order) => total + order.quantity, 0)
    : 0;
  const myPlace = viewerId ? live.find((entry) => entry.userId === viewerId) ?? null : null;
  const myWait = viewerId ? waiting.findIndex((entry) => entry.userId === viewerId) : -1;

  // The seller sees who is waiting - or accepted and not bought yet - to decide about them.
  const queue = canRun ? [...live, ...waiting] : [];
  const people = await repository.listUsersByIds([...new Set(queue.map((entry) => entry.userId))]);
  const personOf = new Map(people.map((person) => [person.id, person]));

  return {
    preOrder: view,
    people: [],
    unlisted: placed.length,
    mine:
      myBooked === 0 && myUnpaid === 0 && !myPlace && myWait < 0
        ? null
        : {
            booked: myBooked,
            awaitingPayment: myUnpaid,
            units: myBooked + (myPlace?.units ?? 0),
            accepted: Boolean(myPlace),
            // Where they stand on the waitlist, counting from 1.
            waitlisted: myWait >= 0 ? myWait + 1 : null,
            acceptedUnits: myPlace?.units ?? 0,
            requestedUnits: myPlace ? askedUnits(myPlace) : myWait >= 0 ? askedUnits(waiting[myWait]!) : 0,
            waitingUnits: myWait >= 0 ? waiting[myWait]!.units : 0,
            unitsWas: (myPlace ?? (myWait >= 0 ? waiting[myWait] : null))?.unitsWas ?? null,
            dueAt: myPlace?.payBy ?? null,
            payFrom: myPlace ? payFromOf(myPlace) : null,
          },
    seller: canRun ? await sellerSide(repository, orders) : null,
    waitlist: canRun
      ? queue.map((entry) => ({
          id: entry.id,
          ref: personRef(personOf.get(entry.userId), 'Someone'),
          units: entry.units,
          joinedAt: entry.createdAt,
          acceptedAt: holdsPlace(entry) ? entry.admittedAt ?? entry.updatedAt : null,
          dueAt: holdsPlace(entry) ? entry.payBy ?? null : null,
          payFrom: holdsPlace(entry) ? payFromOf(entry) : null,
          requestedUnits: askedUnits(entry),
          unitsWas: entry.unitsWas ?? null,
        }))
      : null,
  };
}

/** The seller's view of who is in the current run and what they paid. */
async function sellerSide(repository: Repo, orders: readonly Order[]): Promise<SellerSide> {
  // Called off and still owed back stays on the list, marked, so the seller
  // sees who to repay; anything else stopped is over and gone from it.
  const inIt = orders.filter((order) => order.placedAt !== null
    && (!isStopped(order.status) || order.status === 'payment_reversal_pending'));
  const people = await repository.listUsersByIds([...new Set(inIt.map((order) => order.buyerId))]);
  const personOf = new Map(people.map((person) => [person.id, person]));
  const buyers = inIt.map((order): PreOrderBuyer => {
    const money = orderMoney(order);
    const claimed = Boolean(order.paymentClaim && !order.paymentClaim.decision);
    return {
      buyerId: order.buyerId,
      ref: personRef(personOf.get(order.buyerId), 'Someone'),
      orderId: order.id,
      units: order.quantity,
      payment: order.status === 'payment_reversal_pending' ? 'refund_due'
        : money.paidMinor > 0 ? (money.outstandingMinor > 0 ? 'deposit' : 'paid') : claimed ? 'claimed' : 'unpaid',
      paidMinor: money.paidMinor,
      totalMinor: money.totalMinor,
      placedAt: order.placedAt!,
    };
  }).sort((a, b) => a.placedAt.localeCompare(b.placedAt));
  // What calling it off would still have to return: refunds already owed are counted already.
  const paying = buyers.filter((buyer) => buyer.paidMinor > 0 && buyer.payment !== 'refund_due');
  return {
    buyers,
    refundMinor: paying.reduce((total, buyer) => total + buyer.paidMinor, 0),
    refundBuyers: new Set(paying.map((buyer) => buyer.buyerId)).size,
    claimedUnits: buyers.filter((buyer) => buyer.payment === 'claimed').reduce((total, buyer) => total + buyer.units, 0),
  };
}
