import type { StudioRefund } from '@shared/studio-refund';
import type { BusinessIdKind, BusinessRegistration, VerificationState } from '@shared/models';
import type { CoachPlan, CoachPrefsView, CoachSignals } from '@shared/coach';
import type { AddressInput, OrderPlaces, OrderShipTo, ShippingAddress } from '@shared/shipping';
import type { OwnResults } from '@shared/coach-log';
import type { PrimeStatus } from '@shared/prime';
import type { PhotoAnalysis } from '@shared/photo-scan';
import type { PayoutSummary } from '@shared/payouts';
import type { OrderLine } from '@shared/pieces';
import type { DnaAsk, DnaCheck, DnaLinkKind, DnaManage, DnaSummary, DnaView } from '@shared/dna';
import type { DayRange, DaySource, ShopDays } from '@shared/step-days';
import type { LotCostKey, LotSplit } from '@shared/lot-costs';
import type { CancelFlag, FeeSettlement, FeeStatement, GiftMethod, GiverKind, PlatformFees, Pricing, ProFeatureId, ProGrant, ProPlan, ProVoucherPreview, StoreGift } from '@shared/billing';
import type { CardProgress, IssuedReward, LoyaltyApplied, LoyaltyCard, LoyaltyReward, LoyaltySettings } from '@shared/loyalty';
import type { StoreInsights } from '@shared/service-insights';
import type { ServiceLevel, ServiceQuestView, ServiceRecordView } from '@shared/service-growth';
import type { BusinessKind, BusinessRef, ServiceCoachTip, ServiceQueue } from '@shared/service-coach';
import type { AppliedOffer, ListingOffer } from '@shared/offers';
import type { RouteWords } from '@shared/route-words';
import type { ButtonLibrary } from '@shared/route-buttons';
import type { ContentReport, ModerationMark, ReportTarget } from '@shared/moderation';
import type { NotificationCategory, ReviewKind } from '@shared/notifications';
import type { FirstDibsView, NotificationPrefs, OrderPhoto, PhotoAudience } from '@shared/models';
import type { BanScope } from '@shared/shop-bans';
import type { VerifiedChecks } from '@shared/verification';
import type { Gender, ReviewRequest, ReviewStep, SignupAbout } from '@shared/models';
import type {
  ApiError,
  AuthUser,
  DemoAccount,
  GoogleAuthRequest,
  GoogleAuthResponse,
  HealthResponse,
  LoginResponse,
  MeResponse,
  SignupResponse,
} from '@shared/contracts';
import type { DisputeStatus, FulfilmentStage, OrderCheckpoint, OrderStatus, Sourcing, StorePermission } from '@shared/enums';
import type { DealState } from '@shared/deals';
import type { Badge, ContestJudging, GuessView, StoreCredit } from '@shared/play';
import type { ReferralTiming, ReferralView } from '@shared/referral';
import type { LotTally } from '@shared/board';
import type { DiscoverWhy, FollowSuggestion, Leaderboard, SavedStoreKind, SeenEntry, SpottedItem, TopicChip, WantRow } from '@shared/feed';
import type { FindWhy } from '@shared/discover-finds';
import type { BoxEstimate, LotPhase, Timings } from '@shared/insights';
import type { CrewRole, ServiceKind, ServiceMeta } from '@shared/services';
import type { ArtistJobAction, StoreKind } from '@shared/service-stores';
import type { AddressValue, ChannelMessage, CustomQuote, Dimensions, LotStage, LotTrack, ParcelLotView, PublicPiece, RequestAction, RequestTotals, ServiceRequest, Standing } from '@shared/service-work';
import type { RouteStep, StageIcon, StepAssignee, StepSide, StepTrigger, TrackingRoute } from '@shared/routes';
import type { CardButton, SerialButton } from '@shared/buttons';
import type { LevelTag, MergedRating, StoreLevel } from '@shared/storefront';
import type { GrowthView } from '@shared/store-growth';
import type { CostLine, CostStep, ItemCostSheet, ProfitTemplate, SavedCalc } from '@shared/profit';
import type { PostTemplate, TemplateTerms } from '@shared/templates';
import type { LotBuyerPhase } from '@shared/fulfilment';
import type { PreOrderView } from '@shared/preorder';
import type { PreOrderFullRule, PreOrderShortRule } from '@shared/models';
import type { StoreAccess } from '@shared/stores';
import type { DisputeSubject, OrderAction, OrderSide } from '@shared/orders';
import type {
  CommentThread, CompareKind, PollView, PostBlur, PostHotspot, PostSocial, ReactionKind, ReactionSummary, ReactorRow, Vibe,
  PollStyle,
} from '@shared/social';
import type { CommunityAction, DisputePurchase } from '@shared/disputes';
import type { Allocation, OrderMoney } from '@shared/payments';
import type { QuestView, StickerView } from '@shared/quest';
import type { BoardInfo, BoardScope, BoardView } from '@shared/boards';
import type { CollectionGroup, CollectionItem, ShareEvent, ShareKind } from '@shared/models';
import type { LearnDoc } from '@shared/learn';
import { fetchOpening } from './askAgain';
import { askOnce, onceFor } from './once';
import type { AffiliateEarningStatus } from '@shared/affiliate';

/** Somebody named on a screen, and the page their name opens. */

/** A shop's quests with its level, as the Grow tab and the Quests page show them. */
export interface ShopQuestBoard {
  view: GrowthView;
  level: StoreLevel;
  handle: string | null;
  name: string;
  photoUrl: string | null;
  levelTag: LevelTag;
  followers: number;
}
export interface PartyRef {
  name: string;
  handle: string | null;
  /** Their level and its title, where the server sends it. */
  level?: LevelTag;
}

/** Evidence as the form collects it: a link and a caption. */
export interface EvidenceDraft {
  url: string;
  caption: string;
}
import type {
  BuyerReversalDetails, Dispute, DisputeDecision, DisputeSanction, DisputeSide, FeePayment, Forum, ForwarderProfile, Listing, ListingComment, Lot, Message,
  MessageDeal, MessageParty, Order, OrderShipment, PaymentClaim, PaymentMethod, Post, Review, SellerPaymentDetails, SellerProfile, StageEvent,
  SettlementKind, StoreManager, RefundLogEntry, RefundOrigin, CreditRecord, DisputeTopic,
  ArtistJob, ArtistOffering, ArtistProfile, FreightLane, InsurancePlan, OrderAddOn, StoreCore, StoreLink,
  StoreMember, StoreRight, StoreStatus, StoreWarehouse, ServiceFormField,
} from '@shared/models';

/** Somebody named on a screen, and the page their name opens. */

/** A shop's quests with its level, as the Grow tab and the Quests page show them. */
export interface ShopQuestBoard {
  view: GrowthView;
  level: StoreLevel;
  handle: string | null;
  name: string;
  photoUrl: string | null;
  levelTag: LevelTag;
  followers: number;
}
export interface PartyRef {
  name: string;
  handle: string | null;
  /** Their level and its title, where the server sends it. */
  level?: LevelTag;
}

/** Evidence as the form collects it: a link and a caption. */
export interface EvidenceDraft {
  url: string;
  caption: string;
}

/**
 * Typed client for the Functions API. Response types come from the shared
 * contracts, so a server change this code does not handle fails the build.
 */

/** What a Figmark link is about, for drawing it as a card. */
export interface LinkPreview {
  title: string;
  description: string;
  /** A path on this site, or an address elsewhere. */
  image: string;
  /** Where the card opens, inside the app. */
  href: string;
  wide: boolean;
}

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The whole refusal, for the few that carry more than words (a list of what is in the way). */
    readonly detail: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/** What went wrong in the server's words, or `fallback` when it had none. */
export const messageOf = (err: unknown, fallback: string): string => (err instanceof ApiRequestError ? err.message : fallback);

/**
 * Called when the server rejects our session on any authenticated call.
 *
 * A token the server will not accept is not an error to display on the page -
 * it means we are not signed in and did not notice. Left unhandled it strands
 * the user on a screen repeating "Authentication required" with no way out.
 */
let onSessionRejected: ((method: string) => void) | null = null;

/** The handler is told the method, so a guest's refused write can ask them to sign in. */
export function setSessionRejectedHandler(handler: ((method: string) => void) | null): void {
  onSessionRejected = handler;
}

/**
 * Called when the server refuses a purchase or a listing because the account
 * has not finished verifying. Every such refusal opens the same prompt, with
 * the way to fix it, rather than leaving each screen to word its own error.
 */
let onVerificationRequired: ((message: string, paused?: boolean) => void) | null = null;

/** Also called, with `paused`, when an operator has paused the account's buying or selling. */
export function setVerificationRequiredHandler(handler: ((message: string, paused?: boolean) => void) | null): void {
  onVerificationRequired = handler;
}

/** Endpoints where a 401 is a normal answer rather than a lost session. */
const EXPECTS_401 = ['/auth/me', '/auth/login', '/auth/signup', '/auth/google'];

/**
 * Reads, shared for a moment.
 *
 * Several panels on one screen ask for the same thing - Orders and Refunds
 * both read the sales book, Analytics and Insights both read the lot figures -
 * and flipping between them used to fetch it again every time. An identical
 * GET made while one is in flight rides the same request, and an answer is
 * reused for a few seconds. Any write empties the lot, so a screen reloading
 * after it has changed something always reads the new state.
 */
const READ_TTL_MS = 5_000;
/** How long a read started ahead of its screen (warmReads) waits to be asked for. */
const WARM_TTL_MS = 30_000;
const reads = new Map<string, { at: number; promise: Promise<unknown>; warm?: boolean }>();
/** Set while warmReads is starting its reads, so request() files them as warm. */
let warming = false;

/**
 * The last answer each read got, kept for the rest of the visit.
 *
 * Going back to a screen used to draw its skeleton and ask everything again:
 * back from an item, the catalogue sat empty for seconds on a phone while its
 * grid, drops and shops came back. A screen that has been drawn before now
 * starts from what it showed last (lastRead) and asks again behind it, so
 * back is instant and the answer still ends up current. Writes leave these
 * alone - the screen's own fresh read replaces them a moment later - except
 * signing in or out, after which another person's answers must not show.
 */
const ANSWERS_KEPT = 40;
const answers = new Map<string, unknown>();

function remember(path: string, promise: Promise<unknown>): void {
  promise.then((body) => {
    answers.delete(path);
    answers.set(path, body);
    // Oldest first: past the limit, the screens longest unseen go.
    for (const key of answers.keys()) {
      if (answers.size <= ANSWERS_KEPT) break;
      answers.delete(key);
    }
  }, () => undefined);
}

/** What `path` last answered in this visit, for a screen to draw while it asks again. */
export function lastRead<T>(path: string): T | undefined {
  return answers.get(path) as T | undefined;
}

function forgetReads(): void {
  // Startup reads still on their way stay: they answer for before the write
  // just as their own requests would have.
  for (const path of [...reads.keys()]) if (!primed.has(path)) reads.delete(path);
}

/**
 * The reads every page load starts with, asked as one request (/api/bootstrap)
 * rather than nine. Each is filed here under its own path, so whichever
 * screen asks for it gets the bootstrap's answer - or, when the bootstrap did
 * not carry it (signed out, or the request failed), its own request, sent only
 * if something actually asks.
 */
const BOOT_PATHS = ['/auth/me', '/health', '/route-words', '/push/key', '/me/items', '/invite/me', '/quest/me', '/notifications', '/me/stores'];
/** The shelves Home draws around its items, asked as one request (/api/home) rather than five. Spelled as each one's own read is. */
const HOME_PATHS = ['/showcase/drops', '/showcase/lots', '/shops/for-you', '/service-search/forwarder?', '/service-search/artist'];
type Answers = Record<string, { status: number; body: unknown }>;
/** Paths primed from a request that carries several, and not yet answered, with whether something has asked. */
const primed = new Map<string, { asked: boolean; settle: (answer: { status: number; body: unknown } | null) => void }>();

/** File each of `paths` as on its way, and answer them all from `url`. */
function primeTogether(paths: string[], url: string, warm: boolean, missing: (path: string, carried: Answers) => Answers[string] | null = () => null): void {
  const at = Date.now();
  const mine: [string, { asked: boolean; settle: (answer: Answers[string] | null) => void }][] = [];
  for (const path of paths) {
    let settle!: (answer: { status: number; body: unknown } | null) => void;
    const promise = new Promise<unknown>((resolve, reject) => {
      settle = (answer) => {
        primed.delete(path);
        if (answer && answer.status >= 200 && answer.status < 300) return resolve(answer.body);
        if (answer) {
          const body = answer.body as ApiError | null;
          return reject(new ApiRequestError(answer.status, body?.error ?? 'http_error', body?.message ?? `Request failed with status ${answer.status}.`));
        }
        // Not carried: ask for it now, but only for whoever is waiting.
        reads.delete(path);
        send(path).then(resolve, reject);
      };
    });
    promise.catch(() => {
      if (reads.get(path)?.promise === promise) reads.delete(path);
    });
    remember(path, promise);
    reads.set(path, { at, promise, warm });
    const entry = { asked: false, settle };
    primed.set(path, entry);
    mine.push([path, entry]);
  }
  const finish = (carried: Answers) => {
    for (const [path, entry] of mine) {
      const answer = carried[path] ?? missing(path, carried);
      if (answer || entry.asked) entry.settle(answer);
      else {
        // Nobody wanted it and it was not carried: forget it unanswered.
        primed.delete(path);
        if (reads.get(path)) reads.delete(path);
      }
    }
  };
  void fetchOpening(url, { credentials: 'same-origin' })
    .then((response) => (response.ok ? response.json() : { answers: {} }))
    .then((body: { answers?: Answers }) => finish(body.answers ?? {}))
    .catch(() => finish({}));
}

export function primeStartupReads(): void {
  // Nobody is signed in: the account's own reads can only be refused, so they are not sent.
  primeTogether(BOOT_PATHS, '/api/bootstrap', false, (path, carried) => {
    const me = carried['/auth/me'];
    const guest = Boolean(me && !(me.body as { user?: unknown } | null)?.user);
    return guest && path.startsWith('/me/')
      ? { status: 401, body: { error: 'unauthenticated', message: 'Sign in to continue.' } } : null;
  });
}

/** Start Home's shelves before its code has arrived, as warmReads does one at a time. Any already asked for stay as they are. */
export function primeHomeReads(): void {
  const now = Date.now();
  const wanted = HOME_PATHS.filter((path) => {
    const held = reads.get(path);
    return !primed.has(path) && !(held && now - held.at < READ_TTL_MS);
  });
  if (wanted.length > 0) primeTogether(wanted, '/api/home', true);
}

/**
 * Start a screen's reads before its code has arrived.
 *
 * A screen's code is its own chunk, and its reads used to leave only once
 * that chunk had downloaded and drawn: two waits, one after the other. Called
 * as the chunk is asked for, these travel alongside it, and the screen's own
 * identical requests, made when it draws, ride them (for up to 30 seconds,
 * however slow the chunk was).
 */
export function warmReads(starts: (() => Promise<unknown>)[]): void {
  warming = true;
  try {
    for (const start of starts) start().catch(() => undefined);
  } finally {
    warming = false;
  }
}

/**
 * A write that only records something about the visit (which device this
 * is) and changes nothing any screen of the app reads. It leaves the held
 * reads alone: the device report goes out as the first screen draws, and
 * emptying the reads then sent the catalogue's six warmed reads, and two the
 * bootstrap had answered, a second time on every signed-in load.
 */
function record<T>(path: string, body: unknown): Promise<T> {
  const text = JSON.stringify(body);
  const sent = send<T>(path, { method: 'POST', body: text });
  void sent.then(() => noteSaved(path, text), () => undefined);
  return sent;
}

/* ── Photos uploaded and not yet saved ─────────────────────────────────── */

/**
 * Every photo uploaded by a form that has not been saved yet, by the form
 * that owns it (see useDraftUploads). A write that names one - by its address
 * or its blob name - saves it, wherever that write comes from; a form that
 * closes with photos still here throws them away.
 */
const unsaved = new Map<string, symbol>();
const photoNameOf = (url: string) => url.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp|gif)/i)?.[0] ?? url;

/** A photo a form just uploaded, until something saves it. */
export function holdUpload(url: string, owner: symbol) {
  unsaved.set(url, owner);
}
/** The photos a form still holds unsaved, handed back and forgotten. */
export function releaseUploads(owner: symbol, only?: string): string[] {
  const out: string[] = [];
  for (const [url, held] of unsaved) {
    if (held === owner && (!only || only === url)) {
      unsaved.delete(url);
      out.push(url);
    }
  }
  return out;
}
function noteSaved(path: string, body: BodyInit | null | undefined) {
  if (!unsaved.size || typeof body !== 'string' || path.startsWith('/uploads')) return;
  for (const url of [...unsaved.keys()]) if (body.includes(url) || body.includes(photoNameOf(url))) unsaved.delete(url);
}

function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET') {
    forgetReads();
    if (path.startsWith('/auth/')) answers.clear();
    const sent = send<T>(path, init);
    // Again once it lands: a read sent while the write was on its way (a
    // screen that drew meanwhile) holds the answer from before it, and the
    // screen that reads straight after saving would be shown that.
    void sent.then(() => { forgetReads(); noteSaved(path, init?.body); }, () => { forgetReads(); });
    return sent;
  }
  const waiting = primed.get(path);
  if (waiting) waiting.asked = true;
  const held = reads.get(path);
  if (held && (waiting || Date.now() - held.at < (held.warm && !warming ? WARM_TTL_MS : READ_TTL_MS))) {
    // A warm read answers its screen once; after that it ages like any other.
    if (!warming) held.warm = false;
    return held.promise as Promise<T>;
  }
  const promise = send<T>(path, init);
  remember(path, promise);
  reads.set(path, { at: Date.now(), promise, warm: warming });
  // A failure is not an answer worth keeping: the next ask tries again. Except
  // "not found", which is an answer: an item opened from a link asked for it
  // ahead of its screen (warmReads), and dropping the 404 sent the very same
  // request a second time the moment the screen drew.
  promise.catch((err: unknown) => {
    if (err instanceof ApiRequestError && err.status === 404) return;
    if (reads.get(path)?.promise === promise) reads.delete(path);
  });
  return promise;
}

/** Longest a request may take before it is given up on. Reads only: a write or an upload may legitimately take longer. */
const REQUEST_TIMEOUT_MS = 30_000;

/**
 * A screen stuck asking the same thing over and over - an effect that sets
 * the state it depends on, a retry that retries itself - runs up the server
 * bill in the background while looking fine. Past this many of one request in
 * this window the app stops sending it and reports the loop, rather than
 * leave it running all night. Far above anything a person can press.
 */
const RUNAWAY = { max: 60, ms: 10_000 } as const;
const recent = new Map<string, number[]>();
let runawayReported = false;

function runaway(method: string, path: string): boolean {
  const key = `${method} ${path.split('?')[0]}`;
  const now = Date.now();
  const times = (recent.get(key) ?? []).filter((at) => now - at < RUNAWAY.ms);
  times.push(now);
  recent.set(key, times);
  if (recent.size > 500) for (const [other, list] of recent) if (now - list[list.length - 1]! >= RUNAWAY.ms) recent.delete(other);
  if (times.length <= RUNAWAY.max) return false;
  if (!runawayReported) {
    runawayReported = true;
    console.error(`Runaway request loop stopped: ${key} sent ${times.length} times in ${RUNAWAY.ms / 1000}s`);
  }
  return true;
}

async function send<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  if (runaway(method, path)) {
    throw new ApiRequestError(0, 'runaway_loop', 'Something on this screen kept repeating, so it was stopped. Reload the page.');
  }
  let response: Response;
  const once = onceFor(method, path, init?.body);
  try {
    // A request that never answers must end, so a screen waiting on it can say
    // something instead of showing a spinner or nothing for ever.
    const give = init?.signal || method !== 'GET' ? null : new AbortController();
    const timer = give ? setTimeout(() => give.abort(), REQUEST_TIMEOUT_MS) : null;
    try {
      const ask = () => (method === 'GET' ? fetchOpening : fetch)(`/api${path}`, {
        credentials: 'same-origin',
        ...(give ? { signal: give.signal } : {}),
        ...init,
        headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}), ...(once ? { 'Idempotency-Key': once.key } : {}) },
      });
      response = once ? await askOnce(ask, once) : await ask();
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (err) {
    // Said in words that point at the fix: offline, slow, or simply unreachable.
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const slow = err instanceof DOMException && err.name === 'AbortError' && !init?.signal?.aborted;
    throw new ApiRequestError(0, 'network_error', offline
      ? "You're offline. Nothing was sent - try again once you're connected."
      : slow
        ? 'That is taking too long. Check your connection and try again.'
        : 'Could not connect. Check your connection and try again.');
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    if (response.status === 401 && !EXPECTS_401.some((prefix) => path.startsWith(prefix))) {
      onSessionRejected?.(method);
    }
    // Only for something they pressed: a screen's own reads refusing would
    // otherwise pop this up just for looking. Those screens say it inline.
    if (response.status === 403 && (body?.error === 'verification_required' || body?.error === 'trade_paused')
      && method !== 'GET') {
      onVerificationRequired?.(body.message, body.error === 'trade_paused');
    }
    throw new ApiRequestError(
      response.status,
      body?.error ?? 'http_error',
      body?.message ?? (response.status >= 500
        ? 'Figmark is having trouble right now. Please try again in a moment.'
        : `Request failed with status ${response.status}.`),
      body && typeof body === 'object' ? (body as unknown as Record<string, unknown>) : null,
    );
  }
  return (await response.json()) as T;
}

/**
 * Waits until the browser holds its visitor cookie, before opening a shared link.
 *
 * Opening a link can set one cookie only (see `json` in the API): the referral
 * or the invite. The visitor cookie, which stops a second tap counting twice,
 * comes from /api/auth/me - the request every page load already makes, so this
 * shares it rather than adding one.
 */
const visitorKnown = () => request<unknown>('/auth/me').catch(() => undefined);

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

const put = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) });

/** How many items one "do this to all of these" request carries: the server takes at most a hundred. */
const PART = 50;

/**
 * A change to any number of items, sent in parts the server takes, and answered
 * as if it had been one request. A part that did not get through is said against
 * each of its items, and the parts before it stand; if the first one does not,
 * nothing was changed and the whole press failed.
 */
async function inParts<T, R extends { id: string; ok: boolean }>(
  items: readonly T[], idOf: (item: T) => string, send: (part: readonly T[]) => Promise<{ results: R[] }>,
): Promise<{ results: R[]; done: number; failed: number }> {
  const results: R[] = [];
  for (let from = 0; from === 0 || from < items.length; from += PART) {
    const part = items.slice(from, from + PART);
    try {
      results.push(...(await send(part)).results);
    } catch (err) {
      if (from === 0) throw err;
      const message = err instanceof ApiRequestError ? err.message : 'That did not save.';
      // Everything after it too: the connection is down, or the server said no.
      results.push(...items.slice(from).map((item) => ({ id: idOf(item), ok: false, error: 'not_sent', message }) as unknown as R));
      break;
    }
  }
  const done = results.filter((entry) => entry.ok).length;
  return { results, done, failed: results.length - done };
}

/** What a change to many could not do, in a line or two: the first few by name, then how many more. */
export function refusedLine(answer: { results: { id: string; ok: boolean; message?: string }[] }, nameOf: (id: string) => string, otherwise: string): string {
  const refused = answer.results.filter((entry) => !entry.ok);
  const named = refused.slice(0, 5).map((entry) => `${nameOf(entry.id)}: ${entry.message ?? otherwise}`).join(' ');
  return refused.length > 5 ? `${named} And ${refused.length - 5} more were ${otherwise}.` : named;
}

/** A data URL's bytes, as the Blob it describes. */
function blobOf(dataUrl: string): Blob {
  const match = /^data:([^;,]+);base64,(.*)$/.exec(dataUrl);
  if (!match) throw new ApiRequestError(400, 'invalid_photo', 'That photo could not be read.');
  const binary = atob(match[2]!);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1] });
}

/**
 * A photo upload, sent as the picture's own bytes rather than as base64 in
 * JSON: a third smaller on the wire, with nothing for the server to decode.
 */
const postPhoto = <T>(path: string, dataUrl: string) => {
  const blob = blobOf(dataUrl);
  return request<T>(path, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type } });
};

/**
 * A question sent as a POST because it carries a body - a photo, a list of
 * photos - but changes nothing anybody can see: the reads kept above stay
 * kept. A feed asks one of these per screenful of photos.
 */
const ask = <T>(path: string, body: unknown) => send<T>(path, { method: 'POST', body: JSON.stringify(body) });

export interface SellerCard {
  id: string;
  displayName: string;
  storefrontName: string;
  /** The shop's level and title, shown beside its name. */
  level?: { level: number; title: string; shop?: boolean };
  storefrontSlug: string | null;
  /** The shop's handle: its page at `/username`, and where a message lands. */
  username: string | null;
  tier: string;
  /** Pro, the subscription: the badge beside the name. */
  pro?: boolean;
  dispatchRegion: string | null;
  followerCount: number;
  trustScore: number;
  /** False while no order with this shop has completed: the score is only the starting point then. */
  rated?: boolean;
  onTimeDispatchRate: number | null;
  /** Orders behind the on-time rate. */
  onTimeMeasured?: number;
  /** Share of buyers who ordered more than once; null with too few buyers. */
  repeatCustomerRate: number | null;
  /** Median hours to answer a booking or confirm a payment; null with too few answers. */
  confirmHours: number | null;
  memberSince: string;
  photoUrl?: string | null;
  coverUrl?: string | null;
  /** Open, paused or closed ('stopped') for orders. Absent reads as open. */
  /** False when the shop has no payment details: nothing of theirs can be paid for, so Buy is off. */
  takesPayment?: boolean;
  orderState?: 'open' | 'paused' | 'stopped';
  /** When a pause lifts on its own. */
  orderUntil?: string | null;
}

export interface FeedListing extends Listing {
  liked: boolean;
  seller: SellerCard | null;
  /** Inherited from the item's shipment lot; the lot itself stays private. */
  estimatedDispatchAt: string | null;
  /** In a search only: no longer on sale, and why. Shown after everything that is. */
  ended?: 'sold_out' | 'expired' | 'bookings_closed';
}

export interface FeedResponse {
  listings: FeedListing[];
  categories: string[];
  followedSellerIds: string[];
  /** Every match there is, not the first page of them. */
  complete?: boolean;
  /** Nothing matched the search as typed: these are close matches for it, typos allowed. */
  near?: boolean;
  /** The last item this goes up to, while more may follow it. */
  next?: string;
  /** Only the part after what was asked for: added to what is held, not in place of it. */
  more?: boolean;
}

export type { PreOrderView };

/* ── The collector game ────────────────────────────────────────────────── */

/** What any game write answers with: the new state and what it did to the numbers. */
export interface QuestResult {
  view: QuestView;
  gained: number;
  levelBefore: number;
  levelAfter: number;
  already?: boolean;
}

/** The hobby boards there are, yours, and the hobbies on your page you could join one for. */
export interface BoardList {
  boards: (BoardInfo & { members: number })[];
  mine: string[];
  suggestions: (BoardInfo & { members: number })[];
  /** Your own top-three finishes, newest first (signed in). */
  podiums?: { board: string; season: string; place: 1 | 2 | 3 }[];
  limit: number;
}

/** An average out of 100 (null when unrated), how many, and a count per star from five down to one. */
export interface RatingSummary {
  average: number | null;
  count: number;
  stars: number[];
}

/** A delivered purchase waiting to be added to the collection. */
export interface CollectionCandidate {
  orderId: string;
  listingId: string;
  itemName: string;
  photo: string | null;
  deliveredAt: string;
}

export interface CollectionShelf {
  groups: CollectionGroup[];
  items: CollectionItem[];
}

/** Somebody's public collector page: the game's showable parts and their trade record. */
export interface CollectorPage {
  userId: string;
  level: number;
  title: string;
  xp: number;
  levelFloor: number;
  nextLevelXp: number;
  progress: number;
  streak: { current: number; best: number };
  /** Honours (sent as stickers). */
  stickers: StickerView[];
  /** Top-three finishes in hobby leaderboard seasons. */
  podiums: { board: string; season: string; place: 1 | 2 | 3 }[];
  /** XP lost to low ratings and lost disputes, as a positive number. */
  penalty: number;
  ratings: { buyer: RatingSummary; seller: RatingSummary; page: RatingSummary };
  stats: {
    rating: number | null;
    ratingCount: number;
    orders: number;
    completed: number;
    reviewsWritten: number;
    preOrders: number;
    following: number;
    disputesWon: number;
    disputesLost: number;
    disputesSettled: number;
    disputesOpen: number;
    memberSince: string;
  };
}

export interface PreOrderMember {
  ref: PartyRef;
  units: number;
  /** They have an order; false is accepted off the waitlist, not bought yet. */
  booked: boolean;
  paid: boolean;
  joinedAt: string;
}

