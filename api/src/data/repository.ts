import { createHash } from 'node:crypto';
import type { CustomQuote, ServiceRequest, ServiceWorkDoc } from '../../../shared/service-work.js';
import type { TrackingRoute } from '../../../shared/routes.js';
import type { StoreKind } from '../../../shared/service-stores.js';
import type { ListingDraft, PostTemplate } from '../../../shared/templates.js';
import type { BackendKind, DemoAccount } from '../../../shared/contracts.js';
import type { ViewSource } from '../../../shared/seller-data.js';
import type {
  ClientDevice,
  Dispute, Follow, Forum, SiteContent, WaitlistEntry, Like, Listing, ListingComment, Lot, Message, Order, Post, Notification, PowerSale, Review, StoreReview, User, Want, WantOffer, WantSeeker,
} from '../../../shared/models.js';

export interface BackendStatus {
  connected: boolean;
  database: string | null;
  /** Human-readable explanation, surfaced on the status page. */
  detail: string;
  /**
   * How many accounts in this store can be signed into.
   *
   * Zero is the difference between "that password is wrong" and "this database
   * has no accounts in it yet", which are the same answer to a user typing
   * correct credentials and a very different thing to fix. Null when the store
   * could not be asked.
   */
  signInAccounts: number | null;
  /**
   * Containers the schema declares that the store does not hold.
   *
   * Every feature reading one of these answers 500 and says nothing about why -
   * which is exactly how a missing `messages` container cost two rounds of
   * guessing from the outside. Empty is the healthy case; null means the store
   * has no such concept.
   */
  missingContainers: string[] | null;
}

export interface CatalogQuery {
  sellerId?: string;
  limit?: number;
  /** Free-text match over title, description and tags. */
  search?: string;
  category?: string;
  /**
   * Several categories at once, which is what a broad heading resolves to.
   *
   * Separate from `category` rather than replacing it because they answer
   * different questions - one chip is "sneakers", one heading is "sneakers and
   * streetwear" - and a caller that means one should not have to wrap it in an
   * array to say so.
   */
  categories?: readonly string[];
  condition?: string;
  /** Exact match on the listing's kind of thing within its category ("Hoodie / sweatshirt"). */
  type?: string;
  /** Exact match on a size ("UK 8", "XL"). */
  size?: string;
  /**
   * Any of these authenticity values.
   *
   * A list because the buyer's question is often "the real thing" or "copies",
   * which is several values, not one. Absent means any; an empty list matches
   * nothing, the same way an unknown heading does.
   */
  authenticity?: readonly string[];
  /** See CATALOG_KINDS: how it is sold, not what it is. */
  kind?: string;
  /** See CATALOG_SORTS. Absent means newest first. */
  sort?: string;
  /**
   * Everything this seller has, whatever state it is in.
   *
   * For the operations console, which has to see what an account actually holds
   * before deleting it. Every other caller wants the catalog: active, and not
   * hidden behind a members' window. Deleting an account by way of a filtered
   * list is how a row outlives the account that made it.
   */
  includeHidden?: boolean;
  /**
   * Sold out too, not only active: for a search, which shows what has ended
   * after what can be bought. Still never a draft, an archived item or one
   * hidden behind a members' window.
   */
  withEnded?: boolean;
  /**
   * Leave out what is off sale (see isOffSale) in the store, before the limit is
   * counted: an ended item nobody is shown must not take the place of a live one.
   */
  onSaleOnly?: boolean;
  /** The most an item may cost, in paise. Absent, zero or less means no ceiling. */
  maxPriceMinor?: number;
  /** The least an item may cost, in paise. Absent, zero or less means no floor. */
  minPriceMinor?: number;
}

/**
 * Persistence seam.
 *
 * Two implementations exist: Cosmos DB, and an in-process store used when
 * Cosmos is not configured. Handlers depend on this interface so the app is
 * runnable and demonstrable with no cloud resources attached.
 */
/** What `listOrderFiguresForSeller` reads of each order. */
export const ORDER_FIGURE_FIELDS = [
  'id', 'lotId', 'sellerId', 'buyerId', 'listingId', 'status', 'paymentStatus', 'hold', 'completedAt',
  'protection', 'credits', 'accepted', 'paymentClaim', 'reversal', 'payments', 'detailsCheck',
  'placedAt', 'receivedAt', 'createdAt', 'updatedAt', 'quantity', 'unitPriceMinor', 'currency', 'checkpoints',
  'closure', 'offerDiscountMinor', 'loyaltyOffMinor', 'shippingMinor', 'shippingLater', 'shippingDueAt', 'addOns',
] as const;
export type OrderFigures = Pick<Order, (typeof ORDER_FIGURE_FIELDS)[number]>;
/** What `listOrderPlaces` reads of each order. */
export const ORDER_PLACE_FIELDS = [
  'id', 'sellerId', 'status', 'quantity', 'unitPriceMinor', 'offerDiscountMinor', 'loyaltyOffMinor', 'placedAt', 'shipTo',
] as const;
export type OrderPlaceFacts = Pick<Order, (typeof ORDER_PLACE_FIELDS)[number]>;

