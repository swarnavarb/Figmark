import { refundUnsent } from '../../../shared/studio-refund.js';
import { isOffSale } from '../../../shared/payments.js';
import { takePieces } from '../../../shared/pieces.js';
import { blockedByHold, pruneHolds } from '../../../shared/stock-holds.js';
import { lastMove, withMove } from '../../../shared/stock-moves.js';
import { StaleWriteError } from './concurrency.js';
import { isPersonFollow, personFollowId } from '../../../shared/storefront.js';
import { requestIsOpen, type CustomQuote, type ServiceRequest, type ServiceWorkDoc } from '../../../shared/service-work.js';
import { AWAITING_LOT_ID } from '../../../shared/fulfilment.js';
import { isCancelledLike, isPlaced } from '../../../shared/orders.js';
import { ROUTE_TEMPLATES, stepForStage, type TrackingRoute } from '../../../shared/routes.js';
import { withButtons } from '../../../shared/buttons.js';
import type { ListingDraft, PostTemplate } from '../../../shared/templates.js';
import { randomUUID } from 'node:crypto';
import type { BackendKind, DemoAccount } from '../../../shared/contracts.js';
import type {
  ClientDevice,
  Dispute, Follow, Forum, WaitlistEntry, Like, Listing, ListingComment, Lot, Message, Order, Post, Notification, PowerSale, Review, SiteContent, StoreReview, User, Want, WantOffer, WantSeeker,
} from '../../../shared/models.js';
import { handleKey } from '../../../shared/handles.js';
import { namesHeld } from '../voices.js';
import { STORE_KINDS, storeOf, type StoreKind } from '../../../shared/service-stores.js';
import { matchesKind, matchesSearch, newestOrder, popularity } from '../../../shared/catalog.js';
import { foldText } from '../../../shared/fold.js';
import { settleDeal } from '../../../shared/deals.js';
import type { BackendStatus, CatalogQuery, OrderFigures, PostPageOptions, Repository, SellerCardSource } from './repository.js';
import { BUMP_COOLDOWN_MS, IdentifierTakenError, ORDER_FIGURE_FIELDS, type OrderPlaceFacts, feedOrder, inPage, sessionDigest } from './repository.js';
import { photoNamesIn } from '../storage/unused.js';
import { VIEW_LOG_DAYS, dayKey, type ViewSource } from '../../../shared/seller-data.js';

/** What a test or the local server can start the in-memory store with: test-fixtures/ builds one. */
export interface Fixtures {
  users: User[];
  /** Lots that travel their seller's sample route. */
  routedLots: Lot[];
  lots: Lot[];
  listings: Listing[];
  orders: Order[];
  powerSales: PowerSale[];
  comments: ListingComment[];
  likes: Like[];
  follows: Follow[];
  forums: Forum[];
  posts: Post[];
  reviews: Review[];
  disputes: Dispute[];
  wants: Want[];
  wantOffers: WantOffer[];
  waitlist: WaitlistEntry[];
  /** The accounts the sign-in page offers, with their published password. */
  demoAccounts: DemoAccount[];
}

/**
 * In-process store used when Cosmos DB is not configured.
 *
 * State lives for the lifetime of the function host, so writes are not durable
 * across restarts or shared between instances. Acceptable for its only job:
 * keeping the app fully usable before credentials are wired up.
 */
export class MemoryRepository implements Repository {
  readonly backend: BackendKind = 'memory';

  private readonly users = new Map<string, User>();
  /** Normalised email/phone -> user id. Mirrors the `identifiers` container. */
  private readonly identifiers = new Map<string, string>();
  private readonly lots = new Map<string, Lot>();
  private readonly routes = new Map<string, TrackingRoute>();
  private readonly templates = new Map<string, PostTemplate>();
  private readonly listingDrafts = new Map<string, ListingDraft>();
  private readonly listings = new Map<string, Listing>();
  private readonly orders = new Map<string, Order>();
  private readonly comments = new Map<string, ListingComment>();
  private readonly likes = new Map<string, Like>();
  private readonly follows = new Map<string, Follow>();
  private readonly siteContent = new Map<string, SiteContent>();
  private readonly posts = new Map<string, Post>();
  private readonly forums = new Map<string, Forum>();
  private readonly messages = new Map<string, Message>();
  private readonly reviews = new Map<string, Review>();
  private readonly storeReviews = new Map<string, StoreReview>();
  private readonly wants = new Map<string, Want>();
  private readonly wantOffers = new Map<string, WantOffer>();
  private readonly wantSeekers = new Map<string, WantSeeker>();
  private readonly waitlist = new Map<string, WaitlistEntry>();
  private readonly powerSales = new Map<string, PowerSale>();
  private readonly notifications = new Map<string, Notification>();
  /** When each person's notices were last written, in whole seconds, as Cosmos keeps `_ts`. */
  private readonly notificationWrites = new Map<string, number>();
  private readonly disputes = new Map<string, Dispute>();
  /** `@username` -> who holds it. Mirrors the reservations in `identifiers`. */
  private readonly handles = new Map<string, { userId: string; isStore: boolean; service?: StoreKind }>();
  private readonly revokedSessions = new Map<string, number>();

  /**
   * Starts empty, as a real database does. Tests and the local server hand in
   * the fixtures from test-fixtures/ when they want something to look at; the
   * API never ships with any.
   */
  constructor(private readonly fixtures: Fixtures | null = null) {}

  async init(): Promise<void> {
    const set = this.fixtures;
    if (!set) return;
    for (const user of set.users) this.indexUser(user);
    for (const lot of set.routedLots.map((one) => this.withSampleRoute(one))) this.lots.set(lot.id, lot);
    for (const lot of set.lots) this.lots.set(lot.id, lot);
    for (const listing of set.listings) this.listings.set(listing.id, listing);
    for (const order of set.orders) this.orders.set(order.id, order);
    for (const sale of set.powerSales) this.powerSales.set(sale.id, sale);
    for (const comment of set.comments) this.comments.set(comment.id, comment);
    for (const like of set.likes) this.likes.set(likeKey(like.userId, like.listingId), like);
    for (const follow of set.follows) this.follows.set(followKey(follow.followerId, follow.sellerId), follow);
    for (const forum of set.forums) this.forums.set(forum.id, forum);
    for (const post of set.posts) this.posts.set(post.id, post);
    for (const review of set.reviews) this.reviews.set(review.id, review);
    for (const record of set.disputes) this.disputes.set(record.id, record);
    for (const record of set.wants) this.wants.set(record.id, record);
    for (const record of set.wantOffers) this.wantOffers.set(record.id, record);
    for (const record of set.waitlist) this.waitlist.set(record.id, record);
  }

  private indexUser(user: User): void {
    this.users.set(user.id, user);
    for (const identifier of identifiersOf(user)) this.identifiers.set(identifier, user.id);
    // Handles are indexed alongside, so a seeded account is addressable at
    // /<username> without a separate pass to register it.
    if (user.username) this.handles.set(handleKey(user.username), { userId: user.id, isStore: false });
    if (user.sellerProfile?.username) {
      this.handles.set(handleKey(user.sellerProfile.username), { userId: user.id, isStore: true });
    }
    for (const kind of STORE_KINDS) {
      const handle = storeOf(user, kind)?.handle;
      if (handle) this.handles.set(handleKey(handle), { userId: user.id, isStore: true, service: kind });
    }
  }

  /**
   * One saved route per seller, standing in for the fixtures until each shop
   * writes its own. Cached per seller so every one of their lots snapshots the
   * same route rather than each getting its own copy of an identical ladder,
   * and saved into `this.routes` so `GET /api/routes` shows it as a real
   * template, not just something baked into a lot.
   */
  private sampleRoutes = new Map<string, TrackingRoute>();
  private sampleRouteFor(sellerId: string): TrackingRoute {
    const existing = this.sampleRoutes.get(sellerId);
    if (existing) return existing;
    const template = ROUTE_TEMPLATES.find((entry) => entry.id === 'supplier_accumulates') ?? ROUTE_TEMPLATES[0]!;
    const now = new Date().toISOString();
    const route: TrackingRoute = {
      id: `rt_${sellerId}_sample`,
      sellerId,
      name: `${template.name} (sample)`,
      steps: withButtons(template.steps),
      createdAt: now,
      updatedAt: now,
    };
    this.sampleRoutes.set(sellerId, route);
    this.routes.set(route.id, route);
    return route;
  }

