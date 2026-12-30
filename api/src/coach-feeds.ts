import { clip } from '../../shared/clip.js';
import { soldForMinor } from '../../shared/service-stores.js';
import type { Listing, Order, Post, User } from '../../shared/models.js';
import type { ListingDraft } from '../../shared/templates.js';
import type {
  CoachChat, CoachDispute, CoachItem, CoachLateLot, CoachQuestion, CoachQuick, CoachReviews, CoachSignals, CoachWant, CoachWeek,
} from '../../shared/coach.js';
import { LOT_STAGES } from '../../shared/enums.js';
import { STAMPS, nextReward, replayCard, rewardWords } from '../../shared/loyalty.js';
import { isExpired } from '../../shared/payments.js';
import { VIEW_SOURCE_LABELS, dayKey, isViewSource, shopWords, termMatches, viewsBetween, viewsBySource } from '../../shared/seller-data.js';
import { dueBy, punctuality } from '../../shared/delivery-eta.js';
import { sheetTotal } from '../../shared/profit.js';
import { hasPieces } from '../../shared/pieces.js';
import { suggestedCut } from '../../shared/coach.js';
import { primeFor, statementFor } from './billing.js';
import { mapLimit } from './data/lot-view.js';
import { moderation } from './moderation.js';
import { readSearches } from './search-log.js';
import { verifiedChecks, fullyVerified } from '../../shared/verification.js';
import type { Repository } from './data/repository.js';
import { loadCards } from './loyalty.js';
import { involves, shopVoice } from './voices.js';
import { shopWaitlist } from './functions/preorder.js';
import { wholeRupees as rupees } from '../../shared/money.js';

/**
 * The coach's later feeds: reviews, disputes, buyer requests, late shipments,
 * offers, loyalty, affiliates, followers, held money, verification, price
 * bands, the channel's reach, what collectors talk about, restocks, the week
 * and the month.
 *
 * Read-only, and each feed on its own: one that cannot be read leaves its
 * field out and the coach carries on with the rest. Everything is the shop's
 * own, except the price bands and talk words, which are counted from public
 * listings and posts and never name another shop or person.
 */

const DAY_MS = 86_400_000;
/** A review of this many stars or fewer needs a reply. */
const LOW_REVIEW = 3;
/** Price more than this times the upper band of similar items is "costs more". */
const PRICEY = 1.3;
/** Fewest similar items, from at least two shops, before a band means anything. */
const MIN_COMPARABLES = 3;
/** Sold out after at least this many sales in 30 days: worth ordering again. */
const RESTOCK_SOLD = 3;

export interface FeedInput {
  repository: Repository;
  owner: User;
  storeId: string;
  seesOrders: boolean;
  seesMoney: boolean;
  /** May speak as the shop, so may read its chats. */
  seesMessages?: boolean;
  now: Date;
  /** The shop's listings, archived ones left out. */
  all: Listing[];
  /** Live, public and not expired. */
  onSale: Listing[];
  drafts: ListingDraft[];
  posts: Post[];
  /** Full orders, when this person may see the order book; otherwise none. */
  orders: Order[];
  /** Placed, not cancelled, accepted: what counts as a sale. */
  sold: Pick<Order, 'id' | 'listingId' | 'quantity' | 'unitPriceMinor' | 'offerDiscountMinor' | 'loyaltyOffMinor' | 'createdAt' | 'placedAt'>[];
  item: (listing: Listing) => CoachItem;
  slow: CoachItem[];
}

type Feeds = Partial<Pick<CoachSignals,
  'reviews' | 'disputes' | 'wants' | 'lots' | 'offers' | 'loyalty' | 'affiliates' | 'followers' | 'payouts'
  | 'verification' | 'market' | 'posts' | 'trends' | 'restock' | 'photos' | 'quick' | 'week' | 'month'
  | 'repeatBuyers' | 'shipping' | 'margins' | 'questions' | 'messages' | 'sources' | 'searches' | 'overdue' | 'filling' | 'waitlist' | 'fees'
  | 'prime' | 'saved' | 'askedBack' | 'quietBuyers' | 'shortTitles'>>;

/** Words too common to match anything on. */
const STOP = new Set([
  'the', 'and', 'for', 'with', 'new', 'set', 'pack', 'box', 'boxed', 'from', 'this', 'that', 'item', 'items', 'sale',
  'only', 'any', 'one', 'two', 'all', 'are', 'you', 'your', 'have', 'has', 'want', 'wanted', 'looking', 'need',
  'buy', 'sell', 'selling', 'price', 'figure', 'figures', 'edition', 'version', 'original', 'india', 'free', 'shipping',
  'just', 'got', 'like', 'will', 'can', 'not', 'but', 'out', 'now', 'what', 'who', 'how', 'its', 'our', 'more',
]);

/** A title's meaningful words: lower case, three letters or more, no stop words. */
export function words(text: string): string[] {
  return [...new Set(text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP.has(word) && !/^\d+$/.test(word)))];
}

