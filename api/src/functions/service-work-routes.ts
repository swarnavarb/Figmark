import { GONE } from '../../../shared/parties.js';
import { clip } from '../../../shared/clip.js';
import { newStudioRefund, refundToSend } from '../../../shared/studio-refund.js';
import { askForDetails, sendRefund, tellNeedsDetails } from '../studio-refunds.js';
import { overEstimatePct } from '../../../shared/habits.js';
import { checkBehaviour, noteUnpaidHolds, pieceHoldId, settlePieceHolds } from '../behaviour-watch.js';
import { loadPricing } from '../billing.js';
import { forgetHabit, noteHabit, tipReviewer } from '../habits.js';
import { randomUUID } from 'node:crypto';
import { reviewTextProblem, cleanReviewText } from '../../../shared/review-text.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { ArtistProfile, BatteryRule, ForwarderProfile, FreightLane, PortfolioPiece, Post, StoreCore, StoreWarehouse, User } from '../../../shared/models.js';
import { FREIGHT_MODE_LABELS, STORE_KINDS, isLive, laneLabel, liveOfferings, livePlans, rightsIn, storeOf, insuranceQuote, type StoreKind } from '../../../shared/service-stores.js';
import {
  AGREED, ARRIVAL_MOVES, CHANNEL_MAX_CHARS, holdsTheirPiece, paidSoFar, REQUEST_MOVES, answerFor, batteryContentOf, batteryFits, batteryRuleOf,
  billFor, bookingForm, canJoinLot, checkAnswers, coverOntoBill, coverOwedMinor, coverToReturnMinor, estimate, followId, formOf, latestExpiry, planIsFree, quoteIsExpired, quoteIsUsable,
  billQuote, quoteIsOpen, quoteNumber, quoteTerms, readWarehouses, requestActions, requestTotals, addressLine, deliveryOf, needsDelivery, withDelivery, shipsHome, pieceState, PIECE_HOLD_HOURS, PIECE_STATE_LABELS, requestDueMinor, requestLeftMinor, smallestPartMinor, requestIsOpen, requestNumber, parcelLotNumber, PARCEL_AUTO_DELIVER_DAYS, PARCEL_REMIND_AFTER_DAYS, parcelClosesAt, lotStageLabel, LOT_STAGES, statusLabel, storeKey, warehousesOf,
  type ChannelMessage, type CustomQuote, type Dimensions, type ItemRow, type LotParcel, type LotStage, type LotTrack, type LotUpdate, type ParcelLot, type ParcelLotView, type RequestAction, type ServiceRequest, type ServiceWorkDoc, type StoreFollow,
} from '../../../shared/service-work.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { limited, tooFast } from '../rate-limit.js';
import { ownPhotos } from '../storage/index.js';
import { StaleWriteError } from '../data/concurrency.js';
import { changeUser } from '../change.js';
import { joinedBefore, workedForWhen, worksFor } from '../crew.js';
import { dropPublicCopy, keepUploadedProof, requestProof } from '../storage/proofs.js';
import { mapLimit } from '../data/lot-view.js';
import { claimPhotos } from '../storage/release.js';
import { REVIEW_PHOTO_MAX } from '../../../shared/models.js';
import { notify } from './notify.js';
import { spendStoreCredit, termsFor, unspendStoreCredit } from '../billing.js';
import { creditStoreId } from '../../../shared/billing.js';
import { storeCreditLeft } from '../../../shared/play.js';
import { error, handler, json } from './http.js';
import { isClosed, subjectPartition } from '../../../shared/disputes.js';
import { NOT_RECEIVED_EXTRA_DAYS } from '../../../shared/orders.js';

import { forgetPageStats, lanesOf } from './store-routes.js';
import { messageFromServiceStore, messagesBlocked } from './message-routes.js';
import { money, text } from './fields.js';
import { alone, logError } from '../log.js';
import { everyStep, seeThrough, writeAhead } from '../jobs.js';

/** "24 Dec", in India's time. */
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/**
 * Customers working with a forwarder or an artist directly.
 *
 * - A customer picks a route or a service on the store's page and sends the
 *   store's form; every member who works the jobs is told at once.
 * - The team quotes, the customer accepts and pays direct, the team moves it
 *   along to delivered, and the customer rates it - which is what the store's
 *   level and rating are made of.
 * - A store can also write a request itself, with a price, and send the link:
 *   the customer opens it, accepts and pays. That is a payment link.
 * - Each store has a channel: the company speaks in it (whoever the owner lets),
 *   members speak as themselves under the tag the owner gave them, and anyone
 *   signed in can ask a question.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;
const anon = { authLevel: 'anonymous' } as const;
const KINDS = new Set<string>(STORE_KINDS);
const isKind = (value: unknown): value is StoreKind => typeof value === 'string' && KINDS.has(value);

async function body<T>(request: HttpRequest): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}


/** The store behind a URL, whoever is asking. */
async function storeAt(repository: Repo, kindRaw: unknown, ownerId: unknown) {
  if (!isKind(kindRaw) || typeof ownerId !== 'string' || !ownerId) return null;
  const owner = await repository.getUserById(ownerId);
  const store = owner ? storeOf(owner, kindRaw) : null;
  if (!owner || !store) return null;
  return { kind: kindRaw, owner, store, key: storeKey(kindRaw, owner.id) };
}

/** Everyone who should hear about a request: the owner and members who work the jobs. */
export function crewIds(owner: User, kind: StoreKind): string[] {
  const store = storeOf(owner, kind);
  return [owner.id, ...(store?.team ?? []).filter((member) => rightsIn(owner, kind, member.userId).includes('work')).map((m) => m.userId)];
}

function teamOf(owner: User, kind: StoreKind) {
  const store = storeOf(owner, kind)!;
  return [
    { userId: owner.id, name: owner.displayName, tag: 'Owner' },
    ...(store.team ?? []).map((member) => ({ userId: member.userId, name: member.displayName, tag: member.tag ?? null })),
  ];
}

export const consoleLink = (request: Pick<ServiceRequest, 'kind' | 'ownerId' | 'id'>) =>
  `/services/store/${request.kind}/${request.ownerId}?tab=requests&r=${request.id}`;
export const customerLink = (request: Pick<ServiceRequest, 'kind' | 'ownerId' | 'id'>) =>
  `/services/requests/${request.kind}/${request.ownerId}/${request.id}`;

/** A request as one side sees it. */
function requestView(request: ServiceRequest, side: 'store' | 'customer', store: StoreCore, kind: StoreKind) {
  const arrival = request.billing === 'arrival';
  const paidOrLater = arrival
    ? ['billed', 'paid', 'shipped', 'delivered'].includes(request.status) || coverOwedMinor(request) > 0 || Boolean(request.coverPayment)
    : ['accepted', 'paid', 'received', 'in_progress', 'shipped', 'delivered'].includes(request.status);
  const forwarder = kind === 'forwarder' ? (store as ForwarderProfile) : null;
  const lane = forwarder ? lanesOf(forwarder).find((row) => row.id === request.subject?.id) : undefined;
  // The store's rating of a customer shows to them the moment it is written.
  return {
    request,
    side,
    // Bought by one of the crew: not a rating anybody else should be shown. Joining since takes nothing away.
    actions: requestActions(request, side).filter((action) => action !== 'review' || !joinedBefore(store.team, request.customerId, request.createdAt)),
    due: requestDueMinor(request),
    /** What is still to pay once any confirmed part payments are taken off. */
    left: request.payment?.confirmedAt ? 0 : requestLeftMinor(request),
    /** Paid cover owed before the parcel is sent, when the store asks for it upfront. */
    coverDue: coverOwedMinor(request),
    /** Where to pay, once there is something to pay for. */
    payTo: side === 'customer' && paidOrLater ? (store.payment ?? null) : null,
    /** Where the goods go: a forwarder's warehouses are public; an artist's studio only once paid. */
    sendTo: kind === 'forwarder'
      ? (request.sendTo?.length ? request.sendTo : warehousesOf(lane, forwarder?.warehouse))
      : !request.work && (['paid', 'received', 'in_progress'].includes(request.status) && (store as ArtistProfile).studioAddress
        ? [{ name: 'Studio', address: (store as ArtistProfile).studioAddress, contact: '', hours: '' }] : []),
  };
}

/** What each side needs to finish a refund: the artist, where to send it; the customer, whether they have said. */
async function refundSide(repository: Repo, doc: ServiceRequest, side: 'store' | 'customer') {
  if (!refundToSend(doc.refund) || !doc.customerId) return { refundTo: null, needsRefundDetails: false };
  const to = (await repository.getUserById(doc.customerId))?.reversalDetails ?? null;
  return { refundTo: side === 'store' ? to : null, needsRefundDetails: !to };
}

/* ── A customer asks ─────────────────────────────────────────────────── */

/** POST /api/service-store/{kind}/{ownerId}/requests - send the store's form. */
async function submitRequest(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['buy', 'sell']);
  const wait = await limited(user.id, 'offer');
  if (wait) return error(429, 'slow_down', `Too many requests. Try again ${wait}.`);
  const repository = await getRepository();
  const found = await storeAt(repository, request.params.kind, request.params.ownerId);
  if (!found || !isLive(found.store) || found.owner.suspended) return error(404, 'not_found', 'No such store.');
  const { kind, owner, store, key } = found;
  if (worksFor(owner, user.id, kind)) return error(400, 'own_store', 'This is your own store.');
  if (await messagesBlocked(owner.id, user.id, repository)) return blockedHere();
  const input = await body<{
    subjectId?: string; optionId?: string | null; planId?: string | null; answers?: Record<string, unknown>;
    addonIds?: string[]; external?: boolean; quoteId?: string | null;
  }>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');
  // A store that collects details on its own form (a Google Form, say) gets
  // a request with no answers here - just the route, the extras and the cover.
  const external = Boolean(store.formUrl) && input.external === true;
  const picked = new Set(Array.isArray(input.addonIds) ? input.addonIds.filter((id) => typeof id === 'string') : []);
  const addons = (store.serviceOptions ?? []).filter((row) => picked.has(row.id))
    .map((row) => ({ id: row.id, name: row.name, priceMinor: row.priceMinor }));

  let subject: { id: string; label: string } | null = null;
  let option = null;
  let estimated;
  let plan: ServiceRequest['plan'] = null;
  let chargeableKg: number | null = null;
  let rate: ServiceRequest['rate'] = null;
  let sendTo: StoreWarehouse[] | undefined;
  let coverDue: ServiceRequest['coverDue'] = null;
  let quote: CustomQuote | null = null;
  // Even on the store's own form, a forwarder still needs the tracking number here: it is how the box is matched.
  // Even on the store's own form, a forwarder still needs the tracking number, the items and the batteries here.
  const form = bookingForm(kind, formOf(kind, store.requestForm), external);
  const { answers, gaps } = checkAnswers(form, input.answers);
  if (gaps.length > 0) return error(400, 'incomplete', `Still needed: ${gaps.join(', ')}.`);

  if (kind === 'forwarder') {
    const profile = store as ForwarderProfile;
    let lane: FreightLane | undefined;
    let batteries: BatteryRule;
    if (input.quoteId) {
      // A parcel on the customer's own quote: its rate, its batteries, its warehouses.
      quote = await repository.getServiceWork<CustomQuote>(key, String(input.quoteId));
      if (!quote || quote.type !== 'quote' || quote.customerId !== user.id) return error(404, 'no_quote', 'No such quote.');
      if (!quoteIsUsable(quote) || !quote.offer) return error(409, 'quote_gone', 'That quote has expired or has not been priced yet.');
      lane = quote.route.laneId ? lanesOf(profile).find((row) => row.id === quote!.route.laneId) : undefined;
      subject = { id: lane?.id ?? quote.id, label: `${laneLabel(quote.route)} · ${FREIGHT_MODE_LABELS[quote.route.mode]?.label ?? quote.route.mode} · quote ${quote.number}` };
      rate = { ratePerKgMinor: quote.offer.ratePerKgMinor, minChargeKg: quote.offer.minChargeKg, volumetric: quote.offer.volumetric ?? lane?.volumetric ?? null, domesticPerKgMinor: lane?.domesticPerKgMinor ?? 0 };
      batteries = quote.offer.batteries;
      sendTo = quote.offer.warehouses.length ? quote.offer.warehouses : warehousesOf(lane, profile.warehouse);
    } else {
      lane = lanesOf(profile).find((row) => row.id === input.subjectId);
      if (!lane) return error(400, 'no_route', 'Pick one of the routes this forwarder runs.');
      subject = { id: lane.id, label: `${laneLabel(lane)} · ${lane.mode}` };
      option = (lane.products ?? []).find((row) => row.id === input.optionId) ?? null;
      rate = { ratePerKgMinor: lane.ratePerKgMinor, minChargeKg: lane.minChargeKg, volumetric: lane.volumetric ?? null, domesticPerKgMinor: lane.domesticPerKgMinor ?? 0 };
      batteries = batteryRuleOf(lane);
      sendTo = warehousesOf(lane, profile.warehouse);
    }
    const items = answerFor<ItemRow[]>(form, answers, 'items') ?? [];
    if (!batteryFits(batteries, batteryContentOf(answerFor(form, answers, 'battery')))) {
      return error(400, 'no_battery', batteries === 'none'
        ? 'This route does not carry anything with a battery.'
        : 'This route only carries batteries fitted inside an item - no loose batteries or power banks.');
    }
    const declared = (answerFor<number>(form, answers, 'declared_value') ?? 0) * 100
      || items.reduce((sum, row) => sum + row.qty * row.valueMinor, 0);
    const pickedPlan = livePlans(profile).find((row) => row.id === input.planId) ?? null;
    estimated = estimate({
      kind, lane: rate, option,
      weightKg: answerFor<number>(form, answers, 'weight') ?? 0,
      box: answerFor<Dimensions>(form, answers, 'dimensions'),
      pieces: items.reduce((sum, row) => sum + row.qty, 0),
      plan: pickedPlan, declaredMinor: declared, addons,
    });
    chargeableKg = estimated.chargeable?.kg ?? null;
    if (pickedPlan && (planIsFree(pickedPlan) || declared > 0)) {
      plan = { id: pickedPlan.id, name: pickedPlan.name, premiumMinor: estimated.premiumMinor, coverMinor: insuranceQuote(pickedPlan, declared).coverMinor };
      if (plan.premiumMinor > 0) coverDue = profile.coverPayment === 'upfront' ? 'upfront' : 'with_bill';
    }
  } else {
    const profile = store as ArtistProfile;
    if (profile.acceptingWork === false) return error(409, 'closed', 'This studio is not taking new work right now.');
    const offering = liveOfferings(profile).find((row) => row.id === input.subjectId);
    if (!offering) return error(400, 'no_service', 'Pick one of the services on the menu.');
    subject = { id: offering.id, label: offering.name };
    option = (offering.products ?? []).find((row) => row.id === input.optionId) ?? null;
    estimated = estimate({ kind, offering, option, addons });
  }

  const now = new Date().toISOString();
  const account = await repository.getUserById(user.id);
  const doc: ServiceRequest = {
    id: `req_${randomUUID()}`,
    type: 'request',
    storeId: key,
    kind,
    ownerId: owner.id,
    storeName: store.companyName,
    storeSlug: store.directorySlug,
    number: requestNumber(kind),
    origin: 'form',
    subject,
    option,
    customerId: user.id,
    customerName: account?.displayName ?? user.displayName,
    customerHandle: account?.username ?? null,
    fields: form,
    answers,
    title: subject?.label ?? '',
    description: '',
    plan,
    addons,
    external,
    // A forwarder's listed route needs no quote: the parcel is weighed and billed on arrival.
    billing: kind === 'forwarder' ? 'arrival' : 'quote',
    quoteId: quote?.id ?? null,
    quoteNumber: quote?.number ?? null,
    rate,
    ...(sendTo ? { sendTo } : {}),
    coverDue,
    coverPayment: null,
    inbound: null,
    bill: null,
    feeTerms: await termsFor(repository, kind, owner),
    estimateMinor: estimated.totalMinor,
    chargeableKg,
    quoteMinor: null,
    quoteNote: '',
    turnaroundDays: null,
    status: kind === 'forwarder' ? 'booked' : 'submitted',
    assigneeId: null,
    assigneeName: null,
    payment: null,
    tracking: null,
    review: null,
    history: [{
      at: now, by: user.id, byName: account?.displayName ?? user.displayName,
      note: external ? 'Filled in the store’s own form.'
        : quote?.offer ? `Booked a parcel on custom quote ${quote.number}: ${quoteTerms({ ...quote.offer, volumetric: rate?.volumetric ?? null }, rupeesOf)}${quote.offer.transitDaysMax ? ` · ${quote.offer.transitDaysMin}–${quote.offer.transitDaysMax} days` : ''}.`
        : kind === 'forwarder' ? 'Booked a parcel.' : 'Request sent.',
      status: kind === 'forwarder' ? 'booked' : 'submitted',
    }],
    createdAt: now,
    updatedAt: now,
  };
  // A tracking number used before is accepted, but both sides are told.
  const bookedAwb = awbOn(doc);
  const earlierBooked = bookedAwb ? await earlierWithAwb(repository, doc, bookedAwb) : [];
  if (earlierBooked.length > 0) doc.awbRepeat = { numbers: earlierBooked.map((row) => row.number).slice(0, 5), at: now };
  await repository.saveServiceWork(doc);
  if (quote) await changeWork<CustomQuote>(repository, key, quote.id, (row) => { row.used += 1; row.updatedAt = now; });
  await notify(repository, crewIds(owner, kind), {
    kind: 'service_store',
    title: `${kind === 'forwarder' ? 'Parcel booked' : `New request ${doc.number}`} · ${subject?.label ?? store.companyName}`,
    body: external
      ? `${doc.customerName} says they filled in your form.`
      : `${doc.customerName} sent the form${chargeableKg ? ` · about ${chargeableKg} kg` : ''}.`,
    link: consoleLink(doc),
  }, { except: user.id });
  if (doc.awbRepeat) {
    await notify(repository, crewIds(owner, kind), {
      kind: 'service_store', title: `Tracking number ${bookedAwb} was used before · ${doc.customerName}`,
      body: `It is already on ${doc.awbRepeat.numbers.join(', ')}. Check the box before you receive it.`, link: consoleLink(doc),
    }, { except: user.id });
    await reusedTracking(repository, doc);
    await notify(repository, [user.id], {
      kind: 'service_store', title: 'That tracking number was used before',
      body: `${bookedAwb} is already on another parcel at ${store.companyName}. Check you typed it right; they have been told too.`, link: customerLink(doc),
    });
  }
  return json(201, requestView(doc, 'customer', store, kind));
}

