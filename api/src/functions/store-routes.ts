import { foldText } from '../../../shared/fold.js';
import { GONE } from '../../../shared/parties.js';
import { clip } from '../../../shared/clip.js';
import { newStudioRefund, refundPending, refundToSend, refundUnsent } from '../../../shared/studio-refund.js';
import { askForDetails, sendRefund, studioCrew, studioJobsLink, tellNeedsDetails } from '../studio-refunds.js';
import { jobProof } from '../storage/proofs.js';
import { checkBehaviour } from '../behaviour-watch.js';
import { fullNameOf } from '../../../shared/names.js';
import { copiedPieces } from '../copied-photo.js';
import { noteHabit, tipReviewer, watchPageRatings } from '../habits.js';
import { isProActive } from '../../../shared/billing.js';
import { reviewTextProblem, cleanReviewText } from '../../../shared/review-text.js';
import { randomUUID } from 'node:crypto';
import { checkUsername, plainLetters, USERNAME_PROBLEMS } from '../../../shared/handles.js';
import { keepAddress, savingRename } from '../voices.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type {
  ArtistJob, ArtistOffering, ArtistProfile, ForwarderProfile, FreightLane, InsurancePlan, Lot, Order, OrderAddOn,
  PaymentWay, PortfolioPiece, SellerPaymentDetails, StoreCore, StoreLink, StoreRight, StoreStatus, User,
} from '../../../shared/models.js';
import {
  ARTIST_JOB_MOVES, FREIGHT_MODES, STORE_KINDS, STORE_RIGHTS, STORE_ACCENTS, applicationGaps, coverIsOpen, goodsMinor,
  hasRight, insuranceQuote, isLive, jobActionsFor, jobHoldsTheirPiece, jobNeedsArtist, jobIsLive, laneLabel, liveAddOns, liveLanes, liveOfferings,
  livePlans, memberEntry, partId, rightsIn, statusOf, storeChatHandle, storeOf, storeSlug, transitLabel, type ArtistJobAction, type StoreKind,
} from '../../../shared/service-stores.js';
import {
  batteryFits, batteryRuleOf, followId, publicPiece, formOf, laneFromMinor, readAddons, readForm, readFormUrl, readInfoRows, readOptions, readVolumetric, readWarehouse, readWarehouses, standingOf, storeKey,
  type ServiceRequest, type Standing,
} from '../../../shared/service-work.js';
import type { BatteryContent, BatteryRule, ServiceFormField, StoreWarehouse } from '../../../shared/models.js';
import { crewButtons, photosFor, readyGated, supplierIdOf, type CrewRole } from '../../../shared/services.js';
import {
  currentStepOf, lotEndIndex, lotNo, lotNumberFrom, lotOffset, lotTag, renderStepText, routeOf, stepTickKey, ticksOf,
} from '../../../shared/routes.js';
import { isCancelledLike, isStopped, protectionFeeMinor } from '../../../shared/orders.js';
import { marketSettings } from '../settings.js';
import { availableManagers, feeGst, managerName, pickManager, quoteFee, saveCharged } from '../community.js';
import { isPaymentWayEmpty, orderMoney, rupees, upiProblem } from '../../../shared/payments.js';
import { can } from '../../../shared/stores.js';
import { getAuthService } from '../auth/index.js';
import { ratingIsNews, ratingRefusal } from '../rating-guard.js';
import { listingsAt } from '../data/batch.js';
import { getRepository } from '../data/index.js';
import { withOwners } from '../data/lot-owners.js';
import { forwarderTookLot } from '../service-access.js';
import { tellForwarders } from '../forwarder-news.js';
import { ownedLot } from './fulfilment-routes.js';
import { asBuyerSees, isPendingUndo, lotIsDone } from '../../../shared/fulfilment.js';
import { tooFast } from '../rate-limit.js';
import { messagesBlocked } from './message-routes.js';
import { joinedAt } from '../crew.js';
import { simulatedMoneyRefused } from '../simulated-money.js';
import { gistOf } from '../../../shared/notifications.js';
import { notify, orderNames } from './notify.js';
import { COVER_REMOVED, choiceLink, choiceMessage, isOfferChoice, orderMessage, settlePriceChange } from '../offer-refund.js';
import { addOpsAlert, resolveOpsAlerts } from '../ops-inbox.js';
import { stableId } from '../stable-id.js';
import { error, handler, json } from './http.js';
import { audited } from '../audit.js';
import { config } from '../config.js';
import { createDemoStores } from '../demo-stores.js';
import { insightsOf } from '../../../shared/service-insights.js';
import { pageReviewSubject, serviceRecord, type ServiceRecordView } from '../service-record.js';
import type { ServiceLevel } from '../../../shared/service-growth.js';
import type { StickerView } from '../../../shared/quest.js';
import { ownPhotoName, ownPhotos } from '../storage/index.js';
import { claimPhotos } from '../storage/release.js';
import { REVIEW_PHOTO_MAX } from '../../../shared/models.js';
import { money, text } from './fields.js';
import { logError } from '../log.js';

/**
 * Service stores: applying for one, running one, and the people it serves.
 *
 * Four audiences meet here, and each route says which one it is for:
 *
 * - the person applying, and then running the store with their team;
 * - the operator who reads the application and opens the store;
 * - the shop booking a forwarder on a lot, or a buyer adding cover or
 *   commissioning an artist on their order;
 * - anyone browsing a store's public page.
 *
 * And the crew: whoever a lot names - supplier, handler, forwarder - gets the
 * lot's orders with exactly the buttons the shop's route handed them.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

const KIND_SET = new Set<string>(STORE_KINDS);
const isKind = (value: unknown): value is StoreKind => typeof value === 'string' && KIND_SET.has(value);

async function body<T>(request: HttpRequest): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

const count = (value: unknown, max = 365): number => {
  const amount = Math.round(Number(value));
  return Number.isFinite(amount) && amount > 0 ? Math.min(amount, max) : 0;
};
const url = (value: unknown): string | null => {
  const raw = text(value, 600);
  return /^(https?:\/\/|data:image\/)/i.test(raw) ? raw : null;
};

/** The team behind a store: the owner and every member who may do the work. */
function crewOf(owner: User, kind: StoreKind, right: StoreRight = 'work'): string[] {
  const store = storeOf(owner, kind);
  return [owner.id, ...(store?.team ?? []).filter((member) => rightsIn(owner, kind, member.userId).includes(right)).map((m) => m.userId)];
}

function storeCardOf(owner: User) {
  return {
    ownerId: owner.id,
    name: owner.sellerProfile?.storefrontName ?? owner.displayName,
    handle: owner.sellerProfile?.username ?? owner.username ?? null,
  };
}

/* ── Reading a store in from a form ──────────────────────────────────── */

interface StoreBody {
  kind?: StoreKind;
  /** The store's own username: chosen when applying, changed later from the console. */
  username?: string;
  companyName?: string; tagline?: string; description?: string;
  logoUrl?: string | null; coverUrl?: string | null; accent?: string;
  address?: string; city?: string; country?: string; businessId?: string | null; since?: number | null;
  contactEmail?: string; contactPhone?: string; links?: StoreLink[];
  listedInDirectory?: boolean;
  payment?: SellerPaymentDetails | null;
  requestForm?: Partial<ServiceFormField>[] | null;
  terms?: string;
  serviceOptions?: unknown;
  formUrl?: string | null;
  // Forwarder
  lanes?: Partial<FreightLane>[]; insurance?: Partial<InsurancePlan>[];
  warehouse?: Partial<StoreWarehouse> | null;
  autoAccept?: boolean; claimedMonthlyCapacityKg?: number | null;
  coverPayment?: 'upfront' | 'with_bill';
  // Artist
  specialties?: string[]; offerings?: Partial<ArtistOffering>[]; portfolio?: Partial<PortfolioPiece>[];
  acceptingWork?: boolean; studioAddress?: string;
}

function readLanes(input: unknown, previous: FreightLane[] = []): FreightLane[] {
  if (!Array.isArray(input)) return previous;
  return input.slice(0, 24).map((raw: Partial<FreightLane>) => ({
    id: text(raw.id, 40) || partId('lane'),
    originCity: text(raw.originCity, 60),
    originCountry: text(raw.originCountry, 60) || 'China',
    destinationCity: text(raw.destinationCity, 60),
    destinationCountry: text(raw.destinationCountry, 60) || 'India',
    mode: (FREIGHT_MODES as readonly string[]).includes(raw.mode as string) ? raw.mode as FreightLane['mode'] : 'air',
    ratePerKgMinor: money(raw.ratePerKgMinor),
    minChargeKg: Math.max(0, Math.min(10_000, Number(raw.minChargeKg) || 0)),
    domesticPerKgMinor: money(raw.domesticPerKgMinor),
    transitDaysMin: count(raw.transitDaysMin, 180),
    transitDaysMax: count(raw.transitDaysMax, 180),
    customsIncluded: raw.customsIncluded === true,
    note: text(raw.note, 200),
    active: raw.active !== false,
    products: readOptions(raw.products, 'prod'),
    volumetric: readVolumetric(raw.volumetric),
    warehouse: readWarehouse(raw.warehouse),
    warehouses: readWarehouses(raw.warehouses),
    orderInfo: text(raw.orderInfo, 2000),
    terms: text(raw.terms, 4000),
    extras: readInfoRows(raw.extras),
    batteries: (['all', 'in_device', 'none'] as const).includes(raw.batteries as BatteryRule)
      ? raw.batteries as BatteryRule
      : batteryRuleOf({ batteryAllowed: raw.batteryAllowed }),
  })).filter((lane) => lane.originCountry && lane.destinationCountry);
}

function readPlans(input: unknown, previous: InsurancePlan[] = []): InsurancePlan[] {
  if (!Array.isArray(input)) return previous;
  return input.slice(0, 8).map((raw: Partial<InsurancePlan>) => ({
    id: text(raw.id, 40) || partId('plan'),
    name: text(raw.name, 60) || 'Transit cover',
    coverPercent: Math.max(1, Math.min(100, Math.round(Number(raw.coverPercent) || 100))),
    // Zero is free cover, which a forwarder may include on every parcel.
    premiumBasisPoints: raw.premiumBasisPoints === undefined || raw.premiumBasisPoints === null || !Number.isFinite(Number(raw.premiumBasisPoints))
      ? 150 : Math.max(0, Math.min(3_000, Math.round(Number(raw.premiumBasisPoints)))),
    minPremiumMinor: money(raw.minPremiumMinor),
    maxCoverMinor: money(raw.maxCoverMinor) || null,
    terms: text(raw.terms, 1200),
    active: raw.active !== false,
  }));
}

function readOfferings(input: unknown, previous: ArtistOffering[] = []): ArtistOffering[] {
  if (!Array.isArray(input)) return previous;
  return input.slice(0, 20).map((raw: Partial<ArtistOffering>) => ({
    id: text(raw.id, 40) || partId('svc'),
    name: text(raw.name, 60),
    description: text(raw.description, 400),
    priceFromMinor: money(raw.priceFromMinor),
    turnaroundDays: count(raw.turnaroundDays, 365),
    active: raw.active !== false,
    products: readOptions(raw.products, 'var'),
    includes: text(raw.includes, 2000),
    orderInfo: text(raw.orderInfo, 2000),
    terms: text(raw.terms, 4000),
    extras: readInfoRows(raw.extras),
  })).filter((offering) => offering.name);
}

