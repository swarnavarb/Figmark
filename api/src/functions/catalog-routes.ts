import { clip } from '../../../shared/clip.js';
import { shippingBandsProblem } from '../../../shared/shipping-bands.js';
import { sellerTierOf } from '../../../shared/verification.js';
import { lockedChange } from '../../../shared/listing-lock.js';
import {
  MAX_BUNDLE_COUNT, cleanBox, cleanPieces, cleanSetItems, fromPriceMinor, hasPieces, isPieceSold, mergePieces, piecesLeft, piecesName, publicPieces, repricedPieces, spreadUnits,
  type BundleCount, type ListingPiece, type OrderPiece,
} from '../../../shared/pieces.js';
import { FIND_SLACK, analyseThings, countThings, photoOpinion, readStoredPieces, storedPixels } from '../pieces.js';
import { fixOpen, fixSettledBy } from '../../../shared/listing-fix.js';
import { WAIT_MS, learnFromOperator, logCase, opinionWithin, type CaseOutcome, type ItemCount, type SellerChoice } from '../photo-check.js';
import { thingsInPhoto } from '../photo-things.js';
import { blocksDna, noteScan, photoDnaRecord, postedAsCard, savePhotoDna } from '../photo-dna-gate.js';
import { changeUser } from '../change.js';
import { sellerPhotos } from '../seller-photos.js';
import { cleanTags } from '../../../shared/shop-tags.js';
import { isShareCaption } from '../../../shared/share-captions.js';
import { MAX_THINGS } from '../../../shared/photo-things.js';
import { itemsHeld } from '../suspension.js';
import { listedInShop, sellerRefusal, shopStatusOf } from '../../../shared/shop-status.js';
import { proRefusal } from '../billing.js';
import { isProActive } from '../../../shared/billing.js';
import { PRIME_DAYS, PRIME_STEP, primeAfter } from '../../../shared/prime.js';
import { lockTimedOffers, repriceBasket, snapshotFromListing } from '../offers.js';
import { cleanOffers, preOrderOfferClash, shippingOfferClash } from '../../../shared/offers.js';
import { randomUUID } from 'node:crypto';
import { forgetFollowerCount, realFollowerCount } from '../follower-count.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { CONDITION_TAGS, type Sourcing } from '../../../shared/enums.js';
import {
  authenticityValues, canonicalCategory, categoriesIn, cleanAttributes, cleanPieceFacts, conditionTagFor,
  PRICE_RANGE_MESSAGE, listablePrice, matchesSearchLoosely, priceCeiling,
} from '../../../shared/catalog.js';
import { PERSON_FOLLOW, isPersonFollow, storeTag } from '../../../shared/storefront.js';
import { can } from '../../../shared/stores.js';
import { AWAITING_LOT_ID, DIRECT_LOT_ID, lotIsDone } from '../../../shared/fulfilment.js';
import { LISTING_TITLE_MAX, listingTextProblem } from '../../../shared/listing-text.js';
import { lotNo, lotNumberFrom, readPreLot } from '../../../shared/routes.js';
import type {
  ForwarderProfile,
  FirstDibs, Listing, ListingComment, Order, PreOrderFullRule, PreOrderShortRule, RegionBox, StageEvent,
} from '../../../shared/models.js';
import { GONE, personRef } from '../../../shared/parties.js';
import { REACTIONS, REACTION_META, isReaction, type ReactionKind } from '../../../shared/social.js';
import { actorName, andOthers, gistOf, toWhom, whose } from '../../../shared/notifications.js';
import { notify, storeCrew } from './notify.js';
import { hasPaymentDetails, isExpired, isMultiple, isOffSale } from '../../../shared/payments.js';
import { awaitingPaymentCheck } from '../../../shared/orders.js';
import { BANNED_FROM_BUYING, BANNED_FROM_COMMENTING, banScopesFor, isBanned } from '../../../shared/shop-bans.js';
import { afterDealProblem, dealMovedOn, inStepWithPrice, restartedClock } from '../../../shared/deals.js';
import { tellDealEdited } from './message-routes.js';
import { cleanEta, etaProblem, type DeliveryEta } from '../../../shared/delivery-eta.js';
import { cleanCostSheet } from '../../../shared/profit.js';
import { BUMP_GUARD_MS, emptyQuestState, tidyQuestState } from '../../../shared/quest.js';
import { emptyGrowth, tidyGrowth } from '../../../shared/store-growth.js';
import { getAuthService } from '../auth/index.js';
import { listingsAt } from '../data/batch.js';
import { getRepository } from '../data/index.js';
import type { SellerCardSource } from '../data/repository.js';
import { loadReports, moderation, changeReports } from '../moderation.js';
import type { ContentReport } from '../../../shared/moderation.js';
import { isLive } from '../../../shared/service-stores.js';
import { claimPhotos } from '../storage/release.js';
import { getPhotoStore, ownPhotoName } from '../storage/index.js';
import { error, handler, json } from './http.js';
import { acceptedPlace, checkoutUnitPriceMinor, freeDealCheckouts, releaseHold, repriceCheckout } from './placement.js';
import {
  affiliateFor, claimCookieReferrals, offersAffiliate, recordReferral, referralCookie, referralsInCookie,
  resolveShortCode, shortCodeFor, verifyAffiliateToken,
} from '../affiliate.js';
import { recordOpen } from '../share.js';
import {
  AFFILIATE_PARAM, SHORT_LINK_PREFIX, affiliateUnitMinor, cleanAffiliateMinor, cleanBuyerOffMinor, linkDiscountMinor,
} from '../../../shared/affiliate.js';
import { closeDuePreOrdersSoon, holdsPlace, reconcilePreOrder, rosterOf, roundRows, verifiedReferrer, waitlistPayProblem } from './preorder.js';
import { FULL_RULES, SHORT_RULES, bookingsClosed, cutoffProblem, monthIso, releaseProblem, thresholdProblem } from '../../../shared/preorder.js';
import { ALLOWED_TYPES, MAX_PHOTO_BYTES } from './template-routes.js';
import { sniffImageType } from '../storage/sanitize.js';
import {
 coversNamed, cropPixels, overlapOfBoxes, isolatedFingerprints, itemColour, printsOfPixels, readBox, regionFingerprint,
  storedPrintsAt, tiltedFingerprints,
} from '../image-hash.js';
import { canDecode, decodePhoto, encodeJpeg, type Raw } from '../storage/compress.js';
import { loadWebp } from '../storage/webp.js';
import {
  PHOTO_RESULTS, leadPhotoName, looksBesideMatches, namedBoxes, onlyAlike, pictureLooksEach, rankMatches, relatedItems, suggestionsFor,
  type LearnedHash,
} from '../photo-search.js';
import { alreadyRead, everListed, findSales, onSale, type PhotoSales } from '../photo-sales.js';
import { announceFirstDibs, firstDibsView, holdView, restockView, startFirstDibs, tellHoldsLapsed, tellPriceDropped, tellRestocked } from './stock-alert-routes.js';
import { tooFast, clientIp } from '../rate-limit.js';
import { describePhoto, visionAvailable, type PhotoDescription } from '../vision.js';
import { refreshIdentity } from '../shop-identity.js';
import { repriceDrop } from './power-sale.js';
import { refreshIfStale } from '../seller-stats.js';
import { isViewSource, searchTerm } from '../../../shared/seller-data.js';
import { recordSearch } from '../search-log.js';
import { alertWantsListed } from './want-routes.js';
import { dnasForListing, holds, itemsOf, summaryOf, thingsNamed } from '../dna.js';
import type { DnaSummary } from '../../../shared/dna.js';
import { alertForListing } from '../dna-follow.js';
import { forgetRecentWrites, withRecentWrites } from '../data/listing-writes.js';

/**
 * The refusal for publishing from a shop buyers cannot pay: with no UPI id,
 * QR code or bank account, Buy now would only lead to a checkout where every
 * way to pay is switched off.
 */
export function noPaymentDetails(forAnotherShop: boolean) {
  return error(409, 'no_payment_details', forAnotherShop
    ? 'This shop has no payment details yet, so buyers could not pay for the item. Ask the owner to add a UPI id, QR code or bank account first.'
    : 'Add your payment details first (a UPI id, QR code or bank account) so buyers can pay you. Shop → Settings → Payment details.');
}

/** Public seller summary attached to feed cards and listing pages. */
function toSellerCard(user: SellerCardSource) {
  // A day-old count is redone in the background: a parcel can go overdue with nobody pressing anything.
  void getRepository().then((repository) => refreshIfStale(repository, user)).catch(() => null);
  return {
    id: user.id,
    displayName: user.displayName,
    storefrontName: user.sellerProfile?.storefrontName ?? user.displayName,
    level: storeTag(user.sellerProfile?.levelCache),
    storefrontSlug: user.sellerProfile?.storefrontSlug ?? null,
    // The shop's own handle: where its page is, and where a message to it goes.
    username: user.sellerProfile?.username ?? null,
    tier: user.sellerProfile ? sellerTierOf(user) : 'unverified',
    // Pro, the subscription: the badge beside the shop's name.
    pro: isProActive(user.pro),
    dispatchRegion: user.sellerProfile?.dispatchRegion ?? null,
    followerCount: user.sellerProfile?.followerCount ?? 0,
    trustScore: user.sellerTrust.score,
    // Whether any order with the shop has completed. Until one has, the score
    // is the formula's starting point, so the card says "not rated yet". The
    // count itself stays private, as a shop's sales always do.
    rated: (user.sellerTrust.completedTransactions ?? 0) > 0,
    // Worked out from the shop's orders against the delivery time each listing
    // promised (api/src/seller-stats.ts); null until five orders are measured.
    onTimeDispatchRate: user.sellerTrust.onTimeDispatchRate,
    onTimeMeasured: user.sellerTrust.onTimeMeasured ?? 0,
    repeatCustomerRate: user.sellerTrust.repeatCustomerRate,
    // How fast the shop answers a booking or a payment. A shop's sales total
    // is never shown to buyers, here or anywhere else.
    confirmHours: user.sellerTrust.confirmHours ?? null,
    memberSince: user.createdAt,
    // The shop's own picture and banner, so its card looks like its page.
    photoUrl: user.sellerProfile?.photoUrl ?? null,
    coverUrl: user.sellerProfile?.coverUrl ?? null,
    // Open, paused or stopped for orders, so a card can say so before Buy is pressed.
    orderState: shopStatusOf(user.sellerProfile?.orderStatus).state,
    // Whether the shop has said where to send money. Without it nothing can be
    // paid for, so Buy is not offered - better than a dead end at checkout.
    takesPayment: hasPaymentDetails(user.sellerProfile?.payment),
    // When a pause lifts on its own; null otherwise.
    orderUntil: shopStatusOf(user.sellerProfile?.orderStatus).until,
  };
}

/** Listings a catalog read returns when it names no limit: see listListings. */
const FEED_PAGE = 100;
/** The most one catalog read returns, however many times "Show more" is pressed. */
const FEED_MAX = 1000;
/** The newest items a search that found nothing is held up against for a close match. */
const LOOSE_POOL = 400;

/**
 * GET /api/feed - the unified catalog.
 *
 * Public, because browsing is the default entry point and must render before
 * anyone signs in. The order is the same for everyone; when a session is
 * present the viewer's bookmarks are marked.
 */
async function feed(request: HttpRequest, _context: InvocationContext) {
  const [repository, auth] = await Promise.all([getRepository(), getAuthService()]);

  // A heading is shorthand for the categories under it, resolved here rather
  // than stored on the row, so re-housing a category is an edit to one file
  // instead of a migration.
  const group = request.query.get('group')?.trim();
  // The catalog does not depend on who is reading, so it is asked for at once,
  // alongside the session; the reader's follows and saves follow the session.
  // "Show more" asks for a longer list rather than the next page: "newest"
  // merges two orderings (listed and bumped), which only a longer list of it
  // keeps straight. What the reader already holds is not worked out or sent
  // again, though: `after` names the last item they were given, and the answer
  // is what follows it. Capped, so it stays a read.
  const limit = Math.min(FEED_MAX, Math.max(FEED_PAGE, Math.ceil((Number(request.query.get('limit')) || FEED_PAGE) / FEED_PAGE) * FEED_PAGE));
  // "Original" and "copies" are the two questions buyers actually ask, and each
  // is several stored values (Original and Official; First copy, 7A and so on),
  // so they are resolved here from the category definitions rather than being
  // hard-coded into a filter. Anything else is taken as one exact value.
  const authenticityParam = request.query.get('authenticity')?.trim();
  const authenticity = !authenticityParam
    ? undefined
    : authenticityParam === 'genuine'
      ? authenticityValues(true)
      : authenticityParam === 'copies'
        ? authenticityValues(false)
        : [authenticityParam];
  // Searching for something by name: what ended is still worth finding - to
  // see what it sold for, save it, or follow the shop - so it comes back too,
  // after everything that can be bought. Browsing shows only what is on sale.
  const searching = Boolean(searchTerm(request.query.get('q'))) && !request.query.get('seller');
  const catalogQuery = {
    limit,
    search: request.query.get('q') ?? undefined,
    category: request.query.get('category') ?? undefined,
    categories: group ? categoriesIn(group) : undefined,
    condition: request.query.get('condition') ?? undefined,
    type: request.query.get('type') ?? undefined,
    size: request.query.get('size') ?? undefined,
    authenticity,
    kind: request.query.get('kind') ?? undefined,
    sort: request.query.get('sort') ?? undefined,
    maxPriceMinor: priceCeiling(request.query.get('maxPrice')),
    minPriceMinor: priceCeiling(request.query.get('minPrice')),
    // One shop's live stock, for its storefront.
    sellerId: request.query.get('seller') ?? undefined,
    // What has ended is left out before the page is counted, so a run of ended
    // items never hides the live ones behind them.
    onSaleOnly: true,
  };
  // A search shows what has ended too, in whatever room is left after all that can be bought.
  const readCatalog = async () => {
    const live = await repository.listListings(catalogQuery);
    if (!searching || live.length >= limit) return live;
    const have = new Set(live.map((listing) => listing.id));
    const every = await repository.listListings({ ...catalogQuery, onSaleOnly: false, withEnded: true });
    return [...live, ...every.filter((listing) => !have.has(listing.id))].slice(0, limit);
  };
  // A search that finds nothing as typed is read again for what it most
  // likely meant: the same filters without the words, the newest LOOSE_POOL of
  // them, kept when a slip or two away from the term ("godzila", "godzla").
  const catalogRead = readCatalog().then(async (exact) => {
    if (!searching || exact.length > 0) return { found: exact, near: false };
    const pool = await repository.listListings({ ...catalogQuery, search: undefined, limit: LOOSE_POOL, onSaleOnly: false, withEnded: true });
    const term = catalogQuery.search ?? '';
    // One slip first; two in a longer word only if one found nothing.
    let found = pool.filter((listing) => matchesSearchLoosely(listing, term));
    if (found.length === 0) found = pool.filter((listing) => matchesSearchLoosely(listing, term, true));
    return { found, near: found.length > 0 };
  });
  catalogRead.catch(() => undefined);
  // Every feed load is a chance to settle campaigns whose cutoff passed unseen.
  closeDuePreOrdersSoon(repository);
  const viewer = await auth.getCurrentUser(request);
  const [followedSellerIds, liked, { found, near }] = await Promise.all([
    viewer ? repository.listFollowedSellerIds(viewer.id) : Promise.resolve([] as string[]),
    viewer ? repository.listLikedListingIds(viewer.id) : Promise.resolve([] as string[]),
    catalogRead,
  ]);
  const likedIds = new Set(liked);
  // Sold or taken down since, the last item they hold is not in the list to
  // go on from: the whole of it is sent, and takes the place of what they have.
  const after = request.query.get('after');
  const held = after ? found.findIndex((listing) => listing.id === after) : -1;
  const catalog = held >= 0 ? found.slice(held + 1) : found;
  // Expired is read off the clock, so it is filtered here rather than stored.
  const listings = catalog.filter((listing) => listing.status === 'active' && !isOffSale(listing));
  const ended = searching ? catalog.filter((listing) => !listings.includes(listing)) : [];
  // A shop that stopped taking orders leaves the Shop feed and search; its
  // own page (asked for with ?seller=) still shows everything it has up.
  // Both read their shops and lots at once rather than one after the other.
  const [liveCards, endedCards] = await Promise.all([
    feedCards(repository, listings, likedIds, { keepStopped: Boolean(request.query.get('seller')) }),
    ended.length > 0 ? feedCards(repository, ended, likedIds, { keepEnded: true }) : Promise.resolve([]),
  ]);
  const all = [
    ...liveCards,
    // Last, and saying why it cannot be bought.
    ...endedCards.map((card) => ({ ...card, ended: endedWhy(card) })),
  ];
  // Two questions asked of the shop and the promise rather than the item row:
  // how far the shop is trusted, and how soon it says the parcel arrives.
  // Answered here, after the shops are read, so the stored query stays the same.
  const minTrust = Number(request.query.get('minTrust')) || 0;
  const maxDays = Number(request.query.get('maxDays')) || 0;
  const cards = all.filter((card) =>
    (minTrust <= 0 || (card.seller?.trustScore ?? 0) >= minTrust)
    && (maxDays <= 0 || (card.deliveryEta != null && card.deliveryEta.maxDays <= maxDays)));

  // A catalog search is counted, by term and whether anything came back: the
  // shops' Data screens show what buyers look for, and what nobody stocks.
  // First page only, so "Show more" is not a second search.
  const searched = searchTerm(request.query.get('q'));
  if (searched && !request.query.get('seller') && !request.query.get('limit')) {
    void recordSearch(repository, searched, listings.length === 0).catch(() => undefined);
  }

  return json(200, {
    listings: cards,
    // Facets are derived from the live catalog so the filter chips can never
    // offer a category that has nothing behind it. Note that this narrows with
    // the filters, which is the point: it answers "what else is in here", not
    // "what exists somewhere".
    categories: [...new Set(cards.map((l) => l.category))].sort(),
    followedSellerIds,
    // Under a page's worth: this is every match there is, so a search typed
    // further can narrow these on the device instead of asking again. Close
    // matches are never complete: typing further may yet match exactly.
    complete: !near && found.length < limit,
    // What to ask for the next part `after`, while there may be one.
    ...(!near && found.length >= limit ? { next: found.at(-1)!.id } : {}),
    // Only what follows `after`, to be added to what the reader holds.
    ...(held >= 0 ? { more: true } : {}),
    // Nothing matched the term as typed; these are what it most likely meant.
    ...(near ? { near: true } : {}),
  });
}

/** Why an ended listing in a search cannot be bought. */
function endedWhy(listing: Listing): 'sold_out' | 'expired' | 'bookings_closed' {
  if (listing.status === 'sold_out') return 'sold_out';
  return isExpired(listing) ? 'expired' : 'bookings_closed';
}

/**
 * Listings as catalogue cards: one photo, a cut description, the shop's card,
 * when its lot ships, and whether this reader saved it. Expired items and the
 * items of shops that stopped taking orders are left out, unless `keepStopped`
 * (a shop's own page shows everything it has up).
 *
 * Shared by the Shop feed and Discover's finds, so a card reads the same in both.
 */