/**
 * Which slice of a feed to read. Posts sort newest first, ties by id
 * highest first, so a page edge between two posts written in the same
 * millisecond loses neither (see `postsBefore`).
 */
export interface PostPageOptions {
  /** Older than this time - or, with `beforeId`, at this time with a lower id. */
  before?: string;
  beforeId?: string;
  /** Newer than this time only: what arrived since. */
  after?: string;
  /** Leave out messages that stay in their room, so they cannot crowd a feed page out. */
  feedOnly?: boolean;
}

/** Newest first, then by id highest first: the one order every feed page agrees on. */
export function feedOrder(a: Pick<Post, 'createdAt' | 'id'>, b: Pick<Post, 'createdAt' | 'id'>): number {
  return b.createdAt.localeCompare(a.createdAt) || (b.id < a.id ? -1 : b.id > a.id ? 1 : 0);
}

/** Whether a post falls inside the page `options` describe. */
export function inPage(post: Post, options: PostPageOptions): boolean {
  if (options.feedOnly && (post.reach ?? 'feed') !== 'feed') return false;
  if (options.after && !(post.createdAt > options.after)) return false;
  if (options.before) {
    if (post.createdAt > options.before) return false;
    if (post.createdAt === options.before && (!options.beforeId || post.id >= options.beforeId)) return false;
  }
  return true;
}

/** An email or phone number that is on another account. */
export class IdentifierTakenError extends Error {
  constructor(what = 'email or phone number') {
    super(`That ${what} is already registered.`);
    this.name = 'IdentifierTakenError';
  }
}

export interface Repository {
  readonly backend: BackendKind;

  /** Establish connections and verify reachability. Never throws; sets status. */
  init(): Promise<void>;

  status(): BackendStatus;

  getUserById(id: string): Promise<User | null>;
  /** Resolves an email or phone to its account. */
  getUserByIdentifier(identifier: string): Promise<User | null>;

  /**
   * Creates an account, reserving its identifiers. Throws `IdentifierTakenError`
   * when one is somebody's already; on any other failure nothing is left
   * holding them.
   */
  createUser(user: User): Promise<User>;

  /** Sign-in hints for the mock provider; empty once real auth is in use. */
  listDemoAccounts(): DemoAccount[];

  revokeSession(token: string, expiresAt: Date): Promise<void>;
  isSessionRevoked(token: string): Promise<boolean>;
  /**
   * Adds `by` to a counter shared by every instance, which expires
   * `ttlSeconds` after it was first counted, and returns the new total. `by`
   * of 0 reads it without creating it. Null when the store keeps no shared
   * counters - the in-memory one, which is one instance anyway.
   */
  bumpCounter(id: string, by: number, ttlSeconds: number): Promise<number | null>;

  listUsersByIds(ids: readonly string[]): Promise<User[]>;
  /**
   * Only what a seller card shows, for many accounts at once. The feed draws a
   * card per listing, and the whole account - its sign-in, its game, its
   * settings - was read for each just to name the shop.
   */
  listSellerCardsByIds(ids: readonly string[]): Promise<SellerCardSource[]>;
  listForwarders(): Promise<User[]>;
  listHandlers(): Promise<User[]>;

  listLots(query?: CatalogQuery): Promise<Lot[]>;
  getLot(sellerId: string, lotId: string): Promise<Lot | null>;
  /**
   * Every lot, in any shop, that names this account as its forwarder, handler
   * or supplier. One query across shops, rather than reading each shop's lots
   * in turn - which grew with the whole platform on every crew page open.
   */
  listLotsNaming(userId: string): Promise<Lot[]>;

  /** The Quick Fill templates a shop lists from. */
  listTemplates(sellerId: string): Promise<PostTemplate[]>;
  getTemplate(sellerId: string, templateId: string): Promise<PostTemplate | null>;
  saveTemplate(template: PostTemplate): Promise<PostTemplate>;
  deleteTemplate(sellerId: string, templateId: string): Promise<boolean>;

  /** Listings a shop has started and not yet published, newest first. */
  listListingDrafts(sellerId: string): Promise<ListingDraft[]>;
  getListingDraft(sellerId: string, draftId: string): Promise<ListingDraft | null>;
  saveListingDraft(draft: ListingDraft): Promise<ListingDraft>;
  deleteListingDraft(sellerId: string, draftId: string): Promise<boolean>;
  /** Drafts of every shop first saved before this moment, oldest first: the ones past keeping. */
  listListingDraftsCreatedBefore(beforeIso: string, limit: number): Promise<ListingDraft[]>;