/** One pre-order's waitlist, as the shop's Orders tab lists it. */
export interface ShopWaitlistGroup {
  listingId: string;
  title: string;
  photo: string | null;
  priceMinor: number;
  currency: string;
  /** Set once bookings have closed: decide by then, or the rest are rejected. */
  decideBy: string | null;
  /** The pre-order's standard time to pay after accepting, in hours after bookings close. */
  waitlistPayHours?: number;
  waiting: WaitlistEntry[];
  accepted: WaitlistEntry[];
}

/** A pre-order waitlist the reader is on, as My Purchases lists it. */
export interface MyWaitlistEntry {
  listingId: string;
  title: string;
  photo: string | null;
  shopName: string;
  priceMinor: number;
  currency: string;
  units: number;
  /** How many they asked for: the seller may accept fewer. */
  requestedUnits?: number;
  /** What the seller changed their spots from, or null when unchanged. */
  unitsWas?: number | null;
  /** The seller accepted them: they have until `dueAt` to buy. */
  accepted: boolean;
  /** Where they stand, from 1; null once accepted. */
  position: number | null;
  dueAt: string | null;
  /** When their time to pay began. */
  payFrom?: string | null;
  joinedAt: string;
}

/** Somebody waiting for a place, as the seller sees them to accept or reject. */
export interface WaitlistEntry {
  id: string;
  ref: PartyRef;
  units: number;
  joinedAt: string;
  /** Accepted and not bought yet: still on the waitlist until they buy. */
  acceptedAt: string | null;
  /** When an accepted place must be bought by. */
  dueAt: string | null;
  /** When their time to pay began. */
  payFrom?: string | null;
  /** How many they asked for: the seller can accept fewer, never more. */
  requestedUnits?: number;
  /** What the seller last changed the spots from, or null when never. */
  unitsWas?: number | null;
}

export interface PreOrderRoster {
  preOrder: PreOrderView;
  people: PreOrderMember[];
  /** In it, but not named to this reader. */
  unlisted: number;
  mine: {
    booked: number; units: number;
    /** Places they ordered that the seller has not been paid for yet: not booked until then. */
    awaitingPayment: number;
    /** Accepted off the waitlist and not bought yet. */
    accepted: boolean;
    /** Their place on the waitlist, from 1, or null when not waiting. */
    waitlisted: number | null;
    /** Spots they were accepted for and have not bought yet. */
    acceptedUnits?: number;
    /** How many they asked for when they joined the waitlist. */
    requestedUnits?: number;
    /** Spots they are waiting for now - fewer than asked when the seller changed it. */
    waitingUnits?: number;
    /** What the seller changed their spots from, or null when unchanged. */
    unitsWas?: number | null;
    /** When an accepted place must be bought by. */
    dueAt: string | null;
    /** When their time to pay began. */
    payFrom?: string | null;
  } | null;
  /** Everybody waiting, oldest first - only for whoever runs the pre-order. */
  waitlist: WaitlistEntry[] | null;
  /** For whoever runs it: who is in, what calling it off would refund, and payments to check. */
  seller?: {
    buyers: PreOrderBuyer[];
    refundMinor: number;
    refundBuyers: number;
    claimedUnits: number;
  } | null;
}

/** One buyer in a pre-order, as its seller lists, exports and messages them. */
export interface PreOrderBuyer {
  buyerId: string;
  ref: PartyRef;
  orderId: string;
  units: number;
  payment: 'paid' | 'deposit' | 'claimed' | 'unpaid' | 'refund_due';
  paidMinor: number;
  totalMinor: number;
  placedAt: string;
}

/** A post under a listing, with its reactions tallied for this reader. */
export type ListingPost = Omit<ListingComment, 'reactions'> & {
  author: PartyRef;
  moderation?: ModerationMark;
  reactionCounts: Partial<Record<ReactionKind, number>>;
  myReaction: ReactionKind | null;
};

export interface ListingDetail {
  listing: Listing;
  seller: SellerCard | null;
  estimatedDispatchAt: string | null;
  comments: ListingPost[];
  liked: boolean;
  following: boolean;
  isOwn: boolean;
  /** Null on anything that is not being pre-ordered. */
  preOrder: PreOrderRoster | null;
  /** Null unless the shop pays a commission on this item. */
  affiliate: ListingAffiliate | null;
  /** "Tell me when it's back": whether this reader asked, and how many have. */
  restockAlert?: { on: boolean; count: number; place?: number | null };
  /** A stock poll's voters' head start, as this reader stands in it. */
  firstDibs?: FirstDibsView | null;
  /**
   * "Someone is buying this right now": what is left is set aside for a buyer
   * paying the seller directly. `blocked` when the reader cannot buy any of it
   * meanwhile; `mine` when it is set aside for the reader.
   */
  stockHold?: { until: string; mine: boolean; blocked: boolean } | null;
  /** Out of stock only while the shop checks a buyer's "I paid": reserved, not sold. */
  paymentCheck?: boolean;
  /** What this shop keeps the reader out of. */
  restricted?: BanScope[];
}

export interface ListingAffiliate {
  /** What one sale through a link pays, in paise. */
  amountMinor: number;
  /** What a buyer through somebody's link saves per unit, in paise; 0 when the shop offers none. */
  buyerOffMinor?: number;
  /** Whether the reader may have a link of their own: anybody signed in but the shop. */
  canShare: boolean;
  /** Whose link brought the reader here, if anybody's. */
  referredBy: PartyRef | null;
}

/** One commission in the affiliate's wallet. */
export interface AffiliateEarning {
  orderId: string;
  listingId: string;
  itemName: string;
  sellerName: string;
  /** Commission per unit, in paise, and how many units the order was for. */
  unitMinor: number;
  quantity: number;
  saleMinor: number;
  commissionMinor: number;
  currency: string;
  status: AffiliateEarningStatus;
  placedAt: string | null;
  paidAt: string | null;
  paidReference: string | null;
}

export interface ActivityResponse {
  listings: Listing[];
  /** Orders this account placed. */
  orders: Order[];
  /** Orders placed with this account. */
  sales: Order[];
  likedListingIds: string[];
  following: SellerCard[];
}

export type DirectoryForwarder = ForwarderProfile & { id: string };

/** A lot still taking orders, as the Buy tab's "Boxes filling up" shows it. */
export interface FillingLot {
  id: string;
  name: string;
  number: string;
  sellerId: string;
  shop: { name: string; handle: string | null };
  originCountry: string | null;
  destinationCountry: string | null;
  closesAround: string | null;
  people: number;
  orders: number;
  listings: { id: string; title: string; priceMinor: number; currency: string; photoUrl: string | null }[];
}

/** A power sale announced in its channel, as the Drops shelf shows it. */
export interface DropCardData {
  id: string;
  sellerId: string;
  shop: { name: string; handle: string | null };
  name: string;
  message: string;
  openedAt: string | null;
  startsAt: string;
  live: boolean;
  nextAt: string | null;
  endsAt: string | null;
  itemCount: number;
  itemsOut: number;
  preview: { title: string; priceMinor: number; listPriceMinor: number; out: boolean }[];
  reminders: number;
  reminded: boolean;
  channel: string;
  /** A Spread the word drive on this drop: credit for bringing a friend to it. */
  spread?: { rewardMinor: number; welcomeMinor: number; open: boolean; href: string } | null;
}

/** A step forward that can still be taken back, and until when. */
export interface UndoOffer {
  id: string;
  until: string;
}

export interface LotSummary {
  lot: Lot;
  listingCount: number;
  orderCount: number;
  unitCount: number;
  weightGrams: number;
  valueMinor: number;
  /** The packing tally, from the same orders the counts above came from. */
  tally: LotTally;
  /** Buyers in it with a delivery they have not confirmed yet (nor closed on its own). */
  awaitingBuyers?: number;
  /** Those buyers' orders still to confirm. */
  awaitingOrders?: number;
}

export interface LotsResponse {
  lots: LotSummary[];
  /** Import listings not yet tagged into any lot. */
  unassigned: Listing[];
  /** Orders sold, bound for a lot, and in none yet. */
  awaitingOrders: number;
}

/** One order's journey as anybody with its link sees it: nothing personal, nothing about money. */
export interface PublicTracking {
  itemName: string;
  quantity: number;
  photo: { url: string; thumbUrl: string | null } | null;
  shop: { name: string; handle: string | null } | null;
  status: 'moving' | 'delivered' | 'cancelled';
  steps: string[];
  at: number;
  /** How long each step usually takes, worked out by the system; null where nothing was measured. */
  stepDays: (DayRange | null)[];
  /** Days left, as a range, once every step still to come has been measured. */
  eta: { low: number; high: number; source: DaySource } | null;
  updates: { at: string; text: string }[];
}

export type PayoutsResponse = PayoutSummary & { days: number; buyers: Record<string, string> };

export interface LotContents {
  lot: Lot;
  listings: Listing[];
  orders: Order[];
  /** The ladder this lot travels and where along it. */
  route: LotRouteView;
  /** The items in it, with who bought each. */
  items: LotItem[];
  /** Every step the lot took and every note written on it, oldest first. */
  history: StageEvent[];
  totals: { lines: number; units: number; weightGrams: number; valueMinor: number };
}

export interface InviteSummary {
  code: string;
  path: string;
  sellerPath: string;
  joined: number;
  sellers: number;
  opens: number;
  recent: { name: string; handle: string | null; seller: boolean; at: string }[];
}

export interface InviteOpen {
  inviter: {
    name: string;
    handle: string | null;
    shop: { name: string; handle: string | null } | null;
    levelTag: LevelTag;
  };
  asSeller: boolean;
  self: boolean;
  /** A Spread the word link: what the friend is joining. */
  drive?: { storeName: string; welcomeMinor: number; endsAt: string; link: string } | null;
}

export interface OrderTracking {
  order: Order;
  /** When the next step still inside its three minutes lands on this timeline: read it again then. */
  settlesAt?: string | null;
  stages: FulfilmentStage[];
  currentStage: FulfilmentStage;
  /** The lot's ladder, in the seller's own words. Null without a lot. */
  route: {
    name: string;
    steps: RouteStep[];
    currentStep: number;
    /** The item has finished travelling alone and its lot has not moved yet. */
    waitingForLot: boolean;
    lotId: string;
    lotName: string;
    lotNumber: string;
    /** The lot's countries, filled into {origin} and {destination}. */
    originCountry?: string | null;
    destinationCountry?: string | null;
    /** The lot as a whole: filling, closed, in transit, received. */
    lotPhase?: LotBuyerPhase;
  } | null;
  /** The ladder before any lot, in the words the shop's template used. */
  preLot: {
    name: string; steps: RouteStep[]; currentStep: number;
    /** Everything it does alone is done; the wait for a lot is what is left. */
    waitingForLot: boolean;
  };
  /** Sold, bound for a lot, not in one - so the timeline stops early. */
  awaitingLot: boolean;
  sellerName: string;
  /** For the shop: this is the first order it was ever paid for. */
  firstSale?: boolean;
  /** Too late to change where it goes, even while the buyer is not yet told it was sent. */
  addressLocked?: boolean;
  /** The shop as a shared picture signs it. */
  sellerBadge?: { photoUrl: string | null; level: number; title: string; shop?: boolean } | null;
  trackingReference: string | null;
  estimatedDispatchAt: string | null;
  /** The box this order shares with the customer's other orders from the shop. */
  box?: { id: string; orders: { id: string; itemName: string; quantity: number }[] } | null;
  /** The item bought, as it is now - for the Details tab's product card. */
  listing: {
    id: string; title: string; photoUrl: string | null;
    preOrder?: OrderPreOrder | null;
    affiliate?: boolean;
    /** What a friend saves through the sharer's link, in paise. */
    buyerOffMinor?: number;
  } | null;
}

/** The pre-order an order is in, as the order page tells it. */
export interface OrderPreOrder {
  joined: number;
  threshold: number;
  cutoffAt: string;
  stage?: 'filling' | 'going' | 'closed' | 'deciding';
  released?: boolean;
  /** The release window, e.g. "Mar–Apr 2027", or null when it is out or not set. */
  release?: string | null;
  /** The release moved later after this order was placed. */
  slip?: { at: string; was: string | null; now: string | null; dueBy: string | null } | null;
  /** The buyer may swap the order for a refund, because the seller allows it after a slip. */
  slipRefundable?: boolean;
}

/* ── The order lifecycle ───────────────────────────────────────────────── */

export interface PublicReview {
  id: string;
  rating: number;
  body: string;
  direction: string;
  author: PartyRef;
  /** The reviewer's photos of what arrived; empty when none. */
  photoUrls?: string[];
  createdAt: string;
  /** What it was written about. Null only where the order has since gone. */
  item: {
    orderId: string; listingId: string; name: string; totalMinor: number; currency: string;
    /** The item's photo, for the small card beside the review. */
    photoUrl?: string | null;
  } | null;
  /** This viewer wrote it. */
  mine?: boolean;
  moderation?: ModerationMark;
}

/** What a person still owes a review on, and which deliveries they have yet to confirm arrived. */
export interface PendingReviews {
  /** `link` is set for a parcel with a forwarder, whose page is not an order's. */
  pending: { orderId: string; itemName: string; photoUrl: string | null; side: 'buyer' | 'seller'; completedAt: string; link?: string; parcel?: { kind: 'forwarder' | 'artist'; ownerId: string; id: string } }[];
  /** Delivered and waiting on the buyer's word: received, not yet, or a dispute. */
  toConfirm: {
    orderId: string;
    itemName: string;
    photoUrl?: string | null;
    held?: boolean;
    holdMinor?: number;
    currency?: string;
    closesAt?: string | null;
    canNotReceive?: boolean;
    notReceivedCount?: number;
    /** A parcel: answered on its own page, with the parcel's own actions. */
    parcel?: { kind: 'forwarder' | 'artist'; ownerId: string; id: string };
    link?: string;
    /** The forwarder marked it delivered and is waiting on this answer. */
    storeSaysDelivered?: boolean;
  }[];
  /** How many days after an order completes the app keeps asking. */
  days: number;
}

/** An opinion left on somebody's page, which nothing had to be bought to write. */
export interface PageReview {
  id: string;
  rating: number;
  body: string;
  authorName: string;
  authorHandle: string | null;
  /** Photos left with it; empty when none. */
  photoUrls?: string[];
  createdAt: string;
  mine: boolean;
  moderation?: ModerationMark;
}

export interface PageReviews {
  reviews: PageReview[];
  average: number | null;
  count: number;
  /** This viewer's own rating, if they have left one. */
  yours: number | null;
  /** They run or work for this shop, so they cannot rate it. */
  ownShop?: boolean;
}

/** One side's record, counted from rows rather than stored. */
export interface CreditSide {
  praised: number;
  rated: number;
  goodRate: number | null;
  disputes: number;
  completed: number;
}

export interface Credit {
  memberSince: string;
  /** A shop's record is shares, never counts: buyers are not told how much a shop has sold. */
  asSeller: { goodRate: number | null; deliveredRate: number | null; reviewed?: number; disputes: number; disputesWon?: number };
  asBuyer: CreditSide & { bought: number; disputesWon?: number };
  seller: RatingSummary;
  buyer: RatingSummary;
  /** Opinions on the page, never mixed into the two above. */
  page: RatingSummary;
  verification: Record<string, string>;
  tier: string | null;
}

/** A cart item's total when Buy was pressed, and now. */
export interface PriceChange {
  fromMinor: number;
  toMinor: number;
}

export interface Checkout {
  /** What is owed for everything on this order now: the goods, less what offers took off, plus shipping unless it is paid later. */
  itemMinor: number;
  /** The seller's price for the goods alone. Shipping and offers are shown beside it, never inside it. */
  goodsMinor?: number;
  shippingMinor?: number;
  /** Shipping is not in the total: it is asked for once the shop can send the item. */
  shippingLater?: boolean;
  offerDiscountMinor?: number;
  appliedOffers?: AppliedOffer[];
  /** The offers this order is under, with their terms. */
  offerRules?: ListingOffer[];
  /** What paying everything now, rather than an advance, would save: the shop's pay-in-full offer. */
  prepaySavingMinor?: number;
  /** Why this cannot be bought right now - sold out, too few left, withdrawn - or null. */
  unavailable?: string | null;
  /** Set when the price moved since Buy was pressed; the checkout is already at the new one. */
  priceChange?: PriceChange | null;
  /**
   * Credit this seller kept for the buyer from an earlier order. It is spent
   * on this one the moment it is placed, so what is due now is less by it.
   */
  creditMinor?: number;
  /** Null when the seller takes no advance on this item. */
  advanceMinor: number | null;
  advancePercent: number | null;
  /** The flat advance per item, when the shop asks one instead of a percentage. */
  advanceFlatMinor?: number | null;
  currency: string;
  seller: PartyRef;
  /**
   * Where to send the money on a direct sale. Only sent once the item is set
   * aside for this buyer (`holdForPayment`); null before that, or when the seller has set none.
   */
  sellerPayment: SellerPaymentDetails | null;
  /** Whether the seller has said where to send the money, so paying them directly can be offered. */
  directReady?: boolean;
  /** When the item set aside for this buyer stops being theirs, while it is. */
  holdUntil?: string | null;
  /** Somebody else is paying for it right now: when their hold ends, if they do not pay. */
  heldUntil?: string | null;
  /** Set on a private deal: when the shop last edited it, and whether that was after this checkout opened. */
  deal?: { editedAt: string | null; edited: boolean } | null;
  /** Accepted off a pre-order's waitlist: the deadline to pay for the spots held for them. */
  acceptedPayBy?: string | null;
  /** When that time to pay began. */
  acceptedPayFrom?: string | null;
  /** Buyer Protection: Figmark holds the payment until the buyer has the item, for this fee. */
  protectionFeeMinor: number;
  /** False when no community manager can be assigned to it right now. */
  protectionAvailable: boolean;
  /** The shop takes protected payments only for now. */
  directPaused?: boolean;
  /** Loyalty rewards this order brings. One with `fits: false` clashes with an offer here, and the buyer picks. */
  loyalty?: { rewards: CheckoutReward[]; pickedReward: boolean } | null;
  /** Loyalty money off this order, already taken off `itemMinor`. */
  loyaltyOffMinor?: number;
  loyaltyApplied?: LoyaltyApplied[];
}

export interface CheckoutReward {
  cardId: string;
  cardName: string;
  stamp: number;
  reward: LoyaltyReward;
  fits: boolean;
  clashWith: string[];
  clashMinor: number;
  tookOverOffer: boolean;
  /** Money off this order for a money-off reward: now when it fits, or if picked over the offer. */
  offMinor: number;
}

/** What cancelling a pre-order booking frees, and what the seller can do with it. */
export interface FreedSpots {
  /** Spots the booking held; 0 when it is not a pre-order booking. */
  spots: number;
  /** People on the waitlist, not yet accepted. */
  waiting: number;
  /** How many of the freed spots the people next in line fit into. */
  offerable: number;
  /** Whether new buyers could book the freed spots. */
  canOpen: boolean;
}

/** Where a cancelled booking's spots go: offered to the waitlist, or left for new buyers. */
export type SpotChoice = { to: 'waitlist'; payDays: number } | { to: 'open' };

/** One order waiting on the seller to say whether the money arrived. */
export interface SaleRow {
  id: string;
  /** The listing it was bought from, to see it as it was listed. */
  listingId: string;
  itemName: string;
  /** Bought from a private deal made in a chat. */
  privateDeal?: boolean;
  quantity: number;
  totalMinor: number;
  currency: string;
  buyer: PartyRef;
  /** The buyer's account, to open their customer card. */
  buyerId?: string;
  /** Where the parcel goes, once the order is placed. */
  shipTo?: OrderShipTo | null;
  paymentStatus: string;
  status: string;
  claim: PaymentClaim | null;
  /** Earlier payments on this order the seller said never arrived. */
  claimsDenied?: number;
  /** Nothing paid on it yet: a denial decides whether the item stays reserved. */
  firstMoney?: boolean;
  createdAt: string;
  /* Everything the order card shows, so one screen answers "where is this and
     what does it need" without opening anything. */
  holdState: string;
  inHand: boolean;
  /** The courier and AWB it went out with, once the seller gave them. */
  shipment: OrderShipment | null;
  /** The box it was packed in with this customer's other orders, or null. */
  parcelId?: string | null;
  /** Closed by the seller while still owed money, and why. */
  closure: { reason: string; owedMinor: number } | null;
  /** Closed by the community manager on its dispute. */
  managerClosure?: { round: number; byName: string } | null;
  /** A cancelled order's money kept as the buyer's credit. */
  keptCreditMinor: number;
  /** When the seller ticked it dispatched. */
  dispatchedAt: string | null;
  awaitingLot: boolean;
  lotId: string | null;
  lotName: string | null;
  lotNumber: string | null;
  lotStep: string | null;
  /** Bought on a pre-order: grouped with the rest of that pre-order on the Orders list. */
  preOrder?: boolean;
  /**
   * The lot's own next move, the same one its Tracking section offers: `to` is
   * the step index, `unchecked` how many of its items the move would carry past
   * the warehouse check-in unticked. Null when not in a lot, or the lot has
   * gone as far as a lot goes.
   */
  lotNext: { to: number; label: string; unchecked: number } | null;
  /** The route's buttons and the lot's moves, one after another, while it rides in a lot. */
  serial: SerialButton[] | null;
  /** The press behind each pressed button: orders sharing one were pressed together, and are undone together. */
  pressTags?: Record<string, { id: string; until: string | null }>;
  /** The buyer's latest "Not received yet", while it still has not reached them. */
  notReceived?: { at: string; daysSinceDispatch: number } | null;
  /** Where it is on its lot's route, counted over every step: index and total. */
  routeStep: { at: number; of: number } | null;
  /** When the seller said this customer's parcel can ship. */
  readyAt: string | null;
  /** Reached the destination: it can be marked Ready to dispatch. */
  arrived: boolean;
  /** Its lot's crew: the ready gate, and who is tagged to see photos. Null outside a lot. */
  lotCrew: { readyGate: boolean; supplier: boolean; handler: boolean; handlerName: string | null } | null;
  /** The grade it was sold as: MISB, MIB, BIB or LOOSE. */
  condition: string;
  /** Photos of the piece on its way. */
  photos: OrderPhoto[];
  /** When the seller ticked it received at the China warehouse. */
  chinaReceivedAt: string | null;
  /** When the seller ticked it delivered, on the lot's own item list. */
  deliveredAt: string | null;
  /** The buyer said it arrived, or the window to say so closed. Completed needs this. */
  buyerSettled?: boolean;
  receivedAt?: string | null;
  /** The route its Quick Fill template set up for the lot that will carry it. */
  lotRouteId: string | null;
  /** The seller's next press on this order, in its route's words - null when there is none to make yet. */
  next: CardButton | null;
  /** The furthest press made, for undoing it from the card. */
  done: CardButton | null;
  /** Nothing to press because its lot has to move it first. */
  waitingOnLot: boolean;
  accepted: boolean;
  cancelReason: string | null;
  reversal: Order['reversal'];
  /** Placed with nothing paid or claimed (left from before checkout asked for payment): the seller may decline it. */
  canReject: boolean;
  canCancel: boolean;
  photoUrl: string | null;
  /** The things it carries - pieces, a set's contents, or the item itself - each placed in that photo. */
  lines?: OrderLine[];
  paidMinor: number;
  outstandingMinor: number;
  creditMinor: number;
  /** Shipping still to be charged, once this can be sent. */
  shippingToComeMinor?: number;
  /** What is due, when only shipping is left to pay. */
  shippingOwedMinor?: number;
}

/** One buyer's extra payment, with the orders of theirs it could still go towards. */
export interface ShopCredit {
  orderId: string;
  itemName: string;
  currency: string;
  buyer: PartyRef;
  creditId: string;
  createdAt: string;
  origin: RefundOrigin;
  reason: string | null;
  amountMinor: number;
  refundedMinor: number;
  leftMinor: number;
  status: CreditRecord['status'];
  pendingRefund: { amountMinor: number; reference: string | null; screenshotUrl?: string | null; sentAt: string } | null;
  /** Money an offer made owed back: the store credit offered instead, and what the buyer chose. */
  storeCreditOfferMinor: number | null;
  chosen: 'refund' | 'store_credit' | null;
  refundDenials: number;
  disputable: DisputeSubject[];
  /** Where the buyer's money goes back to, if they have said. */
  buyerDetails: BuyerReversalDetails | null;
  /** The seller asked them to add or check those details; open until they do. */
  detailsCheck: Order['detailsCheck'];
  applications: { orderId: string; itemName: string; amountMinor: number; at: string }[];
  targets: { orderId: string; itemName: string; outstandingMinor: number }[];
}

/** Everything a shop's payments screen has to answer, in three piles. */
/** One refund sent, or one amount moved onto another order instead. */
export interface RefundHistoryEntry {
  id: string;
  kind: 'refund' | 'moved';
  orderId: string;
  itemName: string;
  currency: string;
  buyer: PartyRef;
  origin: RefundOrigin;
  reason: string | null;
  amountMinor: number;
  at: string;
  reference: string | null;
  screenshotUrl: string | null;
  status: RefundLogEntry['status'];
  answeredAt: string | null;
  movedTo: string | null;
  /** Settled as store credit instead of money: what was credited. */
  storeCreditMinor: number | null;
}

/** An order a fresh refund could be started on, and how much of it could go back. */
export interface RefundableOrder {
  orderId: string;
  itemName: string;
  currency: string;
  createdAt: string;
  buyer: PartyRef;
  buyerDetails: BuyerReversalDetails | null;
  detailsCheck: Order['detailsCheck'];
  refundableMinor: number;
}

/** A buyer's own view of one refund owed to them. */
export interface MyRefund {
  orderId: string;
  itemName: string;
  currency: string;
  sellerName: string;
  sellerId: string;
  creditId: string;
  origin: RefundOrigin;
  reason: string | null;
  createdAt: string;
  amountMinor: number;
  refundedMinor: number;
  leftMinor: number;
  status: ShopCredit['status'];
  pendingRefund: ShopCredit['pendingRefund'];
  storeCreditOfferMinor: number | null;
  chosen: ShopCredit['chosen'];
  log: RefundLogEntry[];
  applications: ShopCredit['applications'];
}

/** One dispute, as either side's list shows it. */
export interface DisputeRow {
  id: string;
  /** Null on a dispute about a review, comment, post or person. */
  orderId: string | null;
  itemName: string;
  currency: string;
  counterpartyName: string;
  topic: DisputeTopic;
  label: string;
  amountMinor: number | null;
  reason: string;
  raisedAt: string;
  raisedByMe: boolean;
  raisedBySide: DisputeSide;
  status: DisputeStatus;
  round: number | null;
  managerName: string | null;
  result: Dispute['result'] | null;
}

export interface MyDisputesResponse {
  asBuyer: DisputeRow[];
  asStore: DisputeRow[];
  /** Disputes about reviews, comments, posts and people. */
  community: DisputeRow[];
  orders: {
    id: string; itemName: string; side: 'buyer' | 'seller'; counterpartyName: string; counterpartyId: string;
    /** Bought with protection and Figmark is still holding the payment: raising is free, and its manager hears it. */
    protectedNow: boolean;
    createdAt: string;
  }[];
}

/** A community manager someone could pick to hear a dispute. */
export interface CommunityTeamMember {
  id: string;
  /** Their own handle and their shop's. */
  handles: string[];
  since: string;
}

export interface ManagerOption {
  id: string;
  name: string;
  since: string;
  openCases: number;
}

/** What a dispute is about, as the raise popup names it. */
export interface DisputeTarget {
  type: 'order' | 'review' | 'store_review' | 'comment' | 'post_comment' | 'post' | 'forum_post' | 'user' | 'parcel';
  id: string;
  parentId?: string;
  /** Who it would be against, so the picker can leave them out. */
  againstId?: string;
  /** How the popup describes it: "Kaiju Imports' review", "Dragon Knight statue". */
  label: string;
}

export interface CommunityCase {
  id: string;
  reason: string;
  status: DisputeStatus;
  about: string;
  protected: boolean;
  raiser: string;
  respondent: string;
  round: number;
  myRounds: number[];
  waitingOnMe: boolean;
  decideBy: string | null;
  overdue: boolean;
  result: Dispute['result'] | null;
  /** Agreed by all, waiting for this manager to release the held payment. */
  releaseDue: boolean;
  updatedAt: string;
}

/** A paid appeal against a pause or warning, assigned to this manager. */
export interface CommunityAppeal {
  userId: string;
  name: string;
  text: string;
  attachments: { url: string; caption: string }[];
  at: string;
  decideBy: string | null;
  overdue: boolean;
  paused: { buy: boolean; sell: boolean; reason: string | null };
  warnings: { label: string; count: number; limit: number }[];
  appealNumber: number;
}

export interface CommunityDesk {
  appeals?: CommunityAppeal[];
  manager: { id: string; name: string; available: boolean; since: string };
  openCases: number;
  cases: CommunityCase[];
  stats: { decided: number; overturned: number; averageHoursToDecide: number | null };
  earnings: {
    totalMinor: number;
    payments: { id: string; kind: FeePayment['kind']; amountMinor: number; shareMinor: number; reference: string; paidAt: string; currency: string }[];
  };
}