export async function feedCards(
  repository: Awaited<ReturnType<typeof getRepository>>, catalog: readonly Listing[], likedIds: ReadonlySet<string>,
  { keepStopped = false, keepEnded = false }: { keepStopped?: boolean; keepEnded?: boolean } = {},
) {
  const listings = keepEnded ? [...catalog] : catalog.filter((listing) => !isOffSale(listing));
  // Only the lots these listings ride in, not every lot on the site.
  const lotKeys = [...new Map(listings.filter((l) => l.lotId).map((l) => [l.lotId!, l.sellerId])).entries()];
  const [sellers, lots] = await Promise.all([
    repository.listSellerCardsByIds([...new Set(listings.map((l) => l.sellerId))]),
    Promise.all(lotKeys.map(([lotId, sellerId]) => repository.getLot(sellerId, lotId))),
  ]);
  const sellerById = new Map(sellers.map((s) => [s.id, toSellerCard(s)]));
  const stopped = new Set(sellers.filter((s) => !listedInShop(s.sellerProfile?.orderStatus)).map((s) => s.id));
  const shown = keepStopped || stopped.size === 0 ? listings : listings.filter((listing) => !stopped.has(listing.sellerId));
  // The lot contributes exactly one buyer-visible fact: when it ships.
  const dispatchByLot = new Map(lots.filter((l) => l !== null).map((l) => [l.id, l.estimatedDispatchAt]));
  return shown.map((listing) => ({
    ...cardListing(publicListing(listing)),
    liked: likedIds.has(listing.id),
    seller: sellerById.get(listing.sellerId) ?? null,
    estimatedDispatchAt: listing.lotId ? (dispatchByLot.get(listing.lotId) ?? null) : null,
  }));
}

/** GET /api/listings/{id} - detail, with seller, lot, comments and like state. */
/**
 * Whether this reader may see the listing at all. A private deal is the
 * buyer's it was made for and the shop's, and nobody else's - so nobody else
 * can save it, comment on it or buy it either.
 */
async function canSee(
  repository: Awaited<ReturnType<typeof getRepository>>,
  listing: Listing,
  viewerId: string | undefined,
  manages: () => Promise<boolean> = () => mayManage(repository, listing, viewerId),
) {
  // A shop that owes platform fees past their due date is hidden from
  // everybody but itself until it pays.
  if (listing.feeHold) return manages();
  return !listing.privateFor || viewerId === listing.privateFor || await manages();
}

/**
 * A listing as anyone outside the shop may see it: without what it cost the
 * shop, and without its price history. A buyer is only ever shown "was" - the
 * highest price it has been on sale at, when it has come down since - so that
 * is all that leaves; every other change of price stays the shop's.
 */
function publicListing(listing: Listing): Listing {
  const {
    costSheet: _cost, costSheetPrevious: _history, orderCosts: _orders, orderBook: _book, priceHistory, restockWatch: _watch, firstDibs,
    // Who is paying for it right now is nobody else's business; readers get `stockHold` instead.
    stockHolds: _holds, stockMoves: _moves,
    ...rest
  } = listing;
  // Who voted is the voters' business: a reader sees only when it opens.
  if (firstDibs) (rest as Listing).firstDibs = { ...firstDibs, voterIds: [] };
  // Which order holds each piece is the shop's business: a reader sees only that it sold.
  if (rest.pieces?.length) (rest as Listing).pieces = publicPieces(rest.pieces);
  // What the fee was counted from is the shop's and Figmark's business.
  delete (rest as Listing).foundBoxes;
  // Each item's fingerprint is for matching here; a lot can carry dozens, and no reader uses them.
  (rest as Listing).photos = rest.photos.map(({ regions: _regions, ...photo }) => photo);
  const highest = Math.max(0, ...(priceHistory ?? []).map((entry) => entry.priceMinor));
  return highest > listing.priceMinor
    ? { ...rest, priceHistory: [{ priceMinor: highest, at: listing.createdAt }] }
    : rest;
}

/** How much of a description a card carries: enough for a line or two, never the whole text. */
const CARD_DESCRIPTION = 240;

/**
 * A listing as a catalogue card draws it. A card shows one photo, so only the
 * one it leads with travels, and the description is cut to what a card can
 * hold. The item's own page reads the whole listing. A hundred cards with every
 * photo and every word was most of the feed's weight.
 */
function cardListing(listing: Listing): Listing {
  const photos = listing.photos ?? [];
  const lead = photos.find((photo) => photo.isPrimary) ?? photos[0];
  const description = listing.description ?? '';
  return {
    ...listing,
    photos: lead ? [lead] : [],
    description: description.length > CARD_DESCRIPTION ? `${clip(description, CARD_DESCRIPTION).trimEnd()}…` : description,
  };
}

async function listingDetail(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A listing id is required.');

  const [repository, auth] = await Promise.all([getRepository(), getAuthService()]);
  // Who is reading does not depend on the listing, so both are asked at once.
  const [listing, viewer] = await Promise.all([repository.getListing(id), auth.getCurrentUser(request)]);
  if (!listing) return error(404, 'not_found', 'No such listing.');

  // Whether the reader runs this shop: asked at most once - the visibility
  // check and the answer's cost sheet both need it, and it reads the shop's account.
  let managing: Promise<boolean> | null = null;
  const manages = () => (managing ??= mayManage(repository, listing, viewer?.id));

  // A private deal is visible to the buyer it was made for and the shop that
  // made it, and to nobody else - not even as "sold".
  if (!(await canSee(repository, listing, viewer?.id, manages))) return error(404, 'not_found', 'No such listing.');
  // The shop's own visits are not interest in it.
  // Counted under where the viewer came from, which the app says; never who they are.
  const from = request.query.get('from');
  if (viewer?.id !== listing.sellerId) void repository.countView(listing, isViewSource(from) ? from : 'other');
  // A buyer it was set aside for let the time run out: whoever asked hears now, not at the next clock run.
  if ((listing.stockHolds ?? []).some((hold) => Date.parse(hold.until) <= Date.now() && !hold.toldAt)) {
    void tellHoldsLapsed(repository, [listing]).catch(() => 0);
  }

  // Everything below depends only on the listing and the reader, not on each
  // other, so it is all asked at once: the page used to wait for each of these
  // in turn - comments, then their authors, then moderation, the lot, the
  // pre-order roster, the referral - a dozen database round trips end to end.

  // A comment keeps the name it was written under, which is right, but the
  // address has to be current - so it is resolved now rather than frozen into
  // the row. A commenter is a person, so it opens their page, not a shop.
  // A comment an operator took down after a dispute is gone for every reader;
  // the rest carry what the button under them needs to say.
  const commentsRead = (async () => {
    const [rawComments, moderated] = await Promise.all([repository.listComments(id), moderation(repository)]);
    const commenters = await repository.listUsersByIds([
      ...new Set(rawComments.map((comment) => comment.authorId)),
    ]);
    const commenterOf = new Map(commenters.map((person) => [person.id, person]));
    return rawComments
      .filter((comment) => !moderated.isRemoved('comment', comment.id))
      .map((comment) => ({
        ...publicComment(comment, viewer?.id ?? null),
        ...(commenterOf.has(comment.authorId) ? {} : { authorName: GONE }),
        author: personRef(commenterOf.get(comment.authorId), GONE),
        moderation: moderated.mark('comment', comment.id, viewer?.id),
      }));
  })();

  // Deliberately not returning the lot: which consignment an item rides in,
  // who else is in it and what stage it is at are the seller's business. The
  // buyer gets the dispatch estimate, and their own order's tracking later.
  const lotRead = listing.lotId ? repository.getLot(listing.sellerId, listing.lotId) : Promise.resolve(null);

  // A campaign whose cutoff has passed is noticed by somebody opening it -
  // there is no scheduler here - and the page needs the roster anyway, so the
  // read that draws it is the read that settles it.
  const preOrderRead = (async () => {
    const settled = listing.preOrder
      ? await reconcilePreOrder(repository, listing)
      : { listing, entries: [], orders: [] };
    const preOrder = listing.preOrder
      ? await rosterOf(repository, settled.listing, settled.entries, settled.orders, viewer?.id ?? null, await manages())
      : null;
    return { settled, preOrder };
  })();

  // Affiliate links. Whoever is reading gets their own link to share; whoever
  // arrived through somebody else's is remembered against their account, so
  // the credit holds when they sign up first or come back days later to buy.
  const affiliateOn = offersAffiliate(listing);
  const referralRead = (async () => {
    const linkFrom = affiliateOn ? verifyAffiliateToken(listing.id, request.query.get(AFFILIATE_PARAM)) : null;
    let referrerId = linkFrom && linkFrom !== viewer?.id && linkFrom !== listing.sellerId ? linkFrom : null;
    if (viewer && affiliateOn) {
      // A short link opened before signing in is held in a cookie until now.
      await claimCookieReferrals(repository, request, viewer.id);
      const account = await repository.getUserById(viewer.id);
      if (account && referrerId) await recordReferral(repository, account, listing, referrerId);
      referrerId ??= account?.referrals?.find((entry) => entry.listingId === listing.id)?.referrerId ?? null;
    }
    if (!viewer && affiliateOn) {
      referrerId ??= referralsInCookie(request).find((entry) => entry.listingId === listing.id)?.referrerId ?? null;
    }
    return referrerId ? repository.getUserById(referrerId) : null;
  })();

  const [sellers, likedIds, followed, comments, lot, { settled, preOrder }, referredBy, isManager] = await Promise.all([
    repository.listUsersByIds([listing.sellerId]),
    viewer ? repository.listLikedListingIds(viewer.id) : Promise.resolve([]),
    viewer ? repository.listFollowedSellerIds(viewer.id) : Promise.resolve([]),
    commentsRead,
    lotRead,
    preOrderRead,
    referralRead,
    manages(),
  ]);

  // Units taken by an "I paid" the shop has not confirmed are held, not sold:
  // the "N sold" line and the sold-out state wait for the shop's answer.
  const checking = (listing.soldCount ?? 0) > 0 || listing.status === 'sold_out' || listing.quantityAvailable <= 0
    ? (await repository.listOrdersForListing(listing.id)).filter(awaitingPaymentCheck)
    : [];
  const checkingUnits = checking.reduce((sum, order) => sum + (order.pieces?.length || order.quantity), 0);
  // Claims made before "N sold" left them out are still in the stored count.
  const stillCounted = checking.filter((order) => order.soldCounted !== false)
    .reduce((sum, order) => sum + (order.pieces?.length || order.quantity), 0);
  const shown = isManager ? settled.listing : publicListing(settled.listing);
  return json(200, {
    affiliate: affiliateOn ? {
      /** What one sale through a link pays, in paise. */
      amountMinor: affiliateUnitMinor(listing.affiliate, listing.priceMinor),
      /** What a buyer through somebody's link saves per unit, in paise; 0 when the shop offers none. */
      buyerOffMinor: linkDiscountMinor(listing.affiliate),
      /** Whether the reader may have a link of their own: anybody signed in but the shop. */
      canShare: Boolean(viewer && viewer.id !== listing.sellerId),
      referredBy: referredBy && !referredBy.suspended ? personRef(referredBy) : null,
    } : null,
    // What the item cost the shop is the shop's own business.
    listing: stillCounted > 0 ? { ...shown, soldCount: Math.max(0, (shown.soldCount ?? 0) - stillCounted) } : shown,
    /** The group behind the meter: counts, roster, and the reader's own place. */
    preOrder,
    seller: sellers[0] ? toSellerCard(sellers[0]) : null,
    estimatedDispatchAt: lot?.estimatedDispatchAt ?? null,
    comments,
    liked: likedIds.includes(id),
    following: followed.includes(listing.sellerId),
    isOwn: viewer?.id === listing.sellerId,
    /** "Tell me when it's back": whether this reader asked, and how many have. */
    restockAlert: restockView(listing, viewer?.id ?? null),
    /** A stock poll's voters' head start, as this reader stands in it. */
    firstDibs: firstDibsView(listing, viewer?.id ?? null),
    /** "Someone is buying this right now": set while what is left is set aside for a buyer paying directly. */
    stockHold: holdView(listing, viewer?.id ?? null),
    /**
     * Out of stock only because a buyer says they paid and the shop has not
     * confirmed it yet: reserved, not sold. It comes back if the money never came.
     */
    paymentCheck: checkingUnits > 0 && !isMultiple(listing) && (listing.status === 'sold_out' || listing.quantityAvailable <= 0),
    /** What this shop keeps the reader out of - buying, messaging, commenting - so the page says so up front. */
    restricted: viewer && viewer.id !== listing.sellerId ? banScopesFor(sellers[0], viewer.id) : [],
  });
}

/**
 * GET /api/listings/{id}/similar - other things somebody looking at this
 * might want: the same category first, then whatever shares its tags, then
 * more from the same shop. Never the item itself, and never anything hidden.
 */
async function similarListings(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A listing id is required.');
  const repository = await getRepository();
  const listing = await repository.getListing(id);
  if (!listing) return error(404, 'not_found', 'No such listing.');

  const tags = new Set(listing.tags.map((tag) => tag.toLowerCase()));
  // From the catalogue kept in memory, not a fresh cross-partition read: this
  // shelf sits under every item, and on the database it arrived seconds after
  // the page. A listing from the last minute shows up on the next look.
  const pool = (await everyListing(repository)).filter((entry) =>
    entry.id !== listing.id && entry.status === 'active' && !entry.unlisted && !entry.feeHold
    && !isOffSale(entry) && !entry.privateFor);
  const score = (entry: Listing) =>
    (entry.category === listing.category ? 10 : 0)
    + entry.tags.filter((tag) => tags.has(tag.toLowerCase())).length * 4
    + (entry.sellerId === listing.sellerId ? 2 : 0)
    + (entry.condition === listing.condition ? 1 : 0)
    // Close in price is closer in kind than the same price twice as far off.
    + Math.max(0, 2 - Math.abs(Math.log2(Math.max(1, entry.priceMinor) / Math.max(1, listing.priceMinor))));
  const picks = pool
    .map((entry) => ({ entry, score: score(entry) }))
    .filter((pick) => pick.score >= 2)
    .sort((a, b) => b.score - a.score || b.entry.createdAt.localeCompare(a.entry.createdAt))
    .slice(0, 12)
    .map((pick) => pick.entry);

  // Whose item it was, for the page an item leaves behind - never for a private deal.
  const from = listing.privateFor ? null : listing.sellerId;
  const sellers = await repository.listUsersByIds([...new Set([...picks.map((entry) => entry.sellerId), ...(from ? [from] : [])])]);
  const sellerById = new Map(sellers.map((seller) => [seller.id, toSellerCard(seller)]));
  const shop = sellers.find((seller) => seller.id === from);
  return json(200, {
    shop: shop?.username ? { handle: shop.username, name: shop.sellerProfile?.storefrontName ?? shop.displayName } : null,
    listings: picks.map((entry) => ({
      ...publicListing(entry),
      liked: false,
      seller: sellerById.get(entry.sellerId) ?? null,
      estimatedDispatchAt: null,
    })),
  });
}

/**
 * POST /api/search/photo - the catalogue, ranked against a photo.
 *
 * A photo of several things is told apart into its items - by Claude, which
 * names them and says where each is, and by the picture itself, where each
 * thing stands off its backdrop - and the answer lists them, each with a peek
 * at its best matches, so the shopper can tap one. The whole photo searches
 * with every item in it at once; `region` (left, top, width, height, as
 * fractions) searches with one item, or any box the shopper draws.
 *
 * The photo arrives as a data URL and is never stored - not in the photo store,
 * not in the database, not in a log. It is fingerprinted and, when vision is
 * on, described by Claude, in memory, and dropped when the request ends.
 * Public like the catalogue itself, and limited per account - or per address
 * for a guest - because each search may be a paid call to Claude.
 */
async function photoSearch(request: HttpRequest, _context: InvocationContext) {
  const [repository, auth] = await Promise.all([getRepository(), getAuthService()]);
  const viewer = await auth.getCurrentUser(request);
  const who = viewer?.id ?? `ip:${clientIp(request)}`;
  // A search Claude reads costs money and is held to fewer; one matched by picture alone is not.
  const slow = await tooFast(who, visionAvailable() ? 'photosearch' : 'photopicture');
  if (slow) return slow;

  let body: { dataUrl?: string; region?: unknown; boxes?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const match = /^data:([a-z/+-]+);base64,(.+)$/i.exec(body.dataUrl ?? '');
  if (!match) return error(400, 'invalid_photo', 'Send the photo as a base64 data URL.');
  const contentType = match[1]!.toLowerCase();
  if (!ALLOWED_TYPES.includes(contentType)) {
    return error(400, 'invalid_photo', 'Photos must be JPEG, PNG, WebP or GIF.');
  }
  const bytes = new Uint8Array(Buffer.from(match[2]!, 'base64'));
  if (bytes.byteLength === 0) return error(400, 'invalid_photo', 'That photo is empty.');
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    return error(413, 'photo_too_large', 'That photo is too large. Try a smaller one.');
  }
  // Never stored, but it is decoded and sent on to be read, so it has to be
  // the picture it says it is.
  if (sniffImageType(bytes) !== contentType) {
    return error(400, 'invalid_photo', 'That file is not the kind of picture it says it is.');
  }
  const region = body.region === undefined || body.region === null ? null : readBox(body.region);
  if (body.region != null && !region) return error(400, 'invalid_region', 'Pick an item inside the photo.');
  // The things the phone found in the photo, if it looked: a box that is not one is passed over.
  const boxes = (Array.isArray(body.boxes) ? body.boxes : []).slice(0, MAX_THINGS)
    .map(readBox).filter((box): box is RegionBox => box !== null);

  let raw: Raw | null = null;
  if (contentType === 'image/webp') await loadWebp();
  if (canDecode(contentType)) {
    try { raw = decodePhoto(bytes, contentType); } catch { raw = null; }
  }
  if (region && !raw) return error(422, 'unreadable_photo', 'Could not read that photo to pick an item in it. Try a JPEG.');

  // The whole catalogue, from the copy kept for photo answers: no read of its
  // own, and every listing rather than the newest hundred.
  const searched = region
    ? await searchOneItem(raw!, region)
    : await searchWholePhoto(bytes, contentType, raw, boxes);
  const all = await everyListing(repository);
  if (searched.hashes.length === 0 && searched.descriptions === null) {
    return error(422, 'unreadable_photo', 'Could not read that photo. Try a JPEG, or a clearer picture.');
  }
  const pool = all.filter((listing) => onSale(listing) && everListed(listing));
  const learned: LearnedHash[] = [];
  const descriptions = searched.descriptions ?? [];
  // The photo as a whole, and every item in it: any of them may match.
  const [looks] = await pictureLooksEach(pool, [searched.hashes], learned);
  const matches = rankMatches(pool, onlyAlike(looks!), descriptions, PHOTO_RESULTS);
  // Beside the matches: listings named almost the same, and the same shape in other colours.
  const suggested = suggestionsFor(pool, matches, looks!, await looksBesideMatches(pool, matches, looks!, learned));
  const suggestedIds = new Set(suggested.map((entry) => entry.listing.id));
  const found = [...matches, ...relatedItems(pool, matches, descriptions[0] ?? null).filter((listing) => !suggestedIds.has(listing.id))];
  // Where each thing is, and what to call it: what Claude read it as, or its colour. Each
  // is searched on its own only when picked, so a look at the whole photo stays one pass.
  const items = searched.items.map((item) => ({
    box: item.box,
    label: item.description?.query || (item.colour ? `${item.colour} item` : null),
  }));
  const storing = storeLearned(repository, learned);

  const likedIds = viewer ? new Set(await repository.listLikedListingIds(viewer.id)) : new Set<string>();
  const shown = [...found, ...suggested.map((entry) => entry.listing)];
  const sellers = await repository.listUsersByIds([...new Set(shown.map((listing) => listing.sellerId))]);
  const sellerById = new Map(sellers.map((seller) => [seller.id, toSellerCard(seller)]));
  await storing;
  const card = (listing: Listing) => ({
    ...publicListing(listing),
    liked: likedIds.has(listing.id),
    seller: sellerById.get(listing.sellerId) ?? null,
    estimatedDispatchAt: null,
  });
  // One list, best first: what matches the photo, then what is related to it.
  return json(200, {
    listings: found.map(card),
    // Suggested beside them, each saying why: almost the same name, or another colour.
    suggested: suggested.map(({ listing, because }) => ({ ...card(listing), because })),
    vision: visionAvailable(),
    // What was searched with: one item, or the whole photo (null).
    region,
    items,
  });
}