  /** The route templates a shop has written. */
  listRoutes(sellerId: string): Promise<TrackingRoute[]>;
  getRoute(sellerId: string, routeId: string): Promise<TrackingRoute | null>;
  saveRoute(route: TrackingRoute): Promise<TrackingRoute>;
  deleteRoute(sellerId: string, routeId: string): Promise<boolean>;

  /** Sold, bound for a lot, not yet in one. */
  listOrdersAwaitingLot(sellerId: string): Promise<Order[]>;
  /**
   * Move an order into a lot.
   *
   * Its own method because `lotId` is the partition key: a replace would write
   * into a partition the document is not in, so this is a create in the new one
   * and a delete from the old.
   */
  moveOrderToLot(order: Order, fromLotId: string): Promise<Order>;
  listListings(query?: CatalogQuery): Promise<Listing[]>;

  /* Shipment lots (seller-side). */
  createLot(lot: Lot): Promise<Lot>;
  updateLot(lot: Lot): Promise<Lot>;
  /** Every listing tagged into this lot. */
  listListingsInLot(lotId: string): Promise<Listing[]>;
  /**
   * Tags listings into a lot, or clears the tag when lotId is null. Sourcing
   * moves with it: into a lot is an import, out of one is back in hand.
   */
  assignListingsToLot(sellerId: string, listingIds: readonly string[], lotId: string | null): Promise<number>;

  getOrder(id: string): Promise<Order | null>;
  updateOrder(order: Order): Promise<Order>;

  getListing(id: string): Promise<Listing | null>;
  /** Several listings at once, in no promised order; an id with nothing behind it is left out. */
  listListingsByIds(ids: readonly string[]): Promise<Listing[]>;
  /** The orders with these ids, in one read and in no order (see `ordersAt`). */
  listOrdersByIds(ids: readonly string[]): Promise<Order[]>;
  createListing(listing: Listing): Promise<Listing>;
  /** Pushes a listing back up the feed. Returns false when rate-limited. */
  bumpListing(sellerId: string, listingId: string): Promise<boolean>;

  /** The lot manifest: every order line in one lot. */
  listOrdersForLot(lotId: string): Promise<Order[]>;
  listOrdersForBuyer(buyerId: string): Promise<Order[]>;
  /**
   * Every order against one listing.
   *
   * Cross-partition - orders live under their shipment lot - and bounded by
   * how many people bought one item, not by how many orders exist. Read to
   * draw a pre-order's roster, which is the one place the buyers of a single
   * listing are shown as a group.
   */
  listOrdersForListing(listingId: string): Promise<Order[]>;
  /**
   * Writes an order. One already placed moves stock and pre-order fill at
   * once; a checkout (`placedAt: null`) moves nothing until `takeStock`.
   *
   * Every seller-facing list here - by seller, lot, listing, awaiting a lot -
   * leaves checkouts out: pressing Buy is not an order.
   */
  createOrder(order: Order): Promise<Order>;
  /**
   * Moves stock and pre-order fill for a checkout the buyer has just placed.
   * False when there is not enough left - checked in the same write, so two
   * buyers cannot both take the last one.
   */
  takeStock(order: Order): Promise<boolean>;
  /** Removes an order outright. Only for a cart item, which holds no stock. */
  deleteOrder(order: Order): Promise<void>;
  /** One more look at a listing's page. */
  /** One more view, on the listing's total and on today's count for where it came from. */
  countView(listing: Listing, source?: ViewSource): Promise<void>;
  /** A seller's checkouts nobody went ahead with - for insights, never for the order book. */
  listCheckoutDrafts(sellerId: string): Promise<Order[]>;
  /** Every save of any of these items. */
  listLikesForListings(listingIds: readonly string[]): Promise<Like[]>;