/** How much two titles share: the share of the shorter one's words found in the other. */
function overlap(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const set = new Set(b);
  const shared = a.filter((word) => set.has(word)).length;
  return shared / Math.min(a.length, b.length);
}

const isDelivered = (order: Pick<Order, 'status' | 'checkpoints'>) => order.status === 'delivered' || Boolean(order.checkpoints?.delivered);
const isDead = (order: Pick<Order, 'status'>) => order.status === 'rejected' || order.status === 'cancelled' || order.status === 'cancelled_reversed';

/** Reads one feed; a failure is that feed missing, never the coach. */
async function safely<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch {
    return undefined;
  }
}

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[index]!;
}

export async function coachFeeds(input: FeedInput): Promise<Feeds> {
  const { repository, owner, storeId, seesOrders, seesMoney, now, all, onSale, drafts, posts, orders, sold, item } = input;
  const nowMs = now.getTime();
  const iso = (ms: number) => new Date(ms).toISOString();
  const weekAgo = iso(nowMs - 7 * DAY_MS);
  const twoWeeksAgo = iso(nowMs - 14 * DAY_MS);
  const monthAgo = iso(nowMs - 30 * DAY_MS);
  const today = dayKey(now);
  const out: Feeds = {};

  // Names for the people orders and disputes are about, read once.
  const buyerIds = [...new Set(orders.map((order) => order.buyerId))].slice(0, 400);
  const people = new Map<string, User>();
  if (buyerIds.length > 0) {
    for (const user of (await safely(() => repository.listUsersByIds(buyerIds))) ?? []) people.set(user.id, user);
  }
  const nameOf = (id: string) => people.get(id)?.displayName || 'A buyer';
  const handleOf = (id: string) => people.get(id)?.username ?? null;
  const orderById = new Map(orders.map((order) => [order.id, order]));

  const [reviews, disputes, wants, lots, cards, follows, recent] = await Promise.all([
    seesOrders ? safely(() => repository.listReviewsAbout(storeId)) : undefined,
    seesOrders ? safely(() => repository.listDisputesForParty(storeId)) : undefined,
    safely(() => repository.listOpenWants({ limit: 300 })),
    seesOrders ? safely(() => repository.listLots({ sellerId: storeId, limit: 200 })) : undefined,
    seesOrders ? safely(() => loadCards(repository, storeId)) : undefined,
    safely(() => repository.listFollowsOf(storeId)),
    safely(() => repository.listRecentPosts(300)),
  ]);

  /* Reviews: who to ask, and what to answer. */
  if (seesOrders && reviews) {
    const fromBuyers = reviews.filter((review) => review.direction === 'buyer_to_seller');
    const reviewed = new Set(fromBuyers.map((review) => review.orderId));
    const toAsk = orders
      .filter((order) => isDelivered(order) && (order.completedAt ?? order.updatedAt) >= monthAgo && !reviewed.has(order.id))
      .slice(0, 20)
      .map((order) => ({ orderId: order.id, buyerName: nameOf(order.buyerId), buyerHandle: handleOf(order.buyerId), item: order.itemName }));
    const low = fromBuyers
      .filter((review) => review.rating <= LOW_REVIEW && review.createdAt >= monthAgo)
      .slice(0, 5)
      .map((review) => ({
        orderId: review.orderId, rating: review.rating, at: review.createdAt,
        item: review.item?.name ?? orderById.get(review.orderId)?.itemName ?? 'an item',
        buyerName: nameOf(review.authorId), buyerHandle: handleOf(review.authorId),
      }));
    const average = fromBuyers.length > 0 ? fromBuyers.reduce((sum, review) => sum + review.rating, 0) / fromBuyers.length : null;
    out.reviews = { toAsk, low, average, count: fromBuyers.length } satisfies CoachReviews;
  }

  /* Disputes waiting on the shop. */
  if (seesOrders && disputes) {
    const open: CoachDispute[] = disputes
      .filter((dispute) => dispute.againstUserId === storeId && (dispute.status === 'awaiting_response'
        || (dispute.status === 'in_discussion' && dispute.messages.at(-1)?.authorId !== storeId)))
      .sort((a, b) => (a.respondByAt ?? '9').localeCompare(b.respondByAt ?? '9'))
      .slice(0, 5)
      .map((dispute) => ({
        id: dispute.id, orderId: dispute.orderId, respondByAt: dispute.respondByAt, reason: dispute.reason,
        item: orderById.get(dispute.orderId)?.itemName ?? dispute.subject ?? 'an order',
        buyerName: nameOf(dispute.raisedBy), buyerHandle: handleOf(dispute.raisedBy),
      }));
    out.disputes = { open };
  }

  /* Buyer requests the shop could fill: a draft first, then a live item, then the category. */
  if (wants) {
    const categories = new Set([...onSale.map((listing) => listing.category), ...drafts.map((draft) => draft.category ?? '')].filter(Boolean));
    const draftWords = drafts.map((draft) => ({ draft, words: words(draft.title) }));
    const liveWords = onSale.map((listing) => ({ listing, words: words(listing.title) }));
    const ranked: (CoachWant & { score: number })[] = [];
    for (const want of wants) {
      if (want.buyerId === storeId || want.status !== 'open' || Date.parse(want.expiresAt) < nowMs) continue;
      const wanted = words(want.title);
      const draft = draftWords.find((entry) => overlap(wanted, entry.words) >= 0.6 && entry.words.length > 0);
      const live = draft ? undefined : liveWords.find((entry) => overlap(wanted, entry.words) >= 0.6);
      const kind = draft ? 'draft' : live ? 'listing' : categories.has(want.category) ? 'category' : null;
      if (!kind) continue;
      const seekers = 1 + (want.seekerCount ?? 0);
      ranked.push({
        id: want.id, buyerId: want.buyerId, title: want.title, seekers, budgetMinor: want.budgetMinor, currency: want.currency,
        match: draft ? { kind: 'draft', id: draft.draft.id, title: draft.draft.title }
          : live ? { kind: 'listing', id: live.listing.id, title: live.listing.title }
          : { kind: 'category', id: null, title: null },
        score: (kind === 'draft' ? 300 : kind === 'listing' ? 200 : 100) + seekers,
      });
    }
    out.wants = ranked.sort((a, b) => b.score - a.score).slice(0, 5).map(({ score: _score, ...want }) => want);
  }

  /* Shipments past the day they were due to leave. */
  if (seesOrders && lots) {
    const waitingStages = new Set<string>(LOT_STAGES.slice(0, 2));
    const late: CoachLateLot[] = [];
    for (const lot of lots) {
      if (!lot.estimatedDispatchAt || lot.status === 'cancelled' || lot.status === 'closed' || lot.status === 'draft') continue;
      if (!waitingStages.has(lot.stage)) continue;
      const daysLate = Math.floor((nowMs - Date.parse(lot.estimatedDispatchAt)) / DAY_MS);
      if (daysLate < 1) continue;
      const inLot = orders.filter((order) => order.lotId === lot.id && !isDead(order));
      if (inLot.length === 0) continue;
      const buyers = [...new Set(inLot.map((order) => order.buyerId))];
      late.push({
        id: lot.id, name: lot.name, daysLate, buyers: buyers.length,
        people: buyers.slice(0, 30).map((id) => ({ name: nameOf(id), handle: handleOf(id) })),
      });
    }
    out.lots = { late: late.sort((a, b) => b.buyers - a.buyers).slice(0, 5) };
  }

  /* Offers running out today, and private deals nobody took up. */
  {
    const dayEnd = nowMs + DAY_MS;
    const endingToday = onSale
      .filter((listing) => (listing.offers ?? []).some((offer) => offer.until && Date.parse(offer.until) > nowMs && Date.parse(offer.until) <= dayEnd))
      .slice(0, 10).map((listing) => ({ id: listing.id, title: listing.title }));
    const dealsWaiting = all.filter((listing) => listing.privateFor && listing.status === 'active' && !isExpired(listing, now)
      && listing.createdAt <= iso(nowMs - 2 * DAY_MS)).length;
    out.offers = { endingToday, dealsWaiting };
  }

  /* Buyers one stamp from a reward. */
  if (seesOrders && cards) {
    const live = cards.filter((card) => card.active);
    const nearReward: NonNullable<CoachSignals['loyalty']>['nearReward'] = [];
    if (live.length > 0) {
      const byBuyer = new Map<string, Order[]>();
      for (const order of orders) byBuyer.set(order.buyerId, [...(byBuyer.get(order.buyerId) ?? []), order]);
      for (const [buyerId, theirs] of byBuyer) {
        for (const card of live) {
          const { total } = replayCard(card, theirs);
          const stamps = total % STAMPS;
          const next = nextReward(card, stamps);
          if (next && next.stamp === stamps + 1) {
            nearReward.push({
              buyerName: nameOf(buyerId), buyerHandle: handleOf(buyerId), cardName: card.name,
              reward: rewardWords(next.reward, rupees),
            });
            break;
          }
        }
        if (nearReward.length >= 10) break;
      }
    }
    out.loyalty = { cards: live.length, nearReward };
  }

  /* Who brings sales through their links. */
  if (seesOrders) {
    const recentAffiliate = orders.filter((order) => order.affiliate && !isDead(order) && order.createdAt >= monthAgo);
    const byReferrer = new Map<string, { name: string; orders30: number }>();
    for (const order of recentAffiliate) {
      const entry = byReferrer.get(order.affiliate!.referrerId) ?? { name: order.affiliate!.referrerName, orders30: 0 };
      entry.orders30 += 1;
      byReferrer.set(order.affiliate!.referrerId, entry);
    }
    const top = [...byReferrer.values()].sort((a, b) => b.orders30 - a.orders30)[0] ?? null;
    out.affiliates = { orders30: recentAffiliate.length, top };
  }

  /* Followers: new this week, and how many ever bought. */
  if (follows) {
    const boughtFrom = new Set(orders.filter((order) => !isDead(order)).map((order) => order.buyerId));
    out.followers = {
      gained7: follows.filter((follow) => follow.createdAt >= weekAgo).length,
      buyers: follows.filter((follow) => boughtFrom.has(follow.followerId)).length,
    };
  }

  /* Money held under Buyer Protection. */
  if (seesMoney && orders.length > 0) {
    const held = orders.filter((order) => order.hold?.state === 'held');
    out.payouts = {
      heldMinor: held.reduce((sum, order) => sum + (order.hold.amountMinor ?? 0), 0),
      nextReleaseAt: held.map((order) => order.hold.autoReleaseAt).filter((at): at is string => Boolean(at)).sort()[0] ?? null,
      releasedMinor30: orders.filter((order) => order.hold?.state === 'released' && (order.hold.releasedAt ?? '') >= monthAgo)
        .reduce((sum, order) => sum + (order.hold.amountMinor ?? 0), 0),
    };
  }

  /* The shop's own verification. */
  {
    const checks = verifiedChecks(owner);
    const missing = [checks.email ? null : 'email', checks.phone ? null : 'WhatsApp number', checks.aadhaar ? null : 'Aadhaar']
      .filter((entry): entry is string => Boolean(entry));
    out.verification = { verified: fullyVerified(owner), missing };
  }

  /* Price bands from public listings in the shop's categories. Bands only: no shop is named. */
  {
    const categories = [...new Set(onSale.map((listing) => listing.category))].slice(0, 6);
    const market = categories.length > 0
      ? await safely(() => repository.listListings({ categories, limit: 1_500 }))
      : undefined;
    if (market) {
      const others = market.filter((listing) => listing.sellerId !== storeId && listing.status === 'active' && !listing.privateFor
        && !listing.unlisted && listing.currency === 'INR')
        .map((listing) => ({ listing, words: words(listing.title) }));
      const pricey: NonNullable<CoachSignals['market']> = [];
      for (const listing of onSale) {
        const mine = words(listing.title);
        if (mine.length < 2) continue;
        const similar = others.filter((entry) => entry.listing.category === listing.category && overlap(mine, entry.words) >= 0.6
          && entry.words.filter((word) => mine.includes(word)).length >= 2);
        if (similar.length < MIN_COMPARABLES || new Set(similar.map((entry) => entry.listing.sellerId)).size < 2) continue;
        const prices = similar.map((entry) => entry.listing.priceMinor).sort((a, b) => a - b);
        const lowMinor = percentile(prices, 0.25);
        const highMinor = percentile(prices, 0.75);
        if (listing.priceMinor > highMinor * PRICEY) pricey.push({ item: item(listing), lowMinor, highMinor, count: similar.length });
      }
      out.market = pricey.sort((a, b) => b.item.priceMinor / b.highMinor - a.item.priceMinor / a.highMinor).slice(0, 3);
    }
  }

  /* The channel's last post against its usual reach. */
  {
    const own = posts.filter((post) => post.authorId === storeId && typeof post.views === 'number')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const [last, ...before] = own;
    const earlier = before.slice(0, 10);
    if (last && earlier.length >= 3) {
      const averageViews = Math.round(earlier.reduce((sum, post) => sum + (post.views ?? 0), 0) / earlier.length);
      const hour = new Date(Date.parse(last.createdAt) + 330 * 60_000).getUTCHours();
      out.posts = { lastViews: last.views ?? 0, averageViews, lastAt: last.createdAt, lastHour: hour };
    } else out.posts = null;
  }

  /* What collectors are posting about this week, where the shop has matching items. */
  if (recent) {
    const week = recent.filter((post) => post.createdAt >= weekAgo && post.authorId !== storeId);
    const tally = new Map<string, { posts: number; authors: Set<string> }>();
    for (const post of week) {
      for (const word of words(post.body ?? '')) {
        const entry = tally.get(word) ?? { posts: 0, authors: new Set<string>() };
        entry.posts += 1;
        entry.authors.add(post.authorId);
        tally.set(word, entry);
      }
    }
    const shelfWords = onSale.map((listing) => new Set([...words(listing.title), ...listing.tags.map((tag) => tag.toLowerCase())]));
    out.trends = [...tally.entries()]
      .filter(([, entry]) => entry.posts >= 3 && entry.authors.size >= 2)
      .map(([word, entry]) => ({ word, posts: entry.posts, yourItems: shelfWords.filter((set) => set.has(word)).length }))
      .filter((entry) => entry.yourItems > 0)
      .sort((a, b) => b.posts - a.posts)
      .slice(0, 3);
  }

  /* Sold out after selling fast. */
  out.restock = all.filter((listing) => listing.status === 'sold_out' && !listing.unlisted)
    .map(item).filter((entry) => entry.sold30 >= RESTOCK_SOLD)
    .sort((a, b) => b.sold30 - a.sold30).slice(0, 3);

  /* Lead photos for the browser's light and sharpness check. */
  out.photos = onSale
    .map((listing) => ({ id: listing.id, title: listing.title, photo: listing.photos[0]?.thumbUrl ?? listing.photos[0]?.url ?? '' }))
    .filter((entry) => entry.photo).slice(0, 24);

  /* Saved by several, bought by nobody: a price drop tells every one of them. */
  const byId = new Map(all.map((listing) => [listing.id, listing]));
  // A photo sold piece by piece costs what all of it costs, which says nothing about the price of one piece.
  const costOf = (listing: Listing) => ((listing.costSheet?.steps.length ?? 0) > 0 && !hasPieces(listing) ? sheetTotal(listing.costSheet) : 0);
  // Left alone: a price that just came down (its savers have been told), a deal
  // made for one buyer, and a pre-order people already booked at this price.
  const mayDrop = (listing: Listing) => !cutLately(listing, nowMs) && !listing.privateFor && !(listing.preOrder && listing.preOrder.filledCount > 0);
  const saved = onSale.filter((listing) => mayDrop(listing)
    // Somebody who may not see costs is not told to go below them, nor why not.
    && (seesMoney || suggestedCut(listing.priceMinor, costOf(listing)) === suggestedCut(listing.priceMinor)))
    .map(item).filter((entry) => entry.saves >= SAVED_BY && entry.sold30 === 0 && entry.ageDays >= SAVED_AGE_DAYS)
    .sort((a, b) => b.saves - a.saves || b.views30 - a.views30).slice(0, 5);
  out.saved = saved;

  /* Sold out, with buyers waiting to be told it is back. */
  out.askedBack = all.filter((listing) => listing.status === 'sold_out' && !listing.unlisted && !listing.privateFor && !isExpired(listing, now)
    && (listing.restockWatch?.length ?? 0) > 0)
    .map((listing) => ({ item: item(listing), people: listing.restockWatch!.length }))
    .sort((a, b) => b.people - a.people).slice(0, 3);

  /* Titles of one or two words: nothing for a search to find. */
  out.shortTitles = onSale.filter((listing) => !listing.privateFor && listing.title.trim().split(/\s+/).length < SEARCHABLE_WORDS)
    .map(item).sort((a, b) => a.views30 - b.views30).slice(0, 3);

  /* What one tap can fix, with what it will change. */
  out.quick = {
    expired: all.filter((listing) => !listing.unlisted && listing.status !== 'draft' && !listing.privateFor && isExpired(listing, now))
      .slice(0, 30).map((listing) => ({ id: listing.id, title: listing.title, priceMinor: listing.priceMinor })),
    slow: [...saved, ...input.slow.filter((entry) => !saved.some((first) => first.id === entry.id))]
      // Sold piece by piece, the price is the pieces': one tap cannot move it.
      .filter((entry) => { const listing = byId.get(entry.id); return Boolean(listing) && mayDrop(listing!) && !hasPieces(listing!); })
      .slice(0, 20).map((entry) => {
        const costMinor = seesMoney ? costOf(byId.get(entry.id)!) : 0;
        return { id: entry.id, title: entry.title, priceMinor: entry.priceMinor, saves: entry.saves, ...(costMinor > 0 ? { costMinor } : {}) };
      }),
    unpaid: seesOrders ? orders.filter((order) => !isDead(order) && !isDelivered(order)
      && (order.paymentStatus === 'unpaid' || order.paymentStatus === 'partially_paid') && order.placedAt)
      .slice(0, 30).map((order) => ({ orderId: order.id, buyerName: nameOf(order.buyerId), item: order.itemName })) : [],
  } satisfies CoachQuick;

  /* This week against last week. */
  {
    const value = (order: FeedInput['sold'][number]) => soldForMinor(order);
    const at = (order: FeedInput['sold'][number]) => order.placedAt ?? order.createdAt;
    const thisWeek = sold.filter((order) => at(order) >= weekAgo);
    const lastWeek = sold.filter((order) => at(order) >= twoWeeksAgo && at(order) < weekAgo);
    const views = (from: number, to: number) => all.reduce((sum, listing) =>
      sum + viewsBetween(listing.viewLog, dayKey(from), dayKey(to)), 0);
    out.week = {
      views: views(nowMs - 6 * DAY_MS, nowMs),
      viewsPrev: views(nowMs - 13 * DAY_MS, nowMs - 7 * DAY_MS),
      orders: thisWeek.length,
      ordersPrev: lastWeek.length,
      salesMinor: seesMoney ? thisWeek.reduce((sum, order) => sum + value(order), 0) : 0,
      salesPrevMinor: seesMoney ? lastWeek.reduce((sum, order) => sum + value(order), 0) : 0,
      newFollowers: out.followers?.gained7 ?? 0,
    } satisfies CoachWeek;

    /* This calendar month, in India. */
    if (seesMoney) {
      const monthKey = today.slice(0, 7);
      const [year, month] = monthKey.split('-').map(Number) as [number, number];
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      out.month = {
        salesMinor: sold.filter((order) => dayKey(at(order)).startsWith(monthKey)).reduce((sum, order) => sum + value(order), 0),
        dayOfMonth: Number(today.slice(8, 10)),
        daysInMonth,
      };
    } else out.month = null;
  }

  Object.assign(out, await moreFeeds(input, { nameOf, handleOf }));
  return out;
}