const AVAILABILITY = new Set(['ready', 'on_request', 'unavailable']);
/** A portfolio picture: uploaded here (served under /api/photos), or a link. */
const pieceUrl = (value: unknown): string => {
  const raw = text(value, 600);
  return /^\/api\/photos\/[^/?#]+$/.test(raw) ? raw : url(raw) ?? '';
};

function readPortfolio(input: unknown, previous: PortfolioPiece[] = []): PortfolioPiece[] {
  if (!Array.isArray(input)) return previous;
  const before = new Map(previous.map((piece) => [piece.id, piece]));
  return input.slice(0, 36).map((raw: Partial<PortfolioPiece>): PortfolioPiece => {
    const id = text(raw.id, 40) || partId('pic');
    const was = before.get(id);
    const availability = typeof raw.availability === 'string' && AVAILABILITY.has(raw.availability) ? raw.availability : 'unavailable';
    const price = money(raw.priceMinor);
    return {
      id,
      url: pieceUrl(raw.url),
      caption: text(raw.caption, 120),
      title: text(raw.title, 80),
      availability,
      ...(price ? { priceMinor: price } : {}),
      medium: text(raw.medium, 80),
      size: text(raw.size, 60),
      photos: (Array.isArray(raw.photos) ? raw.photos : []).map(pieceUrl).filter(Boolean).slice(0, 6),
      // Who it is held for and when it sold are the orders' to say, not the form's.
      heldFor: was?.heldFor ?? null,
      soldAt: availability === 'ready' ? (was?.soldAt ?? null) : null,
      soldTo: availability === 'ready' ? (was?.soldTo ?? null) : null,
      // Asked about once per photo: a new photo is a new question.
      ...(was?.copyCheck && was.url === pieceUrl(raw.url) ? { copyCheck: was.copyCheck } : {}),
    };
  }).filter((piece) => piece.url);
}

function readLinks(input: unknown, previous: StoreLink[] = []): StoreLink[] {
  if (!Array.isArray(input)) return previous;
  return input.slice(0, 6).map((raw: Partial<StoreLink>) => ({
    label: text(raw.label, 40) || 'Link',
    url: url(raw.url) ?? '',
  })).filter((link) => link.url && !link.url.startsWith('data:'));
}

function readPayment(input: unknown, previous: SellerPaymentDetails | null | undefined): SellerPaymentDetails | null {
  if (input === undefined) return previous ?? null;
  if (!input || typeof input !== 'object') return null;
  const raw = input as SellerPaymentDetails;
  const ways = [raw, ...(Array.isArray(raw.more) ? raw.more : [])]
    .slice(0, MAX_PAYMENT_WAYS)
    .map((way) => readPaymentWay(way && typeof way === 'object' ? way : {}))
    .filter((way) => !isPaymentWayEmpty(way));
  if (ways.length === 0) return null;
  const [first, ...more] = ways;
  return { ...first, more };
}

/** A store's ways to pay: the first, and a few more for a second UPI app or a bank account. */
const MAX_PAYMENT_WAYS = 5;

function readPaymentWay(raw: PaymentWay): PaymentWay {
  const qr = text(raw.qrUrl, 500);
  return {
    label: text(raw.label, 40) || null,
    upiId: text(raw.upiId, 80) || null,
    accountName: text(raw.accountName, 80) || null,
    accountNumber: text(raw.accountNumber, 40) || null,
    ifsc: text(raw.ifsc, 20) || null,
    instructions: text(raw.instructions, 300) || null,
    qrUrl: qr && !qr.startsWith('data:') ? qr : null,
  };
}

/** Every way to pay in a request body, as sent - for checking before anything is read. */
function bodyPaymentWays(input: StoreBody): PaymentWay[] {
  const raw = input.payment as SellerPaymentDetails | null | undefined;
  if (!raw || typeof raw !== 'object') return [];
  return [raw, ...(Array.isArray(raw.more) ? raw.more : [])].filter((way): way is PaymentWay => Boolean(way && typeof way === 'object'));
}

/** The first UPI ID in the body that no UPI app would issue, as the words to say about it. */
function badPaymentUpi(input: StoreBody): string | null {
  for (const way of bodyPaymentWays(input)) {
    const problem = upiProblem(way.upiId ?? undefined);
    if (problem) return problem;
  }
  return null;
}

/**
 * A refusal when the logo or cover is not a picture uploaded here. Pictures
 * from other servers would show those servers every visitor, and the site's
 * policy does not load them.
 */
async function foreignImage(input: StoreBody) {
  for (const value of [input.logoUrl, input.coverUrl]) {
    const link = typeof value === 'string' ? value.trim() : '';
    if (link && (link.length > 500 || !(await ownPhotoName(link)))) {
      return error(400, 'invalid_photo', 'Upload the logo and cover here rather than linking to them.');
    }
  }
  for (const way of bodyPaymentWays(input)) {
    const link = typeof way.qrUrl === 'string' ? way.qrUrl.trim() : '';
    if (link && (link.length > 500 || !(await ownPhotoName(link)))) {
      return error(400, 'invalid_photo', 'Upload the UPI QR screenshot here rather than linking to it.');
    }
  }
  return null;
}

/**
 * A store as the form describes it, laid over what is already there. One
 * reader for applying and for editing, so a field you can apply with is a
 * field you can correct afterwards.
 */
function mergeStore(kind: StoreKind, account: User, input: StoreBody): ForwarderProfile | ArtistProfile {
  const existing = storeOf(account, kind);
  const pick = <T,>(value: T | undefined, fallback: T): T => (value === undefined ? fallback : value);
  const name = text(input.companyName, 80) || existing?.companyName || account.displayName;
  const core: StoreCore = {
    companyName: name,
    handle: existing?.handle ?? null,
    ...(existing?.chatAddress ? { chatAddress: existing.chatAddress } : {}),
    directorySlug: existing?.directorySlug ?? storeSlug(name, account.id),
    description: input.description === undefined ? (existing?.description ?? '') : text(input.description, 2000),
    contactEmail: input.contactEmail === undefined ? (existing?.contactEmail ?? account.email ?? '') : text(input.contactEmail, 120),
    contactPhone: input.contactPhone === undefined ? (existing?.contactPhone ?? account.phone ?? '') : text(input.contactPhone, 40),
    trust: existing?.trust ?? { score: 0, completedTransactions: 0, disputesLost: 0, computedAt: null },
    listedInDirectory: pick(input.listedInDirectory, existing?.listedInDirectory ?? true) !== false,
    status: existing?.status,
    application: existing?.application ?? null,
    tagline: input.tagline === undefined ? (existing?.tagline ?? '') : text(input.tagline, 120),
    logoUrl: input.logoUrl === undefined ? (existing?.logoUrl ?? null) : url(input.logoUrl),
    coverUrl: input.coverUrl === undefined ? (existing?.coverUrl ?? null) : url(input.coverUrl),
    accent: (STORE_ACCENTS as readonly string[]).includes(input.accent ?? '') ? input.accent : (existing?.accent ?? (kind === 'artist' ? 'pink' : 'aqua')),
    address: input.address === undefined ? (existing?.address ?? '') : text(input.address, 300),
    city: input.city === undefined ? (existing?.city ?? '') : text(input.city, 60),
    country: input.country === undefined ? (existing?.country ?? '') : text(input.country, 60),
    businessId: input.businessId === undefined ? (existing?.businessId ?? null) : text(input.businessId, 60) || null,
    since: input.since === undefined ? (existing?.since ?? null)
      : (Number(input.since) >= 1950 && Number(input.since) <= 2100 ? Math.round(Number(input.since)) : null),
    links: readLinks(input.links, existing?.links ?? []),
    team: existing?.team ?? [],
    payment: readPayment(input.payment, existing?.payment),
    requestForm: input.requestForm === undefined ? (existing?.requestForm ?? null)
      : input.requestForm === null ? null : readForm(kind, input.requestForm),
    terms: input.terms === undefined ? (existing?.terms ?? '') : text(input.terms, 4000),
    serviceOptions: input.serviceOptions === undefined ? (existing?.serviceOptions ?? []) : readAddons(input.serviceOptions),
    formUrl: input.formUrl === undefined ? (existing?.formUrl ?? null) : readFormUrl(input.formUrl),
  };

  if (kind === 'forwarder') {
    const previous = account.forwarderProfile;
    const lanes = readLanes(input.lanes, previous?.lanes ?? []);
    return {
      ...core,
      lanes,
      // The directory's old shape, kept in step with the priced lanes.
      routes: lanes.length > 0
        ? lanes.filter((lane) => lane.active).map((lane) => ({
          originCity: lane.originCity,
          destinationCity: lane.destinationCity,
          claimedTurnaroundDays: lane.transitDaysMax || lane.transitDaysMin,
          ratePerKgMinor: lane.ratePerKgMinor,
          currency: 'INR',
        }))
        : (previous?.routes ?? []),
      claimedMonthlyCapacityKg: input.claimedMonthlyCapacityKg === undefined
        ? (previous?.claimedMonthlyCapacityKg ?? null)
        : count(input.claimedMonthlyCapacityKg, 10_000_000) || null,
      insurance: readPlans(input.insurance, previous?.insurance ?? []),
      warehouse: input.warehouse === undefined ? (previous?.warehouse ?? null) : readWarehouse(input.warehouse),
      autoAccept: pick(input.autoAccept, previous?.autoAccept ?? true) === true,
      coverPayment: input.coverPayment === 'upfront' || input.coverPayment === 'with_bill'
        ? input.coverPayment : (previous?.coverPayment ?? 'with_bill'),
    };
  }

  const previous = account.artistProfile;
  return {
    ...core,
    specialties: Array.isArray(input.specialties)
      ? [...new Set(input.specialties.map((tag) => text(tag, 30)).filter(Boolean))].slice(0, 12)
      : (previous?.specialties ?? []),
    offerings: readOfferings(input.offerings, previous?.offerings ?? []),
    portfolio: readPortfolio(input.portfolio, previous?.portfolio ?? []),
    acceptingWork: pick(input.acceptingWork, previous?.acceptingWork ?? true) !== false,
    studioAddress: input.studioAddress === undefined ? (previous?.studioAddress ?? '') : text(input.studioAddress, 400),
  };
}

function setStore(account: User, kind: StoreKind, store: ForwarderProfile | ArtistProfile): void {
  if (kind === 'forwarder') account.forwarderProfile = store as ForwarderProfile;
  else account.artistProfile = store as ArtistProfile;
}

/* ── Applying ────────────────────────────────────────────────────────── */

/**
 * Claims the store's own username, as a shop claims its own: from the one
 * namespace people and shops share, the new one held before the old one is
 * let go, so a rename that hits a taken name loses nothing. Null when it is
 * fine (or unchanged), otherwise the refusal to send.
 */
async function claimStoreHandle(repository: Repo, account: User, kind: StoreKind, store: StoreCore, raw: string | undefined, required: boolean) {
  const wanted = (raw ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!wanted) {
    if (!required || store.handle) return null;
    // The form always offers one; a caller that sent none gets one from the name, free or numbered.
    const base = plainLetters(store.companyName).replace(/[^a-z0-9]+/g, '').slice(0, 24) || kind;
    for (let n = 0; n < 20; n += 1) {
      const pick = n === 0 ? base : `${base}${n + 1}`;
      if (pick.length >= 3 && checkUsername(pick) === null && await repository.reserveHandle(pick, account.id, true, kind)) {
        store.handle = pick;
        return null;
      }
    }
    return error(400, 'no_username', 'Pick a username for your store - it is how people find and message it.');
  }
  if (wanted === store.handle) return null;
  const problem = checkUsername(wanted);
  if (problem) return error(400, 'invalid_username', USERNAME_PROBLEMS[problem]);
  if (!(await repository.reserveHandle(wanted, account.id, true, kind))) {
    return error(409, 'username_taken', `@${wanted} is already taken.`);
  }
  // Its chats stay where they are: under the username it had, or its slug when it was open before usernames.
  // The old name is let go only once the store is saved under the new one.
  keepAddress(store, store.handle ?? (isLive(store) ? storeChatHandle(kind, store) : null));
  store.handle = wanted;
  return null;
}

/**
 * POST /api/me/services/apply - send a store for review, or send it back.
 *
 * Anyone can apply; nothing is listed or bookable until an operator approves
 * it. A live store is edited from its console instead - applying again would
 * take it off the directory while somebody re-reads what they already passed.
 */
async function apply(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const input = await body<StoreBody>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');
  if (!isKind(input.kind)) return error(400, 'invalid_kind', 'Apply for a forwarding company or an artist studio.');
  const kind = input.kind;

  const repository = await getRepository();
  const account = await repository.getUserById(user.id);
  if (!account) return error(404, 'not_found', 'No such account.');

  const status = statusOf(storeOf(account, kind));
  if (status === 'approved') return error(409, 'already_live', 'Your store is live. Edit it from its console.');
  if (status === 'suspended') return error(409, 'suspended', 'This store is suspended. Message Figmark to talk about it.');
  const foreign = await foreignImage(input);
  if (foreign) return foreign;
  const badUpi = badPaymentUpi(input);
  if (badUpi) return error(400, 'invalid_upi', badUpi);

  const store = mergeStore(kind, account, input);
  const gaps = applicationGaps(kind, store, { applying: true });
  if (gaps.length > 0) return error(400, 'incomplete', `Still needed: ${gaps.join(', ')}.`);
  const naming = await claimStoreHandle(repository, account, kind, store, input.username, true);
  if (naming) return naming;

  const now = new Date().toISOString();
  store.status = 'pending';
  store.application = {
    submittedAt: now,
    history: [
      ...(store.application?.history ?? []),
      { at: now, by: user.id, status: 'pending', note: status ? 'Sent back for review.' : 'Application sent.' },
    ],
  };
  const before = account.artistProfile?.portfolio ?? [];
  const was = storeOf(account, kind)?.handle;
  setStore(account, kind, store);
  account.updatedAt = now;
  if (kind === 'artist') await askAboutCopies(repository, account, before);
  const saved = await savingRename(repository, store, was, store.handle, () => repository.updateUser(account));

  // Into the console's alert bell, pointing at this one application. One open
  // alert per application: a re-send closes the earlier one before raising its own.
  const link = storeReviewLink(kind, account.id);
  await resolveOpsAlerts(repository, link);
  const label = kind === 'forwarder' ? 'freight forwarder' : 'artist studio';
  const where = [store.city, store.country].filter(Boolean).join(', ');
  await addOpsAlert(repository, {
    kind: 'other',
    title: status === 'changes' || status === 'rejected' || status === 'pending'
      ? `Updated ${label} application: ${store.companyName}`
      : `New ${label} application: ${store.companyName}`,
    body: `${store.companyName}${where ? ` (${where})` : ''} is waiting for review.${status === 'changes' ? ' Sent back after changes were asked for.' : ''}`,
    link,
  });
  return json(200, { kind, store: storeOf(saved, kind) });
}

/** Where in the console one application is reviewed, as the alert bell links to it. */
function storeReviewLink(kind: StoreKind, ownerId: string): string {
  return `stores/${kind}/${ownerId}`;
}

/* ── Running one ─────────────────────────────────────────────────────── */

async function storeFor(request: HttpRequest, right: StoreRight | null, fixedKind?: StoreKind) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const kind = fixedKind ?? request.params.kind;
  const ownerId = request.params.ownerId;
  if (!isKind(kind) || !ownerId) return { refusal: error(404, 'not_found', 'No such store.') } as const;
  const repository = await getRepository();
  const owner = await repository.getUserById(ownerId);
  const store = owner ? storeOf(owner, kind) : null;
  if (!owner || !store) return { refusal: error(404, 'not_found', 'No such store.') } as const;
  const rights = rightsIn(owner, kind, user.id);
  if (rights.length === 0 || (right && !rights.includes(right))) {
    return { refusal: error(403, 'forbidden', right ? `That needs the "${right}" right in this store.` : 'You do not work in this store.') } as const;
  }
  return { refusal: null, user, kind, owner, store, rights, repository } as const;
}

function consoleView(owner: User, kind: StoreKind, viewerId: string) {
  const store = storeOf(owner, kind)!;
  return {
    kind,
    ownerId: owner.id,
    ownerName: owner.displayName,
    /** The store's own chat voice, which the crew writes to customers in. */
    handle: storeChatHandle(kind, store),
    isOwner: owner.id === viewerId,
    rights: rightsIn(owner, kind, viewerId),
    status: statusOf(store),
    store,
  };
}

