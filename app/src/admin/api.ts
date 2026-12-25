import type { BusinessRegistration, VerificationState } from '@shared/models';
import type { StatsView as CoachStatsView } from '@shared/coach-log';
import type { AnswerView } from '@shared/coach-learn';
import type { CancelFlag, CancelSettings, CancelStats, FeeStatement, Pricing, ProState, ProVoucher } from '@shared/billing';
import type { HealthResponse } from '@shared/contracts';
import type { HabitKind } from '@shared/habits';
import type { BehaviourAppeal, BehaviourDecision, BehaviourKind, BehaviourReview, BehaviourWarning } from '@shared/behaviour';
import type { Dispute, DisputeDecision, DisputeSanction, ManagerRights, FeePayment, ReleaseDuty, ReviewRequest, SellerTrustSignals, TradeOverride, TradeRight, TrustSignals } from '@shared/models';
import type { LearnDoc, LearnTab } from '@shared/learn';
import type { ClaimRecord, ContentReport } from '@shared/moderation';
import type { ListingFix, PhotoReview } from '@shared/listing-fix';

/** One photo the scan saw several things in, what the seller and Figmark made of it, and where it stands now. */
export interface PhotoCaseRow {
  id: string; at: string; listingId: string; sellerId: string; sellerName: string; blob: string; category: string; title: string;
  scanFound: number; seller: 'one_override' | 'pieces' | 'set' | 'copies'; sellerCount: number;
  opinion: { items: number; same: boolean | null; source: 'memory' | 'ai' } | null;
  outcome: 'agreed' | 'accepted' | 'review';
  photos: string[]; review: PhotoReview | null;
  gone: boolean; chargedNow: number; fix: ListingFix | null; paused: boolean;
  check: { id: string; status: string } | null;
  known: { items: number; by: 'auto' | 'operator' } | null;
  sellerFlagged: boolean;
}
import type { DnaReport } from '@shared/dna';
import type { MarketSettings } from '@shared/settings';
import type { SampleRoute } from '@shared/route-samples';
import type { RouteWords } from '@shared/route-words';
import type { RouteStep } from '@shared/routes';
import type { ButtonLibrary } from '@shared/route-buttons';
import type { DeviceFigures } from '@shared/devices';
import type { OpsOverview } from '@shared/overview';
import { ApiRequestError, api as marketplace, type OpsStoreRow } from '../api';
import type { StoreStatus } from '@shared/models';
import type { StoreKind } from '@shared/service-stores';

/**
 * The operations API.
 *
 * Separate from the marketplace client on purpose. Everything here deletes
 * accounts, deletes what people made, or moves money — and a call that can do
 * that should not be one import away from a screen that renders a shop.
 */

export interface AdminUserRow {
  id: string;
  displayName: string;
  username: string | null;
  email: string;
  phone: string | null;
  suspended: boolean;
  createdAt: string;
  store: {
    name: string;
    username: string | null;
    tier: string;
    followerCount: number;
    managers: number;
  } | null;
  managerRights: ManagerRights | null;
  /** Warning signs over the operators' limits at the last check. */
  warnings: BehaviourWarning[];
  /** A warning no operator has decided on yet. */
  needsReview: boolean;
  behaviourReview: BehaviourReview | null;
  behaviourAppeal?: BehaviourAppeal | null;
  buyerTrust: TrustSignals;
  sellerTrust: SellerTrustSignals;
  signInAccount: boolean;
  /** Which of the three checks passed. */
  verified: { email: boolean; phone: boolean; aadhaar: boolean };
  aadhaar: { name: string; last4: string; at: string } | null;
  /** What they may do now: verification, adjusted by any operator decision. */
  canBuy: boolean;
  canSell: boolean;
  tradeOverride: TradeOverride | null;
  /** Asked for a manual review of their verification, and still waiting. */
  reviewRequest: ReviewRequest | null;
  /** A business registration they sent, and where it stands. */
  business: (BusinessRegistration & { status: VerificationState['businessRegistration'] }) | null;
}