/** The tracking number a request is matched by: from "I've sent it", else the booking form. */
export function awbOn(row: Pick<ServiceRequest, 'inbound' | 'fields' | 'answers'>): string {
  return row.inbound?.awb || text(answerFor<string>(row.fields, row.answers, 'awb'), 60);
}

/** How a request is named in a message: a parcel by its tracking number, never by an internal number. */
/** A parcel given a tracking number already on another: counted once for the parcel. */
const reusedTracking = (repository: Repo, doc: ServiceRequest) => noteHabit(repository, doc.customerId, { kind: 'reused_tracking', ref: doc.id, link: customerLink(doc) });

export function refOf(row: ServiceRequest): string {
  if (row.kind !== 'forwarder') return row.number;
  const awb = awbOn(row);
  return awb ? `parcel ${awb}` : 'parcel';
}
const capFirst = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** Other requests at this store carrying the same tracking number (spaces, dashes and case ignored). */
async function earlierWithAwb(repository: Awaited<ReturnType<typeof getRepository>>, doc: ServiceRequest, awb: string) {
  const squash = (value: string) => value.toLowerCase().replace(/[\s-]+/g, '');
  const mine = squash(awb);
  if (!mine) return [];
  return (await repository.listServiceWork<ServiceRequest>(doc.storeId, 'request'))
    .filter((row) => row.id !== doc.id && squash(awbOn(row)) === mine);
}

/* ── A forwarder's own lots ──────────────────────────────────────────── */

function lotViews(lots: ParcelLot[], requests: ServiceRequest[]): ParcelLotView[] {
  return lots.map((lot) => {
    const parcels: LotParcel[] = requests.filter((row) => row.lotId === lot.id).map((row) => ({
      id: row.id, customerName: row.customerName, awb: awbOn(row), status: row.status, open: requestIsOpen(row),
      weightKg: row.bill?.weightKg ?? null, billMinor: row.bill?.totalMinor ?? null,
    }));
    return {
      lot, parcels,
      completed: Boolean(lot.completedAt) || (parcels.length > 0 && parcels.every((row) => !row.open)),
      billedMinor: parcels.reduce((sum, row) => sum + (row.billMinor ?? 0), 0),
      weighed: parcels.filter((row) => row.weightKg !== null).length,
      weightKg: Math.round(parcels.reduce((sum, row) => sum + (row.weightKg ?? 0), 0) * 100) / 100,
    };
  }).sort((a, b) => b.lot.createdAt.localeCompare(a.lot.createdAt));
}

/** GET /api/service-stores/forwarder/{ownerId}/parcel-lots */
async function listParcelLots(request: HttpRequest, _context: InvocationContext) {
  const found = await crewStore(request);
  if (found.refusal) return found.refusal;
  if (found.kind !== 'forwarder') return error(404, 'not_found', 'Only freight forwarders have parcel lots.');
  const [lots, requests] = await Promise.all([
    found.repository.listServiceWork<ParcelLot>(found.key, 'parcel_lot'),
    found.repository.listServiceWork<ServiceRequest>(found.key, 'request'),
  ]);
  return json(200, { lots: lotViews(lots, requests) });
}

/**
 * POST /api/service-stores/forwarder/{ownerId}/parcel-lots - make a lot from parcels.
 * POST /api/service-stores/forwarder/{ownerId}/parcel-lots/{lotId} - add, remove, rename, complete or reopen.
 */
async function changeParcelLots(request: HttpRequest, _context: InvocationContext) {
  const found = await crewStore(request);
  if (found.refusal) return found.refusal;
  if (found.kind !== 'forwarder') return error(404, 'not_found', 'Only freight forwarders have parcel lots.');
  const { repository, key, owner, user } = found;
  const input = await body<{ name?: string; add?: unknown; remove?: unknown; complete?: boolean; arrived?: boolean; stage?: string; text?: string; courier?: string; awb?: string }>(request);
  const ids = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((row): row is string => typeof row === 'string'))].slice(0, 200) : []);
  const now = new Date().toISOString();
  const lotId = request.params.lotId ?? '';
  let lot: ParcelLot;
  let awbMoved = false;
  if (lotId) {
    const existing = await repository.getServiceWork<ParcelLot>(key, lotId);
    if (!existing || existing.type !== 'parcel_lot') return error(404, 'not_found', 'No such lot.');
    lot = existing;
  } else {
    const name = text(input?.name, 80);
    if (!name) return error(400, 'no_name', 'Name the lot.');
    lot = { id: `lot_${randomUUID()}`, type: 'parcel_lot', storeId: key, ownerId: owner.id, number: parcelLotNumber(), name, completedAt: null, createdBy: user.id, createdAt: now, updatedAt: now };
  }
  const add = ids(input?.add);
  const remove = ids(input?.remove);
  if (!lotId && add.length === 0) return error(400, 'no_parcels', 'Pick at least one active parcel for the lot.');
  if (lotId && add.length > 0 && lot.completedAt && input?.complete !== false) return error(409, 'lot_done', 'That lot is completed. Reopen it to add parcels.');
  if (lotId && add.length > 0 && lot.arrivedAt) return error(409, 'lot_arrived', 'That lot has already arrived, so no more parcels can go in it.');
  if (lotId && add.length > 0 && (lot.stage === 'in_transit' || lot.stage === 'customs')) return error(409, 'lot_left', 'That lot has already left, so no more parcels can go in it.');
  if (lotId && lot.arrivedAt && (input?.stage !== undefined || remove.length > 0)) return error(409, 'lot_arrived', 'That lot has arrived: its parcels are now received and weighed one by one.');

  // The store's whole book, read once: it answers who is in the lot, and what the reply shows.
  const book = new Map((await repository.listServiceWork<ServiceRequest>(key, 'request')).map((row) => [row.id, row]));
  const rider = (id: string) => book.get(id) ?? null;
  /* Every change a parcel gets here, made in one write each: a parcel added
     and moved in the same press must not be written twice from two copies. */
  const changes = new Map<string, ((row: ServiceRequest) => void)[]>();
  const alter = (id: string, change: (row: ServiceRequest) => void) => {
    const row = book.get(id);
    if (row) change(row);
    changes.set(id, [...(changes.get(id) ?? []), change]);
  };
  const line = (row: ServiceRequest, byName: string, note: string) => {
    row.history = [...row.history, { at: now, by: user.id, byName, note, status: row.status }].slice(-80);
    row.updatedAt = now;
  };
  for (const id of add) {
    const parcel = rider(id);
    if (!parcel) return error(404, 'not_found', 'One of those parcels is gone.');
    if (!requestIsOpen(parcel)) return error(409, 'not_active', `${parcel.customerName}'s parcel is finished, so it cannot go in a lot.`);
    if (parcel.lotId === lot.id) continue;
    if (!canJoinLot(parcel)) return error(409, 'too_late_for_lot', `${parcel.customerName}'s parcel has already arrived, been billed or been sent out, so it cannot go in a lot.`);
    if (parcel.lotId) return error(409, 'in_a_lot', `${parcel.customerName}'s parcel is already in another lot. Take it out of that lot first.`);
    alter(id, (row) => {
      if (row.lotId && row.lotId !== lot.id) throw new StaleWriteError(`${row.customerName}'s parcel was just put in another lot.`);
      if (!canJoinLot(row)) throw new StaleWriteError(`${row.customerName}'s parcel just moved on, so it cannot go in a lot.`);
      row.lotId = lot.id;
      line(row, user.displayName, `Added to lot ${lot.name}.`);
    });
  }
  for (const id of remove) {
    if (rider(id)?.lotId !== lot.id) continue;
    alter(id, (row) => {
      if (row.lotId !== lot.id) return;
      row.lotId = null;
      row.lotArrivedAt = null;
      line(row, user.displayName, `Taken out of lot ${lot.name}.`);
    });
  }
  const riding = () => [...book.values()].filter((row) => row.lotId === lot.id && requestIsOpen(row));
  if (lotId) {
    const name = text(input?.name, 80);
    if (name) lot.name = name;
    if (input?.complete === true) lot.completedAt = lot.completedAt ?? now;
    if (input?.complete === false) lot.completedAt = null;
    if (input?.courier !== undefined || input?.awb !== undefined) {
      const awb = text(input.awb, 60);
      lot.tracking = awb ? { courier: text(input.courier, 60), awb } : null;
      awbMoved = true;
    }
  }
  // One step at a time: it cannot leave with a parcel the forwarder has not received, and cannot arrive before it left.
  if (lotId && (input?.arrived === true || (input?.stage !== undefined && ['in_transit', 'customs'].includes(input.stage)))) {
    const inside = riding();
    const waiting = inside.find((row) => row.billing === 'arrival' && ['booked', 'sent_in'].includes(row.status));
    if (waiting) return error(409, 'parcel_not_received', `${waiting.customerName}'s parcel has not been marked received at your warehouse yet. Receive it, or take it out of the lot.`);
    const left = lot.stage === 'in_transit' || lot.stage === 'customs' || (lot.updates ?? []).some((row) => row.stage === 'in_transit');
    if (input?.arrived === true && !left) return error(409, 'not_left', 'Mark the lot in transit before it arrives.');
    if (input?.stage === 'customs' && !left) return error(409, 'not_left', 'Mark the lot in transit before customs.');
  }
  // Moving the lot tells every customer with a parcel in it.
  let moved: LotUpdate | null = null;
  if (lotId && input?.arrived === true && !lot.arrivedAt) {
    // Arriving is the lot's last move: from here each parcel is marked received, weighed and billed on its own.
    lot.arrivedAt = now;
    lot.stage = 'arrived';
    lot.stageText = '';
    moved = { at: now, stage: 'arrived', text: '' };
    lot.updates = [...(lot.updates ?? []), moved].slice(-40);
  } else if (lotId && input?.stage !== undefined) {
    if (!(LOT_STAGES as readonly string[]).includes(input.stage) || input.stage === 'arrived') return error(400, 'bad_stage', 'Pick one of the stages. A lot arrives with “Mark arrived”.');
    const stage = input.stage as LotStage;
    const words = text(input.text, 140);
    if (stage === 'custom' && !words) return error(400, 'no_text', 'Write the update for your customers.');
    moved = { at: now, stage, text: stage === 'custom' ? words : '' };
    lot.stage = stage;
    lot.stageText = moved.text;
    lot.updates = [...(lot.updates ?? []), moved].slice(-40);
  }
  lot.updatedAt = now;
  await repository.saveServiceWork(lot);
  if (awbMoved && lot.tracking) {
    const tracking = [lot.tracking.courier, lot.tracking.awb].filter(Boolean).join(' ');
    for (const row of riding()) alter(row.id, (parcel) => line(parcel, found.store.companyName, `Lot AWB ${tracking} · ${lot.name}`));
  }
  const told = moved ? riding().filter((row) => row.customerId) : [];
  const label = lotStageLabel(lot);
  // The same move goes on each parcel's own timeline, so there is one tracking trail to follow.
  for (const row of told) {
    alter(row.id, (parcel) => {
      if (lot.stage === 'arrived') parcel.lotArrivedAt = now;
      // A parcel waiting at the origin warehouse leaves with its lot.
      if (lot.stage === 'in_transit' && parcel.billing === 'arrival' && parcel.status === 'received') parcel.status = 'in_progress';
      line(parcel, found.store.companyName, `${label} · ${lot.name}`);
    });
  }
  await mapLimit([...changes], 8, async ([id, steps]) => {
    const saved = await changeWork<ServiceRequest>(repository, key, id, (row) => { for (const step of steps) step(row); });
    if (saved) book.set(id, saved);
  });
  if (told.length > 0) {
    await notify(repository, [...new Set(told.map((row) => row.customerId as string))], {
      kind: 'service_store', title: `${found.store.companyName}: ${label}`,
      body: `${lot.stage === 'arrived' ? 'Your parcel has reached India in' : 'Your parcel is in'} ${lot.name}${lot.tracking ? ` · ${[lot.tracking.courier, lot.tracking.awb].filter(Boolean).join(' ')}` : ''}.`,
      link: `/services/mine`,
    });
  }
  const lots = await repository.listServiceWork<ParcelLot>(key, 'parcel_lot');
  const requests = [...book.values()];
  return json(lotId ? 200 : 201, { lots: lotViews(lots, requests), lotId: lot.id });
}

/**
 * GET /api/me/assigned-requests - the requests a team lead gave this person,
 * across every store they are on. Only stores they are still on: somebody
 * removed from a team stops seeing its work.
 */