export interface CommunityNotice {
  id: string;
  disputeId: string;
  targetUserId: string;
  targetName: string;
  message: string;
  forumId: string | null;
  managerName: string;
  createdAt: string;
  until: string;
}

export interface CommunityStanding {
  alert: { message: string; until: string; disputeId: string } | null;
  flags: { disputeId: string; message: string; at: string }[];
  disputes: { won: number; lost: number; settled: number };
}

export interface SalesResponse {
  credits: ShopCredit[];
  refundHistory: RefundHistoryEntry[];
  refundable: RefundableOrder[];
  waiting: SaleRow[];
  placed: SaleRow[];
  /** Every purchase, newest first: the shop's whole book, cancelled and rejected ones included. */
  orders: SaleRow[];
  /** Finished orders older than the window, left out until asked for with `history: 'all'`. */
  olderCount?: number;
  /** An answer for a few orders only: its rows replace their own, and nothing else changed. */
  partial?: boolean;
}

/**
 * A partial sales answer laid over the book already on screen.
 *
 * Its rows replace their own where they are and join the top where they are
 * new; an order asked for and not returned has gone. Each answer pile
 * (`waiting`, `placed`) keeps its place for orders still in it. The money
 * lists are left as they were: a partial answer only covers a press.
 */
export function mergeSales(current: SalesResponse, update: SalesResponse, asked: readonly string[]): SalesResponse {
  const fresh = new Map(update.orders.map((row) => [row.id, row]));
  const gone = new Set(asked.filter((id) => !fresh.has(id)));
  const touched = new Set([...fresh.keys(), ...gone]);
  const pile = (rows: SaleRow[], next: SaleRow[]) => {
    const still = new Map(next.map((row) => [row.id, row]));
    const kept = rows.filter((row) => !touched.has(row.id) || still.has(row.id)).map((row) => still.get(row.id) ?? row);
    return [...kept, ...next.filter((row) => !rows.some((existing) => existing.id === row.id))];
  };
  const known = new Set(current.orders.map((row) => row.id));
  return {
    ...current,
    waiting: pile(current.waiting, update.waiting),
    placed: pile(current.placed, update.placed),
    orders: [
      ...update.orders.filter((row) => !known.has(row.id)),
      ...current.orders.filter((row) => !gone.has(row.id)).map((row) => fresh.get(row.id) ?? row),
    ],
  };
}

/* ── Power selling ─────────────────────────────────────────────────────── */

/** One item in a scheduled run, and what has happened to it. */
export interface PowerSaleItemView {
  id: string;
  title: string;
  priceMinor: number;
  listPriceMinor: number;
  quantity: number;
  allowMultiple: boolean;
  postedAt: string | null;
  windowEndsAt: string | null;
  liftedAt: string | null;
  listingId: string | null;
  /** Minutes of members' price left, computed server-side. */
  windowLeft: number;
}

export interface PowerSaleView {
  id: string;
  name: string;
  status: 'draft' | 'scheduled' | 'running' | 'done' | 'cancelled';
  openingBody: string;
  openingAt: string;
  leadMinutes: number;
  everyMinutes: number;
  windowMinutes: number;
  closingBody: string;
  openedAt: string | null;
  closedAt: string | null;
  /** Where each item is announced once it goes public. */
  afterWindow: { channel: boolean; feed: boolean };
  /** When the last item hands over and the whole run is public. */
  finishesAt: string | null;
  posted: number;
  total: number;
  items: PowerSaleItemView[];
  createdAt: string;
}

/** A run as the builder submits it. */
export interface PowerSaleDraft {
  storeId?: string;
  name: string;
  openingBody: string;
  openingAt: string | null;
  leadMinutes: number;
  everyMinutes: number;
  windowMinutes: number;
  closingBody: string;
  items: {
    title: string;
    description: string;
    category: string;
    condition: string;
    /** The category's own answers, as the sell form asks them. */
    attributes?: Record<string, string>;
    priceMinor: number;
    listPriceMinor: number;
    shippingMinor?: number | null;
    shippingBands?: number[] | null;
    offers?: ListingOffer[];
    quantity: number;
    allowMultiple: boolean;
    costSheet?: { templateId: string | null; templateName: string | null; steps: CostStep[] } | null;
    photos?: { blobName: string; url: string; isPrimary: boolean }[];
    tags?: string[];
    sourcing?: Sourcing;
    quantityMode?: 'fixed' | 'multiple';
    expiresAt?: string | null;
    advancePercent?: number | null;
    advanceFlatMinor?: number | null;
    deliveryEta?: { minDays: number; maxDays: number } | null;
    lotId?: string | null;
    limitedDays?: number | null;
  }[];
  /** Where each item is announced once its members' window closes. */
  afterWindow?: { channel: boolean; feed: boolean };
}

export interface DisputeView {
  dispute: Dispute;
  /** Null on a dispute about a review, comment, post or person. */
  order: Order | null;
  side: OrderSide | null;
  role: 'raiser' | 'respondent' | 'manager' | 'past_manager';
  actions: CommunityAction[];
  /** The manager on the current round is past their deadline. */
  overdue: boolean;
  /** When the current round moves to another manager by itself. */
  reassignAt: string | null;
  standing: { favour: DisputeDecision['favour']; finalRound: number; decision: DisputeDecision } | null;
  escalation: { open: boolean; nextRound: number | null; feeMinor: number | null; by: string | null };
  holdsMoney: boolean;
  heldMinor: number | null;
  /** What was bought, paid and given back. Null when the dispute is not about an order. */
  purchase: DisputePurchase | null;
  currency: string;
  parties: {
    /** `shop` when they are in it as the shop; `handle` opens their page. */
    raiser: { id: string; name: string; shop?: boolean; handle?: string | null };
    respondent: { id: string; name: string; shop?: boolean; handle?: string | null };
    buyer?: PartyRef;
    seller?: PartyRef;
  };
}

export interface OrderState {
  /** What cancelling this order would cost the rest of the buyer's basket in lost offers. */
  offerImpact?: { extraMinor: number; lost: string[] } | null;
  order: Order;
  side: OrderSide | null;
  /** The other party, named from this viewer's side of the order. */
  counterparty: PartyRef;
  actions: OrderAction[];
  /** Rejections of a payment this viewer made, that they could dispute. */
  disputable: DisputeSubject[];
  /** True while no payment provider is wired; the hold is recorded, not taken. */
  simulatedPayment: boolean;
  myReview: Review | null;
  /** Null while it is still hidden — which is the point of writing yours. */
  theirReview: Review | null;
  theirReviewPending: boolean;
  dispute: Dispute | null;
  /** Seller-side only: whether the buyer has somewhere for a reversal to go. */
  buyerHasReversalDetails: boolean | null;
  /** Seller side, while a reversal is pending: where the buyer wants the money sent. */
  buyerReversalDetails?: BuyerReversalDetails | null;
  /** The protection window operators have set today, in days. */
  autoReleaseDays: number;
  /** Buyer-side: already on one of their collection shelves. */
  inCollection: boolean;
  /** Seller side, in a lot: the same customer's other live orders there - one box with this one. */
  lotmates?: Order[];
  /** When it closes on its own while waiting on the buyer's word - null when nothing is counting down. */
  closesAt?: string | null;
}

/** Out of 100, or null when nobody has rated that side of them yet. */
export interface RatingSummary {
  average: number | null;
  count: number;
}

/** A forwarder's or artist's rating of a customer they served. */
export interface StoreRatingOfPerson {
  id: string;
  kind: StoreKind;
  storeName: string;
  storeSlug: string;
  rating: number;
  body: string;
  createdAt: string;
  /** The request's reference. */
  about: string;
}

export interface ReviewsAbout {
  reviews: PublicReview[];
  /** Ratings from forwarders and artists who served this person. */
  fromStores?: StoreRatingOfPerson[];
  /** Split, because being a good seller and a good buyer are different claims. */
  asSeller: RatingSummary;
  asBuyer: RatingSummary;
  count: number;
  pending: number;
}

export interface NewListing {
  /** Sold piece by piece from the lead photo: each with its title, price and place in the photo. */
  pieces?: { id?: string; title: string; priceMinor: number; boxes: PhotoBox[] }[] | null;
  /** A set sold all together: each thing in the lead photo; the price is shared out among them. */
  setItems?: { title: string; boxes: PhotoBox[] }[] | null;
  /** Every place the photo readers found a thing in the lead photo. */
  seen?: PhotoBox[] | null;
  /** What one unit cost (Pro), step by step. */
  costSheet?: { templateId: string | null; templateName: string | null; steps: CostStep[] } | null;
  /** A private deal for this one buyer: never in the catalog, channels or feed. */
  privateFor?: string | null;
  /** The shop's own item a private deal was made from. */
  dealFromId?: string | null;
  /** Listed because a stock poll asked for it: its voters get first dibs. */
  fromPoll?: { channelId: string; postId: string; optionId?: string | null } | null;
  title: string;
  description: string;
  category: string;
  condition: string;
  /** What this category asks: kind, condition in its own words, original or copy, size. */
  attributes?: Record<string, string>;
  priceMinor: number;
  quantityAvailable: number;
  quantityMode?: 'fixed' | 'multiple';
  expiresAt?: string | null;
  advancePercent?: number | null;
  /** A flat advance per item, in paise, in place of the percentage. */
  advanceFlatMinor?: number | null;
  /** Commission per unit sold, in paise; null turns it off. */
  affiliateMinor?: number | null;
  /** What a buyer through a link saves per unit, in paise; null turns it off. */
  affiliateOffMinor?: number | null;
  /** Days from order to delivery. Required on a new listing. */
  deliveryEta?: { minDays: number; maxDays: number } | null;
  preOrder: { fillThreshold: number; cutoffAt: string; whenShort?: PreOrderShortRule; whenFull?: PreOrderFullRule; releaseAt?: string | null; released?: boolean; waitlistPayHours?: number; slipRefund?: boolean } | null;
  /** Omitted when the item goes into a lot, which settles it. */
  sourcing?: Sourcing;
  /** The seller's own lot to file this into, chosen while listing. */
  lotId?: string | null;
  /** The store to list into; absent means your own. */
  storeId?: string;
  /** Sold as one assorted lot rather than as a single named item. */
  bundle?: boolean;
  /** Tell the shop's followers, in its own channel. */
  shareToChannel?: boolean;
  /** Tell everyone, in the feed. Implies the channel — it is the same post. */
  shareToFeed?: boolean;
  tags: string[];
  /** In the order the manager arranged them; the first leads unless told otherwise. */
  photos?: { blobName: string; url: string; isPrimary: boolean }[];
  /** The before-lot ladder a Quick Fill template gave it. */
  preLotSteps?: { name: string; description?: string }[];
  preLotName?: string;
  /** The route template a lot made from this item should travel. */
  lotRouteId?: string | null;
}

/** Everything about a lot that can be set when opening it, and corrected later. */
export interface LotDetails {
  name: string;
  description?: string;
  origin?: string;
  originCountry?: string;
  destinationCountry?: string;
  estimatedDispatchAt?: string | null;
  supplierName?: string;
  /** Their account here, by handle. Empty clears the tag and keeps the name. */
  supplierHandle?: string;
  supplierContact?: string;
  supplierReference?: string;
  /** The run's shared costs, in paise, and how they are split across its items. */
  costs?: Partial<Record<LotCostKey, number>> & { splitBy?: LotSplit };
}

/* ── Social ────────────────────────────────────────────────────────────── */

export interface PostCard {
  post: Post;
  listing: {
    id: string; title: string; priceMinor: number; currency: string; condition: string; photoUrl?: string | null;
    /** Whether it can still be bought; absent on older answers. */
    buyable?: boolean;
    /** How many are left, when few enough to say. */
    left?: number | null;
    /** A group pre-order's fill. */
    fill?: { joined: number; total: number; cutoffAt: string } | null;
  } | null;
  /** Where the author's name goes. Resolved on read, not frozen into the post. */
  author: PartyRef;
  /** Reactions, comments, shares and the poll, as this viewer sees them. */
  social: PostSocial;
  /** Whether the viewer follows the channel it was posted in. */
  following: boolean;
  /** Who the Follow beside the name follows, and whether the viewer already does. */
  follow?: { key: string; following: boolean; service?: { kind: StoreKind; ownerId: string } } | null;
  /** What a repost passes on. Null when the original has been taken down. */
  original?: PostCard | null;
  /** The forum it was said in, when read anywhere but that forum. */
  forum?: { id: string; name: string } | null;
  /** Other forums the same post went to. */
  alsoIn?: { id: string; name: string }[];
  /** Said by a shop in its own name, so it has a channel to open. */
  shop?: boolean;
  /** Why the home feed shows it: trending anywhere, or new and rising past its followers. */
  badges?: PostBoost[];
  /** Saved by this viewer to read again. */
  saved?: boolean;
  /** People the viewer follows who took part: up to three names, and how many in all. */
  followedActed?: { count: number; names: string[] } | null;
  /** Discover only: the one line that says why this is in front of this reader. */
  why?: DiscoverWhy | null;
}

export type PostBoost = 'trending' | 'rising' | 'result';

/** One answer as the composer sends it: words, and on a photo poll its picture and item. */
export interface NewPollOption {
  label: string;
  photoUrl?: string | null;
  listingId?: string | null;
}

/** Everything a post can be made with. The server decides which combinations make sense. */
export interface NewPost {
  body: string; forumId?: string; listingId?: string; storeId?: string;
  channelId?: string; announcement?: boolean;
  /** Say it as the person, even in a channel they could speak in as the shop. */
  asMe?: boolean;
  /** The photo is a share card Figmark drew, so it carries no Product DNA. */
  card?: boolean;
  photoUrls?: string[];
  poll?: {
    options: (string | NewPollOption)[]; closesInHours?: number; style?: PollStyle;
    stock?: boolean; reward?: { amountMinor: number; maxVoters: number; terms?: string | null } | null;
  } | null;
  vibe?: Vibe | null;
  replyToId?: string; toWall?: boolean; alsoForumIds?: string[];
  flex?: { hotspots: PostHotspot[] } | null;
  debate?: { listingIds?: [string | null, string | null]; prize?: { amountMinor: number; judge: 'store' | 'likes'; terms?: string | null } | null } | null;
  guess?: {
    answerMinor: number; revealInHours: number; listingId?: string | null;
    prize?: { amountMinor: number; judge: 'closest' | 'store'; winners: number; terms?: string | null } | null;
  } | null;
  contest?: {
    title: string; rules: string; entriesHours: number; votingHours: number; judging: ContestJudging;
    prizes: { amountMinor: number; note: string }[]; host?: 'store' | 'figmark'; terms?: string | null;
  } | null;
  /** Blurred until tapped. */
  blur?: PostBlur | null;
  /** Two photos, before and after. */
  compare?: { kind: CompareKind; labels?: [string, string] } | null;
  /** A question whose comments are its answers. */
  question?: boolean;
  /** How many days prize credit won here lasts; absent for never. */
  creditDays?: number;
  /** Spread the word: store credit for each new buyer somebody brings, for a set time. */
  referral?: {
    rewardMinor: number; maxPerPerson: number; topPrizeMinor?: number; timing: ReferralTiming; hours?: number;
    target: { kind: 'shop' } | { kind: 'drop'; saleId: string } | { kind: 'listing'; listingId: string };
    terms?: string | null;
    welcomeMinor?: number;
    milestones?: { at: number; creditMinor: number; perk: string }[];
  } | null;
}

/** The Spread the word a shop is running or about to, as its page and items show it. */
export interface ShopDrive {
  channelId: string;
  postId: string;
  body: string;
  referral: ReferralView;
}

/** What Discover is made of, each list already ranked. The rails come on the first page only. */
export interface DiscoverResponse {
  /** Open to take part in and not yet joined: polls, guesses, competitions. First page only. */
  live?: PostCard[];
  /** Competitions running or just finished. First page only. */
  contests?: PostCard[];
  /** Spread the word drives running or about to: the "Earn store credit" row. First page only. */
  spreads?: PostCard[];
  debates: PostCard[];
  threads: PostCard[];
  flexes: PostCard[];
  rising?: PostCard[];
  topics?: TopicChip[];
  wants?: WantRow[];
  spotted?: SpottedItem[];
  /** Items worth a look, ranked over the whole catalogue, each saying why. First page only. */
  finds?: { listing: FeedListing; why: FindWhy }[];
  /** The categories this reader saves from, most first: what Discover leans towards. */
  leaning?: string[];
  /**
   * The endless stream: every public post worth a look in one order made for
   * this reader, each saying why. The first page rides with the lists above;
   * the rest are read with `discoverMore`.
   */
  stream?: PostCard[];
  /** Pass to `discoverMore` for the next page of the stream, or null at the end. */
  nextCursor?: string | null;
  lap?: number;
  /** The page after this one of the lists above, or null at the end. */
  next?: number | null;
}

/** One further page of the stream, and nothing else. */
/** The kinds of post the Social tab can be cut to. */
export type FollowingKind = 'photos' | 'polls' | 'sale' | 'flexes';

export interface DiscoverStreamPage {
  stream: PostCard[];
  nextCursor: string | null;
  /**
   * 0 while there is something new; 1, 2... once everything new has been shown
   * and the stream is going round again with older posts that did well. A post
   * can come back in a later lap, so the app keys cards by lap as well.
   */
  lap?: number;
}

/** One post read in full, with everything said under it. */
export interface PostDetail {
  card: PostCard;
  comments: CommentThread[];
}

export interface ChannelRow {
  sellerId: string;
  /** Set on a freight forwarder's or artist's channel, which opens on its store page. */
  href?: string;
  service?: 'forwarder' | 'artist';
  name: string;
  handle: string | null;
  photoUrl: string | null;
  tier: string | null;
  /** Pro, the subscription: the badge beside the name. */
  pro?: boolean;
  /** Whether you may speak for this shop. Yours sorts to the top. */
  mine: boolean;
  lastPost: string | null;
  lastPostAt: string | null;
  lastPostKind: string | null;
  lastPostBy?: string | null;
  bio?: string;
  followerCount?: number;
  following?: boolean;
  /** Whether it has something pinned for newcomers. */
  pinned?: boolean;
  /** When its newest messages from other people arrived, for counting what is new. */
  recent?: string[];
}

export interface ChannelThread {
  /** A shop's channel you do not follow: only the door is shown. */
  locked?: boolean;
  channel: {
    id: string;
    kind: 'seller' | 'forum';
    name: string;
    description: string;
    handle?: string | null;
    photoUrl?: string | null;
    tier?: string | null;
    pro?: boolean;
    followerCount?: number;
    following?: boolean;
    /** Whether you may post as this shop rather than as a customer. */
    mine: boolean;
    postCount?: number;
    /** Forums: how many are in it, and whether you are. */
    memberCount?: number;
    member?: boolean;
    /** Forums: what you are in it - its founder (admin), a moderator, a member. */
    role?: ForumRole | null;
    rules?: string;
    banned?: boolean;
  };
  /** The shop's own items, for putting one in front of followers. Empty unless it is yours. */
  shareable: { id: string; title: string; priceMinor: number; currency: string; condition?: string; photoUrl?: string | null }[];
  posts: PostCard[];
  /** Pinned posts from before the page in `posts`. */
  pinned?: PostCard[];
  /** Where the page before `posts` starts, or null when `posts` is the whole room. */
  older?: string | null;
  /** Sent back as `since` on a refresh, which is answered in a line if nothing in the room changed. */
  stamp?: string;
}

/** One page further back in a channel or forum. */
export type RoomPage = Pick<ChannelThread, 'posts' | 'older'>;

/** Which voice a social call speaks in: a shop's id, or nothing for the person. */
function voice(as?: string | null): string {
  return as ? `?as=${encodeURIComponent(as)}` : '';
}

/** One of a shop's items, offered for putting in a post. */
export interface ShareableListing {
  id: string;
  title: string;
  priceMinor: number;
  currency: string;
  condition: string;
  photoUrl: string | null;
}

/** Where one post lives on the API. */
function postPath(channelId: string, id: string): string {
  return `/social/posts/${encodeURIComponent(channelId)}/${encodeURIComponent(id)}`;
}

/* ── Wanted ────────────────────────────────────────────────────────────── */

export interface WantCard {
  id: string;
  buyerId: string;
  buyer: PartyRef;
  title: string;
  details: string;
  category: string;
  budgetMinor: number | null;
  currency: string;
  /** What they are in search of, if they had a photo. */
  photoUrls: string[];
  condition: string | null;
  status: 'open' | 'closed';
  offerCount: number;
  /** How many people are hunting for the same thing. */
  seekerCount: number;
  /** Whether you are one of them, so the button under the card knows. */
  joined: boolean;
  createdAt: string;
  expiresAt: string;
  closedAt: string | null;
  /** Items already listed that look like what is being hunted. */
  matchCount?: number;
}

/** An item already on Figmark that looks like what a hunt is after. */
export interface WantMatch {
  id: string;
  title: string;
  priceMinor: number;
  currency: string;
  condition: string;
  sellerId: string;
  photoUrl: string | null;
}

export interface WantOfferRow {
  id: string;
  seller: PartyRef;
  /** A collector answering, or a shop. */
  voice: 'person' | 'shop';
  message: string;
  priceMinor: number | null;
  createdAt: string;
  listing: { id: string; title: string; priceMinor: number; currency: string; condition: string } | null;
}

export interface AppNotification {
  id: string;
  kind: string;
  category: NotificationCategory;
  title: string;
  body: string;
  /** Where tapping it goes. */
  link: string;
  read: boolean;
  /** How many events this row stands for: "Sana sent you 3 messages" is 3. */
  count: number;
  /** What a run of events is about: the bell shows one line per group. */
  group?: string | null;
  /** Which of your identities it is for - profile, shop, forwarder or artist. Null for operators' notices. */
  identity?: ReviewKind | null;
  createdAt: string;
}

export interface NotificationPage {
  notifications: AppNotification[];
  unread: number;
  unreadByCategory: Partial<Record<NotificationCategory, number>>;
  /** Where the next page starts; null at the end. */
  nextBefore: string | null;
  /** On a first page: sent back as `since`, the next poll is answered in a line if nothing changed. */
  version?: string;
}

/** What a poll with `since` hears when nothing has been written since. */
export interface NotificationsUnchanged {
  unchanged: true;
  version: string;
}

export interface WantDetail {
  want: WantCard;
  mine: boolean;
  /** Whether you have put your name to it. */
  joined: boolean;
  seekerCount: number;
  /** Your own answer, if you have already made one. */
  yours: { id: string; message: string; priceMinor: number | null; listingId: string | null } | null;
  /** Your answers by the voice you gave them in. */
  yoursBy: Partial<Record<'person' | 'shop', { id: string; message: string; priceMinor: number | null; listingId: string | null }>>;
  offers: WantOfferRow[];
  /** What is already listed that looks like it. */
  matches?: WantMatch[];
}

export type ForumRole = 'admin' | 'moderator' | 'member';

/** A forum as a list shows it. */
export interface ForumRow extends Omit<Forum, 'memberIds' | 'moderatorIds' | 'bannedIds' | 'warnings'> {
  role: ForumRole | null;
  memberCount: number;
  member: boolean;
  lastPost: string | null;
  lastPostAt: string | null;
  lastPostBy: string | null;
}

export interface ForumsResponse {
  forums: ForumRow[];
  cap: number;
  remaining: number;
  /** Your own allowance: a forum at level 5, then one more at 7, 8, 9 and 10. */
  slots?: {
    level: number; opened: number; allowed: number; canCreate: boolean;
    nextLevel: number | null; unlockLevels: number[]; message: string | null;
  };
}

export interface ForumMember { id: string; name: string; handle: string | null; role: ForumRole; warnings: number }
export interface ForumMembers {
  role: ForumRole | null;
  members: ForumMember[];
  banned: { id: string; name: string; handle: string | null }[];
  warnings: { userId: string; name: string; by: string; note: string; at: string }[];
  moderatorsMax: number;
}
export type ForumModAction = 'add' | 'remove' | 'ban' | 'unban' | 'warn' | 'promote' | 'demote' | 'edit';
export interface FollowRow { id: string; name: string; handle: string | null; isStore: boolean }
/** One person a shop keeps out, and of what. */
export interface ShopBanRow { userId: string; name: string; handle: string | null; scopes: BanScope[]; reason: string | null; at: string }

export interface BlockedRow { id: string; name: string; handle: string | null; shop: { name: string; handle: string | null } | null }

/** What the social search finds. */
export interface SocialSearchResult {
  people: { id: string; name: string; handle: string | null; bio: string; following: boolean }[];
  shops: {
    id: string; name: string; handle: string | null; bio: string; photoUrl: string | null;
    followerCount: number; tier: string | null; pro?: boolean; following: boolean; mine: boolean;
  }[];
  forums: ForumRow[];
  /** Freight forwarders and artist studios, by their company's name. */
  stores?: {
    kind: StoreKind; ownerId: string; name: string; slug: string; tagline: string;
    logoUrl: string | null; accent: string; mine: boolean;
  }[];
}

/* ── Seller dashboards ─────────────────────────────────────────────────── */

/** The card over the Sell tab: a few figures for each tab, read in one go. Null where this person may not see one. */
export interface SellDashboard {
  currency: string;
  listings: {
    onSale: number; drafts: number; soldOut: number; expired: number; lowStock: number; endingSoon: number; views: number; saves: number;
    best: { id: string; title: string; units: number } | null;
  } | null;
  orders: { open: number; unpaid: number; claimed: number; inTransit: number; delivered30: number; cancelled30: number } | null;
  shipments: { open: number; moving: number; done: number; ordersNoLot: number; listingsNoLot: number } | null;
  money: {
    revenue30Minor: number; revenuePrev30Minor: number; orders30: number; units30: number; averageMinor: number;
    conversion: number; daily: { date: string; revenueMinor: number }[];
  } | null;
  shop: {
    followers: number; team: number; tier: string;
    setup: { photo: boolean; cover: boolean; bio: boolean; payment: boolean };
  } | null;
  /** What is waiting on the shop, whichever tab is open. Null where this person may not see one. */
  todo: {
    answer: number | null; answerSince: string[] | null; noLot: number | null; noLotListings: number | null;
    lowStock: number | null;
    /** Waitlist requests waiting for the seller to accept or reject. */
    waitlist?: number | null;
  };
}

/** A listing started and not yet published, as the Drafts shelf draws it. */
export interface DraftCard {
  id: string; sellerId: string; title: string; priceMinor: number | null; category: string | null;
  photoUrl: string | null; savedBy: string; createdAt: string; updatedAt: string;
  /** When it is deleted for good, with its photos: three months after it was first saved. */
  deletesAt?: string;
  /** Made from a spreadsheet row: not one of the 5 hand-started drafts. */
  imported?: boolean;
}

/** The shop and the medians of shops like it; `reason` says why one side is missing. */
export interface CoachBench {
  you: { category: string; onSale: number; viewsPerItem: number; savesPerItem: number; followers: number } | null;
  shops: { shops: number; onSale: number; viewsPerItem: number; savesPerItem: number; followers: number } | null;
  reason: string | null;
}

/** What a request about several things did to each. */
export interface BatchAnswer { results: { id: string; ok: boolean; message?: string }[]; done: number; failed: number }

/* ── Pro analytics ─────────────────────────────────────────────────────── */

export interface WeekFigures { saves: number; buys: number; orders: number; revenueMinor: number }

/** One of the shop's own items, and how it is moving. */
export interface TrendingRow {
  listingId: string; title: string; photo: string | null; category: string;
  saves: number; buys: number; orders: number; score: number;
  /** Fourteen days of weighted activity, oldest first. */
  spark: number[];
  rank: number; prevRank: number | null;
  trend: 'new' | 'up' | 'steady' | 'down';
  soldOut: boolean; stockLeft: number | null; daysLeft: number | null; perWeek: number;
}

export interface SheetItem {
  listingId: string;
  title: string;
  photo: string | null;
  priceMinor: number;
  currency: string;
  lotName: string | null;
  onSale: boolean;
  sold: number;
  sheet: ItemCostSheet | null;
  costMinor: number;
}

/** One order in the profit book. Money in paise; `steps` are per unit. */
export interface BookRow {
  /** The line's own key: the order's id, or for one piece of an order of several, the order's and the piece's. */
  rowId: string;
  orderId: string;
  /** The piece of the order this line is, when the order bought several pieces off one photo. */
  pieceId?: string | null;
  listingId: string;
  /** Null when sold from hand. */
  lotId: string | null;
  itemName: string;
  photo: string | null;
  buyerId: string;
  status: OrderStatus;
  placedAt: string;
  /** As the profit book counts them: the seller's own where changed there, else the order's. */
  quantity: number;
  unitPriceMinor: number;
  /** The order's own quantity and price, which the buyer sees and owes on. */
  orderQuantity: number;
  orderUnitPriceMinor: number;
  totalMinor: number;
  paidMinor: number;
  pendingMinor: number;
  /** When it left the shop - dispatched or delivered - so what is still owed on it was sent on trust. */
  sentAt?: string | null;
  /** Owed when the seller closed it unpaid: never coming, so taken off the profit. */
  writtenOffMinor?: number;
  steps: CostStep[];
  /** The steps are this order's own rather than the item's. */
  own: boolean;
  /** The calculator the item's costs came from, if any. */
  templateId: string | null;
  templateName: string | null;
}