  /**
   * Reviews written about one person, newest first.
   *
   * Includes the hidden ones: whether a review may be shown is decided by the
   * caller from the pair, not stored per row, so the store hands over both and
   * the rule stays in one place.
   */
  listReviewsAbout(subjectId: string): Promise<Review[]>;
  /**
   * Opinions left on somebody's page, newest first.
   *
   * Never merged with `listReviewsAbout`: those are earned by a completed
   * trade, these are not, and the whole value of the first number is that the
   * second cannot move it.
   */
  /**
   * The board: open hunts, newest first.
   *
   * Cross-partition, like the catalog, and bounded - a seller scanning for
   * demand reads the recent end of it, not all of history.
   */
  listOpenWants(options?: { category?: string; limit?: number }): Promise<Want[]>;
  listWantsBy(buyerId: string): Promise<Want[]>;
  getWant(id: string, buyerId: string): Promise<Want | null>;
  saveWant(want: Want): Promise<Want>;
  /** A hunt whose id says what it is for: null when it is already there. */
  createWant(want: Want): Promise<Want | null>;
  /** Like `mutatePost`, for a hunt: null when there is no such hunt. */
  mutateWant(id: string, buyerId: string, change: (want: Want) => Want | null): Promise<Want | null>;
  listWantOffers(wantId: string): Promise<WantOffer[]>;
  /** Everybody who put their name to a hunt: to count them, and to tell them. */
  listWantSeekers(wantId: string): Promise<WantSeeker[]>;
  /** Null when they are on it already. */
  createWantSeeker(seeker: WantSeeker): Promise<WantSeeker | null>;
  /**
   * Every hunt this person has put their name to.
   *
   * One query rather than a partition read per card: the board needs to know
   * which of fifty rows the reader is already on, and asking fifty times is
   * fifty times too many.
   */
  listWantIdsSeekingBy(userId: string): Promise<string[]>;
  /** False when it was gone already. */
  deleteWantSeeker(id: string, wantId: string): Promise<boolean>;
  /**
   * Hunts whose time ran out before `beforeIso`, open or closed, oldest first:
   * for the clock that deletes them with everything hanging off them.
   */
  listWantsEndedBefore(beforeIso: string, limit: number): Promise<Want[]>;
  /** Delete one hunt row. Its answers, names and photos are the caller's to delete. */
  deleteWant(id: string, buyerId: string): Promise<void>;
  deleteWantOffer(id: string, wantId: string): Promise<void>;
  /**
   * One pre-order's waitlist, oldest first - waiting, accepted, rejected and
   * bought alike. One partition.
   */
  listWaitlist(listingId: string): Promise<WaitlistEntry[]>;
  /**
   * A forwarder or artist store's work of one type - requests, channel
   * messages, followers - newest first. One partition: the store's. All of
   * them, unless a `limit` says how many of the newest are wanted.
   */
  listServiceWork<T extends ServiceWorkDoc>(storeId: string, type: T['type'], limit?: number, upTo?: string): Promise<T[]>;
  getServiceWork<T extends ServiceWorkDoc>(storeId: string, id: string): Promise<T | null>;
  /**
   * Write one. A document read from here is refused with `StaleWriteError`
   * when somebody else wrote it in between; a new one is written as it is.
   */
  saveServiceWork<T extends ServiceWorkDoc>(doc: T): Promise<T>;
  /** Artworks reserved for a buyer whose time to pay has run out. */
  /** Studio orders cancelled after they were paid for whose money has not been sent back yet: one studio's, or everybody's. */
  listRequestsOwingRefund(ownerId?: string): Promise<ServiceRequest[]>;
  /** The same for commissions on something bought from a shop. */
  listCommissionsOwingRefund(artistId?: string): Promise<Order[]>;
  /** Requests a studio has in hand and gave a number of days for. */
  listStudioWorkInHand(): Promise<ServiceRequest[]>;
  listLapsedPieceHolds(nowIso: string, madeBeforeIso: string, limit: number): Promise<ServiceRequest[]>;
  deleteServiceWork(storeId: string, id: string): Promise<void>;
  /** Every request one customer has made, across stores. */
  listServiceRequestsBy(customerId: string): Promise<ServiceRequest[]>;
  /** Followers of one store, counted rather than read. */
  countServiceFollowers(storeId: string): Promise<number>;
  /** The service stores (`kind:ownerId`) one person follows. */
  listServiceStoresFollowedBy(userId: string): Promise<string[]>;
  /** Open and finished requests assigned to one team member, across every store. */
  listServiceRequestsAssignedTo(userId: string): Promise<ServiceRequest[]>;
  /** Every custom quote one customer asked for, across stores. */
  listServiceQuotesFor(customerId: string): Promise<CustomQuote[]>;
  /** Custom quotes past their expiry, for the clock to delete. */
  listExpiredServiceQuotes(nowIso: string, limit: number): Promise<CustomQuote[]>;
  /** Parcels dispatched to their customer before `beforeIso` and still not delivered: what the delivery clock closes. */
  listShippedServiceRequests(beforeIso: string, limit: number, fromIso?: string): Promise<ServiceRequest[]>;
  /**
   * Pre-orders with a deadline behind them that nobody has acted on yet: the
   * cutoff passed before it went ahead, or the seller's time to decide ran out.
   *
   * What the pre-order clock reconciles. Reconciling one takes it off this
   * list - it closes, goes ahead or waits on the seller - so the list drains.
   */
  listPreOrdersDue(nowIso: string, limit: number): Promise<Listing[]>;
  /**
   * Listings with a stock hold that has lapsed and whose waiting buyers have
   * not been told yet (see shared/stock-holds.ts). Telling them marks the
   * hold, so the list drains.
   */
  listListingsWithLapsedHolds(nowIso: string, limit: number): Promise<Listing[]>;
  saveWaitlistEntry(entry: WaitlistEntry): Promise<WaitlistEntry>;
  /** Like `mutatePost`, for a waitlist place: null when they have left. */
  mutateWaitlistEntry(id: string, listingId: string, change: (entry: WaitlistEntry) => WaitlistEntry | null): Promise<WaitlistEntry | null>;
  deleteWaitlistEntry(id: string, listingId: string): Promise<void>;
  /** The pre-orders this person has a waitlist entry on: one query, across them all. */
  listWaitlistListingIds(userId: string): Promise<string[]>;
  /**
   * Rewrite one listing, whole.
   *
   * One way to write a listing after it exists, because several would drift:
   * this was `updatePreOrder` and the in-memory version copied only the
   * pre-order block across, so a price change made through it was written on
   * Cosmos and silently dropped in every test.
   */
  updateListing(listing: Listing): Promise<Listing>;
  /**
   * Change one listing against what is stored at the moment of writing.
   *
   * `change` is handed the current listing and may be run more than once: if
   * somebody else (a buyer taking stock) wrote it in between, it is read again
   * and the change redone on top, so their write is never undone. Returning
   * null refuses, and nothing is written; null comes back for that or for a
   * listing that is gone.
   */
  changeListing(id: string, sellerId: string, change: (listing: Listing) => Listing | null): Promise<Listing | null>;
  /**
   * A shop's scheduled sales, newest first.
   *
   * One partition. Read by the shop's own console, which advances what it
   * reads, as well as by the clock below.
   */
  listPowerSales(sellerId: string): Promise<PowerSale[]>;
  /**
   * Every sale still to run or running, across all shops, for the clock that
   * advances them whether or not anybody has the console open.
   */
  listLivePowerSales(): Promise<PowerSale[]>;
  getPowerSale(sellerId: string, id: string): Promise<PowerSale | null>;
  savePowerSale(sale: PowerSale): Promise<PowerSale>;
  /** Like `mutatePost`, for a timed sale: a reminder, a stop and the clock can all land at once. */
  mutatePowerSale(sellerId: string, id: string, change: (sale: PowerSale) => PowerSale | null): Promise<PowerSale | null>;
  /** Everything waiting for one person, newest first. */
  /** Newest first; with `before`, only those written before that moment - the next page. */
  listNotifications(userId: string, limit?: number, before?: string): Promise<Notification[]>;
  saveNotification(notification: Notification): Promise<Notification>;
  deleteNotification(userId: string, id: string): Promise<void>;
  /**
   * How many notices one person has and when the newest write to any of them
   * landed, in whole seconds: enough for the bell to tell "nothing changed"
   * from one small read instead of filling a page.
   */
  notificationStamp(userId: string): Promise<{ count: number; lastWriteAt: number }>;
  /**
   * Held notices whose hold ended between `from` and `until`, not yet sent to
   * anybody's devices and not taken back - across everybody, for the clock
   * that sends them. Bounded below so a notice from before push existed is
   * never sent late.
   */
  listHeldNotificationsDue(from: string, until: string): Promise<Notification[]>;
  /** Accounts holding this push endpoint: a browser belongs to whoever signed in on it last. */
  listUsersByPushEndpoint(endpoint: string): Promise<User[]>;
  /**
   * Accounts holding store credit that lapses between the two times and whose
   * owner has not been told yet - for the reminder that rides on app traffic
   * (see credit-reminders.ts). Ids only, at most `limit`.
   */
  listUserIdsWithLapsingCredit(fromIso: string, toIso: string, limit: number): Promise<string[]>;
  /** Accounts holding credit one of these stores gave as a refund: money it still owes them. */
  listUserIdsWithRefundCredit(storeIds: string[]): Promise<string[]>;
  /** Every account's reported devices, for the operators' install figures. */
  listClientDevices(): Promise<Array<{ id: string; clientDevices: ClientDevice[] }>>;
  saveWantOffer(offer: WantOffer): Promise<WantOffer>;
  /** Null when this answer is there already. */
  createWantOffer(offer: WantOffer): Promise<WantOffer | null>;
  listStoreReviews(subjectId: string): Promise<StoreReview[]>;
  saveStoreReview(review: StoreReview): Promise<StoreReview>;
  /** Both sides' reviews of one order — at most two, and usually fewer. */
  listReviewsForOrder(orderId: string): Promise<Review[]>;
  /** Every trade review one person wrote. */
  listReviewsByAuthor(authorId: string): Promise<Review[]>;
  /** Every page review one person wrote. */
  listStoreReviewsByAuthor(authorId: string): Promise<StoreReview[]>;
  /** Null when one with this id is already there: ids are per order and writer. */
  createReview(review: Review): Promise<Review | null>;
  updateReview(review: Review): Promise<Review>;