async function assignedRequests(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const rows = await repository.listServiceRequestsAssignedTo(user.id);
  const ownerIds = [...new Set(rows.map((row) => row.ownerId))];
  const read = await mapLimit(ownerIds, 8, (id) => repository.getUserById(id));
  const owners = new Map(ownerIds.map((id, at) => [id, read[at]]));
  const visible: ServiceRequest[] = [];
  for (const row of rows) {
    const owner = owners.get(row.ownerId);
    if (owner && rightsIn(owner, row.kind, user.id).includes('work')) visible.push(row);
  }
  return json(200, {
    requests: visible.map((row) => ({ request: row, due: requestDueMinor(row), actions: requestActions(row, 'store') })),
  });
}
export const assignedRequestsRoute = handler(assignedRequests);

/** GET /api/me/service-requests - everything this person has asked stores for. */
async function myRequests(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const rows = await repository.listServiceRequestsBy(user.id);
  return json(200, {
    requests: rows.map((row) => ({
      request: row,
      actions: requestActions(row, 'customer'),
      due: requestDueMinor(row),
    })),
  });
}

/** Who is looking at a request, and from which side. */
async function requestFor(request: HttpRequest) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const found = await storeAt(repository, request.params.kind, request.params.ownerId);
  if (!found) return { refusal: error(404, 'not_found', 'No such request.') } as const;
  const doc = await repository.getServiceWork<ServiceRequest>(found.key, request.params.id ?? '');
  if (!doc || doc.type !== 'request') return { refusal: error(404, 'not_found', 'No such request.') } as const;
  const rights = rightsIn(found.owner, found.kind, user.id);
  const isCustomer = doc.customerId === user.id;
  // A payment link nobody has taken yet may be opened by whoever has it.
  const openLink = doc.origin === 'link' && !doc.customerId && rights.length === 0;
  const side: 'store' | 'customer' | null = rights.includes('work') ? 'store' : (isCustomer || openLink) ? 'customer' : null;
  if (!side) return { refusal: error(404, 'not_found', 'No such request.') } as const;
  // Taking an open link makes a new customer, so it is refused wherever a new one would be.
  if (openLink) {
    if (!isLive(found.store) || found.owner.suspended) return { refusal: error(404, 'not_found', 'This store is not taking work right now.') } as const;
    if (await messagesBlocked(found.owner.id, user.id, repository)) return { refusal: blockedHere() } as const;
  }
  return { refusal: null, user, repository, doc, side, ...found } as const;
}

/**
 * A parcel as a dispute sees it: who is raising (its customer, or someone on
 * the forwarder's team), who it is against, and how to name and open it.
 * Null when the person is neither side of it.
 */
export async function parcelForDispute(repository: Repo, storeId: string, id: string, userId: string) {
  const [kind, ownerId] = storeId.split(':');
  const found = await storeAt(repository, kind, ownerId);
  if (!found) return null;
  const doc = await repository.getServiceWork<ServiceRequest>(found.key, id);
  if (!doc || doc.type !== 'request') return null;
  const side: 'store' | 'customer' | null = rightsIn(found.owner, found.kind, userId).includes('work') ? 'store'
    : doc.customerId === userId ? 'customer' : null;
  if (!side || (side === 'store' && !doc.customerId)) return null;
  return {
    doc, side,
    againstId: side === 'customer' ? found.owner.id : doc.customerId!,
    excerpt: `${capFirst(refOf(doc))} · ${found.store.companyName} · ${doc.customerName} · ${statusLabel({ kind: found.kind, status: doc.status, billing: doc.billing }).label}`,
    link: `/services/requests/${found.kind}/${found.owner.id}/${doc.id}`,
  };
}

/** A bill that came to nothing counts as paid, so the parcel can go out. */
const nothingToPay = (at: string, by: string): NonNullable<ServiceRequest['payment']> =>
  ({ amountMinor: 0, reference: 'Nothing to pay', screenshotUrl: null, claimedAt: at, confirmedAt: at, confirmedBy: by });

/** GET /api/service-requests/{kind}/{ownerId}/{id} */
async function getRequest(request: HttpRequest, _context: InvocationContext) {
  const found = await requestFor(request);
  if (found.refusal) return found.refusal;
  // Where the lot this parcel rides in has got to, for either side to follow.
  const ridden = found.doc.lotId ? await found.repository.getServiceWork<ParcelLot>(found.doc.storeId, found.doc.lotId) : null;
  const lot: LotTrack | null = ridden && ridden.type === 'parcel_lot' ? {
    name: ridden.name, stage: ridden.stage ?? 'packing', label: lotStageLabel(ridden), tracking: ridden.tracking ?? null, updates: ridden.updates ?? [],
  } : null;
  return json(200, {
    ...requestView(found.doc, found.side, found.store, found.kind),
    ...await refundSide(found.repository, found.doc, found.side),
    lot,
    store: { name: found.store.companyName, slug: found.store.directorySlug, accent: found.store.accent ?? null, logoUrl: found.store.logoUrl ?? null },
    team: found.side === 'store' ? teamOf(found.owner, found.kind) : [],
  });
}

/**
 * POST /api/service-requests/{kind}/{ownerId}/{id}/act - one move.
 *
 * Who may make it is `REQUEST_MOVES`, the same table the screens draw their
 * buttons from, so a button never appears for a move the server refuses.
 */