/** GET /api/service-stores/{kind}/{ownerId} - the store, as its team sees it. */
async function storeConsole(request: HttpRequest, _context: InvocationContext) {
  const found = await storeFor(request, null);
  if (found.refusal) return found.refusal;
  return json(200, consoleView(found.owner, found.kind, found.user.id));
}

/**
 * POST /api/service-stores/{kind}/{ownerId}/save - edit the store.
 *
 * A live store stays live through an edit: rates move every month, and making
 * a forwarder wait on review to change a price would make the prices lie.
 * What an operator approved was the business, not this week's rate card.
 */
async function saveStore(request: HttpRequest, _context: InvocationContext) {
  const found = await storeFor(request, 'store');
  if (found.refusal) return found.refusal;
  const input = await body<StoreBody>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');
  const { owner, kind, repository, user } = found;
  const foreign = await foreignImage(input);
  if (foreign) return foreign;
  const badUpi = badPaymentUpi(input);
  if (badUpi) return error(400, 'invalid_upi', badUpi);

  const store = mergeStore(kind, owner, input);
  if (isLive(store)) {
    const gaps = applicationGaps(kind, store);
    if (gaps.length > 0) return error(400, 'incomplete', `A live store needs: ${gaps.join(', ')}.`);
  }
  const naming = await claimStoreHandle(repository, owner, kind, store, input.username, false);
  if (naming) return naming;
  const was = storeOf(owner, kind)?.handle;
  if (store.handle !== was) forgetPageStats(kind, owner.id);
  const before = owner.artistProfile?.portfolio ?? [];
  setStore(owner, kind, store);
  owner.updatedAt = new Date().toISOString();
  if (kind === 'artist') await askAboutCopies(repository, owner, before);
  const saved = await savingRename(repository, store, was, store.handle, () => repository.updateUser(owner));
  return json(200, consoleView(saved, kind, user.id));
}

/**
 * New portfolio photos that somebody else already put on Figmark: marked on
 * the piece (before the account is saved), the artist asked whether it is
 * theirs, and the operators told. The piece stays up meanwhile.
 */
async function askAboutCopies(repository: Repo, owner: User, before: PortfolioPiece[]): Promise<void> {
  try {
    const profile = owner.artistProfile!;
    const found = await copiedPieces(repository, owner, before, profile.portfolio);
    if (found.length === 0) return;
    const at = new Date().toISOString();
    const ids = new Set(found.map((piece) => piece.id));
    profile.portfolio = profile.portfolio.map((piece) => (ids.has(piece.id) ? { ...piece, copyCheck: { at, confirmedAt: null } } : piece));
    const names = found.map((piece) => piece.title || piece.caption || 'a new piece').slice(0, 3).join(', ');
    await notify(repository, [owner.id], {
      kind: 'service_store',
      title: `Is this your own work? ${names}`,
      body: 'The photo matches one already on Figmark. If you made it, tap "It is my work" in your portfolio. If not, please remove it.',
      link: `/services/store/artist/${owner.id}?tab=store`,
    });
    for (const piece of found) {
      await noteHabit(repository, owner.id, { kind: 'portfolio_copies', ref: `${piece.id}:${piece.url}`, detail: `The studio is ${profile.companyName}; the piece is "${piece.title || piece.caption || 'untitled'}".` });
    }
  } catch (err) {
    logError('Could not check a portfolio for copied photos', err);
  }
}

/** POST /api/service-stores/artist/{ownerId}/pieces/{pieceId}/mine - the artist says a piece asked about is their own work. */
async function confirmPiece(request: HttpRequest, _context: InvocationContext) {
  const found = await storeFor(request, 'store', 'artist');
  if (found.refusal) return found.refusal;
  const { owner, repository, user } = found;
  const profile = owner.artistProfile!;
  const piece = (profile.portfolio ?? []).find((row) => row.id === request.params.pieceId);
  if (!piece?.copyCheck) return error(404, 'nothing_asked', 'Nothing was asked about that piece.');
  const now = new Date().toISOString();
  profile.portfolio = profile.portfolio.map((row) => (row.id === piece.id ? { ...row, copyCheck: { ...row.copyCheck!, confirmedAt: now } } : row));
  owner.updatedAt = now;
  const saved = await repository.updateUser(owner);
  return json(200, consoleView(saved, 'artist', user.id));
}
export const confirmPieceRoute = handler(confirmPiece);

/** POST /api/service-stores/{kind}/{ownerId}/team - add, change or remove a member. */
async function storeTeam(request: HttpRequest, _context: InvocationContext) {
  const found = await storeFor(request, null);
  if (found.refusal) return found.refusal;
  const input = await body<{ identifier?: string; rights?: StoreRight[]; remove?: string; member?: string; tag?: string }>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');
  const { owner, kind, repository, user } = found;
  const store = storeOf(owner, kind)!;
  const team = store.team ?? [];
  // Anybody may take themselves off a team, whatever they were given to do on it.
  if (input.remove && input.remove === user.id && user.id !== owner.id) {
    store.team = team.filter((member) => member.userId !== user.id);
    owner.updatedAt = new Date().toISOString();
    await repository.updateUser(owner);
    return json(200, { left: true });
  }
  if (!found.rights.includes('team')) return error(403, 'forbidden', 'That needs the "team" right in this store.');

  if (input.remove) {
    store.team = team.filter((member) => member.userId !== input.remove);
  } else if (input.member) {
    // Changing somebody already on the team: their rights, their tag, or both.
    const existing = team.find((row) => row.userId === input.member);
    if (!existing) return error(404, 'no_such_member', 'They are not on this team.');
    const rights = input.rights === undefined ? existing.rights
      : input.rights.filter((right) => (STORE_RIGHTS as readonly string[]).includes(right));
    if (rights.length === 0) return error(400, 'no_rights', 'Pick at least one thing they may do.');
    const tag = input.tag === undefined ? existing.tag : text(input.tag, 24);
    store.team = team.map((row) => (row.userId === existing.userId ? { ...row, rights, ...(tag ? { tag } : { tag: undefined }) } : row));
  } else {
    const identifier = text(input.identifier, 120).replace(/^@/, '');
    if (!identifier) return error(400, 'invalid_member', 'Name the person by @handle, email or phone.');
    const slow = await tooFast(user.id, 'staff_add');
    if (slow) return slow;
    const byHandle = await repository.getByHandle(identifier.toLowerCase());
    if (!(await repository.getUserByIdentifier(identifier)) && byHandle?.isStore) {
      return error(400, 'is_store', `@${identifier} is a store. Add the person behind it by their own username.`);
    }
    const member = (await repository.getUserByIdentifier(identifier)) ?? byHandle?.user ?? null;
    if (!member) return error(404, 'no_such_person', 'Nobody here goes by that.');
    if (member.id === owner.id) return error(400, 'is_owner', 'The owner already holds every right.');
    const rights = (input.rights ?? []).filter((right) => (STORE_RIGHTS as readonly string[]).includes(right));
    if (rights.length === 0) return error(400, 'no_rights', 'Pick at least one thing they may do.');
    const entry = { ...memberEntry(member.id, member.displayName, rights, user.id), ...(text(input.tag, 24) ? { tag: text(input.tag, 24) } : {}) };
    const existing = team.find((row) => row.userId === member.id);
    if (!existing && await messagesBlocked(owner.id, member.id, repository)) {
      return error(403, 'blocked', 'They are not taking messages from you, so you cannot add them.');
    }
    store.team = existing
      ? team.map((row) => (row.userId === member.id ? { ...entry, addedAt: row.addedAt, addedBy: row.addedBy } : row))
      : [...team, entry];
    if (!existing) {
      await notify(repository, [member.id], {
        kind: 'service_store',
        title: `You were added to ${store.companyName}`,
        body: 'Switch to it from the dropdown at the top of the Sell tab. Not you? Open Team there and tap Leave.',
        link: `/services/store/${kind}/${owner.id}`,
      });
    }
  }
  owner.updatedAt = new Date().toISOString();
  const saved = await repository.updateUser(owner);
  return json(200, consoleView(saved, kind, user.id));
}

/* ── The work ────────────────────────────────────────────────────────── */

/** Every lot, in every shop, that books this forwarder. */
async function lotsBooking(repository: Repo, forwarderId: string): Promise<{ owner: User; lot: Lot }[]> {
  return withOwners(repository, (await repository.listLotsNaming(forwarderId))
    .filter((lot) => lot.forwarder?.forwarderUserId === forwarderId));
}

/** A lot's own countries, for the `{origin}`/`{destination}` in its step names. */
const placesOf = (lot: Lot) => ({ origin: lot.originCountry ?? null, destination: lot.destinationCountry ?? null });

function lotRef(lot: Lot) {
  const route = routeOf(lot);
  const at = currentStepOf(lot);
  return {
    id: lot.id,
    sellerId: lot.sellerId,
    name: lot.name,
    number: lotNo(lot.lotNumber ?? lotNumberFrom(lot.id, lot.createdAt)),
    stage: lot.stage,
    status: lot.status,
    origin: lot.origin ?? '',
    step: renderStepText(route.steps[at]?.name ?? '', placesOf(lot)),
    stepIndex: at,
    steps: route.steps.length,
  };
}

/**
 * GET /api/service-stores/{kind}/{ownerId}/work - what the store has on.
 *
 * A forwarder's is lots: weight and pieces, the lane, the cover its buyers
 * took - and never prices, which are the shop's business. An artist's is
 * commissions: the piece, the brief, and where the money is.
 */
async function storeWork(request: HttpRequest, _context: InvocationContext) {
  const found = await storeFor(request, 'work');
  if (found.refusal) return found.refusal;
  const { owner, kind, repository } = found;

  if (kind === 'forwarder') {
    const rows = await Promise.all((await lotsBooking(repository, owner.id)).map(async ({ owner: shop, lot }) => {
      const orders = (await repository.listOrdersForLot(lot.id)).filter((order) => !isStopped(order.status));
      const covered = orders.filter((order) => liveAddOns(order).some((addOn) => addOn.providerId === owner.id));
      return {
        store: storeCardOf(shop),
        lot: lotRef(lot),
        laneLabel: lot.forwarder?.laneLabel ?? null,
        acceptance: lot.forwarder?.acceptance ?? 'accepted',
        trackingReference: lot.forwarder?.trackingReference ?? null,
        pieces: orders.reduce((sum, order) => sum + order.quantity, 0),
        weightGrams: orders.reduce((sum, order) => sum + order.quantity * order.unitWeightGrams, 0),
        covered: covered.length,
        premiumsMinor: covered.reduce((sum, order) =>
          sum + liveAddOns(order).filter((addOn) => addOn.providerId === owner.id).reduce((s, a) => s + a.premiumMinor, 0), 0),
        coverMinor: covered.reduce((sum, order) =>
          sum + liveAddOns(order).filter((addOn) => addOn.providerId === owner.id).reduce((s, a) => s + a.coverMinor, 0), 0),
      };
    }));
    rows.sort((a, b) => (a.acceptance === 'pending' ? -1 : 0) - (b.acceptance === 'pending' ? -1 : 0));
    return json(200, { kind, lots: rows, jobs: [] });
  }

  const orders = await repository.listOrdersCommissionedFrom(owner.id);
  const people = await repository.listUsersByIds([...new Set(orders.flatMap((order) => [order.buyerId, order.sellerId]))]);
  const byId = new Map(people.map((person) => [person.id, person]));
  return json(200, {
    kind,
    lots: [],
    jobs: orders.map((order) => jobRow(order, byId)),
  });
}

function jobRow(order: Order, people: Map<string, User>) {
  const buyer = people.get(order.buyerId);
  const seller = people.get(order.sellerId);
  return {
    orderId: order.id,
    item: { name: order.itemName, condition: order.condition, quantity: order.quantity },
    buyer: { name: buyer?.displayName ?? 'A buyer', handle: buyer?.username ?? null },
    shop: seller ? storeCardOf(seller) : null,
    job: order.artistJob!,
    actions: jobActionsFor(order.artistJob!, 'artist'),
    /** Where the buyer wants their money, while it is owed. */
    refundTo: refundToSend(order.artistJob!.refund) ? buyer?.reversalDetails ?? null : null,
  };
}

/** POST /api/service-stores/forwarder/{ownerId}/respond - take a lot, or turn it down. */
async function respondToLot(request: HttpRequest, _context: InvocationContext) {
  const found = await storeFor(request, 'work', 'forwarder');
  if (found.refusal) return found.refusal;
  const input = await body<{ sellerId?: string; lotId?: string; accept?: boolean }>(request);
  if (!input?.sellerId || !input.lotId) return error(400, 'invalid_lot', 'Name the lot.');
  const { owner, repository, user } = found;
  const lot = await repository.getLot(input.sellerId, input.lotId);
  if (!lot || lot.forwarder?.forwarderUserId !== owner.id) return error(404, 'not_found', 'That lot does not book you.');

  const now = new Date().toISOString();
  const answer = input.accept === false ? 'declined' : 'accepted';
  // Said already: pressing it again changes nothing and is not news.
  if (lot.forwarder.acceptance === answer) return json(200, { lot: lotRef(lot), acceptance: answer });
  if (lotIsDone(lot)) return error(409, 'lot_finished', 'This lot is finished, so the booking on it stays as it is.');
  // Turned down is an answer the shop acts on by booking somebody: taking it back is for them to offer again.
  if (lot.forwarder.acceptance === 'declined') {
    return error(409, 'already_declined', 'You turned this lot down. Ask the shop to book you again if you can take it after all.');
  }
  lot.forwarder = { ...lot.forwarder, acceptance: input.accept === false ? 'declined' : 'accepted', respondedAt: now, respondedBy: user.id };
  lot.updatedAt = now;
  await repository.updateLot(lot);
  await notify(repository, [lot.sellerId], {
    kind: 'service_store',
    title: input.accept === false ? `${owner.forwarderProfile!.companyName} turned down ${lotTag(lot.name)}` : `${owner.forwarderProfile!.companyName} took ${lotTag(lot.name)}`,
    body: input.accept === false ? 'Pick another forwarder on the lot.' : 'They can work the lot now.',
    link: `/lot/${encodeURIComponent(lot.id)}`,
  });
  return json(200, { lot: lotRef(lot), acceptance: lot.forwarder.acceptance });
}