export interface EmailProviderUsage {
  name: 'brevo' | 'mailjet' | 'resend';
  today: number;
  dailyLimit: number;
  thisMonth: number;
  monthlyLimit: number | null;
  /** Set when the provider refused for quota today. */
  exhaustedToday: string | null;
}

export interface AdminUserDetail {
  user: AdminUserRow;
  listings: { id: string; title: string; status: string; priceMinor: number; currency: string; lotId: string | null; createdAt: string }[];
  lots: { id: string; name: string; stage: string; status: string }[];
  posts: { id: string; channelId: string; kind: string; body: string; createdAt: string }[];
  orders: { purchases: number; sales: number };
  reviews: { id: string; subjectId: string; rating: number; body: string; revealed: boolean; createdAt: string }[];
  /** Why this account cannot be deleted yet. Empty means it can. */
  blockers: string[];
  /** Each warning sign, counted now, with its limit. */
  behaviour: { kind: BehaviourKind | HabitKind; label: string; hint: string; count: number; limit: number }[];
}

export interface AdminDisputeRow {
  dispute: Dispute;
  itemName: string;
  heldMinor: number;
  currency: string;
  protectionFeeMinor: number;
  raiser: { id: string; name: string } | null;
  respondent: { id: string; name: string } | null;
  buyer: { id: string; name: string; trust: TrustSignals } | null;
  seller: { id: string; name: string; trust: SellerTrustSignals } | null;
  /** The current round: who holds it and by when they decide. */
  round: { n: number; managerId: string; managerName: string; decideBy: string; decided: boolean } | null;
  rounds: number;
  /** The manager on the current round, or the one releasing, is past their deadline. */
  overdue: boolean;
  /** Agreed by all, and waiting on this manager to release the held payment. */
  releasePending: ReleaseDuty | null;
  standing: { favour: DisputeDecision['favour']; finalRound: number; decision: DisputeDecision } | null;
}

/** An action a community manager asked for, waiting for an admin to decide. */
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

/** An account with action requests waiting from more than one dispute. */
export interface RepeatedTarget {
  targetUserId: string;
  targetName: string;
  disputes: number;
  actions: number;
}

/** What an admin may set on a request before approving it. */
export interface ActionChange {
  days?: number;
  severity?: 'light' | 'severe';
  points?: number;
  message?: string;
  forumId?: string | null;
}

/** One operator action, as the audit trail recorded it. */
export interface AuditEntry {
  id: string;
  at: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  target: Record<string, string>;
  detail: unknown;
  status: number;
}

export interface LedgerEntry extends FeePayment {
  reference: string;
  managerId: string | null;
}

/**
 * How long the console will wait before it says so.
 *
 * A cold worker on a serverless host can take seconds to answer, so this is
 * generous. What it must not be is absent: a request with no deadline that
 * never comes back leaves the screen on "Loading…" indefinitely, which reads as
 * a broken page and says nothing about what broke. That cost several rounds of
 * guessing at a fault nobody could see, so the wait is bounded and named.
 */
const TIMEOUT_MS = 20_000;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const abort = new AbortController();
  const deadline = setTimeout(() => abort.abort(), TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      signal: abort.signal,
      ...init,
    });
  } catch (err) {
    if (abort.signal.aborted) {
      throw new ApiRequestError(
        0,
        'timeout',
        `The server did not answer /api${path} within ${TIMEOUT_MS / 1000} seconds.` +
          ' It may still be starting up — try again in a moment.',
      );
    }
    throw new ApiRequestError(0, 'network_error', 'Could not connect. Check your connection and try again.');
  } finally {
    clearTimeout(deadline);
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; message?: string } | null;
    throw new ApiRequestError(
      response.status,
      body?.error ?? 'http_error',
      body?.message ?? `Request failed with status ${response.status}.`,
    );
  }
  return (await response.json()) as T;
}

const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export interface PhotoScan {
  stored: number;
  inUse: number;
  tooNew: number;
  graceHours: number;
  unusedCount: number;
  unusedBytes: number;
  unused: { scope: 'public' | 'private'; name: string; size: number; uploadedAt: string }[];
  storage: { backend: 'azure_blob' | 'memory'; connected: boolean; detail: string };
}