async function actOnRequest(request: HttpRequest, _context: InvocationContext) {
  const found = await requestFor(request);
  if (found.refusal) return found.refusal;
  const { doc, side, user, repository, owner, kind, store } = found;
  const input = await body<{
    action?: RequestAction; quoteMinor?: number; days?: number; note?: string; reference?: string; amountMinor?: number;
    courier?: string; awb?: string; stars?: number; text?: string; assigneeId?: string | null;
    weightKg?: number; box?: Partial<Dimensions> | null; photoUrls?: unknown; added?: { label?: string; minor?: number }[];
    address?: unknown; useCredit?: boolean; screenshotUrl?: unknown;
    /** The price on the customer's screen when they accepted. */
    seenMinor?: number;
    /** An artist cancelling a ready piece: whether it goes back on sale. */
    restock?: boolean;
    /** The customer, about a refund: whether it arrived. */
    received?: boolean;
  }>(request);
  if (!input?.action || !(Object.hasOwn(REQUEST_MOVES, input.action) || Object.hasOwn(ARRIVAL_MOVES, input.action))) return error(400, 'invalid_action', 'Unknown move.');
  const action = input.action;
  if (!requestActions(doc, side).includes(action)) return error(409, 'not_now', 'That cannot be done on this request right now.');
  if (action === 'review' && workedForWhen(owner, user.id, kind, doc.createdAt)) return error(403, 'own_store', 'You work for this store, so you cannot rate it.');
  let actor = await repository.getUserById(user.id);
  const byName = actor?.displayName ?? user.displayName;
  const now = new Date().toISOString();
  const note = text(input.note, 500);
  let told: { to: 'customer' | 'store'; title: string; body: string } | null = null;
  // What this move does outside the request itself, done only once the request
  // is saved: a move that loses a race must leave nothing behind it.
  const after: (() => Promise<unknown>)[] = [];
  // The part of it that has to happen, whatever happens to this request: see `StudioMove`.
  const move: StudioMove = { ownerId: owner.id, storeId: doc.storeId, id: doc.id, at: now, by: user.id, piece: null, creditBack: [] };
  const creditBack = (paid: { creditMinor?: number; creditSpendId?: string }) => {
    if (paid.creditMinor && doc.customerId) move.creditBack.push({ userId: doc.customerId, storeId: creditStoreId(kind, doc.ownerId), spendId: paid.creditSpendId ?? doc.id });
  };
  // Credit taken before the request is saved: back again if the save is refused.
  let spending: { row: CreditSpend; job: { done: () => Promise<void> } } | null = null;
  // A payment the store says never came, counted by customer until it is confirmed.
  const denied = (part = '') => noteHabit(repository, owner.id, {
    kind: 'store_denied_payments', ref: part ? `${doc.id}:${part}` : doc.id, who: doc.customerId ?? doc.id, link: consoleLink(doc),
    detail: `The store is ${store.companyName}; the latest is ${doc.number}.`,
  });
  const label = (status: ServiceRequest['status']) => statusLabel({ kind, status, billing: doc.billing }).label;
  const rupees = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

  // Called off after paying with store credit the store had not confirmed yet: it goes back.
  const giveCreditBack = () => {
    const said = doc.payment;
    if (!said || said.confirmedAt || !said.creditMinor || !doc.customerId) return;
    creditBack(said);
    doc.payment = null;
  };

  switch (action) {
    case 'quote': {
      const quote = money(input.quoteMinor);
      if (!quote) return error(400, 'no_price', 'Give the price you are quoting.');
      doc.quoteMinor = quote;
      doc.quoteNote = note;
      doc.turnaroundDays = Math.max(0, Math.min(365, Math.round(Number(input.days) || 0))) || null;
      doc.status = 'quoted';
      told = { to: 'customer', title: `${store.companyName} quoted ${refOf(doc)}`, body: `${rupees(quote)}${note ? ` · ${note}` : ''}` };
      break;
    }
    case 'decline': {
      const agreed = AGREED.includes(doc.status);
      if (agreed && note.length < 4) return error(400, 'no_reason', 'Say why, so the customer knows where they stand.');
      if (doc.work === 'piece') {
        // Only the artist knows whether it can still be sold, so nothing is assumed.
        if (typeof input.restock !== 'boolean') return error(400, 'choose_stock', 'Say whether the piece goes back on sale.');
        move.piece = input.restock ? 'release' : 'withdraw';
      }
      if (holdsTheirPiece(doc)) {
        // Their own piece is at the studio: it goes home before the order is closed.
        const awb = text(input.awb, 60);
        if (!awb) return error(400, 'no_awb', `Send ${doc.customerName}'s piece back first, then give its tracking number.`);
        doc.tracking = { courier: text(input.courier, 60), awb, at: now };
      }
      const wasPaid = doc.status !== 'accepted';
      doc.status = agreed ? 'cancelled' : 'declined';
      giveCreditBack();
      const paid = paidSoFar(doc);
      if (agreed && paid.payments.length > 0 && doc.customerId) {
        const customerId = doc.customerId;
        doc.refund = newStudioRefund(paid.cashMinor, paid.creditMinor, note, now);
        // Store credit is given back here and now; only money has to be sent.
        for (const part of paid.payments) creditBack(part);
        const customer = await repository.getUserById(customerId);
        // They closed their account, and gave this up when they did.
        if (paid.cashMinor > 0 && !customer) doc.refund.givenUpAt = now;
        else if (paid.cashMinor > 0 && !customer?.reversalDetails) {
          doc.refund.askedAt = now;
          after.push(() => tellNeedsDetails(repository, customerId, store.companyName, refOf(doc), paid.cashMinor));
        }
        told = {
          to: 'customer', title: `${store.companyName} cancelled ${refOf(doc)}${paid.cashMinor > 0 ? ` and is returning ${rupees(paid.cashMinor)}` : ''}`,
          body: [note.replace(/[.\s]*$/, '.'), paid.creditMinor > 0 && `${rupees(paid.creditMinor)} of store credit is back with you.`,
            doc.tracking && `Your piece is on its way back: ${[doc.tracking.courier, doc.tracking.awb].filter(Boolean).join(' ')}.`,
            wasPaid && !doc.work && !doc.tracking && 'Do not send your piece. If it is already on its way, message them.'].filter(Boolean).join(' '),
        };
        break;
      }
      told = { to: 'customer', title: `${store.companyName} ${agreed ? 'cancelled' : 'declined'} ${refOf(doc)}`, body: `${note || 'They cannot take this one.'}${coverToReturnMinor(doc) > 0 ? ` They owe you ${rupees(coverToReturnMinor(doc))} back for the cover.` : ''}` };
      break;
    }
    case 'accept':
      if (input.seenMinor !== undefined && Math.round(Number(input.seenMinor)) !== requestDueMinor(doc)) {
        return error(409, 'price_changed', `The price is now ${rupees(requestDueMinor(doc))}. Check it and accept again.`);
      }
      if (!doc.customerId) {
        doc.customerId = user.id;
        doc.customerName = byName;
        doc.customerHandle = actor?.username ?? null;
      }
      doc.status = 'accepted';
      told = { to: 'store', title: `${doc.customerName} accepted ${refOf(doc)}`, body: 'They will pay next.' };
      break;
    case 'address': {
      const next = withDelivery(doc, input.address);
      if (!next.ok) return error(400, 'no_address', 'Give the full delivery address: name, phone, street, city and PIN code.');
      doc.fields = next.fields;
      doc.answers = next.answers;
      const where = deliveryOf(doc);
      told = { to: 'store', title: `${doc.customerName} changed the delivery address on ${refOf(doc)}`, body: where ? addressLine(where) : '' };
      break;
    }
    case 'pay': {
      // A parcel billed on arrival goes out for delivery once paid, so it has to know where to.
      if (input.address !== undefined && input.address !== null) {
        const next = withDelivery(doc, input.address);
        if (!next.ok) return error(400, 'no_address', 'Give the full delivery address: name, phone, street, city and PIN code.');
        doc.fields = next.fields;
        doc.answers = next.answers;
      }
      if (needsDelivery(doc)) return error(400, 'no_address', 'Add where it should be delivered before you pay.');
      // Checked before any credit is touched: a refusal here must cost nothing.
      const left = requestLeftMinor(doc);
      if (left <= 0 && doc.billing === 'arrival') {
        // A bill that came to nothing: there is no transfer to check, so it is settled.
        doc.payment = nothingToPay(now, user.id);
        doc.status = 'paid';
        told = { to: 'store', title: `Nothing to pay on ${refOf(doc)}`, body: 'Send it out for delivery next.' };
        break;
      }
      if (left <= 0) return error(409, 'nothing_due', 'There is nothing left to pay on this.');
      const amount = Math.min(left, money(input.amountMinor) || left);
      if (amount < smallestPartMinor(doc)) return error(400, 'too_little', `Pay at least ${rupees(smallestPartMinor(doc))} at a time.`);
      const shot = input.screenshotUrl ? await keepUploadedProof(input.screenshotUrl, requestProof(doc), user.id) : null;
      if (input.screenshotUrl && !shot) return error(400, 'bad_photo', 'That screenshot did not upload properly - attach it again.');
      if (shot) after.push(() => dropPublicCopy(input.screenshotUrl, user.id));
      const storeCredit = creditStoreId(kind, doc.ownerId);
      // Credit taken for a payment on this that was cut short: it goes back before it is counted again.
      const known = new Set([...(doc.paidParts ?? []), ...(doc.payment ? [doc.payment] : [])].map((part) => part.creditSpendId));
      const loose = (actor?.storeCredits ?? []).flatMap((row) => row.spends)
        .filter((row) => row.orderId.startsWith(`${doc.id}#`) && !known.has(row.orderId));
      if (loose.some((row) => Date.now() - Date.parse(row.at) < PAYING_MS)) {
        return error(409, 'still_paying', 'Your last payment is still being recorded. Wait half a minute, then try again.');
      }
      for (const row of loose) await unspendStoreCredit(repository, user.id, storeCredit, row.orderId);
      if (loose.length > 0) actor = await repository.getUserById(user.id);
      const kept = input.useCredit === false ? 0 : (actor?.storeCredits ?? [])
        .filter((row) => row.storeId === storeCredit).reduce((sum, row) => sum + storeCreditLeft(row), 0);
      if (!shot && kept < amount) return error(400, 'no_screenshot', 'Attach a screenshot of the transfer. The transaction reference is optional.');
      // Credit the store gave this customer comes off first, on its own.
      const spendId = `${doc.id}#${randomUUID().slice(0, 8)}`;
      if (kept > 0) {
        const row = { userId: user.id, storeId: storeCredit, spendId };
        spending = { row, job: await writeAhead(repository, 'studio-credit', { storeId: doc.storeId, id: doc.id, row } satisfies StudioCreditJob) };
      }
      const credit = kept <= 0 ? 0
        : await spendStoreCredit(repository, user.id, storeCredit, amount, { orderId: spendId, itemName: `${doc.number} · ${doc.title || doc.storeName}` });
      const reference = text(input.reference, 80) || (credit >= amount ? 'Store credit' : null);
      doc.payment = { amountMinor: amount, ...(credit > 0 ? { creditMinor: credit, creditSpendId: spendId } : {}), reference, screenshotUrl: shot, claimedAt: now, confirmedAt: null, confirmedBy: null };
      told = {
        to: 'store',
        title: `${doc.customerName} says they paid ${refOf(doc)}`,
        body: `${amount < left ? `Part payment: ${rupees(amount)} of ${rupees(left)}` : `${rupees(amount)}`}${credit > 0 ? ` (${rupees(credit)} from store credit)` : ''}${doc.payment.reference ? ` · ref ${doc.payment.reference}` : ''} — check and confirm.`,
      };
      break;
    }
    case 'reject_payment': {
      const said = doc.payment!;
      after.push(() => denied());
      // Store credit taken for it goes back: the customer pays the whole amount again.
      creditBack(said);
      doc.payment = null;
      // They thought it was paid, so they get their time to pay again.
      if (doc.work === 'piece') doc.holdUntil = holdEnds();
      told = {
        to: 'customer', title: `Payment not received · ${refOf(doc)}`,
        body: `${doc.storeName} has not received your ${rupees(said.amountMinor)}${said.reference ? ` (ref ${said.reference})` : ''}.${note ? ` "${note}"` : ''} Check the transfer and pay again, or ask them in their channel.`,
      };
      break;
    }
    case 'reject_cover': {
      const said = doc.coverPayment!;
      after.push(() => denied('cover'));
      doc.coverPayment = null;
      // After the bill there is no "before you send it" left to pay it in: it joins the bill.
      const billed = coverOntoBill(doc);
      const over = doc.status === 'cancelled' || doc.status === 'declined';
      told = {
        to: 'customer', title: `Cover payment not received · ${refOf(doc)}`,
        body: `${doc.storeName} has not received your ${rupees(said.amountMinor)} for the cover.${note ? ` "${note}"` : ''} ${over
          ? 'If you did send it, show them the transfer in their channel.'
          : billed ? `It is on your bill now, which comes to ${rupees(doc.bill!.totalMinor)}. Check the transfer, then pay what is left.` : 'Check the transfer and pay again.'}`,
      };
      break;
    }
    case 'return_cover': {
      const back = coverToReturnMinor(doc);
      const reference = text(input.reference, 80) || null;
      doc.coverPayment = { ...doc.coverPayment!, returnedAt: now, returnedReference: reference };
      told = {
        to: 'customer', title: `${rupees(back)} sent back · ${refOf(doc)}`,
        body: `${store.companyName} returned what you paid for the cover${reference ? ` (ref ${reference})` : ''}. Check your account; if it has not come, ask them in their channel or raise a dispute.`,
      };
      break;
    }
    case 'ask_details': {
      const asked = await askForDetails(repository, doc.refund!, doc.customerId!, now);
      if ('refusal' in asked) return error(...asked.refusal);
      doc.refund = asked.refund;
      after.push(() => tellNeedsDetails(repository, doc.customerId!, store.companyName, refOf(doc), asked.refund.amountMinor));
      break;
    }
    case 'send_refund': {
      const sent = await sendRefund(repository, doc.refund!, doc.customerId!, requestProof(doc), user.id, { reference: text(input.reference, 80), screenshotUrl: input.screenshotUrl }, now);
      if ('refusal' in sent) return error(...sent.refusal);
      doc.refund = sent.refund;
      // Sent: a warning for an overdue one can lift.
      after.push(sent.sent, () => checkBehaviour(repository, owner.id));
      told = {
        to: 'customer', title: `${store.companyName} sent back ${rupees(sent.refund.amountMinor)}`,
        body: `${capFirst(refOf(doc))}${sent.refund.reference ? ` · ref ${sent.refund.reference}` : ''} · tell them whether it arrived`,
      };
      break;
    }
    case 'refund_answer': {
      if (typeof input.received !== 'boolean') return error(400, 'invalid_request', 'Say whether the money arrived.');
      if (!input.received && doc.refund!.answer === 'not_received') return error(409, 'not_now', 'You have already said it has not arrived.');
      doc.refund = { ...doc.refund!, answer: input.received ? 'received' : 'not_received', answeredAt: now };
      told = input.received
        ? { to: 'store', title: `${doc.customerName} got the refund for ${refOf(doc)}`, body: 'Nothing more to do.' }
        : { to: 'store', title: `${doc.customerName} says the refund for ${refOf(doc)} has not arrived`, body: `Check your ${rupees(doc.refund.amountMinor)} transfer, and send it again if it failed.` };
      break;
    }
    case 'confirm_payment': {
      after.push(() => forgetHabit(repository, owner.id, 'store_denied_payments', doc.id));
      const paidNow = { ...doc.payment!, confirmedAt: now, confirmedBy: user.id };
      if (paidNow.amountMinor < requestLeftMinor(doc)) {
        // Part of it: counted, and the rest is still owed before anything moves.
        doc.paidParts = [...(doc.paidParts ?? []), paidNow];
        doc.payment = null;
        told = {
          to: 'customer', title: `${rupees(paidNow.amountMinor)} received · ${refOf(doc)}`,
          body: `${rupees(requestLeftMinor(doc))} left to pay before ${store.companyName} goes on.`,
        };
        break;
      }
      doc.payment = paidNow;
      doc.status = 'paid';
      // A ready piece is sold the moment its money is in.
      if (doc.work === 'piece') {
        move.piece = 'sold';
        if (doc.customerId && doc.piece) after.push(() => settlePieceHolds(repository, doc.customerId!, doc.piece!.id, doc.piece!.title));
      }
      told = {
        to: 'customer', title: `Payment confirmed · ${refOf(doc)}`,
        body: doc.work === 'piece' ? `${store.companyName} will pack it and send the tracking number.`
          : doc.work === 'commission' ? `${store.companyName} will start on it — you will see each step here.`
          : doc.billing === 'arrival' ? 'Your package will be dispatched next.' : kind === 'forwarder' ? 'Send your parcel to the warehouse.' : 'Send your piece to the studio.',
      };
      break;
    }
    case 'send_in': {
      // The tracking number is how the warehouse matches the box to this customer.
      const awb = text(input.awb, 60) || text(answerFor<string>(doc.fields, doc.answers, 'awb'), 60);
      if (!awb) return error(400, 'no_awb', 'Give the tracking number on the box - the warehouse matches your parcel by it.');
      doc.inbound = { courier: text(input.courier, 60) || text(answerFor<string>(doc.fields, doc.answers, 'origin_courier'), 60), awb, at: now };
      doc.status = 'sent_in';
      // A number used before is accepted (couriers do reuse them, and people mistype), but both sides are told.
      const earlier = await earlierWithAwb(repository, doc, awb);
      doc.awbRepeat = earlier.length > 0 ? { numbers: earlier.map((row) => row.number).slice(0, 5), at: now } : null;
      told = { to: 'store', title: `${doc.customerName} sent ${refOf(doc)} to your warehouse`, body: [doc.inbound.courier, doc.inbound.awb].filter(Boolean).join(' ') || 'No tracking number given.' };
      if (doc.awbRepeat) {
        after.push(() => reusedTracking(repository, doc));
        told = { ...told, title: `Tracking number ${awb} was used before · ${doc.customerName}`, body: `It is already on ${doc.awbRepeat.numbers.join(', ')}. Check the box before you receive it.` };
        if (doc.customerId) {
          after.push(() => notify(repository, [doc.customerId], {
            kind: 'service_store', title: `That tracking number was used before`,
            body: `${awb} is already on another parcel at ${store.companyName}. Check you typed it right; they have been told too.`, link: customerLink(doc),
          }));
        }
      }
      break;
    }
    case 'bill': {
      const weightKg = Math.round(Math.min(10_000, Math.max(0, Number(input.weightKg) || 0)) * 100) / 100;
      if (!weightKg) return error(400, 'no_weight', 'Give the weight the scale shows.');
      const photoUrls = await ownPhotos(input.photoUrls ?? [], 4);
      if (photoUrls === null || photoUrls.length === 0) return error(400, 'no_photo', 'Add a photo of the parcel on the scale.');
      const rawBox = input.box ?? null;
      const box = rawBox && Number(rawBox.l) > 0 && Number(rawBox.w) > 0 && Number(rawBox.h) > 0
        ? { l: Math.min(500, Number(rawBox.l)), w: Math.min(500, Number(rawBox.w)), h: Math.min(500, Number(rawBox.h)) } : null;
      const added = (Array.isArray(input.added) ? input.added : []).slice(0, 6)
        .map((row) => ({ label: text(row?.label, 60), minor: Math.max(-100_000_000, Math.min(100_000_000, Math.round(Number(row?.minor) || 0))) }))
        .filter((row) => row.label && row.minor);
      const priced = billFor(doc, weightKg, box, added);
      // Cover paid up front was in the estimate but is not on the bill.
      const upfront = doc.coverDue === 'upfront' && doc.coverPayment ? doc.plan?.premiumMinor ?? 0 : 0;
      // Booked without a weight, the estimate was only the minimum: nothing fair to compare with.
      const guessed = Boolean(answerFor<number>(doc.fields, doc.answers, 'weight')) || Boolean(answerFor<Dimensions>(doc.fields, doc.answers, 'dimensions'));
      const over = guessed ? overEstimatePct(doc.estimateMinor, priced.totalMinor + upfront) : null;
      const { billTellPct, billFarPct } = (await loadPricing(repository)).limits;
      const overPct = over !== null && billTellPct > 0 && over >= billTellPct ? over : null;
      if (over !== null && over >= billFarPct) {
        after.push(() => noteHabit(repository, owner.id, { kind: 'bill_over_estimate', ref: doc.id, who: doc.customerId ?? doc.id, link: consoleLink(doc) }));
      } else after.push(() => forgetHabit(repository, owner.id, 'bill_over_estimate', doc.id));
      doc.bill = { weightKg, box, ...priced, overPct, photoUrls, note, at: now, byName, quote: billQuote(doc) };
      doc.chargeableKg = priced.chargeableKg;
      // Never paid up front, the cover is a line on this bill and is asked for once.
      if (doc.coverDue === 'upfront' && !doc.coverPayment) doc.coverDue = 'with_bill';
      doc.status = 'billed';
      if (priced.totalMinor <= 0) {
        doc.payment = nothingToPay(now, user.id);
        doc.status = 'paid';
        const going = deliveryOf(doc);
        told = {
          to: 'customer', title: `${capFirst(refOf(doc))} arrived · nothing to pay`,
          body: `Weighed ${weightKg} kg. ${going ? `It goes out to ${addressLine(going)} next.` : 'Add where it should be delivered so they can send it.'}`,
        };
        break;
      }
      const where = deliveryOf(doc);
      told = {
        to: 'customer', title: `${capFirst(refOf(doc))} arrived · ${rupees(priced.totalMinor)} to pay`,
        body: `Weighed ${weightKg} kg${priced.by !== 'actual' ? ` (billed ${priced.chargeableKg} kg ${priced.by})` : ''}. `
          + (overPct ? `That is ${overPct}% above the ${rupees(doc.estimateMinor)} estimate; ask them why before you pay if it looks wrong. ` : '')
          + (where
            ? `Delivering to: ${addressLine(where)}. Need it somewhere else? Change it before you pay.`
            : 'No delivery address yet - add it when you pay.'),
      };
      break;
    }
    case 'pay_cover': {
      const amount = coverOwedMinor(doc);
      const coverShot = await keepUploadedProof(input.screenshotUrl, requestProof(doc), user.id);
      if (!coverShot) return error(400, input.screenshotUrl ? 'bad_photo' : 'no_screenshot', input.screenshotUrl ? 'That screenshot did not upload properly - attach it again.' : 'Attach a screenshot of the transfer.');
      after.push(() => dropPublicCopy(input.screenshotUrl, user.id));
      doc.coverPayment = { amountMinor: amount, reference: text(input.reference, 80) || null, screenshotUrl: coverShot, claimedAt: now, confirmedAt: null, confirmedBy: null };
      told = { to: 'store', title: `${doc.customerName} paid the cover on ${refOf(doc)}`, body: `${rupees(amount)}${doc.coverPayment.reference ? ` · ref ${doc.coverPayment.reference}` : ''} — check and confirm.` };
      break;
    }
    case 'confirm_cover':
      after.push(() => forgetHabit(repository, owner.id, 'store_denied_payments', `${doc.id}:cover`));
      doc.coverPayment = { ...doc.coverPayment!, confirmedAt: now, confirmedBy: user.id };
      told = coverToReturnMinor(doc) > 0
        ? { to: 'customer', title: `Cover payment received · ${refOf(doc)}`, body: `This was called off, so ${store.companyName} owes you ${rupees(coverToReturnMinor(doc))} back.` }
        : { to: 'customer', title: `Cover confirmed · ${refOf(doc)}`, body: 'Your parcel is covered.' };
      break;
    case 'land':
      doc.status = 'arrived';
      told = { to: 'customer', title: `${capFirst(refOf(doc))}: ${label('arrived')}`, body: note || `${store.companyName} will weigh it and send the bill.` };
      break;
    case 'review_customer': {
      const stars = Math.round(Number(input.stars));
      if (!(stars >= 1 && stars <= 5)) return error(400, 'no_stars', 'Pick one to five stars.');
      const wrongWords = reviewTextProblem(typeof input.text === 'string' ? input.text : '');
      if (wrongWords) return error(400, 'invalid_review', wrongWords);
      doc.customerReview = { stars, text: cleanReviewText(String(input.text), 1000), at: now };
      told = { to: 'customer', title: `${store.companyName} rated you ${'★'.repeat(stars)}`, body: doc.customerReview.text || `For ${refOf(doc)}.` };
      break;
    }
    case 'receive':
    case 'start':
      doc.status = action === 'receive' ? 'received' : 'in_progress';
      told = { to: 'customer', title: `${capFirst(refOf(doc))}: ${label(doc.status)}`, body: note || store.companyName };
      break;
    case 'ship': {
      const awb = text(input.awb, 60);
      if (!awb) return error(400, 'no_awb', 'Give the tracking number.');
      if (doc.billing === 'arrival' && needsDelivery(doc)) return error(409, 'no_address', `${doc.customerName} has not added a delivery address yet. Ask them for it first.`);
      doc.tracking = { courier: text(input.courier, 60), awb, at: now };
      doc.status = 'shipped';
      told = kind === 'forwarder' || doc.work
        ? { to: 'customer', title: `Package dispatched · ${refOf(doc)}`, body: `${doc.tracking.courier ? `${doc.tracking.courier} · ` : ''}tracking ${awb}` }
        : { to: 'customer', title: `${capFirst(refOf(doc))}: ${label('shipped')}`, body: `${doc.tracking.courier ? `${doc.tracking.courier} ` : ''}${awb}` };
      break;
    }
    case 'deliver':
      if (shipsHome(doc)) {
        // The forwarder's word, not the customer's: it closes nothing, and asks them.
        doc.storeDeliveredAt = now;
        const closes = parcelClosesAt(doc);
        told = {
          to: 'customer', title: `${store.companyName} says ${refOf(doc)} was delivered - did you get it?`,
          body: `Tap "I received it" once it is with you, or "Not received yet" if it has not come.${closes ? ` If you say nothing it counts as delivered on ${shortDate(closes)}.` : ''}`,
        };
        break;
      }
      // falls through: elsewhere the store's "complete" finishes the job.
    case 'complete':
      doc.status = 'delivered';
      forgetPageStats(kind, owner.id);
      told = action === 'deliver'
        ? { to: 'customer', title: `${capFirst(refOf(doc))}: ${label('delivered')}`, body: `Tell others how it went — rate ${store.companyName}.` }
        : { to: 'store', title: `${doc.customerName} got ${refOf(doc)}`, body: `Marked as received. Rate ${doc.customerName} too.` };
      break;
    case 'not_received': {
      const sentAt = doc.tracking?.at ?? now;
      const days = Math.max(0, Math.floor((Date.parse(now) - Date.parse(sentAt)) / 86_400_000));
      doc.notReceived = [...(doc.notReceived ?? []), { at: now, daysSinceDispatch: days }];
      doc.closeExtraDays = (doc.closeExtraDays ?? 0) + NOT_RECEIVED_EXTRA_DAYS;
      doc.receiptAskedAt = now;
      after.push(() => noteHabit(repository, owner.id, { kind: 'parcels_not_received', ref: doc.id, who: doc.customerId ?? doc.id, detail: `The store is ${store.companyName}; the latest is ${doc.number}.` }));
      const closes = parcelClosesAt(doc);
      told = {
        to: 'store', title: `${doc.customerName} has not received ${refOf(doc)} yet`,
        body: `It's been ${days} ${days === 1 ? 'day' : 'days'} since dispatch${doc.tracking?.awb ? ` (${[doc.tracking.courier, doc.tracking.awb].filter(Boolean).join(' ')})` : ''}. Check with the courier.${closes ? ` It now stays open until ${shortDate(closes)}.` : ''}`,
      };
      break;
    }
    case 'cancel': {
      doc.status = 'cancelled';
      giveCreditBack();
      told = {
        to: 'store', title: `${doc.customerName} ${kind === 'artist' ? 'withdrew' : 'cancelled'} ${refOf(doc)}`,
        body: coverToReturnMinor(doc) > 0 ? `${note ? `${note} ` : ''}They paid ${rupees(coverToReturnMinor(doc))} for the cover: send it back and mark it returned.`
          : doc.coverPayment && !doc.coverPayment.confirmedAt ? `${note ? `${note} ` : ''}They say they paid ${rupees(doc.coverPayment.amountMinor)} for the cover: check whether it arrived.`
          : note || 'Nothing more to do.',
      };
      break;
    }
    case 'review': {
      const stars = Math.round(Number(input.stars));
      if (!(stars >= 1 && stars <= 5)) return error(400, 'no_stars', 'Pick one to five stars.');
      const wrongWords = reviewTextProblem(typeof input.text === 'string' ? input.text : '');
      if (wrongWords) return error(400, 'invalid_review', wrongWords);
      const reviewPhotos = await ownPhotos(input.photoUrls ?? [], REVIEW_PHOTO_MAX);
      if (reviewPhotos === null) return error(400, 'invalid_review', `Up to ${REVIEW_PHOTO_MAX} photos, uploaded here.`);
      doc.review = { stars, text: cleanReviewText(String(input.text), 1000), at: now, ...(reviewPhotos.length ? { photoUrls: reviewPhotos } : {}) };
      after.push(() => claimPhotos(reviewPhotos, `service_review:${doc.id}`));
      after.push(() => tipReviewer(repository, user.id, stars));
      forgetPageStats(kind, owner.id);
      told = { to: 'store', title: `${stars}★ for ${refOf(doc)}`, body: doc.review.text || `${doc.customerName} rated it.` };
      break;
    }
    case 'assign': {
      const team = teamOf(owner, kind);
      const who = input.assigneeId ? team.find((row) => row.userId === input.assigneeId) : null;
      if (input.assigneeId && !who) return error(400, 'not_on_team', 'Assign it to somebody on the team.');
      doc.assigneeId = who?.userId ?? null;
      doc.assigneeName = who?.name ?? null;
      if (who && who.userId !== user.id) {
        after.push(() => notify(repository, [who.userId], { kind: 'service_store', title: `${capFirst(refOf(doc))} is yours`, body: `${byName} assigned it to you.`, link: consoleLink(doc) }));
      }
      break;
    }
  }

  const done: Partial<Record<RequestAction, string>> = {
    quote: `Quoted ${rupeesOf(doc.quoteMinor ?? 0)}`,
    decline: doc.status === 'cancelled' ? 'Cancelled' : 'Declined', accept: 'Accepted the quote', cancel: kind === 'artist' ? 'Withdrawn' : 'Cancelled',
    pay: `Paid ${rupeesOf(doc.payment?.amountMinor ?? 0)}${doc.payment?.reference ? ` (ref ${doc.payment.reference})` : ''}`,
    confirm_payment: doc.payment ? 'Confirmed the payment arrived'
      : `Confirmed a part payment of ${rupees(doc.paidParts?.at(-1)?.amountMinor ?? 0)} arrived · ${rupees(requestLeftMinor(doc))} left`,
    reject_payment: 'Said the payment has not arrived',
    ask_details: 'Asked where to send the refund',
    send_refund: `Sent back ${rupees(doc.refund?.amountMinor ?? 0)}${doc.refund?.reference ? ` (ref ${doc.refund.reference})` : ''}`,
    refund_answer: doc.refund?.answer === 'received' ? 'Confirmed the refund arrived' : 'Said the refund has not arrived',
    reject_cover: 'Said the cover payment has not arrived',
    send_in: `Sent it to the warehouse${doc.inbound?.awb ? ` · ${[doc.inbound.courier, doc.inbound.awb].filter(Boolean).join(' ')}` : ''}${doc.awbRepeat ? ' · tracking number already used on another request' : ''}`,
    bill: `Weighed ${doc.bill?.weightKg ?? ''} kg · bill ${rupees(doc.bill?.totalMinor ?? 0)}`,
    return_cover: `Sent back the ${rupees(doc.coverPayment?.amountMinor ?? 0)} paid for the cover${doc.coverPayment?.returnedReference ? ` (ref ${doc.coverPayment.returnedReference})` : ''}`,
    pay_cover: `Paid the cover ${rupees(doc.coverPayment?.amountMinor ?? 0)}${doc.coverPayment?.reference ? ` (ref ${doc.coverPayment.reference})` : ''}`,
    confirm_cover: 'Confirmed the cover payment arrived',
    address: 'Changed the delivery address',
    complete: 'Confirmed they received it',
    not_received: `Said it has not arrived yet (${doc.notReceived?.at(-1)?.daysSinceDispatch ?? 0} days since dispatch)${parcelClosesAt(doc) ? `. It stays open until ${shortDate(parcelClosesAt(doc)!)}` : ''}`, review: `Rated it ${doc.review?.stars ?? ''}★`,
    land: 'Marked received in India', review_customer: `Rated the customer ${doc.customerReview?.stars ?? ''}★`,
    ...(doc.work ? { start: 'Started making it' } : {}),
    ship: `Shipped${doc.tracking ? ` · ${[doc.tracking.courier, doc.tracking.awb].filter(Boolean).join(' ')}` : ''}`,
  };
  if (action === 'deliver' && shipsHome(doc)) done.deliver = 'Marked it delivered - waiting for the customer to confirm they received it';
  const words = action === 'assign'
    ? (doc.assigneeName ? `Assigned to ${doc.assigneeName}.` : 'Unassigned.')
    : `${done[action] ?? label(doc.status)}${note && action !== 'quote' ? ` — ${note}` : ''}.`;
  doc.history = [...doc.history, { at: now, by: user.id, byName, note: words, status: doc.status }].slice(-80);
  doc.updatedAt = now;
  const save = () => repository.saveServiceWork(doc);
  try {
    if (move.piece || move.creditBack.length > 0) await seeThrough(repository, 'studio-move', move, save, () => carryOut(repository, move));
    else await save();
  } catch (err) {
    // Not saved, so credit taken for it goes back. It may have been, after some
    // failures, so that is looked at first - by the clock, if not even that can be done now.
    if (spending) await finishStudioCredit(repository, { storeId: doc.storeId, id: doc.id, row: spending.row }).then(spending.job.done).catch(() => undefined);
    throw err;
  }
  await spending?.job.done();
  // The move is saved: what follows it is done as far as it can be, and never
  // told to them as a move that did not happen.
  for (const step of after) {
    try {
      await step();
    } catch (err) {
      logError('A step after a request moved did not finish', err, { request: doc.id, action });
    }
  }

  if (told) {
    const audience = told.to === 'customer' ? [doc.customerId] : crewIds(owner, kind);
    await notify(repository, audience, {
      kind: 'service_store', title: told.title, body: told.body,
      link: told.to === 'customer' ? customerLink(doc) : consoleLink(doc),
    }, { except: user.id });
  }
  return json(200, { ...requestView(doc, side, store, kind), ...await refundSide(repository, doc, side), team: side === 'store' ? teamOf(owner, kind) : [] });
}