  /** Null when there is one by this id already: the id is what makes a dispute one of a kind (`stableId`). */
  createDispute(dispute: Dispute): Promise<Dispute | null>;
  /** Takes back a dispute nobody was told of or charged for, because its order would not have it. */
  deleteDispute(orderId: string, id: string): Promise<void>;
  getDispute(orderId: string, id: string): Promise<Dispute | null>;
  /** By id alone, for a link into one: the order it belongs to is on the row. */
  getDisputeById(id: string): Promise<Dispute | null>;
  /** Writes whatever is there, unchecked. For fixtures: anything two people can touch goes through `saveDisputeIfVersion`. */
  updateDispute(dispute: Dispute): Promise<Dispute>;
  /**
   * Saves only if the stored copy is still at `expectedVersion`; null when
   * somebody else wrote in between. The caller sets the new version.
   */
  saveDisputeIfVersion(dispute: Dispute, expectedVersion: number): Promise<Dispute | null>;
  /** The mediation queue: everything the company has been asked to settle. */
  listDisputes(status?: string): Promise<Dispute[]>;
  /** Every dispute in one partition: one order's, or one subject's. */
  listDisputesForOrder(orderId: string): Promise<Dispute[]>;
  /** Every dispute a person is a party to, either end. */
  listDisputesForParty(userId: string): Promise<Dispute[]>;
  /** Every dispute a community manager has held a round of. */
  listDisputesForManager(managerId: string): Promise<Dispute[]>;