/** An item found in a search photo: where it is, its fingerprint, and what Claude read it as. */
interface FoundItem {
  box: RegionBox;
  /** What colour it mostly is, as a word; null when the photo could not be decoded. */
  colour: string | null;
  description: PhotoDescription | null;
}

interface Searched {
  hashes: string[];
  /** Null when Claude could not read the photo, or vision is off. */
  descriptions: PhotoDescription[] | null;
  items: FoundItem[];
}

/** Things matched against the catalogue in a whole-photo search, at most: the rest wait to be picked. */
const SEARCH_ITEMS = 30;

/** Items smaller than this share of the photo are not worth offering on their own when they are the only one. */
const LONE_ITEM_MAX = 0.5;

/**
 * The whole photo: its fingerprint, and each item in it - those Claude names
 * and boxes first, then any thing standing off the backdrop that Claude did
 * not mention - each fingerprinted on its own.
 */
async function searchWholePhoto(bytes: Uint8Array, contentType: string, raw: Raw | null, found: RegionBox[] = []): Promise<Searched> {
  // The same reading the sell form makes of a sale photo (api/src/photo-things.ts):
  // what Claude names, what the phone found, and what stands off the backdrop.
  const { things, descriptions: read } = await thingsInPhoto(bytes, contentType, raw, found);
  // Every thing is offered, as the sell form lists every thing in a sale photo.
  const boxes = things.map((thing) => ({ box: thing.boxes[0]!, description: thing.description }));
  // One item filling most of the photo is the photo: nothing to choose between.
  const offered = boxes.length >= 2 || (boxes.length === 1 && boxes[0]!.box[2] * boxes[0]!.box[3] < LONE_ITEM_MAX)
    ? boxes
    : [];
  // The whole photo is matched through its largest things; any other is searched when picked.
  const printed = [...offered].sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]).slice(0, SEARCH_ITEMS);
  const prints = raw ? printsOfPixels(raw, printed.map((item) => item.box)) : null;
  const items = offered.map((item) => ({
    ...item, hash: prints?.regions.find((region) => region.box === item.box)?.imageHash ?? null,
  }));
  return {
    // The photo, each item in it, and the photo as if shot at a slant each way.
    hashes: prints ? [prints.hash, ...prints.regions.map((entry) => entry.imageHash), ...tiltedFingerprints(raw!)] : [],
    // Read as items, but a photo Claude saw nothing for sale in is still worth one look as a whole.
    descriptions: read === null ? null : read.length > 0 ? read : await describePhoto(bytes, contentType).then((one) => (one ? [one] : [])),
    items: items.map((item) => ({ ...item, colour: raw ? itemColour(raw, item.box) : null })),
  };
}

/**
 * One item, cut from the photo: its fingerprint read against the whole photo's
 * backdrop, and against the margin round it (a box the shopper drew loosely
 * has one), lifted onto a plain backdrop and tilted each way, and Claude's
 * reading of just that part.
 */
async function searchOneItem(raw: Raw, box: RegionBox): Promise<Searched> {
  const crop = cropPixels(raw, box);
  const hashes = [regionFingerprint(raw, box), printsOfPixels(crop)?.hash ?? null, ...isolatedFingerprints(raw, box)]
    .filter((hash): hash is string => hash !== null);
  const description = visionAvailable() ? await describePhoto(encodeJpeg(crop, 85), 'image/jpeg') : null;
  return { hashes, descriptions: description ? [description] : null, items: [] };
}

/**
 * Every listing, kept for a minute per host instance.
 *
 * A feed asks about each photo as it scrolls into view, and each answer reads
 * the whole catalogue; reading it from the database every time would cost a
 * cross-partition query per photo. A listing made or sold in the last minute
 * shows up on the next read - fine for a hint under a photo.
 */
let catalogue: { at: number; listings: Promise<Listing[]>; next: Promise<Listing[]> | null } | null = null;
const CATALOGUE_MS = 60_000;

export function everyListing(repository: Awaited<ReturnType<typeof getRepository>>): Promise<Listing[]> {
  if (!catalogue) {
    const listings = repository.listListings({ includeHidden: true });
    catalogue = { at: Date.now(), listings, next: null };
    // A failed read is not kept, so the next photo tries again.
    listings.catch(() => { if (catalogue?.listings === listings) catalogue = null; });
  } else if (Date.now() - catalogue.at > CATALOGUE_MS && !catalogue.next) {
    // Past its minute, the copy is still answered from while a fresh one is
    // read: nobody waits on the database for a hint under a photo.
    const held = catalogue;
    const startedAt = Date.now();
    const next = repository.listListings({ includeHidden: true });
    held.next = next;
    next.then(
      // Dated from when the read began: a write while it ran may not be in it.
      () => { if (catalogue === held) catalogue = { at: startedAt, listings: next, next: null }; },
      () => { if (catalogue === held) held.next = null; },
    );
  }
  // What this instance wrote since the copy was read is read as written: a
  // price changed a moment ago is never shown at the old one.
  const { at, listings } = catalogue;
  return listings.then((rows) => withRecentWrites(rows, at));
}

/** For tests that write listings and then look straight away. */
export function forgetCatalogue(): void {
  catalogue = null;
  forgetRecentWrites();
}

/**
 * POST /api/search/photo/sales - where the items in a photo on Figmark are, or
 * were, for sale, and the shops that have sold them.
 *
 * Takes the address of a photo this app stores, and the text shown with it
 * (`about`: a caption or a title), never a photo's bytes and
 * never anybody else's link: the server reads only what is already public
 * here, and the answer is about listings, which are public too. Chat photos
 * live in a store this cannot read, so they are not looked at.
 */
/** Listing photo fingerprints stored per answer, at most: the rest wait for the next one. */
const LEARNED_PER_ANSWER = 25;

/**
 * Store the fingerprints a look had to work out on the listings they came from,
 * so every instance after this one compares them for nothing. Best effort: a
 * listing changed or gone meanwhile is simply left for next time.
 */
async function storeLearned(repository: Awaited<ReturnType<typeof getRepository>>, learned: LearnedHash[]): Promise<void> {
  const byListing = new Map<string, { listing: Listing; hashes: Map<string, LearnedHash> }>();
  for (const entry of learned.slice(0, LEARNED_PER_ANSWER)) {
    const kept = byListing.get(entry.listing.id) ?? { listing: entry.listing, hashes: new Map<string, LearnedHash>() };
    kept.hashes.set(entry.blobName, entry);
    byListing.set(entry.listing.id, kept);
  }
  const apply = (photos: Listing['photos'], hashes: Map<string, LearnedHash>) => photos.map((photo) => {
    const learnt = hashes.get(photo.blobName);
    return learnt ? { ...photo, imageHash: learnt.hash, regions: learnt.regions } : photo;
  });
  await Promise.all([...byListing.values()].map(async ({ listing, hashes }) => {
    const stored = await repository.changeListing(listing.id, listing.sellerId, (current) => ({
      ...current,
      photos: apply(current.photos, hashes),
    })).catch(() => null);
    // The kept copy of the catalogue learns it too, rather than being read
    // again: otherwise every look until the next read would store it again.
    if (stored) listing.photos = apply(listing.photos, hashes);
  }));
}

type SalesGroupKey = PhotoSales['items'][number];

/** Photos answered per request, at most: a screenful of the feed. */
const PHOTOS_PER_ASK = 10;

interface PhotoAsk {
  /** The photo's blob name, or null for an address this app does not store. */
  name: string | null;
  url: string;
  about: string;
  by: string | null;
}

/** One photo as the body names it, or a message saying what is wrong with it. */
async function photoAsk(entry: unknown): Promise<PhotoAsk | string> {
  const body = (entry && typeof entry === 'object' ? entry : {}) as { url?: unknown; about?: unknown; by?: unknown };
  const url = typeof body.url === 'string' ? body.url.trim() : '';
  if (!url || url.length > 500) return 'Send the address of a photo.';
  return {
    // Somebody else's server is never fetched; there is simply nothing to say about it.
    name: await ownPhotoName(url),
    url,
    // The words shown with the photo - a caption, a title - searched alongside it.
    about: typeof body.about === 'string' ? clip(body.about, 500) : '',
    // Who posted it: people post what they sell, so their own listings are likelier.
    by: typeof body.by === 'string' && body.by.length <= 100 ? body.by : null,
  };
}

/** A probable match of the poster's own at or over this is tagged on their photo. */
const OWN_TAG_CHANCE = 0.35;
/** The most of the poster's own items tagged on one photo. */
const OWN_TAGS = 4;

/**
 * Takes one photo (`url`, `about`, `by`) and answers it, or several
 * (`photos: [...]`, up to a screenful) and answers each in `answers`, in
 * order: a feed asks about the photos that came into view together in one
 * request, and the catalogue, the shops and the reader's saves are looked up
 * once for all of them.
 */
async function photoSales(request: HttpRequest, _context: InvocationContext) {
  const [repository, auth] = await Promise.all([getRepository(), getAuthService()]);
  let body: { url?: string; about?: string; by?: string; photos?: unknown; dna?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const several = Array.isArray(body.photos);
  // The Product DNA of each thing in the photo: asked for by the photo's own page, one photo at a time.
  const withDna = body.dna === true && !several;
  if (several && ((body.photos as unknown[]).length === 0 || (body.photos as unknown[]).length > PHOTOS_PER_ASK)) {
    return error(400, 'invalid_photo', `Send between 1 and ${PHOTOS_PER_ASK} photos.`);
  }
  const asks: PhotoAsk[] = [];
  for (const entry of several ? body.photos as unknown[] : [body]) {
    const ask = await photoAsk(entry);
    if (typeof ask === 'string') return error(400, 'invalid_photo', ask);
    asks.push(ask);
  }

  // Photos are read on Figmark's own servers, from their pixels: no outside AI.
  const vision = false;
  // Photos with no Product DNA - a share card, a drawn picture, or deleted by
  // staff - are not looked at at all.
  const gates = await Promise.all(asks.map((ask) => (ask.name ? photoDnaRecord(repository, ask.name) : null)));
  // A picture under words Figmark wrote for its own share card is one of its
  // cards, posted before cards were marked: known for certain, never doubted.
  await Promise.all(asks.map(async (ask, at) => {
    if (!ask.name || gates[at] || !isShareCaption(ask.about)) return;
    // Anybody can send these words about anybody's photo: only the post itself says it is a card.
    if (!(await postedAsCard(repository, ask.name, ask.by).catch(() => false))) return;
    gates[at] = await savePhotoDna(repository, {
      blobName: ask.name, url: ask.url, state: 'card', why: 'Share card', about: clip(ask.about, 300), by: ask.by, decidedBy: null,
    }).catch(() => null);
  }));
  const isCard = asks.map((_, at) => gates[at]?.state === 'card');
  const shut = asks.map((_, at) => blocksDna(gates[at]?.state));
  // The poster or staff turned it on: it shows whatever the scan finds, even nothing.
  const forced = asks.map((_, at) => gates[at]?.state === 'added' || gates[at]?.state === 'kept');
  const viewer = asks.some((ask) => ask.name) ? await auth.getCurrentUser(request) : null;
  // Opening a photo somebody already opened costs nothing; reading a new one may be a call to Claude.
  for (const [at, ask] of asks.entries()) {
    if (!ask.name || shut[at] || alreadyRead(ask.name, vision)) continue;
    const slow = await tooFast(viewer?.id ?? `ip:${clientIp(request)}`, 'photosales');
    if (slow) return slow;
  }

  const catalogue = asks.some((ask) => ask.name) ? await everyListing(repository) : [];
  const read = await Promise.all(asks.map((ask, at) => (ask.name && !shut[at] ? findSales(ask.name, catalogue, ask.about, ask.by) : null)));
  // What the scanner made of each: a drawn picture closes the photo; nothing
  // found hides it; a doubt goes to staff. The poster or staff can turn it on.
  await Promise.all(read.map(async (entry, at) => {
    if (!entry || entry.product === 'yes' || forced[at]) return;
    if (entry.product === 'empty') { shut[at] = true; return; }
    const ask = asks[at]!;
    const record = await noteScan(repository, ask.name!, ask.url, entry.product, entry.productWhy, ask.about, ask.by).catch(() => null);
    if (blocksDna(record?.state)) shut[at] = true;
  }));
  // Who may turn a hidden photo's Product DNA on: staff, and whoever posted the photo - unless staff took it off.
  const staff = Boolean(viewer?.capabilities.isAdmin);
  const canAdd = await Promise.all(asks.map(async (ask, at) => {
    if (!shut[at] || !viewer || !ask.name) return false;
    if (staff) return true;
    // A card Figmark drew is shut for certain: only staff can say otherwise.
    if (gates[at]?.state === 'removed' || isCard[at]) return false;
    return (await (await getPhotoStore()).publicInfo(ask.name).catch(() => null))?.uploadedBy === viewer.id;
  }));
  const found = read.map((entry, at) => (shut[at] ? null : entry));
  const answered = found.filter((entry): entry is PhotoSales => entry !== null);

  const listings = answered.flatMap((entry) => [
    ...entry.items.flatMap((item) => item.listings), ...entry.probable.map((guess) => guess.listing)]);
  const [likedIds, sellers] = await Promise.all([
    viewer && listings.length > 0 ? repository.listLikedListingIds(viewer.id).then((ids) => new Set(ids)) : new Set<string>(),
    answered.length > 0
      ? repository.listUsersByIds([...new Set(answered.flatMap((entry) => [
        ...entry.items.flatMap((item) => item.listings.map((listing) => listing.sellerId)),
        ...entry.probable.map((guess) => guess.listing.sellerId),
        ...entry.sellers.map((seller) => seller.sellerId),
        ...entry.likely.map((seller) => seller.sellerId),
      ]))])
      : [],
    storeLearned(repository, answered.flatMap((entry) => entry.learned)),
  ]);
  const sellerById = new Map(sellers.map((seller) => [seller.id, toSellerCard(seller)]));
  const card = (listing: Listing) => ({
    ...publicListing(listing),
    liked: likedIds.has(listing.id),
    seller: sellerById.get(listing.sellerId) ?? null,
    estimatedDispatchAt: null,
    onSale: onSale(listing),
  });
  // The poster's own items on sale that the photo is, or very likely is: the
  // tags the photo carries without anybody placing them.
  const ownOf = (entry: PhotoSales, by: string | null) => {
    if (!by) return [];
    const sure = entry.items.flatMap((item) => item.listings);
    const likely = entry.probable.filter((guess) => guess.chance >= OWN_TAG_CHANCE).map((guess) => guess.listing);
    const seen = new Set<string>();
    return [...sure, ...likely]
      .filter((listing) => listing.sellerId === by && onSale(listing) && !seen.has(listing.id) && seen.add(listing.id))
      .slice(0, OWN_TAGS)
      .map(card);
  };
  // Each thing's product: the DNA of the listing it best matched - for a lot, the thing in it the label names.
  const dnaOf = new Map<SalesGroupKey, DnaSummary>();
  if (withDna && answered[0]) {
    const byId = new Map(catalogue.map((listing) => [listing.id, listing]));
    for (const group of answered[0].items) {
      const best = group.listings.find(everListed);
      if (!best) continue;
      const dnas = await dnasForListing(repository, best, catalogue).catch(() => []);
      const dna = thingsNamed(dnas, group.label ?? '')[0];
      if (dna) dnaOf.set(group, summaryOf(dna, byId));
    }
  }
  // The things in the photo, each with its product. A listing's own lead photo
  // is the seller's: the things they named in it, where they put them, come
  // first; anything else the photo was read to hold follows.
  let photoThings: { label: string | null; boxes: RegionBox[]; dna?: DnaSummary | null }[] | null = null;
  if (withDna && answered[0] && asks[0]!.name) {
    const byId = new Map(catalogue.map((listing) => [listing.id, listing]));
    const scanned = answered[0].things.map((thing, at) => ({
      ...thing, dna: dnaOf.get(answered[0]!.items.find((item) => item.thing === at)!) ?? null,
    }));
    const owner = catalogue.find((listing) => everListed(listing) && itemsOf(listing)[0]!.piece !== null
      && (listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0])?.blobName === asks[0]!.name);
    if (owner) {
      const dnas = await dnasForListing(repository, owner, catalogue).catch(() => []);
      const named = itemsOf(owner).filter((item) => item.boxes.length > 0).map((item) => {
        const dna = dnas.find((entry) => holds(entry, owner.id, item.piece));
        return { label: item.title, boxes: item.boxes, dna: dna ? summaryOf(dna, byId) : null };
      });
      const rest = scanned.filter((thing) => !named.some((piece) => piece.boxes
        .some((box) => thing.boxes.some((other) => overlapOfBoxes(box, other) >= 0.5))));
      photoThings = [...named, ...rest];
    } else {
      photoThings = scanned;
    }
  }
  const reply = (entry: PhotoSales | null, by: string | null, at: number) => (!entry ? { things: [], items: [], sellers: [], likely: [], probable: [], own: [], vision, noDna: shut[at], canAdd: canAdd[at], dnaOn: forced[at], card: isCard[at] } : {
    dnaOn: forced[at],
    card: isCard[at],
    own: ownOf(entry, by),
    things: photoThings ?? entry.things,
    items: entry.items.map((item) => ({
      label: item.label, boxes: item.boxes, thing: item.thing, listings: item.listings.map(card),
      ...(withDna ? { dna: dnaOf.get(item) ?? null } : {}),
    })),
    probable: entry.probable.map((guess) => ({ ...card(guess.listing), chance: Math.round(guess.chance * 100) / 100 })),
    sellers: entry.sellers.flatMap((seller) => {
      const shop = sellerById.get(seller.sellerId);
      return shop ? [{ seller: shop, unitsSold: seller.unitsSold, items: seller.items }] : [];
    }),
    likely: entry.likely.flatMap((seller) => {
      const shop = sellerById.get(seller.sellerId);
      return shop ? [{ seller: shop, because: seller.because, kind: seller.kind, listings: seller.listings }] : [];
    }),
    vision,
  });
  return json(200, several
    ? { answers: found.map((entry, at) => reply(entry, asks[at]!.by, at)) }
    : reply(found[0]!, asks[0]!.by, 0));
}

/**
 * POST /api/listings/{id}/affiliate-link - the reader's own short link to it.
 *
 * Made the first time they ask and the same ever after. Only for signed-in
 * people other than the shop, on items that pay a commission.
 */
async function affiliateLink(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const listing = request.params.id ? await repository.getListing(request.params.id) : null;
  if (!listing) return error(404, 'not_found', 'No such listing.');
  if (!offersAffiliate(listing)) return error(409, 'not_affiliate', 'This item does not pay a commission.');
  if (listing.sellerId === user.id) return error(409, 'own_item', 'You cannot earn a commission on your own item.');
  const account = await repository.getUserById(user.id);
  if (!account) return error(404, 'not_found', 'No such account.');
  const code = await shortCodeFor(repository, account, listing);
  return json(200, { code, path: `${SHORT_LINK_PREFIX}${code}` });
}

/**
 * GET /api/r/{code} - where a short link goes.
 *
 * Remembers the referral on the account of whoever opened it if they are
 * signed in, and in a cookie either way, then says which item to show.
 */