/** One thing waiting on an operator, in plain words. */
export interface ActionItem {
  id: string;
  urgency: 'now' | 'today' | 'soon';
  title: string;
  what: string;
  todo: string;
  link: string;
  button: string;
  at: string | null;
}

export interface ActionCentre {
  at: string;
  items: ActionItem[];
  health: { score: 'good' | 'watch' | 'bad'; items: { label: string; state: 'good' | 'watch' | 'bad'; says: string; todo?: string; link?: string }[] };
  totals: { people: number | null; waiting: number };
  charts: {
    days: number;
    signups: number[] | null;
    warnings: number[] | null;
    decisions: number[] | null;
    alerts: number[] | null;
    disputes: number[] | null;
    moneyMinor: number[] | null;
  };
}

/** A warning the system sent somebody. */
export interface WarningSentRow { id: string; userId: string; name: string; title: string; body: string; at: string }

/** An alert in the console's own inbox. */
export interface OpsAlert {
  id: string;
  kind: 'behaviour' | 'dispute' | 'dna' | 'other';
  title: string;
  body: string;
  link: string;
  at: string;
  read: boolean;
  /** An operator already acted on it. */
  done: boolean;
}

export interface PersonHistory {
  events: { at: string; kind: string; text: string; tone?: 'bad' | 'good' }[];
  summary: {
    purchases: number; sales: number; listings: number; disputesRaised: number; disputesAgainst: number;
    warningsSent: number; averageRating: number | null; signs: { kind: string; label: string; count: number }[];
  };
}

export interface ChatThread { threadId: string; with: string; withHandle: string; asShop: boolean; count: number; last: string; lastAt: string }
export interface ChatLine { id: string; at: string; fromName: string; fromHandle: string; mine: boolean; body: string; photos: number; deal: boolean }

/** A photo whose Product DNA is off, or that the scanner doubted. */
export interface PhotoDnaRow {
  blobName: string;
  url: string;
  state: 'card' | 'none' | 'doubt' | 'removed' | 'kept' | 'added';
  why: string;
  about: string;
  by: string | null;
  at: string;
  decidedBy: string | null;
}