export interface BookLot {
  id: string;
  name: string;
  number: string | null;
  status: string;
  createdAt: string;
  orders: number;
}

/** `GET /api/me/costs` - the profit book: every order, its costs and what is owed. */
export interface CostsResponse {
  lots: BookLot[];
  rows: BookRow[];
  customers: Record<string, { name: string; handle: string | null }>;
  sheets: SheetItem[];
}

export type ValueLabel = 'vip' | 'regular' | 'at_risk' | 'one_time' | 'new';

/** `GET /api/me/deep` - the deeper Pro figures. */
export interface DeepResponse {
  cohorts: { month: string; size: number; back: (number | null)[] }[];
  value: {
    counts: Record<ValueLabel, number>;
    averageMinor: number;
    rows: { who: PartyRef; orders: number; spentMinor: number; lastAt: string; label: ValueLabel }[];
  };
  pricing: {
    listingId: string; title: string; photo: string | null; currency: string;
    periods: { priceMinor: number; from: string; days: number; saves: number; units: number; perWeek: number }[];
  }[];
  forecast: {
    cycleDays: number;
    conversionPercent: number;
    rows: { listingId: string; title: string; photo: string | null; perWeek: number; waiting: number; waitlisted: number; inStock: number | null; next: number }[];
  };
  reminders: {
    buyerId: string; who: PartyRef; listingId: string; title: string; photo: string | null; currency: string;
    wasMinor: number; nowMinor: number; reason: 'cheaper' | 'restocked'; savedAt: string;
  }[];
  bundles: { count: number; items: { listingId: string; title: string; photo: string | null; priceMinor: number }[] }[];
  returns: {
    overall: { orders: number; cancelled: number; disputed: number; ratePercent: number };
    items: { listingId: string; title: string; orders: number; cancelled: number; disputed: number; ratePercent: number }[];
    categories: { category: string; orders: number; cancelled: number; disputed: number; ratePercent: number }[];
  };
}

export interface SalesFigures { orders: number; units: number; revenueMinor: number; customers: number }

/** `GET /api/me/sales` - the free Analytics figures. */
export interface SalesResponse {
  days: number;
  bucket: 'day' | 'week' | 'month';
  totals: SalesFigures;
  before: SalesFigures;
  series: { start: string; orders: number; revenueMinor: number }[];
  best: {
    units: { listingId: string; title: string; photo: string | null; units: number; revenueMinor: number }[];
    revenue: { listingId: string; title: string; photo: string | null; units: number; revenueMinor: number }[];
  };
  ageing: {
    fresh: { count: number; amountMinor: number };
    week: { count: number; amountMinor: number };
    old: { count: number; amountMinor: number };
    rows: { orderId: string; who: PartyRef; title: string; outstandingMinor: number; currency: string; days: number }[];
  };
  sources: ({ source: 'shared' | 'sale' | 'preorder' | 'shop' } & SalesFigures)[];
  stock: { listingId: string; title: string; photo: string | null; left: number; soldRecently: number }[];
  rows: {
    date: string; orderId: string; item: string; buyer: string; handle: string | null; quantity: number;
    unitPriceMinor: number; totalMinor: number; paidMinor: number; outstandingMinor: number;
    currency: string; status: string; payment: string; lot: string;
  }[];
}

export type NudgeRequest =
  | { kind: 'payment' | 'checkout'; orderId: string }
  | { kind: 'saved'; listingId: string; buyerId: string };

/** `GET /api/me/market` - other sellers' items in this shop's categories, as rough levels only. */
export interface MarketResponse {
  categories: {
    category: string; level: 'hot' | 'rising' | 'steady' | 'quiet';
    trend: 'up' | 'steady' | 'down'; supply: 'crowded' | 'some' | 'few';
  }[];
  items: { title: string; photo: string | null; category: string; priceMinor: number; currency: string; level: 'hot' | 'rising' | 'steady' }[];
  prices: {
    listingId: string; title: string; category: string; priceMinor: number; currency: string;
    low: number; mid: number; high: number; position: 'below' | 'within' | 'above';
  }[];
  wanted: { title: string; category: string; budgetMinor: number | null; demand: 'many' | 'several' | 'one' }[];
}

/** One customer of a shop, as Insights (Pro) reads them. */
export interface CustomerRow {
  who: PartyRef; orders: number; spentMinor: number; firstAt: string; lastAt: string;
  returning: boolean; daysSince: number;
}

/** `GET /api/me/interest` - the Insights (Pro) tab: who wants what. */
export interface InterestResponse {
  summary: {
    views: number;
    saves: number;
    buyClicks: number;
    stalled: number;
    stalledMinor: number;
    orders: number;
    paid: number;
    placedPercent: number | null;
  };
  saved: {
    listingId: string; title: string; photo: string | null; priceMinor: number; currency: string;
    people: { who: PartyRef; savedAt: string; state: 'saved' | 'checkout' | 'bought' }[];
  }[];
  checkout: {
    orderId: string; listingId: string; title: string; photo: string | null; who: PartyRef;
    firstAt: string; lastAt: string; clicks: number; amountMinor: number; currency: string;
    stillForSale: boolean; boughtElsewhere: boolean;
  }[];
  items: {
    listingId: string; title: string; photo: string | null; live: boolean; views: number; saves: number;
    buyClicks: number; orders: number; paid: number; revenueMinor: number; currency: string; expiresAt: string | null;
  }[];
  leads: { who: PartyRef; saves: number; checkouts: number; lastAt: string }[];
  customers: {
    total: number; returning: number; newcomers: number; dormant: number;
    repeatPercent: number | null; avgOrderMinor: number;
    top: CustomerRow[]; returningList: CustomerRow[]; newList: CustomerRow[]; dormantList: CustomerRow[];
  };
  trending: TrendingRow[];
  categories: { category: string; score: number; before: number }[];
  week: { now: WeekFigures; before: WeekFigures };
  /** Oldest first, today last. */
  daily: { saves: number; buys: number; orders: number }[];
  overlooked: { listingId: string; title: string; photo: string | null; views: number }[];
  expiring: { listingId: string; title: string; expiresAt: string | null; saves: number; buyClicks: number }[];
  activity: string[];
}

/**
 * What the consignments have been doing, read off the packing board.
 *
 * The shapes mirror `GET /api/me/insights`. The maths lives in
 * `@shared/insights`, so the labels a card prints and the numbers the server
 * computed come from the same file.
 */
export interface InsightsResponse {
  headline: {
    ordersInFlight: number;
    valueInFlightMinor: number;
    unpaidMinor: number;
    customers: number;
    openLots: number;
    oldestWaitingDays: number;
  };
  boxes: BoxEstimate;
  /** Average days per segment, across every order. Null where nothing has. */
  timings: Timings;
  perLot: {
    lotId: string;
    lotName: string;
    orders: number;
    customers: number;
    valueMinor: number;
    unpaidMinor: number;
    /** 0-100, weighted across the checkpoints rather than counting the last. */
    progress: number;
    phase: LotPhase;
    timings: Timings;
    doorToDoor: number | null;
  }[];
  pending: {
    buyerId: string;
    who: PartyRef;
    orders: number;
    totalMinor: number;
    waitingDays: number;
  }[];
  cohorts: { lotName: string; newCount: number; returningCount: number }[];
  top: { buyerId: string; who: PartyRef; orders: number; lots: number; totalMinor: number }[];
  /** How many customers have bought across more than one consignment. */
  repeat: number;
  dormant: { buyerId: string; who: PartyRef; lastLotName: string; lotsAgo: number }[];
  bulk: { buyerId: string; who: PartyRef; lotName: string; count: number }[];
  preOrders: {
    listingId: string;
    title: string;
    threshold: number;
    booked: number;
    waitlist: number;
    filled: boolean;
    closedShort: boolean;
  }[];
  powerSales: { runs: number; posted: number; inWindow: number; handedOver: number };
  /** Balances on accepted orders, by buyer. Largest first. */
  toCollect: { who: PartyRef; outstandingMinor: number; orders: number; currency: string }[];
}

/* ── Services ──────────────────────────────────────────────────────────── */

/** Somebody offering a service, as the directory shows them. */
export interface ProviderCard {
  userId: string;
  name: string;
  handle: string | null;
  /** The route, the cities, or the fee — whatever identifies this kind. */
  line: string;
  description: string;
  contact: string | null;
  trustScore: number | null;
  completed: number | null;
  /** A store page to open, for forwarders and artists. */
  slug?: string | null;
  tagline?: string;
  logoUrl?: string | null;
  accent?: string | null;
  /** City and country, as the store gives them. */
  place?: string | null;
  /** Forwarders: their routes, as a shop chooses by them. */
  lanes?: {
    from: string;
    to: string;
    mode: FreightLane['mode'] | null;
    days: string;
    ratePerKgMinor: number;
  }[];
  /** Artists: what they do, where prices start, a few pieces of work. */
  specialties?: string[];
  fromMinor?: number | null;
  portfolio?: string[];
  acceptingWork?: boolean;
}

export interface ServicesHub {
  /** Every category, with how many offer it where there is a list. */
  categories: (ServiceMeta & { count: number | null })[];
  /** What this account already provides, in the order the goods move. */
  mine: ServiceKind[];
}

export interface ServiceDirectory {
  service: ServiceMeta;
  providers: ProviderCard[];
}

/** A lot consigned to this forwarder. */
export interface ConsignmentRow {
  store: { ownerId: string; name: string; handle: string | null };
  lot: {
    id: string;
    name: string;
    stage: FulfilmentStage;
    origin: string;
    estimatedDispatchAt: string | null;
    trackingReference: string | null;
  };
  pieces: number;
  weightGrams: number;
}

/** A lot this handler has to get out, counted in parcels. */
export interface DistributionRow {
  store: { ownerId: string; name: string; handle: string | null };
  lot: { id: string; name: string; stage: FulfilmentStage; origin: string };
  city: string | null;
  parcels: number;
  dispatched: number;
  tally: LotTally;
}

export interface DistributionLot {
  store: { ownerId: string; name: string; handle: string | null };
  lot: { id: string; name: string; stage: FulfilmentStage; origin: string };
  city: string | null;
  tally: LotTally;
  /** One per buyer: the parcel, and what goes in it. */
  parcels: {
    buyerId: string;
    name: string;
    phone: string | null;
    items: {
      id: string;
      itemName: string;
      condition: string;
      quantity: number;
      unitWeightGrams: number;
      checkpoints: Partial<Record<OrderCheckpoint, string | null>>;
    }[];
  }[];
}

/* ── Routes and the items that ride them ───────────────────────────────── */

export interface RoutePreset {
  id: string;
  name: string;
  blurb: string;
  steps: RouteStep[];
}

export interface RoutesResponse {
  routes: TrackingRoute[];
  /** Per route: how many unfinished lots ride it, and how many carry an older copy. */
  usage: Record<string, { lots: number; behind: number }>;
  /** Per step name (see `stepNameKey`): the middle of how long it really took on this shop's lots. */
  learnedDays?: Record<string, { days: number; lots: number }>;
  /** The seven stages this app has always had, as a route you can pick. */
  builtIn: { routeId: string | null; name: string; steps: RouteStep[] };
  /** The shapes a shop can start from, described. */
  presets: RoutePreset[];
  /** What a blank route opens with, so nobody starts at an empty list. */
  suggested: RouteStep[];
  /** The logistics-scenario cards: where an order enters the lot's journey. */
  routeTemplates: (RoutePreset & { icon: StageIcon })[];
  /** The buttons "+ Step" offers, as the operators keep them. */
  buttonLibrary?: ButtonLibrary;
}

/** An item that could go in a lot: sold, bound for one, not in one. */
export interface CandidateItem {
  id: string;
  /** The listing it was bought from. */
  listingId: string;
  itemName: string;
  condition: string;
  quantity: number;
  buyerId: string;
  buyerName: string;
  buyerHandle: string | null;
  unitWeightGrams: number;
  createdAt: string;
}

/** An item as the lot page lists it. */
export interface LotItem {
  id: string;
  itemName: string;
  condition: string;
  quantity: number;
  /** What everything on it cost the shop, as the profit book counts it; null while that is not known. */
  costMinor?: number | null;
  status: string;
  buyerId: string;
  buyerName: string;
  buyerHandle: string | null;
  checkpoints: Partial<Record<OrderCheckpoint, string | null>>;
  /** Every press, custom buttons included, keyed as the route's buttons are. */
  ticks: Record<string, string | null>;
  receivedAs: string | null;
  /** The box it was packed in with the customer's other orders, if any: they move on together. */
  parcelId?: string | null;
  /** Where this item is on the lot's route. The lot's position unless moved alone. */
  currentStep: number;
  /** True when the seller moved this one item away from the rest of the lot. */
  ownStep: boolean;
  /** Done travelling alone, and the lot has not moved yet. */
  waitingForLot: boolean;
  /** This item's own history, which is what its buyer reads. */
  history: StageEvent[];
}

export interface LotRouteView {
  name: string;
  routeId: string | null;
  /** The whole route, both halves. Items travel all of it; the lot does not. */
  steps: RouteStep[];
  /** Where the lot is, as an index into the whole route. */
  currentStep: number;
  /**
   * Where the lot's own half starts.
   *
   * A lot never gets "received at the international warehouse" - its items do,
   * before they are in it. So the lot's screen draws `steps.slice(offset)`,
   * and a lot at `offset - 1` is open and filling, nothing dispatched.
   */
  offset: number;
  /** Once the lot is with the seller, items are finished one at a time. */
  atSeller: boolean;
  lotNumber: string;
}

/** One lot of a buyer's items, with the single timeline they share. */
export interface ItemGroup {
  key: string;
  kind: 'lot' | 'awaiting' | 'direct';
  lot: {
    id: string;
    name: string;
    number: string;
    routeName: string;
    steps: RouteStep[];
    currentStep: number;
    estimatedDispatchAt: string | null;
    trackingReference: string | null;
    phase: LotBuyerPhase;
    /** Where the lot itself is on its route. */
    lotStep: number;
    originCountry: string | null;
    destinationCountry: string | null;
    /** People with an item in this lot, the buyer included. */
    people: number;
  } | null;
  sellerName: string;
  sellerHandle: string | null;
  sellerId: string;
  items: (OrderMoney & {
    id: string;
    /** The listing it was bought from, to see it as it was listed. */
    listingId: string;
    itemName: string;
    quantity: number;
    /** How many things the order carries: its pieces, a set's contents, times quantity. */
    pieceCount?: number;
    status: string;
    paymentStatus: string;
    currency: string;
    photo: string | null;
    method: PaymentMethod;
    canPayMore: boolean;
    /** Shipping still to be asked for, once the shop can send it. */
    shippingToComeMinor?: number;
    /** What is due, when only shipping is left to pay. */
    shippingOwedMinor?: number;
    /** False while the buyer has pressed Buy but not yet paid or booked. */
    placed: boolean;
    /** A cart item that can no longer be bought as it stands, and why. */
    unavailable?: string | null;
    /** The most a cart item may be changed to; null when its number cannot change. */
    maxQuantity?: number | null;
    /** A cart item whose price moved since Buy: the item total then and now. */
    priceChange?: PriceChange | null;
    /** This item's own step on its lot's route; null outside a lot. */
    stepAt: number | null;
    checkpoints: Partial<Record<OrderCheckpoint, string | null>>;
    /** When it reached the buyer, or null while it is still on its way. */
    deliveredAt: string | null;
    /** Delivered and already on a collection shelf. */
    inCollection: boolean;
    /** Payment still held under buyer protection. */
    paymentHeld: boolean;
    /** When the buyer confirmed it reached them, or null. */
    receivedAt: string | null;
    /** The buyer can tap "I received it" (or "Yes, it arrived") now. */
    canConfirm: boolean;
    /** The seller has said yes. */
    accepted: boolean;
    /** The buyer may pay for it now. */
    canPay: boolean;
    /** The seller said a claimed payment never arrived. */
    claimDenied: boolean;
    /** Ships from the seller's shelf rather than in a lot. */
    inHand: boolean;
    shipment: OrderShipment | null;
    /** Held money under dispute. */
    disputed: boolean;
    /** Closed by the seller while still owed money, and why. */
    closure: { reason: string; owedMinor: number } | null;
    /** Closed by the community manager on its dispute. */
    managerClosure?: { round: number; byName: string } | null;
    createdAt: string;
  })[];
}

/* ── Quick Fill templates and photos ───────────────────────────────────── */

/** A photo as the manager holds it: uploaded, or a link somebody pasted. */
/** One of a shop's items, as the private-deal picker lists it. */
export interface DealItem {
  id: string;
  title: string;
  description: string;
  category: string;
  condition: string;
  priceMinor: number;
  currency: string;
  quantityAvailable: number;
  tags: string[];
  photos: PhotoDraft[];
  state: DealState;
  /** The rest of what the shop filled in, so a deal starts as the item was (see itemPrefill). */
  attributes?: Listing['attributes'];
  quantityMode?: Listing['quantityMode'];
  shippingMinor?: Listing['shippingMinor'];
  shippingBands?: Listing['shippingBands'];
  advancePercent?: Listing['advancePercent'];
  advanceFlatMinor?: Listing['advanceFlatMinor'];
  offers?: Listing['offers'];
  preLotSteps?: RouteStep[];
  lotRouteId?: string | null;
  /** Only for whoever may list for the shop. */
  costSheet?: Listing['costSheet'];
}

export interface PhotoDraft {
  blobName: string;
  url: string;
  isPrimary: boolean;
}

/** A photo search: what matches the photo, best first, then what is related to it - one list. */
/** Where something sits in a photo, as fractions of its width and height: left, top, width, height. */
export type PhotoBox = [number, number, number, number];

/** One thing told apart in a search photo, and a peek at what matches it. */
export interface PhotoItem {
  box: PhotoBox;
  /** What it was read as, or its colour; null when nothing names it. */
  label: string | null;
}

export interface PhotoSearchResponse {
  listings: FeedListing[];
  /** Whether this deployment reads photos at all, or only matches the picture. */
  vision: boolean;
  /** The part of the photo searched with, or null for all of it. */
  region: PhotoBox | null;
  /** The things in the photo, when it shows more than one; empty when searching with one part. */
  items: PhotoItem[];
  /**
   * Shown beside the matches, each saying why: named almost the same as a
   * match, or the same thing in other colours - a repaint, a colourway.
   */
  suggested?: PhotoSuggestion[];
}

/** A listing suggested beside a photo's matches. */
export type PhotoSuggestion = FeedListing & { because: 'name' | 'colour' };

/** One item read in a photo, and the listings it is or was for sale under. */
export interface PhotoSalesItem {
  /** What the item was read as, or null for listings found by the picture alone. */
  label: string | null;
  /** Where it is in the photo; empty for listings the words with the photo found. */
  boxes?: PhotoBox[];
  /** Which of `things` it is; null for listings the words with the photo found. */
  thing?: number | null;
  /** Its Product DNA, when asked for (`photoDna`). */
  dna?: DnaSummary | null;
  /** On sale first, then those sold out or taken down. */
  listings: (FeedListing & { onSale: boolean })[];
}

export interface PhotoSalesResponse {
  /**
   * The poster's own items on sale that the photo shows, or very likely
   * shows: tagged on it without anybody placing them.
   */
  own?: (FeedListing & { onSale: boolean })[];
  items: PhotoSalesItem[];
  /** Shops that have sold the matching items, most sold first. */
  sellers: { seller: SellerCard; unitsSold: number; items: number }[];
  /**
   * Shops likely to get the items: by keyword first (a brand, a name), then by
   * category. `listings` is how many of theirs carry it, past or present.
   */
  likely: { seller: SellerCard; because: string; kind: 'keyword' | 'similar' | 'category'; listings: number }[];
  /**
   * Listings that may be the thing in the photo - a guess from its colours,
   * the words with it, and who posted it - likeliest first, none of those in
   * `items`. `chance` is 0 to 1.
   */
  probable: (FeedListing & { onSale: boolean; chance: number })[];
  /** Every thing the photo was read to hold, in reading order, whether or not anything matched it. */
  things?: { label: string | null; boxes: PhotoBox[]; dna?: DnaSummary | null }[];
  vision: boolean;
  /**
   * The photo carries no Product DNA: a share card, a picture with nothing to
   * buy in it, or one whose Product DNA staff deleted.
   */
  noDna?: boolean;
  /** The reader may turn a hidden photo's Product DNA on: staff, or whoever posted the photo. */
  canAdd?: boolean;
  /** Turned on by the poster or staff: shown whatever the scan found. */
  dnaOn?: boolean;
  /** One of Figmark's own share cards - a medal, a level, an invite: never Product DNA, and only staff can say otherwise. */
  card?: boolean;
}

export interface StoredPhoto {
  blobName: string;
  url: string;
}

export interface StorefrontDraft {
  storefrontName?: string;
  username?: string;
  bio?: string;
  dispatchRegion?: string;
  photoUrl?: string;
  coverUrl?: string;
  tags?: string[];
  /** Other catalog categories the shop carries: "Also sells". */
  alsoSells?: string[];
  link?: string;
  /** How a buyer pays this shop directly. Null clears it. */
  payment?: SellerPaymentDetails | null;
}

/* ── Lot board (tracking) ──────────────────────────────────────────────── */

export interface BoardLot {
  id: string;
  name: string;
  /** The short sayable identifier, e.g. "26-832C". */
  lotNumber?: string | null;
  stage: FulfilmentStage;
  status: string;
  origin: string;
  estimatedDispatchAt: string | null;
  updatedAt?: string;
}

export interface BoardOrder {
  id: string;
  itemName: string;
  condition: string;
  quantity: number;
  unitWeightGrams: number;
  checkpoints: Partial<Record<OrderCheckpoint, string | null>>;
  photos?: OrderPhoto[];
  /** Reached the destination, so it can be marked Ready to dispatch. */
  arrived?: boolean;
}

export interface BoardCustomer {
  buyerId: string;
  name: string;
  phone: string | null;
  orders: BoardOrder[];
  trackingReference: string | null;
}

export interface LotBoard {
  lot: BoardLot;
  /** Only on a single lot's board: what the seller has set up for its crew. */
  crew?: { readyGate: boolean; supplier: boolean; handler: boolean; handlerName: string | null };
  tally: LotTally;
  customers: BoardCustomer[];
}

/* ── Messages ──────────────────────────────────────────────────────────── */

export interface ThreadRow {
  threadId: string;
  us: MessageParty;
  them: MessageParty;
  lastMessage: string;
  lastAt: string;
  lastFromUs: boolean;
  unread: number;
  /** Kept, but its messages are not counted. */
  muted?: boolean;
}

export interface Inbox {
  handles: MessageParty[];
  threads: ThreadRow[];
}

export interface Thread {
  us: MessageParty;
  them: MessageParty;
  /** Every handle the caller speaks as, so the thread can offer a switch. */
  handles: MessageParty[];
  threadId: string;
  messages: Message[];
  /** More to page back to, before the first of `messages`. */
  more?: boolean;
  /** You blocked them: nothing goes either way until you unblock. */
  blocked?: boolean;
  /** A shop ban on messaging: yours on them, or their shop's on you. */
  shut?: 'you_banned' | 'banned_you' | null;
  /** Kept, but not counted as unread. */
  muted?: boolean;
  /** The oldest message to you that was unread when the chat opened, and how many. */
  firstUnreadId?: string | null;
  unread?: number;
}

/** Which of an account's two pages: its shop, or the person behind it. */
export type PageSide = 'store' | 'person';

/** `reserved`: out of stock while the shop checks a buyer's "I paid" - not sold yet. */
export type ShelfState = 'active' | 'reserved' | 'closed' | 'sold' | 'expired';

/** Confirms it is the account's owner: a fresh Google sign-in, or the password where Google is not set up. */
export type OwnerProof = { credential: string } | { password: string };

/** Where each check stands for the signed-in account, and what this server can run. */
export interface VerificationStatus {
  checks: VerifiedChecks;
  email: string;
  phone: string | null;
  phoneChallenge: { expiresAt: string; error: string | null } | null;
  emailCodePending: boolean;
  aadhaar: { name: string; dob: string; gender: string; last4: string; at: string } | null;
  /** Date of birth and gender: typed, until the Aadhaar's replace them. */
  details: { dob: string | null; gender: Gender | null };
  ready: { email: boolean; whatsapp: boolean; aadhaar: boolean };
  /** A manual review asked for and not yet decided. */
  review: ReviewRequest | null;
  /** The business registration sent, if any, and where it stands. */
  business: (Omit<BusinessRegistration, 'decidedBy'> & { status: VerificationState['businessRegistration'] }) | null;
  /** What the account may do now; `byOperator` when an operator decided it rather than the checks. */
  access: { canBuy: boolean; canSell: boolean; byOperator: boolean };
}

/** Whether a shop takes orders now, and when a pause lifts. */
export interface ShopStatusView {
  state: 'open' | 'paused' | 'stopped';
  until: string | null;
}

/** A shop as search and suggestions show it. */
export interface ShopCard {
  id: string;
  name: string;
  handle: string | null;
  photoUrl: string | null;
  followerCount: number;
  tier: string;
  /** Pro, the subscription: the badge beside the name. */
  pro?: boolean;
  dispatchRegion: string;
  /** The few tags that say most about it. */
  tags: string[];
  /** The tags that matched what was searched or liked. */
  matched: string[];
  /** Open, paused or closed ('stopped') for orders: the sign on its door. */
  orderState?: 'open' | 'paused' | 'stopped';
}

/** How each of a shop's tags does, for the Data tab. */
export interface TagInsights {
  tags: {
    key: string; label: string; own: boolean;
    /** Declared under "Also sells" rather than as a tag. */
    side: boolean;
    yourItems: number; yourLikesPerItem: number; sold: number;
    marketItems: number; marketLikesPerItem: number; shopsSharing: number;
    verdict: 'none_live' | 'open' | 'ahead' | 'behind' | 'level';
  }[];
  ideas: { key: string; label: string; items: number; likesPerItem: number }[];
}

/** One saved shop, forwarder or studio, as the Saves page draws it. */
export interface SavedStoreCard {
  key: string;
  kind: SavedStoreKind;
  ownerId: string;
  name: string;
  handle: string | null;
  photoUrl: string | null;
  line: string;
  place: string | null;
  link: string;
  gone: boolean;
  savedAt: string;
}

export interface PublicProfile {
  /** Set when the username is a forwarder's or studio's: the page to open instead. */
  redirect?: string;
  /** What a person won in competitions, debates and guesses; for a shop, its one sales badge. */
  gameBadges?: Badge[];
  /** Orders the shop has accepted, toward its next sales step: on the shop's own copy only. */
  salesCount?: number | null;
  handle: string;
  isStore: boolean;
  displayName: string;
  bio: string;
  photoUrl: string | null;
  coverUrl: string | null;
  tags: string[];
  /** The shop's identity: its own tags and what it lists, most telling first. */
  identity: { key: string; label: string; own: boolean }[];
  /** Other categories the shop says it carries, beside its tags. */
  alsoSells?: string[];
  /** Badges the shop earned from its orders. */
  earned: { id: string; label: string }[];
  link: string | null;
  dispatchRegion: string;
  followerCount: number;
  /** Whether this viewer follows this page (the shop and the person apart). */
  following: boolean;
  /** Ratings after trades and ratings left on this page, as one figure. */
  rating: MergedRating;
  tier: string | null;
  /** Pro, the subscription: the badge beside the name. */
  pro?: boolean;
  /** Open, paused (until when) or stopped for orders. Null on a person's page. */
  orderStatus?: ShopStatusView | null;
  ownerHandle: string | null;
  sellerId: string;
  /** A shop's seller trust, 0-100; null on a person's page. */
  trustScore: number | null;
  /** A shop's level and milestone stickers; null and empty on a person's page. */
  level: StoreLevel | null;
  stickers: StickerView[];
  /** The level and title shown beside the name. */
  levelTag: { level: number; title: string; shop?: boolean };
  memberSince: string;
  lastSeenAt: string | null;
  /** Which checks the account behind the page passed; a shop's are its owner's. */
  verified?: VerifiedChecks;
  /** `reserved`: out of stock only while the shop checks a buyer's "I paid". */
  counts: { listings: number; onSale: number; reserved?: number; closed?: number; sold: number; expired: number };
  /** Active first, then reserved, bookings closed, sold out, expired. */
  listings: {
    id: string; title: string; priceMinor: number; currency: string; condition: string;
    quantityAvailable: number; likeCount: number; state: ShelfState;
    affiliate?: { amountMinor?: number; percent?: number; buyerOffMinor?: number | null } | null;
    photos?: { url?: string; isPrimary?: boolean }[];
  }[];
}

/* ── Service stores ──────────────────────────────────────────────────── */