/* ── Artist, working a commission ────────────────────────────────────── */

function jobEvent(job: ArtistJob, by: string, note: string): void {
  const now = new Date().toISOString();
  job.history = [...job.history, { at: now, by, status: job.status, note }];
  job.updatedAt = now;
}

/** POST /api/service-stores/artist/{ownerId}/jobs/{orderId} - the artist's side of a commission. */
async function artistAct(request: HttpRequest, _context: InvocationContext) {
  const found = await storeFor(request, 'work', 'artist');
  if (found.refusal) return found.refusal;
  const { owner, repository, user } = found;
  const input = await body<{ action?: ArtistJobAction; quoteMinor?: number; days?: number; note?: string; photos?: string[]; courier?: string; awb?: string; reference?: string; screenshotUrl?: unknown }>(request);
  if (!input?.action || !Object.hasOwn(ARTIST_JOB_MOVES, input.action)) return error(400, 'invalid_action', 'Say what to do.');

  const order = await repository.getOrder(request.params.orderId ?? '');
  const job = order?.artistJob;
  if (!order || !job || job.artistId !== owner.id) return error(404, 'not_found', 'No such commission.');
  if (!jobActionsFor(job, 'artist').includes(input.action)) return error(409, 'not_now', 'That is not a move this commission can make now.');

  const note = text(input.note, 600);
  const now = new Date().toISOString();
  // Done once the order is saved, so a move that loses a race leaves nothing behind it.
  const after: (() => Promise<unknown>)[] = [];
  switch (input.action) {
    case 'quote': {
      const price = money(input.quoteMinor);
      if (!price) return error(400, 'invalid_quote', 'Quote a price.');
      job.quoteMinor = price;
      job.turnaroundDays = count(input.days) || job.turnaroundDays;
      job.quoteNote = note;
      job.status = 'quoted';
      jobEvent(job, user.id, `Quoted ${(price / 100).toLocaleString('en-IN')} rupees${job.turnaroundDays ? `, ${job.turnaroundDays} days` : ''}.`);
      break;
    }
    case 'decline': {
      const agreed = !['requested', 'quoted'].includes(job.status);
      if (agreed && note.length < 4) return error(400, 'no_reason', 'Say why, so the customer knows where they stand.');
      if (jobHoldsTheirPiece(job)) {
        const awb = text(input.awb, 80);
        if (!awb) return error(400, 'no_awb', 'Send their item on to them first, then give its tracking number.');
        job.shipment = { courier: text(input.courier, 80), awb, at: now };
      }
      job.status = agreed ? 'cancelled' : 'declined';
      const paidMinor = job.payments.filter((payment) => payment.confirmedAt).reduce((sum, payment) => sum + payment.amountMinor, 0);
      if (paidMinor > 0) {
        job.refund = newStudioRefund(paidMinor, 0, note, now);
        const buyer = await repository.getUserById(order.buyerId);
        // They closed their account, and gave this up when they did.
        if (!buyer) job.refund.givenUpAt = now;
        else if (!buyer.reversalDetails) {
          job.refund.askedAt = now;
          after.push(() => tellNeedsDetails(repository, order.buyerId, job.artistName, order.itemName, paidMinor));
        }
      }
      jobEvent(job, user.id, !agreed ? note || 'The artist cannot take this one.'
        : `Cancelled by the artist - ${note.replace(/[.\s]*$/, '')}.${paidMinor > 0 && !job.refund?.givenUpAt ? ` They are returning ${rupees(paidMinor)}.` : ''}`);
      break;
    }
    case 'ask_details': {
      const asked = await askForDetails(repository, job.refund!, order.buyerId, now);
      if ('refusal' in asked) return error(...asked.refusal);
      job.refund = asked.refund;
      jobEvent(job, user.id, 'Asked where to send the refund.');
      after.push(() => tellNeedsDetails(repository, order.buyerId, job.artistName, order.itemName, asked.refund.amountMinor));
      break;
    }
    case 'send_refund': {
      const sent = await sendRefund(repository, job.refund!, order.buyerId, jobProof(order), user.id, { reference: text(input.reference, 80), screenshotUrl: input.screenshotUrl }, now);
      if ('refusal' in sent) return error(...sent.refusal);
      job.refund = sent.refund;
      jobEvent(job, user.id, `Sent back ${rupees(sent.refund.amountMinor)}${sent.refund.reference ? ` (ref ${sent.refund.reference})` : ''}. Say whether it arrived.`);
      after.push(sent.sent, () => checkBehaviour(repository, owner.id));
      break;
    }
    case 'confirm_payment':
      job.payments = job.payments.map((payment) => payment.confirmedAt ? payment : { ...payment, confirmedAt: new Date().toISOString() });
      job.status = 'paid';
      jobEvent(job, user.id, 'Payment received.');
      break;
    case 'reject_payment':
      job.payments = job.payments.filter((payment) => payment.confirmedAt);
      job.method = null;
      jobEvent(job, user.id, `The payment has not arrived${note ? ` - ${note}` : ''}. Check the transfer and pay again.`);
      break;
    case 'start':
      job.status = 'working';
      jobEvent(job, user.id, note || 'Work started.');
      break;
    case 'ready': {
      // Finished-work photos are shown to the customer: uploaded here only.
      const photos = (await ownPhotos((input.photos ?? []).slice(0, 8), 8)) ?? [];
      job.photos = photos.length ? photos : job.photos;
      job.status = 'ready';
      jobEvent(job, user.id, note || 'Finished.');
      break;
    }
    case 'ship':
      job.shipment = { courier: text(input.courier, 80), awb: text(input.awb, 80), at: new Date().toISOString() };
      job.status = 'shipped';
      jobEvent(job, user.id, [job.shipment.courier && `Courier: ${job.shipment.courier}`, job.shipment.awb && `AWB ${job.shipment.awb}`].filter(Boolean).join(' · ') || 'Sent back.');
      break;
    default:
      return error(409, 'not_yours', 'That move is the buyer’s.');
  }
  order.artistJob = job;
  order.updatedAt = job.updatedAt;
  await repository.updateOrder(order);
  for (const step of after) {
    try {
      await step();
    } catch (err) {
      logError('A step after a commission moved did not finish', err, { order: order.id, action: input.action });
    }
  }
  await notify(repository, [order.buyerId], {
    kind: 'commission',
    title: `${job.artistName}: ${job.history[job.history.length - 1]!.note}`,
    body: order.itemName,
    link: `/order/${encodeURIComponent(order.id)}`,
  });
  const people = await repository.listUsersByIds([order.buyerId, order.sellerId]);
  return json(200, jobRow(order, new Map(people.map((person) => [person.id, person]))));
}

/* ── The public page ─────────────────────────────────────────────────── */

/**
 * The routes a forwarder sells: its priced lanes, or - for a store from before
 * lanes - its old route list, read as China to India by air, which is what
 * every one of those was.
 */
export function lanesOf(profile: ForwarderProfile): FreightLane[] {
  return profile.lanes ? liveLanes(profile).map((lane) => ({ ...lane, batteries: batteryRuleOf(lane) })) : profile.routes.map((route, index): FreightLane => ({
    id: `route_${index}`, originCity: route.originCity, originCountry: 'China', destinationCity: route.destinationCity,
    destinationCountry: 'India', mode: 'air', ratePerKgMinor: route.ratePerKgMinor, minChargeKg: 0,
    transitDaysMin: route.claimedTurnaroundDays, transitDaysMax: route.claimedTurnaroundDays, customsIncluded: false,
    note: '', active: true, batteries: 'all',
  }));
}

function publicStore(owner: User, kind: StoreKind) {
  const store = storeOf(owner, kind)!;
  const base = {
    kind,
    ownerId: owner.id,
    handle: owner.username ?? null,
    /** Who the Message button reaches: the store itself, answered by its crew. */
    chatHandle: storeChatHandle(kind, store),
    /** The username the store chose, shown as @handle; null before it picks one. */
    username: store.handle ?? null,
    name: store.companyName,
    pro: isProActive(owner.pro),
    slug: store.directorySlug,
    tagline: store.tagline ?? '',
    about: store.description,
    logoUrl: store.logoUrl ?? null,
    coverUrl: store.coverUrl ?? null,
    accent: store.accent ?? (kind === 'artist' ? 'pink' : 'aqua'),
    city: store.city ?? '',
    country: store.country ?? '',
    registered: Boolean(store.businessId),
    since: store.since ?? null,
    links: store.links ?? [],
    contactEmail: store.contactEmail || null,
    contactPhone: store.contactPhone || null,
    trust: store.trust,
    teamSize: 1 + (store.team?.length ?? 0),
    status: statusOf(store),
    form: formOf(kind, store.requestForm),
    terms: store.terms ?? '',
    serviceOptions: store.serviceOptions ?? [],
    formUrl: store.formUrl ?? null,
    /** Payment details are shown on a request once it is accepted, never on the page. */
    takesDirect: Boolean(store.payment),
  };
  if (kind === 'forwarder') {
    const profile = owner.forwarderProfile!;
    return {
      ...base,
      lanes: lanesOf(profile),
      insurance: livePlans(profile),
      warehouse: profile.warehouse ?? null,
      autoAccept: profile.autoAccept ?? true,
      coverPayment: profile.coverPayment ?? 'with_bill',
      capacityKg: profile.claimedMonthlyCapacityKg,
      offerings: [], portfolio: [], specialties: [], acceptingWork: false,
    };
  }
  const profile = owner.artistProfile!;
  return {
    ...base,
    lanes: [], insurance: [], warehouse: null, autoAccept: false, coverPayment: 'with_bill' as const, capacityKg: null,
    offerings: liveOfferings(profile),
    portfolio: (profile.portfolio ?? []).map(publicPiece),
    specialties: profile.specialties ?? [],
    acceptingWork: profile.acceptingWork !== false,
  };
}

/**
 * What a store's page counts - lots carried, finished work, its standing,
 * followers - kept for a minute per instance.
 *
 * The lot count is a query across every shop's lots, and a store page is
 * opened far more often than any of those numbers move. A minute late on a
 * follower count is invisible; a page that waits on that query every time is not.
 */
const PAGE_STATS_MS = 60_000;
const pageStats = new Map<string, { at: number; value: Promise<PageStats> }>();
interface PageStats {
  lotsCarried: number;
  commissions: number;
  followers: number;
  standing: Standing;
  /** Rating, trust, disputes won and lost - the record a shop's rating sheet shows. */
  record: ServiceRecordView;
  /** Its honours, in its own trade. */
  honours: StickerView[];
  level: ServiceLevel;
  reviews: StoreReviewRow[];
}

/**
 * One rating on a forwarder's or studio's page. `verified` ones came from a
 * finished job, and say only how much was ordered - never the route, the
 * goods or the tracking number. The rest were left on the page directly.
 */
interface StoreReviewRow {
  id: string;
  stars: number;
  text: string;
  at: string;
  by: string;
  verified: boolean;
  tag: string | null;
  authorId: string | null;
  photoUrls?: string[];
}


/** What a verified review says was ordered: the weight, and nothing else. */
function orderedTag(kind: StoreKind, row: ServiceRequest): string {
  if (kind === 'artist') return 'Ordered a commission';
  const kg = row.bill?.weightKg ?? null;
  return kg ? `Ordered ${kg % 1 === 0 ? kg : kg.toFixed(1)} kg of goods` : 'Ordered a shipment';
}

export function forgetPageStats(kind: StoreKind, ownerId: string): void {
  pageStats.delete(storeKey(kind, ownerId));
}

async function statsFor(repository: Repo, owner: User, kind: StoreKind): Promise<PageStats> {
  const key = storeKey(kind, owner.id);
  const cached = pageStats.get(key);
  if (cached && Date.now() - cached.at < PAGE_STATS_MS) return cached.value;
  const value = (async (): Promise<PageStats> => {
    const found = await serviceRecord(repository, owner, kind);
    const { requests, pageReviews: onPage, lotsCarried, commissions, followers, level } = found;
    const verified: StoreReviewRow[] = requests.filter((row) => row.review).map((row) => ({
      id: row.id, stars: row.review!.stars, text: row.review!.text, at: row.review!.at,
      by: row.customerName.split(' ')[0] || 'A customer', verified: true, tag: orderedTag(kind, row), authorId: row.customerId,
      ...(row.review!.photoUrls?.length ? { photoUrls: row.review!.photoUrls } : {}),
    }));
    const reviewers = new Set((await repository.listUsersByIds([...new Set(verified.map((row) => row.authorId).filter((id): id is string => Boolean(id)))])).map((person) => person.id));
    for (const row of verified) if (row.authorId && !reviewers.has(row.authorId)) row.by = GONE;
    const direct: StoreReviewRow[] = onPage.map((entry) => ({
      id: entry.id, stars: entry.rating, text: entry.body, at: entry.updatedAt,
      by: entry.authorName === GONE ? GONE : entry.authorName.split(' ')[0] || 'Someone', verified: false, tag: null, authorId: entry.authorId,
      ...(entry.photoUrls?.length ? { photoUrls: entry.photoUrls } : {}),
    }));
    const all = [...verified, ...direct].sort((a, b) => b.at.localeCompare(a.at));
    const standing = standingOf(requests, lotsCarried + commissions);
    return {
      lotsCarried,
      commissions,
      followers,
      // The level is the store's XP level - finished work and quests, on the scale every level uses;
      // the rating counts everyone who rated the page.
      standing: {
        ...standing, level: level.level, title: level.title, points: level.points, next: level.next,
        rating: found.record.rating, reviews: all.length,
      },
      record: found.record,
      honours: found.honours,
      level,
      // Verified first, so a page's own ratings never bury what customers who paid said.
      reviews: [...all.filter((row) => row.verified), ...all.filter((row) => !row.verified)].slice(0, 40),
    };
  })();
  pageStats.set(key, { at: Date.now(), value });
  value.catch(() => pageStats.delete(key));
  return value;
}

