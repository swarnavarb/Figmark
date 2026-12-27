import type { StoreReview, User } from '../../shared/models.js';
import { storeOf, liveLanes, livePlans, liveOfferings, type StoreKind } from '../../shared/service-stores.js';
import {
  standingOf, storeKey, type ChannelMessage, type CustomQuote, type ParcelLot, type ServiceRequest, type StoreFollow,
} from '../../shared/service-work.js';
import {
  emptyStamps, replyTimeWords, serviceHonours, serviceLevel, serviceQuests, serviceTrust,
  type ServiceFacts, type ServiceLevel, type ServiceQuestView, type ServiceRecordView, type ServiceStamps,
} from '../../shared/service-growth.js';
import type { StickerView } from '../../shared/quest.js';
import type { getRepository } from './data/index.js';
export type { ServiceRecordView };
import { forwarderTookLot } from './service-access.js';

/**
 * A forwarder's or a studio's whole record, read once: what its page shows
 * (rating, trust, disputes won and lost), its honours and level, and the dated
 * rows its quests count. The page, the quest board and the coach all read
 * this, so the three never disagree about how the store stands.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Where a forwarder's or studio's own page reviews are kept. */
export const pageReviewSubject = (kind: StoreKind, ownerId: string) => `store:${storeKey(kind, ownerId)}`;

export interface ServiceRecord {
  facts: ServiceFacts;
  stamps: ServiceStamps;
  record: ServiceRecordView;
  honours: StickerView[];
  level: ServiceLevel;
  requests: ServiceRequest[];
  pageReviews: StoreReview[];
  quotes: CustomQuote[];
  lots: ParcelLot[];
  chats: ChannelMessage[];
  followers: number;
  lotsCarried: number;
  commissions: number;
}

const avg = (list: readonly number[]) => (list.length ? Math.round((list.reduce((sum, n) => sum + n, 0) / list.length) * 10) / 10 : null);
const statusAt = (row: ServiceRequest, status: string) => row.history.find((event) => event.status === status)?.at ?? row.updatedAt;