  /**
   * Every seeded lot travels the one sample route, so the fixtures show a
   * real route's ladder working uniformly across lots rather than each
   * falling back to the built-in seven stages by default.
   */
  private withSampleRoute(lot: Lot): Lot {
    const sample = this.sampleRouteFor(lot.sellerId);
    const route = { routeId: sample.id, name: sample.name, steps: sample.steps };
    return { ...lot, route, currentStep: stepForStage(route, lot.stage) };
  }

  status(): BackendStatus {
    const signInAccounts = [...this.users.values()].filter((u) => u.passwordHash !== null || u.googleSub).length;
    return {
      connected: true,
      database: null,
      detail: `In-memory store: ${signInAccounts} sign-in account, ${this.listings.size} listings, ${this.lots.size} lots. Set COSMOS_ENDPOINT to use Cosmos DB.`,
      signInAccounts,
      // Maps, not containers: nothing can be missing here.
      missingContainers: [],
    };
  }

  async getUserById(id: string): Promise<User | null> {
    return this.users.get(id) ?? null;
  }

  async getUserByIdentifier(identifier: string): Promise<User | null> {
    const id = this.identifiers.get(normaliseIdentifier(identifier));
    return id ? (this.users.get(id) ?? null) : null;
  }

  async createUser(user: User): Promise<User> {
    for (const identifier of identifiersOf(user)) {
      if (this.identifiers.has(identifier)) {
        throw new IdentifierTakenError(identifier.includes('@') ? 'email' : 'phone number');
      }
    }
    this.indexUser(user);
    return user;
  }

  async listSellerCardsByIds(ids: readonly string[]): Promise<SellerCardSource[]> {
    return (await this.listUsersByIds(ids)).map(({ id, displayName, createdAt, sellerProfile, sellerTrust, pro, verification }) => ({
      id, displayName, createdAt, sellerProfile, sellerTrust, pro, verification,
    }));
  }

  async listUsersByIds(ids: readonly string[]): Promise<User[]> {
    return ids.map((id) => this.users.get(id)).filter((u): u is User => u !== undefined);
  }

  async listForwarders(): Promise<User[]> {
    return [...this.users.values()].filter((u) => u.forwarderProfile?.listedInDirectory);
  }