/** Store credit spent on a request, by the name it was spent under. */
interface CreditSpend { userId: string; storeId: string; spendId: string }

/**
 * What one move on a request changes elsewhere: the piece in the studio's
 * collection, and credit back in the customer's wallet. Written down with the
 * move, so that one cut short leaves neither a piece reserved for nobody nor
 * credit that is gone. The move is its line on the request's history.
 */
export interface StudioMove {
  ownerId: string; storeId: string; id: string; at: string; by: string;
  piece: 'sold' | 'release' | 'withdraw' | null;
  creditBack: CreditSpend[];
}

/** Both look at what is there first, so this may run again. */
const carryOut = (repository: Repo, move: StudioMove, request?: ServiceRequest) => everyStep([
  async () => {
    const doc = move.piece ? request ?? await repository.getServiceWork<ServiceRequest>(move.storeId, move.id) : null;
    if (doc) await settlePiece(repository, move.ownerId, doc, move.piece!);
  },
  ...move.creditBack.map((row) => () => unspendStoreCredit(repository, row.userId, row.storeId, row.spendId)),
]);

/** The clock's half of a move that was cut short. */
export async function finishStudioMove(repository: Repo, move: StudioMove): Promise<void> {
  const doc = await repository.getServiceWork<ServiceRequest>(move.storeId, move.id);
  if (doc?.history.some((line) => line.at === move.at && line.by === move.by)) await carryOut(repository, move, doc);
}

export interface StudioCreditJob { storeId: string; id: string; row: CreditSpend }

/** How long a payment may take to be recorded before the credit taken for it counts as left behind. */
const PAYING_MS = 25_000;

/** Credit taken to pay for a request that was then never saved as paid with it goes back. */
export async function finishStudioCredit(repository: Repo, { storeId, id, row }: StudioCreditJob): Promise<void> {
  const doc = await repository.getServiceWork<ServiceRequest>(storeId, id);
  if (!doc || !JSON.stringify(doc).includes(row.spendId)) await unspendStoreCredit(repository, row.userId, row.storeId, row.spendId);
}

export interface PieceHeldJob { ownerId: string; storeId: string; id: string; pieceId: string }

/** A piece held for a purchase that was never saved goes back on sale. */
export async function finishPieceHeld(repository: Repo, job: PieceHeldJob): Promise<void> {
  if (await repository.getServiceWork<ServiceRequest>(job.storeId, job.id)) return;
  await settlePiece(repository, job.ownerId, { id: job.id, piece: { id: job.pieceId } }, 'release');
}

/* ── The team's side ─────────────────────────────────────────────────── */

async function crewStore(request: HttpRequest) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const found = await storeAt(repository, request.params.kind, request.params.ownerId);
  if (!found) return { refusal: error(404, 'not_found', 'No such store.') } as const;
  if (!rightsIn(found.owner, found.kind, user.id).includes('work')) {
    return { refusal: error(403, 'forbidden', 'That needs the "work" right in this store.') } as const;
  }
  return { refusal: null, user, repository, ...found } as const;
}

/** Finished requests sent to the dashboard at a time; everything still in hand is always sent. */
const FINISHED_PAGE = 500;
/** Newest first, and always in the same order. */
const placeOf = (row: ServiceRequest) => `${row.createdAt}|${row.id}`;

/**
 * GET /api/service-stores/{kind}/{ownerId}/requests - for the dashboard:
 * every request still in hand or owed a refund, and the newest finished ones.
 * `rest` adds up the finished ones left out; `?before=<rest.next>` reads the
 * next of those.
 */
async function storeRequests(request: HttpRequest, _context: InvocationContext) {
  const found = await crewStore(request);
  if (found.refusal) return found.refusal;
  const every = await found.repository.listServiceWork<ServiceRequest>(found.key, 'request');
  const before = request.query.get('before');
  const inHand = (row: ServiceRequest) => requestIsOpen(row) || refundToSend(row.refund);
  const finished = every.filter((row) => !inHand(row) && (!before || placeOf(row) < before))
    .sort((a, b) => (placeOf(a) < placeOf(b) ? 1 : -1));
  const page = new Set(finished.slice(0, FINISHED_PAGE));
  const rows = every.filter((row) => page.has(row) || (!before && inHand(row)));
  const left = finished.slice(FINISHED_PAGE);
  const owed = [...new Set(rows.filter((row) => refundToSend(row.refund) && row.customerId).map((row) => row.customerId!))];
  const people = new Map((owed.length ? await found.repository.listUsersByIds(owed) : []).map((person) => [person.id, person]));
  return json(200, {
    requests: rows.map((row) => ({
      request: row, actions: requestActions(row, 'store'), due: requestDueMinor(row),
      refundTo: refundToSend(row.refund) ? people.get(row.customerId ?? '')?.reversalDetails ?? null : null,
    })),
    rest: requestTotals(left, left.length > 0 ? placeOf(finished[FINISHED_PAGE - 1]!) : null),
    team: teamOf(found.owner, found.kind),
  });
}

/**
 * POST /api/service-stores/{kind}/{ownerId}/links - a payment link.
 *
 * The store writes the request itself - what the work is, what it costs - and
 * sends the link. Whoever opens it first and accepts becomes its customer.
 */