  /* ── Operating the marketplace ───────────────────────────────────────── */

  /**
   * Every account. Reads every user document whole, so nothing a visitor can
   * reach calls it: those use the narrower reads below.
   */
  listAllUsers(): Promise<User[]>;
  /** When each account created since `since` was made: a projection, so the dashboard reads timestamps, not documents. */
  listSignupTimes(since: string): Promise<string[]>;
  /** One page of accounts, newest first, optionally matching a search - the admin list. `total` is everyone. */
  pageUsers(options: { search?: string; limit: number; cursor?: string | null }): Promise<{ users: User[]; next: string | null; total: number }>;
  /** Accounts waiting on an operator's manual review of their verification, oldest request first. */
  listReviewRequests(): Promise<User[]>;
  /** Accounts whose business registration is waiting on an operator, oldest first. */
  listBusinessRequests(): Promise<User[]>;
  /** The account whose store of this kind lives at this directory slug, by index rather than by scan. */
  findStoreBySlug(kind: StoreKind, slug: string): Promise<User | null>;
  /** Accounts holding a service store of this kind - or of any kind - in whatever state it is. */
  listServiceStoreOwners(kind?: StoreKind): Promise<User[]>;
  /** Accounts competing on a hobby leaderboard, suspended ones left out, at most `limit`. */
  listBoardMembers(boardId: string, limit: number): Promise<User[]>;
  /** Every board somebody has joined, with how many people are on it. */
  boardCounts(): Promise<{ board: string; members: number }[]>;
  /** People and shops whose name or handle contains `needle` (lower case), at most `limit`. */
  searchUsers(needle: string, limit: number): Promise<User[]>;
  /**
   * Write the key a search reads (see foldText) on up to `limit` items and
   * `limit` accounts saved before it existed. How many it wrote.
   */
  foldOldSearchKeys(limit: number): Promise<number>;
  /**
   * Every photo name any record still mentions, lower-cased.
   *
   * Read as text across every container, so a photo counts as used wherever it
   * turns up - a listing, an order, a post, a collection card, a message -
   * without this having to know which field holds which. Slow, and meant to be:
   * only the operator's unused-photo scan calls it.
   */
  blobReferences(): Promise<Set<string>>;
  /**
   * Everyone the company has approved to hold money.
   *
   * Read at checkout, so it is on the buyer's path: a handful of vetted people,
   * which is the size that makes a scan the right answer.
   */
  listManagers(): Promise<User[]>;
  /** Everything one account has made, for the admin's view of them. */
  listPostsByAuthor(authorId: string): Promise<Post[]>;
  /** Posts that carry this person's name without being theirs: a comment, an entry, a guess, a sharer, a quote of `postIds`. */
  listPostsNaming(userId: string, postIds: readonly string[]): Promise<Post[]>;
  deleteUser(id: string): Promise<void>;
  deleteListing(sellerId: string, id: string): Promise<void>;
  deletePost(channelId: string, id: string): Promise<void>;
  deleteLot(sellerId: string, id: string): Promise<void>;
  deleteReview(subjectId: string, id: string): Promise<void>;

  listComments(listingId: string): Promise<ListingComment[]>;
  /** Everything this person wrote under anybody's listing. */
  listCommentsBy(authorId: string): Promise<ListingComment[]>;
  addComment(comment: ListingComment): Promise<ListingComment>;
  /** Like `mutatePost`, for a post on a listing. */
  mutateComment(listingId: string, id: string, change: (comment: ListingComment) => ListingComment | null): Promise<ListingComment | null>;