/** GET /api/service-store/{kind}/{slug} - the store's own page. */
async function storePage(request: HttpRequest, _context: InvocationContext) {
  const kind = request.params.kind;
  const slug = request.params.slug;
  if (!isKind(kind) || !slug) return error(404, 'not_found', 'No such store.');
  const repository = await getRepository();
  const auth = await getAuthService();
  const [owner, viewer] = await Promise.all([repository.findStoreBySlug(kind, slug), auth.getCurrentUser(request)]);
  if (!owner) return error(404, 'not_found', 'No such store.');

  // Not live yet: only its own team (previewing) and operators may look.
  if (!isLive(storeOf(owner, kind)) || owner.suspended) {
    if (!viewer || (rightsIn(owner, kind, viewer.id).length === 0 && !viewer.capabilities.isAdmin)) {
      return error(404, 'not_found', 'No such store.');
    }
  }
  const [stats, following] = await Promise.all([
    statsFor(repository, owner, kind),
    viewer ? repository.getServiceWork(storeKey(kind, owner.id), followId(viewer.id)).then(Boolean) : Promise.resolve(false),
  ]);
  const yours = viewer ? stats.reviews.find((row) => !row.verified && row.authorId === viewer.id) ?? null : null;
  return json(200, {
    store: publicStore(owner, kind),
    stats: { ...stats, reviews: stats.reviews.map(({ authorId, ...row }) => ({ ...row, mine: viewer?.id === authorId })) },
    viewer: viewer ? {
      following, rights: rightsIn(owner, kind, viewer.id),
      /** Their own rating on the page, so the form edits it rather than adding another. */
      review: yours ? { stars: yours.stars, text: yours.text, photoUrls: yours.photoUrls ?? [] } : null,
    } : null,
  });
}

const STUDIO_BLOCKED = 'You cannot do this here: one of you has blocked the other.';

/** Whether this store finished a job for them. */
async function servedBy(repository: Repo, ownerId: string, kind: StoreKind, userId: string): Promise<boolean> {
  if ((await repository.listServiceRequestsBy(userId)).some((row) => row.ownerId === ownerId && row.kind === kind && row.status === 'delivered')) return true;
  return kind === 'artist' && (await repository.listOrdersCommissionedFrom(ownerId))
    .some((order) => order.buyerId === userId && order.artistJob?.status === 'completed');
}

/** On the team now, but a finished customer, or one who had rated it, before they joined: hiring them does not take that away. */
async function wasCustomerFirst(repository: Repo, owner: User, kind: StoreKind, userId: string): Promise<boolean> {
  const joined = joinedAt(owner, userId, kind);
  if (!joined) return false;
  const [asked, rated] = await Promise.all([repository.listServiceRequestsBy(userId), repository.listStoreReviews(pageReviewSubject(kind, owner.id))]);
  return rated.some((entry) => entry.authorId === userId && entry.createdAt < joined)
    || asked.some((row) => row.ownerId === owner.id && row.kind === kind && row.status === 'delivered' && row.createdAt < joined);
}

/**
 * POST /api/service-store/{kind}/{ownerId}/reviews - rate the page itself.
 *
 * `{ stars, text }`. Anyone with a confirmed email who is not on the team, one each,
 * replaced rather than added to. Ratings from finished jobs are separate,
 * written on the job, and shown as verified.
 */
async function rateStore(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const kind = request.params.kind;
  if (!isKind(kind)) return error(404, 'not_found', 'No such store.');
  const repository = await getRepository();
  const owner = await repository.getUserById(request.params.ownerId ?? '');
  const store = owner ? storeOf(owner, kind) : null;
  if (!owner || !store || !isLive(store) || owner.suspended) return error(404, 'not_found', 'No such store.');
  if (rightsIn(owner, kind, user.id).length > 0 && !await wasCustomerFirst(repository, owner, kind, user.id)) {
    return error(400, 'own_store', 'You cannot rate your own store.');
  }
  const refused = await ratingRefusal(user);
  if (refused) return refused;
  // Blocked, they may not speak on its page - unless it did work for them: a store cannot block its way out of a review.
  if (await messagesBlocked(owner.id, user.id, repository) && !(await servedBy(repository, owner.id, kind, user.id))) {
    return error(403, 'blocked', STUDIO_BLOCKED);
  }

  const input = await body<{ stars?: number; text?: string; photoUrls?: unknown }>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');
  const stars = Number(input.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return error(400, 'invalid_rating', 'A rating is one to five stars.');
  const wrong = reviewTextProblem(input.text);
  if (wrong) return error(400, 'invalid_body', wrong);
  const text = cleanReviewText(input.text, 600);
  const photoUrls = await ownPhotos(input.photoUrls ?? [], REVIEW_PHOTO_MAX);
  if (!photoUrls) return error(400, 'invalid_body', `Up to ${REVIEW_PHOTO_MAX} photos, uploaded here.`);

  const subjectId = pageReviewSubject(kind, owner.id);
  const existing = (await repository.listStoreReviews(subjectId)).find((entry) => entry.authorId === user.id);
  const author = await repository.getUserById(user.id);
  const now = new Date().toISOString();
  const reviewId = existing?.id ?? stableId('srv', subjectId, user.id);
  await repository.saveStoreReview({
    id: reviewId,
    subjectId, authorId: user.id,
    authorName: author?.displayName ?? user.displayName, authorHandle: author?.username ?? null,
    rating: stars, body: text, side: 'store',
    ...(photoUrls.length ? { photoUrls } : {}),
    createdAt: existing?.createdAt ?? now, updatedAt: now,
  });
  await claimPhotos(photoUrls, `store_review:${reviewId}`);
  forgetPageStats(kind, owner.id);
  if (await ratingIsNews(reviewId, Boolean(existing))) await notify(repository, crewOf(owner, kind), {
    kind: 'review_received',
    title: `${author?.displayName ?? 'Someone'} ${existing ? 'updated their rating of' : 'rated'} ${store.companyName} ${'★'.repeat(stars)}`,
    body: clip(text, 140),
    link: `/services/${kind}/${store.directorySlug}?tab=reviews`,
  });
  await tipReviewer(repository, user.id, stars);
  await watchPageRatings(repository, { ownerId: owner.id, subjectId, name: store.companyName });
  return json(existing ? 200 : 201, { review: { stars, text, photoUrls }, updated: Boolean(existing) });
}
export const rateStoreRoute = handler(rateStore);

/** Every live store of one kind, for the directory. */
export async function liveStores(repository: Repo, kind: StoreKind): Promise<User[]> {
  const users = kind === 'forwarder' ? await repository.listForwarders() : await repository.listServiceStoreOwners(kind);
  return users.filter((user) => {
    const store = storeOf(user, kind);
    return store && store.listedInDirectory && isLive(store) && !user.suspended;
  });
}

/* ── Finding the right one ────────────────────────────────────────────── */

/** A store's level and rating, as a search result shows it. */
async function standingCard(repository: Repo, owner: User, kind: StoreKind) {
  const store = storeOf(owner, kind)!;
  const { standing } = await statsFor(repository, owner, kind);
  return {
    ownerId: owner.id, name: store.companyName, slug: store.directorySlug,
    logoUrl: store.logoUrl ?? null, accent: store.accent ?? (kind === 'artist' ? 'pink' : 'aqua'),
    level: standing.level, title: standing.title, rating: standing.rating, reviews: standing.reviews, completed: standing.completed,
  };
}

/** How good a match is: rated and levelled stores first, then the cheaper of the rest. */
function matchScore(card: { rating: number | null; level: number }, priceMinor: number, cheapest: number): number {
  const rating = (card.rating ?? 3.5) / 5;
  const level = Math.min(card.level, 5) / 5;
  const price = priceMinor > 0 && cheapest > 0 ? cheapest / priceMinor : 0.5;
  return rating * 0.4 + level * 0.3 + price * 0.3;
}

/**
 * GET /api/service-search/forwarder?from=China&to=India&mode=air&battery=1&freeCover=1
 * GET /api/service-search/artist?q=repaint
 *
 * Forwarders as routes: every live route that goes where the customer is
 * sending, across every store, best match first. Artists as studios whose
 * menu or specialties match what the customer wants done.
 */
async function serviceSearch(request: HttpRequest, _context: InvocationContext) {
  const kind = request.params.kind;
  if (!isKind(kind)) return error(404, 'not_found', 'No such service.');
  const repository = await getRepository();
  const owners = await liveStores(repository, kind);
  const q = foldText((request.query.get('q') ?? '').trim());

  if (kind === 'forwarder') {
    const from = request.query.get('from')?.trim() || null;
    const to = request.query.get('to')?.trim() || null;
    const mode = request.query.get('mode')?.trim() || null;
    // What the parcel holds: `in_device` or `loose`. Routes that would refuse it drop out.
    const batteryRaw = request.query.get('battery');
    const battery: BatteryContent = batteryRaw === 'loose' || batteryRaw === '1' ? 'loose' : batteryRaw === 'in_device' ? 'in_device' : 'none';
    const freeCover = request.query.get('freeCover') === '1';
    const door = request.query.get('door') === '1';
    const origins = new Set<string>();
    const destinations = new Set<string>();
    const found = await Promise.all(owners.map(async (owner) => {
      const profile = owner.forwarderProfile!;
      const lanes = lanesOf(profile);
      for (const lane of lanes) { origins.add(lane.originCountry); destinations.add(lane.destinationCountry); }
      const hasFreeCover = livePlans(profile).some((plan) => !plan.premiumBasisPoints && !plan.minPremiumMinor);
      const hasDoor = (profile.serviceOptions ?? []).some((row) => /door/i.test(row.name));
      if ((freeCover && !hasFreeCover) || (door && !hasDoor)) return [];
      const matching = lanes.filter((lane) => (!from || lane.originCountry === from) && (!to || lane.destinationCountry === to)
        && (!mode || lane.mode === mode) && batteryFits(batteryRuleOf(lane), battery));
      if (matching.length === 0) return [];
      const card = await standingCard(repository, owner, kind);
      return matching.map((lane) => ({
        store: card,
        lane: {
          id: lane.id, label: laneLabel(lane), originCountry: lane.originCountry, destinationCountry: lane.destinationCountry,
          mode: lane.mode, days: transitLabel(lane), fromMinor: laneFromMinor(lane), minChargeKg: lane.minChargeKg,
          batteries: batteryRuleOf(lane), customsIncluded: lane.customsIncluded, note: lane.note,
        },
        freeCover: hasFreeCover, door: hasDoor,
      }));
    }));
    const rows = found.flat();
    const cheapest = Math.min(...rows.map((row) => row.lane.fromMinor || Infinity));
    rows.sort((a, b) => matchScore(b.store, b.lane.fromMinor, cheapest) - matchScore(a.store, a.lane.fromMinor, cheapest));
    return json(200, { routes: rows.slice(0, 60), countries: { from: [...origins].sort(), to: [...destinations].sort() } });
  }

  const tags = new Set<string>();
  const found = await Promise.all(owners.map(async (owner) => {
    const profile = owner.artistProfile!;
    for (const tag of profile.specialties ?? []) tags.add(tag);
    const offerings = liveOfferings(profile);
    // Any of the words, not the whole phrase: "custom repaint" finds a studio
    // that lists a Repaint, and one that lists Custom work.
    const terms = q.split(/\s+/).filter((term) => term.length >= 3);
    const words = (text: string) => {
      if (!q) return true;
      const haystack = foldText(text);
      return terms.length ? terms.some((term) => haystack.includes(term)) : haystack.includes(q);
    };
    const matching = offerings.filter((row) => words(`${row.name} ${row.description}`));
    if (q && matching.length === 0 && !(profile.specialties ?? []).some(words)) return [];
    const shown = matching.length ? matching : offerings;
    const prices = shown.flatMap((row) => [row.priceFromMinor, ...(row.products ?? []).map((p) => p.priceMinor)]).filter((n) => n > 0);
    return [{
      store: await standingCard(repository, owner, kind),
      services: shown.slice(0, 3).map((row) => ({ id: row.id, name: row.name, days: row.turnaroundDays })),
      fromMinor: prices.length ? Math.min(...prices) : 0,
      specialties: profile.specialties ?? [],
      portfolio: (profile.portfolio ?? []).slice(0, 4).map((piece) => piece.url),
      acceptingWork: profile.acceptingWork !== false,
    }];
  }));
  const rows = found.flat();
  const cheapest = Math.min(...rows.map((row) => row.fromMinor || Infinity));
  rows.sort((a, b) => Number(b.acceptingWork) - Number(a.acceptingWork)
    || matchScore(b.store, b.fromMinor, cheapest) - matchScore(a.store, a.fromMinor, cheapest));
  return json(200, { studios: rows.slice(0, 40), specialties: [...tags].sort().slice(0, 16) });
}
export const serviceSearchRoute = handler(serviceSearch);

/* ── A shop booking a forwarder ──────────────────────────────────────── */

/** GET /api/lots/{id}/forwarders - the stores this lot could book, priced for it. */
async function lotForwarderOptions(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot } = await ownedLot(request, id);
  const repository = await getRepository();
  const orders = (await repository.listOrdersForLot(lot.id)).filter((order) => !isStopped(order.status));
  const weightGrams = orders.reduce((sum, order) => sum + order.quantity * order.unitWeightGrams, 0);
  const stores = (await liveStores(repository, 'forwarder')).map((owner) => publicStore(owner, 'forwarder'));
  return json(200, { weightGrams, current: lot.forwarder ?? null, stores });
}