async function createLink(request: HttpRequest, _context: InvocationContext) {
  const found = await crewStore(request);
  if (found.refusal) return found.refusal;
  const { owner, kind, store, key, repository, user } = found;
  if (!isLive(store)) return error(409, 'not_live', 'Your store needs to be live to take payments.');
  // A forwarder prices by the kg: it sends a custom quote, and the customer ships on it like any parcel.
  if (kind === 'forwarder') return error(403, 'forwarder_quotes', 'Forwarders send a custom per-kg quote in the chat instead of a payment link.');
  const wait = await limited(user.id, 'paylink');
  if (wait) return error(429, 'slow_down', `Too many links. Try again ${wait}.`);
  const input = await body<{ title?: string; description?: string; amountMinor?: number; days?: number; subjectId?: string; customer?: string; pieceId?: string }>(request);
  const title = text(input?.title, 120);
  const amount = money(input?.amountMinor);
  if (!title || !amount) return error(400, 'incomplete', 'Give the link a title and a price.');
  // Made for one person, from the chat with them: only they can open it, and it lands in that chat.
  const handle = text(input?.customer, 40).replace(/^@/, '').toLowerCase();
  const customer = handle ? (await repository.getByHandle(handle))?.user ?? null : null;
  if (handle && !customer) return error(404, 'no_customer', 'No one by that handle.');
  if (customer && rightsIn(owner, kind, customer.id).length > 0) return error(400, 'own_team', 'That is someone on your own team.');
  if (customer && await messagesBlocked(owner.id, customer.id, repository)) return error(403, 'blocked', NOT_REACHABLE);
  const piece = kind === 'artist' && input?.pieceId
    ? ((store as ArtistProfile).portfolio ?? []).find((row) => row.id === input.pieceId) ?? null : null;
  const subjects = liveOfferings(store as ArtistProfile).map((offering) => ({ id: offering.id, label: offering.name }));
  const actor = await repository.getUserById(user.id);
  const now = new Date().toISOString();
  const doc: ServiceRequest = {
    id: `req_${randomUUID()}`, type: 'request', storeId: key, kind, ownerId: owner.id, feeTerms: await termsFor(repository, kind, owner),
    storeName: store.companyName, storeSlug: store.directorySlug, number: requestNumber(kind), origin: 'link',
    subject: subjects.find((row) => row.id === input?.subjectId) ?? (piece ? { id: piece.id, label: piece.title || piece.caption } : null), option: null,
    customerId: customer?.id ?? null, customerName: customer?.displayName ?? 'Whoever opens the link', customerHandle: customer?.username ?? null,
    fields: [], answers: {}, title, description: text(input?.description, 2000), plan: null,
    // A studio's payment link is a commission: made here, shipped to the customer and tracked like a parcel.
    ...(kind === 'artist' ? { work: 'commission' as const, billing: 'quote' as const } : {}),
    ...(piece ? { piece: { id: piece.id, title: piece.title || piece.caption, url: piece.url } } : {}),
    estimateMinor: amount, chargeableKg: null, quoteMinor: amount, quoteNote: '',
    turnaroundDays: Math.max(0, Math.min(365, Math.round(Number(input?.days) || 0))) || null,
    status: 'quoted', assigneeId: user.id, assigneeName: actor?.displayName ?? user.displayName,
    payment: null, tracking: null, review: null,
    history: [{ at: now, by: user.id, byName: actor?.displayName ?? user.displayName, note: customer ? `Payment link sent to ${customer.displayName} in chat.` : 'Payment link created.', status: 'quoted' }],
    createdAt: now, updatedAt: now,
  };
  await repository.saveServiceWork(doc);
  let sentInChat = false;
  if (customer) {
    // The link goes into the chat as a card, in the store's own voice, so the customer pays from where they talked.
    const sent = await messageFromServiceStore(repository, owner.id, kind, user.id, customer.id, `Here's the payment link for ${title}.`, {
      link: { href: customerLink(doc), label: `View & pay ${rupeesOf(amount)}` },
      payLink: {
        kind, ownerId: owner.id, requestId: doc.id, number: doc.number, storeName: store.companyName, title,
        description: doc.description, amountMinor: amount, days: doc.turnaroundDays, pieceUrl: piece?.url ?? null,
      },
    });
    sentInChat = Boolean(sent);
    if (!sent) {
      await notify(repository, [customer.id], {
        kind: 'service_store', title: `${store.companyName} sent you a payment link`, body: `${title} · ${rupeesOf(amount)}`, link: customerLink(doc),
      });
    }
  }
  return json(201, { request: doc, link: customerLink(doc), sentInChat });
}

/** Said to a store that cannot reach somebody, whichever side shut it: who blocked whom is not theirs to know. */
const blockedHere = () => error(403, 'blocked', 'You cannot do this here: one of you has blocked the other.');
const NOT_REACHABLE = 'You cannot send this person anything right now.';

const holdEnds = () => new Date(Date.now() + PIECE_HOLD_HOURS * 3_600_000).toISOString();

const rupeesOf = (minor: number) => `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

/**
 * Holds, sells or frees a ready piece for an order: held while its buyer pays,
 * sold once the money is confirmed, back on sale if the order falls through -
 * or, when the artist cancels and says so, off sale and kept in the collection.
 */
export async function settlePiece(repository: Repo, ownerId: string, doc: { id: string; piece?: { id: string } | null }, to: 'sold' | 'release' | 'withdraw') {
  if (!doc.piece) return;
  const now = new Date().toISOString();
  // The request is already saved, so this has to land whoever else is saving
  // the studio: given up on, the piece would stay reserved for nobody.
  const saved = await changeUser(repository, ownerId, (owner) => {
    const profile = owner.artistProfile;
    // Its own: held for this order, or already sold on it (before the order was kept on the piece, sold and nothing else).
    const ours = (piece: PortfolioPiece) => piece.id === doc.piece!.id && (piece.heldFor === doc.id
      || (to !== 'sold' && !piece.heldFor && Boolean(piece.soldAt) && (piece.soldTo ?? doc.id) === doc.id));
    if (!profile?.portfolio?.some(ours)) return null;
    return {
      ...owner,
      artistProfile: {
        ...profile,
        portfolio: profile.portfolio.map((piece) => (!ours(piece) ? piece
          : to === 'sold' ? { ...piece, heldFor: null, soldAt: now, soldTo: doc.id }
            : to === 'withdraw' ? { ...piece, heldFor: null, soldAt: null, soldTo: null, availability: 'unavailable' as const } : { ...piece, heldFor: null, soldAt: null, soldTo: null })),
      },
    };
  });
  if (saved) forgetPageStats('artist', ownerId);
}

/**
 * POST /api/service-store/artist/{ownerId}/pieces/{pieceId}/buy - buy a ready piece.
 *
 * The piece is held for the buyer the moment they order, so two people cannot
 * pay for one painting. From there it is a request like a forwarder's parcel:
 * pay the studio direct with a screenshot, the studio confirms, dispatches
 * with a tracking number, and the buyer closes it - or it closes itself.
 */
async function buyPiece(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  // The same bar as any order: an account that cannot pay must not keep a painting from one that can.
  const user = await auth.requireCapability(request, ['buy']);
  const wait = await limited(user.id, 'offer');
  if (wait) return error(429, 'slow_down', `Too many requests. Try again ${wait}.`);
  const repository = await getRepository();
  const found = await storeAt(repository, 'artist', request.params.ownerId);
  if (!found || !isLive(found.store) || found.owner.suspended) return error(404, 'not_found', 'No such studio.');
  const { owner, store, key } = found;
  if (rightsIn(owner, 'artist', user.id).length > 0) return error(400, 'own_store', 'This is your own studio.');
  if (await messagesBlocked(owner.id, user.id, repository)) return blockedHere();
  const profile = store as ArtistProfile;
  const piece = (profile.portfolio ?? []).find((row) => row.id === request.params.pieceId);
  if (!piece) return error(404, 'no_piece', 'That piece is not in this portfolio any more.');
  const state = pieceState(piece);
  if (state !== 'ready') return error(409, 'not_for_sale', state === 'reserved' ? 'Someone is paying for this piece right now.' : `This piece is ${PIECE_STATE_LABELS[state].toLowerCase()}.`);
  if (!store.payment) return error(409, 'no_payment', 'This studio has not set up payment details yet - message them instead.');
  const input = await body<{ address?: unknown }>(request);
  const now = new Date().toISOString();
  const account = await repository.getUserById(user.id);
  const title = piece.title || piece.caption || 'Artwork';
  const draft: ServiceRequest = {
    id: `req_${randomUUID()}`, type: 'request', storeId: key, kind: 'artist', ownerId: owner.id,
    storeName: store.companyName, storeSlug: store.directorySlug, number: requestNumber('artist'), origin: 'form',
    subject: { id: piece.id, label: title }, option: null,
    customerId: user.id, customerName: account?.displayName ?? user.displayName, customerHandle: account?.username ?? null,
    fields: [], answers: {}, title, description: [piece.medium, piece.size].filter(Boolean).join(' · '), plan: null,
    billing: 'quote', work: 'piece', piece: { id: piece.id, title, url: piece.url },
    feeTerms: await termsFor(repository, 'artist', owner),
    estimateMinor: piece.priceMinor ?? 0, chargeableKg: null, quoteMinor: piece.priceMinor ?? 0, quoteNote: '', turnaroundDays: null,
    status: 'accepted', holdUntil: holdEnds(), assigneeId: null, assigneeName: null, payment: null, tracking: null, review: null,
    history: [{ at: now, by: user.id, byName: account?.displayName ?? user.displayName, note: `Bought ${title} — reserved for ${PIECE_HOLD_HOURS} hours while they pay.`, status: 'accepted' }],
    createdAt: now, updatedAt: now,
  };
  if (input?.address !== undefined && input.address !== null) {
    const next = withDelivery(draft, input.address);
    if (!next.ok) return error(400, 'no_address', 'Give the full delivery address: name, phone, street, city and PIN code.');
    draft.fields = next.fields;
    draft.answers = next.answers;
  }
  // Held before it is saved, and checked again, so a second buyer in the same moment is turned away.
  const fresh = await repository.getUserById(owner.id);
  const live = fresh?.artistProfile?.portfolio?.find((row) => row.id === piece.id);
  if (!fresh?.artistProfile || !live || pieceState(live) !== 'ready') return error(409, 'not_for_sale', 'Someone is paying for this piece right now.');
  const held: PieceHeldJob = { ownerId: owner.id, storeId: key, id: draft.id, pieceId: piece.id };
  const job = await writeAhead(repository, 'piece-held', held);
  await repository.updateUser({
    ...fresh,
    artistProfile: { ...fresh.artistProfile, portfolio: fresh.artistProfile.portfolio.map((row) => row.id === piece.id ? { ...row, heldFor: draft.id } : row) },
  });
  forgetPageStats('artist', owner.id);
  try {
    await repository.saveServiceWork(draft);
  } catch (err) {
    await finishPieceHeld(repository, held);
    await job.done();
    throw err;
  }
  await job.done();
  await notify(repository, crewIds(owner, 'artist'), {
    kind: 'service_store', title: `${draft.customerName} bought ${title}`,
    body: `${rupeesOf(draft.quoteMinor ?? 0)} · held for them for ${PIECE_HOLD_HOURS} hours while they pay.`, link: consoleLink(draft),
  }, { except: user.id });
  return json(201, { ...requestView(draft, 'customer', store, 'artist'), link: customerLink(draft) });
}
export const buyPieceRoute = handler(buyPiece);

/* ── The channel ─────────────────────────────────────────────────────── */

/** Messages in one page of a store's channel. */
const CHANNEL_PAGE = 150;

/**
 * GET /api/service-store/{kind}/{ownerId}/channel - the newest messages, or with
 * `?before=` the page that ends there. The message at the edge comes again with
 * the next page, so two written in the same moment are never split and lost.
 */
async function readChannel(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const auth = await getAuthService();
  const [found, viewer] = await Promise.all([
    storeAt(repository, request.params.kind, request.params.ownerId),
    auth.getCurrentUser(request),
  ]);
  if (!found) return error(404, 'not_found', 'No such store.');
  const rights = viewer ? rightsIn(found.owner, found.kind, viewer.id) : [];
  if ((!isLive(found.store) || found.owner.suspended) && rights.length === 0) return error(404, 'not_found', 'No such store.');
  const read = await repository.listServiceWork<ChannelMessage>(found.key, 'chat', CHANNEL_PAGE + 1, request.query?.get('before') || undefined);
  const messages = read.slice(0, CHANNEL_PAGE);
  const older = read.length > CHANNEL_PAGE ? messages.at(-1)!.createdAt : null;
  const people = new Map((await repository.listUsersByIds([...new Set(messages.map((message) => message.authorId))])).map((person) => [person.id, person]));
  return json(200, {
    messages: messages.reverse().map((message) => (message.voice === 'visitor'
      ? { ...message, authorName: people.get(message.authorId)?.displayName ?? GONE, ...(people.has(message.authorId) ? {} : { authorHandle: null }) } : message)),
    older,
    me: viewer ? {
      canSpeakAsCompany: rights.includes('voice'),
      isMember: rights.length > 0,
      moderates: rights.includes('team'),
      tag: viewer.id === found.owner.id ? 'Owner' : (found.store.team ?? []).find((m) => m.userId === viewer.id)?.tag ?? null,
    } : null,
  });
}

/** POST /api/service-store/{kind}/{ownerId}/channel - say something. */
async function postChannel(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const wait = await limited(user.id, 'comment');
  if (wait) return error(429, 'slow_down', `You are writing quickly. Try again ${wait}.`);
  const repository = await getRepository();
  const found = await storeAt(repository, request.params.kind, request.params.ownerId);
  if (!found) return error(404, 'not_found', 'No such store.');
  const { owner, kind, store, key } = found;
  const rights = rightsIn(owner, kind, user.id);
  if ((!isLive(store) || owner.suspended) && rights.length === 0) return error(404, 'not_found', 'No such store.');
  if (rights.length === 0 && await messagesBlocked(owner.id, user.id, repository)) return blockedHere();
  const input = await body<{ body?: string; asCompany?: boolean; announcement?: boolean; toSocial?: boolean; photoUrls?: unknown }>(request);
  const words = text(input?.body, CHANNEL_MAX_CHARS);
  if (!words) return error(400, 'empty', 'Write something first.');
  if (input?.asCompany && !rights.includes('voice')) return error(403, 'no_voice', 'The owner has not let you speak as the company.');
  const account = await repository.getUserById(user.id);
  const asCompany = input?.asCompany === true;
  const now = new Date().toISOString();

  // Said as the company and shared: a post on Social too, in the store's own
  // name, which reaches its followers' feeds and Discover like any post.
  let post: Post | null = null;
  if (asCompany && input?.toSocial === true && isLive(store) && !owner.suspended) {
    const slow = await tooFast(user.id, 'post');
    if (slow) return slow;
    const photoUrls = await ownPhotos(input.photoUrls ?? [], 4);
    if (photoUrls === null) return error(400, 'invalid_post', 'Up to 4 photos, uploaded here first.');
    post = await repository.createPost({
      id: `pst_${randomUUID().slice(0, 12)}`,
      channelId: key, channel: 'service', kind: 'update',
      authorId: user.id, authorName: store.companyName,
      body: words, listingId: null, photoUrl: photoUrls[0] ?? null, photoUrls,
      likeCount: 0, replyCount: 0, voice: 'store', reach: 'feed', announcement: true,
      reactions: [], comments: [], shareCount: 0,
      service: { kind, ownerId: owner.id, name: store.companyName, slug: store.directorySlug },
      createdAt: now, updatedAt: now,
    });
  }
  const message: ChannelMessage = {
    id: `msg_${randomUUID()}`, type: 'chat', storeId: key,
    authorId: user.id,
    authorName: asCompany ? store.companyName : (account?.displayName ?? user.displayName),
    authorHandle: asCompany ? null : (account?.username ?? null),
    voice: asCompany ? 'company' : rights.length > 0 ? 'member' : 'visitor',
    tag: asCompany ? null : rights.length > 0 ? (owner.id === user.id ? 'Owner' : (store.team ?? []).find((m) => m.userId === user.id)?.tag ?? 'Team') : null,
    body: words,
    announcement: asCompany && (input?.announcement === true || post !== null),
    postId: post?.id ?? null,
    createdAt: now, updatedAt: now,
  };
  await repository.saveServiceWork(message);
  if (message.announcement) {
    const followers = await repository.listServiceWork<StoreFollow>(key, 'follow');
    await notify(repository, followers.map((row) => row.userId), {
      kind: 'service_store', title: store.companyName, body: clip(words, 140),
      link: `/services/${kind}/${store.directorySlug}?tab=channel`,
    }, { except: user.id, pushLater: true });
  } else if (message.voice === 'visitor') {
    // A customer asking in the channel is a question for the team.
    await notify(repository, crewIds(owner, kind), {
      kind: 'service_store', title: `${message.authorName} in ${store.companyName}’s channel`, body: clip(words, 140),
      link: `/services/store/${kind}/${owner.id}?tab=channel`,
    }, { except: user.id, pushLater: true });
  }
  return json(201, { message, post: post ? { channelId: post.channelId, id: post.id } : null });
}

/** POST /api/service-store/{kind}/{ownerId}/channel/{id}/delete */
async function deleteChannel(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const found = await storeAt(repository, request.params.kind, request.params.ownerId);
  if (!found) return error(404, 'not_found', 'No such store.');
  const message = await repository.getServiceWork<ChannelMessage>(found.key, request.params.id ?? '');
  if (!message || message.type !== 'chat') return error(404, 'not_found', 'No such message.');
  const moderates = rightsIn(found.owner, found.kind, user.id).includes('team');
  if (message.authorId !== user.id && !moderates) return error(403, 'forbidden', 'Only its author or the store’s managers can remove it.');
  await repository.deleteServiceWork(found.key, message.id);
  return json(200, { ok: true });
}

/** POST /api/service-store/{kind}/{ownerId}/follow - {follow: boolean} */
async function follow(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const found = await storeAt(repository, request.params.kind, request.params.ownerId);
  if (!found) return error(404, 'not_found', 'No such store.');
  const input = await body<{ follow?: boolean }>(request);
  // Somebody already following can always stop, even once the store is out of sight.
  if (input?.follow !== false && (!isLive(found.store) || found.owner.suspended)) return error(404, 'not_found', 'No such store.');
  const id = followId(user.id);
  if (input?.follow === false) {
    await repository.deleteServiceWork(found.key, id);
  } else {
    const now = new Date().toISOString();
    await repository.saveServiceWork<StoreFollow>({ id, type: 'follow', storeId: found.key, userId: user.id, createdAt: now, updatedAt: now });
  }
  forgetPageStats(found.kind, found.owner.id);
  return json(200, { following: input?.follow !== false, followers: await repository.countServiceFollowers(found.key) });
}

export const submitRequestRoute = handler(submitRequest);
export const channelRoute = handler(readChannel);
export const channelPostRoute = handler(postChannel);
export const channelDeleteRoute = handler(deleteChannel);
export const followStoreRoute = handler(follow);
export const myRequestsRoute = handler(myRequests);
export const requestRoute = handler(getRequest);
export const requestActRoute = handler(actOnRequest);
export const storeRequestsRoute = handler(storeRequests);
export const paymentLinkRoute = handler(createLink);
export const parcelLotsRoute = handler(listParcelLots);
export const parcelLotsChangeRoute = handler(changeParcelLots);

app.http('svc-request-submit', { ...anon, methods: ['POST'], route: 'service-store/{kind}/{ownerId}/requests', handler: submitRequestRoute });
// One template, two methods: the Functions host refuses the same route registered twice.
app.http('svc-channel', {
  ...anon, methods: ['GET', 'POST'], route: 'service-store/{kind}/{ownerId}/channel',
  handler: (request, context) => (request.method === 'POST' ? channelPostRoute(request, context) : channelRoute(request, context)),
});
app.http('svc-channel-delete', { ...anon, methods: ['POST'], route: 'service-store/{kind}/{ownerId}/channel/{id}/delete', handler: channelDeleteRoute });
app.http('svc-follow', { ...anon, methods: ['POST'], route: 'service-store/{kind}/{ownerId}/follow', handler: followStoreRoute });
app.http('svc-my-requests', { ...anon, methods: ['GET'], route: 'me/service-requests', handler: myRequestsRoute });
app.http('svc-assigned-requests', { ...anon, methods: ['GET'], route: 'me/assigned-requests', handler: assignedRequestsRoute });
app.http('svc-request', { ...anon, methods: ['GET'], route: 'service-requests/{kind}/{ownerId}/{id}', handler: requestRoute });
app.http('svc-request-act', { ...anon, methods: ['POST'], route: 'service-requests/{kind}/{ownerId}/{id}/act', handler: requestActRoute });
app.http('svc-store-requests', { ...anon, methods: ['GET'], route: 'service-stores/{kind}/{ownerId}/requests', handler: storeRequestsRoute });
app.http('svc-parcel-lots', {
  ...anon, methods: ['GET', 'POST'], route: 'service-stores/{kind}/{ownerId}/parcel-lots',
  handler: (request, context) => (request.method === 'POST' ? parcelLotsChangeRoute(request, context) : parcelLotsRoute(request, context)),
});
app.http('svc-parcel-lot', { ...anon, methods: ['POST'], route: 'service-stores/{kind}/{ownerId}/parcel-lots/{lotId}', handler: parcelLotsChangeRoute });
app.http('svc-piece-buy', { ...anon, methods: ['POST'], route: 'service-store/artist/{ownerId}/pieces/{pieceId}/buy', handler: buyPieceRoute });
app.http('svc-store-links', { ...anon, methods: ['POST'], route: 'service-stores/{kind}/{ownerId}/links', handler: paymentLinkRoute });

/* ── Custom quotes ───────────────────────────────────────────────────── */

const MODES = ['air', 'express', 'sea', 'rail', 'road'] as const;
const quoteLink = (quote: Pick<CustomQuote, 'kind' | 'ownerId' | 'id'>) => `/services/quotes/${quote.kind}/${quote.ownerId}/${quote.id}`;
const quoteConsoleLink = (quote: Pick<CustomQuote, 'kind' | 'ownerId' | 'id'>) => `/services/store/${quote.kind}/${quote.ownerId}?tab=quotes&q=${quote.id}`;

/** Drop the expired ones from a list, deleting them as it goes. */
async function liveQuotes(repository: Repo, rows: CustomQuote[]): Promise<CustomQuote[]> {
  const now = Date.now();
  const expired = rows.filter((row) => quoteIsExpired(row, now));
  await Promise.all(expired.map((row) => repository.deleteServiceWork(row.storeId, row.id)));
  return rows.filter((row) => !quoteIsExpired(row, now));
}

/**
 * The clock's sweep: a parcel dispatched to its customer that nobody has
 * confirmed within a few days counts as delivered, as an order does, and both
 * sides are asked to rate. Its lot completes by itself once every parcel in it
 * is delivered.
 */
export async function sweepShippedParcels(repository: Repo): Promise<number> {
  const now = new Date();
  const askFrom = new Date(now.getTime() - PARCEL_REMIND_AFTER_DAYS * 86_400_000).toISOString();
  let done = 0;
  for await (const row of shippedBefore(repository, askFrom)) {
    if (await alone('A dispatched parcel was not looked at', { request: row.id }, () => settleParcel(repository, row, now), false)) done += 1;
  }
  return done;
}

/** One dispatched parcel: closed when its time is up, or its customer asked. True when it was closed. */
async function settleParcel(repository: Repo, row: ServiceRequest, now: Date): Promise<boolean> {
  if (row.status !== 'shipped' || !row.tracking) return false;
  // A problem raised about it holds the clock: it is not "delivered with nobody objecting".
  const disputes = await repository.listDisputesForOrder(subjectPartition('parcel', row.id));
  if (disputes.some((entry) => !isClosed(entry))) return false;
  const closes = parcelClosesAt(row)!;
  if (Date.parse(closes) > now.getTime()) {
    // Not closing yet: from the third day after dispatch the customer is asked once a day whether it has come.
    if (row.customerId && (!row.receiptAskedAt || now.getTime() - Date.parse(row.receiptAskedAt) >= 86_400_000 - 600_000)) {
      const left = Math.max(1, Math.ceil((Date.parse(closes) - now.getTime()) / 86_400_000));
      await notify(repository, [row.customerId], {
        kind: 'service_store',
        title: `Has ${refOf(row)} reached you? It closes in ${left} ${left === 1 ? 'day' : 'days'}`,
        body: `Tap "I received it" once it is with you, or "Not received yet" if it has not come. Otherwise it counts as delivered on ${shortDate(closes)}.`,
        link: customerLink(row),
      });
      await changeWork<ServiceRequest>(repository, row.storeId, row.id, (fresh) => { fresh.receiptAskedAt = now.toISOString(); });
    }
    return false;
  }
  row.status = 'delivered';
  row.history = [...row.history, { at: now.toISOString(), by: 'system', byName: row.storeName, note: `Closed automatically: no problem raised within ${PARCEL_AUTO_DELIVER_DAYS + (row.closeExtraDays ?? 0)} days of dispatch.`, status: 'delivered' as const }].slice(-80);
  row.updatedAt = now.toISOString();
  try {
    await repository.saveServiceWork(row);
  } catch (err) {
    // Somebody pressed something on it this very moment; the next run looks again.
    if (err instanceof StaleWriteError) return false;
    throw err;
  }
  forgetPageStats(row.kind, row.ownerId);
  const owner = await repository.getUserById(row.ownerId);
  if (row.customerId) {
    await notify(repository, [row.customerId], { kind: 'service_store', title: `${row.storeName}: ${refOf(row)} delivered`, body: `Tell others how it went — rate ${row.storeName}.`, link: customerLink(row) });
  }
  if (owner) {
    await notify(repository, crewIds(owner, row.kind), { kind: 'service_store', title: `${row.customerName}'s parcel counts as delivered`, body: `Rate ${row.customerName}.`, link: consoleLink(row) });
  }
  return true;
}