export const admin = {
  me: marketplace.me,
  /** Orders by state, city, locality and PIN across every shop. */
  places: (days: number) => request<import('../api').PlacesView>(`/ops/places?days=${days}`),
  signIn: marketplace.login,
  signOut: marketplace.logout,

  /** One page; pass the `next` of the last page as `cursor` for the one after. */
  users: (query: string, cursor?: string | null) => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (cursor) params.set('cursor', cursor);
    const suffix = params.toString();
    return request<{ users: AdminUserRow[]; total: number; next: string | null }>(`/ops/users${suffix ? `?${suffix}` : ''}`);
  },
  user: (id: string) => request<AdminUserDetail>(`/ops/users/${encodeURIComponent(id)}`),
  suspend: (id: string, suspended: boolean) =>
    post<{ user: AdminUserRow }>(`/ops/users/${encodeURIComponent(id)}/suspend`, { suspended }),
  deleteUser: (id: string) =>
    post<{ deleted: Record<string, unknown> }>(`/ops/users/${encodeURIComponent(id)}/delete`),
  deleteResource: (kind: string, id: string, ownerId: string) =>
    post<{ deleted: Record<string, unknown> }>('/ops/resources/delete', { kind, id, ownerId }),
  /** Which stored photos nothing uses. Read-only; slow on a big database. */
  scanPhotos: (graceHours: number) => post<PhotoScan>('/ops/photos/scan', { graceHours }),
  /** Delete them. Looks again first; `only` narrows it to named photos. */
  cleanupPhotos: (graceHours: number, only?: { scope: 'public' | 'private'; name: string }[]) =>
    post<{ deleted: number; bytes: number; failed: number }>('/ops/photos/cleanup', { graceHours, ...(only ? { only } : {}) }),
  /** Appoint or remove a community manager. Fees are not theirs to set. */
  setManager: (id: string, body: { enabled: boolean }) =>
    post<{ user: AdminUserRow }>(`/ops/users/${encodeURIComponent(id)}/manager`, body),
  /** Today's sends against each free email tier, in the order they are used. */
  emailUsage: () => request<{ providers: EmailProviderUsage[] }>('/ops/email-usage'),
  /** People who cannot finish verifying and asked an operator to look, oldest first. */
  reviews: () => request<{ users: AdminUserRow[] }>('/ops/reviews'),
  /** Business registrations waiting to be checked, oldest first. */
  businessRequests: () => request<{ users: AdminUserRow[] }>('/ops/business-requests'),
  /** Approve a registration (the green tick) or turn it down with a note they are sent. */
  decideBusiness: (id: string, body: { approve: boolean; note: string; askedAt: string }) =>
    post<{ user: AdminUserRow }>(`/ops/users/${encodeURIComponent(id)}/business`, body),
  /** People over a warning-sign limit waiting for a decision, longest waiting first. */
  behaviourReviews: () => request<{ users: (AdminUserRow & { waitingSince: string | null })[] }>('/ops/behaviour-reviews'),
  /** Decide what follows someone's warning signs; anything but no action sends them the note. */
  decideBehaviour: (id: string, body: { decision: BehaviourDecision; note: string }) =>
    post<{ user: AdminUserRow }>(`/ops/users/${encodeURIComponent(id)}/behaviour-review`, body),
  /** Grant, block or hand back to verification: who may buy and who may sell. Answers any review request. */
  setRights: (id: string, body: { buy: TradeRight; sell: TradeRight; reason: string }) =>
    post<{ user: AdminUserRow }>(`/ops/users/${encodeURIComponent(id)}/rights`, body),

  /** Service stores: applications waiting first, then every store. */
  stores: () => request<{ stores: OpsStoreRow[] }>('/ops/stores'),
  reviewStore: (kind: StoreKind, ownerId: string, body: { decision: StoreStatus; note: string }) =>
    post<{ ok: true; status: StoreStatus }>(`/ops/stores/${kind}/${encodeURIComponent(ownerId)}/review`, body),
  /** A demo forwarder and artist with the operator on both teams. Development only. */
  demoStores: () => post<{ stores: { kind: StoreKind; slug: string; ownerId: string; name: string }[] }>('/ops/demo-stores', {}),

  /** Everything waiting on an operator, the health report and the charts. */
  actionCentre: () => request<ActionCentre>('/ops/action-centre'),
  /** The console's own alerts; never an operator's personal notifications. */
  inbox: () => request<{ items: OpsAlert[]; unread: number }>('/ops/inbox'),
  /** Whose warnings wait for a decision, and the warnings lately sent. */
  warnings: () => request<{ waiting: ActionItem[]; sent: WarningSentRow[] }>('/ops/warnings'),
  /** A habit alert looked into, with nothing to decide. */
  inboxDone: (id: string) => post<{ ok: true }>('/ops/inbox/done', { id }),
  /** Mark alerts read for this operator: the ones named, or all. */
  inboxRead: (ids?: string[]) => post<{ ok: true }>('/ops/inbox/read', ids ? { ids } : {}),
  /** What a person has done and what was done about them, newest first. */
  history: (id: string) => request<PersonHistory>(`/ops/users/${encodeURIComponent(id)}/history`),
  chats: (id: string) => request<{ threads: ChatThread[] }>(`/ops/users/${encodeURIComponent(id)}/chats`),
  /** One conversation. Opening it is recorded in the audit trail. */
  chat: (id: string, threadId: string) =>
    request<{ messages: ChatLine[] }>(`/ops/users/${encodeURIComponent(id)}/chats/${encodeURIComponent(threadId)}`),

  /** The first screen: people, activity, queues and money, counted in one request. */
  overview: () => request<OpsOverview>('/ops/overview'),

  /** What the API is actually running on, for the status line. */
  health: () => request<HealthResponse>('/health'),

  disputes: () => request<{ disputes: AdminDisputeRow[] }>('/ops/disputes'),
  /** Hand the current round to another manager: named, or the system's pick by availability. */
  reassign: (id: string, managerId?: string) =>
    post<{ dispute: Dispute }>(`/ops/disputes/${encodeURIComponent(id)}/reassign`, managerId ? { managerId } : {}),
  /** Every action community managers asked for, and the accounts more than one dispute asked about. */
  actions: () => request<{ actions: PendingAction[]; repeated?: RepeatedTarget[] }>('/ops/actions'),
  decideAction: (id: string, body: ActionChange & { approve: boolean; note?: string }) =>
    post<{ action: PendingAction }>(`/ops/actions/${encodeURIComponent(id)}/decide`, body),
  /** Every fee paid through the gateway, with Figmark's commission. */
  audit: (days = 7) => request<{ days: number; entries: AuditEntry[] }>(`/ops/audit?days=${days}`),
  ledger: () => request<{ entries: LedgerEntry[]; totals: { collectedMinor: number; commissionMinor: number; managerShareMinor: number } }>('/ops/ledger'),

  /** The Learn guide, hidden tabs included, and whether it differs from the one that ships. */
  learn: () => request<LearnDoc & { customised: boolean }>('/ops/learn'),
  saveLearn: (tabs: LearnTab[]) => post<LearnDoc & { customised: boolean }>('/ops/learn/save', { tabs }),
  resetLearn: () => post<LearnDoc & { customised: boolean }>('/ops/learn/reset'),
  /** Upload a picture for a guide step; the same store listing photos use. */
  uploadImage: (dataUrl: string) => marketplace.uploadPhoto(dataUrl),

  devices: () => request<DeviceFigures>('/ops/devices'),
  /** How each kind of shop-coach tip is doing across shops: totals only, withheld below a minimum of shops. */
  coach: () => request<CoachStatsView & { answers: AnswerView }>('/ops/coach'),
  /** Marketplace-wide rules and every fee: protection, disputes, escalations, commission. */
  /** The sample routes every shop is offered, and the short forms buttons are drawn with. */
  routeLibrary: () => request<{
    samples: SampleRoute[]; customised: boolean; samplesUpdatedAt: string | null; samplesUpdatedBy: string | null;
    words: RouteWords; wordsUpdatedAt: string | null; wordsUpdatedBy: string | null;
    common: RouteStep[]; commonCustomised: boolean; commonUpdatedAt: string | null; commonUpdatedBy: string | null;
    buttons: ButtonLibrary; buttonsUpdatedAt: string | null; buttonsUpdatedBy: string | null;
  }>('/ops/route-library'),
  /** null puts back the built-in common steps. */
  saveRouteCommon: (steps: RouteStep[] | null) => post<{ steps: RouteStep[] }>('/ops/route-common/save', { steps }),
  saveRouteSamples: (samples: SampleRoute[]) => post<{ samples: SampleRoute[] }>('/ops/route-samples/save', { samples }),
  saveRouteButtons: (library: ButtonLibrary) => post<ButtonLibrary>('/ops/route-buttons/save', library),
  saveRouteWords: (words: RouteWords) => post<RouteWords>('/ops/route-words/save', words),
  pricing: () => request<Pricing>('/ops/pricing'),
  savePricing: (pricing: Partial<Omit<Pricing, 'updatedAt' | 'updatedBy'>>) => post<Pricing>('/ops/pricing/save', pricing),
  vouchers: () => request<{ vouchers: ProVoucher[] }>('/ops/pro/vouchers'),
  makeVouchers: (body: {
    days: number; count?: number; maxUses?: number; expiresAt?: string | null; prefix?: string; code?: string; note?: string; title?: string; details?: string;
  }) =>
    post<{ vouchers: ProVoucher[] }>('/ops/pro/vouchers/make', body),
  toggleVoucher: (code: string) => post<{ ok: true }>(`/ops/pro/vouchers/${encodeURIComponent(code)}/toggle`),
  editVoucher: (code: string, body: { title?: string; details?: string; note?: string }) =>
    post<{ voucher: ProVoucher }>(`/ops/pro/vouchers/${encodeURIComponent(code)}/edit`, body),
  grantPro: (userId: string, days: number) => post<{ pro: ProState }>('/ops/pro/grant', { userId, days }),
  fees: () => request<{
    accounts: { userId: string; name: string; owedMinor: number; overdueMinor: number; locked: boolean; nextDueAt: string | null; checkedAt: string }[];
    earnings: Record<string, { collectedMinor: number; figmarkMinor: number; managerMinor: number; gstMinor: number; count: number }>;
  }>('/ops/fees'),
  refreshFees: (userId: string) => post<{ statement: FeeStatement; locked: boolean }>(`/ops/fees/${encodeURIComponent(userId)}/refresh`),
  waiveFees: (userId: string, body: { amountMinor?: number; note?: string }) =>
    post<{ statement: FeeStatement; locked: boolean }>(`/ops/fees/${encodeURIComponent(userId)}/waive`, body),
  cancels: () => request<{ rows: (CancelStats & { userId: string; name: string; flag: CancelFlag | null })[]; limit: CancelSettings }>('/ops/cancels'),
  decideCancel: (userId: string, decision: 'clear' | 'keep' | 'pause', note?: string) =>
    post<{ flag: CancelFlag }>(`/ops/cancels/${encodeURIComponent(userId)}/decide`, { decision, note }),
  settings: () => request<MarketSettings>('/ops/settings'),
  saveSettings: (settings: Partial<Omit<MarketSettings, 'updatedAt' | 'updatedBy'>>) =>
    post<MarketSettings>('/ops/settings/save', settings),

  /** Disputed reviews and comments, and authors asking for theirs to be validated. */
  reports: () => request<{ reports: (ContentReport & { authorName: string; claimRecord?: ClaimRecord | null; photos?: string[] })[] }>('/ops/reports'),
  photoLearning: () => request<{
    remembered: number; byOperator: number; byCategory: Record<string, number>;
    cases: number; agreed: number; accepted: number; review: number;
    recent: PhotoCaseRow[];
    sellers: ({ id: string; name: string } & ClaimRecord)[];
  }>('/ops/photo-learning'),
  /** Correct what Figmark made of a photo: how many items it really shows. */
  photoCorrect: (listingId: string, items: number, note?: string) =>
    post<{ ok: true; items: number }>(`/ops/photo-cases/${encodeURIComponent(listingId)}/correct`, { items, ...(note ? { note } : {}) }),
  /** The listing is fine as it is: what the seller listed is what the photo shows. */
  photoFine: (listingId: string) =>
    post<{ ok: true; items: number }>(`/ops/photo-cases/${encodeURIComponent(listingId)}/fine`),
  /** Send a listing back to its shop to fix, optionally paused off sale; or withdraw the request. */
  listingFix: (listingId: string, body: { kind: 'items' | 'details'; note: string; pause: boolean } | { cancel: true }) =>
    post<{ listing: unknown }>(`/ops/listings/${encodeURIComponent(listingId)}/fix`, body),
  resolveReport: (id: string, body: { decision: string; note: string }) =>
    post<{ report: ContentReport }>(`/ops/reports/${encodeURIComponent(id)}/resolve`, body),

  /** Listings people said are on the wrong Product DNA. */
  photoDna: () => request<{ photos: PhotoDnaRow[] }>('/ops/photo-dna'),
  decidePhotoDna: (url: string, state: 'removed' | 'kept', why?: string) =>
    post<{ photo: PhotoDnaRow }>('/ops/photo-dna/decide', { url, state, why }),
  dnaReports: () => request<{ reports: (Omit<DnaReport, 'voters'> & { dnaNow: { id: string; name: string } | null })[] }>('/ops/dna-reports'),
  resolveDnaReport: (id: string, status: 'fixed' | 'right' | 'open') =>
    post<{ ok: true }>(`/ops/dna-reports/${encodeURIComponent(id)}/resolve`, { status }),
};

export { ApiRequestError };