  /** Toggles a bookmark. Returns the resulting state. */
  toggleLike(userId: string, listingId: string): Promise<boolean>;
  listLikedListingIds(userId: string): Promise<string[]>;
  /** Every save one person has made, with when - one partition. */
  listLikesBy(userId: string): Promise<Like[]>;

  /** Toggles a follow. Returns the resulting state. */
  toggleFollow(followerId: string, sellerId: string): Promise<boolean>;
  listFollowedSellerIds(followerId: string): Promise<string[]>;
  /** Every follow one person has made, with when - one partition. */
  listFollowsBy(followerId: string): Promise<Follow[]>;
  /**
   * Who follows one shop.
   *
   * The reverse of the read `follows` is partitioned for, so it is
   * cross-partition and bounded by a shop's follower count rather than by how
   * many follows exist. Read when the shop has something to tell them, which is
   * rare and deliberate - not on any page render.
   */
  listFollowerIds(sellerId: string): Promise<string[]>;
  /**
   * Everybody who placed an order with this shop since a date, once each.
   * The ids alone: told when the shop starts a game, as its followers are.
   */
  listBuyerIdsForSeller(sellerId: string, since: string): Promise<string[]>;
  /** Who follows this shop or person, with when they started. */
  listFollowsOf(sellerId: string): Promise<Follow[]>;

  /** A page the operators write (the Learn guide), or null before anybody has saved one. */
  getSiteContent(id: string): Promise<SiteContent | null>;
  saveSiteContent(content: SiteContent): Promise<SiteContent>;
  /** Write a document only if its id is free: null when it was, or the one already there. */
  claimSiteContent(content: SiteContent): Promise<SiteContent | null>;
  /** Read, change and write back one document without losing a write made in between. */
  mutateSiteContent(id: string, change: (current: SiteContent | null) => SiteContent): Promise<SiteContent>;
  deleteSiteContent(id: string): Promise<void>;
  /** Every site-content document whose id falls in [from, to) - a log's periods, say. */
  listSiteContentRange(from: string, to: string): Promise<SiteContent[]>;

  /** Saves an edited account - the storefront editor is the only caller. */
  updateUser(user: User): Promise<User>;

  /** Every account that has opened a store, for resolving who manages what. */
  listStoreOwners(): Promise<User[]>;
  /**
   * The stores that name this account among their managers.
   *
   * Filtered by the database rather than by reading every store and checking
   * each one, which grew with the whole platform on every Sell tab open.
   */
  listStoresManagedBy(userId: string): Promise<User[]>;

  /**
   * Resolves a username to the account behind it, and whether it is a store.
   * `service` is set when the store is the account's forwarder or studio rather
   * than its shop.
   */
  getByHandle(username: string): Promise<{ user: User; isStore: boolean; service?: StoreKind } | null>;
  /** Claims a username. Returns false when somebody already holds it. */
  reserveHandle(username: string, userId: string, isStore: boolean, service?: StoreKind): Promise<boolean>;
  /** Gives one up, so a rename does not strand the old handle. */
  releaseHandle(username: string): Promise<void>;
  /**
   * Moves an account to a new phone number, which is also a sign-in identifier.
   * Reserves the new one first, so a number somebody else holds is refused
   * (false) with nothing changed; the old one is released after.
   */
  changePhone(user: User, phone: string): Promise<boolean>;
  /** Takes the number off an account and lets it go, for whoever proved it is theirs. */
  dropPhone(user: User): Promise<void>;
  /** The same for the account's email, the other sign-in identifier. */
  changeEmail(user: User, email: string): Promise<boolean>;
  /** The same for the Google account it signs in with, by Google's permanent id. */
  linkGoogle(user: User, sub: string): Promise<boolean>;

  /* Messages. */

  /**
   * Oldest first. `before` pages back: messages written at or before that time -
   * at, so two sent in the same millisecond are not lost at a page edge; the
   * caller drops the ones it already has.
   */
  listMessages(threadId: string, limit?: number, before?: string): Promise<Message[]>;
  /** Every message touching any of these handles, for the inbox. */
  listMessagesForHandles(handles: readonly string[], limit?: number, before?: string): Promise<Message[]>;
  sendMessage(message: Message): Promise<Message>;
  /** Like `mutatePost`, for a message: two reactions at once are both kept. */
  getMessage(threadId: string, id: string): Promise<Message | null>;
  mutateMessage(threadId: string, id: string, change: (message: Message) => Message | null): Promise<Message | null>;
  /** Removes one message from its thread. */
  deleteMessage(threadId: string, id: string): Promise<void>;
  /** Marks everything addressed to `handle` in this thread as read. */
  markThreadRead(threadId: string, handle: string): Promise<number>;