async function openShortLink(request: HttpRequest, _context: InvocationContext) {
  const [repository, auth] = await Promise.all([getRepository(), getAuthService()]);
  const target = await resolveShortCode(repository, request.params.code ?? '');
  if (!target) return error(404, 'not_found', 'That link does not lead anywhere.');
  const listing = await repository.getListing(target.listingId);
  if (!listing) return error(404, 'not_found', 'That item is no longer here.');

  const viewer = await auth.getCurrentUser(request);
  const self = viewer?.id === target.referrerId;
  if (viewer && !self) {
    const account = await repository.getUserById(viewer.id);
    if (account) await recordReferral(repository, account, listing, target.referrerId);
  }
  const cookies = self || !offersAffiliate(listing) ? [] : [referralCookie(request, listing.id, target.referrerId)];
  // Somebody else opening the link is what the sharer's quests count.
  const counted = await recordOpen(repository, request, target.referrerId,
    { kind: 'item', target: listing.id, storeOwnerId: listing.sellerId }, viewer?.id ?? null);
  // One cookie per response (see `json`), and the referral is the one that
  // pays someone. The visitor cookie normally came earlier, from /api/auth/me.
  return json(200, { listingId: listing.id }, cookies.length > 0 ? cookies : counted);
}

/** Whether this person may manage the shop a listing belongs to. */
async function mayManage(repository: Awaited<ReturnType<typeof getRepository>>, listing: Listing, userId: string | undefined) {
  if (!userId) return false;
  if (userId === listing.sellerId) return true;
  const owner = await repository.getUserById(listing.sellerId);
  return Boolean(owner && can(owner, userId, 'listings'));
}