/**
 * POST /api/lots/{id}/forwarder-store - book a forwarder's store on this lot.
 *
 * Instant: the shop picks and the lot is booked. A store on auto-accept takes
 * it there and then; any other gets it as a request it accepts or declines,
 * and its team cannot work the lot until it does.
 */
async function bookForwarder(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot, userId } = await ownedLot(request, id);
  const input = await body<{ storeOwnerId?: string | null; laneId?: string | null; insurancePlanIds?: string[]; trackingReference?: string }>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');
  const repository = await getRepository();
  const now = new Date().toISOString();
  const before = lot.forwarder ?? null;
  // Who moved a finished lot is settled; only the same booking's details may still be corrected.
  if (lotIsDone(lot) && (input.storeOwnerId || null) !== (before?.forwarderUserId ?? null)) {
    return error(409, 'lot_finished', 'This lot is finished, so its forwarder cannot be changed.');
  }

  if (!input.storeOwnerId) {
    // Unbooking a store leaves a typed-in name, so the lot's history still
    // says who moved it; cover already bought stays on the orders.
    lot.forwarder = lot.forwarder ? { ...lot.forwarder, forwarderUserId: null, acceptance: undefined, insurancePlanIds: [] } : null;
    lot.updatedAt = now;
    const freed = await repository.updateLot(lot);
    await tellForwarders(repository, before, freed, userId);
    return json(200, { lot: freed });
  }

  const owner = await repository.getUserById(input.storeOwnerId);
  const profile = owner?.forwarderProfile;
  if (!owner || !profile || !isLive(profile) || owner.suspended) return error(404, 'not_found', 'That forwarder is not taking bookings.');
  const lane = input.laneId ? liveLanes(profile).find((row) => row.id === input.laneId) : null;
  if (input.laneId && !lane) return error(400, 'invalid_lane', 'That lane is not on offer.');
  const planIds = (input.insurancePlanIds ?? []).filter((planId) => livePlans(profile).some((plan) => plan.id === planId));

  // One that turned it down and is picked again is asked again.
  const same = lot.forwarder?.forwarderUserId === owner.id && lot.forwarder.acceptance !== 'declined';
  lot.forwarder = {
    forwarderUserId: owner.id,
    name: profile.companyName,
    contact: profile.contactEmail || profile.contactPhone || null,
    trackingReference: input.trackingReference === undefined ? (lot.forwarder?.trackingReference ?? null) : text(input.trackingReference, 80) || null,
    laneId: lane?.id ?? null,
    laneLabel: lane ? `${laneLabel(lane)} · ${lane.mode}` : null,
    acceptance: same && lot.forwarder?.acceptance ? lot.forwarder.acceptance : profile.autoAccept === false ? 'pending' : 'accepted',
    respondedAt: same ? (lot.forwarder?.respondedAt ?? null) : profile.autoAccept === false ? null : now,
    respondedBy: same ? (lot.forwarder?.respondedBy ?? null) : null,
    insurancePlanIds: planIds,
  };
  lot.updatedAt = now;
  const saved = await repository.updateLot(lot);

  await tellForwarders(repository, before, saved, userId, lane ? laneLabel(lane) : '');
  return json(200, { lot: saved });
}

/* ── A buyer's extras ────────────────────────────────────────────────── */

async function orderParty(request: HttpRequest) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const order = await repository.getOrder(request.params.id ?? '');
  if (!order) return { refusal: error(404, 'not_found', 'No such order.') } as const;
  const owner = order.sellerId === user.id ? null : await repository.getUserById(order.sellerId);
  const side: 'buyer' | 'seller' | null = order.buyerId === user.id ? 'buyer'
    : order.sellerId === user.id || (owner && can(owner, user.id, 'lots')) ? 'seller' : null;
  if (!side) return { refusal: error(403, 'forbidden', 'That order is not yours.') } as const;
  return { refusal: null, user, order, side, repository } as const;
}

async function lotOf(repository: Repo, order: Order): Promise<Lot | null> {
  if (!order.lotId || order.lotId.startsWith('__')) return null;
  return repository.getLot(order.sellerId, order.lotId);
}

/**
 * GET /api/orders/{id}/services - what can be added to this item, and what has.
 *
 * Cover comes from the forwarder booked on the item's lot, and only the plans
 * the shop chose to offer. Artists are every live studio taking work. The
 * shop sees the same, read-only - and, once a commission is paid, where the
 * piece has to go.
 */
async function orderServices(request: HttpRequest, _context: InvocationContext) {
  const found = await orderParty(request);
  if (found.refusal) return found.refusal;
  const { order, side, repository, user } = found;

  const lot = await lotOf(repository, order);
  const forwarder = lot?.forwarder?.forwarderUserId ? await repository.getUserById(lot.forwarder.forwarderUserId) : null;
  const offered = new Set(lot?.forwarder?.insurancePlanIds ?? []);
  const plans = forwarder && isLive(forwarder.forwarderProfile) && forwarderTookLot(lot!)
    ? livePlans(forwarder.forwarderProfile).filter((plan) => offered.has(plan.id))
    : [];
  const value = goodsMinor(order);
  const current = liveAddOns(order).find((addOn) => addOn.kind === 'insurance') ?? null;

  const job = order.artistJob ?? null;
  const artistOwner = job ? await repository.getUserById(job.artistId) : null;
  // A sealed box, or a pre-order not made yet, is not something to send to an artist.
  const item = await repository.getListing(order.listingId);
  const customisable = !item?.preOrder && !/sealed/i.test(`${item?.condition ?? ''} ${JSON.stringify(item?.attributes ?? {})}`);
  const artists = side === 'buyer' && !jobIsLive(job) && customisable
    ? (await liveStores(repository, 'artist'))
      .filter((owner) => owner.artistProfile?.acceptingWork !== false && owner.id !== user.id && owner.id !== order.sellerId)
      .map((owner) => publicStore(owner, 'artist'))
    : [];
  const protectionFlat = (await marketSettings(repository)).protectionFeeMinor;
  // Buyer Protection on a commission: Figmark holds the payment and a
  // community manager is assigned to it, for this fee. Null when no manager
  // could be - neither the buyer nor the artist, and available.
  const protectionFee = side === 'buyer' && job && ['quoted', 'accepted'].includes(job.status)
    && (await availableManagers(repository, [order.buyerId, job.artistId])).length > 0
    ? protectionFeeMinor(job.quoteMinor ?? 0, protectionFlat)
    : null;
  const paidUp = job && ['paid', 'working', 'ready', 'shipped', 'completed'].includes(job.status);

  return json(200, {
    side,
    insurance: {
      open: coverIsOpen(order) && side === 'buyer',
      provider: forwarder?.forwarderProfile && plans.length > 0
        ? { ownerId: forwarder.id, name: forwarder.forwarderProfile.companyName, slug: forwarder.forwarderProfile.directorySlug }
        : null,
      valueMinor: value,
      plans: plans.map((plan) => ({ ...plan, ...insuranceQuote(plan, value) })),
      current,
    },
    commission: {
      job,
      actions: job ? jobActionsFor(job, 'buyer') : [],
      needsRefundDetails: side === 'buyer' && refundToSend(job?.refund) && !(await repository.getUserById(user.id))?.reversalDetails,
      artist: artistOwner?.artistProfile ? publicStore(artistOwner, 'artist') : null,
      artistPayment: side === 'buyer' && job?.status === 'accepted' ? artistOwner?.artistProfile?.payment ?? null : null,
      // Where the piece goes, for whoever ships it - only once it is paid for.
      studioAddress: paidUp ? artistOwner?.artistProfile?.studioAddress ?? null : null,
      artists,
      protectionFeeMinor: protectionFee,
    },
  });
}

/** POST /api/orders/{id}/insurance - add transit cover, change it, or take it off. */
async function setInsurance(request: HttpRequest, _context: InvocationContext) {
  const found = await orderParty(request);
  if (found.refusal) return found.refusal;
  const { order, side, repository, user } = found;
  if (side !== 'buyer') return error(403, 'forbidden', 'Only the buyer chooses cover.');
  if (!coverIsOpen(order)) return error(409, 'cover_closed', 'Cover can only be changed before the item leaves the origin warehouse.');
  const input = await body<{ planId?: string | null }>(request);

  const now = new Date().toISOString();
  const kept = (order.addOns ?? []).map((addOn) =>
    addOn.kind === 'insurance' && !addOn.removedAt ? { ...addOn, removedAt: now } : addOn);

  let added: OrderAddOn | null = null;
  if (input?.planId) {
    const lot = await lotOf(repository, order);
    const forwarder = lot?.forwarder?.forwarderUserId ? await repository.getUserById(lot.forwarder.forwarderUserId) : null;
    const plan = forwarder && isLive(forwarder.forwarderProfile) && lot && forwarderTookLot(lot)
      && (lot.forwarder?.insurancePlanIds ?? []).includes(input.planId)
      ? livePlans(forwarder.forwarderProfile).find((row) => row.id === input.planId) : null;
    if (!plan || !forwarder) return error(404, 'no_such_plan', 'That cover is not offered on this item.');
    const quote = insuranceQuote(plan, goodsMinor(order));
    added = {
      id: `add_${randomUUID().slice(0, 10)}`,
      kind: 'insurance',
      providerId: forwarder.id,
      providerName: forwarder.forwarderProfile!.companyName,
      planId: plan.id,
      planName: plan.name,
      valueMinor: goodsMinor(order),
      coverMinor: quote.coverMinor,
      premiumMinor: quote.premiumMinor,
      terms: plan.terms,
      addedAt: now,
      addedBy: user.id,
      removedAt: null,
    };
  }
  const premiumBefore = liveAddOns(order).reduce((sum, addOn) => sum + addOn.premiumMinor, 0);
  order.addOns = added ? [...kept, added] : kept;
  const lower = liveAddOns(order).reduce((sum, addOn) => sum + addOn.premiumMinor, 0) < premiumBefore;
  order.stageHistory = [...order.stageHistory, {
    stage: order.stage, enteredAt: now, recordedBy: user.id,
    note: added ? `🛡 Transit cover added — ${added.planName} by ${added.providerName}.` : '🛡 Transit cover removed.',
  }];
  // Paid in full before is partly paid now, when cover adds to the total -
  // and the balance is paid the way any balance is. Cover paid for and then
  // taken off, or swapped for a cheaper plan, is money back: the buyer chooses
  // a refund or store credit, as whenever the price drops after paying.
  const paidOn = (order.payments ?? []).length > 0;
  const choice = paidOn ? settlePriceChange(order, now, COVER_REMOVED) : null;
  if (paidOn && order.paymentStatus !== 'claimed') {
    const money = orderMoney(order);
    order.paymentStatus = money.shortMinor === 0 ? 'paid' : money.paidMinor > 0 ? 'partially_paid' : 'unpaid';
  }
  order.updatedAt = now;
  const saved = await repository.updateOrder(order);
  const open = (order.credits ?? []).find(isOfferChoice);
  if (open && lower && (choice === 'opened' || choice === 'changed')) {
    await orderMessage(repository, order, 'seller', choiceMessage(order, open), choiceLink(order));
    const named = await orderNames(repository, order);
    await notify(repository, [order.sellerId], {
      kind: 'offer_changed',
      title: `${named.buyer} ${added ? 'changed' : 'removed'} transit cover on ${order.itemName}`,
      body: `They had paid for it, so ${rupees(open.amountMinor)} is owed back: they choose a refund or store credit.`,
      link: '/shop?tab=refunds',
    }, { except: user.id });
  }
  return json(200, { order: asBuyerSees(saved) });
}

/** POST /api/orders/{id}/commission - ask an artist to work on this item. */
async function commission(request: HttpRequest, _context: InvocationContext) {
  const found = await orderParty(request);
  if (found.refusal) return found.refusal;
  const { order, side, repository, user } = found;
  if (side !== 'buyer') return error(403, 'forbidden', 'Only the buyer commissions work on an item.');
  if (jobIsLive(order.artistJob)) return error(409, 'already', 'This item already has a commission running.');
  // A new one takes its place on the order, and would take the money owed with it.
  if (refundPending(order.artistJob?.refund)) return error(409, 'refund_owed', 'Finish the refund on the last commission first.');
  if (isCancelledLike(order.status) || order.status === 'refunded') {
    return error(409, 'order_stopped', 'This order was called off.');
  }
  if (order.placedAt === null) return error(409, 'not_placed', 'Place the order first, then ask an artist to work on it.');
  const input = await body<{ artistId?: string; offeringId?: string | null; brief?: string; refUrls?: string[] }>(request);
  if (!input?.artistId) return error(400, 'no_artist', 'Pick an artist.');
  const brief = text(input.brief, 2000);
  if (brief.length < 10) return error(400, 'no_brief', 'Tell the artist what you want, in a sentence or two.');

  const artist = await repository.getUserById(input.artistId);
  const profile = artist?.artistProfile;
  if (!artist || !profile || !isLive(profile) || artist.suspended || profile.acceptingWork === false) {
    return error(404, 'not_taking_work', 'That artist is not taking commissions right now.');
  }
  if (artist.id === user.id) return error(400, 'own_studio', 'You cannot commission your own studio.');
  if (await messagesBlocked(artist.id, user.id, repository)) return error(403, 'blocked', STUDIO_BLOCKED);
  const slow = await tooFast(user.id, 'offer');
  if (slow) return slow;
  const offering = input.offeringId ? liveOfferings(profile).find((row) => row.id === input.offeringId) ?? null : null;

  const now = new Date().toISOString();
  const job: ArtistJob = {
    id: `job_${randomUUID().slice(0, 10)}`,
    artistId: artist.id,
    artistName: profile.companyName,
    offeringId: offering?.id ?? null,
    offeringName: offering?.name ?? 'Custom work',
    brief,
    refUrls: (input.refUrls ?? []).map((value) => url(value)).filter((value): value is string => Boolean(value)).slice(0, 6),
    status: 'requested',
    quoteMinor: null,
    quoteNote: '',
    turnaroundDays: offering?.turnaroundDays || null,
    method: null,
    protectionFeeMinor: 0,
    payments: [],
    heldMinor: 0,
    releasedAt: null,
    photos: [],
    shipment: null,
    history: [{ at: now, by: user.id, status: 'requested', note: 'Commission requested.' }],
    createdAt: now,
    updatedAt: now,
  };
  order.artistJob = job;
  order.updatedAt = now;
  const saved = await repository.updateOrder(order);
  const named = await orderNames(repository, order);
  await notify(repository, crewOf(artist, 'artist'), {
    kind: 'commission',
    title: `${named.buyer} commissioned ${gistOf(offering?.name, 'custom work', 40)}`,
    body: order.itemName,
    link: `/services/store/artist/${artist.id}`,
  });
  return json(200, { order: asBuyerSees(saved) });
}