/** A store as the person running it sees it in My services. */
export interface StoreInsightsView {
  insights: StoreInsights;
  audience: {
    followers: number; posts: number; reactions: number; comments: number;
    best: { id: string; channelId: string; body: string; reactions: number; comments: number; at: string }[];
  };
}

/** A store as a search result names it: level and rating, earned here. */
export interface SearchStore {
  ownerId: string; name: string; slug: string; logoUrl: string | null; accent: string;
  level: number; title: string; rating: number | null; reviews: number; completed: number;
}
export interface RouteMatch {
  store: SearchStore;
  lane: {
    id: string; label: string; originCountry: string; destinationCountry: string; mode: FreightLane['mode'];
    days: string; fromMinor: number; minChargeKg: number; batteries: 'all' | 'in_device' | 'none'; customsIncluded: boolean; note: string;
  };
  freeCover: boolean;
  door: boolean;
}
export interface StudioMatch {
  store: SearchStore;
  services: { id: string; name: string; days: number }[];
  fromMinor: number;
  specialties: string[];
  portfolio: string[];
  acceptingWork: boolean;
}

/** A freight or art store this person can act for: the role switcher and the Create sheet. */
export interface ServiceStoreRole {
  kind: StoreKind;
  ownerId: string;
  isOwner: boolean;
  rights: StoreRight[];
  name: string;
  slug: string;
  logoUrl: string | null;
  accent: string;
  status: StoreStatus | null;
  live: boolean;
}

export interface MyStoreRow {
  kind: StoreKind;
  ownerId: string;
  isOwner: boolean;
  rights: StoreRight[];
  name: string;
  slug: string;
  tagline: string;
  logoUrl: string | null;
  accent: string;
  status: StoreStatus | null;
  /** Lots waiting on an answer, or commissions waiting on a move. */
  waiting: number;
  active: number;
  lastNote: string | null;
}

/** A lot somebody else's shop named this person on. */
export interface CrewRow {
  role: CrewRole;
  store: { ownerId: string; name: string; handle: string | null };
  lot: CrewLotRef;
  items: number;
  parcels: number;
  /** The words on the buttons the route handed them. */
  buttons: string[];
  /** Items still waiting on one of those presses. */
  toPress: number;
}

export interface CrewLotRef {
  id: string;
  sellerId: string;
  name: string;
  number: string;
  stage: string;
  status: string;
  origin: string;
  step: string;
  stepIndex: number;
  steps: number;
}

export interface MyServicesView {
  stores: MyStoreRow[];
  crew: CrewRow[];
  own: { forwarder: StoreStatus | null; artist: StoreStatus | null };
  handler: boolean;
  communityManager: boolean;
}

export interface CrewLotView {
  role: CrewRole;
  roles: CrewRole[];
  store: { ownerId: string; name: string; handle: string | null };
  forwarder: { ownerId: string; name: string } | null;
  lot: CrewLotRef & { laneLabel: string | null; trackingReference: string | null; city: string | null };
  steps: { index: number; name: string; assignee: StepAssignee | null; key: string | null }[];
  buttons: { key: string; label: string; step: string; index: number; assigned: boolean; courier?: boolean }[];
  moves: { index: number; name: string; forward: boolean }[];
  items: {
    id: string; itemName: string; condition: string; quantity: number; weightGrams: number;
    parcel: string | null; buyer: { name: string; phone: string | null } | null;
    ticks: Record<string, string | null>; covered: boolean; toStudio: boolean;
    /** Presses still inside their three minutes, by button: taken back with no trace. */
    pending?: Record<string, { id: string; until: string }>;
    /** The listing's lead photo, for the tiles. */
    photoUrl: string | null;
    /** Photos of this piece the shop shared with this role, and the ones they took. */
    photos: OrderPhoto[];
    /** Cleared by the shop to go out; null when the shop does not gate dispatch. */
    cleared: boolean | null;
    payment: { status: string; totalMinor: number; paidMinor: number; outstandingMinor: number; currency: string } | null;
  }[];
  settings: { readyGate: boolean; seesPayment: boolean };
  /** Every lot they work in this role, for the switcher. */
  lots: { sellerId: string; lotId: string; name: string; number: string }[];
}

/** Everything a store form edits. */
export type StoreDraft = { /** The store's username to claim; its current one is `handle`. */ username?: string } & Partial<StoreCore> & Partial<Pick<ForwarderProfile, 'lanes' | 'insurance' | 'warehouse' | 'autoAccept' | 'claimedMonthlyCapacityKg' | 'coverPayment'>>
  & Partial<Pick<ArtistProfile, 'specialties' | 'offerings' | 'portfolio' | 'acceptingWork' | 'studioAddress'>>;

export interface StoreConsole {
  kind: StoreKind;
  ownerId: string;
  ownerName: string;
  handle: string | null;
  isOwner: boolean;
  rights: StoreRight[];
  status: StoreStatus | null;
  store: StoreCore & Partial<ForwarderProfile> & Partial<ArtistProfile>;
}

export interface ForwarderLotRow {
  store: { ownerId: string; name: string; handle: string | null };
  lot: CrewLotRef;
  laneLabel: string | null;
  acceptance: 'pending' | 'accepted' | 'declined';
  trackingReference: string | null;
  pieces: number;
  weightGrams: number;
  covered: number;
  premiumsMinor: number;
  coverMinor: number;
}

export interface ArtistJobRow {
  orderId: string;
  item: { name: string; condition: string; quantity: number };
  buyer: { name: string; handle: string | null };
  shop: { ownerId: string; name: string; handle: string | null } | null;
  job: ArtistJob;
  actions: ArtistJobAction[];
  refundTo: BuyerReversalDetails | null;
}

export interface StoreWork {
  kind: StoreKind;
  lots: ForwarderLotRow[];
  jobs: ArtistJobRow[];
}

/** A forwarder's or studio's quest board, with its level and honours. */
export interface ServiceQuestBoard {
  name: string;
  kind: StoreKind;
  handle: string | null;
  slug: string;
  view: ServiceQuestView;
  level: ServiceLevel;
  honours: StickerView[];
  record: ServiceRecordView;
}

/** A forwarder's or studio's coach. */
export interface ServiceCoachView {
  business: { kind: StoreKind; ownerId: string; name: string; label: string };
  isOwner: boolean;
  coachCrew: boolean;
  tips: ServiceCoachTip[];
  health: number;
  queue: ServiceQueue;
  record: ServiceRecordView;
  level: ServiceLevel;
  /** The other businesses this person runs or works in. */
  others: BusinessRef[];
}

export interface StorePageView {
  store: PublicStore;
  stats: {
    lotsCarried: number; commissions: number; followers: number; standing: Standing;
    /** Rating, trust, disputes won and lost: the record a shop's rating sheet shows. */
    record: ServiceRecordView;
    honours: StickerView[];
    level: ServiceLevel;
    reviews: StoreReviewRow[];
  };
  viewer: { following: boolean; rights: StoreRight[]; review?: { stars: number; text: string; photoUrls?: string[] } | null } | null;
}

/** A rating on a forwarder's or studio's page: from a finished job (verified), or left on the page. */
export interface StoreReviewRow {
  id: string;
  stars: number;
  text: string;
  at: string;
  by: string;
  verified: boolean;
  /** On a verified one, how much was ordered - "Ordered 14 kg of goods" - and nothing more. */
  tag: string | null;
  mine?: boolean;
  /** Photos the reviewer added; absent when none. */
  photoUrls?: string[];
}

export interface TeamRow { userId: string; name: string; tag: string | null }

export interface RequestRow {
  request: ServiceRequest;
  actions: RequestAction[];
  due: number;
  /** Where the customer wants a refund sent, for the store while it is owed. */
  refundTo?: BuyerReversalDetails | null;
}

export interface QuoteRow {
  quote: CustomQuote;
  usable: boolean;
}

export interface QuoteView extends QuoteRow {
  side: 'store' | 'customer';
  /** Priced and waiting for the customer to accept or reject it. */
  open?: boolean;
  sendTo: StoreWarehouse[];
  store: { name: string; slug: string; accent: string | null; logoUrl: string | null };
}

export interface RequestView extends RequestRow {
  side: 'store' | 'customer';
  /** Still to pay, once confirmed part payments are taken off. */
  left: number;
  payTo: SellerPaymentDetails | null;
  /** Paid cover owed before the parcel is sent, when the store asks for it upfront. */
  coverDue: number;
  /** Where to send the goods: every origin warehouse on the route, or the studio once paid. */
  sendTo: StoreWarehouse[];
  /** The lot this parcel rides in, once the forwarder has put it in one. */
  lot?: LotTrack | null;
  /** A refund is owed and the customer has not said where to send it. */
  needsRefundDetails?: boolean;
}

export interface ChannelView {
  messages: ChannelMessage[];
  /** What to ask for the messages before these; null when these reach the first one. */
  older: string | null;
  me: { canSpeakAsCompany: boolean; isMember: boolean; moderates: boolean; tag: string | null } | null;
}

/** A store's public page. */
export interface PublicStore {
  kind: StoreKind;
  ownerId: string;
  handle: string | null;
  /** The store's own chat handle: messages reach the store, and its crew answer. */
  chatHandle?: string | null;
  /** The username the store chose, shown as @handle; null before it picks one. */
  username?: string | null;
  name: string;
  pro?: boolean;
  slug: string;
  tagline: string;
  about: string;
  logoUrl: string | null;
  coverUrl: string | null;
  accent: string;
  city: string;
  country: string;
  registered: boolean;
  since: number | null;
  links: StoreLink[];
  contactEmail: string | null;
  contactPhone: string | null;
  trust: { score: number; completedTransactions: number };
  teamSize: number;
  status: StoreStatus | null;
  lanes: FreightLane[];
  insurance: InsurancePlan[];
  warehouse: StoreWarehouse | null;
  autoAccept: boolean;
  /** When paid cover is paid: before the parcel is sent, or on the bill. */
  coverPayment: 'upfront' | 'with_bill';
  capacityKg: number | null;
  offerings: ArtistOffering[];
  portfolio: PublicPiece[];
  specialties: string[];
  acceptingWork: boolean;
  form: ServiceFormField[];
  terms: string;
  serviceOptions: { id: string; name: string; priceMinor: number; note: string }[];
  /** The company's own form (a Google Form, say), when it collects details there. */
  formUrl: string | null;
  takesDirect: boolean;
}

export interface OrderServicesView {
  side: 'buyer' | 'seller';
  insurance: {
    open: boolean;
    provider: { ownerId: string; name: string; slug: string } | null;
    valueMinor: number;
    plans: (InsurancePlan & { premiumMinor: number; coverMinor: number })[];
    current: OrderAddOn | null;
  };
  commission: {
    job: ArtistJob | null;
    actions: ArtistJobAction[];
    needsRefundDetails: boolean;
    artist: PublicStore | null;
    artistPayment: SellerPaymentDetails | null;
    studioAddress: string | null;
    artists: PublicStore[];
    /** What Buyer Protection on this commission costs; null when it cannot be paid yet. */
    protectionFeeMinor: number | null;
  };
}

export interface OpsStoreRow {
  kind: StoreKind;
  owner: { id: string; displayName: string; email: string; phone: string | null; username: string | null; createdAt: string; suspended: boolean };
  status: StoreStatus;
  submittedAt: string | null;
  store: PublicStore;
  businessId: string | null;
  /** The registered or operating address the company applied with. */
  address?: string;
  history: { at: string; by: string; status: StoreStatus; note: string }[];
  team: StoreMember[];
  payment: boolean;
  studioAddress: string | null;
}


/* ── Shipping details ─────────────────────────────────────────────────── */

/** What a PIN code says about a place (see the pin-place route). */
export interface PinPlace {
  pincode: string;
  state: string | null;
  city: string | null;
  localities: string[];
  source: 'post' | 'prefix';
}

export interface AddressBook {
  addresses: ShippingAddress[];
  max: number;
  registered: { name: string; phone: string; pincode?: string };
  /** Open orders that had no address and just took the default. */
  filled?: number;
}

export type PlacesView = OrderPlaces & { days: number; shops?: number };

/* ── Figmark's money: platform fees, Pro, stores paying people ─────────── */

export interface FeesView {
  statement: FeeStatement;
  locked: boolean;
  lockedSince: string | null;
  pro: boolean;
  fees: PlatformFees;
  gst: { rateBp: number; mode: 'inclusive' | 'exclusive' } | null;
}

export interface ProView {
  enabled: boolean;
  active: boolean;
  until: string | null;
  daysLeft: number;
  trialDays: number;
  trialUsed: boolean;
  plans: (ProPlan & { baseMinor: number; gstMinor: number; totalMinor: number })[];
  features: { id: ProFeatureId; icon: string; title: string; line: string; punch: string; benefit: string; pro: boolean }[];
  locked: Record<ProFeatureId, boolean>;
  bumpPoints: number;
  history: ProGrant[];
  gst: { rateBp: number; mode: 'inclusive' | 'exclusive'; gstin: string } | null;
  fees: PlatformFees;
}

export interface ProStatus {
  enabled: boolean;
  active: boolean;
  locked: Record<ProFeatureId, boolean>;
  /** The shop coach, earned with followers (shared/prime.ts). */
  prime?: PrimeStatus;
}

export interface GiftsView {
  store: { kind: GiverKind; ownerId: string; name: string };
  gifts: StoreGift[];
  people: { id: string; name: string; handle: string | null }[];
  /** Refund money the store keeps for people as credit, and can pay back. */
  creditHolders: { id: string; name: string; handle: string | null; leftMinor: number }[];
}

/** A shop's live loyalty cards, and where the viewer stands on each. */
export interface ShopLoyalty {
  live: boolean;
  shopName?: string;
  cards: {
    card: Omit<LoyaltyCard, 'listingIds'> & { listingIds: number | null };
    stamps: number;
    total: number;
    next: CardProgress['next'];
    ready: number;
    /** Rewards reached on an order that took an offer, held for the next one without. */
    waiting: number;
    signedIn: boolean;
  }[];
}

/** The catalogue's address for these filters: what api.feed asks, and what lastRead finds it under. */
export function feedPath(params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const suffix = query.toString();
  return `/feed${suffix ? `?${suffix}` : ''}`;
}

/** What is held of the catalogue with the part that follows it, kept as if it had all been asked for at once. */
export function withMore(held: FeedResponse, more: FeedResponse, path: string): FeedResponse {
  const had = new Set(held.listings.map((listing) => listing.id));
  const all = [...held.listings, ...more.listings.filter((listing) => !had.has(listing.id))];
  const { more: _part, ...rest } = more;
  const joined: FeedResponse = {
    ...rest,
    // What cannot be bought stays after everything that can.
    listings: [...all.filter((listing) => !listing.ended), ...all.filter((listing) => listing.ended)],
    categories: [...new Set([...held.categories, ...more.categories])].sort(),
  };
  answers.set(path, joined);
  return joined;
}

/** The window event every Follow button listens to, so one follow shows everywhere on screen. */
export const FOLLOW_EVENT = 'figmark:follow';
export interface FollowEventDetail { key: string; following: boolean }

/**
 * Say that something was followed or unfollowed: a shop by its id, a person as
 * `person:<id>`, a service store by its channel key. The posts already on the
 * page were drawn before it, and would otherwise still offer Follow.
 */
export function announceFollow(key: string, following: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<FollowEventDetail>(FOLLOW_EVENT, { detail: { key, following } }));
}

export interface FollowingQuery { as?: string | null; before?: string | null; kind?: FollowingKind | null; limit?: number }
export interface FollowingPage { posts: PostCard[]; next: string | null; lastVisit?: string | null }

/** Posts per page of Social's feed: enough to fill a phone twice, small enough to arrive at once. */
export const FEED_PAGE = 12;

/** Social's feed at this voice, kind and page: what api.socialFollowing asks, and what lastRead finds it under. */
export function followingPath(options: FollowingQuery): string {
  const query = new URLSearchParams();
  if (options.as) query.set('as', options.as);
  if (options.before) query.set('before', options.before);
  if (options.kind) query.set('kind', options.kind);
  if (options.limit) query.set('limit', String(options.limit));
  const tail = query.toString();
  return `/social/following${tail ? `?${tail}` : ''}`;
}