/** Saves before "people saved it" is worth a tip: more than one person waiting. */
const SAVED_BY = 2;
/** On sale at least this long first: savers may still be making up their minds. */
const SAVED_AGE_DAYS = 3;
/** After a price drop, this long before another is suggested. */
const CUT_REST_DAYS = 14;
/** A title of fewer words than this is hard to find in search. */
const SEARCHABLE_WORDS = 3;
/** A buyer is quiet once their last order is this old, and history once it is older than the second. */
const QUIET_FROM_DAYS = 45;
const QUIET_UNTIL_DAYS = 180;

/** Whether the last change to its price was a drop, and a recent one. */
function cutLately(listing: Listing, nowMs: number): boolean {
  const [before, last] = (listing.priceHistory ?? []).slice(-2);
  return Boolean(before && last) && last!.priceMinor < before!.priceMinor && nowMs - Date.parse(last!.at) < CUT_REST_DAYS * DAY_MS;
}

/** A pre-order at least this full, and not yet full, is "close". */
const FILLING_FROM = 0.6;
/** A search counts once it was made this often in 30 days, mostly finding nothing. */
const SEARCHED_OFTEN = 5;
const MOSTLY_EMPTY = 0.5;
/** Profit under this share of the price is thin. */
const THIN_MARGIN = 0.1;
/** Live items whose questions are read, at most: each is one read. */
const QUESTION_ITEMS = 40;