  /** Every order a seller has taken, for the tracking and analytics views. */
  listOrdersForSeller(sellerId: string): Promise<Order[]>;
  /** Every delivered order still waiting on its buyer's word - held money, or nothing held and not confirmed - for the closing reminders. */
  listOrdersAwaitingBuyerWord(): Promise<Order[]>;
  /** Placed orders with a promised delivery date that have not reached the buyer: for the due-date reminders. */
  listOrdersAwaitingDelivery(): Promise<Order[]>;
  /** Called-off orders whose money has not gone back. */
  listOrdersOwingRefund(): Promise<Order[]>;
  /** Released orders whose platform fee is not in the ledger yet. */
  listOrdersOwingReleaseFee(): Promise<Order[]>;
  /** Orders with a commission the studio is working on. */
  listOrdersWithStudioWork(): Promise<Order[]>;
  /**
   * The same orders, as only the fields totals and to-do counts read - none
   * of the timeline, photos or shipment that make an order heavy. For screens
   * that count the book rather than draw it.
   */
  listOrderFiguresForSeller(sellerId: string): Promise<OrderFigures[]>;
  /**
   * Placed orders since a time with only what "where do orders come from"
   * reads: the address copy, quantity and price. One shop's, or every shop's
   * (null) for the operators' console.
   */
  listOrderPlaces(sellerId: string | null, sinceIso: string): Promise<OrderPlaceFacts[]>;
  /**
   * One shop's placed orders filed under one lot id - a single partition. For
   * the sentinels (direct sales, awaiting a lot), which every shop shares, so
   * reading the whole partition would read everybody's.
   */
  listSellerOrdersIn(lotId: string, sellerId: string): Promise<Order[]>;
  /** Every order carrying a commission with this artist, newest first. */
  listOrdersCommissionedFrom(artistId: string): Promise<Order[]>;

  /* Social. */

  /** One channel or forum, newest first. */
  listPosts(channelId: string, limit?: number): Promise<Post[]>;
  /** Every post pinned in one channel or forum, newest first, however old. */
  listPinnedPosts(channelId: string): Promise<Post[]>;
  /** How many posts one channel or forum holds. */
  countPosts(channelId: string): Promise<number>;
  /** The feed: posts across many channels, newest first. */
  /**
   * Newest first across several channels. `before` pages back; `feedOnly`
   * leaves out messages that stay in their room, so they cannot crowd a feed
   * page out.
   */
  listPostsForChannels(channelIds: readonly string[], limit?: number, options?: PostPageOptions): Promise<Post[]>;
  createPost(post: Post): Promise<Post>;
  getPost(channelId: string, id: string): Promise<Post | null>;
  /**
   * The newest posts anywhere, for trending.
   *
   * Cross-partition by nature and bounded by `limit`: trending ranks a
   * recent window, it never needs the whole history.
   */
  listRecentPosts(limit: number): Promise<Post[]>;
  /**
   * Change one post in place: react, comment, vote, count a share.
   *
   * A read-change-write rather than a save, because two people reacting in
   * the same second are both reacting - the store retries the change against
   * whatever landed first instead of letting the second write erase the first.
   * `change` returns the new post, or null to leave it alone. Null back when
   * there is no such post.
   */
  mutatePost(channelId: string, id: string, change: (post: Post) => Post | null): Promise<Post | null>;
  /**
   * Games not finished yet, anywhere: competitions not settled, guesses not
   * revealed, polls still open, closed debates or paid polls whose results
   * or rewards have not gone out, and settled ones that still owe somebody.
   *
   * What the games clock settles (see settleDueGames). It is a superset of what
   * is due - an open poll is listed so its "ending soon" reminder can go out -
   * and isDue picks from it. Finishing a game takes it off the list.
   */
  listOpenGames(nowIso: string, limit: number): Promise<Post[]>;
  /**
   * The games (competitions, debates, guess-the-prices) posted since `sinceIso`
   * or decided since then, newest first, at most `limit`: what the season's
   * Top players board is counted from.
   */
  listGamePostsSince(sinceIso: string, limit: number): Promise<Post[]>;

  listForums(): Promise<Forum[]>;
  getForum(id: string): Promise<Forum | null>;
  createForum(forum: Forum): Promise<Forum>;
  /** Like `mutatePost`, for a forum: somebody joining cannot undo a ban made at the same moment. */
  mutateForum(id: string, change: (forum: Forum) => Forum | null): Promise<Forum | null>;
}

/** How long a seller must wait between bumps on the same listing. */
export const BUMP_COOLDOWN_MS = 6 * 60 * 60 * 1000;

/**
 * Session tokens are stored as digests, never verbatim - a revocation list is
 * not a reason to keep live credentials at rest.
 */
export function sessionDigest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** The parts of an account a public seller card is drawn from. */
export type SellerCardSource = Pick<User, 'id' | 'displayName' | 'createdAt' | 'sellerProfile' | 'sellerTrust' | 'pro' | 'verification'>;