export const api = {
  /* Shipping details */
  addresses: () => request<AddressBook>('/me/addresses'),
  pinPlace: (pin: string) => request<PinPlace>(`/places/pin/${encodeURIComponent(pin)}`),
  addAddress: (body: AddressInput) => post<AddressBook & { address: ShippingAddress }>('/me/addresses', body),
  editAddress: (id: string, body: AddressInput) => put<AddressBook>(`/me/addresses/${encodeURIComponent(id)}`, body),
  removeAddress: (id: string) => request<AddressBook>(`/me/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  defaultAddress: (id: string) => post<AddressBook>(`/me/addresses/${encodeURIComponent(id)}/default`, {}),
  orderShipTo: (orderId: string, addressId: string) =>
    post<{ shipTo: OrderShipTo | null }>(`/orders/${encodeURIComponent(orderId)}/ship-to`, { addressId }),
  /** The shop asks the buyer to confirm the address (`ask`), or the buyer confirms it (`confirm`). */
  addressCheck: (orderId: string, action: 'ask' | 'confirm') =>
    post<{ addressCheck: Order['addressCheck'] }>(`/orders/${encodeURIComponent(orderId)}/address-check`, { action }),
  /** The buyer asks the shop to send one order elsewhere, when an offer ties it to their other items. */
  shipToRequest: (orderId: string, addressId: string) =>
    post<{ addressChange: Order['addressChange']; thread: string }>(`/orders/${encodeURIComponent(orderId)}/ship-to/request`, { addressId }),
  /** The shop's yes or no to that request. */
  shipToDecide: (orderId: string, accept: boolean) =>
    post<{ addressChange: Order['addressChange']; shipTo: OrderShipTo | null }>(`/orders/${encodeURIComponent(orderId)}/ship-to/decide`, { accept }),
  shopPlaces: (days: number, storeId?: string) =>
    request<PlacesView>(`/me/insights/places?days=${days}${storeId ? `&store=${encodeURIComponent(storeId)}` : ''}`),

  /* Figmark's money */
  pricing: () => request<Pricing>('/pricing'),
  myFees: () => request<FeesView>('/me/fees'),
  payFees: (amountMinor?: number) =>
    post<{ settlement: FeeSettlement; statement: FeeStatement; locked: boolean }>('/me/fees/pay', amountMinor === undefined ? {} : { amountMinor }),
  myPro: () => request<ProView>('/me/pro'),
  proStatus: (ownerId: string) => request<ProStatus>(`/pro/status?owner=${encodeURIComponent(ownerId)}`),
  buyPro: (months: number) => post<ProView>('/me/pro/buy', { months }),
  checkProCode: (code: string) => post<{ voucher: ProVoucherPreview }>('/me/pro/redeem/check', { code }),
  redeemPro: (code: string) => post<ProView>('/me/pro/redeem', { code }),
  startProTrial: () => post<ProView>('/me/pro/trial', {}),
  storeGifts: (kind: GiverKind, ownerId?: string) =>
    request<GiftsView>(`/me/gifts?kind=${kind}${ownerId ? `&owner=${encodeURIComponent(ownerId)}` : ''}`),
  giveMoney: (body: {
    kind: GiverKind; owner?: string; recipient: string; amountMinor: number; method: GiftMethod; reason: string; reference?: string; orderId?: string;
    /** Credit only: it is a refund, so it never lapses. */
    refund?: boolean;
    /** Credit only, not a refund: how many days it lasts. */
    creditDays?: number;
    /** Direct only: pays back refund credit they hold here, and comes off it. */
    fromCredit?: boolean;
  }) => post<{ gift: StoreGift }>('/me/gifts/give', body),
  giftsReceived: () => request<{ gifts: StoreGift[] }>('/me/gifts/received'),
  answerGift: (id: string, arrived: boolean) => post<{ status: StoreGift['status'] }>(`/me/gifts/${encodeURIComponent(id)}/answer`, { arrived }),
  myStoreCredit: () => request<{ credits: { storeId: string; storeName: string; leftMinor: number }[] }>('/me/store-credit'),
  appealCancels: (text: string) => post<{ flag: CancelFlag }>('/me/cancels/appeal', { text }),
  appealQuote: () => request<{ free: boolean; feeMinor: number; currency: string; managers: number }>('/me/behaviour/appeal'),
  appealStanding: (text: string, attachments: { url: string; caption: string }[]) =>
    post<{ appealed: boolean; free: boolean; reviewer: string; feeMinor: number }>('/me/behaviour/appeal', { text, attachments }),
  shopLoyalty: (ownerId: string, listingId?: string) =>
    request<ShopLoyalty>(`/loyalty/shop/${encodeURIComponent(ownerId)}${listingId ? `?listing=${encodeURIComponent(listingId)}` : ''}`),
  myLoyalty: () => request<{ cards: CardProgress[] }>('/me/loyalty'),
  myLoyaltyCards: () => request<{
    cards: LoyaltyCard[]; stats: Record<string, { holders: number; stamps: number }>; settings: LoyaltySettings; locked: boolean; stampsPerCard: number;
  }>('/me/loyalty/cards'),
  saveLoyaltyCard: (card: Partial<LoyaltyCard>) => post<{ card: LoyaltyCard }>('/me/loyalty/cards/save', card),
  deleteLoyaltyCard: (id: string) => post<{ deleted: string }>(`/me/loyalty/cards/${encodeURIComponent(id)}/delete`, {}),
  loyaltyRewardsOwed: () => request<{ rewards: IssuedReward[] }>('/me/loyalty/rewards'),
  loyaltyPick: (orderId: string, pick: 'offer' | 'reward') =>
    post<{ pick: string }>(`/orders/${encodeURIComponent(orderId)}/loyalty-pick`, { pick }),
  useLoyaltyReward: (id: string) => post<{ used: string }>(`/me/loyalty/rewards/${encodeURIComponent(id)}/use`, {}),

  health: () => request<HealthResponse>('/health'),
  me: () => request<MeResponse>('/auth/me'),

  login: (identifier: string, password: string, otp?: string) =>
    post<LoginResponse>('/auth/login', { identifier, password, ...(otp ? { otp } : {}) }),

  signup: (body: { displayName: string; username?: string; usernameSuggested?: boolean; email: string; password: string; acceptTerms: boolean; captchaToken?: string }) =>
    post<SignupResponse>('/auth/signup', body),

  /** Google's ID token, checked on the server: signs in, or answers `new` until `create` is sent. */
  google: (body: GoogleAuthRequest) => post<GoogleAuthResponse>('/auth/google', body),

  /** Emails a reset code when the account has a confirmed email; answers alike either way. */
  startPasswordReset: (identifier: string) =>
    post<{ sent: boolean; message: string; devCode?: string }>('/auth/reset/start', { identifier }),

  /** Sets a new password with the emailed code, ends every other session, and signs in. */
  confirmPasswordReset: (body: { identifier: string; code: string; password: string; otp?: string }) =>
    post<LoginResponse>('/auth/reset/confirm', body),

  /** Whether a username is still free, asked while it is typed on the sign-up form. */
  usernameAvailable: (name: string, signal?: AbortSignal) =>
    request<{ username: string; available: boolean; reason: string | null }>(
      `/auth/username/${encodeURIComponent(name)}`, { signal }),

  /* Verification: email code, WhatsApp number, Aadhaar Secure QR. */
  verifyStatus: () => send<VerificationStatus>('/verify/status'),
  sendEmailCode: () => post<{ sentTo: string; devCode?: string; status: VerificationStatus }>('/verify/email/send'),
  confirmEmailCode: (code: string) => post<{ status: VerificationStatus }>('/verify/email/confirm', { code }),
  /** Sends a code to a new address; who it is is asked again. */
  startEmailChange: (email: string, proof: OwnerProof) =>
    post<{ sentTo: string; devCode?: string; status: VerificationStatus }>('/verify/email/change', { email, ...proof }),
  confirmEmailChange: (code: string) => post<{ status: VerificationStatus }>('/verify/email/change/confirm', { code }),
  startWhatsApp: () =>
    post<{ link: string; message: string; businessNumber: string; expiresAt: string; status: VerificationStatus }>('/verify/phone/start'),
  changePhone: (phone: string) => post<{ status: VerificationStatus }>('/verify/phone/number', { phone }),
  verifyAadhaar: (qr: string) => post<{ status: VerificationStatus }>('/verify/aadhaar', { qr, consent: true }),
  requestReview: (stuckOn: ReviewStep, note: string) => post<{ status: VerificationStatus }>('/verify/review', { stuckOn, note }),
  /** Send a business registration to be checked for the green tick. */
  requestBusiness: (body: { legalName: string; idKind: BusinessIdKind; idNumber: string; address: string }) =>
    post<{ status: VerificationStatus }>('/verify/business', body),
  withdrawBusiness: () => post<{ status: VerificationStatus }>('/verify/business', { withdraw: true }),
  withdrawReview: () => post<{ status: VerificationStatus }>('/verify/review', { withdraw: true }),
  /** TEMPORARY: the /verify/aadhaar-test page. Saves nothing. */
  testAadhaar: <T>(qr: string, phone: string, email: string) => post<T>('/verify/aadhaar/test', { qr, phone, email }),

  logout: () => post<{ ok: true }>('/auth/logout'),
  /** Ends every session this account has, on every device - this one too. */
  logoutAll: () => post<{ ok: true }>('/auth/logout-all'),

  /** Two-factor sign-in: a new key to add to an authenticator app (who it is is asked again). */
  startMfaSetup: (proof: OwnerProof) => post<{ secret: string; uri: string }>('/me/mfa/setup', proof),
  /** The first code from the new key turns it on; the recovery codes come back once. */
  enableMfa: (code: string) => post<{ recoveryCodes: string[] }>('/me/mfa/enable', { code }),
  disableMfa: (proof: OwnerProof, code: string) => post<{ ok: true }>('/me/mfa/disable', { ...proof, code }),

  /** Changes the password, given the current one. Other devices are signed out; this one stays in. */
  changePassword: (password: string, newPassword: string) => post<{ ok: true }>('/me/password', { password, newPassword }),

  /** The address that downloads everything this account holds, as one JSON file. */
  exportUrl: '/api/me/export',

  /**
   * Deletes this account and what it made, once they confirm it is them. Refused while it owes anybody or a dispute is
   * open; `giveUp` goes ahead although something is still owed to it.
   */
  deleteAccount: (proof: OwnerProof & { giveUp?: boolean }) =>
    post<{ deleted: { user: string; listings: number; lots: number; posts: number } }>('/me/delete', proof),

  feed: (params: Record<string, string | undefined>) => request<FeedResponse>(feedPath(params)),

  /** `from` is where the reader came from, counted against the item's views (never who they are). */
  listing: (id: string, ref?: string | null, from?: string | null) => {
    const query = new URLSearchParams();
    if (ref) query.set('ref', ref);
    if (from) query.set('from', from);
    const suffix = query.toString();
    return request<ListingDetail>(`/listings/${encodeURIComponent(id)}${suffix ? `?${suffix}` : ''}`);
  },
  /**
   * Items like what is in the photo - all of it, or one part when `region` is
   * given. `boxes` are the things the phone found in it, searched with each
   * on its own. The photo is read and dropped, never stored.
   */
  photoSearch: (dataUrl: string, region?: PhotoBox | null, boxes?: PhotoBox[]) =>
    ask<PhotoSearchResponse>('/search/photo', region ? { dataUrl, region } : boxes?.length ? { dataUrl, boxes } : { dataUrl }),
  /** Where the items in a photo already on Figmark are, or were, for sale. */
  photoSales: (url: string, about?: string, by?: string) =>
    ask<PhotoSalesResponse>('/search/photo/sales', { url, about, by }),
  /** The same, with the Product DNA of each thing in it: the photo's own Product DNA page. */
  /** The photo's poster or staff: turn a hidden photo's Product DNA on. */
  addPhotoDna: (url: string) => post<{ photo: { state: string } }>('/dna/photo/add', { url }),
  /** Staff: delete a photo's Product DNA for good, or say it does show products. */
  decidePhotoDna: (url: string, state: 'removed' | 'kept', why?: string) =>
    post<{ photo: { state: string } }>('/ops/photo-dna/decide', { url, state, why }),
  photoDna: (url: string, about?: string, by?: string) =>
    ask<PhotoSalesResponse>('/search/photo/sales', { url, about, by, dna: true }),
  /** The same for several photos at once, answered in order: up to ten. */
  photoSalesMany: (photos: { url: string; about?: string; by?: string }[]) =>
    ask<{ answers: PhotoSalesResponse[] }>('/search/photo/sales', { photos }),
  similar: (id: string) => request<{ listings: FeedListing[]; shop: { handle: string; name: string } | null }>(`/listings/${encodeURIComponent(id)}/similar`),
  affiliateLink: (listingId: string) =>
    post<{ code: string; path: string }>(`/listings/${encodeURIComponent(listingId)}/affiliate-link`, {}),
  openShortLink: async (code: string) => {
    await visitorKnown();
    return request<{ listingId: string }>(`/r/${encodeURIComponent(code)}`);
  },
  myAffiliate: () => request<{ earnings: AffiliateEarning[] }>('/me/affiliate'),
  /** Tell the server something went out of the app, so the share quests count it. */
  logShare: (body: { kind: ShareKind; via: ShareEvent['via']; target?: string | null; storeId?: string | null }) =>
    post<{ ok: true }>('/share/log', body),
  myInvite: () => request<InviteSummary>('/invite/me'),
  openInvite: (code: string, page?: { t: 'item' | 'shop' | 'profile'; id: string } | null, asSeller = false, drive: string | null = null) => {
    const query = new URLSearchParams();
    if (page) { query.set('t', page.t); query.set('id', page.id); }
    if (asSeller) query.set('as', 'seller');
    if (drive) query.set('d', drive);
    const suffix = query.toString();
    return visitorKnown().then(() => request<InviteOpen>(`/i/${encodeURIComponent(code)}${suffix ? `?${suffix}` : ''}`));
  },
  growth: (ownerId: string) => request<ShopQuestBoard>(`/growth/${encodeURIComponent(ownerId)}`),
  /** One quest by id, or every one that is ready with `'all'`. */
  claimGrowth: (ownerId: string, taskId: string | 'all') =>
    post<ShopQuestBoard & { gained: { bumps: number; xp: number; quests: number } }>(
      `/growth/${encodeURIComponent(ownerId)}/claim`, taskId === 'all' ? { all: true } : { taskId },
    ),
  markAffiliatePaid: (orderId: string, reference?: string) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(orderId)}/affiliate-paid`, { reference }),
  createListing: (body: NewListing) => post<{ listing: Listing }>('/listings', body),
  /** Be told when a sold-out item, or one somebody else is paying for, is back - or stop. */
  restockAlert: (id: string, on: boolean) =>
    post<{ on: boolean; count: number; place?: number | null }>(`/listings/${encodeURIComponent(id)}/restock-alert`, { on }),
  like: (id: string) => post<{ liked: boolean }>(`/listings/${encodeURIComponent(id)}/like`),
  /** `quantityWas` is the stock the form showed: the server applies the difference, not the number. */
  editListing: (id: string, body: Partial<NewListing> & { quantityWas?: number }) =>
    post<{ listing: Listing; /** On a private deal: whether its buyer was told in the chat. */ buyerTold?: boolean }>(`/listings/${encodeURIComponent(id)}/edit`, body),
  /** When a private deal was last edited, for its buyer's open page to ask. */
  dealStamp: (id: string) => request<{ editedAt: string | null }>(`/listings/${encodeURIComponent(id)}/deal`),
  expireListing: (id: string) =>
    post<{ expired: boolean }>(`/listings/${encodeURIComponent(id)}/delete`),
  /** Off sale and out of the shop for good. Orders that name it keep it. */
  removeListing: (id: string) =>
    post<{ expired: boolean; removed: boolean }>(`/listings/${encodeURIComponent(id)}/delete`, { remove: true }),
  payMore: (body: { orderIds: string[]; amountMinor: number; reference?: string; screenshot?: string; key?: string }) =>
    post<{ allocation: Allocation; method: PaymentMethod; orders: Order[] }>('/me/purchases/pay', body),
  refundCredit: (id: string, body: {
    creditId?: string; reference?: string; screenshotUrl?: string; message?: string; amountMinor?: number;
    /** Handed back in person: no payout account is needed. */
    inPerson?: boolean;
  } = {}) =>
    post<{ order: Order; sentMinor: number }>(`/orders/${encodeURIComponent(id)}/refund-credit`, body),
  ackCreditRefund: (id: string, received: boolean, creditId?: string) =>
    post<{ order: Order; answeredMinor: number }>(`/orders/${encodeURIComponent(id)}/credit-ack`, { received, creditId }),
  applyCredit: (id: string, body: { creditId: string; targetOrderId: string; amountMinor?: number }) =>
    post<{ source: Order; target: Order; appliedMinor: number }>(`/orders/${encodeURIComponent(id)}/credit-apply`, body),
  startRefund: (id: string, body: {
    amountMinor: number; reason: string; reference?: string; screenshotUrl?: string; message?: string;
    inPerson?: boolean;
  }) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/refund-new`, body),
  /** The shop offers more store credit in place of money an offer made owed back. */
  offerMoreCredit: (id: string, creditId: string, amountMinor: number) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/offer-credit`, { creditId, amountMinor }),
  /** The buyer chooses: that money back as a refund, or the shop's store credit. */
  chooseOfferRefund: (id: string, creditId: string, choice: 'refund' | 'store_credit') =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/offer-choose`, { creditId, choice }),
  /** Reviews this person still owes on recent trades, and deliveries they have yet to confirm. */
  pendingReviews: () => request<PendingReviews>('/me/pending-reviews'),
  myRefunds: () => request<{
    refunds: MyRefund[];
    studioRefunds: { id: string; studio: string; title: string; link: string; refund: StudioRefund }[];
    hasDetails: boolean;
    detailsRequests: { orderId: string; itemName: string; sellerName: string; requestedAt: string }[];
  }>('/me/refunds'),
  myDisputes: () => request<MyDisputesResponse>('/me/disputes'),
  flagDispute: (id: string, body: { subject?: string; reason?: string; reasonCode?: string; evidence?: EvidenceDraft[] }) =>
    post<{ order: Order; dispute: Dispute }>(`/orders/${encodeURIComponent(id)}/flag-dispute`, body),
  holdCredit: (id: string, creditId?: string) =>
    post<{ order: Order; heldMinor: number }>(`/orders/${encodeURIComponent(id)}/credit-hold`, { creditId }),
  myPosts: () => request<{ posts: PostCard[] }>('/me/posts'),
  personPosts: (userId: string, before?: string) => request<{ posts: PostCard[]; total: number; older: string | null }>(
    `/users/${encodeURIComponent(userId)}/posts${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  quest: () => request<{ view: QuestView; autoCollected?: { taskId: string; title: string; xp: number; bumps: number }[] }>('/quest/me'),
  questCheckIn: () => post<QuestResult>('/quest/checkin'),
  questClaim: (taskId: string) => post<QuestResult>('/quest/claim', { taskId }),
  questReveal: () => post<QuestResult>('/quest/reveal'),
  questRepair: () => post<QuestResult>('/quest/repair'),
  boards: () => request<BoardList>('/boards'),
  board: (id: string, season?: string, scope?: BoardScope) => {
    const query = new URLSearchParams();
    if (season) query.set('season', season);
    if (scope && scope !== 'all') query.set('scope', scope);
    const tail = query.toString();
    return request<BoardView>(`/boards/board/${encodeURIComponent(id)}${tail ? `?${tail}` : ''}`);
  },
  boardJoin: (target: { board: string }) => post<{ boards: string[]; joined: BoardInfo }>('/boards/join', target),
  boardLeave: (board: string) => post<{ boards: string[] }>('/boards/leave', { board }),
  collector: (userId: string) => request<CollectorPage>(`/users/${encodeURIComponent(userId)}/collector`),
  learn: () => request<LearnDoc & { customised: boolean }>('/learn'),
  collection: (userId: string) => request<CollectionShelf>(`/users/${encodeURIComponent(userId)}/collection`),
  myCollection: () => request<CollectionShelf & { candidates: CollectionCandidate[] }>('/me/collection'),
  collectionAdd: (orderId: string, groupId?: string | null) =>
    post<CollectionShelf & { item: CollectionItem }>('/me/collection/add', { orderId, groupId }),
  collectionEdit: (orderId: string, changes: { groupId?: string | null; cover?: string; hidden?: string[]; own?: string }) =>
    post<CollectionShelf & { item: CollectionItem }>('/me/collection/edit', { orderId, ...changes }),
  collectionRemove: (orderId: string) => post<CollectionShelf>('/me/collection/remove', { orderId }),
  collectionGroups: (action: 'create' | 'rename' | 'delete', body: { id?: string; name?: string }) =>
    post<CollectionShelf>('/me/collection/groups', { action, ...body }),
  /** Spends a bump point. Out of points, it fails with 409 `no_bumps`. */
  bump: (id: string) => post<{ bumped: boolean; bumpedAt: string; bumps: number; shop: number; own: number; spent: 'shop' | 'own' }>(`/listings/${encodeURIComponent(id)}/bump`),
  comment: (id: string, body: string, replyToId?: string) =>
    post<{ comment: ListingPost }>(`/listings/${encodeURIComponent(id)}/comments`, { body, replyToId }),
  reactToComment: (id: string, commentId: string, kind: ReactionKind | null) =>
    post<Pick<ListingPost, 'reactionCounts' | 'myReaction'>>(
      `/listings/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}/react`, { kind },
    ),
  follow: (sellerId: string) =>
    post<{ following: boolean; followerCount?: number }>(`/sellers/${encodeURIComponent(sellerId)}/follow`)
      .then((result) => { announceFollow(sellerId, result.following); return result; }),
  order: (listingId: string, quantity = 1, via?: string | null, ref?: string | null, fromPost?: { channelId: string; postId: string } | null,
    pieceIds?: string[] | null) =>
    post<{ order: Order }>('/orders', {
      listingId, quantity, via: via ?? undefined, ref: ref ?? undefined, ...(fromPost ? { fromPost } : {}),
      ...(pieceIds?.length ? { pieceIds } : {}),
    }),
  /** The things for sale in one of the seller's photos: a guess for them to correct. */
  detectPieces: (url: string) =>
    post<{ pieces: { label: string | null; boxes: PhotoBox[] }[]; method: 'vision' | 'shape' | 'both' | 'none'; vision: boolean }>(
      '/pieces/detect', { url }),
  /** What the things found in a sale photo make up: one item, copies of one, or different things. */
  analysePieces: (url: string, boxes: PhotoBox[]) =>
    post<{ analysis: PhotoAnalysis }>('/pieces/detect', { url, boxes }),
  /** The seller says a photo the scan saw several things in is one item: check it now, so publishing need not wait. */
  checkOneItem: (url: string, hint: { title?: string; category?: string }) =>
    post<{ ok: true }>('/pieces/detect', { url, check: true, ...hint }),

  /** Join a full pre-order's waitlist, or leave it: the call toggles. */
  toggleWaitlist: (id: string, units = 1) =>
    post<PreOrderRoster>(`/listings/${encodeURIComponent(id)}/waitlist`, { units }),
  /** The seller changes a pre-order's number, date, or what happens when it is short or full. */
  editPreOrder: (id: string, body: { fillThreshold?: number; cutoffAt?: string; whenShort?: PreOrderShortRule; whenFull?: PreOrderFullRule; releaseAt?: string | null; released?: boolean; waitlistPayHours?: number; slipRefund?: boolean }) =>
    post<PreOrderRoster>(`/listings/${encodeURIComponent(id)}/preorder/edit`, body),
  /** The seller's call: go ahead, cancel, extend, or accept / reject somebody on the waitlist. */
  decidePreOrder: (id: string, body:
    | { action: 'proceed' }
    | { action: 'cancel'; reason?: string }
    | { action: 'extend' | 'reopen'; cutoffAt: string }
    | { action: 'admit'; entryId?: string; payDays?: number; units?: number }
    | { action: 'dismiss'; entryId?: string }
    | { action: 'adjust'; entryId: string; units?: number; payDays?: number }) =>
    post<PreOrderRoster>(`/listings/${encodeURIComponent(id)}/preorder/decide`, body),

  activity: () => request<ActivityResponse>('/me/activity'),
  /** Just the seller's own stock - what the Items screen shows, without the rest of the account. */
  /** What the shop must act on now: listings Figmark sent back to fix (shared/listing-fix.ts). */
  attention: (storeId?: string) =>
    request<{ fixes: Listing[] }>(`/me/attention${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  /** The shop's items. `deals` keeps its private deals too, for the Listings shelf only. */
  myListings: (storeId?: string, options: { deals?: boolean } = {}) => {
    const query = new URLSearchParams();
    if (storeId) query.set('store', storeId);
    if (options.deals) query.set('deals', '1');
    const text = query.toString();
    return request<{ listings: Listing[] }>(`/me/listings${text ? `?${text}` : ''}`);
  },
  /** The same change to several listings: each is answered for by name. */
  batchListings: (items: { id: string; edit?: Partial<NewListing> & { quantityWas?: number }; expire?: boolean; remove?: boolean }[]) =>
    inParts(items, (item) => item.id, (part) => post<BatchAnswer>('/me/listings/batch', { items: part })),
  /** "Received" to several claimed payments at once. */
  answerOrders: (ids: readonly string[], action: 'received') =>
    inParts(ids, (id) => id, (part) => post<BatchAnswer>('/me/orders/answer', { ids: part, action })),
  /** Listings started and not yet published, kept with the shop. */
  drafts: (storeId?: string) =>
    request<{ drafts: DraftCard[]; max?: number; keepDays?: number }>(`/me/drafts${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  draft: (id: string, storeId?: string) =>
    request<{ draft: DraftCard & { form: Record<string, unknown> } }>(
      `/me/drafts?id=${encodeURIComponent(id)}${storeId ? `&store=${encodeURIComponent(storeId)}` : ''}`),
  /** `imported`: a spreadsheet row, kept under the import allowance rather than the 5 hand-started drafts. */
  /** `key` names a row of an import, so sending it again keeps the draft it already made. */
  saveDraft: (form: unknown, id?: string | null, storeId?: string, imported = false, key?: string) =>
    post<{ draft: DraftCard }>(`/me/drafts/save${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, { form, ...(id ? { id } : {}), ...(imported ? { imported: true } : {}), ...(key ? { key } : {}) }),
  /** `published` when it became a listing: its photos now belong to that listing. */
  deleteDraft: (id: string, storeId?: string, published = false) =>
    post<{ deleted: string }>(`/me/drafts/${encodeURIComponent(id)}/delete${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`,
      published ? { published: true } : {}),

  myLots: (storeId?: string) =>
    request<LotsResponse>(`/me/lots${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  createLot: (
    body: LotDetails & {
      forwarderUserId?: string; forwarderName?: string; forwarderContact?: string;
      routeId?: string; routeName?: string;
      routeSteps?: {
        id?: string; name: string; description?: string; side?: StepSide; trigger?: StepTrigger;
        stageId?: string; stageName?: string; stageIcon?: StageIcon; locked?: boolean; forward?: boolean;
      }[];
      supplierHandle?: string; handlerUserId?: string; handlerHandle?: string; handlerName?: string;
    },
    /** The shop it is opened in, when it is one you work for. */
    storeId?: string,
  ) => post<{ lot: Lot }>(`/lots${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, body),
  updateLotDetails: (id: string, body: Partial<LotDetails>) =>
    post<{ lot: Lot }>(`/lots/${encodeURIComponent(id)}/details`, body),
  /** A link to this order's journey that opens without an account. */
  trackLink: (orderId: string, fresh = false) => post<{ token: string; path: string }>(`/orders/${encodeURIComponent(orderId)}/track-link`, { fresh }),
  publicTracking: (token: string) => request<PublicTracking>(`/track/${encodeURIComponent(token)}`),
  lotContents: (id: string) => request<LotContents>(`/lots/${encodeURIComponent(id)}/contents`),
  assignToLot: (id: string, listingIds: string[], remove = false) =>
    post<{ changed: number }>(`/lots/${encodeURIComponent(id)}/assign`, { listingIds, remove }),
  setTracking: (id: string, body: { trackingReference?: string; forwarderName?: string; forwarderContact?: string; forwarderUserId?: string }) =>
    post<{ lot: Lot }>(`/lots/${encodeURIComponent(id)}/tracking`, body),

  services: () => request<ServicesHub>('/services'),
  myServices: () => request<MyServicesView>('/me/services'),
  serviceQuests: (kind: StoreKind, ownerId: string) => request<ServiceQuestBoard>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/quests`),
  claimServiceQuest: (kind: StoreKind, ownerId: string, id: string | 'all') =>
    post<ServiceQuestBoard & { gained: { xp: number; quests: number } }>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/quests/claim`, { id }),
  serviceCoach: (kind: StoreKind, ownerId: string) => request<ServiceCoachView>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/coach`),
  serviceCoachTip: (kind: StoreKind, ownerId: string, id: string) =>
    post<{ coachTips: number }>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/coach/tip`, { id }),
  businesses: () => request<{ businesses: BusinessRef[] }>('/me/businesses'),
  setCrewCoach: (kind: BusinessKind, on: boolean) => post<{ kind: BusinessKind; coachCrew: boolean }>('/me/coach/crew', { kind, on }),
  applyStore: (kind: StoreKind, draft: StoreDraft) => post<{ kind: StoreKind; store: StoreCore }>('/me/services/apply', { ...draft, kind }),
  storeConsole: (kind: StoreKind, ownerId: string) =>
    request<StoreConsole>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}`),
  saveStore: (kind: StoreKind, ownerId: string, draft: StoreDraft) =>
    post<StoreConsole>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/save`, draft),
  storeTeam: (kind: StoreKind, ownerId: string, body: { identifier?: string; rights?: StoreRight[]; remove?: string; member?: string; tag?: string }) =>
    post<StoreConsole>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/team`, body),
  storeWork: (kind: StoreKind, ownerId: string) =>
    request<StoreWork>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/work`),
  respondToLot: (ownerId: string, body: { sellerId: string; lotId: string; accept: boolean }) =>
    post<{ acceptance: string }>(`/service-stores/forwarder/${encodeURIComponent(ownerId)}/respond`, body),
  artistAct: (ownerId: string, orderId: string, body: { action: ArtistJobAction; quoteMinor?: number; days?: number; note?: string; photos?: string[]; courier?: string; awb?: string; reference?: string; screenshotUrl?: string }) =>
    post<ArtistJobRow>(`/service-stores/artist/${encodeURIComponent(ownerId)}/jobs/${encodeURIComponent(orderId)}`, body),
  confirmPiece: (ownerId: string, pieceId: string) =>
    post<StoreConsole>(`/service-stores/artist/${encodeURIComponent(ownerId)}/pieces/${encodeURIComponent(pieceId)}/mine`, {}),
  storePage: (kind: StoreKind, slug: string) =>
    request<StorePageView>(`/service-store/${kind}/${encodeURIComponent(slug)}`),
  submitServiceRequest: (kind: StoreKind, ownerId: string, body: {
    subjectId: string; optionId: string | null; planId: string | null; answers: Record<string, unknown>;
    addonIds?: string[]; external?: boolean; quoteId?: string | null;
  }) =>
    post<RequestView>(`/service-store/${kind}/${encodeURIComponent(ownerId)}/requests`, body),
  storeInsights: (kind: StoreKind, ownerId: string) =>
    request<StoreInsightsView>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/insights`),
  searchRoutes: (filters: { from?: string; to?: string; mode?: string; battery?: 'in_device' | 'loose' | null; freeCover?: boolean; door?: boolean }) => {
    const query = new URLSearchParams();
    if (filters.from) query.set('from', filters.from);
    if (filters.to) query.set('to', filters.to);
    if (filters.mode) query.set('mode', filters.mode);
    if (filters.battery) query.set('battery', filters.battery);
    if (filters.freeCover) query.set('freeCover', '1');
    if (filters.door) query.set('door', '1');
    return request<{ routes: RouteMatch[]; countries: { from: string[]; to: string[] } }>(`/service-search/forwarder?${query}`);
  },
  searchStudios: (q: string) =>
    request<{ studios: StudioMatch[]; specialties: string[] }>(`/service-search/artist${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  assignedRequests: () => request<{ requests: RequestRow[] }>('/me/assigned-requests'),
  myServiceStores: () => request<{ stores: ServiceStoreRole[] }>('/me/service-stores'),
  myServiceRequests: () => request<{ requests: RequestRow[] }>('/me/service-requests'),
  myServiceQuotes: () => request<{ quotes: QuoteRow[] }>('/me/service-quotes'),
  storeQuotes: (kind: StoreKind, ownerId: string) =>
    send<{ quotes: QuoteRow[] }>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/quotes`),
  askQuote: (kind: StoreKind, ownerId: string, body: {
    laneId?: string | null; originCountry?: string; destinationCountry?: string; mode?: string;
    what: string; weightKg?: number | null; battery: 'none' | 'in_device' | 'loose'; notes?: string;
  }) => post<QuoteView>(`/service-store/${kind}/${encodeURIComponent(ownerId)}/quotes`, body),
  serviceQuote: (kind: StoreKind, ownerId: string, id: string) =>
    send<QuoteView>(`/service-quotes/${kind}/${encodeURIComponent(ownerId)}/${encodeURIComponent(id)}`),
  actOnQuote: (kind: StoreKind, ownerId: string, id: string, body: {
    action: 'offer' | 'decline' | 'withdraw' | 'accept' | 'reject'; ratePerKgMinor?: number; minChargeKg?: number; volumetricDivisor?: number | null; transitDaysMin?: number; transitDaysMax?: number;
    batteries?: 'all' | 'in_device' | 'none'; note?: string; expiresAt?: string; warehouses?: StoreWarehouse[]; seenAt?: string;
  }) => post<QuoteView & { deleted?: boolean }>(`/service-quotes/${kind}/${encodeURIComponent(ownerId)}/${encodeURIComponent(id)}/act`, body),
  /** A forwarder's custom quote for someone they are chatting with: it lands there as a card. */
  sendQuote: (ownerId: string, body: {
    customer: string; laneId?: string | null; originCountry?: string; destinationCountry?: string; mode?: string; what: string; weightKg?: number | null;
    ratePerKgMinor: number; minChargeKg: number; volumetricDivisor?: number | null; transitDaysMin?: number; transitDaysMax?: number;
    batteries?: 'all' | 'in_device' | 'none'; note?: string; expiresAt: string;
  }) => post<QuoteView & { sentInChat: boolean }>(`/service-store/forwarder/${encodeURIComponent(ownerId)}/quotes/send`, body),
  serviceRequest: (kind: StoreKind, ownerId: string, id: string) =>
    send<RequestView & { store: { name: string; slug: string; accent: string | null; logoUrl: string | null }; team: TeamRow[] }>(
      `/service-requests/${kind}/${encodeURIComponent(ownerId)}/${encodeURIComponent(id)}`),
  actOnServiceRequest: (kind: StoreKind, ownerId: string, id: string, body: {
    action: RequestAction; quoteMinor?: number; days?: number; note?: string; reference?: string; amountMinor?: number;
    courier?: string; awb?: string; stars?: number; text?: string; assigneeId?: string | null;
    weightKg?: number; box?: Dimensions | null; photoUrls?: string[]; added?: { label: string; minor: number }[];
    address?: AddressValue | null; restock?: boolean | null; received?: boolean;
  }) => post<RequestView & { team: TeamRow[] }>(`/service-requests/${kind}/${encodeURIComponent(ownerId)}/${encodeURIComponent(id)}/act`, body),
  /** Everything in hand and the newest finished; `before` reads the finished ones `rest` left out. */
  storeRequests: (kind: StoreKind, ownerId: string, before?: string) =>
    send<{ requests: RequestRow[]; rest: RequestTotals; team: TeamRow[] }>(
      `/service-stores/${kind}/${encodeURIComponent(ownerId)}/requests${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  parcelLots: (ownerId: string) =>
    send<{ lots: ParcelLotView[] }>(`/service-stores/forwarder/${encodeURIComponent(ownerId)}/parcel-lots`),
  makeParcelLot: (ownerId: string, body: { name: string; add: string[] }) =>
    post<{ lots: ParcelLotView[]; lotId: string }>(`/service-stores/forwarder/${encodeURIComponent(ownerId)}/parcel-lots`, body),
  changeParcelLot: (ownerId: string, lotId: string, body: { add?: string[]; remove?: string[]; name?: string; complete?: boolean; arrived?: boolean; stage?: LotStage; text?: string; courier?: string; awb?: string }) =>
    post<{ lots: ParcelLotView[]; lotId: string }>(`/service-stores/forwarder/${encodeURIComponent(ownerId)}/parcel-lots/${encodeURIComponent(lotId)}`, body),
  createPaymentLink: (kind: StoreKind, ownerId: string, body: { title: string; description: string; amountMinor: number; days?: number; subjectId?: string; customer?: string; pieceId?: string }) =>
    post<{ request: ServiceRequest; link: string; sentInChat?: boolean }>(`/service-stores/${kind}/${encodeURIComponent(ownerId)}/links`, body),
  buyPiece: (ownerId: string, pieceId: string, body: { address?: AddressValue | null }) =>
    post<RequestView & { link: string }>(`/service-store/artist/${encodeURIComponent(ownerId)}/pieces/${encodeURIComponent(pieceId)}/buy`, body),
  storeChannel: (kind: StoreKind, ownerId: string, before?: string) =>
    send<ChannelView>(`/service-store/${kind}/${encodeURIComponent(ownerId)}/channel${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  postStoreChannel: (kind: StoreKind, ownerId: string, body: { body: string; asCompany: boolean; announcement: boolean; toSocial?: boolean; photoUrls?: string[] }) =>
    post<{ message: ChannelMessage; post: { channelId: string; id: string } | null }>(`/service-store/${kind}/${encodeURIComponent(ownerId)}/channel`, body),
  deleteStoreChannel: (kind: StoreKind, ownerId: string, id: string) =>
    post<{ ok: true }>(`/service-store/${kind}/${encodeURIComponent(ownerId)}/channel/${encodeURIComponent(id)}/delete`),
  rateStore: (kind: StoreKind, ownerId: string, body: { stars: number; text: string; photoUrls?: string[] }) =>
    post<{ review: { stars: number; text: string; photoUrls?: string[] }; updated: boolean }>(`/service-store/${kind}/${ownerId}/reviews`, body),
  followStore: (kind: StoreKind, ownerId: string, follow: boolean) =>
    post<{ following: boolean; followers: number }>(`/service-store/${kind}/${encodeURIComponent(ownerId)}/follow`, { follow }),
  crewLot: (sellerId: string, lotId: string, role?: string) =>
    request<CrewLotView>(`/me/crew/${encodeURIComponent(sellerId)}/${encodeURIComponent(lotId)}${role ? `?role=${role}` : ''}`),
  /** Move a lot as the forwarder booked on it. */
  forwarderStepLot: (sellerId: string, lotId: string, to: number, extra: { trackingId?: string; shipper?: string; note?: string; undoOf?: string } = {}) =>
    post<{ lot: Lot; ordersUpdated: number; undo?: { id: string; until: string; to: number } }>(
      `/lots/${encodeURIComponent(lotId)}/step?store=${encodeURIComponent(sellerId)}`, { to, ...extra }),
  lotForwarders: (lotId: string) =>
    request<{ weightGrams: number; current: Lot['forwarder']; stores: PublicStore[] }>(`/lots/${encodeURIComponent(lotId)}/forwarders`),
  bookForwarder: (lotId: string, body: { storeOwnerId: string | null; laneId?: string | null; insurancePlanIds?: string[]; trackingReference?: string }) =>
    post<{ lot: Lot }>(`/lots/${encodeURIComponent(lotId)}/forwarder-store`, body),
  orderServices: (orderId: string) => request<OrderServicesView>(`/orders/${encodeURIComponent(orderId)}/services`),
  setInsurance: (orderId: string, planId: string | null) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(orderId)}/insurance`, { planId }),
  commission: (orderId: string, body: { artistId: string; offeringId?: string | null; brief: string; refUrls?: string[] }) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(orderId)}/commission`, body),
  commissionAct: (orderId: string, body: { action: ArtistJobAction; method?: 'protected' | 'direct'; reference?: string; received?: boolean }) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(orderId)}/commission/act`, body),
  serviceDirectory: (kind: ServiceKind, q?: string) =>
    request<ServiceDirectory>(`/services/${encodeURIComponent(kind)}${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  consignments: () => request<{ consignments: ConsignmentRow[] }>('/me/service/consignments'),
  distribution: () => request<{ lots: DistributionRow[] }>('/me/service/distribution'),
  distributionLot: (id: string) =>
    request<DistributionLot>(`/me/service/distribution/${encodeURIComponent(id)}`),
  /** Name the people working a lot: who checks it, and who gets it out. */
  setCrew: (id: string, body: {
    handlerUserId?: string | null; handlerHandle?: string | null; handlerName?: string; handlerContact?: string;
    handlerCity?: string; supplierUserId?: string | null; supplierHandle?: string | null;
    /** Tick keys the seller hands each role, or null for the stock buttons. */
    supplierButtons?: string[] | null; handlerButtons?: string[] | null;
    handlerSeesPayment?: boolean; readyGate?: boolean;
  }) => post<{ lot: Lot }>(`/lots/${encodeURIComponent(id)}/crew`, body),
  /** People to tag on a lot, by name or handle. Never shops. */
  suggestPeople: (q: string) =>
    request<{ people: { id: string; name: string; handle: string }[] }>(`/people/suggest?q=${encodeURIComponent(q)}`),
  /** `step`: a photo of that pressed step; `showTo`: who sees it, the shop's choice. */
  addOrderPhoto: (orderId: string, dataUrl: string, of?: { step?: string; showTo?: PhotoAudience[] }) =>
    post<{ photo: OrderPhoto; photos: OrderPhoto[] }>(`/orders/${encodeURIComponent(orderId)}/photos`, { dataUrl, ...of }),
  showOrderPhoto: (orderId: string, photoId: string, showTo: PhotoAudience[]) =>
    post<{ photos: OrderPhoto[] }>(`/orders/${encodeURIComponent(orderId)}/photos/${encodeURIComponent(photoId)}`, { showTo }),
  removeOrderPhoto: (orderId: string, photoId: string) =>
    post<{ photos: OrderPhoto[] }>(`/orders/${encodeURIComponent(orderId)}/photos/${encodeURIComponent(photoId)}`, { remove: true }),

  routes: (storeId?: string) => request<RoutesResponse>(`/routes${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  stepDays: (sellerId: string) => request<ShopDays>(`/step-days?seller=${encodeURIComponent(sellerId)}`),
  saveRoute: (body: {
    id?: string;
    name: string;
    steps: {
      id?: string; name: string; description?: string; side?: StepSide; trigger?: StepTrigger;
      stageId?: string; stageName?: string; stageIcon?: StageIcon; locked?: boolean; forward?: boolean;
      waitMessage?: string; lastMile?: boolean; button?: string; custom?: boolean; assignee?: StepAssignee; typicalDays?: number;
    }[];
  }) =>
    post<{ route: TrackingRoute; lotsBehind?: number }>('/routes/new', body),
  /** Give every unfinished lot on this route its latest steps. */
  applyRoute: (id: string) =>
    post<{ lotsUpdated: number; lotsFailed?: number; ordersUpdated: number }>(`/routes/${encodeURIComponent(id)}/apply`, {}),
  /** What updating would do, lot by lot, without doing it. */
  previewApplyRoute: (id: string) =>
    post<{ lots: { lotId: string; name: string; number: string; from: string; to: string; buyers: number }[] }>(
      `/routes/${encodeURIComponent(id)}/apply?preview=1`, {}),
  deleteRoute: (id: string) => post<{ deleted: string }>(`/routes/${encodeURIComponent(id)}/delete`, {}),
  lotCandidates: (id: string, q?: string) =>
    request<{ items: CandidateItem[] }>(
      `/lots/${encodeURIComponent(id)}/candidates${q ? `?q=${encodeURIComponent(q)}` : ''}`,
    ),
  addItemsToLot: (id: string, orderIds: string[]) =>
    post<{ added: number; orderIds: string[] }>(`/lots/${encodeURIComponent(id)}/items`, { orderIds }),
  /** Move the lot along its route. Omit `to` for the next step. */
  stepLot: (id: string, body: { to?: number; note?: string; trackingId?: string; shipper?: string; undoOf?: string } = {}) =>
    post<{ lot: Lot; ordersUpdated: number; undo?: UndoOffer & { to: number } }>(`/lots/${encodeURIComponent(id)}/step`, body),
  /** Put the lot on a different ladder, carrying its position across. */
  /** Shut a lot to new orders (prepping for dispatch), or open it again. */
  /** Delete an empty lot; refused with `lot_not_empty` while items are still in it. */
  deleteLot: (id: string) => post<{ deleted: string }>(`/lots/${encodeURIComponent(id)}/delete`, {}),
  closeLot: (id: string, closed: boolean, undoOf?: string) =>
    post<{ lot: Lot; undo?: UndoOffer; undone?: boolean }>(`/lots/${encodeURIComponent(id)}/close`, { closed, ...(undoOf ? { undoOf } : {}) }),
  setLotRoute: (id: string, routeId: string | null, note?: string) =>
    post<{ lot: Lot; ordersUpdated: number }>(`/lots/${encodeURIComponent(id)}/route`, { routeId, note }),
  /** Say something about the lot, at a step, without moving it. Every buyer in it reads it. */
  noteOnLot: (id: string, note: string, at?: number) =>
    post<{ lot: Lot; ordersUpdated: number }>(`/lots/${encodeURIComponent(id)}/note`, { note, at }),
  /** Move one item on its own, or note something about it. Omit `to` to just note. */
  stepItem: (id: string, body: { to?: number; note?: string; at?: number; trackingId?: string; shipper?: string; undoOf?: string }) =>
    post<{ order: Order; undo?: UndoOffer & { to: number } }>(`/orders/${encodeURIComponent(id)}/step`, body),
  /** `history: 'all'` brings what arrived long ago too; without it, `olderCount` says how many were left out. */
  myItems: (options: { history?: 'all' } = {}) =>
    request<{ groups: ItemGroup[]; olderCount?: number }>(`/me/items${options.history ? '?history=all' : ''}`),
  /** Every pre-order waitlist this buyer is on: where they stand, or accepted and when to buy by. */
  myWaitlist: () => request<{ entries: MyWaitlistEntry[] }>('/me/waitlist'),
  /** Every waitlist in the shop that needs the seller: who is waiting, and who was accepted and has not paid. */
  waitlistRequests: (storeId?: string) =>
    request<{ groups: ShopWaitlistGroup[] }>(`/me/waitlist-requests${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  fillingLots: () => request<{ lots: FillingLot[] }>('/showcase/lots'),
  drops: () => request<{ drops: DropCardData[] }>('/showcase/drops'),
  /** Every Spread the word drive running or about to, for Discover's section. */
  spreads: () => request<{ spreads: PostCard[] }>('/social/spreads'),
  drop: (sellerId: string, id: string) =>
    request<{ drop: DropCardData }>(`/showcase/drops/${encodeURIComponent(sellerId)}/${encodeURIComponent(id)}`),
  remindDrop: (sellerId: string, id: string, on: boolean) =>
    post<{ drop: DropCardData }>(`/showcase/drops/${encodeURIComponent(sellerId)}/${encodeURIComponent(id)}/remind`, { on }),

  templates: (storeId?: string) =>
    request<{ templates: PostTemplate[] }>(`/templates${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  saveTemplate: (body: {
    id?: string; name: string; category?: string; attributes?: Record<string, string>; tags?: string[];
    condition?: string | null; sourcing?: string; description?: string; defaultLotId?: string | null;
    preLotSteps?: { name: string; description?: string }[]; preLotName?: string;
    lotRouteId?: string | null; kind?: 'post' | 'power'; terms?: TemplateTerms | null;
  }, storeId?: string) => post<{ template: PostTemplate }>(`/templates/new${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, body),
  deleteTemplate: (id: string, storeId?: string) =>
    post<{ deleted: string }>(`/templates/${encodeURIComponent(id)}/delete${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, {}),
  /** A picture in, a URL out. The browser shrinks it before it gets here. */
  uploadPhoto: (dataUrl: string) => postPhoto<StoredPhoto>('/uploads', dataUrl),
  /** The shop's photo or banner: open to any signed-in account, unlike listing photos. */
  uploadStorefrontPhoto: (dataUrl: string) => post<StoredPhoto>('/me/storefront/photo', { dataUrl }),
  /** Shops whose name or tags match a search. */
  searchShops: (q: string, signal?: AbortSignal) =>
    request<{ shops: ShopCard[] }>(`/shops/search?q=${encodeURIComponent(q)}`, { signal }),
  /** Every shop carrying one tag. */
  shopsByTag: (slug: string) =>
    request<{ tag: { key: string; label: string }; shops: ShopCard[] }>(`/shop-tags/${encodeURIComponent(slug)}`),
  /** Shops to follow, from what this buyer likes and buys. */
  shopsForYou: () => request<{ shops: ShopCard[]; basis: string[] }>('/shops/for-you'),
  /** A shop's tags, most used first, for filling in a listing. */
  shopTags: (id: string) => request<{ tags: string[] }>(`/shops/${encodeURIComponent(id)}/tags`),
  tagInsights: (store?: string) =>
    request<TagInsights>(`/me/tag-insights${store ? `?store=${encodeURIComponent(store)}` : ''}`),
  /** A dispatch region guessed from the connection on the server; null when it cannot tell. */
  regionGuess: () => request<{ region: string | null }>('/me/region-guess'),
  /**
   * Throw away a photo that was picked and then taken out again before saving.
   * Quiet on purpose: the server refuses anything that is not a draft of yours,
   * and a failure only leaves the photo for the operator's scan.
   */
  /** `leaving`: the page is closing, so the request must outlive it. */
  discardPhoto: (url: string, leaving = false) => request<{ discarded: boolean }>('/uploads/discard', {
    method: 'POST', body: JSON.stringify({ url }), ...(leaving ? { keepalive: true } : {}),
  }).catch(() => null),
  /** The card for a Figmark link inside a post - the same one a chat app shows. */
  linkPreview: (path: string) => request<LinkPreview>(`/link-preview?u=${encodeURIComponent(path)}`),
  /** File one order into a lot - an existing one, or one opened here. */
  assignOrderToLot: (id: string, body: { lotId?: string; newLot?: Record<string, unknown>; note?: string }) =>
    post<{ order: Order; lot: Lot }>(`/orders/${encodeURIComponent(id)}/lot`, body),

  orderTracking: (id: string) => request<OrderTracking>(`/orders/${encodeURIComponent(id)}`),
  orderState: (id: string) => request<OrderState>(`/orders/${encodeURIComponent(id)}/state`),
  checkout: (id: string) => request<Checkout>(`/orders/${encodeURIComponent(id)}/checkout`),
  /** Set the item aside for this buyer before they pay the seller directly; answers with where to send the money. */
  holdForPayment: (id: string) =>
    post<{ until: string | null; sellerPayment: SellerPaymentDetails }>(`/orders/${encodeURIComponent(id)}/hold`),
  claimPayment: (id: string, body: { reference: string; screenshot: string | null; plan?: 'full' | 'advance' }) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/claim-payment`, body),
  settleClaim: (id: string, body: { accept: boolean; reason?: string; keepWaiting?: boolean }) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/settle-claim`, body),
  /**
   * The shop's sales book. `ids` asks for just those orders and the rest of
   * their lots (a `partial` answer, merged with `mergeSales`); `history: 'all'`
   * includes finished orders older than the window.
   */
  /** The shop's money: held under Buyer Protection, released, and paid to it directly. */
  payouts: (storeId?: string, days = 30) =>
    request<PayoutsResponse>(`/me/payouts?days=${days}${storeId ? `&store=${encodeURIComponent(storeId)}` : ''}`),
  sales: (storeId?: string, options: { ids?: readonly string[]; history?: 'all' } = {}) => {
    const query = new URLSearchParams();
    if (storeId) query.set('store', storeId);
    if (options.ids?.length) query.set('ids', options.ids.join(','));
    if (options.history) query.set('history', options.history);
    const search = query.toString();
    return request<SalesResponse>(`/me/sales${search ? `?${search}` : ''}`);
  },
  /** The operators' short forms for route buttons. */
  routeWords: () => request<RouteWords>('/route-words'),
  /** The shop coach: what to do next and when, with the counts it read. */
  coach: (storeId?: string) =>
    request<{ signals: CoachSignals; plan: CoachPlan; results: OwnResults | null; learned: { guides: Record<string, number> } }>(`/me/coach${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  /** A rating of one of the coach's answers, or a question Figgy had no answer for: how its answers improve. */
  coachAnswer: (storeId: string, body: { source: string; helpful: boolean } | { missed: string }) =>
    post<{ ok: true; recorded: number }>(`/me/coach/answer?store=${encodeURIComponent(storeId)}`, body),
  /** The coach's AI chat on the site's free keys: the model's raw reply to the last question. */
  coachChat: (storeId: string, turns: { role: 'user' | 'assistant'; content: string }[]) =>
    record<{ text: string; model: string }>(`/me/coach/chat?store=${encodeURIComponent(storeId)}`, { turns }),
  /** "Scan with AI" on the site's free key: the model's raw list of labels and boxes. */
  aiScan: (image: string) => record<{ text: string; model: string }>('/ai/scan', { image }),
  /** The shop's own coach choices: a monthly goal or the daily brief. */
  coachPrefs: (storeId: string, body: { goalMinor: number | null } | { brief: boolean }) =>
    post<{ prefs: CoachPrefsView }>(`/me/coach/prefs?store=${encodeURIComponent(storeId)}`, body),
  /** The shop beside the middle of shops that sell the same kind of thing (Pro). Medians only. */
  coachBench: (storeId: string) =>
    request<CoachBench>(`/me/coach/bench?store=${encodeURIComponent(storeId)}`),
  /** Which coach tips were on screen, or pressed: how the coach learns which ones help. */
  coachEvents: (storeId: string, body: { seen?: string[]; pressed?: string }) =>
    post<{ ok: true; recorded: number }>(`/me/coach/events?store=${encodeURIComponent(storeId)}`, body),
  /** The Sell tab's cards and what is waiting on the shop, in one read. */
  sellDashboard: (storeId?: string) =>
    request<SellDashboard>(`/me/sell/dashboard${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  /** The seller cannot serve an order. Puts the stock and the place back. */
  rejectOrder: (id: string, reason: string) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/reject`, { reason }),
  /** The seller closes a delivered order that is still owed money, saying why. */
  closeOrder: (id: string, reason: string) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/close`, { reason }),

  /** The seller calls off an already-accepted order. */
  /** Takes a never-paid Buy out of the cart; `save` keeps the item on Saved. */
  /** After a release slip, swap the order for a refund - where the seller allows it. */
  slipRefund: (id: string) => post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/slip-refund`),
  /** How many of an item, changed in the cart before it is placed. */
  setCheckoutQuantity: (id: string, quantity: number) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/quantity`, { quantity }),
  discardCheckout: (id: string, save = false) =>
    post<{ removed: string; saved: boolean }>(`/orders/${encodeURIComponent(id)}/discard`, { save }),
  cancelOrder: (id: string, body: { reason: string; message?: string; restock?: boolean; spot?: SpotChoice }) =>
    post<{ order: Order; offered?: number }>(`/orders/${encodeURIComponent(id)}/cancel`, body),
  /** Before the seller cancels a pre-order booking: where its spots could go. */
  freedSpots: (id: string) => request<FreedSpots>(`/orders/${encodeURIComponent(id)}/freed-spots`),
  requestReversalDetails: (id: string, message?: string) =>
    post<{ sent: boolean }>(`/orders/${encodeURIComponent(id)}/reversal/request-details`, { message }),
  confirmReversalDetails: (id: string) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/reversal/confirm-details`, {}),
  submitReversal: (id: string, body: { reference?: string; screenshot?: string; amountMinor?: number }) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/reversal/submit`, body),
  ackReversal: (id: string, received: boolean) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/reversal/ack`, { received }),
  raiseDispute: (id: string) =>
    post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/reversal/dispute`, {}),
  reversalDetails: () => request<{ reversalDetails: BuyerReversalDetails | null }>('/me/reversal-details'),
  saveReversalDetails: (body: {
    method: string; identifier: string; accountName: string; notes?: string; qrCodeUrl?: string;
  }) => post<{ reversalDetails: BuyerReversalDetails | null; answeredRequests: number }>('/me/reversal-details/save', body),

  powerSales: (storeId?: string) =>
    request<{ sales: PowerSaleView[] }>(
      `/power-sales${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`,
    ),
  createPowerSale: (draft: PowerSaleDraft) =>
    post<{ sale: PowerSaleView }>('/power-sales/new', draft),
  stopPowerSale: (id: string, storeId?: string) =>
    post<{ sale: PowerSaleView }>(
      `/power-sales/${encodeURIComponent(id)}/stop${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`,
      {},
    ),
  confirmOrder: (id: string) => post<{ order: Order }>(`/orders/${encodeURIComponent(id)}/confirm`),
  /** The buyer: it has not reached me yet. The seller is told, and the order stays open longer. */
  notReceived: (id: string) => post<{ order: Order; closesAt: string | null }>(`/orders/${encodeURIComponent(id)}/not-received`),
  openDispute: (id: string, body: { reasonCode: string; reason: string; evidence: EvidenceDraft[] }) =>
    post<{ dispute: Dispute }>(`/orders/${encodeURIComponent(id)}/dispute`, body),
  dispute: (id: string) => request<DisputeView>(`/disputes/${encodeURIComponent(id)}`),
  disputeReply: (id: string, body: string, evidence: EvidenceDraft[]) =>
    post<{ dispute: Dispute }>(`/disputes/${encodeURIComponent(id)}/reply`, { body, evidence }),
  disputeOffer: (id: string, body: { kind: SettlementKind; amountMinor?: number; returnItem?: boolean; terms: string }) =>
    post<{ dispute: Dispute }>(`/disputes/${encodeURIComponent(id)}/offer`, body),
  disputeAccept: (id: string, offerId?: string) =>
    post<{ dispute: Dispute; order: Order }>(`/disputes/${encodeURIComponent(id)}/accept`, { offerId }),
  disputeWithdraw: (id: string) =>
    post<{ dispute: Dispute; order: Order }>(`/disputes/${encodeURIComponent(id)}/withdraw`),
  disputeEscalate: (id: string) =>
    post<{ dispute: Dispute; payment: FeePayment }>(`/disputes/${encodeURIComponent(id)}/escalate`),
  /** The manager who made the latest decision closes the disputed order; escalating reopens it. */
  disputeCloseOrder: (id: string) =>
    post<{ dispute: Dispute; order: Order }>(`/disputes/${encodeURIComponent(id)}/close-order`, {}),
  /** The manager who decided against its author takes the disputed review, comment or post down. */
  disputeTakeDown: (id: string) =>
    post<{ dispute: Dispute }>(`/disputes/${encodeURIComponent(id)}/take-down`, {}),
    disputeAgree: (id: string) =>
    post<{ dispute: Dispute; order: Order | null }>(`/disputes/${encodeURIComponent(id)}/agree`),
  disputeRelease: (id: string) =>
    post<{ dispute: Dispute; order: Order }>(`/disputes/${encodeURIComponent(id)}/release`),
  disputeDecide: (id: string, body: { favour: 'raiser' | 'respondent'; reasoning: string; refundMinor?: number | null; sanctions: DisputeSanction[] }) =>
    post<{ dispute: Dispute; order: Order | null }>(`/disputes/${encodeURIComponent(id)}/decide`, body),
  /** Raise a dispute about a review, comment, post or person - paid through the gateway. */
  raiseCommunityDispute: (body: { subject: { type: string; id: string; parentId?: string }; reason: string; evidence: EvidenceDraft[]; reasonCode?: string }) =>
    post<{ dispute: Dispute; payment: FeePayment }>('/disputes', body),
  communityManagers: (against?: string) =>
    request<{ feeMinor: number; currency: string; managers: ManagerOption[] }>(`/community/managers${against ? `?against=${encodeURIComponent(against)}` : ''}`),
  communityCases: () => request<CommunityDesk>('/community/cases'),
  decideCommunityAppeal: (userId: string, outcome: 'restore' | 'keep', note: string) =>
    post<{ decided: string }>(`/community/appeals/${encodeURIComponent(userId)}/decide`, { outcome, note }),
  communityAvailability: (available: boolean) => post<{ available: boolean }>('/community/availability', { available }),
  communityNotices: (forumId?: string | null) =>
    request<{ notices: CommunityNotice[] }>(`/community/notices${forumId ? `?forum=${encodeURIComponent(forumId)}` : ''}`),
  /** Every appointed community manager, for the badge beside their name. Public. */
  communityTeam: () => request<{ managers: CommunityTeamMember[] }>('/community/team'),
  communityStanding: (userId: string) => request<CommunityStanding>(`/community/standing/${encodeURIComponent(userId)}`),
  reviewOrder: (id: string, rating: number, body: string, photoUrls: string[] = []) =>
    post<{ review: Review }>(`/orders/${encodeURIComponent(id)}/review`, { rating, body, photoUrls }),
  editReview: (id: string, rating: number, body: string, photoUrls?: string[]) =>
    put<{ review: Review }>(`/orders/${encodeURIComponent(id)}/review`, { rating, body, photoUrls }),
  /** The buyer's photo of what arrived, posted to the shop's channel. */
  shareUnboxing: (id: string, body: string, photoUrls: string[]) =>
    post<{ post: Post }>(`/orders/${encodeURIComponent(id)}/unboxing`, { body, photoUrls }),
  reviewsAbout: (userId: string) =>
    request<ReviewsAbout>(`/users/${encodeURIComponent(userId)}/reviews`),

  stores: () => request<{ stores: StoreAccess[] }>('/me/stores'),
  shopPulse: (id: string) => request<{ followerCount: number; orderStatus: ShopStatusView }>(`/shops/${encodeURIComponent(id)}/pulse`),
  setShopStatus: (body: { storeId: string; state: ShopStatusView['state']; days?: number }) =>
    post<{ orderStatus: ShopStatusView }>('/me/storefront/orders', body),
  updateManager: (body: {
    storeId?: string;
    identifier: string;
    permissions?: StorePermission[];
    remove?: boolean;
  }) => post<{ managers: StoreManager[] }>('/me/storefront/managers', body),

  lotBoard: (id: string, storeId?: string) =>
    request<LotBoard>(
      `/lots/${encodeURIComponent(id)}/board${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`,
    ),
  /** `checkpoint` is one of the seven, or `custom:<step id>` for a route's own button. */
  /** A message from the shop: these orders are ready to go out once the balance is paid. */
  /** Send the reminder: in the seller's own words when `text` is given. */
  paymentReminder: (orderIds: string[], text?: string) =>
    post<{ sent: true; via: 'message' | 'bell'; thread: string | null }>('/orders/payment-reminder', { orderIds, ...(text ? { text } : {}) }),
  /** What the reminder would say, without sending it: for the seller to read and edit first. */
  paymentReminderDraft: (orderIds: string[]) =>
    post<{ draft: true; text: string; button: { label: string }; owedMinor: number; currency: string; via: 'message' | 'bell'; tooSoon: boolean;
      /** The buyer's number (E.164, or null) and the page the pay button opens, for Send + WhatsApp. */
      whatsapp?: { phone: string | null; payPath: string } }>(
      '/orders/payment-reminder', { orderIds, draft: true }),
  /** The same tick on several orders in one request; each one refused is listed with why. */
  setCheckpoints: (orderIds: readonly string[], checkpoint: OrderCheckpoint | string, on: boolean) =>
    inParts(orderIds, (id) => id, (part) => post<{
      results: ({ id: string; ok: true; order: { id: string; checkpoints: BoardOrder['checkpoints']; status: string } }
        | { id: string; ok: false; error: string; message: string })[];
      done: number;
      failed: number;
    }>('/orders/checkpoints', { orderIds: part, checkpoint, on })),
  /**
   * One customer's orders as one box: "Pack all" (`pack`) puts them in it,
   * "Dispatch box" sends it on one AWB. All or none, with one undo.
   */
  setBox: (orderIds: readonly string[], checkpoint: OrderCheckpoint | string, on: boolean,
    extra: { pack?: boolean; courier?: string; awb?: string; undoOf?: string } = {}) =>
    post<{
      results: ({ id: string; ok: true } | { id: string; ok: false; error: string; message: string })[];
      done: number; failed: number; parcelId: string | null;
      undo?: { id: string; until: string; checkpoint: string; on: boolean };
    }>('/orders/checkpoints', { orderIds, checkpoint, on, together: true, ...extra }),
  setCheckpoint: (orderId: string, checkpoint: OrderCheckpoint | `custom:${string}` | string, on: boolean,
    /** The courier and AWB with a dispatch; `label`, where an item with no lot was received; `photo`, an optional photo of the press as a data URL. */
    shipment?: { courier?: string; awb?: string; label?: string; photo?: string; photoShowTo?: PhotoAudience[] }, undoOf?: string) =>
    post<{
      order: { id: string; checkpoints: BoardOrder['checkpoints'] };
      tally: LotTally;
      undo?: UndoOffer & { checkpoint: string; on: boolean };
    }>(
      `/orders/${encodeURIComponent(orderId)}/checkpoint`,
      { checkpoint, on, ...shipment, ...(undoOf ? { undoOf } : {}) },
    ),

  inbox: () => request<Inbox>('/messages'),
  thread: (handle: string, as?: string, page: { since?: string; before?: string } = {}) => {
    const query = new URLSearchParams();
    if (as) query.set('as', as);
    if (page.since) query.set('since', page.since);
    if (page.before) query.set('before', page.before);
    const tail = query.toString();
    return request<Thread>(`/messages/${encodeURIComponent(handle)}${tail ? `?${tail}` : ''}`);
  },
  blockHandle: (handle: string, block: boolean) =>
    post<{ blocked: boolean }>(`/messages/${encodeURIComponent(handle)}/block`, { block }),
  muteThread: (handle: string, mute: boolean, as?: string) =>
    post<{ muted: boolean }>(`/messages/${encodeURIComponent(handle)}/mute`, { mute, as }),
  sendMessage: (
    handle: string, body: string, as?: string, deal?: Partial<MessageDeal>, replyToId?: string, itemId?: string,
    photos?: string[],
  ) =>
    post<{ message: Message }>(`/messages/${encodeURIComponent(handle)}/send`, {
      body, as, ...(deal ? { deal } : {}), ...(replyToId ? { replyToId } : {}), ...(itemId ? { itemId } : {}),
      ...(photos?.length ? { photos } : {}),
    }),
  /** A message about one order, to the other side of it: it carries a button to the order. */
  messageAboutOrder: (handle: string, body: string, orderId: string) =>
    post<{ message: Message }>(`/messages/${encodeURIComponent(handle)}/send`, { body, orderId }),
  /** A picture for a chat, in: a private name out, with no address of its own. */
  uploadChatPhoto: (dataUrl: string) => postPhoto<{ blobName: string }>('/message-photos', dataUrl),
  discardChatPhoto: (blobName: string) => post<{ discarded: boolean }>('/message-photos/discard', { blobName }).catch(() => null),
  /** Take back a message you sent; its photos are deleted with it. */
  deleteMessage: (handle: string, messageId: string, as?: string) =>
    post<{ deleted: string }>(`/messages/${encodeURIComponent(handle)}/delete`, { messageId, as }),
  /** Where a chat photo is read: through the thread, so only its two ends can. */
  chatPhotoUrl: (handle: string, name: string, as?: string) =>
    `/api/messages/${encodeURIComponent(handle)}/photos/${encodeURIComponent(name)}${as ? `?as=${encodeURIComponent(as)}` : ''}`,
  /** The shop's own items, sold out and expired too, to make a private deal from. */
  dealItems: (handle: string, as: string) =>
    request<{ items: DealItem[] }>(`/messages/${encodeURIComponent(handle)}/items?as=${encodeURIComponent(as)}`),
  reactToMessage: (handle: string, messageId: string, kind: ReactionKind | null, as?: string) =>
    post<{ reactions: { handle: string; kind: ReactionKind }[] }>(
      `/messages/${encodeURIComponent(handle)}/react`, { messageId, kind, as },
    ),
  profile: (handle: string) => request<PublicProfile>(`/u/${encodeURIComponent(handle)}`),
  credit: (userId: string, side: PageSide) =>
    request<Credit>(`/users/${encodeURIComponent(userId)}/credit?side=${side}`),
  pageReviews: (userId: string, side: PageSide) =>
    request<PageReviews>(`/users/${encodeURIComponent(userId)}/page-reviews?side=${side}`),
  /** Dispute somebody else's review or comment, or ask Figmark to validate your own. */
  report: (body: { targetType: ReportTarget; targetId: string; parentId: string; reason: string }) =>
    post<{ report: ContentReport }>('/reports', body),
  /** The shop-wide rules, such as how long protected payments are held. */
  writePageReview: (userId: string, body: { rating: number; body: string; side: PageSide; photoUrls?: string[] }) =>
    post<{ review: PageReview }>(`/users/${encodeURIComponent(userId)}/page-reviews/new`, body),
  saveProfile: (body: { bio?: string; photoUrl?: string; coverUrl?: string; tags?: string[]; firstNameOnly?: boolean }) =>
    post<{ profile: { bio: string; photoUrl: string | null; coverUrl: string | null; tags: string[] } }>('/me/profile', body),
  saveAbout: (body: Partial<Pick<SignupAbout, 'hereTo' | 'interests' | 'pincode' | 'dob' | 'gender'>> & { name?: string }) => post<{ about: SignupAbout }>('/me/about', body),
  setUsername: (username: string) => post<{ username: string }>('/me/username', { username }),

  storefront: () =>
    request<{ storefront: SellerProfile | null; displayName: string }>('/me/storefront'),
  saveStorefront: (body: StorefrontDraft) =>
    post<{ storefront: SellerProfile }>('/me/storefront/save', body),
  insights: (storeId?: string) =>
    request<InsightsResponse>(`/me/insights${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  interest: (storeId?: string) =>
    request<InterestResponse>(`/me/interest${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  market: (storeId?: string) =>
    request<MarketResponse>(`/me/market${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  profitTemplates: (storeId?: string) =>
    request<{ templates: ProfitTemplate[]; starter: CostLine[] }>(
      `/me/profit-templates${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  saveProfitTemplate: (template: Partial<ProfitTemplate>, storeId?: string) =>
    post<{ template: ProfitTemplate; templates: ProfitTemplate[] }>(
      `/me/profit-templates/save${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, template),
  deleteProfitTemplate: (id: string, storeId?: string) =>
    post<{ templates: ProfitTemplate[] }>(
      `/me/profit-templates/${encodeURIComponent(id)}/delete${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, {}),
  costs: (storeId?: string) =>
    request<CostsResponse>(`/me/costs${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  savedCalcs: (storeId?: string) =>
    request<{ calcs: SavedCalc[] }>(`/me/calcs${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  saveCalc: (calc: Partial<SavedCalc>, storeId?: string) =>
    post<{ calc: SavedCalc; calcs: SavedCalc[] }>(`/me/calcs/save${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, calc),
  deleteCalc: (id: string, storeId?: string) =>
    post<{ calcs: SavedCalc[] }>(`/me/calcs/${encodeURIComponent(id)}/delete${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, {}),
  /**
   * Several orders' costs at once - a split supplier payment, an undo. `steps: null` is back to the item's.
   * `book` is the profit book's own selling price and quantity - a figure null is back to the order's; the order never changes.
   */
  saveOrderCostsBatch: (changes: {
    orderId: string;
    pieceId?: string | null;
    steps?: CostStep[] | null;
    book?: { unitPriceMinor?: number | null; quantity?: number | null } | null;
  }[], storeId?: string) =>
    post<{ rows: { rowId: string; orderId: string; own: boolean; steps: CostStep[]; quantity: number; unitPriceMinor: number }[] }>(
      `/me/order-costs${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, { changes }),
  saveCostSheet: (listingId: string, sheet: { templateId: string | null; templateName: string | null; steps: CostStep[] } | null, storeId?: string) =>
    post<{ listingId: string; sheet: ItemCostSheet | null; costMinor: number }>(
      `/me/listings/${encodeURIComponent(listingId)}/cost-sheet${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, { sheet }),
  deep: (storeId?: string) =>
    request<DeepResponse>(`/me/deep${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  salesReport: (days: number, storeId?: string) =>
    request<SalesResponse>(`/me/sales-report?days=${days}${storeId ? `&store=${encodeURIComponent(storeId)}` : ''}`),
  nudge: (body: NudgeRequest, storeId?: string) =>
    post<{ sent: true }>(`/me/nudge${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, body),

  /** Everybody who bought here, the shop's customer summary, and the deeper (Pro) readings. */
  customers: (days: number, storeId?: string) =>
    request<CustomersResponse>(`/me/customers?days=${days}${storeId ? `&store=${encodeURIComponent(storeId)}` : ''}`),
  /** One customer: everything they did with this shop. */
  customer: (buyerId: string, storeId?: string) =>
    request<CustomerPage>(`/me/customers/${encodeURIComponent(buyerId)}${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`),
  /** Asks a customer for their delivery address, once, about all their active orders. */
  askCustomerAddress: (buyerId: string, storeId?: string) =>
    post<{ askedAt: string; opensAt: string; orders: number; missing: number }>(
      `/me/customers/${encodeURIComponent(buyerId)}/address-ask${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, {}),
  /** One short message to a chosen group of customers. */
  messageCustomers: (body: { buyerIds: string[]; text: string; listingId?: string | null }, storeId?: string) =>
    post<GroupMessageResult>(`/me/customers/message${storeId ? `?store=${encodeURIComponent(storeId)}` : ''}`, body),
  /** The Data tab's overview: this period against the last, on time, replies, views and searches. */
  dataOverview: (days: number, storeId?: string) =>
    request<DataOverview>(`/me/data/overview?days=${days}${storeId ? `&store=${encodeURIComponent(storeId)}` : ''}`),

  trending: (as?: string | null) => request<{ posts: PostCard[] }>(`/social/trending${voice(as)}`),
  /** How many followed posts arrived after `since`, for the "new posts" pill. */
  socialHomeNew: (since: string) =>
    request<{ count: number; names: string[] }>(`/social/home/new?since=${encodeURIComponent(since)}`),
  savePost: (channelId: string, postId: string) =>
    post<{ saved: boolean; count: number }>(`/social/posts/${encodeURIComponent(channelId)}/${encodeURIComponent(postId)}/save`),
  savedPosts: (as?: string | null, before?: string) => request<{ posts: PostCard[]; older: string | null }>(
    `/social/saved${voice(as)}${before ? `${voice(as) ? '&' : '?'}before=${encodeURIComponent(before)}` : ''}`),
  hidePost: (channelId: string, postId: string, options: { notInterested?: boolean; scope?: 'author' | 'topic'; undo?: boolean } = {}) =>
    post<{ hidden: boolean }>(`/social/posts/${encodeURIComponent(channelId)}/${encodeURIComponent(postId)}/hide`, options),
  muteFeed: (id: string, on: boolean) => post<{ muted: boolean; count: number }>('/social/mute', { id, on }),
  feedMutes: () => request<{ muted: { id: string; name: string; handle: string | null; shop: boolean }[] }>('/social/mutes'),
  /** What was on screen, in a batch. Fire and forget: a lost batch only means a post counts one view short. */
  seenPosts: (items: SeenEntry[]) => post<{ counted: number }>('/social/seen', { items }),
  followSuggestions: (only?: 'people') => request<{ suggestions: FollowSuggestion[] }>(`/social/suggestions${only ? `?only=${only}` : ''}`),
  weeklyBest: () => request<Leaderboard>('/social/leaderboard'),
  /** Product DNA: the whole page, or where a folded-in one went. */
  dna: (id: string) => request<DnaView | { moved: string }>(`/dna/view/${encodeURIComponent(id)}`),
  /** The products a listing is on: one, or one per named thing in the photo of a lot or a set. */
  dnaOfListing: (id: string) => request<{ dna: DnaSummary | null; items: { piece: string | null; title: string; dna: DnaSummary }[] }>(
    `/dna/of/listing/${encodeURIComponent(id)}`),
  dnaOfPost: (channelId: string, id: string) =>
    request<{ dnas: DnaSummary[]; yours: boolean; card?: boolean }>(`/dna/of/post/${encodeURIComponent(channelId)}/${encodeURIComponent(id)}`),
  dnaOfWant: (buyerId: string, id: string) =>
    request<{ dna: DnaSummary | null; yours: boolean }>(`/dna/of/want/${encodeURIComponent(buyerId)}/${encodeURIComponent(id)}`),
  dnaTrending: (category?: string | null) =>
    request<{ products: DnaSummary[] }>(`/dna/trending${category ? `?category=${encodeURIComponent(category)}` : ''}`),
  dnaSearch: (q: string, listingId?: string, piece?: string | null) => {
    const query = new URLSearchParams({ q });
    if (listingId) query.set('listing', listingId);
    if (listingId && piece) query.set('piece', piece);
    return request<{ products: DnaSummary[] }>(`/dna/search?${query.toString()}`);
  },
  reviewDna: (id: string, body: { rating: number; body: string; photoUrls: string[] }) =>
    post<{ ok: true }>(`/dna/view/${encodeURIComponent(id)}/reviews`, body),
  fixDna: (body: { kind: DnaLinkKind; id: string; partition: string; action: 'remove' | 'move' | 'tag' | 'new'; from?: string; to?: string; piece?: string | null }) =>
    post<{ dna: string | null }>('/dna/fix', body),
  /** Staff: delete a product's DNA for good. */
  deleteDna: (id: string) => post<{ deleted: string }>(`/dna/view/${encodeURIComponent(id)}/delete`, {}),
  mergeDna: (id: string, into: string) => post<{ dna: string }>(`/dna/view/${encodeURIComponent(id)}/merge`, { into }),
  /** Staff: everything on a product and the products that may be it, for the fold and split previews. */
  /** The seller's own listing: what to ask about its product, if anything. */
  dnaCheck: (listingId: string) => request<DnaCheck>(`/dna/check/${encodeURIComponent(listingId)}`),
  /** Which thing in the photo the listing sells (null: every thing in it is the same item). */
  dnaFocus: (listingId: string, box: [number, number, number, number] | null) =>
    post<DnaCheck>(`/dna/check/${encodeURIComponent(listingId)}/focus`, { box }),
  dnaConfirm: (listingId: string) => post<{ ok: true }>(`/dna/check/${encodeURIComponent(listingId)}/confirm`, {}),
  /** Anybody: is this listing on the right product? */
  dnaVote: (listingId: string, right: boolean) => post<{ ok: true; reported: boolean; yes: number | null }>('/dna/vote', { listingId, right }),
  dnaAsk: (dnaId: string, from: string | null = null) =>
    request<{ ask: DnaAsk | null }>(`/dna/view/${encodeURIComponent(dnaId)}/ask${from ? `?from=${encodeURIComponent(from)}` : ''}`),
  /** Staff: the name buyers know the product by. */
  renameDna: (id: string, name: string) => post<{ name: string }>(`/dna/view/${encodeURIComponent(id)}/rename`, { name }),
  manageDna: (id: string) => request<DnaManage>(`/dna/view/${encodeURIComponent(id)}/manage`),
  /** Staff: split some things off a product, onto another or a new one. */
  splitDna: (id: string, body: { links: { kind: DnaLinkKind; id: string; piece: string | null }[]; into?: string | null; name?: string | null }) =>
    post<{ dna: string }>(`/dna/view/${encodeURIComponent(id)}/split`, body),
  /** Follow a product for `days` (up to 90), or stop with null. */
  followDna: (id: string, days: number | null) =>
    post<{ follow: { until: string } | null }>(`/dna/view/${encodeURIComponent(id)}/follow`, { days }),
  /** "I want this": a hunt on the Wanted board for the product, for `days`. */
  wantDna: (id: string, body: { days: number; budgetMinor?: number | null }) =>
    post<{ want: { id: string; buyerId: string; expiresAt: string }; existing: boolean }>(`/dna/view/${encodeURIComponent(id)}/want`, body),
  topicPosts: (slug: string) =>
    request<{ topic: { key: string; label: string }; posts: PostCard[] }>(`/social/topics/${encodeURIComponent(slug)}`),
  /**
   * The Social tab: who you follow - shops and people - newest first, a small
   * page at a time. `kind` cuts it to one kind of post on the server, so a
   * filter finds older posts too, not only the ones already loaded.
   */
  socialFollowing: (options: FollowingQuery = {}) => request<FollowingPage>(followingPath(options)),
  /** The public side, ranked: debates, conversations that took off, and collection flexes. */
  discover: (page = 0, options: { interests?: string[] } = {}) => {
    const query = new URLSearchParams();
    if (page) query.set('page', String(page));
    // A guest has no history; what they opened on this device stands in for it.
    if (options.interests?.length) query.set('interests', options.interests.join(','));
    const tail = query.toString();
    return request<DiscoverResponse>(`/social/discover${tail ? `?${tail}` : ''}`);
  },
  /**
   * The first page of the stream alone, without the lists and rails: it is
   * read in one short wave, so the first posts show without waiting on them.
   */
  discoverStream: (options: { interests?: string[] } = {}) => {
    const query = new URLSearchParams({ stream: '1' });
    if (options.interests?.length) query.set('interests', options.interests.join(','));
    return request<DiscoverStreamPage>(`/social/discover?${query.toString()}`);
  },
  /** The lists and rails alone - the tabs, the topics, the hunts - read beside the stream. */
  discoverLists: () => request<DiscoverResponse>('/social/discover?lists=1&finds=0'),
  /** The finds alone: they read the top of the catalogue, and nothing else should wait for that. */
  discoverFinds: () => request<Pick<DiscoverResponse, 'finds' | 'leaning'>>('/social/discover?finds=1'),
  /** The hunts this person could answer, alone: the column beside Social on a wide screen. */
  discoverHunts: () => request<{ wants: WantRow[] }>('/social/discover?hunts=1'),
  /** The next page of the endless stream, from the cursor the last page gave. */
  discoverMore: (cursor: string) => request<DiscoverStreamPage>(`/social/discover?cursor=${encodeURIComponent(cursor)}`),
  shareable: (as: string) => request<{ listings: ShareableListing[] }>(`/social/shareable${voice(as)}`),
  channels: () => request<{ channels: ChannelRow[]; discover: ChannelRow[] }>('/social/channels'),
  /** `light` is the refresh while a room is open: the posts only, without the shop's item list. */
  channelThread: (id: string, as?: string | null, light = false) => {
    const base = `/social/channels/${encodeURIComponent(id)}${voice(as)}`;
    return request<ChannelThread>(light ? `${base}${base.includes('?') ? '&' : '?'}light=1` : base);
  },
  /** The page of a room before `before`, a thread's or the last page's `older`. */
  channelOlder: (id: string, as: string | null | undefined, before: string) => {
    const base = `/social/channels/${encodeURIComponent(id)}${voice(as)}`;
    return request<RoomPage>(`${base}${base.includes('?') ? '&' : '?'}before=${encodeURIComponent(before)}`);
  },
  /** The light refresh, answered in a line when nothing in the room changed since `since` (a thread's `stamp`). */
  channelSince: (id: string, as: string | null | undefined, since: string) => {
    const base = `/social/channels/${encodeURIComponent(id)}${voice(as)}`;
    return request<ChannelThread | { unchanged: true; stamp: string }>(
      `${base}${base.includes('?') ? '&' : '?'}light=1&since=${encodeURIComponent(since)}`,
    );
  },
  pinPost: (channelId: string, id: string) =>
    post<{ pinned: boolean }>(`${postPath(channelId, id)}/pin`),
  /** Change the words of your own post, or how it is blurred. */
  editPost: (channelId: string, id: string, changes: { body?: string; blur?: PostBlur | null }, as?: string | null) =>
    post<{ card: PostCard }>(`${postPath(channelId, id)}/edit${voice(as)}`, changes),
  /** Mark the comment that answered your question; null takes the mark off. */
  acceptAnswer: (channelId: string, id: string, commentId: string | null, as?: string | null) =>
    post<{ card: PostCard; comments: CommentThread[] }>(`${postPath(channelId, id)}/accept${voice(as)}`, { commentId }),
  createPost: (body: NewPost) => post<{ post: Post }>('/social/posts', body),
  /** Put a photo into a competition: one each, while entries are open. */
  enterContest: (channelId: string, id: string, photoUrl: string, caption: string) =>
    post<{ entryId: string; card: PostCard }>(`${postPath(channelId, id)}/enter`, { photoUrl, caption }),
  /** Take part in a Spread the word: links you share count for you from now. */
  joinSpread: (channelId: string, id: string) =>
    post<{ card: PostCard }>(`/social/posts/${encodeURIComponent(channelId)}/${encodeURIComponent(id)}/spread`, {}),
  /** The Spread the word a shop is running or about to, if any. */
  shopSpread: (shopId: string) => request<{ drive: ShopDrive | null; drives: ShopDrive[] }>(`/social/shops/${encodeURIComponent(shopId)}/spread`),
  guessPrice: (channelId: string, id: string, amountMinor: number) =>
    post<{ guess: GuessView }>(`${postPath(channelId, id)}/guess`, { amountMinor }),
  /** The host's decisions: a shortlist, the winners, a debate's best argument, a prize handed over. */
  judge: (channelId: string, id: string, body: { action: 'shortlist' | 'winners'; entryIds: string[] } | { action: 'best'; commentId: string } | { action: 'sent'; place: number } | { action: 'guess_winner'; userId: string }) =>
    post<{ card: PostCard }>(`${postPath(channelId, id)}/judge`, body),
  myRewards: () => request<{ credits: StoreCredit[]; badges: Badge[] }>('/me/rewards'),
  /** A shop's polls, debates, guesses and competitions, for its Engage screen. */
  shopGames: (storeId: string) => request<{ posts: PostCard[] }>(`/social/shops/${encodeURIComponent(storeId)}/games`),
  socialPost: (channelId: string, id: string, as?: string | null) =>
    request<PostDetail>(`${postPath(channelId, id)}${voice(as)}`),
  react: (channelId: string, id: string, kind: ReactionKind | null, as?: string | null) =>
    post<{ reactions: ReactionSummary }>(`${postPath(channelId, id)}/react${voice(as)}`, { kind }),
  reactors: (channelId: string, id: string) =>
    request<{ reactors: ReactorRow[] }>(`${postPath(channelId, id)}/reactions`),
  commentOnPost: (channelId: string, id: string, body: string, parentId?: string | null, as?: string | null) =>
    post<PostDetail & { comment: string }>(
      `${postPath(channelId, id)}/comments${voice(as)}`, { body, parentId: parentId ?? null },
    ),
  likePostComment: (channelId: string, id: string, commentId: string, as?: string | null) =>
    post<{ liked: boolean; likeCount: number }>(
      `${postPath(channelId, id)}/comments/${encodeURIComponent(commentId)}/like${voice(as)}`,
    ),
  deletePostComment: (channelId: string, id: string, commentId: string, as?: string | null) =>
    post<PostDetail>(`${postPath(channelId, id)}/comments/${encodeURIComponent(commentId)}/delete${voice(as)}`),
  sharePost: (channelId: string, id: string, mode: 'repost' | 'link', body?: string, as?: string | null) =>
    post<{ shareCount: number; repost: PostCard | null }>(`${postPath(channelId, id)}/share${voice(as)}`, { mode, body }),
  votePoll: (channelId: string, id: string, optionId: string, as?: string | null) =>
    post<{ poll: PollView }>(`${postPath(channelId, id)}/vote${voice(as)}`, { optionId }),
  deletePost: (channelId: string, id: string) =>
    post<{ deleted: string }>(`${postPath(channelId, id)}/delete`),
  forums: () => request<ForumsResponse>('/social/forums'),
  joinForum: (id: string, join: boolean) =>
    post<{ forum: ForumRow }>(`/social/forums/${encodeURIComponent(id)}/join`, { join }),
  socialSearch: (q: string) => request<SocialSearchResult>(`/social/search?q=${encodeURIComponent(q)}`),

  wants: (options: { category?: string; q?: string; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (options.category) query.set('category', options.category);
    if (options.q) query.set('q', options.q);
    if (options.limit) query.set('limit', String(options.limit));
    const suffix = query.toString();
    return request<{ wants: WantCard[]; mine: WantCard[]; more: boolean }>(`/wants${suffix ? `?${suffix}` : ''}`);
  },
  postWant: (body: {
    title: string; details: string; category: string;
    budgetMinor: number | null; condition: string | null; photoUrls?: string[];
    /** How long it stays up before it is deleted: 1 to 90 days. */
    days?: number;
  }) => post<{ want: WantCard }>('/wants/new', body),
  // The buyer is on the path because a want is stored under whoever posted it.
  want: (id: string, buyerId: string) =>
    request<WantDetail>(`/wants/${encodeURIComponent(id)}?buyer=${encodeURIComponent(buyerId)}`),
  offerOnWant: (id: string, buyerId: string, body: {
    message: string; listingId?: string | null; priceMinor?: number | null; storeId?: string | null;
  }) => post<{ offerCount: number }>(
    `/wants/${encodeURIComponent(id)}/offers?buyer=${encodeURIComponent(buyerId)}`, body,
  ),
  alsoMe: (id: string, buyerId: string) =>
    post<{ joined: boolean; seekerCount: number }>(
      `/wants/${encodeURIComponent(id)}/me?buyer=${encodeURIComponent(buyerId)}`,
    ),
  notifications: (options: { before?: string | null; category?: NotificationCategory | null } = {}) => {
    const query = new URLSearchParams();
    if (options.before) query.set('before', options.before);
    if (options.category) query.set('category', options.category);
    const qs = query.toString();
    return request<NotificationPage>(`/notifications${qs ? `?${qs}` : ''}`);
  },
  /** The first page again, or word that nothing changed since `since` (a page's `version`). */
  notificationsSince: (since: string | null, category?: NotificationCategory | null) => {
    const query = new URLSearchParams();
    if (category) query.set('category', category);
    if (since) query.set('since', since);
    const qs = query.toString();
    return request<NotificationPage | NotificationsUnchanged>(`/notifications${qs ? `?${qs}` : ''}`);
  },
  /** One by id, several by ids, a whole category, or (nothing given) everything. */
  markNotificationsRead: (which?: string | { ids?: string[]; category?: NotificationCategory }) =>
    post<{ read: number }>('/notifications/read', typeof which === 'string' ? { id: which } : which ?? {}),
  notificationSettings: () => request<{ prefs: NotificationPrefs; whatsappUpdates?: boolean }>('/notifications/settings'),
  saveNotificationSettings: (prefs: Partial<NotificationPrefs> & { whatsappConsent?: true }) =>
    post<{ prefs: NotificationPrefs }>('/notifications/settings/save', prefs),
  pushKey: () => request<{ publicKey: string | null }>('/push/key'),
  pushSubscribe: (subscription: PushSubscriptionJSON) =>
    post<{ ok: true; devices: number }>('/push/subscribe', subscription),
  pushUnsubscribe: (endpoint: string) => post<{ ok: true }>('/push/unsubscribe', { endpoint }),
  pushTest: () => post<{ sent: number }>('/push/test'),
  reportDevice: (body: { id: string; platform: string; browser: string; installed: boolean; push: string }) =>
    record<{ ok: true; onHomeScreen?: boolean }>('/me/device', body),
  closeWant: (id: string, buyerId: string) =>
    post<{ want: WantCard }>(`/wants/${encodeURIComponent(id)}/close?buyer=${encodeURIComponent(buyerId)}`),
  forumMembers: (id: string) => request<ForumMembers>(`/social/forums/${encodeURIComponent(id)}/members`),
  moderateForum: (id: string, body: { action: ForumModAction; user?: string; note?: string; description?: string; rules?: string }) =>
    post<{ forum: ForumRow; member?: ForumMember }>(`/social/forums/${encodeURIComponent(id)}/moderate`, body),
  /** What a shop posted to the feed, newest first; `before` is the `older` of the page before. */
  shopFeed: (id: string, before?: string) =>
    request<{ posts: PostCard[]; older: string | null }>(`/social/shops/${encodeURIComponent(id)}/feed${before ? `?before=${encodeURIComponent(before)}` : ''}`),
  follows: (id: string, kind: 'person' | 'store') =>
    request<{ followers: FollowRow[]; following: FollowRow[] }>(`/users/${encodeURIComponent(id)}/follows?kind=${kind}`),
  blocked: () => request<{ blocked: BlockedRow[] }>('/me/blocked'),
  shopBans: () => request<{ bans: ShopBanRow[] }>('/me/shop-bans'),
  setShopBan: (body: { userId?: string; handle?: string; scopes: BanScope[]; reason?: string }) =>
    post<{ userId: string; scopes: BanScope[] }>('/me/shop-bans', body),
  unblock: (id: string) => post<{ blocked: boolean }>(`/me/blocked/${encodeURIComponent(id)}/unblock`, {}),
  saved: () => request<{ listings: (FeedListing & { gone: boolean })[] }>('/me/saved'),
  /** Favourite shops, forwarders and studios, newest save first. */
  savedStores: () => request<{ stores: SavedStoreCard[] }>('/me/saved-stores'),
  /** Save a shop, forwarder or studio, or let it go. */
  toggleSavedStore: (kind: SavedStoreKind, ownerId: string, save: boolean) =>
    post<{ saved: boolean; key: string }>(`/me/saved-stores/${kind}/${encodeURIComponent(ownerId)}`, { save }),
  createForum: (body: { name: string; description?: string }) =>
    post<{ forum: ForumRow }>('/social/forums/new', body),
  forwarders: (route?: string) =>
    request<{ forwarders: DirectoryForwarder[] }>(`/forwarders${route ? `?route=${encodeURIComponent(route)}` : ''}`),
};

export type { AuthUser, DemoAccount, Listing, Lot, Order, ListingComment };

/* ── The shop's customers and Data overview (customer-routes.ts) ─────────── */

export type CustomerLabel = 'vip' | 'regular' | 'at_risk' | 'one_time' | 'new';
export type CustomerSource = 'affiliate' | 'shared' | 'channel' | 'sale' | 'private' | 'preorder' | 'shop';
type Named = { id: string; who: PartyRef };
type ItemRef = { listingId: string; title: string; photo: string | null; priceMinor: number };

export interface CustomerListRow extends Named {
  orders: number;
  spentMinor: number;
  firstAt: string;
  lastAt: string;
  owedMinor: number;
  label: CustomerLabel;
  isNew: boolean;
  firstSource: CustomerSource;
  reliability: { word: string; tone: 'ok' | 'warn' | 'neutral' };
  saves: number;
  openCheckouts: number;
  follows: boolean;
  nextDueAt: string | null;
  topics: string[];
}

export interface CustomersResponse {
  summary: {
    days: number; customers: number; activeInPeriod: number; newInPeriod: number; returningInPeriod: number;
    repeatRate: number | null; averageOrderMinor: number; followers: number; followersInPeriod: number; owedMinor: number;
    valueCounts: Record<CustomerLabel, number>;
  };
  customers: CustomerListRow[];
  pro: {
    sources: { source: CustomerSource; customers: number; spentMinor: number; averageMinor: number }[];
    path: { step: 'saved' | 'checkout' | 'ordered' | 'paid' | 'delivered' | 'reviewed'; reached: number; stopped: number }[];
    signals: {
      saved: (Named & ItemRef & { at: string })[];
      checkout: (Named & ItemRef & { at: string; orderId: string; clicks: number })[];
      waitlisted: (Named & ItemRef & { at: string; units: number })[];
      wants: (Named & { wantId: string; title: string; budgetMinor: number | null; at: string })[];
    };
    engagement: {
      people: number; buyers: number; boughtAfter: number;
      kinds: { kind: 'votes' | 'comments' | 'entries' | 'guesses' | 'reactions'; people: number; buyers: number; spentMinor: number }[];
      top: (Named & { acts: number; orders: number; spentMinor: number })[];
    };
    matches: (ItemRef & { fits: (Named & { score: number })[] })[];
    benchmark: {
      shops: number;
      onTime: { you: number | null; median: number | null };
      repeat: { you: number | null; median: number | null };
      completed: { you: number; median: number | null };
      followers: { you: number; median: number | null };
    };
    vipCutMinor: number | null;
    now: string;
  };
}

export interface CustomerPage {
  id: string;
  who: PartyRef;
  memberSince: string | null;
  trust?: { score: number; completed: number; disputesLost: number } | null;
  follows: boolean;
  label: CustomerLabel | null;
  orders: number;
  spentMinor: number;
  owedMinor: number;
  firstAt: string | null;
  lastAt: string | null;
  nextDueAt: string | null;
  firstSource: CustomerSource | null;
  reliability: {
    payHours: number | null; paidUp: number; cancelled: number; neverPaid: number; disputes: number; deniedClaims: number;
    word: string; tone: 'ok' | 'warn' | 'neutral';
  };
  interest: { topics: { name: string; weight: number }[]; priceBand: { lowMinor: number; highMinor: number } | null };
  history: {
    orderId: string; itemName: string; photo: string | null; placedAt: string; status: string; paymentStatus: string;
    totalMinor: number; owedMinor: number; punctuality: 'on_time' | 'late' | 'overdue' | 'pending' | 'none'; source: CustomerSource;
    shipTo?: OrderShipTo | null;
    /** Pieces in the order; a bundle counts its parts. */
    pieces?: number;
    addressAskedAt?: string | null;
  }[];
  saves: (ItemRef & { at: string; bought: boolean; live: boolean })[];
  checkouts: { orderId: string; listingId: string; itemName: string; at: string; clicks: number }[];
  waitlist: { listingId: string; title: string; units: number; at: string }[];
  engagement: { votes: number; comments: number; entries: number; guesses: number; reactions: number; firstAt: string } | null;
  reviews: {
    aboutShop: { orderId: string; rating: number; body: string; at: string }[];
    aboutThem: { orderId: string; rating: number; body: string; at: string }[];
  };
  suggestions: (ItemRef & { score: number })[];
}

export interface GroupMessageResult { sent: number; optedOut: number; recent: number; skipped: number; left: number }

export interface DataPeriodFigures {
  revenueMinor: number; orders: number; customers: number; newCustomers: number; views: number; saves: number;
  conversion: number | null; averageOrderMinor: number;
}

export interface DataOrderRow {
  orderId: string; itemName: string; buyerId: string; who: PartyRef; placedAt: string; dueBy: string | null;
  days: number | null; eta: { minDays: number; maxDays: number } | null;
}

export interface DataOverview {
  days: number;
  today: string;
  current: DataPeriodFigures;
  previous: DataPeriodFigures;
  onTime: {
    rate: number | null; onTime: number; late: number; overdue: number; pending: number; measured: number;
    lateOrders: (DataOrderRow & { state: 'late' | 'overdue' })[];
    dueSoon: DataOrderRow[];
    listingsWithoutEta: { listingId: string; title: string }[];
  };
  reply: { claimHours: number | null; claims: number; waitingOverDay: number };
  cancellations: { orders: number; calledOff: number; rate: number | null; turnedDown: number; reasons: { reason: string; count: number }[] };
  views: {
    daily: { day: string; views: number }[];
    bySource: { source: string; views: number }[];
    items: { listingId: string; title: string; photo: string | null; views: number; saves: number; orders: number; conversion: number | null; topSource: string | null }[];
  };
  searches: { matching: { term: string; n: number; empty: number }[]; unmet: { term: string; n: number; empty: number }[] };
  listingsLive: number;
}