/** POST /api/listings - publish a listing. Requires the `sell` capability. */
async function createListing(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();

  let body: Partial<Listing> & {
    preOrder?: { fillThreshold: number; cutoffAt: string; whenShort?: PreOrderShortRule; whenFull?: PreOrderFullRule; releaseAt?: string | null; released?: boolean; waitlistPayHours?: number | null; slipRefund?: boolean };
    /** The store to list into; absent means the caller's own. */
    storeId?: string;
    quantityMode?: 'fixed' | 'multiple';
    expiresAt?: string | null;
    advancePercent?: number | null;
    advanceFlatMinor?: number | null;
    shippingMinor?: number | null;
    shippingBands?: number[] | null;
    offers?: unknown;
    affiliateMinor?: number | null;
    affiliateOffMinor?: number | null;
    /** Announce it in the shop's channel, to its followers. */
    shareToChannel?: boolean;
    /** Announce it in the feed, to everyone. */
    shareToFeed?: boolean;
    /** The before-lot ladder from the Quick Fill template, if it had one. */
    preLotSteps?: { id?: string; name?: string; description?: string }[];
    preLotName?: string;
    /** A private deal made from one of the shop's items: which one. */
    dealFromId?: string | null;
    /** Listed because a stock poll asked for it: its voters get first dibs. */
    fromPoll?: { channelId?: unknown; postId?: unknown; optionId?: unknown } | null;
    /** Sold piece by piece from the lead photo: see shared/pieces.ts. */
    pieces?: unknown;
    /** A set sold all together: each thing in the lead photo. The price is shared out among them. */
    setItems?: unknown;
    /** Every place the seller's phone found a thing in the lead photo: part of what the fee is counted from. */
    seen?: unknown;
    /** Older clients: how many things a lot holds. Only ever a floor; the photo is counted too. */
    bundleItems?: number | null;
    /**
     * The seller says the photo is one item although it read as several - a
     * boxed figure with its accessories. Charged as one, and put in front of
     * an operator to check.
     */
    oneItem?: boolean;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  // A manager lists into the store they were given rights in, not into their
  // own: the seller id is the store's owner, which is also the partition every
  // one of its items already sits in. Absent, it is the caller's own store.
  // Everything is sold by a shop. A listing with no storefront behind it has
  // no name for a buyer to follow, no lot to travel in and nowhere for the
  // tracking to come from - so opening one is a step, not an afterthought.
  let sellerId = user.id;
  // A shop that is out of sight stays so, whoever on its team adds to it.
  let held = false;
  if (body.storeId && body.storeId !== user.id) {
    const owner = await repository.getUserById(body.storeId);
    if (!owner?.sellerProfile) return error(404, 'not_found', 'No such store.');
    if (!can(owner, user.id, 'listings')) {
      return error(403, 'forbidden', 'You cannot list items in that store.');
    }
    sellerId = owner.id;
    held = itemsHeld(owner);
    if (!hasPaymentDetails(owner.sellerProfile.payment)) return noPaymentDetails(true);
  } else {
    const mine = await repository.getUserById(user.id);
    if (!mine?.sellerProfile) {
      return error(
        409,
        'no_storefront',
        'Open a storefront first — every item is listed from one.',
      );
    }
    if (!hasPaymentDetails(mine.sellerProfile.payment)) return noPaymentDetails(false);
    held = itemsHeld(mine);
  }

  const title = body.title?.trim();
  if (!title) return error(400, 'invalid_listing', 'A title is required.');
  const tooLong = listingTextProblem(body);
  if (tooLong) return error(400, 'invalid_listing', tooLong);
  // Refused rather than rounded: a shop that typed 0 or 1.5 meant something
  // else, and a unit it does not have would be sold. "Multiple" keeps no count.
  if (body.quantityAvailable != null && body.quantityMode !== 'multiple'
    && !(Number.isInteger(body.quantityAvailable) && body.quantityAvailable >= 1)) {
    return error(400, 'invalid_listing', 'Stock must be a whole number, 1 or more.');
  }

  // Stocked because a poll asked: the voters get a head start.
  let dibs: { dibs: FirstDibs; optionId: string | null } | null = null;
  if (body.fromPoll && !body.privateFor) {
    const started = await startFirstDibs(repository, sellerId, body.fromPoll);
    if (typeof started === 'string') return error(400, 'invalid_poll', started);
    dibs = started;
  }

  // A pre-order is a promise to a group about a number and a date; one that
  // asks for a single booking, or closes yesterday, is a promise nobody can
  // keep. Refused here rather than quietly turned into an ordinary listing.
  if (body.preOrder && !body.privateFor) {
    const problem = thresholdProblem(body.preOrder.fillThreshold) ?? cutoffProblem(body.preOrder.cutoffAt)
      ?? (body.preOrder.whenShort !== undefined && !SHORT_RULES.includes(body.preOrder.whenShort)
        ? 'Pick what happens if it comes up short.' : null)
      ?? (body.preOrder.whenFull !== undefined && !FULL_RULES.includes(body.preOrder.whenFull)
        ? 'Pick what happens once it fills.' : null)
      ?? (body.preOrder.released !== undefined && typeof body.preOrder.released !== 'boolean' ? 'Say whether it is already released.' : null)
      ?? waitlistPayProblem(body.preOrder.waitlistPayHours)
      ?? (body.preOrder.slipRefund !== undefined && typeof body.preOrder.slipRefund !== 'boolean' ? 'Say whether buyers may take a refund if the release moves.' : null)
      ?? (body.preOrder.released ? null : releaseProblem(body.preOrder.releaseAt));
    if (problem) return error(400, 'invalid_preorder', problem);
    // Bookings are one place each: an offer that counts items together has nothing to count.
    const clash = preOrderOfferClash(cleanOffers(body.offers).offers, true);
    if (clash) return error(400, 'invalid_offer', clash);
  }

  // A private deal is for one named buyer, never the shop itself.
  let privateFor: string | null = null;
  if (body.privateFor) {
    const buyer = await repository.getUserById(body.privateFor);
    if (!buyer || buyer.id === sellerId) return error(400, 'invalid_listing', 'Pick who this private deal is for.');
    privateFor = buyer.id;
  }
  // Made from one of this shop's own items: remembered with its price, so the
  // deal can show what it took off. Anybody else's item is simply not it.
  let dealFrom: Listing['dealFrom'] = null;
  let dealSource: Listing | null = null;
  if (privateFor && body.dealFromId) {
    const source = await repository.getListing(body.dealFromId);
    if (source && source.sellerId === sellerId) {
      dealFrom = { listingId: source.id, priceMinor: source.priceMinor };
      dealSource = source;
    }
  }

  // The deal's item lends its photos as they are; anything else must be this shop's.
  const photos = await sellerPhotos(body.photos, { sellerId, actorId: user.id, kept: dealSource?.photos ?? [], repository });
  if (!photos) return error(400, 'invalid_photos', 'Use photos uploaded for this shop.');

  // What it cost to bring in (Pro), when the seller filled it in while listing.
  let costSheet: Listing['costSheet'] = null;
  try {
    costSheet = cleanCostSheet(body.costSheet, new Date().toISOString());
  } catch (err) {
    return error(400, 'invalid_listing', (err as Error).message);
  }
  // Without Pro the item is still listed, only without its costs.
  if (costSheet && await proRefusal(repository, sellerId, 'costs')) costSheet = null;
  // The lead photo, and the places the seller's phone found things in it.
  const leadBlob = (photos.find((photo) => photo.isPrimary) ?? photos[0])?.blobName ?? null;
  const seen = (Array.isArray(body.seen) ? body.seen : []).slice(0, 120).map(cleanBox).filter((box): box is RegionBox => box !== null);

  // Sold piece by piece: each piece its own price, and the listing's price
  // the cheapest of them. Never a private deal or a pre-order, which are
  // promises about one item.
  let pieces: ListingPiece[] | null = null;
  /** A photo the scan saw several things in: what the seller made of it, for the log and for learning (photo-check.ts). */
  let photoCase: { scanFound: number; seller: SellerChoice; sellerCount: number; opinion: ItemCount | null; outcome: CaseOutcome } | null = null;
  if (body.pieces !== undefined && body.pieces !== null) {
    if (body.privateFor || body.preOrder) return error(400, 'invalid_listing', 'A private deal or a pre-order is one item, not a photo of several.');
    if (photos.length === 0) return error(400, 'invalid_listing', 'Add the photo the items are in.');
    const cleaned = cleanPieces(body.pieces);
    if ('error' in cleaned) return error(400, 'invalid_pieces', cleaned.error);
    // Each row is charged for every different thing in it, as Figmark sees them.
    // Taking found items off the list does not lower it: the rest of the floor is spread over the rows.
    const counted = await countThings(leadBlob, cleaned.pieces.map((piece) => piece.boxes), seen).catch(() => null);
    if (counted && counted.found > 1) photoCase = { scanFound: counted.found, seller: 'pieces', sellerCount: cleaned.pieces.length, opinion: null, outcome: 'agreed' };
    const units = spreadUnits(cleaned.pieces.map((_, index) => counted?.perRow[index] ?? 1), counted?.charged ?? 0);
    pieces = cleaned.pieces.map((piece, index) => ({ ...piece, units: units[index] ?? 1 }));
    body.priceMinor = fromPriceMinor(pieces);
  }
  const priceMinor = listablePrice(body.priceMinor);
  if (priceMinor === null) return error(400, 'invalid_listing', PRICE_RANGE_MESSAGE);

  // A set sold all together: the fee is per different thing in it, counted
  // from the photo by Figmark - never from a number the seller typed.
  let bundleCount: BundleCount | null = null;
  let setItems: ListingPiece[] | null = null;
  if (body.bundle === true && !pieces) {
    if (body.setItems !== undefined && body.setItems !== null) {
      if (photos.length === 0) return error(400, 'invalid_listing', 'Add the photo the set is in.');
      const cleaned = cleanSetItems(body.setItems, priceMinor);
      if ('error' in cleaned) return error(400, 'invalid_pieces', cleaned.error);
      setItems = cleaned.items;
    }
    const counted = await countThings(leadBlob, (setItems ?? []).map((item) => item.boxes), seen)
      .catch(() => ({ charged: 1, found: 0, perRow: [] as number[] }));
    const declared = setItems ? setItems.length : Math.round(Number(body.bundleItems ?? 1));
    if (counted.found > 1) photoCase = { scanFound: counted.found, seller: 'set', sellerCount: Math.max(1, declared || 1), opinion: null, outcome: 'agreed' };
    if (!Number.isFinite(declared) || declared < 1 || declared > MAX_BUNDLE_COUNT) {
      return error(400, 'invalid_listing', `A set holds 1 to ${MAX_BUNDLE_COUNT} items.`);
    }
    // With its items marked, the count is the photo's; an older client's number is only a floor.
    bundleCount = { declared, detected: counted.found, charged: setItems ? counted.charged : Math.max(declared, counted.charged) };
  } else if (!pieces && photos.length > 0 && !body.privateFor && seen.length >= 2) {
    // Called one item: the photo is counted all the same, so a photo of
    // several different things is not one fee because the seller said so.
    // Views of one thing, the same thing twice, or any doubt, count one.
    const counted = await countThings(leadBlob, [], seen).catch(() => null);
    // Copies stocked: each sale is one of them, so the photo's count is shared over the stock.
    const stock = body.quantityMode === 'multiple' ? 1 : Math.max(1, Math.round(Number(body.quantityAvailable ?? 1)) || 1);
    const charged = counted ? Math.max(1, Math.ceil(counted.found / stock)) : 1;
    if (counted && charged > 1 && body.oneItem === true && leadBlob) {
      // The scan saw several and the seller says it is one item: checked - what
      // Figmark already knows of this very picture, or the free AI. Agreed, it
      // is one item and one fee, learned on its own; not agreed (or no answer),
      // one fee until an operator decides. A seller who agrees there are
      // several is never second-guessed: no AI is asked.
      const opinion = await opinionWithin(WAIT_MS, photoOpinion(leadBlob, { title: body.title?.trim(), category: body.category }));
      const agrees = opinion?.items === 1;
      photoCase = { scanFound: counted.found, seller: 'one_override', sellerCount: 1, opinion, outcome: agrees ? 'accepted' : 'review' };
      if (!agrees) bundleCount = { declared: 1, detected: counted.found, charged: 1, sellerSaysOne: true };
    } else if (counted && charged > 1) {
      bundleCount = { declared: 1, detected: counted.found, charged };
      if (stock > 1) photoCase = { scanFound: counted.found, seller: 'copies', sellerCount: stock, opinion: null, outcome: 'agreed' };
    }
  }

  // How long it takes to reach the buyer is the first thing every buyer asks,
  // so every item says it. A private deal made from one of the shop's items
  // keeps that item's promise when the shop does not give a new one.
  if (body.deliveryEta == null && dealSource?.deliveryEta) body.deliveryEta = dealSource.deliveryEta;
  const etaIssue = etaProblem(body.deliveryEta);
  if (etaIssue) return error(400, 'invalid_eta', etaIssue);

  // A lot can be chosen while listing rather than only afterwards, so the
  // seller is not made to publish and then go and file it. It has to be one of
  // theirs: the lookup is scoped to their partition, so another seller's lot
  // id simply does not resolve.
  let lotId: string | null = null;
  if (body.lotId) {
    const lot = await repository.getLot(sellerId, body.lotId);
    if (!lot) return error(404, 'not_found', 'No such lot of yours to add this to.');
    lotId = lot.id;
  }

  // An import travels in a consignment, and the consignment is what carries the
  // stages a buyer waits on - but it does not have to exist yet. Filing an item
  // into a lot is bookkeeping the shop does when the lot is actually being
  // packed, often weeks after the item went up, and refusing the listing until
  // then meant the shop either lied about sourcing or did not list at all.
  //
  // So an import may wait for its lot. What it must not do is hide that: the
  // item says "import" with no dispatch estimate until it is filed, which is
  // the truth, rather than a date nothing can keep.
  const sourcing: Sourcing = lotId ? 'import' : (body.sourcing === 'import' ? 'import' : 'in_hand');

  /* A template's before-lot ladder, snapshotted onto the listing so editing the
     template later cannot rewrite what a buyer of this item reads. */
  const preLot = readPreLot(body.preLotSteps, body.preLotName);

  // An unknown category would be a heading nothing can reach and a tag that
  // never matches, so it falls back rather than being stored as typed. A name
  // from before a rename is stored under its current one.
  const category = canonicalCategory(body.category) ?? 'Collectibles';

  // The questions this category asks - what kind, original or copy, what size -
  // checked here because the browser is only one of the things that can post a
  // listing. A client that sends none (the older ones) gets the older, looser
  // behaviour: just a category and a grade.
  let attributes: Record<string, string> | undefined;
  if (body.attributes !== undefined && body.attributes !== null) {
    // "Mixed" condition or original-or-copy is for a photo of several items only.
    const cleaned = cleanAttributes(category, body.attributes, { allowMixed: Boolean(pieces || setItems) });
    if (cleaned.error) return error(400, 'invalid_listing', cleaned.error);
    attributes = cleaned.attributes;
  }
  // Each item's own answer to what was "Mixed", in the order the rows were sent.
  if (attributes && (pieces || setItems)) {
    const sent: unknown = pieces ? body.pieces : body.setItems;
    const sentRows = (Array.isArray(sent) ? sent : []) as Record<string, unknown>[];
    const withFacts = (rows: ListingPiece[]) => rows.map((row, index) => ({ ...row, ...cleanPieceFacts(category, attributes!, sentRows[index] ?? {}) }));
    if (pieces) pieces = withFacts(pieces);
    if (setItems) setItems = withFacts(setItems);
  }

  const offerProblem = offerRefusal(body, priceMinor);
  if (offerProblem) return offerProblem;
  const dealProblem = afterDealRefusal(body, priceMinor,
    Boolean(pieces?.length) || Boolean(setItems?.length) || Boolean(body.preOrder) || Boolean(privateFor));
  if (dealProblem) return dealProblem;

  const now = new Date().toISOString();
  const listing: Listing = {
    id: `lst_${randomUUID().slice(0, 12)}`,
    sellerId,
    title,
    description: body.description?.trim() ?? '',
    category,
    // The category's own condition wins, folded back to the four grades the
    // rest of the app understands; the grade the client sent is the fallback.
    condition: (attributes && conditionTagFor(category, attributes)) || CONDITION_TAGS.find((tag) => tag === body.condition) || 'LOOSE',
    ...(attributes ? { attributes } : {}),
    status: 'active',
    priceMinor,
    currency: 'INR',
    quantityAvailable: pieces ? pieces.length : Math.max(1, Math.round(body.quantityAvailable ?? 1)),
    ...listingTerms(body, priceMinor),
    // Each piece is one of a kind: there is no shelf count to leave open.
    ...(pieces ? { quantityMode: 'fixed' as const, pieces } : {}),
    ...(bundleCount ? { bundleCount } : {}),
    ...(setItems ? { setItems } : {}),
    // Kept wherever the scan saw several things: an operator may send it back to have them marked.
    ...((pieces || setItems || bundleCount || photoCase) && seen.length ? { foundBoxes: seen } : {}),
    // Pre-order and shipment lot are independent: a listing opts into demand
    // pooling here, and gets tagged into a lot separately, from the seller's
    // lot console.
    preOrder:
      !privateFor && body.preOrder
        ? {
            fillThreshold: Math.round(body.preOrder.fillThreshold),
            filledCount: 0,
            cutoffAt: new Date(body.preOrder.cutoffAt).toISOString(),
            // Short at the close: ask the seller, unless they chose otherwise.
            whenShort: body.preOrder.whenShort ?? 'ask',
            // The waitlist is on unless the seller turns it off.
            whenFull: body.preOrder.whenFull ?? 'waitlist',
            // Accepted waitlist buyers pay before bookings close unless the seller gives them longer.
            waitlistPayHours: body.preOrder.waitlistPayHours ? Math.round(body.preOrder.waitlistPayHours) : 0,
            // A slip offers a refund instead, unless the seller turns it off.
            slipRefund: body.preOrder.slipRefund !== false,
            // Already out: there is no date to wait for, whatever else was sent.
            ...(body.preOrder.released === true ? { released: true }
              // A month, never a day: kept as the first of it.
              : body.preOrder.releaseAt ? { releaseAt: monthIso(new Date(body.preOrder.releaseAt).toISOString()) } : {}),
          }
        : null,
    lotId,
    sourcing,
    /** Sold as one assorted lot rather than as a single named item. */
    bundle: body.bundle === true && !pieces,
    /* Photos as the manager arranged them: at most six, first one primary
       unless the seller said otherwise. The cap is here rather than in the
       browser because a document with forty images in it is the kind of thing
       that only fails in production. */
    photos,
    /* The two ladders, from the Quick Fill template the seller listed with.
       The before-lot one is copied because a buyer will read it; the after-lot
       one is a pointer, because nothing is travelling it yet. */
    preLotRoute: preLot,
    lotRouteId: body.lotRouteId ?? null,
    tags: cleanTags(body.tags) ?? [],
    likeCount: 0,
    viewCount: 0,
    bumpedAt: null,
    costSheet,
    // Private: out of the catalog, the shop's grid, channels and the feed.
    // Never an affiliate item - a price made for one buyer is not a price to
    // hand round for commission - and always on a clock of at most a day.
    ...(privateFor
      ? { privateFor, unlisted: true, affiliate: null, dealFrom,
          ...restartedClock({ createdAt: now }, body.expiresAt) }
      : {}),
    ...(dibs ? { firstDibs: dibs.dibs } : {}),
    ...(held ? { feeHold: true } : {}),
    createdAt: now,
    updatedAt: now,
  };

  // Each thing the photo holds, findable on its own from the start.
  listing.photos = (await photosWithNamedItems(listing)) ?? listing.photos;
  const created = await repository.createListing(listing);
  if (photoCase && leadBlob) {
    if (photoCase.outcome === 'review') await raiseOneItemCheck(repository, created, photoCase).catch(() => undefined);
    const raw = await storedPixels(leadBlob).catch(() => null);
    await logCase(repository, {
      listingId: created.id, sellerId: created.sellerId, blob: leadBlob, category: created.category, title: created.title, ...photoCase,
    }, raw).catch(() => undefined);
  }
  await claimPhotos(created.photos.map((photo) => photo.blobName || photo.url), `listing:${created.id}`);
  if (dibs) await announceFirstDibs(repository, created, dibs.optionId).catch(() => undefined);
  // What a shop lists is what it is about: its tags count toward its identity.
  if (!privateFor) await refreshIdentity(repository, created.sellerId);
  // Its Product DNA: joined to the same product's, or started. Never the reason a listing fails.
  if (!privateFor) {
    await everyListing(repository).then(async (all) => {
      await dnasForListing(repository, created, all);
      // Whoever follows the product hears a shop started selling it.
      await alertForListing(repository, created, all);
    }).catch(() => null);
  }
  // Anybody hunting for this hears it is here. Never the reason a listing fails.
  if (!privateFor && !created.unlisted) {
    const shop = await repository.getUserById(sellerId).catch(() => null);
    await alertWantsListed(repository, created, shop?.sellerProfile?.storefrontName ?? user.displayName).catch(() => 0);
  }

  // Telling people is part of listing, not a second job to remember. The
  // channel is where a shop's followers already are; the feed is everybody.
  // Both are opt-in per listing, because a shop that posts every item to
  // everything is a shop people mute.
  if (!privateFor && (body.shareToChannel || body.shareToFeed)) {
    const shop = await repository.getUserById(sellerId);
    const name = shop?.sellerProfile?.storefrontName ?? user.displayName;
    const now2 = new Date().toISOString();
    try {
      await repository.createPost({
        id: `pst_${randomUUID().slice(0, 12)}`,
        channelId: sellerId,
        channel: 'seller',
        kind: 'sale',
        authorId: user.id,
        authorName: name,
        body: listing.title,
        listingId: created.id,
        photoUrl: null,
        likeCount: 0,
        replyCount: 0,
        voice: 'store',
        // One post, not two. A shop's channel is the record of everything it
        // said, so a post that reaches the feed is already in the channel -
        // writing both would put the same item in the room twice.
        reach: body.shareToFeed ? 'feed' : 'channel',
        // A new item is news to the people who follow the shop for exactly
        // this.
        announcement: true,
        createdAt: now2,
        updatedAt: now2,
      });
    } catch {
      // The item is listed either way. Losing the listing because a post
      // failed would be the worse half of the trade.
    }
  }

  return json(201, { listing: created });
}

/** POST /api/listings/{id}/like - toggle a bookmark. */
async function toggleLike(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A listing id is required.');
  const repository = await getRepository();
  // Only a real listing this person can see: saves count towards quests and
  // stickers, so saving made-up ids must not be a way to farm them.
  const listing = await repository.getListing(id);
  if (!listing || !(await canSee(repository, listing, user.id))) return error(404, 'not_found', 'No such listing.');
  // Taking a save back is always theirs to do.
  if (await keptApart(repository, user.id, [listing.sellerId])
    && !(await repository.listLikesBy(user.id)).some((like) => like.listingId === id)) return blockedHere();
  const liked = await repository.toggleLike(user.id, id);
  if (liked) {
    // A save is the clearest sign somebody wants the thing; the shop hears it.
    const seller = await itemSeller(listing, repository);
    const who = actorName(user.displayName);
    const what = `${whose(seller.store)} item`;
    await notify(repository, seller.audience, {
      kind: 'post_reacted',
      title: `${who} saved ${what}`,
      body: gistOf(listing.title),
      link: `/listing/${encodeURIComponent(listing.id)}`,
      group: {
        key: `save:${listing.id}`,
        actor: who,
        title: ({ actors }) => (actors.length > 1 ? `${andOthers(actors)} saved ${what}` : `${who} saved ${what}`),
      },
    }, { except: user.id });
  }
  return json(200, { liked });
}

/**
 * Who hears about an item: the shop's owner and whoever lists for it, said
 * as the shop's name; or the person, for something sold as themselves.
 */
async function itemSeller(listing: Listing, repository: Awaited<ReturnType<typeof getRepository>>) {
  const owner = await repository.getUserById(listing.sellerId);
  if (owner?.sellerProfile) return { audience: storeCrew(owner, 'listings'), store: owner.sellerProfile.storefrontName };
  return { audience: [listing.sellerId], store: null as string | null };
}

/**
 * POST /api/listings/{id}/bump - spend a bump point to put a live item back at
 * the top of the feed.
 *
 * Points come from quests. The shop's own, earned on its board by whoever runs
 * it, go first; then the points of the person pressing Bump, earned on their
 * own quests. With none left on either the answer is 409 `no_bumps`, and the
 * app sends the seller to the quests that earn more. A second Bump within the
 * hour is refused before it costs anything, since the item is still near the top.
 */
async function bumpListing(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const principal = await auth.requireCapability(request, ['sell']);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A listing id is required.');

  const repository = await getRepository();
  const listing = await repository.getListing(id);
  if (!listing) return error(404, 'not_found', 'No such listing.');
  const owner = await repository.getUserById(listing.sellerId);
  const allowed = owner && (owner.sellerProfile ? can(owner, principal.id, 'listings') : owner.id === principal.id);
  if (!owner || !allowed) return error(403, 'forbidden', 'Only the seller can bump this item.');
  // Never in the feed, so there is no top of it to go to, and no point to spend.
  if (listing.privateFor) return error(409, 'private_deal', 'A private deal cannot be shared, so it cannot be bumped.');
  if (listing.status !== 'active' || isOffSale(listing)) return error(409, 'not_active', 'Only a live item can be bumped.');

  const presser = owner.id === principal.id ? owner : await repository.getUserById(principal.id);
  const shopLeft = owner.sellerProfile?.growth?.spotlights ?? 0;
  const ownLeft = presser?.quest?.bumps ?? 0;
  if (shopLeft + ownLeft < 1) {
    return error(409, 'no_bumps', 'No bump points left. Finish a weekly or monthly quest to earn more.');
  }
  const last = listing.bumpedAt ? Date.parse(listing.bumpedAt) : 0;
  if (Date.now() - last < BUMP_GUARD_MS) {
    return error(429, 'bump_rate_limited', 'This item was bumped in the last hour, so it is still near the top.');
  }

  // The point goes first, against how many are left as it is written: one point
  // pressed on three items at once lifts one of them. The shop's before their own.
  const now = new Date().toISOString();
  const spent = { shop: true, account: null as Awaited<ReturnType<typeof changeUser>> };
  spent.account = await changeUser(repository, owner.id, (account) => {
    const growth = account.sellerProfile?.growth ?? emptyGrowth();
    if (!account.sellerProfile || (growth.spotlights ?? 0) < 1) return null;
    return {
      ...account,
      sellerProfile: {
        ...account.sellerProfile,
        growth: tidyGrowth({
          ...growth, spotlights: growth.spotlights! - 1,
          spotlightLog: [...(growth.spotlightLog ?? []), { listingId: listing.id, at: now, by: principal.id }],
        }),
      },
    };
  });
  if (!spent.account) {
    spent.shop = false;
    spent.account = await changeUser(repository, principal.id, (account) => {
      const quest = account.quest ?? emptyQuestState();
      if ((quest.bumps ?? 0) < 1) return null;
      return { ...account, quest: tidyQuestState({ ...quest, bumps: quest.bumps! - 1, bumpLog: [...(quest.bumpLog ?? []), { listingId: listing.id, at: now }] }) };
    });
  }
  if (!spent.account) return error(409, 'no_bumps', 'No bump points left. Finish a weekly or monthly quest to earn more.');

  // Lifted by somebody else in that moment, or not saved: the point goes back.
  const lifted = await repository.changeListing(listing.id, listing.sellerId, (current) =>
    (current.bumpedAt && Date.now() - Date.parse(current.bumpedAt) < BUMP_GUARD_MS ? null : { ...current, bumpedAt: now, updatedAt: now }))
    .catch(async (err: unknown) => { await bumpBack(repository, spent.shop ? owner.id : principal.id, spent.shop, listing.id, now); throw err; });
  if (!lifted) {
    await bumpBack(repository, spent.shop ? owner.id : principal.id, spent.shop, listing.id, now);
    return error(429, 'bump_rate_limited', 'This item was bumped in the last hour, so it is still near the top.');
  }
  const shop = spent.shop ? spent.account.sellerProfile?.growth?.spotlights ?? 0 : 0;
  const own = spent.shop && owner.id !== principal.id ? ownLeft : spent.account.quest?.bumps ?? 0;
  return json(200, { bumped: true, bumpedAt: now, bumps: shop + own, shop, own, spent: spent.shop ? 'shop' : 'own' });
}

/** A point spent on a bump that did not happen, put back where it came from. */
async function bumpBack(repository: Awaited<ReturnType<typeof getRepository>>, userId: string, fromShop: boolean, listingId: string, at: string): Promise<void> {
  const other = (row: { listingId: string; at: string }) => !(row.listingId === listingId && row.at === at);
  await changeUser(repository, userId, (account) => {
    if (fromShop) {
      const growth = account.sellerProfile?.growth;
      if (!account.sellerProfile || !growth || (growth.spotlightLog ?? []).every(other)) return null;
      return {
        ...account,
        sellerProfile: { ...account.sellerProfile, growth: tidyGrowth({ ...growth, spotlights: (growth.spotlights ?? 0) + 1, spotlightLog: growth.spotlightLog!.filter(other) }) },
      };
    }
    if (!account.quest || (account.quest.bumpLog ?? []).every(other)) return null;
    return { ...account, quest: tidyQuestState({ ...account.quest, bumps: (account.quest.bumps ?? 0) + 1, bumpLog: account.quest.bumpLog!.filter(other) }) };
  });
}

const COMMENT_MAX = 2000;
const COMMENTS_PER_MINUTE = 5;

/** POST /api/listings/{id}/comments - public Q&A on a listing. */
async function addComment(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A listing id is required.');

  let body: { body?: string; replyToId?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!text) return error(400, 'invalid_comment', 'Comment cannot be empty.');
  if (text.length > COMMENT_MAX) return error(400, 'invalid_comment', `Keep it under ${COMMENT_MAX} characters.`);
  if (body.replyToId !== undefined && typeof body.replyToId !== 'string') {
    return error(400, 'invalid_comment', 'Reply to a post by its id.');
  }

  const now = new Date().toISOString();
  const comment: ListingComment = {
    id: `cmt_${randomUUID().slice(0, 12)}`,
    listingId: id,
    authorId: user.id,
    authorName: user.displayName,
    body: text,
    replyToId: body.replyToId ?? null,
    createdAt: now,
    updatedAt: now,
  };
  // Returned in the shape the read path uses, so the page can append it as-is:
  // a comment that came back without its author's address rendered nameless.
  const repository = await getRepository();
  const listing = await repository.getListing(id);
  if (!listing || !(await canSee(repository, listing, user.id))) return error(404, 'not_found', 'No such listing.');
  if (listing.sellerId !== user.id && isBanned(await repository.getUserById(listing.sellerId), user.id, 'comment')) {
    return error(403, 'banned', BANNED_FROM_COMMENTING);
  }
  if (await keptApart(repository, user.id, [listing.sellerId])) return blockedHere();
  const existing = await repository.listComments(id);
  // A few a minute is a conversation; more is somebody flooding the page.
  const recent = existing.filter((c) => c.authorId === user.id && Date.parse(c.createdAt) > Date.now() - 60_000);
  if (recent.length >= COMMENTS_PER_MINUTE) {
    return error(429, 'too_many_comments', 'Slow down a little - try again in a minute.');
  }
  // A reply always hangs off the post that started the thread, so a reply to
  // a reply still lands in the right place and threads never nest deeper.
  if (comment.replyToId) {
    const parent = existing.find((c) => c.id === comment.replyToId);
    if (!parent) return error(404, 'not_found', 'That post is gone.');
    if (await keptApart(repository, user.id, [parent.authorId])) return blockedHere();
    comment.replyToId = parent.replyToId ?? parent.id;
  }
  const saved = await repository.addComment(comment);

  // The shop hears about a question on its item; whoever was answered hears
  // about the answer. Somebody who is both hears once, as the answer.
  const who = actorName(user.displayName);
  const link = `/listing/${encodeURIComponent(listing.id)}`;
  const answered = body.replyToId ? existing.find((c) => c.id === body.replyToId) : null;
  if (answered) {
    await notify(repository, [answered.authorId], {
      kind: 'comment_replied',
      title: `${who} replied to your comment`,
      body: `On ${gistOf(listing.title, 'an item', 40)}: ${gistOf(text, '', 70)}`,
      link,
    }, { except: user.id });
  }
  const seller = await itemSeller(listing, repository);
  const what = `${whose(seller.store)} item`;
  await notify(repository, seller.audience.filter((id) => id !== answered?.authorId), {
    kind: 'post_commented',
    title: `${who} commented on ${what}`,
    body: `${gistOf(listing.title, 'An item', 40)}: ${gistOf(text, '', 70)}`,
    link,
    group: {
      key: `lcmt:${listing.id}`,
      actor: who,
      title: ({ count, actors }) => (actors.length > 1
        ? `${andOthers(actors)} commented on ${what}`
        : count > 1 ? `${who} left ${count} comments on ${what}` : `${who} commented on ${what}`),
    },
  }, { except: user.id });

  return json(201, { comment: { ...publicComment(saved, user.id), author: personRef(user) } });
}

/**
 * A comment as a reader sees it: how many of each reaction and which one is
 * theirs - never the list of who reacted.
 */
function publicComment(comment: ListingComment, viewerId: string | null) {
  const { reactions = [], ...rest } = comment;
  const reactionCounts: Partial<Record<ReactionKind, number>> = {};
  for (const entry of reactions) reactionCounts[entry.kind] = (reactionCounts[entry.kind] ?? 0) + 1;
  const myReaction = reactions.find((entry) => entry.userId === viewerId)?.kind ?? null;
  return { ...rest, reactionCounts, myReaction };
}

/** POST /api/listings/{id}/comments/{commentId}/react - one reaction per person; the same one again takes it back. */
async function reactToComment(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const { id, commentId } = request.params;
  if (!id || !commentId) return error(400, 'invalid_request', 'A listing and a post are required.');

  let body: { kind?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (body.kind !== null && !isReaction(body.kind)) {
    return error(400, 'invalid_reaction', `A reaction is one of ${REACTIONS.join(', ')}.`);
  }

  const repository = await getRepository();
  const kind = body.kind;
  const listing = await repository.getListing(id);
  if (!listing || !(await canSee(repository, listing, user.id))) return error(404, 'not_found', 'No such listing.');
  const slow = await tooFast(user.id, 'react');
  if (slow) return slow;
  if (kind) {
    const author = (await repository.listComments(id)).find((entry) => entry.id === commentId)?.authorId;
    if (await keptApart(repository, user.id, [listing.sellerId, ...(author ? [author] : [])])) return blockedHere();
  }
  let had = false;
  const comment = await repository.mutateComment(id, commentId, (now) => {
    const others = (now.reactions ?? []).filter((entry) => entry.userId !== user.id);
    had = (now.reactions ?? []).some((entry) => entry.userId === user.id);
    return { ...now, reactions: kind ? [...others, { userId: user.id, kind }] : others, updatedAt: new Date().toISOString() };
  });
  if (!comment) return error(404, 'not_found', 'That post is gone.');
  if (body.kind && !had) {
    const who = actorName(user.displayName);
    const emoji = REACTION_META[body.kind as ReactionKind].emoji;
    await notify(repository, [comment.authorId], {
      kind: 'comment_liked',
      title: `${who} reacted ${emoji} to your comment`,
      body: gistOf(comment.body),
      link: `/listing/${encodeURIComponent(id)}`,
      group: {
        key: `lclike:${comment.id}`,
        actor: who,
        title: ({ actors }) => (actors.length > 1
          ? `${andOthers(actors)} reacted to your comment`
          : `${who} reacted ${emoji} to your comment`),
      },
    }, { except: user.id });
  }
  const { reactionCounts, myReaction } = publicComment(comment, user.id);
  return json(200, { reactionCounts, myReaction });
}

/** Whether either of two accounts has blocked the other. A block keeps them apart here as it does in Social. */
async function keptApart(repository: Awaited<ReturnType<typeof getRepository>>, userId: string, otherIds: readonly string[]): Promise<boolean> {
  const others = [...new Set(otherIds)].filter((id) => id !== userId);
  if (others.length === 0) return false;
  const people = await repository.listUsersByIds([userId, ...others]);
  const mine = people.find((person) => person.id === userId)?.messageBlocks ?? [];
  return people.some((person) => person.id !== userId && (mine.includes(person.id) || (person.messageBlocks ?? []).includes(userId)));
}

/** Not saying who blocked whom: being told is its own message. */
const blockedHere = () => error(403, 'blocked', 'You cannot do this here: one of you has blocked the other.');

/** POST /api/sellers/{id}/follow - toggle following a seller. */
async function toggleFollow(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const sellerId = request.params.id;
  if (!sellerId) return error(400, 'invalid_request', 'A seller id is required.');
  // People follow; shops do not. A shop has customers, not a reading list.
  if (request.query?.get('as')) {
    return error(403, 'people_only', 'Shops cannot follow. Switch to your profile to follow.');
  }

  // `person:<id>` follows the person's own page; a plain id follows their shop.
  const person = isPersonFollow(sellerId);
  const targetId = person ? sellerId.slice(PERSON_FOLLOW.length) : sellerId;
  if (targetId === user.id) return error(400, 'invalid_request', 'You cannot follow yourself.');

  const repository = await getRepository();
  let target = await repository.getUserById(targetId);
  if (!target || (!person && !target.sellerProfile)) return error(404, 'not_found', 'Nobody to follow there.');
  // Unfollowing is always theirs to do.
  if (await keptApart(repository, user.id, [targetId])
    && !(await repository.listFollowsBy(user.id)).some((follow) => follow.sellerId === sellerId)) return blockedHere();
  const following = await repository.toggleFollow(user.id, sellerId);
  // The count is kept here, once, for both kinds, so every store agrees on it.
  const step = following ? 1 : -1;
  const shelf: { prime: ReturnType<typeof primeAfter> | null } = { prime: null };
  // On the account as it is when it is written: two people following at once both count.
  const counted = await changeUser(repository, targetId, (now) => {
    const updatedAt = new Date().toISOString();
    if (person) return { ...now, followerCount: Math.max(0, (now.followerCount ?? 0) + step), updatedAt };
    if (!now.sellerProfile) return null;
    const followerCount = Math.max(0, now.sellerProfile.followerCount + step);
    // Every 20 followers opens the shop coach's Prime for 15 days; 100 opens it forever.
    const prime = following ? primeAfter(now.sellerProfile.prime, followerCount) : null;
    shelf.prime = prime;
    return { ...now, sellerProfile: { ...now.sellerProfile, followerCount, ...(prime?.changed ? { prime: prime.prime } : {}) }, updatedAt };
  });
  if (counted) target = counted;
  const prime = shelf.prime;
  if (prime?.unlocked) {
    const forever = prime.unlocked === 'forever';
    await notify(repository, storeCrew(target, 'listings'), {
      kind: 'pro_plan',
      title: forever ? 'Shop coach unlocked forever' : `Shop coach unlocked free for ${PRIME_DAYS} days`,
      body: forever
        ? `${target.sellerProfile!.storefrontName} reached 100 followers. Your business dashboard stays open.`
        : `${target.sellerProfile!.storefrontName} reached ${prime.prime.reached} followers. Every ${PRIME_STEP} more adds ${PRIME_DAYS} days.`,
      link: '/shop?coach=1',
    }).catch(() => undefined);
  }

  if (following) {
    // "followed you" and "followed Kaiju Imports" are different news to
    // somebody who has both a page and a shop.
    const follower = await repository.getUserById(user.id);
    const who = actorName(user.displayName, follower?.username);
    const store = person ? null : target.sellerProfile!.storefrontName;
    const whom = toWhom(store);
    await notify(repository, person ? [target.id] : storeCrew(target, 'posts'), {
      kind: 'followed',
      title: `${who} followed ${whom}`,
      body: follower?.username ? `@${follower.username} · tap to see their page` : 'Tap to see who follows you',
      link: follower?.username ? `/${encodeURIComponent(follower.username)}` : '/social',
      group: {
        key: `follow:${sellerId}`,
        actor: who,
        title: ({ actors }) => (actors.length > 1 ? `${andOthers(actors)} followed ${whom}` : `${who} followed ${whom}`),
      },
    }, { except: user.id });
  }
  // The real number, from the follows themselves; it also puts a drifted counter right.
  forgetFollowerCount(sellerId);
  const kept = person ? (target.followerCount ?? 0) : target.sellerProfile!.followerCount;
  const followerCount = await realFollowerCount(repository, target, !person).catch(() => kept);
  return json(200, { following, followerCount });
}

const MAX_ORDER_QUANTITY = 100;

/**
 * The post a Buy came from, when the client names one and it really is a
 * post selling this item. Anything else is dropped rather than refused: the
 * order is the point, the credit to a post is not.
 */
async function postSelling(
  repository: Awaited<ReturnType<typeof getRepository>>, value: unknown, listingId: string,
): Promise<{ channelId: string; postId: string } | null> {
  if (!value || typeof value !== 'object') return null;
  const { channelId, postId } = value as { channelId?: unknown; postId?: unknown };
  if (typeof channelId !== 'string' || typeof postId !== 'string') return null;
  const post = await repository.getPost(channelId, postId).catch(() => null);
  return post?.listingId === listingId ? { channelId, postId } : null;
}

/**
 * POST /api/orders/{id}/quantity - how many of an item, changed in the cart.
 *
 * Only on a checkout (nothing placed, nothing paid), only on an item sold by
 * count rather than by picked pieces, and never past the stock left. A hold
 * set aside for the old number no longer fits and is let go.
 */
async function setCheckoutQuantity(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['buy']);
  const repository = await getRepository();

  const order = await repository.getOrder(request.params.id ?? '');
  if (!order || order.buyerId !== user.id) return error(404, 'not_found', 'No such order.');
  if (order.placedAt !== null || order.status !== 'pending_payment') {
    return error(409, 'placed', 'This order is already placed, so its quantity cannot be changed.');
  }
  if (order.pieces?.length) return error(409, 'pieces', 'Pick the items you want on the listing instead.');

  let body: { quantity?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const quantity = body.quantity;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ORDER_QUANTITY) {
    return error(400, 'invalid_quantity', `Quantity must be a whole number from 1 to ${MAX_ORDER_QUANTITY}.`);
  }
  const listing = await repository.getListing(order.listingId);
  if (!listing) return error(404, 'not_found', 'That item is no longer listed.');
  if (listing.preOrder && await acceptedPlace(repository, listing, user.id)) {
    return error(409, 'held_spots', 'These spots were accepted off the waitlist as they are, so the number cannot change.');
  }
  if (!isMultiple(listing) && quantity > listing.quantityAvailable) {
    return error(409, 'insufficient_stock', `Only ${listing.quantityAvailable} left.`);
  }
  if (quantity === order.quantity) return json(200, { order });

  if (order.stockHold) {
    await releaseHold(repository, order);
    order.stockHold = null;
  }
  // Another number is another total: nothing has been agreed for it yet.
  order.priceHeldUntil = null;
  order.quantity = quantity;
  await repriceCheckout(repository, order, listing);
  order.hold = { ...order.hold, amountMinor: order.unitPriceMinor * quantity };
  order.updatedAt = new Date().toISOString();
  return json(200, { order: await repository.updateOrder(order) });
}

/** POST /api/orders - buy an in-stock item, or join a group-buy lot. */
async function createOrder(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['buy']);
  const repository = await getRepository();

  let body: { listingId?: string; quantity?: number; via?: string; ref?: string; fromPost?: unknown; pieceIds?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (!body.listingId) return error(400, 'invalid_order', 'A listing id is required.');

  const listing = await repository.getListing(body.listingId);
  if (!listing) return error(404, 'not_found', 'No such listing.');
  if (listing.sellerId === user.id) {
    return error(400, 'invalid_order', 'You cannot buy your own listing.');
  }
  if (listing.privateFor && listing.privateFor !== user.id) return error(404, 'not_found', 'No such listing.');

  // Accepted off a pre-order's waitlist: the spots are held for this buyer until
  // their own payment deadline, so the listing running out its time does not
  // take them away. Up to date first, so a deadline that just passed counts.
  const held = listing.preOrder
    ? await acceptedPlace(repository, (await reconcilePreOrder(repository, listing)).listing, user.id)
    : null;
  // Enforced here, not only by hiding the button: an expired or withdrawn item
  // is not for sale whatever the client sends.
  if (!held) {
    if (isExpired(listing)) return error(409, 'expired', 'This item has expired and cannot be bought.');
    if (listing.status !== 'active') return error(409, 'unavailable', 'This item is not for sale.');
  } else if (listing.status !== 'active' && listing.status !== 'sold_out') {
    return error(409, 'unavailable', 'This item is not for sale.');
  }
  // A shop that paused or stopped orders takes none, whatever the client sends.
  const shopOwner = await repository.getUserById(listing.sellerId);
  const shopClosed = sellerRefusal(shopOwner);
  if (shopClosed) return error(409, 'shop_closed', shopClosed);
  // Nor from somebody the shop keeps out.
  if (isBanned(shopOwner, user.id, 'buy')) return error(403, 'banned', BANNED_FROM_BUYING);

  // A whole number from 1 up, or nothing at all - anything else is refused
  // rather than coerced, because NaN passes every comparison below it.
  const asked = body.quantity ?? 1;
  if (typeof asked !== 'number' || !Number.isInteger(asked) || asked < 1 || asked > MAX_ORDER_QUANTITY) {
    return error(400, 'invalid_quantity', `Quantity must be a whole number from 1 to ${MAX_ORDER_QUANTITY}.`);
  }
  // Exactly the spots the seller accepted them for: not fewer, not more.
  let quantity = held ? held.units : asked;
  // Pieces from one photo: the buyer ticks which, and checks them out together.
  let pieces: OrderPiece[] | null = null;
  if (hasPieces(listing)) {
    const ids = Array.isArray(body.pieceIds) ? [...new Set(body.pieceIds.filter((id): id is string => typeof id === 'string'))] : [];
    if (ids.length === 0) return error(400, 'pick_pieces', 'Pick which items you want.');
    pieces = [];
    for (const id of ids) {
      const piece = listing.pieces!.find((entry) => entry.id === id);
      if (!piece) return error(409, 'unavailable', 'One of those items is no longer for sale.');
      if (isPieceSold(piece)) return error(409, 'insufficient_stock', `${piece.title} has already sold.`);
      pieces.push({ id: piece.id, title: piece.title, priceMinor: piece.priceMinor, box: piece.boxes[0] ?? null, ...(piece.units && piece.units > 1 ? { units: piece.units } : {}) });
    }
    quantity = 1;
  } else if (!held && !isMultiple(listing) && quantity > listing.quantityAvailable) {
    return error(409, 'insufficient_stock', `Only ${listing.quantityAvailable} left.`);
  }
  const itemName = pieces ? piecesName(pieces) : listing.title;

  // A link followed straight into Buy is remembered like one opened first.
  // The credit itself is read back from the account, never from the request,
  // so a client cannot name its own affiliate.
  await claimCookieReferrals(repository, request, user.id);
  const referredBy = verifyAffiliateToken(listing.id, body.ref);
  if (referredBy) {
    const buyer = await repository.getUserById(user.id);
    if (buyer) await recordReferral(repository, buyer, listing, referredBy);
  }
  const affiliate = await affiliateFor(repository, user.id, listing);
  const fromPost = await postSelling(repository, body.fromPost, listing.id);

  // Pressing Buy again on an item already at the checkout goes back to that
  // checkout rather than opening a second one nobody asked for.
  {
    let open = (await repository.listOrdersForBuyer(user.id)).find((entry) =>
      entry.listingId === listing.id && entry.placedAt === null && entry.status === 'pending_payment');
    // The shop edited this deal since: nothing of the old checkout carries over.
    if (open && dealMovedOn(listing, open)) {
      await releaseHold(repository, open);
      await repository.deleteOrder(open);
      open = undefined;
    }
    if (open) {
      // Nothing is paid at a checkout, so its price follows both the link
      // that brought the buyer and whatever the seller charges now.
      if (affiliate && open.affiliate?.referrerId !== affiliate.referrerId) open.affiliate = affiliate;
      // Something else to buy than what was set aside: the hold no longer fits it.
      const samePieces = (open.pieces ?? []).map((piece) => piece.id).join() === (pieces ?? open.pieces ?? []).map((piece) => piece.id).join();
      if (open.quantity !== quantity || !samePieces) {
        if (open.stockHold) await releaseHold(repository, open);
        open.stockHold = null;
        open.priceHeldUntil = null;
      }
      open.quantity = quantity;
      // A checkout of pieces is what was ticked this time.
      if (pieces) {
        open.pieces = pieces;
        open.itemName = itemName;
      }
      if (fromPost && !open.fromPost) open.fromPost = fromPost;
      await repriceCheckout(repository, open, listing);
      open.hold = { ...open.hold, amountMinor: open.unitPriceMinor * quantity };
      open.buyClicks = (open.buyClicks ?? 1) + 1;
      open.updatedAt = new Date().toISOString();
      return json(200, { order: await repository.updateOrder(open) });
    }
  }

  const now = new Date().toISOString();
  // A buyer who came through somebody's link pays the shop's link price.
  const unitPriceMinor = checkoutUnitPriceMinor(listing, { affiliate, pieces });
  const amountMinor = unitPriceMinor * quantity;
  const now2 = new Date().toISOString();

  /*
   * An item can already be in a lot before anybody buys it - the shop opened
   * the run first and listed against it - and then the very first thing its
   * buyer should read is which shipment it is travelling with, before the
   * order was even placed. So the join is recorded as the opening event, not
   * inferred from `lotId` by whoever draws the timeline later.
   */
  /* A lot the seller has shut to new orders, or that is finished, cannot
     have this item put in it, so the order waits for the next lot like any
     import sold without one. */
  const listedLot = listing.lotId ? await repository.getLot(listing.sellerId, listing.lotId) : null;
  const bornInLot = listedLot && listedLot.status !== 'filled' && !lotIsDone(listedLot) ? listedLot : null;
  const joined: StageEvent[] = bornInLot
    ? [{
        stage: 'ordering',
        enteredAt: now2,
        kind: 'joined',
        lot: {
          id: bornInLot.id,
          name: bornInLot.name,
          number: lotNo(bornInLot.lotNumber) ?? lotNumberFrom(bornInLot.id, bornInLot.createdAt),
        },
        note: null,
        recordedBy: user.id,
      }]
    : [];

  const order: Order = {
    id: `ord_${randomUUID().slice(0, 12)}`,
    // Inherits the item's lot if it has one. Otherwise it depends on what
    // the item is: a domestic sale tracks against the short vocabulary and
    // never joins a lot, while an import sold before its run is opened waits
    // for one - and has to be findable on the screen where a shop fills it.
    lotId: bornInLot?.id
      ?? (listing.lotId || listing.sourcing === 'import' ? AWAITING_LOT_ID : DIRECT_LOT_ID),
    sellerId: listing.sellerId,
    buyerId: user.id,
    listingId: listing.id,
    itemName,
    condition: listing.condition,
    quantity,
    ...(pieces ? { pieces } : {}),
    unitWeightGrams: 0,
    unitPriceMinor,
    currency: listing.currency,
    status: 'pending_payment',
    paymentStatus: 'unpaid',
    advancePercent: listing.advancePercent ?? null,
    advanceFlatMinor: listing.advanceFlatMinor ?? null,
    deliveryEta: listing.deliveryEta ?? null,
    ...(listing.privateFor ? { dealEditedAt: listing.dealEditedAt ?? null } : {}),
    payments: [],
    credits: [],
    stage: bornInLot || listing.lotId ? 'ordering' : 'preparing',
    // Copied from the listing, for the same reason a lot copies its route:
    // the template is a template, and editing it must not rewrite a timeline
    // somebody is already reading.
    preLotRoute: listing.preLotRoute ?? null,
    stageHistory: [
      ...joined,
      {
        stage: listing.lotId ? 'ordering' : 'preparing',
        enteredAt: now2,
        kind: 'step',
        note: 'Order placed.',
        recordedBy: user.id,
      },
    ],
    hold: {
      state: 'none',
      amountMinor,
      heldAt: null,
      releasedAt: null,
      autoReleaseAt: null,
      disputeId: null,
    },
    // Whoever brought them in, if they arrived through a share link.
    broughtBy: await verifiedReferrer(repository, body.via, user.id, listing),
    affiliate,
    fromPost,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    accepted: false,
    // A checkout until the buyer picks pay or advance - see placement.ts.
    placedAt: null,
    buyClicks: 1,
  };

  // The shop's shipping fee and offers as they stand now, and the offers this
  // order earns by being early; then priced with the rest of the basket.
  snapshotFromListing(order, listing);
  await lockTimedOffers(repository, order, listing);
  const placed = await repository.createOrder(order);
  await repriceBasket(repository, placed.sellerId, placed.buyerId, 'ordered', { include: [placed], quiet: true, actorId: user.id });

  return json(201, { order: placed });
}

/** GET /api/me/activity - the signed-in account's listings and purchases. */
async function myActivity(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const [listings, orders, sales, likedIds, followedIds] = await Promise.all([
    // Hidden ones too - sold out and expired are tabs of the seller's own
    // stock - but not what was withdrawn or is waiting in a scheduled sale.
    repository.listListings({ sellerId: user.id, includeHidden: true })
      .then((rows) => rows.filter((row) => row.status !== 'archived' && !row.unlisted)),
    repository.listOrdersForBuyer(user.id),
    // Sales as well as purchases: a dispute is raised against the seller, and a
    // refund button nobody can reach is not a resolution path. One account is
    // both sides of this marketplace, so its own page shows both.
    repository.listOrdersForSeller(user.id),
    repository.listLikedListingIds(user.id),
    repository.listFollowedSellerIds(user.id),
  ]);

  const followed = await repository.listUsersByIds(followedIds);
  return json(200, {
    listings,
    orders,
    sales,
    likedListingIds: likedIds,
    following: followed.map(toSellerCard),
  });
}

/** GET /api/me/saved - everything you saved, newest save first, as the feed shows it. */
async function mySaved(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const ids = await repository.listLikedListingIds(user.id);
  const listings = (await listingsAt(repository, ids))
    .filter((listing): listing is Listing => listing !== null && listing.status !== 'archived' && !listing.privateFor);
  const sellers = await repository.listUsersByIds([...new Set(listings.map((l) => l.sellerId))]);
  const sellerById = new Map(sellers.map((s) => [s.id, toSellerCard(s)]));
  return json(200, {
    listings: listings.map((listing) => ({
      ...publicListing(listing),
      liked: true,
      seller: sellerById.get(listing.sellerId) ?? null,
      estimatedDispatchAt: null,
      // Sold out, past its date or bookings closed: still yours to look back at, but not buyable.
      gone: listing.status !== 'active' || isOffSale(listing),
    })),
  });
}

/**
 * GET /api/me/listings - the signed-in account's own stock, and nothing else.
 *
 * What the Sell tab's Items screen draws. It used to read `/me/activity`,
 * which also fetches every purchase, sale, like and follow on the account.
 */
/**
 * GET /api/me/attention?store= - what a shop must act on now: listings
 * Figmark sent back to fix (shared/listing-fix.ts), paused ones first.
 * Shown under Needs attention in the shop coach, to every shop, Pro or not.
 */
async function attention(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const storeId = request.query.get('store');
  let sellerId = user.id;
  if (storeId && storeId !== user.id) {
    const owner = await repository.getUserById(storeId);
    if (!owner?.sellerProfile) return error(404, 'not_found', 'No such store.');
    if (!can(owner, user.id, 'listings')) return error(403, 'forbidden', 'You cannot see that store\u2019s items.');
    sellerId = owner.id;
  }
  const fixes = (await repository.listListings({ sellerId, includeHidden: true, limit: 10_000 }))
    .filter((listing) => fixOpen(listing))
    .sort((a, b) => Number(Boolean(b.fixRequest?.pausedFrom)) - Number(Boolean(a.fixRequest?.pausedFrom))
      || (a.fixRequest?.requestedAt ?? '').localeCompare(b.fixRequest?.requestedAt ?? ''));
  return json(200, { fixes });
}

async function myListings(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  /* `?store=` is a shop the caller helps run. It used to be ignored: the
     answer was always the caller's own items, so a manager's Listings screen
     filtered somebody else's shop out of their own shelf and showed nothing. */
  const storeId = request.query.get('store');
  let sellerId = user.id;
  if (storeId && storeId !== user.id) {
    const owner = await repository.getUserById(storeId);
    if (!owner?.sellerProfile) return error(404, 'not_found', 'No such store.');
    if (!can(owner, user.id, 'listings')) {
      return error(403, 'forbidden', 'You cannot see that store\u2019s items.');
    }
    sellerId = owner.id;
  }
  // The same shelf as `/me/activity`: sold out and expired included, withdrawn
  // and scheduled-sale items not. A private deal is unlisted too, but it is still
  // the shop's own item: `?deals=1` (the Listings shelf) keeps it, so a deal the
  // seller just sent does not vanish from their own listings.
  const withDeals = request.query.get('deals') === '1';
  const listings = (await repository.listListings({ sellerId, includeHidden: true, limit: 10_000 }))
    .filter((row) => row.status !== 'archived' && (!row.unlisted || (withDeals && Boolean(row.privateFor))));
  return json(200, { listings });
}

/** Why this shipping fee or these offers cannot be saved, or null when they can. */
function offerRefusal(
  body: { shippingMinor?: number | null; shippingBands?: unknown; offers?: unknown },
  priceMinor: number,
  /** On an edit, what the listing has now, for whichever of the two the edit leaves alone. */
  current?: Pick<Listing, 'shippingMinor' | 'offers'>,
): ReturnType<typeof error> | null {
  if (body.shippingMinor !== undefined && body.shippingMinor !== null) {
    const fee = Number(body.shippingMinor);
    if (!Number.isFinite(fee) || fee < 0 || fee > 10_000_000) {
      return error(400, 'invalid_listing', 'Shipping has to be between free and \u20b9100,000 per item.');
    }
  }
  const bandsProblem = shippingBandsProblem(body.shippingBands);
  if (bandsProblem) return error(400, 'invalid_listing', bandsProblem);
  if (body.offers !== undefined) {
    const { error: problem } = cleanOffers(body.offers, priceMinor);
    if (problem) return error(400, 'invalid_offer', problem);
  }
  // Free shipping on the item already: a free-shipping offer would give nothing.
  if (body.shippingMinor !== undefined || body.offers !== undefined) {
    const shipping = body.shippingMinor !== undefined ? body.shippingMinor : current?.shippingMinor;
    const offers = body.offers !== undefined ? cleanOffers(body.offers, priceMinor).offers : current?.offers;
    const clash = shippingOfferClash(offers, shipping === null || shipping === undefined ? shipping : Math.round(Number(shipping)));
    if (clash) return error(400, 'invalid_offer', clash);
  }
  return null;
}

/**
 * The seller-set terms shared by create and edit: stock mode, expiry, advance.
 *
 * Only fields present in the body are returned, so an edit that does not
 * mention one leaves it alone.
 */
function listingTerms(body: {
  quantityMode?: 'fixed' | 'multiple';
  expiresAt?: string | null;
  advancePercent?: number | null;
  /** A flat advance per item, in paise; null or 0 turns it off. Wins over the percentage. */
  advanceFlatMinor?: number | null;
  /** Commission per unit sold, in paise; null or 0 turns it off. */
  affiliateMinor?: number | null;
  /** What a buyer through a link saves per unit, in paise; null or 0 turns it off. */
  affiliateOffMinor?: number | null;
  /** Days from order to delivery; checked by the caller with `etaProblem` before it gets here. */
  deliveryEta?: DeliveryEta | null;
  /** Shipping per item inside India, in paise; 0 is free, null says nothing. */
  shippingMinor?: number | null;
  /** Shipping by quantity (see shared/shipping-bands.ts); null or empty goes back to per piece. */
  shippingBands?: number[] | null;
  /** The shop's offers on the item; checked by `offerRefusal` before they get here. */
  offers?: unknown;
  /** A deal that ends in a new price; checked by `afterDealRefusal` before it gets here. */
  afterDeal?: { at?: string; priceMinor?: number } | null;
}, priceMinor: number, previous?: Listing['affiliate']): Partial<Pick<Listing, 'quantityMode' | 'expiresAt' | 'advancePercent' | 'advanceFlatMinor' | 'affiliate' | 'shippingMinor' | 'shippingBands' | 'offers' | 'deliveryEta' | 'afterDeal'>> {
  const terms: Partial<Pick<Listing, 'quantityMode' | 'expiresAt' | 'advancePercent' | 'advanceFlatMinor' | 'affiliate' | 'shippingMinor' | 'shippingBands' | 'offers' | 'deliveryEta' | 'afterDeal'>> = {};
  if (body.deliveryEta !== undefined) {
    const eta = cleanEta(body.deliveryEta);
    if (eta) terms.deliveryEta = eta;
  }
  if (body.shippingMinor !== undefined) {
    terms.shippingMinor = body.shippingMinor === null ? null : Math.round(Number(body.shippingMinor));
  }
  if (body.shippingBands !== undefined) {
    terms.shippingBands = Array.isArray(body.shippingBands) && body.shippingBands.length > 0
      ? body.shippingBands.map((band) => Math.round(Number(band)))
      : null;
    // The first step is what one piece costs to ship, which is what the price line shows.
    if (terms.shippingBands) terms.shippingMinor = terms.shippingBands[0];
  }
  if (body.offers !== undefined) terms.offers = cleanOffers(body.offers, priceMinor).offers;
  if (body.affiliateMinor !== undefined || body.affiliateOffMinor !== undefined) {
    const amountMinor = body.affiliateMinor !== undefined
      ? cleanAffiliateMinor(body.affiliateMinor, priceMinor)
      : cleanAffiliateMinor(affiliateUnitMinor(previous, priceMinor), priceMinor);
    // The discount rides on the commission: with no link to earn from, there is no link to save through.
    const offAsked = body.affiliateOffMinor !== undefined ? body.affiliateOffMinor : previous?.buyerOffMinor;
    const buyerOffMinor = amountMinor ? cleanBuyerOffMinor(offAsked, priceMinor, amountMinor) : null;
    terms.affiliate = amountMinor ? { amountMinor, ...(buyerOffMinor ? { buyerOffMinor } : {}) } : null;
  }
  if (body.quantityMode !== undefined) {
    terms.quantityMode = body.quantityMode === 'multiple' ? 'multiple' : 'fixed';
  }
  if (body.expiresAt !== undefined) {
    const at = body.expiresAt ? new Date(body.expiresAt) : null;
    terms.expiresAt = at && !Number.isNaN(at.getTime()) ? at.toISOString() : null;
  }
  if (body.advancePercent !== undefined) {
    const percent = Math.round(Number(body.advancePercent) || 0);
    terms.advancePercent = percent > 0 && percent < 100 ? percent : null;
  }
  // A flat amount per item, less than the price; it takes the place of a percentage.
  if (body.advanceFlatMinor !== undefined) {
    const flat = Math.round(Number(body.advanceFlatMinor) || 0);
    terms.advanceFlatMinor = flat >= 100 && flat < priceMinor ? flat : null;
    if (terms.advanceFlatMinor) terms.advancePercent = null;
  }
  if (body.afterDeal !== undefined) {
    terms.afterDeal = body.afterDeal
      ? { at: new Date(String(body.afterDeal.at)).toISOString(), priceMinor: Math.round(Number(body.afterDeal.priceMinor)) }
      : null;
    // A deal that ends in a new price keeps the item on sale: it has no expiry.
    if (terms.afterDeal) terms.expiresAt = null;
  }
  return terms;
}

/**
 * Why this deal's ending cannot be saved, or null when it can. Only a single
 * item on sale now can change price when a deal ends: pieces and sets carry
 * their own prices, a pre-order closes on its own date, and a private deal
 * runs on hours.
 */
function afterDealRefusal(body: { afterDeal?: { at?: unknown; priceMinor?: unknown } | null }, priceMinor: number, notSingle: boolean): ReturnType<typeof error> | null {
  if (!body.afterDeal) return null;
  if (notSingle) return error(400, 'invalid_listing', 'Only a single item on sale now can go to a new price when its deal ends.');
  const problem = afterDealProblem(body.afterDeal, priceMinor);
  return problem ? error(400, 'invalid_listing', problem) : null;
}

/** The listing, if the caller may manage the store it is in. */
async function manageable(request: HttpRequest): Promise<
  { refusal: ReturnType<typeof error> }
  | { listing: Listing; repository: Awaited<ReturnType<typeof getRepository>>; user: { id: string } }
> {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();
  const id = request.params.id;
  if (!id) return { refusal: error(400, 'invalid_request', 'A listing id is required.') };
  const listing = await repository.getListing(id);
  if (!listing || listing.status === 'archived') return { refusal: error(404, 'not_found', 'No such listing.') };
  if (listing.sellerId !== user.id) {
    const owner = await repository.getUserById(listing.sellerId);
    if (!owner || !can(owner, user.id, 'listings')) {
      return { refusal: error(403, 'forbidden', 'That item is not in a store you manage.') };
    }
  }
  return { listing, repository, user };
}

/**
 * The listing's photos with its lead photo fingerprinted at every place the
 * listing names a thing - each piece, each item of a set, each thing the
 * seller's phone found - so a shopper's photo of any one of them finds this
 * listing, and each piece's Product DNA has the fingerprint of its own place.
 * Null when nothing needs doing: no places named, or the stored items already
 * cover them. Never the reason a save fails.
 */
async function photosWithNamedItems(listing: Listing): Promise<Listing['photos'] | null> {
  const named = namedBoxes(listing);
  const lead = leadPhotoName(listing);
  const photo = listing.photos.find((entry) => entry.blobName === lead);
  if (named.length === 0 || !lead || !photo || coversNamed(photo.regions ?? [], named)) return null;
  const prints = await storedPrintsAt(lead, named).catch(() => null);
  if (!prints) return null;
  return listing.photos.map((entry) => (entry.blobName === lead ? { ...entry, imageHash: prints.hash, regions: prints.regions } : entry));
}

/** A listing's price history with the price it has just been given. */
function pricedOn(listing: Listing, priceMinor: number, at: string): Listing['priceHistory'] {
  const history = listing.priceHistory?.length ? listing.priceHistory : [{ priceMinor: listing.priceMinor, at: listing.createdAt }];
  return [...history, { priceMinor, at }].slice(-20);
}

/**
 * POST /api/listings/{id}/edit - change an item's details, stock or expiry.
 *
 * Also how an expired item is made available again: a new expiry in the future
 * (or none) puts it straight back in the catalog. Orders already placed are
 * untouched - they carry their own snapshot of what was bought.
 */
async function editListing(request: HttpRequest, _context: InvocationContext) {
  const found = await manageable(request);
  if ('refusal' in found) return found.refusal;
  const { listing, repository, user } = found;

  let body: {
    title?: string; description?: string; priceMinor?: number; quantityAvailable?: number;
    /** The stock the seller's form showed, so the new number is read as a change from it. */
    quantityWas?: number;
    quantityMode?: 'fixed' | 'multiple'; expiresAt?: string | null; advancePercent?: number | null; advanceFlatMinor?: number | null; shippingMinor?: number | null; shippingBands?: number[] | null; offers?: unknown;
    /** A limited time deal that ends in a new price: when, and at what. Null takes it off. */
    afterDeal?: { at?: string; priceMinor?: number } | null;
    affiliateMinor?: number | null;
    affiliateOffMinor?: number | null;
    deliveryEta?: DeliveryEta | null;
    photos?: { blobName?: string; url: string; isPrimary?: boolean }[];
    /** The pieces of a listing sold piece by piece, as the seller left them: see mergePieces. */
    pieces?: unknown;
    /** What a set holds, as the seller left it. */
    setItems?: unknown;
    /** The category's questions - condition, original or copy, type, size… */
    attributes?: unknown;
    tags?: unknown;
    /** A price for several listings at once: one sold piece by piece has every unsold piece moved in step with it. */
    repriceAll?: boolean;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  if (body.title !== undefined && !body.title?.trim()) return error(400, 'invalid_listing', 'A title is required.');
  const tooLong = listingTextProblem(body, listing);
  if (tooLong) return error(400, 'invalid_listing', tooLong);
  // The category's answers, checked as on the way in; "Mixed" only for several items in one photo.
  let attributes: Record<string, string> | undefined;
  if (body.attributes !== undefined && body.attributes !== null) {
    const cleaned = cleanAttributes(listing.category, body.attributes, { allowMixed: hasPieces(listing) || Boolean(listing.bundle) });
    if (cleaned.error) return error(400, 'invalid_listing', cleaned.error);
    attributes = cleaned.attributes;
  }
  const tags = cleanTags(body.tags);
  // Bought once, it stays the item that was bought (shared/listing-lock.ts).
  const locked = lockedChange(listing, {
    ...(body.title !== undefined ? { title: body.title.trim() } : {}),
    attributes: attributes ?? null,
    photos: Array.isArray(body.photos) ? body.photos : null,
  });
  if (locked) return error(409, 'locked_after_sale', locked);
  // The items in the photo, edited after publishing. Sold pieces stay as they
  // sold; the fee count is worked out from the photo again, and never drops
  // below what the photo showed when it was listed.
  const leadBlob = (listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0])?.blobName ?? null;
  let editedPieces: { pieces: ListingPiece[]; ids: (string | null)[] } | null = null;
  if (body.pieces !== undefined && body.pieces !== null) {
    // Sent back to mark its items: a 1-item listing may become one sold piece by piece.
    if (!hasPieces(listing) && !convertible(listing)) return error(400, 'invalid_pieces', 'This item is not sold piece by piece.');
    const sent = Array.isArray(body.pieces) ? body.pieces as { id?: unknown }[] : [];
    const cleaned = cleanPieces(sent);
    if ('error' in cleaned) return error(400, 'invalid_pieces', cleaned.error);
    const counted = await countThings(leadBlob, cleaned.pieces.map((piece) => piece.boxes), listing.foundBoxes ?? []).catch(() => null);
    const units = spreadUnits(cleaned.pieces.map((_, index) => counted?.perRow[index] ?? 1), counted?.charged ?? 0);
    editedPieces = {
      pieces: cleaned.pieces.map((piece, index) => ({
        ...piece, units: units[index] ?? 1,
        ...cleanPieceFacts(listing.category, listing.attributes ?? {}, (sent[index] ?? {}) as Record<string, unknown>),
      })),
      ids: sent.map((entry) => (typeof entry?.id === 'string' ? entry.id : null)),
    };
  }
  let editedSet: { items: unknown; charged: number; found: number; rows: number } | null = null;
  if (body.setItems !== undefined && body.setItems !== null) {
    if (!listing.bundle && !convertible(listing)) return error(400, 'invalid_pieces', 'This item is not sold as a set.');
    const check = cleanSetItems(body.setItems, listing.priceMinor);
    if ('error' in check) return error(400, 'invalid_pieces', check.error);
    const counted = await countThings(leadBlob, check.items.map((item) => item.boxes), listing.foundBoxes ?? []).catch(() => null);
    editedSet = {
      items: body.setItems,
      charged: Math.max(counted?.charged ?? 1, Math.ceil((listing.bundleCount?.detected ?? 0) * (1 - FIND_SLACK))),
      found: Math.max(counted?.found ?? 0, listing.bundleCount?.detected ?? 0),
      rows: check.items.length,
    };
  }
  // Once given, a delivery time can be changed but not taken away.
  if (body.deliveryEta !== undefined) {
    const etaIssue = etaProblem(body.deliveryEta);
    if (etaIssue) return error(400, 'invalid_eta', etaIssue);
  }
  const newPrice = body.priceMinor === undefined ? undefined : listablePrice(body.priceMinor);
  if (newPrice === null) return error(400, 'invalid_listing', PRICE_RANGE_MESSAGE);
  const offerProblem = offerRefusal(body, newPrice ?? listing.priceMinor, listing);
  if (offerProblem) return offerProblem;
  const dealProblem = afterDealRefusal(body, newPrice ?? listing.priceMinor,
    hasPieces(listing) || Boolean(listing.setItems?.length) || Boolean(listing.preOrder) || Boolean(listing.privateFor));
  if (dealProblem) return dealProblem;
  if (body.offers !== undefined && listing.preOrder) {
    const clash = preOrderOfferClash(cleanOffers(body.offers).offers, true);
    if (clash) return error(400, 'invalid_offer', clash);
  }
  // Stock is a change, not a count. The form was drawn minutes ago; a sale
  // since then has already taken its unit, and writing the old number back
  // would hand that unit to a second buyer. So what the seller moved - from
  // what their form showed, or failing that from what was read here - is
  // applied to whatever the listing holds when the write lands.
  const stockDelta = body.quantityAvailable !== undefined
    ? Math.round(body.quantityAvailable) - Math.round(body.quantityWas ?? listing.quantityAvailable)
    : 0;
  if (!Number.isFinite(stockDelta)) return error(400, 'invalid_listing', 'Stock must be a number.');
  // 0 is allowed here: that is how a shop takes the last ones off the shelf.
  if (body.quantityAvailable != null && !(Number.isInteger(body.quantityAvailable) && body.quantityAvailable >= 0)) {
    return error(400, 'invalid_listing', 'Stock must be a whole number, 0 or more.');
  }
  // Photos already on the item stay; a new one must be this shop's own upload.
  const photos = Array.isArray(body.photos)
    ? await sellerPhotos(body.photos, { sellerId: listing.sellerId, actorId: user.id, kept: listing.photos, repository, listingId: listing.id })
    : undefined;
  if (photos === null) return error(400, 'invalid_photos', 'Use photos uploaded for this shop.');

  // A pre-order taken off sale goes back up until its bookings close - or for
  // as long as somebody accepted off the waitlist has to pay.
  let backUntil: string | null = null;
  if (listing.preOrder && body.expiresAt !== undefined && isExpired(listing)) {
    const held = (await roundRows(repository, listing)).entries.filter(holdsPlace).map((entry) => entry.payBy ?? '');
    const until = [...(bookingsClosed(listing.preOrder) ? [] : [listing.preOrder.cutoffAt]), ...held].sort().at(-1);
    if (until && Date.parse(until) > Date.now()) {
      backUntil = until;
    } else if (Object.keys(body).every((key) => key === 'expiresAt')) {
      // Asked only to go back on sale, and it cannot: said, rather than a yes that changes nothing.
      return error(409, 'bookings_closed', 'Its bookings have closed. Open it and tap Reopen bookings to start a fresh run.');
    }
  }

  let refusal: ReturnType<typeof error> | null = null;
  // Applied to the stored listing as it is at the moment of writing, and again
  // if somebody else wrote it in between: sold count, pre-order fill and stock
  // a buyer took are never rolled back by a seller saving a title.
  const change = (current: Listing): Listing | null => {
    // Sold piece by piece: the price and the count are the pieces', not the form's.
    if (hasPieces(current)) {
      body.priceMinor = undefined;
      body.quantityAvailable = undefined;
    }
    // Part of a change to several listings: every piece still for sale moves by
    // as much as the price the card shows, so a piece sold stays as it sold.
    const moved = body.repriceAll === true && newPrice && !editedPieces && hasPieces(current) && current.priceMinor > 0
      ? repricedPieces(current.pieces!, newPrice / current.priceMinor) : null;
    const price = moved ? fromPriceMinor(moved) : hasPieces(current) ? current.priceMinor : newPrice ?? current.priceMinor;
    const next: Listing = {
      ...current, ...listingTerms(body, price, current.affiliate), updatedAt: new Date().toISOString(),
      // An edit never moves the item: where it sits is when it was listed, or
      // a bump in the last day - and only a bump point can change that.
      createdAt: current.createdAt, bumpedAt: current.bumpedAt ?? null,
    };
    // A private deal stays one: no commission. Its clock starts again in full on
    // every edit, and is at most a day long.
    if (current.privateFor) {
      next.affiliate = null;
      Object.assign(next, restartedClock(current, body.expiresAt));
    }
    // A pre-order's clock is its booking cutoff, moved under its pre-order and
    // never by this form: the form's day count, sent back on every save, would
    // otherwise push the listing past its cutoff and leave it on sale with
    // bookings closed.
    if (current.preOrder) {
      next.expiresAt = backUntil && isExpired(current) ? backUntil : current.expiresAt ?? null;
      next.afterDeal = current.afterDeal ?? null;
    }
    // A cheaper price can leave an old commission bigger than the item; it is
    // brought back under the new price rather than left owing more than it took.
    if (next.affiliate?.amountMinor && body.affiliateMinor === undefined && body.affiliateOffMinor === undefined) {
      const kept = cleanAffiliateMinor(next.affiliate.amountMinor, price);
      const off = kept ? cleanBuyerOffMinor(next.affiliate.buyerOffMinor, price, kept) : null;
      next.affiliate = kept ? { amountMinor: kept, ...(off ? { buyerOffMinor: off } : {}) } : null;
    }
    if (body.title !== undefined) next.title = body.title.trim();
    if (body.description !== undefined) next.description = body.description?.trim() ?? '';
    if (tags) next.tags = tags;
    if (attributes) {
      next.attributes = attributes;
      next.condition = conditionTagFor(current.category, attributes) || current.condition;
    }
    if (photos) next.photos = photos;
    // Marked into pieces at Figmark's request: what was 1 item is now sold piece by piece.
    if (editedPieces && !hasPieces(current) && convertible(current)) {
      next.pieces = editedPieces.pieces;
      next.priceMinor = fromPriceMinor(editedPieces.pieces);
      next.quantityAvailable = editedPieces.pieces.length;
      next.quantityMode = 'fixed';
      next.bundle = false; next.setItems = null; next.bundleCount = null;
    } else if (editedPieces && hasPieces(current)) {
      const merged = mergePieces(current.pieces!, editedPieces.pieces, editedPieces.ids);
      const left = piecesLeft(merged).length;
      next.pieces = merged;
      next.priceMinor = fromPriceMinor(merged);
      next.quantityAvailable = left;
      if (next.status === 'active' || next.status === 'sold_out') next.status = left > 0 ? 'active' : 'sold_out';
    } else if (moved) {
      next.pieces = moved;
    }
    if (body.priceMinor !== undefined || moved) {
      next.priceMinor = price;
      // Kept so Insights can say what a price change did to demand.
      if (next.priceMinor !== current.priceMinor) next.priceHistory = pricedOn(current, next.priceMinor, next.updatedAt);
    }
    if (next.priceMinor !== current.priceMinor) Object.assign(next, inStepWithPrice(next, current.priceMinor));
    // Changed while a channel sale's members' window has it: what the shop says
    // now holds after the window too, over the price and end it was scheduled with.
    if (current.memberWindow) {
      next.memberWindow = {
        ...current.memberWindow,
        ...(next.priceMinor !== current.priceMinor ? { publicPriceMinor: next.priceMinor } : {}),
        ...((next.expiresAt ?? null) !== (current.expiresAt ?? null) ? { publicExpiresAt: null } : {}),
      };
    }
    if (stockDelta !== 0 && !hasPieces(current)) next.quantityAvailable = Math.max(0, current.quantityAvailable + stockDelta);
    // A set's items share its price as it is now, whichever of the two changed.
    // Marked as a set at Figmark's request: what was 1 item is now a set of them.
    if (editedSet && !current.bundle && convertible(current)) next.bundle = true;
    if (next.bundle && (editedSet || (body.priceMinor !== undefined && current.setItems?.length))) {
      const source: unknown = editedSet?.items ?? current.setItems;
      const items = cleanSetItems(source, next.priceMinor);
      if (!('error' in items)) {
        const rows = (Array.isArray(source) ? source : []) as Record<string, unknown>[];
        next.setItems = items.items.map((item, index) => ({
          ...item, id: current.setItems?.[index]?.id ?? item.id,
          ...cleanPieceFacts(current.category, current.attributes ?? {}, rows[index] ?? {}),
        }));
        if (editedSet) {
          next.bundleCount = { declared: editedSet.rows, detected: editedSet.found, charged: editedSet.charged };
        }
      }
    }
    if (next.expiresAt && isExpired(next) && body.expiresAt !== undefined && !current.preOrder) {
      refusal = error(400, 'invalid_expiry', 'Pick an expiry in the future, or none.');
      return null;
    }
    // A fix this edit settles: done, and back on sale if it was paused for it.
    if (fixSettledBy(next)) {
      const paused = next.fixRequest!.pausedFrom;
      next.fixRequest = { ...next.fixRequest!, fixedAt: next.updatedAt };
      if (paused && next.status === 'draft') next.status = paused;
    }
    // Stock decides whether it is on the shelf; a multiple is never sold out.
    if (next.status === 'active' || next.status === 'sold_out') {
      next.status = isMultiple(next) || next.quantityAvailable > 0 ? 'active' : 'sold_out';
      // Back on the shelf: the people who saved it while it was gone are worth telling.
      if (current.status === 'sold_out' && next.status === 'active') next.restockedAt = next.updatedAt;
    }
    if (current.privateFor) {
      if (next.status === 'active') {
        // The buyer starts afresh: what was set aside for a payment on the old terms is let go in this same write.
        next.dealEditedAt = next.updatedAt;
        next.stockHolds = [];
      } else {
        // Already bought: there is no clock left to start again.
        next.expiresAt = current.expiresAt ?? null;
        next.dealMinutes = current.dealMinutes ?? null;
      }
    }
    return next;
  };

  let updated = await repository.changeListing(listing.id, listing.sellerId, change);
  if (refusal) return refusal;
  if (!updated) return error(404, 'not_found', 'No such listing.');
  // Its items marked at Figmark's request: what the seller marked is what the photo shows, from now on.
  if (listing.fixRequest?.kind === 'items' && fixOpen(listing) && updated.fixRequest?.fixedAt) {
    const lead = leadPhotoName(updated);
    const items = updated.pieces?.length || updated.setItems?.length || 0;
    if (lead && items > 1) {
      await learnFromOperator(repository, lead, await storedPixels(lead).catch(() => null), items, updated.category).catch(() => undefined);
    }
    // An open Photo check on it is settled by the seller's own fix: it was not 1 item.
    const reports = await loadReports(repository).catch(() => null);
    const open = reports?.find((report) => report.targetType === 'listing' && report.targetId === updated!.id && report.status === 'open');
    if (open) {
      await changeReports(repository, 'figmark', (current) => current.map((report) => (report.id === open.id && report.status === 'open'
        ? { ...report, status: 'removed' as const, resolvedAt: updated!.updatedAt, resolvedBy: 'Figmark', resolutionNote: 'The seller marked the items after a fix request.' }
        : report))).catch(() => undefined);
    }
  }
  // Pieces moved, or a new lead photo: its items are fingerprinted where the listing now says they are.
  const reprinted = await photosWithNamedItems(updated);
  if (reprinted) {
    const lead = leadPhotoName(updated);
    const fresh = reprinted.find((photo) => photo.blobName === lead);
    updated = (await repository.changeListing(listing.id, listing.sellerId, (current) => ({
      ...current,
      photos: current.photos.map((photo) => (fresh && photo.blobName === fresh.blobName ? fresh : photo)),
    })).catch(() => null)) ?? updated;
  }
  if (updated.priceMinor !== listing.priceMinor) await repriceDrop(repository, updated);
  await tellRestocked(repository, listing, updated);
  await tellPriceDropped(repository, listing, updated);
  let buyerTold: boolean | undefined;
  if (updated.privateFor && updated.dealEditedAt !== (listing.dealEditedAt ?? null) && updated.status === 'active') {
    await freeDealCheckouts(repository, updated).catch(() => undefined);
    // The edit is saved whatever comes of the message; the shop is told if it did not reach them.
    buyerTold = await tellDealEdited(repository, listing, updated, user.id).catch(() => false);
  }
  if (!updated.privateFor) await everyListing(repository).then((all) => alertForListing(repository, updated, all)).catch(() => 0);
  await claimPhotos(updated.photos.map((photo) => photo.blobName || photo.url), `listing:${updated.id}`);
  // Photos taken off are left to the nightly photo sweep: knowing that nothing
  // else shows one means reading the whole database, once a night, not per edit.
  // A new expiry moves the item between counting fully and counting half.
  if (body.expiresAt !== undefined) await refreshIdentity(repository, updated.sellerId);
  return json(200, { listing: updated, ...(buyerTold !== undefined ? { buyerTold } : {}) });
}

/**
 * GET /api/listings/{id}/deal - when a private deal was last edited, for its
 * buyer's open page or checkout to ask while they look at it.
 */
async function dealStamp(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const listing = await repository.getListing(request.params.id ?? '');
  if (!listing?.privateFor || (listing.privateFor !== user.id && listing.sellerId !== user.id)) return error(404, 'not_found', 'No such deal.');
  return json(200, { editedAt: listing.dealEditedAt ?? null });
}

/**
 * POST /api/listings/{id}/delete - take an item down.
 *
 * Expired, never erased: a listing is withdrawn by the same clock a listing
 * expiring on its own already uses, so it leaves the shelf the same way and
 * the seller can always put it back with a new expiry. Nothing is deleted -
 * an order can point at this listing long after the seller stops selling it.
 */
async function deleteListing(request: HttpRequest, _context: InvocationContext) {
  const found = await manageable(request);
  if ('refusal' in found) return found.refusal;
  const { listing, repository } = found;
  // `remove: true` also takes it out of the shop and the seller's own lists -
  // archived, still never erased, so every order that names it keeps it.
  const body = await request.json().catch(() => ({})) as { remove?: unknown };
  const remove = body?.remove === true;

  const now = new Date().toISOString();
  await repository.updateListing({
    ...listing,
    expiresAt: now,
    // Taken down during a channel sale's window, it stays down when the window ends.
    ...(listing.memberWindow ? { memberWindow: { ...listing.memberWindow, publicExpiresAt: null } } : {}),
    ...(remove ? { status: 'archived' as const } : {}),
    updatedAt: now,
  });
  await refreshIdentity(repository, listing.sellerId);
  return json(200, { expired: true, removed: remove });
}

/** GET /api/forwarders - the freight forwarder directory. */
const publicForwarder = (store: ForwarderProfile) => ({
  companyName: store.companyName,
  handle: store.handle ?? null,
  directorySlug: store.directorySlug,
  description: store.description,
  tagline: store.tagline ?? '',
  logoUrl: store.logoUrl ?? null,
  coverUrl: store.coverUrl ?? null,
  accent: store.accent ?? 'aqua',
  city: store.city ?? '',
  country: store.country ?? '',
  since: store.since ?? null,
  links: store.links ?? [],
  contactEmail: store.contactEmail || null,
  contactPhone: store.contactPhone || null,
  trust: store.trust,
  routes: store.routes,
  lanes: store.lanes ?? [],
  claimedMonthlyCapacityKg: store.claimedMonthlyCapacityKg,
});

async function forwarders(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const all = await repository.listForwarders();
  const route = request.query.get('route')?.trim().toLowerCase();

  const entries = all
    .filter((user) => user.forwarderProfile !== null && isLive(user.forwarderProfile) && !user.suspended)
    // What the public store page shows, and nothing else on the profile: not its bank, team, papers or review.
    .map((user) => ({ id: user.id, ...publicForwarder(user.forwarderProfile!) }))
    .filter((entry) =>
      !route
        ? true
        : entry.routes.some((r) => `${r.originCity} ${r.destinationCity}`.toLowerCase().includes(route))
          || (entry.lanes ?? []).some((lane) => `${lane.originCountry} ${lane.destinationCountry}`.toLowerCase().includes(route)),
    )
    .sort((a, b) => b.trust.score - a.trust.score);

  return json(200, { forwarders: entries });
}

/**
 * POST /api/pieces/detect - the things for sale in one of the seller's photos.
 *
 * What the sell form asks when a photo goes in, so it can say "this looks
 * like 12 items - sell them separately or all together?" and lay out a row
 * for each. A guess the seller corrects: they mark what it missed and take
 * off what is not for sale.
 */
async function detectPieces(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const slow = await tooFast(user.id, 'photopicture');
  if (slow) return slow;
  const body = await request.json().catch(() => ({})) as { url?: unknown; blobName?: unknown; boxes?: unknown; check?: unknown; title?: unknown; category?: unknown };
  const url = typeof body.url === 'string' ? body.url : '';
  const name = (url ? await ownPhotoName(url) : null) ?? (typeof body.blobName === 'string' ? body.blobName : null);
  if (!name || !/^[A-Za-z0-9._-]{8,120}$/.test(name)) return error(400, 'invalid_photo', 'That photo did not come through.');
  const info = await (await getPhotoStore()).publicInfo(name);
  if (!info) return error(404, 'not_found', 'That photo is not there any more.');
  // Somebody else's photo is not the caller's to read for them.
  if (info.uploadedBy && info.uploadedBy !== user.id) {
    const attached = info.attachedTo?.startsWith('listing:') ? await getRepository().then((r) => r.getListing(info.attachedTo!.slice(8))) : null;
    const owner = attached ? await getRepository().then((r) => r.getUserById(attached.sellerId)) : null;
    if (!owner || (owner.id !== user.id && !can(owner, user.id, 'listings'))) {
      const uploader = await getRepository().then((r) => r.getUserById(info.uploadedBy!));
      if (!uploader || !can(uploader, user.id, 'listings')) return error(403, 'forbidden', 'That is not your photo.');
    }
  }
  // With the places found sent back, what they make up: one item, copies of one, or different things.
  if (Array.isArray(body.boxes)) {
    const boxes = body.boxes.slice(0, 120).map(cleanBox).filter((box): box is RegionBox => box !== null);
    return json(200, { analysis: await analyseThings(name, boxes) });
  }
  // The seller said "it's 1 item" of a photo the scan saw several things in:
  // checked now, while they fill the form in, so publishing need not wait.
  if (body.check === true) {
    const hint = {
      ...(typeof body.title === 'string' && body.title.trim() ? { title: clip(body.title.trim(), LISTING_TITLE_MAX) } : {}),
      ...(typeof body.category === 'string' && body.category.trim() ? { category: clip(body.category.trim(), 60) } : {}),
    };
    await photoOpinion(name, hint).catch(() => null);
    return json(200, { ok: true });
  }
  const reading = await readStoredPieces(name);
  return json(200, { pieces: reading.pieces, method: reading.method, vision: visionAvailable() });
}

export const detectPiecesRoute = handler(detectPieces);
export const feedRoute = handler(feed);
export const listingDetailRoute = handler(listingDetail);
export const createListingRoute = handler(createListing);
export const toggleLikeRoute = handler(toggleLike);
export const bumpListingRoute = handler(bumpListing);
export const addCommentRoute = handler(addComment);
export const reactToCommentRoute = handler(reactToComment);
export const toggleFollowRoute = handler(toggleFollow);
export const createOrderRoute = handler(createOrder);
export const setCheckoutQuantityRoute = handler(setCheckoutQuantity);
export const editListingRoute = handler(editListing);
export const dealStampRoute = handler(dealStamp);
export const deleteListingRoute = handler(deleteListing);
export const myActivityRoute = handler(myActivity);
export const myListingsRoute = handler(myListings);
export const attentionRoute = handler(attention);
export const forwardersRoute = handler(forwarders);

const anon = { authLevel: 'anonymous' } as const;
export const mySavedRoute = handler(mySaved);
app.http('feed', { ...anon, methods: ['GET'], route: 'feed', handler: feedRoute });
app.http('listing-detail', { ...anon, methods: ['GET'], route: 'listings/{id}', handler: listingDetailRoute });
export const similarListingsRoute = handler(similarListings);
export const photoSearchRoute = handler(photoSearch);
export const photoSalesRoute = handler(photoSales);
export const affiliateLinkRoute = handler(affiliateLink);
export const openShortLinkRoute = handler(openShortLink);
app.http('listing-affiliate-link', { ...anon, methods: ['POST'], route: 'listings/{id}/affiliate-link', handler: affiliateLinkRoute });
app.http('short-link', { ...anon, methods: ['GET'], route: 'r/{code}', handler: openShortLinkRoute });
app.http('photo-search', { ...anon, methods: ['POST'], route: 'search/photo', handler: photoSearchRoute });
app.http('photo-sales', { ...anon, methods: ['POST'], route: 'search/photo/sales', handler: photoSalesRoute });
app.http('listing-similar', { ...anon, methods: ['GET'], route: 'listings/{id}/similar', handler: similarListingsRoute });
app.http('listing-create', { ...anon, methods: ['POST'], route: 'listings', handler: createListingRoute });
app.http('listing-like', { ...anon, methods: ['POST'], route: 'listings/{id}/like', handler: toggleLikeRoute });
app.http('listing-bump', { ...anon, methods: ['POST'], route: 'listings/{id}/bump', handler: bumpListingRoute });
app.http('listing-comment', { ...anon, methods: ['POST'], route: 'listings/{id}/comments', handler: addCommentRoute });
app.http('listing-comment-react', { ...anon, methods: ['POST'], route: 'listings/{id}/comments/{commentId}/react', handler: reactToCommentRoute });
app.http('seller-follow', { ...anon, methods: ['POST'], route: 'sellers/{id}/follow', handler: toggleFollowRoute });
app.http('listing-deal', { ...anon, methods: ['GET'], route: 'listings/{id}/deal', handler: dealStampRoute });
app.http('listing-edit', { ...anon, methods: ['POST'], route: 'listings/{id}/edit', handler: editListingRoute });
app.http('listing-delete', { ...anon, methods: ['POST'], route: 'listings/{id}/delete', handler: deleteListingRoute });
app.http('order-create', { ...anon, methods: ['POST'], route: 'orders', handler: createOrderRoute });
app.http('order-quantity', { ...anon, methods: ['POST'], route: 'orders/{id}/quantity', handler: setCheckoutQuantityRoute });
app.http('pieces-detect', { ...anon, methods: ['POST'], route: 'pieces/detect', handler: detectPiecesRoute });
app.http('me-activity', { ...anon, methods: ['GET'], route: 'me/activity', handler: myActivityRoute });
app.http('me-attention', { ...anon, methods: ['GET'], route: 'me/attention', handler: attentionRoute });
app.http('me-saved', { ...anon, methods: ['GET'], route: 'me/saved', handler: mySavedRoute });
app.http('me-listings', { ...anon, methods: ['GET'], route: 'me/listings', handler: myListingsRoute });
app.http('forwarders', { ...anon, methods: ['GET'], route: 'forwarders', handler: forwardersRoute });


/**
 * A listing the seller called one item while its photo read as several, put
 * in the operations console's reports queue: charged as one until an operator
 * decides otherwise (report-routes.ts, target `listing`).
 */
async function raiseOneItemCheck(
  repository: Awaited<ReturnType<typeof getRepository>>, listing: Listing, claim: { scanFound: number; opinion: ItemCount | null },
): Promise<void> {
  const reports = await loadReports(repository);
  if (reports.some((report) => report.status === 'open' && report.targetType === 'listing' && report.targetId === listing.id)) return;
  const report: ContentReport = {
    id: `rpt_${randomUUID().slice(0, 12)}`,
    kind: 'dispute',
    targetType: 'listing',
    targetId: listing.id,
    parentId: listing.sellerId,
    authorId: listing.sellerId,
    excerpt: clip(listing.title, 600),
    reporterId: 'figmark',
    reporterName: 'Photo scan',
    reason: `Figmark's scan read ${claim.scanFound} items; the seller says it is one item (packaging or accessories). Charged as one until decided.`,
    photoCheck: { scanFound: claim.scanFound, opinion: claim.opinion ? { items: claim.opinion.items, source: claim.opinion.source } : null },
    status: 'open',
    createdAt: new Date().toISOString(),
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
  };
  await changeReports(repository, 'figmark', (current) => (current.some((entry) => entry.status === 'open'
    && entry.targetType === 'listing' && entry.targetId === listing.id) ? current : [...current, report]));
}

/**
 * A listing Figmark sent back to mark its items, not yet bought: it may be
 * turned from 1 item into pieces or a set. Never a private deal or a pre-order.
 */
function convertible(listing: Listing): boolean {
  return fixOpen(listing) && listing.fixRequest!.kind === 'items' && !hasPieces(listing) && !listing.bundle
    && !listing.privateFor && !listing.preOrder && !((listing.soldCount ?? 0) > 0);
}