/** The later group: repeat buyers, shipping, margins, questions, view sources, searches, overdue orders, pre-orders, fees, Prime. */
async function moreFeeds(input: FeedInput, people: { nameOf: (id: string) => string; handleOf: (id: string) => string | null }): Promise<Feeds> {
  const { repository, owner, storeId, seesOrders, seesMoney, now, all, onSale, orders, item } = input;
  const nowMs = now.getTime();
  const monthAgo = new Date(nowMs - 30 * DAY_MS).toISOString();
  const out: Feeds = {};
  const live = orders.filter((order) => !isDead(order) && order.placedAt);

  /* Buyers who came back three times or more. */
  if (seesOrders) {
    const byBuyer = new Map<string, { orders: number; lastAt: string }>();
    for (const order of live) {
      const entry = byBuyer.get(order.buyerId) ?? { orders: 0, lastAt: '' };
      entry.orders += 1;
      if ((order.placedAt ?? '') > entry.lastAt) entry.lastAt = order.placedAt ?? '';
      byBuyer.set(order.buyerId, entry);
    }
    out.repeatBuyers = [...byBuyer.entries()].filter(([, entry]) => entry.orders >= 3)
      .sort((a, b) => b[1].orders - a[1].orders).slice(0, 10)
      .map(([id, entry]) => ({ name: people.nameOf(id), handle: people.handleOf(id), orders: entry.orders, lastAt: entry.lastAt }));
  } else out.repeatBuyers = null;

  /* Buyers who got their order and have not been back. */
  if (seesOrders) {
    const latest = new Map<string, Order>();
    for (const order of live) {
      const held = latest.get(order.buyerId);
      if (!held || order.placedAt! > held.placedAt!) latest.set(order.buyerId, order);
    }
    const from = new Date(nowMs - QUIET_UNTIL_DAYS * DAY_MS).toISOString();
    const until = new Date(nowMs - QUIET_FROM_DAYS * DAY_MS).toISOString();
    out.quietBuyers = [...latest.values()].filter((order) => isDelivered(order) && order.placedAt! >= from && order.placedAt! <= until)
      .sort((a, b) => b.placedAt!.localeCompare(a.placedAt!)).slice(0, 20)
      .map((order) => ({ name: people.nameOf(order.buyerId), handle: people.handleOf(order.buyerId), item: order.itemName, lastAt: order.placedAt! }));
  } else out.quietBuyers = null;

  /* Orders past the day they were promised by. */
  if (seesOrders) {
    out.overdue = live.filter((order) => punctuality(order, now) === 'overdue').slice(0, 20).map((order) => ({
      orderId: order.id, item: order.itemName, buyerName: people.nameOf(order.buyerId), buyerHandle: people.handleOf(order.buyerId),
      daysLate: Math.max(1, Math.floor((nowMs - Date.parse(dueBy(order)!)) / DAY_MS)),
    }));
  } else out.overdue = null;

  /* Free shipping, and what it cost by the items' own cost sheets. */
  if (seesMoney && seesOrders) {
    const byId = new Map(all.map((listing) => [listing.id, listing]));
    const recentOrders = live.filter((order) => (order.placedAt ?? '') >= monthAgo);
    const free = recentOrders.filter((order) => byId.get(order.listingId)?.shippingMinor === 0);
    let cost = 0;
    let known = false;
    for (const order of free) {
      const steps = byId.get(order.listingId)?.costSheet?.steps ?? [];
      const ship = steps.filter((step) => /ship|courier|deliver|post/i.test(step.label)).reduce((sum, step) => sum + step.amountMinor, 0);
      if (ship > 0) { known = true; cost += ship * order.quantity; }
    }
    const total = recentOrders.reduce((sum, order) => sum + soldForMinor(order), 0);
    out.shipping = {
      freeOrders30: free.length,
      costMinor30: known ? cost : null,
      averageOrderMinor: recentOrders.length > 0 ? Math.round(total / recentOrders.length) : 0,
    };
  } else out.shipping = null;

  /* Live items that make little after their own costs. */
  if (seesMoney) {
    out.margins = onSale.filter((listing) => (listing.costSheet?.steps.length ?? 0) > 0)
      .map((listing) => {
        const costMinor = sheetTotal(listing.costSheet);
        // Sold piece by piece, the sheet is for the whole photo: so is the price it is set against.
        const sellsMinor = hasPieces(listing) ? listing.pieces!.reduce((sum, piece) => sum + piece.priceMinor, 0) : listing.priceMinor;
        return { item: item(listing), costMinor, sellsMinor, profitMinor: sellsMinor - costMinor };
      })
      .filter((entry) => entry.costMinor > 0 && entry.profitMinor < entry.sellsMinor * THIN_MARGIN)
      .sort((a, b) => a.profitMinor - b.profitMinor).slice(0, 5);
  } else out.margins = null;

  /* Buyers' questions on live items, and how fast the shop answers. */
  {
    const team = new Set([storeId, ...(owner.sellerProfile?.managers ?? []).map((entry) => entry.userId)]);
    const moderated = await moderation(repository);
    const threads = await mapLimit(onSale.slice(0, QUESTION_ITEMS), 6, async (listing) =>
      ({ listing, comments: ((await safely(() => repository.listComments(listing.id))) ?? []).filter((comment) => !moderated.isRemoved('comment', comment.id)) }));
    const open: CoachQuestion[] = [];
    const waits: number[] = [];
    for (const { listing, comments } of threads) {
      for (const question of comments.filter((comment) => !comment.replyToId && !team.has(comment.authorId))) {
        const answer = comments.find((comment) => comment.replyToId === question.id && team.has(comment.authorId));
        if (answer) waits.push((Date.parse(answer.createdAt) - Date.parse(question.createdAt)) / 3_600_000);
        else if (question.createdAt >= monthAgo) {
          open.push({ listingId: listing.id, title: listing.title, author: question.authorName, body: clip(question.body, 140), at: question.createdAt });
        }
      }
    }
    waits.sort((a, b) => a - b);
    out.questions = {
      open: open.sort((a, b) => a.at.localeCompare(b.at)).slice(0, 10),
      replyHours: waits.length >= 3 ? Math.max(0, waits[Math.floor(waits.length / 2)]!) : null,
    };
  }

  /* Chats to the shop that nobody from the shop has answered yet. */
  out.messages = input.seesMessages ? await waitingChats(input) : null;

  /* Where the views came from in the last 30 days. */
  {
    const from = dayKey(nowMs - 29 * DAY_MS);
    const to = dayKey(now);
    const totals = new Map<string, number>();
    for (const listing of all) {
      for (const [source, count] of Object.entries(viewsBySource(listing.viewLog, from, to))) {
        totals.set(source, (totals.get(source) ?? 0) + (count ?? 0));
      }
    }
    const sum = [...totals.values()].reduce((a, b) => a + b, 0);
    out.sources = sum === 0 ? [] : [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([source, views]) => ({
      source, views, share: Math.round((views / sum) * 100),
      label: isViewSource(source) ? VIEW_SOURCE_LABELS[source] : 'Other',
    }));
  }

  /* Searches about what the shop sells that mostly found nothing. */
  {
    const terms = await safely(() => readSearches(repository, 30, now));
    if (terms) {
      const about = shopWords(onSale.map((listing) => ({ title: listing.title, tags: listing.tags, category: listing.category })));
      // A term the shop already answers - every one of its words is on one item - is not a gap.
      const answered = (term: string) => onSale.some((listing) => {
        const text = `${listing.title} ${listing.tags.join(' ')}`.toLowerCase();
        return term.split(' ').every((word) => text.includes(word));
      });
      out.searches = Object.entries(terms)
        .filter(([term, entry]) => entry.n >= SEARCHED_OFTEN && entry.empty / entry.n >= MOSTLY_EMPTY && termMatches(term, about) && !answered(term))
        .sort((a, b) => b[1].n - a[1].n).slice(0, 3)
        .map(([term, entry]) => ({ term, count: entry.n, emptyShare: Math.round((entry.empty / entry.n) * 100) }));
    }
  }

  /* Pre-orders a few people from filling. */
  out.filling = onSale.filter((listing) => listing.preOrder && listing.preOrder.fillThreshold > 0)
    .map((listing) => {
      const pre = listing.preOrder!;
      const have = pre.filledCount;
      return { item: item(listing), left: pre.fillThreshold - have, share: have / pre.fillThreshold };
    })
    .filter((entry) => entry.left > 0 && entry.share >= FILLING_FROM)
    .sort((a, b) => a.left - b.left).slice(0, 3)
    .map(({ item: entry, left }) => ({ item: entry, left }));

  /* Waitlist requests waiting for the seller. */
  {
    const groups = await safely(() => shopWaitlist(repository, all));
    if (groups) {
      out.waitlist = groups.filter((group) => group.waiting.length > 0).slice(0, 5).map((group) => {
        const listing = all.find((entry) => entry.id === group.listingId)!;
        return { item: item(listing), waiting: group.waiting.length, decideBy: group.decideBy };
      });
    }
  }

  /* Platform fees, for those who may see the money. */
  if (seesMoney) {
    const statement = await safely(() => statementFor(repository, owner, nowMs));
    out.fees = statement ? { owedMinor: statement.owedMinor, overdueMinor: statement.overdueMinor, nextDueAt: statement.nextDueAt, locked: statement.locked } : null;
  } else out.fees = null;

  /* The coach's own window. */
  {
    const prime = await safely(() => primeFor(repository, owner, nowMs));
    out.prime = prime ? { via: prime.via, daysLeft: prime.daysLeft, followers: prime.followers, next: prime.next } : null;
  }

  return out;
}