export async function serviceRecord(repository: Repo, owner: User, kind: StoreKind, now = Date.now()): Promise<ServiceRecord> {
  const key = storeKey(kind, owner.id);
  const store = storeOf(owner, kind)!;
  const [requests, chats, quotes, lots, follows, followers, pageReviews, lotsCarried, commissionOrders] = await Promise.all([
    repository.listServiceWork<ServiceRequest>(key, 'request', 2000),
    repository.listServiceWork<ChannelMessage>(key, 'chat', 1000).catch(() => [] as ChannelMessage[]),
    kind === 'forwarder' ? repository.listServiceWork<CustomQuote>(key, 'quote', 1000).catch(() => [] as CustomQuote[]) : Promise.resolve([] as CustomQuote[]),
    kind === 'forwarder' ? repository.listServiceWork<ParcelLot>(key, 'parcel_lot', 1000).catch(() => [] as ParcelLot[]) : Promise.resolve([] as ParcelLot[]),
    repository.listServiceWork<StoreFollow>(key, 'follow', 2000).catch(() => [] as StoreFollow[]),
    repository.countServiceFollowers(key),
    repository.listStoreReviews(pageReviewSubject(kind, owner.id)),
    kind === 'forwarder'
      ? repository.listLotsNaming(owner.id).then((rows) => rows.filter((lot) => lot.forwarder?.forwarderUserId === owner.id && forwarderTookLot(lot)).length).catch(() => 0)
      : Promise.resolve(0),
    kind === 'artist' ? repository.listOrdersCommissionedFrom(owner.id).catch(() => []) : Promise.resolve([]),
  ]);
  const commissions = commissionOrders.filter((order) => order.artistJob?.status === 'completed').length;

  const verifiedStars = requests.map((row) => row.review?.stars).filter((stars): stars is number => typeof stars === 'number');
  const pageStars = pageReviews.map((entry) => entry.rating);
  const all = [...verifiedStars, ...pageStars];
  const standing = standingOf(requests, lotsCarried + commissions);
  const trustRow = store.trust ?? { score: 0, completedTransactions: 0, disputesLost: 0, computedAt: null };
  const disputesLost = trustRow.disputesLost ?? 0;
  const disputesWon = trustRow.disputesWon ?? 0;
  const disputesSettled = trustRow.disputesSettled ?? 0;

  const paid = requests.filter((row) => row.payment?.confirmedAt && !row.refund && row.customerId);
  const perCustomer = new Map<string, number>();
  for (const row of paid) perCustomer.set(row.customerId!, (perCustomer.get(row.customerId!) ?? 0) + 1);
  const delivered = requests.filter((row) => row.status === 'delivered');
  const goodVerified = requests.filter((row) => (row.review?.stars ?? 0) >= 4);
  const started = store.application?.submittedAt ?? owner.createdAt;
  const pieces = kind === 'artist' ? (storeOf(owner, 'artist') as { portfolio?: { soldAt?: string | null }[] } | null)?.portfolio ?? [] : [];

  const facts: ServiceFacts = {
    kind,
    completed: standing.completed,
    rating: avg(all),
    ratingCount: all.length,
    stars: [5, 4, 3, 2, 1].map((value) => all.filter((n) => Math.round(n) === value).length),
    verifiedReviews: verifiedStars.length,
    goodReviews: goodVerified.length,
    fiveStar: verifiedStars.filter((n) => n === 5).length,
    reliability: standing.reliability,
    disputesWon, disputesLost, disputesSettled,
    trust: serviceTrust({ verifiedStars, completed: standing.completed, disputesLost, disputesWon }),
    followers,
    posts: chats.filter((row) => row.voice !== 'visitor').length,
    customers: perCustomer.size,
    repeatCustomers: [...perCustomer.values()].filter((n) => n >= 2).length,
    customersRated: requests.filter((row) => row.customerReview).length,
    ageDays: Math.max(0, Math.floor((now - Date.parse(started)) / 86_400_000)),
    lanes: kind === 'forwarder' ? liveLanes(storeOf(owner, 'forwarder') as never).length : 0,
    coverPlans: kind === 'forwarder' ? livePlans(storeOf(owner, 'forwarder') as never).length : 0,
    quotesSent: quotes.filter((quote) => quote.offer).length,
    quotesAccepted: quotes.filter((quote) => quote.status === 'accepted').length,
    parcelLots: lots.length,
    lotsLanded: lots.filter((lot) => lot.arrivedAt || lot.stage === 'arrived').length,
    lotsCarried,
    kgShipped: delivered.reduce((sum, row) => sum + (row.bill?.weightKg ?? 0), 0),
    offerings: kind === 'artist' ? liveOfferings(storeOf(owner, 'artist') as never).length : 0,
    portfolio: pieces.length,
    piecesSold: requests.filter((row) => row.work === 'piece' && row.payment?.confirmedAt && !row.refund).length,
    commissions: commissions + requests.filter((row) => row.work === 'commission' && row.payment?.confirmedAt && !row.refund).length,
    setup: {
      logo: Boolean(store.logoUrl), cover: Boolean(store.coverUrl), about: (store.description ?? '').trim().length >= 40,
      payment: Boolean(store.payment), username: Boolean(store.handle),
      offer: kind === 'forwarder' ? liveLanes(storeOf(owner, 'forwarder') as never).length > 0 : liveOfferings(storeOf(owner, 'artist') as never).length > 0,
    },
    coachTips: store.coachTips ?? 0,
  };
  const honours = serviceHonours(facts);
  facts.honourSteps = honours.reduce((sum, honour) => sum + ((honour as { reached?: number }).reached ?? 0), 0);

  const stamps = emptyStamps();
  stamps.delivered = delivered.map((row) => ({ at: statusAt(row, 'delivered') }));
  stamps.goodReviews = goodVerified.map((row) => ({ at: row.review!.at }));
  stamps.booked = requests.filter((row) => row.customerId).map((row) => ({ at: row.createdAt }));
  stamps.follows = follows.map((row) => ({ at: row.createdAt }));
  stamps.posts = chats.filter((row) => row.voice !== 'visitor').map((row) => ({ at: row.createdAt }));
  stamps.quotesSent = quotes.filter((quote) => quote.offer).map((quote) => ({ at: quote.offer!.sentAt }));
  stamps.customersRated = requests.filter((row) => row.customerReview).map((row) => ({ at: row.customerReview!.at }));
  stamps.lots = lots.map((lot) => ({ at: lot.createdAt }));
  stamps.pieces = requests.filter((row) => row.work && row.payment?.confirmedAt && !row.refund).map((row) => ({ at: row.payment!.confirmedAt! }));

  // Reply time: from a customer asking - a quote, or a request - to the store's first answer.
  const minutesBetween = (from: string, to: string) => Math.max(0, (Date.parse(to) - Date.parse(from)) / 60_000);
  const replies = [
    ...quotes.filter((quote) => quote.origin !== 'chat' && quote.offer?.sentAt).map((quote) => minutesBetween(quote.createdAt, quote.offer!.sentAt)),
    ...requests.flatMap((row) => {
      if (!row.customerId || row.origin === 'link') return [];
      const first = row.history.find((event) => event.by !== row.customerId && Date.parse(event.at) >= Date.parse(row.createdAt));
      return first ? [minutesBetween(row.createdAt, first.at)] : [];
    }),
  ];

  const level = serviceLevel(facts, store.growth);
  const record: ServiceRecordView = {
    rating: facts.rating,
    ratingCount: facts.ratingCount,
    stars: facts.stars,
    verified: { rating: avg(verifiedStars), count: verifiedStars.length },
    page: { rating: avg(pageStars), count: pageStars.length },
    trust: facts.completed > 0 || verifiedStars.length > 0 || disputesLost > 0 ? facts.trust : null,
    completed: facts.completed,
    reliability: facts.reliability,
    goodRate: verifiedStars.length ? Math.round((facts.goodReviews / verifiedStars.length) * 100) : null,
    disputesWon, disputesLost, disputesSettled,
    repeatCustomers: facts.repeatCustomers,
    customers: facts.customers,
    extra: kind === 'forwarder'
      ? [{ label: 'Lots landed', value: facts.lotsLanded + facts.lotsCarried }, { label: 'Reply time', value: replyTimeWords(replies) }]
      : [{ label: 'Commissions', value: facts.commissions }, { label: 'Pieces sold', value: facts.piecesSold }],
    memberSince: started,
  };
  return { facts, stamps, record, honours, level, requests, pageReviews, quotes, lots, chats, followers, lotsCarried, commissions };
}

/** The store's quest board, from its record. */
export function questsOf(record: ServiceRecord, owner: User, kind: StoreKind, now = Date.now()): ServiceQuestView {
  return serviceQuests(record.facts, record.stamps, storeOf(owner, kind)?.growth, now);
}