/** POST /api/orders/{id}/commission/act - the buyer's side of a commission. */
async function commissionAct(request: HttpRequest, _context: InvocationContext) {
  const found = await orderParty(request);
  if (found.refusal) return found.refusal;
  const { order, side, repository, user } = found;
  if (side !== 'buyer') return error(403, 'forbidden', 'Only the buyer moves their commission.');
  const job = order.artistJob;
  if (!job) return error(404, 'not_found', 'No commission on this item.');
  const input = await body<{ action?: ArtistJobAction; method?: 'protected' | 'direct'; reference?: string; received?: boolean }>(request);
  const action = input?.action;
  if (!action || !jobActionsFor(job, 'buyer').includes(action)) return error(409, 'not_now', 'That is not a move this commission can make now.');

  const now = new Date().toISOString();
  let charged: Parameters<typeof saveCharged>[1] | null = null;
  switch (action) {
    case 'accept':
      job.status = 'accepted';
      jobEvent(job, user.id, 'Quote accepted.');
      break;
    case 'cancel':
      if (job.payments.length > 0) return error(409, 'paid', 'Money has moved on this one - ask the artist, or open a dispute on the order.');
      job.status = 'cancelled';
      jobEvent(job, user.id, 'Withdrawn by the buyer.');
      break;
    case 'pay': {
      const price = job.quoteMinor ?? 0;
      if (!price) return error(409, 'no_quote', 'There is no agreed price yet.');
      if (input?.method === 'protected') {
        // Held by Figmark means taken through its gateway: not on a real site until there is one.
        const unavailable = simulatedMoneyRefused();
        if (unavailable) return unavailable;
        // Figmark holds the payment; the system assigns a community manager,
        // who is paid a share of the fee Figmark sets centrally.
        const manager = await pickManager(repository, [order.buyerId, job.artistId]);
        if (!manager) return error(409, 'protection_unavailable', 'No community manager is available for Buyer Protection right now. Try again soon, or pay direct.');
        const settings = await marketSettings(repository);
        job.method = 'protected';
        job.managerId = manager.id;
        job.managerName = managerName(manager);
        job.protectionFeeMinor = protectionFeeMinor(price, settings.protectionFeeMinor);
        const fee = {
          kind: 'protection' as const, payerId: user.id, amountMinor: job.protectionFeeMinor, currency: order.currency,
          reference: order.id, managerId: manager.id,
        };
        const payment = quoteFee(fee, settings, await feeGst(repository, fee.kind));
        charged = { input: fee, payment };
        job.heldMinor = price + job.protectionFeeMinor;
        job.payments = [...job.payments, { at: now, amountMinor: job.heldMinor, method: 'protected', reference: null, confirmedAt: now, gatewayRef: payment.gatewayRef }];
        job.status = 'paid';
        jobEvent(job, user.id, `Paid with Buyer Protection. Figmark is holding it; ${job.managerName} is the community manager on it.`);
      } else {
        const artist = await repository.getUserById(job.artistId);
        if (!artist?.artistProfile?.payment) return error(409, 'no_details', 'This artist has not set up direct payment. Pay with protection instead.');
        job.method = 'direct';
        job.payments = [...job.payments, { at: now, amountMinor: price, method: 'direct', reference: text(input?.reference, 80) || null, confirmedAt: null }];
        jobEvent(job, user.id, 'Paid directly - waiting for the artist to confirm it arrived.');
      }
      break;
    }
    case 'refund_answer':
      if (typeof input?.received !== 'boolean') return error(400, 'invalid_request', 'Say whether the money arrived.');
      if (!input.received && job.refund!.answer === 'not_received') return error(409, 'not_now', 'You have already said it has not arrived.');
      job.refund = { ...job.refund!, answer: input.received ? 'received' : 'not_received', answeredAt: now };
      jobEvent(job, user.id, input.received ? 'The refund arrived.' : 'The refund has not arrived.');
      break;
    case 'complete':
      job.status = 'completed';
      if (job.method === 'protected' && !job.releasedAt) job.releasedAt = now;
      jobEvent(job, user.id, job.method === 'protected' ? 'Received. The held payment goes to the artist.' : 'Received.');
      break;
    default:
      return error(409, 'not_yours', 'That move is the artist’s.');
  }
  order.artistJob = job;
  order.updatedAt = now;
  // Only the payment that made it onto the order is charged for.
  const save = () => repository.updateOrder(order);
  const saved = charged ? await saveCharged(repository, charged, { type: 'order', id: order.id }, save) : await save();
  const artist = await repository.getUserById(job.artistId);
  if (artist) {
    const buyer = (await orderNames(repository, order)).buyer;
    await notify(repository, crewOf(artist, 'artist'), {
      kind: 'commission',
      title: `${buyer}: ${job.history[job.history.length - 1]!.note}`,
      body: `${job.offeringName} · ${order.itemName}`,
      link: `/services/store/artist/${artist.id}`,
    });
  }
  return json(200, { order: asBuyerSees(saved) });
}

/* ── The crew: whoever a lot names ───────────────────────────────────── */

interface CrewSeat { role: CrewRole; owner: User; lot: Lot; forwarder: User | null }

/** Every lot this person works, and as what. */
async function seatsOf(repository: Repo, userId: string): Promise<CrewSeat[]> {
  // Only the lots that could seat this person are read: those naming them,
  // those booked with a forwarder they work for, and every lot of a shop that
  // lets them pack for it - never every lot of every shop.
  const [forwarderOwners, naming, managed] = await Promise.all([
    repository.listServiceStoreOwners('forwarder'), repository.listLotsNaming(userId), repository.listStoresManagedBy(userId),
  ]);
  const forwarders = new Map(forwarderOwners.filter((user) => isLive(user.forwarderProfile) && hasRight(user, 'forwarder', userId, 'work'))
    .map((user) => [user.id, user]));
  const packing = new Set(managed.filter((owner) => owner.id !== userId && can(owner, userId, 'export')).map((owner) => owner.id));
  const [packed, booked] = await Promise.all([
    Promise.all([...packing].map((sellerId) => repository.listLots({ sellerId }))),
    Promise.all([...forwarders.keys()].map((id) => repository.listLotsNaming(id))),
  ]);
  const lots = new Map<string, Lot>();
  for (const lot of [...naming, ...packed.flat(), ...booked.flat()]) lots.set(`${lot.sellerId}:${lot.id}`, lot);

  const seats: CrewSeat[] = [];
  for (const { owner, lot } of await withOwners(repository, [...lots.values()])) {
    const packsAll = packing.has(owner.id);
    if (supplierIdOf(lot) === userId || (packsAll && lot.status !== 'closed')) seats.push({ role: 'supplier', owner, lot, forwarder: null });
    if (lot.handler?.handlerUserId === userId) seats.push({ role: 'handler', owner, lot, forwarder: null });
    const fwd = lot.forwarder?.forwarderUserId ? forwarders.get(lot.forwarder.forwarderUserId) : undefined;
    if (fwd && forwarderTookLot(lot)) seats.push({ role: 'forwarder', owner, lot, forwarder: fwd });
  }
  return seats;
}

/** The buttons this role has on the lot: the seller's choice, or the role's stock ones. */
const buttonsFor = (lot: Lot, role: CrewRole) => crewButtons(lot, role);

/** The lot moves handed to a forwarder: whole-crate steps the route gives them. */
function movesFor(lot: Lot, role: CrewRole) {
  if (role !== 'forwarder') return [];
  const route = routeOf(lot);
  const first = Math.max(0, lotOffset(route) - 1);
  const last = lotEndIndex(route);
  return route.steps.flatMap((step, index) =>
    index >= first && index <= last && step.assignee === 'forwarder'
      ? [{ index, name: renderStepText(step.name, placesOf(lot)), forward: Boolean(step.forward) }] : []);
}

/**
 * GET /api/service-stores/{kind}/{ownerId}/insights - the store's numbers:
 * requests and how far they get, money confirmed, speed, routes, customers,
 * week by week; and how its posts and followers are doing.
 */
async function storeInsights(request: HttpRequest, _context: InvocationContext) {
  const found = await storeFor(request, null);
  if (found.refusal) return found.refusal;
  const { owner, kind, repository } = found;
  const key = storeKey(kind, owner.id);
  const [rows, followers, posts] = await Promise.all([
    repository.listServiceWork<ServiceRequest>(key, 'request'),
    repository.countServiceFollowers(key),
    repository.listPosts(key, 30).catch(() => []),
  ]);
  return json(200, {
    insights: insightsOf(rows),
    audience: {
      followers,
      posts: posts.length,
      reactions: posts.reduce((sum, post) => sum + (post.likeCount ?? 0), 0),
      comments: posts.reduce((sum, post) => sum + (post.replyCount ?? 0), 0),
      best: [...posts].sort((a, b) => (b.likeCount + b.replyCount) - (a.likeCount + a.replyCount)).slice(0, 3)
        .map((post) => ({ id: post.id, channelId: post.channelId, body: clip(post.body, 120), reactions: post.likeCount, comments: post.replyCount, at: post.createdAt })),
    },
  });
}
export const storeInsightsRoute = handler(storeInsights);

/**
 * GET /api/me/service-stores - the freight and art stores this person owns or
 * is on the team of, with their rights: what the role switcher and the Create
 * sheet list. No counts, so it costs one read.
 */
async function myServiceStores(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const owners = await repository.listServiceStoreOwners();
  const stores = owners.flatMap((owner) => STORE_KINDS.flatMap((kind) => {
    const store = storeOf(owner, kind);
    const rights = store ? rightsIn(owner, kind, user.id) : [];
    if (!store || rights.length === 0) return [];
    return [{
      kind, ownerId: owner.id, isOwner: owner.id === user.id, rights,
      name: store.companyName, slug: store.directorySlug,
      logoUrl: store.logoUrl ?? null, accent: store.accent ?? (kind === 'artist' ? 'pink' : 'aqua'),
      status: statusOf(store), live: isLive(store) && !owner.suspended,
    }];
  }));
  return json(200, { stores });
}
export const myServiceStoresRoute = handler(myServiceStores);

/** GET /api/me/services - everything this person does for other people's lots and orders. */
async function myServices(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const [all, account] = await Promise.all([repository.listServiceStoreOwners(), repository.getUserById(user.id)]);

  const stores = await Promise.all(all.flatMap((owner) => STORE_KINDS.flatMap((kind) => {
    const store = storeOf(owner, kind);
    const rights = store ? rightsIn(owner, kind, user.id) : [];
    if (!store || rights.length === 0) return [];
    return [(async () => {
      let waiting = 0;
      let active = 0;
      if (isLive(store) && rights.includes('work')) {
        if (kind === 'forwarder') {
          const lots = await lotsBooking(repository, owner.id);
          waiting = lots.filter(({ lot }) => lot.forwarder?.acceptance === 'pending').length;
          active = lots.filter(({ lot }) => forwarderTookLot(lot) && lot.status !== 'closed').length;
        } else {
          const jobs = (await repository.listOrdersCommissionedFrom(owner.id)).map((order) => order.artistJob!);
          waiting = jobs.filter((job) => jobNeedsArtist(jobActionsFor(job, 'artist'))).length;
          active = jobs.filter((job) => jobIsLive(job)).length;
        }
      }
      if (rights.includes('work')) {
        // Direct requests from customers: new ones, and payments waiting to be confirmed.
        const requests = await repository.listServiceWork<ServiceRequest>(storeKey(kind, owner.id), 'request');
        waiting += requests.filter((row) => row.status === 'submitted' || refundToSend(row.refund) || (row.payment && !row.payment.confirmedAt && row.status === 'accepted')).length;
        active += requests.filter((row) => ['accepted', 'paid', 'received', 'in_progress', 'shipped'].includes(row.status)).length;
      }
      return {
        kind, ownerId: owner.id, isOwner: owner.id === user.id, rights,
        name: store.companyName, slug: store.directorySlug, tagline: store.tagline ?? '',
        logoUrl: store.logoUrl ?? null, accent: store.accent ?? (kind === 'artist' ? 'pink' : 'aqua'),
        status: statusOf(store), waiting, active,
        lastNote: store.application?.history.slice(-1)[0]?.note ?? null,
      };
    })()];
  })));

  const seats = (await seatsOf(repository, user.id)).filter(({ role }) => role !== 'forwarder');
  const crew = await Promise.all(seats.map(async ({ role, owner, lot }) => {
    const orders = (await repository.listOrdersForLot(lot.id)).filter((order) => !isStopped(order.status));
    const buttons = buttonsFor(lot, role);
    const toPress = orders.filter((order) => {
      const ticks = ticksOf(order);
      return buttons.some((button) => !ticks[button.key]);
    }).length;
    return {
      role, store: storeCardOf(owner), lot: lotRef(lot),
      items: orders.length, parcels: new Set(orders.map((order) => order.buyerId)).size,
      buttons: buttons.map((button) => button.label), toPress,
    };
  }));

  return json(200, {
    stores,
    crew: crew.filter((row) => row.lot.status !== 'closed' || row.toPress > 0),
    own: {
      forwarder: statusOf(account?.forwarderProfile),
      artist: statusOf(account?.artistProfile),
    },
    handler: Boolean(account?.handlerProfile),
    communityManager: Boolean(account?.managerRights),
  });
}