/** Chats older than this are history, not something to reply to now. */
const CHAT_DAYS = 30;
const CHATS_SHOWN = 10;

/**
 * The shop's conversations where the other person spoke last: they are
 * waiting for the shop. Only the shop's own handle - an owner's personal
 * chats are not shop work - and never a blocked or muted conversation, or
 * one with the shop's own people. Also how fast the shop usually replies.
 */
async function waitingChats(input: FeedInput): Promise<CoachSignals['messages']> {
  const { repository, owner, storeId, now } = input;
  const voice = shopVoice(owner);
  const handle = voice?.handle;
  if (!voice || !handle) return { waiting: [], total: 0, replyHours: null };
  const messages = await safely(async () => (await repository.listMessagesForHandles([handle], 500)).filter((message) => involves(message, [voice])));
  if (!messages) return undefined;
  const team = new Set([storeId, ...(owner.sellerProfile?.managers ?? []).map((entry) => entry.userId)]);
  const blocked = new Set(owner.messageBlocks ?? []);
  const muted = new Set(owner.mutedThreads ?? []);
  const since = new Date(now.getTime() - CHAT_DAYS * DAY_MS).toISOString();

  const threads = new Map<string, typeof messages>();
  for (const message of messages) {
    const list = threads.get(message.threadId);
    if (list) list.push(message); else threads.set(message.threadId, [message]);
  }
  const waiting: CoachChat[] = [];
  const waits: number[] = [];
  for (const [threadId, list] of threads) {
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const fromShop = (message: (typeof list)[number]) => message.from.handle === handle;
    // How long each reply took: the first of their run of messages to the shop's next one.
    let asked: string | null = null;
    for (const message of list) {
      if (fromShop(message)) {
        if (asked) waits.push((Date.parse(message.createdAt) - Date.parse(asked)) / 3_600_000);
        asked = null;
      } else if (!asked) asked = message.createdAt;
    }
    const last = list[list.length - 1]!;
    if (fromShop(last) || last.to.handle !== handle) continue;
    const them = last.from;
    if (team.has(them.userId) || blocked.has(them.userId) || muted.has(threadId) || last.createdAt < since) continue;
    let start = list.length - 1;
    while (start > 0 && !fromShop(list[start - 1]!)) start -= 1;
    const run = list.slice(start);
    const text = last.body.trim() || (last.photos?.length ? 'Sent a photo' : last.deal ? 'Sent a deal' : last.item ? `About ${last.item.title}` : '');
    waiting.push({
      handle: them.handle, name: them.displayName, last: clip(text, 140),
      since: run[0]!.createdAt, count: run.length, unread: run.some((message) => !message.readAt),
    });
  }
  waits.sort((a, b) => a - b);
  waiting.sort((a, b) => a.since.localeCompare(b.since));
  return {
    waiting: waiting.slice(0, CHATS_SHOWN),
    total: waiting.length,
    replyHours: waits.length >= 3 ? Math.max(0, waits[Math.floor(waits.length / 2)]!) : null,
  };
}