/** Every parcel dispatched before then, a page at a time, so ones held by a dispute never hide the rest. */
async function* shippedBefore(repository: Repo, beforeIso: string): AsyncGenerator<ServiceRequest> {
  const seen = new Set<string>();
  let from = '';
  for (let page = 0; page < 25; page += 1) {
    const rows = await repository.listShippedServiceRequests(beforeIso, 200, from);
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      yield row;
    }
    if (rows.length < 200) return;
    from = rows.at(-1)!.tracking!.at;
  }
}

/**
 * The clock's sweep: a ready artwork reserved by a buyer who has not paid in
 * time goes back on sale, and both sides are told.
 */
export async function sweepLapsedPieces(repository: Repo): Promise<number> {
  const now = new Date();
  const rows = await repository.listLapsedPieceHolds(now.toISOString(), new Date(now.getTime() - PIECE_HOLD_HOURS * 3_600_000).toISOString(), 200);
  let done = 0;
  for (const row of rows) {
    if (await alone('An unpaid artwork was not put back on sale', { request: row.id }, () => releaseUnpaid(repository, row, now), false)) done += 1;
  }
  return done;
}

async function releaseUnpaid(repository: Repo, row: ServiceRequest, now: Date): Promise<boolean> {
  // A part payment is money the studio has: that is theirs to settle, not the clock's.
  if ((row.paidParts?.length ?? 0) > 0) return false;
  row.status = 'cancelled';
  row.history = [...row.history, { at: now.toISOString(), by: 'system', byName: row.storeName, note: 'Not paid in time, so it went back on sale.', status: 'cancelled' as const }].slice(-80);
  row.updatedAt = now.toISOString();
  const move: StudioMove = { ownerId: row.ownerId, storeId: row.storeId, id: row.id, at: row.updatedAt, by: 'system', piece: 'release', creditBack: [] };
  try {
    await seeThrough(repository, 'studio-move', move, () => repository.saveServiceWork(row), () => carryOut(repository, move, row));
  } catch (err) {
    if (err instanceof StaleWriteError) return false;
    throw err;
  }
  // Set aside and not paid for, like a shop's item: it counts towards the same warning sign.
  if (row.customerId && row.piece) {
    await noteUnpaidHolds(repository, [{
      buyerId: row.customerId, orderId: row.id, at: now.toISOString(), listingId: pieceHoldId(row.piece.id), sellerId: row.ownerId, title: row.piece.title,
    }]);
  }
  await notify(repository, [row.customerId], {
    kind: 'service_store', title: `${row.title} is back on sale`,
    body: `It was reserved for you, but ${row.storeName} did not get a payment in time. You can buy it again while it is there.`, link: customerLink(row),
  });
  const owner = await repository.getUserById(row.ownerId);
  if (owner) {
    await notify(repository, crewIds(owner, 'artist'), {
      kind: 'service_store', title: `${row.title} is back on sale`, body: `${row.customerName} reserved it and did not pay in time.`, link: consoleLink(row),
    });
  }
  return true;
}

/**
 * Reads one of a store's documents, changes it and writes it back, starting
 * again when somebody else wrote it in between. Only for changes that hold
 * whatever the document says by then, like one more line on its history.
 */
async function changeWork<T extends ServiceWorkDoc>(repository: Repo, storeId: string, id: string, change: (doc: T) => void): Promise<T | null> {
  for (let attempt = 0; ; attempt += 1) {
    const doc = await repository.getServiceWork<T>(storeId, id);
    if (!doc) return null;
    change(doc);
    try {
      return await repository.saveServiceWork(doc);
    } catch (err) {
      if (!(err instanceof StaleWriteError) || attempt >= 4) throw err;
    }
  }
}

/** The clock's sweep: every quote past its date is deleted. */
export async function sweepExpiredQuotes(repository: Repo): Promise<number> {
  const rows = await repository.listExpiredServiceQuotes(new Date().toISOString(), 200);
  await Promise.all(rows.map((row) => repository.deleteServiceWork(row.storeId, row.id)));
  return rows.length;
}

function quoteView(quote: CustomQuote, side: 'store' | 'customer', store: StoreCore) {
  const profile = store as ForwarderProfile;
  const lane = quote.route.laneId ? lanesOf(profile).find((row) => row.id === quote.route.laneId) : undefined;
  return {
    quote,
    side,
    usable: quoteIsUsable(quote),
    open: quoteIsOpen(quote),
    sendTo: quote.offer?.warehouses.length ? quote.offer.warehouses : warehousesOf(lane, profile.warehouse),
    store: { name: store.companyName, slug: store.directorySlug, accent: store.accent ?? null, logoUrl: store.logoUrl ?? null },
  };
}

type OfferInput = {
  ratePerKgMinor?: number; minChargeKg?: number; volumetricDivisor?: number | null; transitDaysMin?: number; transitDaysMax?: number;
  batteries?: string; note?: string; expiresAt?: string; warehouses?: unknown;
};

/** A forwarder's price on a quote: per kg, a minimum, volumetric or not, and how long it stands. */
function readOffer(input: OfferInput, byName: string, now: string):
  { offer: NonNullable<CustomQuote['offer']>; expiresAt: string } | { error: string; code: string } {
  const ratePerKgMinor = money(input.ratePerKgMinor);
  if (!ratePerKgMinor) return { code: 'no_price', error: 'Give the rate per kg.' };
  const minChargeKg = Math.max(0, Math.min(10_000, Number(input.minChargeKg) || 0));
  if (!minChargeKg) return { code: 'no_min_kg', error: 'Give the minimum kg billed on this quote.' };
  const expires = Date.parse(String(input.expiresAt ?? ''));
  if (!Number.isFinite(expires) || expires <= Date.now()) return { code: 'no_expiry', error: 'Pick the date the quote expires.' };
  const divisor = Math.round(Number(input.volumetricDivisor) || 0);
  if (divisor && (divisor < 1_000 || divisor > 20_000)) return { code: 'bad_divisor', error: 'The volumetric divisor is 1,000 to 20,000 (5,000 or 6,000 is usual).' };
  // Never more than three months out: past that the block is deleted anyway.
  const expiresAt = new Date(Math.min(expires, Date.parse(latestExpiry()))).toISOString();
  const low = Math.max(0, Math.min(180, Math.round(Number(input.transitDaysMin) || 0)));
  return {
    expiresAt,
    offer: {
      ratePerKgMinor,
      minChargeKg,
      volumetric: divisor ? { divisor, mode: 'greater', note: '' } : null,
      transitDaysMin: low,
      transitDaysMax: Math.max(low, Math.min(180, Math.round(Number(input.transitDaysMax) || 0))),
      batteries: input.batteries === 'all' || input.batteries === 'in_device' ? input.batteries : 'none',
      note: text(input.note, 1000),
      warehouses: readWarehouses(input.warehouses),
      sentAt: now, sentByName: byName,
    },
  };
}