/**
 * GET /api/me/crew/{sellerId}/{lotId} - one lot, worked by the crew.
 *
 * The orders with exactly the buttons the shop's route handed this role, and
 * for a forwarder, the whole-crate moves too. What each role sees of the
 * buyers follows what the job needs: a handler addresses parcels, so gets the
 * names and a phone; a supplier and a forwarder handle pieces, so get pieces.
 * No one in the crew sees a price.
 */
async function crewLot(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const { sellerId, lotId } = request.params;
  const wanted = request.query.get('role') as CrewRole | null;
  const seats = (await seatsOf(repository, user.id)).filter((seat) => seat.lot.id === lotId && seat.owner.id === sellerId);
  const seat = seats.find((row) => row.role === wanted) ?? seats[0];
  if (!seat) return error(403, 'forbidden', 'That lot is not yours to work.');

  const { lot, role, owner } = seat;
  const orders = (await repository.listOrdersForLot(lot.id)).filter((order) => !isStopped(order.status));
  const buyers = role === 'handler' ? await repository.listUsersByIds([...new Set(orders.map((order) => order.buyerId))]) : [];
  const byId = new Map(buyers.map((buyer) => [buyer.id, buyer]));
  const route = routeOf(lot);
  /* The piece's picture, for the tiles: the listing's lead photo, the same
     one the buyer bought from. Read once per listing, not once per order. */
  const listings = await listingsAt(repository, [...new Set(orders.map((order) => order.listingId))]);
  const leadPhoto = new Map(listings.flatMap((listing) => {
    if (!listing) return [];
    const lead = listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0];
    return lead ? [[listing.id, lead.url] as const] : [];
  }));
  // Money only where the seller said the handler may see it, and never to anyone else.
  const seesPayment = role === 'handler' && Boolean(lot.crew?.handlerSeesPayment);
  const readyGate = role === 'handler' && readyGated(lot);
  const audience = role === 'forwarder' ? null : role;
  // The other lots they work in the same role, for the switcher at the top.
  const others = (await seatsOf(repository, user.id))
    .filter((row) => row.role === role && row.lot.status !== 'cancelled')
    .map((row) => ({ sellerId: row.owner.id, lotId: row.lot.id, name: row.lot.name, number: lotRef(row.lot).number }));

  return json(200, {
    role,
    roles: seats.map((row) => row.role),
    store: storeCardOf(owner),
    forwarder: seat.forwarder ? { ownerId: seat.forwarder.id, name: seat.forwarder.forwarderProfile!.companyName } : null,
    lot: { ...lotRef(lot), laneLabel: lot.forwarder?.laneLabel ?? null, trackingReference: lot.forwarder?.trackingReference ?? null, city: lot.handler?.city ?? null },
    steps: route.steps.map((step, index) => ({ index, name: renderStepText(step.name, placesOf(lot)), assignee: step.assignee ?? null, key: stepTickKey(step) })),
    buttons: buttonsFor(lot, role),
    moves: movesFor(lot, role),
    items: orders.map((order) => {
      const buyer = byId.get(order.buyerId);
      return {
        id: order.id,
        itemName: order.itemName,
        condition: order.condition,
        quantity: order.quantity,
        weightGrams: order.quantity * order.unitWeightGrams,
        parcel: role === 'handler' ? order.buyerId : null,
        buyer: role === 'handler' ? { name: buyer?.displayName ?? 'A buyer', phone: buyer?.phone ?? null } : null,
        ticks: ticksOf(order),
        /* Presses still inside their three minutes, by button: taking one back
           then leaves no trace, and the crew are told so before they do. */
        pending: Object.fromEntries(order.stageHistory
          .filter((event) => event.tick && event.undoId && event.undoUntil && isPendingUndo(event))
          .map((event) => [event.tick!, { id: event.undoId!, until: event.undoUntil! }])),
        covered: liveAddOns(order).some((addOn) => addOn.kind === 'insurance'),
        toStudio: jobIsLive(order.artistJob) && ['paid', 'working'].includes(order.artistJob!.status),
        photoUrl: leadPhoto.get(order.listingId) ?? null,
        photos: audience ? photosFor(order, audience, user.id) : [],
        // Cleared by the shop to go out; only meaningful with the gate on.
        cleared: readyGate ? Boolean(order.checkpoints?.ready_to_dispatch) : null,
        payment: seesPayment
          ? (() => {
              const money = orderMoney(order);
              return {
                status: order.paymentStatus,
                totalMinor: money.totalMinor,
                paidMinor: money.paidMinor,
                outstandingMinor: money.outstandingMinor,
                currency: order.currency,
              };
            })()
          : null,
      };
    }),
    settings: { readyGate, seesPayment },
    lots: others,
  });
}

/* ── Operators ───────────────────────────────────────────────────────── */

async function operator(request: HttpRequest) {
  const auth = await getAuthService();
  return auth.requireCapability(request, ['admin']);
}

/** GET /api/ops/stores - every store and application, waiting ones first. */
async function opsStores(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const rows = (await repository.listServiceStoreOwners()).flatMap((owner) => STORE_KINDS.flatMap((kind) => {
    const store = storeOf(owner, kind);
    if (!store) return [];
    return [{
      kind,
      owner: { id: owner.id, displayName: fullNameOf(owner), email: owner.email, phone: owner.phone, username: owner.username ?? null, createdAt: owner.createdAt, suspended: owner.suspended },
      status: statusOf(store)!,
      submittedAt: store.application?.submittedAt ?? null,
      store: publicStore(owner, kind),
      businessId: store.businessId ?? null,
      address: store.address ?? '',
      history: store.application?.history ?? [],
      team: store.team ?? [],
      payment: Boolean(store.payment),
      studioAddress: kind === 'artist' ? owner.artistProfile?.studioAddress ?? '' : null,
    }];
  }));
  const order: Record<StoreStatus, number> = { pending: 0, changes: 1, approved: 2, suspended: 3, rejected: 4 };
  rows.sort((a, b) => order[a.status] - order[b.status] || (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));
  return json(200, { stores: rows });
}

/**
 * POST /api/ops/stores/{kind}/{ownerId}/review - decide an application, or
 * suspend a live store. Every decision carries a note, because the person
 * reading "changes requested" needs to know which changes.
 */
async function opsReview(request: HttpRequest, _context: InvocationContext) {
  const admin = await operator(request);
  const kind = request.params.kind;
  if (!isKind(kind)) return error(404, 'not_found', 'No such store.');
  const input = await body<{ decision?: StoreStatus; note?: string }>(request);
  const decision = input?.decision;
  if (!decision || !['approved', 'changes', 'rejected', 'suspended'].includes(decision)) {
    return error(400, 'invalid_decision', 'Approve, ask for changes, reject or suspend.');
  }
  const note = text(input?.note, 1000);
  if (decision !== 'approved' && !note) return error(400, 'no_note', 'Say why, so they know what to fix.');

  const repository = await getRepository();
  const owner = await repository.getUserById(request.params.ownerId ?? '');
  const store = owner ? storeOf(owner, kind) : null;
  if (!owner || !store) return error(404, 'not_found', 'No such store.');

  const now = new Date().toISOString();
  store.status = decision;
  store.application = {
    submittedAt: store.application?.submittedAt ?? now,
    history: [...(store.application?.history ?? []), { at: now, by: admin.id, status: decision, note: note || 'Approved.' }],
  };
  if (decision === 'approved') store.listedInDirectory = store.listedInDirectory !== false;
  owner.updatedAt = now;
  await repository.updateUser(owner);
  // Decided: its alert in the bell is done for every operator.
  await resolveOpsAlerts(repository, storeReviewLink(kind, owner.id));

  const label = kind === 'forwarder' ? 'forwarding company' : 'artist studio';
  await notify(repository, [owner.id], {
    kind: 'service_store',
    title: decision === 'approved' ? `Your ${label} is live 🎉`
      : decision === 'changes' ? `Your ${label} needs a few changes`
        : decision === 'suspended' ? `Your ${label} was suspended` : `Your ${label} was not approved`,
    body: note || `${store.companyName} is open for business.`,
    link: '/services/mine',
  });
  return json(200, { ok: true, status: decision });
}

export const myServicesRoute = handler(myServices);
export const applyStoreRoute = handler(apply);
export const storeConsoleRoute = handler(storeConsole);
export const saveStoreRoute = handler(saveStore);
export const storeTeamRoute = handler(storeTeam);
export const storeWorkRoute = handler(storeWork);
export const respondLotRoute = handler(respondToLot);
export const artistActRoute = handler(artistAct);
export const storePageRoute = handler(storePage);
export const lotForwarderOptionsRoute = handler(lotForwarderOptions);
export const bookForwarderRoute = handler(bookForwarder);
export const orderServicesRoute = handler(orderServices);
export const setInsuranceRoute = handler(setInsurance);
export const commissionRoute = handler(commission);
export const commissionActRoute = handler(commissionAct);
export const crewLotRoute = handler(crewLot);
export const opsStoresRoute = handler(opsStores);
export const opsReviewRoute = audited('store.review', handler(opsReview));

/**
 * POST /api/ops/demo-stores - a demo forwarder and a demo artist, with the
 * operator on both teams. For trying the services on the development site;
 * refused everywhere else, production included, where a store nobody runs
 * would sit in the real directory.
 */
async function opsDemoStores(request: HttpRequest, _context: InvocationContext) {
  const user = await operator(request);
  if (config.siteEnvironment !== 'development') return error(403, 'not_here', 'Demo stores are for the development site only.');
  const repository = await getRepository();
  const account = await repository.getUserById(user.id);
  if (!account) return error(404, 'not_found', 'No such account.');
  const stores = await createDemoStores(repository, account);
  for (const store of stores) forgetPageStats(store.kind, store.ownerId);
  return json(200, { stores });
}
export const opsDemoStoresRoute = audited('store.demo', handler(opsDemoStores));


const anon = { authLevel: 'anonymous' } as const;

app.http('svc-store-insights', { ...anon, methods: ['GET'], route: 'service-stores/{kind}/{ownerId}/insights', handler: storeInsightsRoute });
app.http('service-search', { ...anon, methods: ['GET'], route: 'service-search/{kind}', handler: serviceSearchRoute });
app.http('svc-rate-store', { ...anon, methods: ['POST'], route: 'service-store/{kind}/{ownerId}/reviews', handler: rateStoreRoute });
app.http('my-service-stores', { ...anon, methods: ['GET'], route: 'me/service-stores', handler: myServiceStoresRoute });
app.http('my-services', { ...anon, methods: ['GET'], route: 'me/services', handler: myServicesRoute });
app.http('services-apply', { ...anon, methods: ['POST'], route: 'me/services/apply', handler: applyStoreRoute });
app.http('crew-lot', { ...anon, methods: ['GET'], route: 'me/crew/{sellerId}/{lotId}', handler: crewLotRoute });
app.http('svc-store', { ...anon, methods: ['GET'], route: 'service-stores/{kind}/{ownerId}', handler: storeConsoleRoute });
app.http('svc-store-save', { ...anon, methods: ['POST'], route: 'service-stores/{kind}/{ownerId}/save', handler: saveStoreRoute });
app.http('svc-store-team', { ...anon, methods: ['POST'], route: 'service-stores/{kind}/{ownerId}/team', handler: storeTeamRoute });
app.http('svc-store-work', { ...anon, methods: ['GET'], route: 'service-stores/{kind}/{ownerId}/work', handler: storeWorkRoute });
app.http('svc-store-respond', { ...anon, methods: ['POST'], route: 'service-stores/forwarder/{ownerId}/respond', handler: respondLotRoute });
app.http('svc-store-piece-mine', { ...anon, methods: ['POST'], route: 'service-stores/artist/{ownerId}/pieces/{pieceId}/mine', handler: confirmPieceRoute });
app.http('svc-store-job', { ...anon, methods: ['POST'], route: 'service-stores/artist/{ownerId}/jobs/{orderId}', handler: artistActRoute });
app.http('svc-store-page', { ...anon, methods: ['GET'], route: 'service-store/{kind}/{slug}', handler: storePageRoute });
app.http('lot-forwarders', { ...anon, methods: ['GET'], route: 'lots/{id}/forwarders', handler: lotForwarderOptionsRoute });
app.http('lot-forwarder-store', { ...anon, methods: ['POST'], route: 'lots/{id}/forwarder-store', handler: bookForwarderRoute });
app.http('order-services', { ...anon, methods: ['GET'], route: 'orders/{id}/services', handler: orderServicesRoute });
app.http('order-insurance', { ...anon, methods: ['POST'], route: 'orders/{id}/insurance', handler: setInsuranceRoute });
app.http('order-commission', { ...anon, methods: ['POST'], route: 'orders/{id}/commission', handler: commissionRoute });
app.http('order-commission-act', { ...anon, methods: ['POST'], route: 'orders/{id}/commission/act', handler: commissionActRoute });
app.http('ops-stores', { ...anon, methods: ['GET'], route: 'ops/stores', handler: opsStoresRoute });
app.http('ops-demo-stores', { ...anon, methods: ['POST'], route: 'ops/demo-stores', handler: opsDemoStoresRoute });
app.http('ops-store-review', { ...anon, methods: ['POST'], route: 'ops/stores/{kind}/{ownerId}/review', handler: opsReviewRoute });