  async listTemplates(sellerId: string): Promise<PostTemplate[]> {
    return [...this.templates.values()]
      .filter((template) => template.sellerId === sellerId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getTemplate(sellerId: string, templateId: string): Promise<PostTemplate | null> {
    const template = this.templates.get(templateId);
    return template && template.sellerId === sellerId ? template : null;
  }

  async saveTemplate(template: PostTemplate): Promise<PostTemplate> {
    this.templates.set(template.id, template);
    return template;
  }

  async deleteTemplate(sellerId: string, templateId: string): Promise<boolean> {
    const template = this.templates.get(templateId);
    if (!template || template.sellerId !== sellerId) return false;
    this.templates.delete(templateId);
    return true;
  }

  async listListingDrafts(sellerId: string): Promise<ListingDraft[]> {
    return [...this.listingDrafts.values()]
      .filter((draft) => draft.sellerId === sellerId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getListingDraft(sellerId: string, draftId: string): Promise<ListingDraft | null> {
    const draft = this.listingDrafts.get(draftId);
    return draft && draft.sellerId === sellerId ? draft : null;
  }

  async saveListingDraft(draft: ListingDraft): Promise<ListingDraft> {
    this.listingDrafts.set(draft.id, draft);
    return draft;
  }

  async listListingDraftsCreatedBefore(beforeIso: string, limit: number): Promise<ListingDraft[]> {
    return [...this.listingDrafts.values()]
      .filter((draft) => draft.createdAt < beforeIso)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit);
  }

  async deleteListingDraft(sellerId: string, draftId: string): Promise<boolean> {
    const draft = this.listingDrafts.get(draftId);
    if (!draft || draft.sellerId !== sellerId) return false;
    this.listingDrafts.delete(draftId);
    return true;
  }

  async listRoutes(sellerId: string): Promise<TrackingRoute[]> {
    return [...this.routes.values()]
      .filter((route) => route.sellerId === sellerId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async getRoute(sellerId: string, routeId: string): Promise<TrackingRoute | null> {
    const route = this.routes.get(routeId);
    return route && route.sellerId === sellerId ? route : null;
  }

  async saveRoute(route: TrackingRoute): Promise<TrackingRoute> {
    this.routes.set(route.id, route);
    return route;
  }

  async deleteRoute(sellerId: string, routeId: string): Promise<boolean> {
    const route = this.routes.get(routeId);
    if (!route || route.sellerId !== sellerId) return false;
    this.routes.delete(routeId);
    return true;
  }

  async listOrdersAwaitingLot(sellerId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((order) =>
        order.sellerId === sellerId
        && isPlaced(order)
        && order.lotId === AWAITING_LOT_ID
        && !isCancelledLike(order.status))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async moveOrderToLot(order: Order, fromLotId: string): Promise<Order> {
    // One map keyed by id here, so the partition move Cosmos has to perform is
    // a plain write - which is exactly why the two implementations need their
    // own version of this rather than sharing `updateOrder`.
    // As in Cosmos, a move from a lot the item has already left is refused.
    const stored = this.orders.get(order.id);
    if (stored && stored.lotId !== fromLotId && stored.lotId !== order.lotId) {
      throw new StaleWriteError('That item was moved somewhere else at the same moment. Reload and try again.');
    }
    const moved = { ...order, updatedAt: new Date().toISOString() };
    this.orders.set(moved.id, moved);
    return moved;
  }

  async listHandlers(): Promise<User[]> {
    return [...this.users.values()]
      .filter((user) => user.handlerProfile?.listedInDirectory)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  listDemoAccounts(): DemoAccount[] {
    return this.fixtures?.demoAccounts ?? [];
  }

  async revokeSession(token: string, expiresAt: Date): Promise<void> {
    this.revokedSessions.set(sessionDigest(token), expiresAt.getTime());
  }

  async bumpCounter(): Promise<number | null> {
    // One process, so the caller's own in-memory count is already shared.
    return null;
  }

  async isSessionRevoked(token: string): Promise<boolean> {
    const digest = sessionDigest(token);
    const expiry = this.revokedSessions.get(digest);
    if (expiry === undefined) return false;
    if (expiry <= Date.now()) {
      this.revokedSessions.delete(digest);
      return false;
    }
    return true;
  }

  async listLots(query: CatalogQuery = {}): Promise<Lot[]> {
    const all = [...this.lots.values()];
    const filtered = query.sellerId ? all.filter((l) => l.sellerId === query.sellerId) : all;
    // Cut where the real database cuts it.
    return filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, query.limit ?? (query.sellerId ? 10_000 : 100));
  }

  async listLotsNaming(userId: string): Promise<Lot[]> {
    return [...this.lots.values()]
      .filter((lot) => lot.forwarder?.forwarderUserId === userId || lot.handler?.handlerUserId === userId
        || lot.supplier?.supplierUserId === userId || lot.exporterUserId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getLot(sellerId: string, lotId: string): Promise<Lot | null> {
    const lot = this.lots.get(lotId);
    return lot && lot.sellerId === sellerId ? lot : null;
  }

  async listListings(query: CatalogQuery = {}): Promise<Listing[]> {
    // Unlisted items are reachable by id and absent from every list: a sale
    // item is buyable from the channel post that dropped it, and nowhere else,
    // until its members' window closes. The operations console is the one
    // caller that has to see them, because it deletes what an account made.
    let items = [...this.listings.values()].map((l) => this.settled(l)).filter(
      (l) => query.includeHidden
        || ((l.status === 'active' || (query.withEnded === true && l.status === 'sold_out')) && !l.unlisted && !l.feeHold),
    );

    if (query.onSaleOnly === true) items = items.filter((l) => !isOffSale(l));
    if (query.sellerId) items = items.filter((l) => l.sellerId === query.sellerId);
    if (query.category) items = items.filter((l) => l.category === query.category);
    // A provided list is authoritative even when it is empty: an unknown
    // heading resolves to no categories, and must then match nothing rather
    // than everything. Silently showing the whole catalog is how a broken
    // filter looks exactly like a working one.
    if (query.categories) {
      const wanted = new Set(query.categories);
      items = items.filter((l) => wanted.has(l.category));
    }
    if (query.condition) items = items.filter((l) => l.condition === query.condition);
    // What a category asks about is stored under `attributes`. A listing that
    // never answered the question does not match a filter on it.
    if (query.type) items = items.filter((l) => l.attributes?.['type'] === query.type);
    if (query.size) items = items.filter((l) => l.attributes?.['size'] === query.size);
    if (query.authenticity) {
      const wanted = new Set(query.authenticity);
      items = items.filter((l) => wanted.has(l.attributes?.['authenticity'] ?? ''));
    }
    // How it is sold is derived from the listing rather than stored, and the
    // rule lives in shared/catalog so the SQL and this agree by construction.
    if (query.kind && query.kind !== 'all') items = items.filter((l) => matchesKind(l, query.kind));
    if (query.maxPriceMinor !== undefined && query.maxPriceMinor > 0) {
      items = items.filter((l) => l.priceMinor <= query.maxPriceMinor!);
    }
    if (query.minPriceMinor !== undefined && query.minPriceMinor > 0) {
      items = items.filter((l) => l.priceMinor >= query.minPriceMinor!);
    }
    if (query.search) items = items.filter((l) => matchesSearch(l, query.search!));

    switch (query.sort) {
      case 'price_asc':
        items.sort((a, b) => a.priceMinor - b.priceMinor);
        break;
      case 'price_desc':
        items.sort((a, b) => b.priceMinor - a.priceMinor);
        break;
      case 'popular':
        items.sort((a, b) => popularity(b) - popularity(a));
        break;
      default:
        items.sort(newestOrder);
    }

    // The open catalog has a page size, as in Cosmos; a shop's whole book does not.
    const limit = query.limit ?? (query.includeHidden ? items.length : 100);
    return items.slice(0, limit);
  }

  async getListing(id: string): Promise<Listing | null> {
    const listing = this.listings.get(id);
    if (!listing) return null;
    return this.settled(listing);
  }

  async listListingsByIds(ids: readonly string[]): Promise<Listing[]> {
    return [...new Set(ids)].flatMap((id) => {
      const listing = this.listings.get(id);
      return listing ? [this.settled(listing)] : [];
    });
  }

  /** A listing at the price that applies now: a deal that has ended is at its full price, and kept so. */
  private settled(listing: Listing): Listing {
    const now = settleDeal(listing);
    if (now !== listing) this.listings.set(listing.id, now);
    return now;
  }

  async createListing(listing: Listing): Promise<Listing> {
    this.listings.set(listing.id, listing);
    return listing;
  }

  async bumpListing(sellerId: string, listingId: string): Promise<boolean> {
    const listing = this.listings.get(listingId);
    if (!listing || listing.sellerId !== sellerId) return false;
    const last = listing.bumpedAt ? Date.parse(listing.bumpedAt) : 0;
    // Rate-limited so bumping cannot be used to camp the top of the feed.
    if (Date.now() - last < BUMP_COOLDOWN_MS) return false;
    listing.bumpedAt = new Date().toISOString();
    return true;
  }

  async listOrdersForLot(lotId: string): Promise<Order[]> {
    return [...this.orders.values()].filter((o) => o.lotId === lotId && isPlaced(o));
  }

  async listOrdersCommissionedFrom(artistId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((order) => order.artistJob?.artistId === artistId)
      .sort((a, b) => (b.artistJob?.updatedAt ?? '').localeCompare(a.artistJob?.updatedAt ?? ''));
  }

  async listOrdersForBuyer(buyerId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((o) => o.buyerId === buyerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listOrdersForListing(listingId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((order) => order.listingId === listingId && isPlaced(order))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async createOrder(order: Order): Promise<Order> {
    this.orders.set(order.id, order);
    if (isPlaced(order)) await this.takeStock(order);
    return order;
  }

  async listCheckoutDrafts(sellerId: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((order) => order.sellerId === sellerId && !isPlaced(order))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listLikesForListings(listingIds: readonly string[]): Promise<Like[]> {
    const wanted = new Set(listingIds);
    return [...this.likes.values()].filter((like) => wanted.has(like.listingId));
  }

  async takeStock(order: Order): Promise<boolean> {
    const listing = this.listings.get(order.listingId);
    if (!listing) return false;
    // Taken already, by a request that was cut short: once is all it takes.
    if (lastMove(listing, order.id)?.way === 'out') return true;
    // Somebody else paying the seller for it right now keeps it until their hold lapses.
    if (blockedByHold(listing, order)) return false;
    // This order's own hold, if it had one, is spent by taking the stock.
    listing.stockHolds = pruneHolds(listing, order.id).stockHolds;
    // Pieces from one photo: every one ticked, or none of them.
    if (order.pieces?.length) {
      const next = takePieces(listing, order, new Date().toISOString());
      if (!next) return false;
      Object.assign(listing, next, {
        soldCount: (listing.soldCount ?? 0) + order.pieces.length,
        stockMoves: withMove(listing, order.id, 'out', new Date().toISOString()),
        updatedAt: new Date().toISOString(),
      });
      return true;
    }
    if (listing.quantityMode !== 'multiple' && listing.quantityAvailable < order.quantity) return false;
    // A "multiple" item has no count to run down, so it never sells out.
    if (listing.quantityMode !== 'multiple') {
      listing.quantityAvailable = Math.max(0, listing.quantityAvailable - order.quantity);
      if (listing.quantityAvailable === 0) listing.status = 'sold_out';
    }
    if (listing) {
      // Pre-order fill is denormalised onto the listing, so it moves with the
      // order rather than being counted at read time.
      if (listing.preOrder) listing.preOrder.filledCount += order.quantity;
      // A booking holds the stock but is not a sale until the seller says yes.
      listing.soldCount = (listing.soldCount ?? 0) + order.quantity;
      listing.stockMoves = withMove(listing, order.id, 'out', new Date().toISOString());
    }
    return true;
  }

  async countView(listing: Listing, source: ViewSource = 'other'): Promise<void> {
    const stored = this.listings.get(listing.id);
    if (!stored) return;
    stored.viewCount += 1;
    const day = dayKey();
    const log = { ...(stored.viewLog ?? {}) };
    log[day] = { ...(log[day] ?? {}), [source]: (log[day]?.[source] ?? 0) + 1 };
    const oldest = dayKey(Date.now() - VIEW_LOG_DAYS * 86_400_000);
    for (const key of Object.keys(log)) if (key < oldest) delete log[key];
    stored.viewLog = log;
  }

  async deleteOrder(order: Order): Promise<void> {
    this.orders.delete(order.id);
  }

  async listOrdersByIds(ids: readonly string[]): Promise<Order[]> {
    return [...new Set(ids)].flatMap((id) => this.orders.get(id) ?? []);
  }

  async getOrder(id: string): Promise<Order | null> {
    return this.orders.get(id) ?? null;
  }

  async updateOrder(order: Order): Promise<Order> {
    this.orders.set(order.id, order);
    return order;
  }

  async createLot(lot: Lot): Promise<Lot> {
    this.lots.set(lot.id, lot);
    return lot;
  }

  async updateLot(lot: Lot): Promise<Lot> {
    this.lots.set(lot.id, lot);
    return lot;
  }

  async listListingsInLot(lotId: string): Promise<Listing[]> {
    return [...this.listings.values()].filter((listing) => listing.lotId === lotId).map((l) => this.settled(l));
  }

  async assignListingsToLot(
    sellerId: string,
    listingIds: readonly string[],
    lotId: string | null,
  ): Promise<number> {
    let changed = 0;
    for (const id of listingIds) {
      const listing = this.listings.get(id);
      // Silently skip anything the caller does not own, rather than failing the
      // whole lot: the route has already checked the lot's owner.
      if (!listing || listing.sellerId !== sellerId) continue;
      listing.lotId = lotId;
      listing.sourcing = lotId ? 'import' : 'in_hand';
      listing.updatedAt = new Date().toISOString();
      changed += 1;
    }
    return changed;
  }

  async listComments(listingId: string): Promise<ListingComment[]> {
    return [...this.comments.values()]
      .filter((c) => c.listingId === listingId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async listCommentsBy(authorId: string): Promise<ListingComment[]> {
    return [...this.comments.values()].filter((comment) => comment.authorId === authorId);
  }

  async addComment(comment: ListingComment): Promise<ListingComment> {
    this.comments.set(comment.id, comment);
    return comment;
  }

  async mutateComment(_listingId: string, id: string, change: (doc: ListingComment) => ListingComment | null): Promise<ListingComment | null> {
    return this.mutateIn(this.comments, id, change);
  }

  async toggleLike(userId: string, listingId: string): Promise<boolean> {
    const key = likeKey(userId, listingId);
    const listing = this.listings.get(listingId);
    if (this.likes.delete(key)) {
      if (listing) listing.likeCount = Math.max(0, listing.likeCount - 1);
      return false;
    }
    const now = new Date().toISOString();
    this.likes.set(key, { id: randomUUID(), userId, listingId, createdAt: now, updatedAt: now });
    if (listing) listing.likeCount += 1;
    return true;
  }

  async listLikedListingIds(userId: string): Promise<string[]> {
    return [...this.likes.values()].filter((l) => l.userId === userId).map((l) => l.listingId);
  }

  async listLikesBy(userId: string): Promise<Like[]> {
    return [...this.likes.values()].filter((like) => like.userId === userId);
  }

  async toggleFollow(followerId: string, sellerId: string): Promise<boolean> {
    const key = followKey(followerId, sellerId);
    if (this.follows.delete(key)) return false;
    const now = new Date().toISOString();
    this.follows.set(key, { id: randomUUID(), followerId, sellerId, createdAt: now, updatedAt: now });
    return true;
  }

  async listFollowedSellerIds(followerId: string): Promise<string[]> {
    return [...this.follows.values()]
      .filter((f) => f.followerId === followerId && !isPersonFollow(f.sellerId)).map((f) => f.sellerId);
  }

  async getSiteContent(id: string): Promise<SiteContent | null> {
    return this.siteContent.get(id) ?? null;
  }

  async saveSiteContent(content: SiteContent): Promise<SiteContent> {
    this.siteContent.set(content.id, content);
    return content;
  }

  async claimSiteContent(content: SiteContent): Promise<SiteContent | null> {
    const there = this.siteContent.get(content.id);
    if (there) return there;
    this.siteContent.set(content.id, content);
    return null;
  }

  async mutateSiteContent(id: string, change: (current: SiteContent | null) => SiteContent): Promise<SiteContent> {
    const next = change(this.siteContent.get(id) ?? null);
    this.siteContent.set(id, next);
    return next;
  }

  async deleteSiteContent(id: string): Promise<void> {
    this.siteContent.delete(id);
  }

  async listSiteContentRange(from: string, to: string): Promise<SiteContent[]> {
    return [...this.siteContent.values()].filter((content) => content.id >= from && content.id < to);
  }

  async listFollowsBy(followerId: string): Promise<Follow[]> {
    return [...this.follows.values()].filter((follow) => follow.followerId === followerId);
  }

  async listFollowsOf(sellerId: string): Promise<Follow[]> {
    return [...this.follows.values()].filter((f) => f.sellerId === sellerId);
  }

  async listFollowerIds(sellerId: string): Promise<string[]> {
    return [...this.follows.values()].filter((f) => f.sellerId === sellerId).map((f) => f.followerId);
  }

  async updateUser(user: User): Promise<User> {
    this.indexUser(user);
    return user;
  }

  async getByHandle(username: string): Promise<{ user: User; isStore: boolean; service?: StoreKind } | null> {
    const entry = this.handles.get(handleKey(username));
    if (!entry) return null;
    const user = this.users.get(entry.userId);
    return user ? { user, isStore: entry.isStore, ...(entry.service ? { service: entry.service } : {}) } : null;
  }

  async reserveHandle(username: string, userId: string, isStore: boolean, service?: StoreKind): Promise<boolean> {
    const key = handleKey(username);
    const existing = this.handles.get(key);
    // Re-claiming your own handle is not a clash; somebody else's is.
    if (existing && !(existing.userId === userId && existing.isStore === isStore && existing.service === service)) return false;
    this.handles.set(key, { userId, isStore, ...(service ? { service } : {}) });
    return true;
  }

  async releaseHandle(username: string): Promise<void> {
    this.handles.delete(handleKey(username));
  }

  async changePhone(user: User, phone: string): Promise<boolean> {
    const next = normaliseIdentifier(phone);
    const holder = this.identifiers.get(next);
    if (holder && holder !== user.id) return false;
    const previous = user.phone ? normaliseIdentifier(user.phone) : null;
    user.phone = phone;
    await this.updateUser(user);
    if (previous && previous !== next) this.identifiers.delete(previous);
    return true;
  }

  async dropPhone(user: User): Promise<void> {
    const previous = user.phone ? normaliseIdentifier(user.phone) : null;
    user.phone = null;
    await this.updateUser(user);
    if (previous) this.identifiers.delete(previous);
  }

  async linkGoogle(user: User, sub: string): Promise<boolean> {
    const next = googleIdentifier(sub);
    const holder = this.identifiers.get(next);
    if (holder && holder !== user.id) return false;
    const previous = user.googleSub ? googleIdentifier(user.googleSub) : null;
    this.identifiers.set(next, user.id);
    user.googleSub = sub;
    await this.updateUser(user);
    if (previous && previous !== next) this.identifiers.delete(previous);
    return true;
  }

  async changeEmail(user: User, email: string): Promise<boolean> {
    const next = normaliseIdentifier(email);
    const holder = this.identifiers.get(next);
    if (holder && holder !== user.id) return false;
    const previous = user.email ? normaliseIdentifier(user.email) : null;
    this.identifiers.set(next, user.id);
    user.email = email;
    await this.updateUser(user);
    if (previous && previous !== next) this.identifiers.delete(previous);
    return true;
  }

  async listMessages(threadId: string, limit = 200, before?: string): Promise<Message[]> {
    return [...this.messages.values()]
      .filter((message) => message.threadId === threadId && (!before || message.createdAt <= before))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-limit);
  }

  async listMessagesForHandles(handles: readonly string[], limit = 300, before = '~'): Promise<Message[]> {
    const mine = new Set(handles.map((handle) => handle.toLowerCase()));
    return [...this.messages.values()]
      .filter((message) => (mine.has(message.from.handle) || mine.has(message.to.handle)) && message.createdAt <= before)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async sendMessage(message: Message): Promise<Message> {
    this.messages.set(message.id, message);
    return message;
  }

  async deleteMessage(_threadId: string, id: string): Promise<void> {
    this.messages.delete(id);
  }

  async getMessage(threadId: string, id: string): Promise<Message | null> {
    const message = this.messages.get(id);
    return message?.threadId === threadId ? message : null;
  }

  async mutateMessage(_threadId: string, id: string, change: (doc: Message) => Message | null): Promise<Message | null> {
    return this.mutateIn(this.messages, id, change);
  }

  async listReviewsAbout(subjectId: string): Promise<Review[]> {
    return [...this.reviews.values()]
      .filter((review) => review.subjectId === subjectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listOpenWants(options: { category?: string; limit?: number } = {}): Promise<Want[]> {
    const now = new Date().toISOString();
    return [...this.wants.values()]
      .filter((want) => want.status === 'open' && want.expiresAt > now)
      .filter((want) => !options.category || want.category === options.category)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, options.limit ?? 50);
  }

  async listWantsBy(buyerId: string): Promise<Want[]> {
    return [...this.wants.values()]
      .filter((want) => want.buyerId === buyerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getWant(id: string, _buyerId?: string): Promise<Want | null> {
    return this.wants.get(id) ?? null;
  }

  async createWant(want: Want): Promise<Want | null> {
    if (this.wants.has(want.id)) return null;
    this.wants.set(want.id, want);
    return want;
  }

  async saveWant(want: Want): Promise<Want> {
    this.wants.set(want.id, want);
    return want;
  }

  async mutateWant(id: string, _buyerId: string, change: (doc: Want) => Want | null): Promise<Want | null> {
    return this.mutateIn(this.wants, id, change);
  }

  async listWantOffers(wantId: string): Promise<WantOffer[]> {
    return [...this.wantOffers.values()]
      .filter((offer) => offer.wantId === wantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveWantOffer(offer: WantOffer): Promise<WantOffer> {
    this.wantOffers.set(offer.id, offer);
    return offer;
  }

  async createWantOffer(offer: WantOffer): Promise<WantOffer | null> {
    if (this.wantOffers.has(offer.id)) return null;
    return this.saveWantOffer(offer);
  }

  async listWantSeekers(wantId: string): Promise<WantSeeker[]> {
    return [...this.wantSeekers.values()].filter((seeker) => seeker.wantId === wantId);
  }

  async createWantSeeker(seeker: WantSeeker): Promise<WantSeeker | null> {
    if (this.wantSeekers.has(seeker.id)) return null;
    this.wantSeekers.set(seeker.id, seeker);
    return seeker;
  }

  async listWantIdsSeekingBy(userId: string): Promise<string[]> {
    return [...this.wantSeekers.values()]
      .filter((seeker) => seeker.userId === userId)
      .map((seeker) => seeker.wantId);
  }

  async deleteWantSeeker(id: string): Promise<boolean> {
    return this.wantSeekers.delete(id);
  }

  async listWantsEndedBefore(beforeIso: string, limit: number): Promise<Want[]> {
    return [...this.wants.values()]
      .filter((want) => want.expiresAt <= beforeIso)
      .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
      .slice(0, limit);
  }

  async deleteWant(id: string): Promise<void> {
    this.wants.delete(id);
  }

  async deleteWantOffer(id: string): Promise<void> {
    this.wantOffers.delete(id);
  }

  async listPreOrdersDue(nowIso: string, limit: number): Promise<Listing[]> {
    return [...this.listings.values()].filter(({ preOrder: pre }) => pre && !pre.closedAt && (
      (pre.cutoffAt <= nowIso && !pre.filledAt && !pre.proceededShortAt && !pre.decisionDueAt)
      || (Boolean(pre.closing) && pre.closing!.until <= nowIso)
      || (Boolean(pre.decisionDueAt) && pre.decisionDueAt! <= nowIso)
      || (Boolean(pre.offerCheckAt) && pre.offerCheckAt! <= nowIso)
    )).slice(0, limit);
  }

  async listListingsWithLapsedHolds(nowIso: string, limit: number): Promise<Listing[]> {
    return [...this.listings.values()]
      .filter((listing) => (listing.stockHolds ?? []).some((hold) => hold.until <= nowIso && !hold.toldAt))
      .slice(0, limit);
  }

  private readonly serviceWork = new Map<string, ServiceWorkDoc>();
  private serviceKey = (storeId: string, id: string) => `${storeId}|${id}`;

  async listServiceWork<T extends ServiceWorkDoc>(storeId: string, type: T['type'], limit?: number, upTo?: string): Promise<T[]> {
    return [...this.serviceWork.values()]
      .filter((doc) => doc.storeId === storeId && doc.type === type && (upTo === undefined || doc.createdAt <= upTo))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((doc) => structuredClone(doc) as T);
  }

  async getServiceWork<T extends ServiceWorkDoc>(storeId: string, id: string): Promise<T | null> {
    const doc = this.serviceWork.get(this.serviceKey(storeId, id));
    return doc ? (structuredClone(doc) as T) : null;
  }

  async saveServiceWork<T extends ServiceWorkDoc>(doc: T): Promise<T> {
    // As in Cosmos: written only if nobody else wrote it since it was read.
    const key = this.serviceKey(doc.storeId, doc.id);
    const versioned = doc as T & { _etag?: string };
    if (versioned._etag && (this.serviceWork.get(key) as { _etag?: string } | undefined)?._etag !== versioned._etag) throw new StaleWriteError();
    versioned._etag = `w${this.serviceWrites += 1}`;
    this.serviceWork.set(key, structuredClone(doc));
    return doc;
  }
  private serviceWrites = 0;

  async listRequestsOwingRefund(ownerId?: string): Promise<ServiceRequest[]> {
    return [...this.serviceWork.values()]
      .filter((doc): doc is ServiceRequest => doc.type === 'request' && doc.status === 'cancelled' && refundUnsent(doc.refund) && (!ownerId || doc.ownerId === ownerId))
      .map((doc) => structuredClone(doc));
  }

  async listCommissionsOwingRefund(artistId?: string): Promise<Order[]> {
    return [...this.orders.values()]
      .filter((order) => refundUnsent(order.artistJob?.refund) && (!artistId || order.artistJob!.artistId === artistId))
      .map((order) => structuredClone(order));
  }

  async listStudioWorkInHand(): Promise<ServiceRequest[]> {
    return [...this.serviceWork.values()]
      .filter((doc): doc is ServiceRequest => doc.type === 'request' && doc.kind === 'artist' && ['paid', 'received', 'in_progress'].includes(doc.status) && (doc.turnaroundDays ?? 0) > 0)
      .map((doc) => structuredClone(doc));
  }

  async listLapsedPieceHolds(nowIso: string, madeBeforeIso: string, limit: number): Promise<ServiceRequest[]> {
    return [...this.serviceWork.values()]
      .filter((doc): doc is ServiceRequest => doc.type === 'request' && doc.work === 'piece' && doc.status === 'accepted' && !doc.payment
        && (doc.holdUntil ? doc.holdUntil <= nowIso : doc.createdAt <= madeBeforeIso))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, limit)
      .map((doc) => structuredClone(doc));
  }

  async deleteServiceWork(storeId: string, id: string): Promise<void> {
    this.serviceWork.delete(this.serviceKey(storeId, id));
  }

  async listServiceRequestsBy(customerId: string): Promise<ServiceRequest[]> {
    return [...this.serviceWork.values()]
      .filter((doc): doc is ServiceRequest => doc.type === 'request' && doc.customerId === customerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((doc) => structuredClone(doc));
  }

  async listServiceRequestsAssignedTo(userId: string): Promise<ServiceRequest[]> {
    let finished = 0;
    return [...this.serviceWork.values()]
      .filter((doc): doc is ServiceRequest => doc.type === 'request' && doc.assigneeId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .filter((doc) => requestIsOpen(doc) || (finished += 1) <= 100)
      .map((doc) => structuredClone(doc));
  }

  async listServiceQuotesFor(customerId: string): Promise<CustomQuote[]> {
    return [...this.serviceWork.values()]
      .filter((doc): doc is CustomQuote => doc.type === 'quote' && doc.customerId === customerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((doc) => structuredClone(doc));
  }

  async listExpiredServiceQuotes(nowIso: string, limit: number): Promise<CustomQuote[]> {
    return [...this.serviceWork.values()]
      .filter((doc): doc is CustomQuote => doc.type === 'quote' && doc.expiresAt <= nowIso)
      .slice(0, limit)
      .map((doc) => structuredClone(doc));
  }

  async listShippedServiceRequests(beforeIso: string, limit: number, fromIso = ''): Promise<ServiceRequest[]> {
    return [...this.serviceWork.values()]
      .filter((doc): doc is ServiceRequest => doc.type === 'request' && doc.status === 'shipped' && Boolean(doc.tracking) && doc.tracking!.at <= beforeIso && doc.tracking!.at >= fromIso)
      .sort((a, b) => a.tracking!.at.localeCompare(b.tracking!.at))
      .slice(0, limit)
      .map((doc) => structuredClone(doc));
  }

  async listServiceStoresFollowedBy(userId: string): Promise<string[]> {
    return [...this.serviceWork.values()]
      .filter((doc) => doc.type === 'follow' && (doc as { userId?: string }).userId === userId)
      .map((doc) => doc.storeId);
  }

  async countServiceFollowers(storeId: string): Promise<number> {
    return [...this.serviceWork.values()].filter((doc) => doc.storeId === storeId && doc.type === 'follow').length;
  }

  async listWaitlist(listingId: string): Promise<WaitlistEntry[]> {
    return [...this.waitlist.values()]
      .filter((entry) => entry.listingId === listingId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async saveWaitlistEntry(entry: WaitlistEntry): Promise<WaitlistEntry> {
    this.waitlist.set(entry.id, entry);
    return entry;
  }

  async mutateWaitlistEntry(id: string, _listingId: string, change: (entry: WaitlistEntry) => WaitlistEntry | null): Promise<WaitlistEntry | null> {
    return this.mutateIn(this.waitlist, id, change);
  }

  async deleteWaitlistEntry(id: string): Promise<void> {
    this.waitlist.delete(id);
  }

  async listWaitlistListingIds(userId: string): Promise<string[]> {
    return [...this.waitlist.values()]
      .filter((entry) => entry.userId === userId)
      .map((entry) => entry.listingId);
  }

  async updateListing(listing: Listing): Promise<Listing> {
    const updated = { ...listing, updatedAt: new Date().toISOString() };
    this.listings.set(listing.id, updated);
    return updated;
  }

  async changeListing(id: string, sellerId: string, change: (listing: Listing) => Listing | null): Promise<Listing | null> {
    const stored = this.listings.get(id);
    if (!stored || stored.sellerId !== sellerId) return null;
    const current = this.settled(stored);
    const next = change(structuredClone(current));
    if (!next) return null;
    this.listings.set(id, next);
    return next;
  }

  async listPowerSales(sellerId: string): Promise<PowerSale[]> {
    return [...this.powerSales.values()]
      .filter((sale) => sale.sellerId === sellerId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listLivePowerSales(): Promise<PowerSale[]> {
    return [...this.powerSales.values()]
      .filter((sale) => sale.status === 'scheduled' || sale.status === 'running');
  }

  async getPowerSale(sellerId: string, id: string): Promise<PowerSale | null> {
    const sale = this.powerSales.get(id);
    return sale && sale.sellerId === sellerId ? sale : null;
  }

  async savePowerSale(sale: PowerSale): Promise<PowerSale> {
    this.powerSales.set(sale.id, sale);
    return sale;
  }

  async mutatePowerSale(_sellerId: string, id: string, change: (sale: PowerSale) => PowerSale | null): Promise<PowerSale | null> {
    return this.mutateIn(this.powerSales, id, change);
  }

  async listNotifications(userId: string, limit = 40, before?: string): Promise<Notification[]> {
    return [...this.notifications.values()]
      .filter((entry) => entry.userId === userId && (!before || entry.createdAt < before))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async saveNotification(notification: Notification): Promise<Notification> {
    this.notifications.set(notification.id, notification);
    this.notificationWrites.set(notification.userId, Math.floor(Date.now() / 1000));
    return notification;
  }

  async deleteNotification(userId: string, id: string): Promise<void> {
    if (this.notifications.get(id)?.userId !== userId) return;
    this.notifications.delete(id);
    this.notificationWrites.set(userId, Math.floor(Date.now() / 1000));
  }

  async notificationStamp(userId: string): Promise<{ count: number; lastWriteAt: number }> {
    let count = 0;
    for (const entry of this.notifications.values()) if (entry.userId === userId) count += 1;
    return { count, lastWriteAt: this.notificationWrites.get(userId) ?? 0 };
  }

  async listHeldNotificationsDue(from: string, until: string): Promise<Notification[]> {
    return [...this.notifications.values()].filter((entry) =>
      entry.notBefore !== undefined && entry.notBefore >= from && entry.notBefore <= until
      && entry.pushedAt === undefined);
  }

  async listClientDevices(): Promise<Array<{ id: string; clientDevices: ClientDevice[] }>> {
    return [...this.users.values()]
      .filter((user) => (user.clientDevices ?? []).length > 0)
      .map((user) => ({ id: user.id, clientDevices: user.clientDevices! }));
  }

  async listUserIdsWithLapsingCredit(fromIso: string, toIso: string, limit: number): Promise<string[]> {
    return [...this.users.values()]
      .filter((user) => (user.storeCredits ?? []).some((credit) => credit.expiresAt && credit.expiresAt > fromIso
        && credit.expiresAt <= toIso && !credit.remindedAt && credit.amountMinor > credit.spentMinor))
      .slice(0, limit)
      .map((user) => user.id);
  }

  async listUserIdsWithRefundCredit(storeIds: string[]): Promise<string[]> {
    return [...this.users.values()]
      .filter((user) => (user.storeCredits ?? []).some((credit) => storeIds.includes(credit.storeId) && credit.refund && credit.amountMinor > credit.spentMinor))
      .map((user) => user.id);
  }

  async listUsersByPushEndpoint(endpoint: string): Promise<User[]> {
    return [...this.users.values()]
      .filter((user) => (user.pushEndpoints ?? []).some((entry) => entry.endpoint === endpoint));
  }

  async listStoreReviews(subjectId: string): Promise<StoreReview[]> {
    return [...this.storeReviews.values()]
      .filter((review) => review.subjectId === subjectId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async saveStoreReview(review: StoreReview): Promise<StoreReview> {
    this.storeReviews.set(review.id, review);
    return review;
  }

  async listReviewsForOrder(orderId: string): Promise<Review[]> {
    return [...this.reviews.values()].filter((review) => review.orderId === orderId);
  }

  async listReviewsByAuthor(authorId: string): Promise<Review[]> {
    return [...this.reviews.values()].filter((review) => review.authorId === authorId);
  }

  async listStoreReviewsByAuthor(authorId: string): Promise<StoreReview[]> {
    return [...this.storeReviews.values()].filter((review) => review.authorId === authorId);
  }

  async createReview(review: Review): Promise<Review | null> {
    if (this.reviews.has(review.id)) return null;
    this.reviews.set(review.id, review);
    return review;
  }

  async updateReview(review: Review): Promise<Review> {
    this.reviews.set(review.id, review);
    return review;
  }

  async createDispute(dispute: Dispute): Promise<Dispute | null> {
    if (this.disputes.has(dispute.id)) return null;
    this.disputes.set(dispute.id, structuredClone(dispute));
    return dispute;
  }

  async deleteDispute(_orderId: string, id: string): Promise<void> {
    this.disputes.delete(id);
  }

  // Copies out, like a database read: two requests each get their own, so
  // the version check behaves here exactly as it does against Cosmos.
  async getDispute(_orderId: string, id: string): Promise<Dispute | null> {
    const found = this.disputes.get(id);
    return found ? structuredClone(found) : null;
  }

  async getDisputeById(id: string): Promise<Dispute | null> {
    const found = this.disputes.get(id);
    return found ? structuredClone(found) : null;
  }

  async listDisputes(status?: string): Promise<Dispute[]> {
    return [...this.disputes.values()]
      .filter((dispute) => !status || dispute.status === status)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listDisputesForOrder(orderId: string): Promise<Dispute[]> {
    return [...this.disputes.values()].filter((dispute) => dispute.orderId === orderId);
  }

  async listDisputesForParty(userId: string): Promise<Dispute[]> {
    return [...this.disputes.values()]
      .filter((dispute) => dispute.raisedBy === userId || dispute.againstUserId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async listDisputesForManager(managerId: string): Promise<Dispute[]> {
    return [...this.disputes.values()]
      .filter((dispute) => dispute.managerIds?.includes(managerId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /* ── Operating the marketplace ───────────────────────────────────────── */

  async listAllUsers(): Promise<User[]> {
    return [...this.users.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listSignupTimes(since: string): Promise<string[]> {
    return [...this.users.values()].map((user) => user.createdAt).filter((at) => at >= since);
  }

  async pageUsers(options: { search?: string; limit: number; cursor?: string | null }) {
    const search = (options.search ?? '').trim().toLowerCase();
    const all = await this.listAllUsers();
    const matching = search
      ? all.filter((user) => [user.displayName, user.fullName, user.email, user.phone, user.username, user.sellerProfile?.storefrontName]
        .some((field) => (field ?? '').toLowerCase().includes(search)))
      : all;
    const from = Math.max(0, Number(options.cursor) || 0);
    const to = from + options.limit;
    return { users: matching.slice(from, to), next: to < matching.length ? String(to) : null, total: all.length };
  }

  async listReviewRequests(): Promise<User[]> {
    return [...this.users.values()]
      .filter((user) => user.reviewRequest)
      .sort((a, b) => (a.reviewRequest?.at ?? '').localeCompare(b.reviewRequest?.at ?? ''));
  }

  async listBusinessRequests(): Promise<User[]> {
    return [...this.users.values()]
      .filter((user) => user.verification.businessRegistration === 'pending')
      .sort((a, b) => (a.verification.business?.askedAt ?? '').localeCompare(b.verification.business?.askedAt ?? ''));
  }

  async findStoreBySlug(kind: StoreKind, slug: string): Promise<User | null> {
    return [...this.users.values()].find((user) => storeOf(user, kind)?.directorySlug === slug) ?? null;
  }

  async listServiceStoreOwners(kind?: StoreKind): Promise<User[]> {
    const kinds = kind ? [kind] : STORE_KINDS;
    return [...this.users.values()].filter((user) => kinds.some((each) => storeOf(user, each)));
  }

  async listBoardMembers(boardId: string, limit: number): Promise<User[]> {
    return [...this.users.values()]
      .filter((user) => !user.suspended && (user.boards ?? []).includes(boardId))
      .slice(0, limit)
      .map((user) => structuredClone(user));
  }

  async boardCounts(): Promise<{ board: string; members: number }[]> {
    const counts = new Map<string, number>();
    for (const user of this.users.values()) {
      if (user.suspended) continue;
      for (const board of user.boards ?? []) counts.set(board, (counts.get(board) ?? 0) + 1);
    }
    return [...counts].map(([board, members]) => ({ board, members }));
  }

  async searchUsers(needle: string, limit: number): Promise<User[]> {
    const folded = foldText(needle);
    const hit = (field: string | null | undefined) => foldText(field ?? '').includes(folded);
    return [...this.users.values()]
      .filter((user) => hit(user.displayName) || hit(user.username)
        || hit(user.sellerProfile?.storefrontName) || hit(user.sellerProfile?.username) || hit(user.sellerProfile?.bio))
      .slice(0, limit);
  }

  async foldOldSearchKeys(): Promise<number> {
    return 0;
  }

  async blobReferences(): Promise<Set<string>> {
    // Every table this repository keeps is a Map or a list of records; reading
    // them all as text means a new table is covered without being listed here.
    const found = new Set<string>();
    for (const value of Object.values(this)) {
      const records = value instanceof Map ? [...value.values()] : Array.isArray(value) ? value : null;
      if (records) for (const name of photoNamesIn(JSON.stringify(records))) found.add(name);
    }
    return found;
  }

  async listManagers(): Promise<User[]> {
    return [...this.users.values()]
      .filter((user) => user.managerRights)
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }

  async listPostsByAuthor(authorId: string): Promise<Post[]> {
    return [...this.posts.values()]
      .filter((post) => post.authorId === authorId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async listPostsNaming(userId: string, postIds: readonly string[]): Promise<Post[]> {
    return [...this.posts.values()].filter((post) => post.comments?.some((row) => row.authorId === userId)
      || post.contest?.entries.some((row) => row.userId === userId) || post.guess?.guesses.some((row) => row.userId === userId)
      || post.referral?.sharers.some((row) => row.userId === userId) || (post.replyTo && postIds.includes(post.replyTo.postId)));
  }

  async deleteUser(id: string): Promise<void> {
    const user = this.users.get(id);
    if (!user) return;
    // Every reservation this account held goes back into circulation with it:
    // an identifier left pointing at a deleted row locks that email or handle
    // out of the marketplace forever.
    for (const identifier of identifiersOf(user)) this.identifiers.delete(identifier);
    for (const name of namesHeld(user)) this.handles.delete(handleKey(name));
    this.users.delete(id);
    // What only made sense with the account, as the Cosmos store does it.
    const drop = <T>(map: Map<string, T>, gone: (row: T) => boolean) => {
      for (const [key, row] of map) if (gone(row)) map.delete(key);
    };
    drop(this.notifications, (row) => row.userId === id);
    for (const like of [...this.likes.values()]) if (like.userId === id) await this.toggleLike(id, like.listingId);
    for (const follow of [...this.follows.values()].filter((row) => row.followerId === id)) {
      const person = isPersonFollow(follow.sellerId);
      const target = this.users.get(person ? follow.sellerId.slice(personFollowId('').length) : follow.sellerId);
      if (target && person) target.followerCount = Math.max(0, (target.followerCount ?? 0) - 1);
      else if (target?.sellerProfile) target.sellerProfile.followerCount = Math.max(0, target.sellerProfile.followerCount - 1);
    }
    drop(this.follows, (row) => row.followerId === id || row.sellerId === id || row.sellerId === personFollowId(id));
    const wants = new Set([...this.wants.values()].filter((want) => want.buyerId === id).map((want) => want.id));
    drop(this.wantOffers, (row) => wants.has(row.wantId));
    drop(this.wantSeekers, (row) => wants.has(row.wantId));
    drop(this.wants, (row) => wants.has(row.id));
    drop(this.storeReviews, (row) => row.subjectId === id);
  }

  async deleteListing(_sellerId: string, id: string): Promise<void> {
    this.listings.delete(id);
    for (const map of [this.comments, this.waitlist, this.likes] as Map<string, { listingId: string }>[]) {
      for (const [key, row] of map) if (row.listingId === id) map.delete(key);
    }
  }

  async deletePost(_channelId: string, id: string): Promise<void> {
    this.posts.delete(id);
  }

  async deleteLot(_sellerId: string, id: string): Promise<void> {
    this.lots.delete(id);
  }

  async deleteReview(_subjectId: string, id: string): Promise<void> {
    this.reviews.delete(id);
  }

  async updateDispute(dispute: Dispute): Promise<Dispute> {
    this.disputes.set(dispute.id, structuredClone(dispute));
    return dispute;
  }

  async saveDisputeIfVersion(dispute: Dispute, expectedVersion: number): Promise<Dispute | null> {
    const current = this.disputes.get(dispute.id);
    if ((current?.version ?? 0) !== expectedVersion) return null;
    const copy = structuredClone(dispute);
    this.disputes.set(dispute.id, copy);
    return structuredClone(copy);
  }

  async markThreadRead(threadId: string, handle: string): Promise<number> {
    const now = new Date().toISOString();
    let changed = 0;
    for (const message of this.messages.values()) {
      if (message.threadId !== threadId) continue;
      if (message.to.handle !== handle.toLowerCase() || message.readAt) continue;
      message.readAt = now;
      changed += 1;
    }
    return changed;
  }

  async listStoreOwners(): Promise<User[]> {
    return [...this.users.values()].filter((user) => user.sellerProfile !== null);
  }

  async listStoresManagedBy(userId: string): Promise<User[]> {
    return [...this.users.values()].filter((user) =>
      (user.sellerProfile?.managers ?? []).some((entry) => entry.userId === userId));
  }

  async listOrderFiguresForSeller(sellerId: string): Promise<OrderFigures[]> {
    return (await this.listOrdersForSeller(sellerId)).map((order) => {
      const figures: Record<string, unknown> = {};
      for (const field of ORDER_FIGURE_FIELDS) if (order[field] !== undefined) figures[field] = order[field];
      return figures as OrderFigures;
    });
  }

  async listOrderPlaces(sellerId: string | null, sinceIso: string): Promise<OrderPlaceFacts[]> {
    return [...this.orders.values()]
      .filter((order) => (sellerId === null || order.sellerId === sellerId) && (order.placedAt ?? null) !== null && order.placedAt! >= sinceIso)
      .map(({ id, sellerId: shop, status, quantity, unitPriceMinor, offerDiscountMinor, loyaltyOffMinor, placedAt, shipTo }) =>
        ({ id, sellerId: shop, status, quantity, unitPriceMinor, offerDiscountMinor, loyaltyOffMinor, placedAt, shipTo: shipTo ?? null }));
  }

  async listSellerOrdersIn(lotId: string, sellerId: string): Promise<Order[]> {
    return [...this.orders.values()].filter((order) =>
      order.lotId === lotId && order.sellerId === sellerId && isPlaced(order));
  }

  async listBuyerIdsForSeller(sellerId: string, since: string): Promise<string[]> {
    return [...new Set([...this.orders.values()]
      .filter((order) => order.sellerId === sellerId && isPlaced(order) && order.createdAt >= since)
      .map((order) => order.buyerId))];
  }

  async listOrdersForSeller(sellerId: string): Promise<Order[]> {
    return [...this.orders.values()].filter((order) => order.sellerId === sellerId && isPlaced(order));
  }

  async listOrdersAwaitingBuyerWord(): Promise<Order[]> {
    return [...this.orders.values()].filter((order) => isPlaced(order) && (order.status === 'shipped' || order.status === 'delivered') && !order.receivedAt
      && (order.hold.state === 'held' || (order.hold.state === 'none' && !order.trustCountedAt)));
  }

  async listOrdersAwaitingDelivery(): Promise<Order[]> {
    return [...this.orders.values()].filter((order) => isPlaced(order) && order.deliveryEta && !order.receivedAt && !order.completedAt
      && ['confirmed', 'in_fulfilment', 'shipped'].includes(order.status));
  }

  async listOrdersOwingRefund(): Promise<Order[]> {
    return [...this.orders.values()].filter((order) => order.status === 'payment_reversal_pending');
  }

  async listOrdersOwingReleaseFee(): Promise<Order[]> {
    return [...this.orders.values()].filter((order) => order.releaseFee);
  }

  async listOrdersWithStudioWork(): Promise<Order[]> {
    return [...this.orders.values()].filter((order) => order.artistJob?.status === 'working');
  }

  async listPosts(channelId: string, limit = 50): Promise<Post[]> {
    return [...this.posts.values()]
      .filter((post) => post.channelId === channelId)
      .sort(newestFirst)
      .slice(0, limit);
  }

  async listPinnedPosts(channelId: string): Promise<Post[]> {
    return [...this.posts.values()].filter((post) => post.channelId === channelId && post.pinned).sort(feedOrder);
  }

  async countPosts(channelId: string): Promise<number> {
    return [...this.posts.values()].filter((post) => post.channelId === channelId).length;
  }

  async listPostsForChannels(channelIds: readonly string[], limit = 60, options: PostPageOptions = {}): Promise<Post[]> {
    const wanted = new Set(channelIds);
    return [...this.posts.values()]
      .filter((post) => wanted.has(post.channelId) && inPage(post, options))
      .sort(feedOrder)
      .slice(0, limit);
  }

  async createPost(post: Post): Promise<Post> {
    this.posts.set(post.id, post);
    const forum = this.forums.get(post.channelId);
    if (forum) forum.postCount += 1;
    return post;
  }

  async listOpenGames(nowIso: string, limit: number): Promise<Post[]> {
    return [...this.posts.values()].filter((post) =>
      (post.contest && !post.contest.settledAt)
      || (post.guess && !post.guess.revealedAt)
      // Revealed or closed, and still waiting on the shop's own pick.
      || (post.guess?.prize?.judge === 'store' && !post.guess.paidAt)
      || (post.debate?.prize?.judge === 'store' && !post.debate.best)
      || (post.referral && !post.referral.settledAt)
      || (post.poll?.closesAt && (post.poll.closesAt >= nowIso
        || (post.debate && !post.resultsSentAt)
        || (post.poll.reward && !post.poll.reward.paidAt)))
      // Settled, and not everybody has been paid yet.
      || post.payoutsDue,
    ).slice(0, limit).map((post) => structuredClone(post));
  }

  async listGamePostsSince(sinceIso: string, limit: number): Promise<Post[]> {
    const after = (at: string | null | undefined) => Boolean(at) && at! >= sinceIso;
    return [...this.posts.values()].filter((post) => (post.contest || post.debate || post.guess)
      && (after(post.createdAt) || after(post.contest?.settledAt) || after(post.guess?.revealedAt) || after(post.resultsSentAt)))
      .sort(newestFirst).slice(0, limit).map((post) => structuredClone(post));
  }

  async listRecentPosts(limit: number): Promise<Post[]> {
    return [...this.posts.values()].sort(newestFirst).slice(0, limit);
  }

  async getPost(channelId: string, id: string): Promise<Post | null> {
    const post = this.posts.get(id);
    return post && post.channelId === channelId ? structuredClone(post) : null;
  }

  /** Read, changed and written in one step: nothing is awaited in between. */
  private mutateIn<T>(docs: Map<string, T>, id: string, change: (doc: T) => T | null): T | null {
    const current = docs.get(id);
    if (!current) return null;
    const next = change(structuredClone(current));
    if (!next) return structuredClone(current);
    docs.set(id, next);
    return structuredClone(next);
  }

  async mutatePost(channelId: string, id: string, change: (post: Post) => Post | null): Promise<Post | null> {
    const current = await this.getPost(channelId, id);
    if (!current) return null;
    const next = change(current);
    if (!next) return current;
    this.posts.set(id, next);
    return structuredClone(next);
  }

  async listForums(): Promise<Forum[]> {
    return [...this.forums.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  async getForum(id: string): Promise<Forum | null> {
    return this.forums.get(id) ?? null;
  }

  async createForum(forum: Forum): Promise<Forum> {
    this.forums.set(forum.id, forum);
    return forum;
  }

  async mutateForum(id: string, change: (doc: Forum) => Forum | null): Promise<Forum | null> {
    return this.mutateIn(this.forums, id, change);
  }
}

/** Newest first, by creation time. */
const newestFirst = (a: Post, b: Post) => (a.createdAt < b.createdAt ? 1 : -1);

export function normaliseIdentifier(identifier: string): string {
  const trimmed = identifier.trim().toLowerCase();
  // Phone numbers are compared without spacing or punctuation.
  return trimmed.includes('@') ? trimmed : trimmed.replace(/[\s()-]/g, '');
}

/** The reservation that makes a Google account belong to one Figmark account, and finds it in one read. */
export const googleIdentifier = (sub: string) => `google:${sub}`;

export function identifiersOf(user: User): string[] {
  const values = [user.email, user.phone, user.googleSub ? googleIdentifier(user.googleSub) : null].filter((v): v is string => Boolean(v));
  return values.map(normaliseIdentifier);
}

const likeKey = (userId: string, listingId: string) => `${userId}::${listingId}`;
const followKey = (followerId: string, sellerId: string) => `${followerId}::${sellerId}`;