/** The chat card for a priced quote. */
function quoteMessage(quote: CustomQuote) {
  const offer = quote.offer!;
  return {
    link: { href: quoteLink(quote), label: 'Open the quote' },
    quote: {
      ownerId: quote.ownerId, quoteId: quote.id, number: quote.number, storeName: quote.storeName,
      route: `${laneLabel(quote.route)} · ${FREIGHT_MODE_LABELS[quote.route.mode]?.label ?? quote.route.mode}`,
      ratePerKgMinor: offer.ratePerKgMinor, minChargeKg: offer.minChargeKg, volumetricDivisor: offer.volumetric?.divisor ?? null,
      transitDaysMin: offer.transitDaysMin, transitDaysMax: offer.transitDaysMax, note: offer.note, expiresAt: quote.expiresAt,
    },
  };
}

/**
 * POST /api/service-store/forwarder/{ownerId}/quotes/send - the team prices a
 * job for someone they are chatting with, unasked. It lands in that chat as a
 * card the customer accepts or rejects; once accepted they ship on it.
 */
async function sendQuote(request: HttpRequest, _context: InvocationContext) {
  const found = await crewStore(request);
  if (found.refusal) return found.refusal;
  const { owner, kind, store, key, repository, user } = found;
  if (kind !== 'forwarder') return error(400, 'not_forwarder', 'Only forwarders send custom quotes.');
  if (!isLive(store)) return error(409, 'not_live', 'Your store needs to be live to quote.');
  const input = await body<OfferInput & {
    customer?: string; laneId?: string | null; originCountry?: string; destinationCountry?: string; mode?: string; what?: string; weightKg?: number;
  }>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');
  const handle = text(input.customer, 40).replace(/^@/, '').toLowerCase();
  const customer = handle ? (await repository.getByHandle(handle))?.user ?? null : null;
  if (!customer) return error(404, 'no_customer', 'No one by that handle.');
  if (rightsIn(owner, kind, customer.id).length > 0) return error(400, 'own_team', 'That is someone on your own team.');
  const wait = await limited(user.id, 'paylink');
  if (wait) return error(429, 'slow_down', `Too many quotes. Try again ${wait}.`);
  if (await messagesBlocked(owner.id, customer.id, repository)) return error(403, 'blocked', NOT_REACHABLE);
  const lane = input.laneId ? lanesOf(store as ForwarderProfile).find((row) => row.id === input.laneId) : undefined;
  const route = lane
    ? { laneId: lane.id, originCountry: lane.originCountry, destinationCountry: lane.destinationCountry, mode: lane.mode }
    : {
      laneId: null,
      originCountry: text(input.originCountry, 60),
      destinationCountry: text(input.destinationCountry, 60),
      mode: (MODES as readonly string[]).includes(input.mode ?? '') ? input.mode as FreightLane['mode'] : 'air',
    };
  if (!route.originCountry || !route.destinationCountry) return error(400, 'no_route', 'Say where it ships from and to.');
  const what = text(input.what, 1000);
  if (!what) return error(400, 'incomplete', 'Say what the quote is for.');
  const actor = await repository.getUserById(user.id);
  const byName = actor?.displayName ?? user.displayName;
  const now = new Date().toISOString();
  const read = readOffer(input, byName, now);
  if ('error' in read) return error(400, read.code, read.error);
  const quote: CustomQuote = {
    id: `qt_${randomUUID()}`, type: 'quote', storeId: key, kind, ownerId: owner.id,
    storeName: store.companyName, storeSlug: store.directorySlug, number: quoteNumber(), origin: 'chat',
    customerId: customer.id, customerName: customer.displayName, customerHandle: customer.username ?? null,
    route,
    ask: { what, weightKg: Math.round(Math.min(100_000, Math.max(0, Number(input.weightKg) || 0)) * 10) / 10 || null, battery: 'none', notes: '' },
    status: 'quoted', acceptedAt: null, offer: read.offer,
    expiresAt: read.expiresAt,
    used: 0,
    history: [{ at: now, by: user.id, byName, note: `Sent in chat: ${quoteTerms(read.offer, rupeesOf)} until ${read.expiresAt.slice(0, 10)}.` }],
    createdAt: now, updatedAt: now,
  };
  await repository.saveServiceWork(quote);
  const sent = await messageFromServiceStore(repository, owner.id, kind, user.id, customer.id, `Here's our quote for ${laneLabel(route)}.`, quoteMessage(quote));
  if (!sent) {
    await notify(repository, [customer.id], {
      kind: 'service_store', title: `${store.companyName} sent you a quote`, body: `${quoteTerms(read.offer, rupeesOf)} · ${laneLabel(route)}`, link: quoteLink(quote),
    });
  }
  return json(201, { ...quoteView(quote, 'store', store), sentInChat: Boolean(sent) });
}

/**
 * POST /api/service-store/{kind}/{ownerId}/quotes - ask a forwarder for a
 * custom price: a route they list or one they do not, and what is being sent.
 */
async function askQuote(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['buy', 'sell']);
  const wait = await limited(user.id, 'offer');
  if (wait) return error(429, 'slow_down', `Too many requests. Try again ${wait}.`);
  const repository = await getRepository();
  const found = await storeAt(repository, request.params.kind, request.params.ownerId);
  if (!found || found.kind !== 'forwarder' || !isLive(found.store) || found.owner.suspended) return error(404, 'not_found', 'No such store.');
  const { kind, owner, store, key } = found;
  if (worksFor(owner, user.id, kind)) return error(400, 'own_store', 'This is your own store.');
  if (await messagesBlocked(owner.id, user.id, repository)) return blockedHere();
  const input = await body<{
    laneId?: string | null; originCountry?: string; destinationCountry?: string; mode?: string;
    what?: string; weightKg?: number; battery?: string; notes?: string;
  }>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');
  const lane = input.laneId ? lanesOf(store as ForwarderProfile).find((row) => row.id === input.laneId) : undefined;
  const route = lane
    ? { laneId: lane.id, originCountry: lane.originCountry, destinationCountry: lane.destinationCountry, mode: lane.mode }
    : {
      laneId: null,
      originCountry: text(input.originCountry, 60),
      destinationCountry: text(input.destinationCountry, 60),
      mode: (MODES as readonly string[]).includes(input.mode ?? '') ? input.mode as FreightLane['mode'] : 'air',
    };
  if (!route.originCountry || !route.destinationCountry) return error(400, 'no_route', 'Say where it ships from and to.');
  const what = text(input.what, 1000);
  if (!what) return error(400, 'incomplete', 'Say what you are sending.');
  // A per-kg price means nothing without a rough weight to price against.
  const approxKg = Math.round(Math.min(100_000, Math.max(0, Number(input.weightKg) || 0)) * 10) / 10;
  if (!approxKg) return error(400, 'no_weight', 'Say roughly how many kg you are sending.');
  const account = await repository.getUserById(user.id);
  const now = new Date().toISOString();
  const name = account?.displayName ?? user.displayName;
  const quote: CustomQuote = {
    id: `qt_${randomUUID()}`, type: 'quote', storeId: key, kind, ownerId: owner.id,
    storeName: store.companyName, storeSlug: store.directorySlug, number: quoteNumber(),
    customerId: user.id, customerName: name, customerHandle: account?.username ?? null,
    route,
    ask: {
      what,
      weightKg: approxKg,
      battery: input.battery === 'loose' || input.battery === 'in_device' ? input.battery : 'none',
      notes: text(input.notes, 1000),
    },
    status: 'asked', offer: null,
    expiresAt: latestExpiry(),
    used: 0,
    history: [{ at: now, by: user.id, byName: name, note: 'Asked for a quote.' }],
    createdAt: now, updatedAt: now,
  };
  await repository.saveServiceWork(quote);
  await notify(repository, crewIds(owner, kind), {
    kind: 'service_store', title: `Quote asked ${quote.number} · ${laneLabel(route)}`,
    body: `${name}: ${what.slice(0, 120)}`, link: quoteConsoleLink(quote),
  }, { except: user.id });
  return json(201, quoteView(quote, 'customer', store));
}

/** GET /api/me/service-quotes - the quotes this person asked for, expired ones gone. */
async function myQuotes(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const rows = await liveQuotes(repository, await repository.listServiceQuotesFor(user.id));
  return json(200, { quotes: rows.map((quote) => ({ quote, usable: quoteIsUsable(quote) })) });
}

/** GET /api/service-stores/{kind}/{ownerId}/quotes - the team's list. */
async function storeQuotes(request: HttpRequest, _context: InvocationContext) {
  const found = await crewStore(request);
  if (found.refusal) return found.refusal;
  const rows = await liveQuotes(found.repository, await found.repository.listServiceWork<CustomQuote>(found.key, 'quote'));
  return json(200, { quotes: rows.map((quote) => ({ quote, usable: quoteIsUsable(quote) })) });
}

async function quoteFor(request: HttpRequest) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const found = await storeAt(repository, request.params.kind, request.params.ownerId);
  if (!found) return { refusal: error(404, 'not_found', 'No such quote.') } as const;
  const quote = await repository.getServiceWork<CustomQuote>(found.key, request.params.id ?? '');
  if (!quote || quote.type !== 'quote') return { refusal: error(404, 'not_found', 'No such quote.') } as const;
  if (quoteIsExpired(quote)) {
    await repository.deleteServiceWork(found.key, quote.id);
    return { refusal: error(404, 'expired', 'That quote has expired and was deleted.') } as const;
  }
  const side: 'store' | 'customer' | null = rightsIn(found.owner, found.kind, user.id).includes('work') ? 'store'
    : quote.customerId === user.id ? 'customer' : null;
  if (!side) return { refusal: error(404, 'not_found', 'No such quote.') } as const;
  return { refusal: null, user, repository, quote, side, ...found } as const;
}

/** GET /api/service-quotes/{kind}/{ownerId}/{id} */
async function getQuote(request: HttpRequest, _context: InvocationContext) {
  const found = await quoteFor(request);
  if (found.refusal) return found.refusal;
  return json(200, quoteView(found.quote, found.side, found.store));
}

/**
 * POST /api/service-quotes/{kind}/{ownerId}/{id}/act
 *
 * The team: `offer` (price it, or change the price - the expiry is theirs to
 * set, at most three months out) or `decline`. The customer: `withdraw`,
 * which deletes it.
 */
async function actOnQuote(request: HttpRequest, _context: InvocationContext) {
  const found = await quoteFor(request);
  if (found.refusal) return found.refusal;
  const { quote, side, user, repository, store, key } = found;
  const input = await body<{
    action?: string; ratePerKgMinor?: number; minChargeKg?: number; transitDaysMin?: number; transitDaysMax?: number;
    batteries?: string; note?: string; expiresAt?: string; warehouses?: unknown;
    /** When the offer on the customer's screen was sent. */
    seenAt?: string;
  }>(request);
  const actor = await repository.getUserById(user.id);
  const byName = actor?.displayName ?? user.displayName;
  const now = new Date().toISOString();

  if (input?.action === 'withdraw') {
    if (side !== 'customer') return error(403, 'forbidden', 'Only who asked can withdraw it.');
    await repository.deleteServiceWork(key, quote.id);
    return json(200, { deleted: true });
  }
  if (input?.action === 'accept' || input?.action === 'reject') {
    if (side !== 'customer') return error(403, 'forbidden', 'Only the customer can answer a quote.');
    if (!quoteIsOpen(quote)) return error(409, 'not_open', 'That quote is not waiting for an answer.');
    const accepted = input.action === 'accept';
    // Priced again while they were reading: they agree to what they saw, or look again.
    if (accepted && input.seenAt && input.seenAt !== quote.offer?.sentAt) {
      return error(409, 'price_changed', 'The forwarder changed this quote a moment ago. Check the new terms and accept again.');
    }
    quote.status = accepted ? 'accepted' : 'rejected';
    if (accepted) quote.acceptedAt = now;
    quote.history = [...quote.history, { at: now, by: user.id, byName, note: accepted ? 'Accepted the quote.' : `Rejected the quote${input.note ? ` — ${text(input.note, 300)}` : ''}.` }];
    quote.updatedAt = now;
    await repository.saveServiceWork(quote);
    await notify(repository, crewIds(found.owner, found.kind), {
      kind: 'service_store',
      title: accepted ? `${byName} accepted quote ${quote.number}` : `${byName} rejected quote ${quote.number}`,
      body: accepted ? 'They can send parcels on it now - each is weighed and billed at the quoted rate.' : 'You can price it again.',
      link: quoteConsoleLink(quote),
    }, { except: user.id });
    return json(200, quoteView(quote, side, store));
  }
  if (side !== 'store') return error(403, 'forbidden', 'That needs the "work" right in this store.');
  if (input?.action === 'decline') {
    quote.status = 'declined';
    quote.history = [...quote.history, { at: now, by: user.id, byName, note: `Declined${input.note ? ` — ${text(input.note, 300)}` : ''}.` }];
  } else if (input?.action === 'offer') {
    if (await messagesBlocked(quote.ownerId, quote.customerId, repository)) return error(403, 'blocked', NOT_REACHABLE);
    const read = readOffer(input, byName, now);
    if ('error' in read) return error(400, read.code, read.error);
    quote.offer = read.offer;
    quote.status = 'quoted';
    quote.acceptedAt = null;
    quote.expiresAt = read.expiresAt;
    quote.history = [...quote.history, { at: now, by: user.id, byName, note: `Quoted ${quoteTerms(read.offer, rupeesOf)} until ${read.expiresAt.slice(0, 10)}.` }];
  } else {
    return error(400, 'invalid_action', 'Unknown move.');
  }
  quote.updatedAt = now;
  await repository.saveServiceWork(quote);
  // A price goes into the chat with the customer as a card they accept or reject there.
  const inChat = quote.status === 'quoted'
    ? await messageFromServiceStore(repository, quote.ownerId, quote.kind, user.id, quote.customerId, `Here's our quote for ${laneLabel(quote.route)}.`, quoteMessage(quote))
    : null;
  if (!inChat) {
    await notify(repository, [quote.customerId], {
      kind: 'service_store',
      title: quote.status === 'quoted' ? `${store.companyName} quoted ${quote.number}` : `${store.companyName} declined ${quote.number}`,
      body: quote.status === 'quoted' && quote.offer
        ? `${quoteTerms(quote.offer, rupeesOf)} · accept it to start shipping`
        : 'They cannot price this one.',
      link: quoteLink(quote),
    }, { except: user.id });
  }
  return json(200, quoteView(quote, side, store));
}

export const askQuoteRoute = handler(askQuote);
export const myQuotesRoute = handler(myQuotes);
export const storeQuotesRoute = handler(storeQuotes);
export const quoteRoute = handler(getQuote);
export const quoteActRoute = handler(actOnQuote);
export const sendQuoteRoute = handler(sendQuote);

app.http('svc-quote-ask', { ...anon, methods: ['POST'], route: 'service-store/{kind}/{ownerId}/quotes', handler: askQuoteRoute });
app.http('svc-my-quotes', { ...anon, methods: ['GET'], route: 'me/service-quotes', handler: myQuotesRoute });
app.http('svc-store-quotes', { ...anon, methods: ['GET'], route: 'service-stores/{kind}/{ownerId}/quotes', handler: storeQuotesRoute });
app.http('svc-quote', { ...anon, methods: ['GET'], route: 'service-quotes/{kind}/{ownerId}/{id}', handler: quoteRoute });
app.http('svc-quote-send', { ...anon, methods: ['POST'], route: 'service-store/{kind}/{ownerId}/quotes/send', handler: sendQuoteRoute });
app.http('svc-quote-act', { ...anon, methods: ['POST'], route: 'service-quotes/{kind}/{ownerId}/{id}/act', handler: quoteActRoute });
