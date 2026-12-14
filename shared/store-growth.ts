import type { StoreGrowthState } from './models.js';
import { BUMPS_FOR, TASK_XP, TIER_XP, dayKey, levelFor, monthKey, weekKey } from './quest.js';
import type { StoreFacts } from './storefront.js';
import { PRIME_DAYS, PRIME_FOREVER, PRIME_STEP } from './prime.js';

/**
 * A shop's quests, as rules - and the only way a shop earns XP.
 *
 * A buyer plays for cards; a shop plays for buyers. So the weekly and monthly
 * quests also pay in the one thing a shop actually wants more of - reach. Each
 * pays bump points, and every Bump on one of the shop's items spends one to put
 * it back at the top of the feed. (Stored as `spotlights`, their old name.)
 *
 * Every quest belongs to one area. Four are what a shop is graded on - its
 * reviews, how popular it is, what it sells, and how it markets itself - and
 * those pay full XP. Keeping the shop stocked and tidy matters too, but it is
 * what any shop does anyway, so upkeep quests pay a token amount and no
 * bump points. Like the buyers' game, nothing is counted from a number somebody
 * wrote - only from rows the server recorded.
 */

/** `starter` is Getting started: one-time steps that set a new shop up. */
export type GrowthKind = 'daily' | 'weekly' | 'monthly' | 'milestone' | 'starter';
type Periodic = Exclude<GrowthKind, 'milestone' | 'starter'>;

export type GrowthArea = 'reviews' | 'popularity' | 'sales' | 'marketing' | 'upkeep';
export const GROWTH_AREAS: readonly GrowthArea[] = ['reviews', 'popularity', 'sales', 'marketing', 'upkeep'];
export const AREA_LABELS: Record<GrowthArea, string> = {
  reviews: 'Reviews', popularity: 'Popularity', sales: 'Sales', marketing: 'Marketing', upkeep: 'Upkeep',
};
/** What an upkeep quest pays, as a share of what the same quest pays in a focus area. */
export const UPKEEP_SHARE = 0.25;

const isFocus = (area: GrowthArea) => area !== 'upkeep';

type Stamp = { at: string };

export interface GrowthFacts {
  /** Times somebody on the shop sent the shop or an item out of the app. */
  shares: Stamp[];
  /** Visitors who arrived through a shared link to the shop or its items. */
  opens: Stamp[];
  /** Posts in the shop's channel. */
  posts: Stamp[];
  /** Placed orders that came through somebody's link. */
  affiliateSales: Stamp[];
  /** Placed orders, not called off. */
  sales: Stamp[];
  /** Orders that went all the way to delivered. */
  delivered: Stamp[];
  /** Four- and five-star reviews from buyers who ordered. */
  goodReviews: Stamp[];
  /** Hearts other people put on the shop's items. */
  hearts: Stamp[];
  /** People who follow the shop now, stamped when they followed. */
  follows: Stamp[];
  /** Items put up for sale. */
  listed: Stamp[];
  /** Pre-orders opened. */
  preOrdersRun: Stamp[];
  /** Live items paying a commission to whoever shares them. */
  affiliateItems: number;
  /** The fullest live pre-order, 0-1. */
  bestFill: number;
  /** How the shop stands overall, for the milestone ladders. */
  totals: StoreFacts;
  /** Competitions and guess-the-price games the shop posted. */
  games?: Stamp[];
  /** Bumps spent on the shop's items. */
  bumps?: Stamp[];
  /** Items put up with an end time - a timed drop. */
  timedDrops?: Stamp[];
  /** Orders from buyers who had ordered from the shop before. */
  repeatSales?: Stamp[];
  /** What the shop's page has set up, for Getting started. */
  setup?: { logo: boolean; cover: boolean; bio: boolean; payment: boolean };
  /** How far the shop has tried the tools beyond listing, for the unlock quests. */
  tried?: {
    /** Posts from Grow → Engage: polls, games, competitions, debates, questions, before-and-afters, Spread the word. */
    engage: number;
    /** Spread the word drives run. */
    spread: number;
    /** Live items with an offer on them. */
    offers: number;
    /** Shop coach tips somebody on the shop acted on. */
    coachTips: number;
  };
}

export type GrowthAction =
  | 'share_shop' | 'share_item' | 'post' | 'affiliate' | 'preorder' | 'list' | 'orders' | 'settings'
  | 'coach' | 'engage' | 'offers' | null;

export interface GrowthTask {
  id: string;
  kind: GrowthKind;
  area: GrowthArea;
  /** One of the four areas a shop is graded on, paying full XP. */
  focus: boolean;
  title: string;
  blurb: string;
  progress: number;
  goal: number;
  done: boolean;
  claimed: boolean;
  claimable: boolean;
  /** Bump points it pays. */
  bumps: number;
  xp: number;
  /** What to press to work on it, in the app's own terms. */
  action: GrowthAction;
  /** For a milestone ladder: which step this is, of how many. */
  step?: { index: number; of: number };
}

export interface GrowthView {
  tasks: GrowthTask[];
  /** Bump points saved up to spend. */
  bumps: number;
  /** XP the collected quests are worth on the shop's level. */
  xp: number;
  /** That XP split by area, focus areas first. */
  areas: { area: GrowthArea; label: string; xp: number; collected: number }[];
  /** This week's numbers, for the header. */
  week: { shares: number; opens: number; affiliateSales: number; sales: number; goodReviews: number };
}

interface Def {
  key: string;
  kind: Periodic;
  area: GrowthArea;
  title: string;
  blurb: string;
  goal: number;
  /**
   * Goals that grow with the shop, by size (see `shopSize`); `goal` is the
   * first. The title and blurb then say the goal, in figures.
   */
  grows?: readonly number[];
  action: GrowthAction;
  /** Counted from stamps inside the period, or read off how the shop stands now. */
  measure: (facts: GrowthFacts, inPeriod: (at: string) => boolean) => number;
}

const within = (list: Stamp[], inPeriod: (at: string) => boolean) => list.filter((entry) => inPeriod(entry.at)).length;

/*
 * The ids of the weekly and monthly marketing quests predate the areas; they
 * stay as they were so quests already collected keep their XP.
 */
const DEFS: readonly Def[] = [
  // Daily: a nudge in each focus area, plus one upkeep job.
  { key: 'share1', kind: 'daily', area: 'marketing', title: 'Share something today',
    blurb: 'Send your shop or a drop to WhatsApp, a story or a group.',
    goal: 1, action: 'share_shop', measure: (f, inPeriod) => within(f.shares, inPeriod) },
  { key: 'sale1', kind: 'daily', area: 'sales', title: 'Make a sale today',
    blurb: 'Any order placed with the shop today counts.',
    goal: 1, action: 'share_item', measure: (f, inPeriod) => within(f.sales, inPeriod) },
  { key: 'hearts3', kind: 'daily', area: 'popularity', title: '3 hearts today',
    blurb: '3 hearts from shoppers on your items today.',
    goal: 3, action: 'share_item', measure: (f, inPeriod) => within(f.hearts, inPeriod) },
  { key: 'list1', kind: 'daily', area: 'upkeep', title: 'List something new',
    blurb: 'Put one new item up for sale today.',
    goal: 1, action: 'list', measure: (f, inPeriod) => within(f.listed, inPeriod) },

  // Weekly.
  { key: 'good2', kind: 'weekly', area: 'reviews', title: '2 good reviews',
    blurb: '2 buyers rate an order 4 or 5 stars this week. Deliver well, then ask.',
    goal: 2, action: 'orders', measure: (f, inPeriod) => within(f.goodReviews, inPeriod) },
  { key: 'hearts15', kind: 'weekly', area: 'popularity', title: '15 hearts',
    blurb: '15 hearts from shoppers on your items this week.',
    goal: 15, action: 'share_item', measure: (f, inPeriod) => within(f.hearts, inPeriod) },
  { key: 'follows3', kind: 'weekly', area: 'popularity', title: '{N} new followers',
    blurb: '{N} people follow the shop this week. Share it where your buyers are.',
    goal: 3, grows: [3, 5, 10, 25, 50], action: 'share_shop', measure: (f, inPeriod) => within(f.follows, inPeriod) },
  { key: 'sales3', kind: 'weekly', area: 'sales', title: '3 sales',
    blurb: '3 orders placed with the shop this week.',
    goal: 3, action: 'share_item', measure: (f, inPeriod) => within(f.sales, inPeriod) },
  { key: 'deliver3', kind: 'weekly', area: 'sales', title: 'Deliver 3 orders',
    blurb: '3 orders go all the way to delivered this week.',
    goal: 3, action: 'orders', measure: (f, inPeriod) => within(f.delivered, inPeriod) },
  { key: 'share2', kind: 'weekly', area: 'marketing', title: 'Share your shop 2 times',
    blurb: 'Send your shop or a drop to WhatsApp, a story or a group - 2 times this week.',
    goal: 2, action: 'share_shop', measure: (f, inPeriod) => within(f.shares, inPeriod) },
  { key: 'visits5', kind: 'weekly', area: 'marketing', title: '5 visitors from shared links',
    blurb: '5 people open a link to your shop or items this week - yours or anybody\'s.',
    goal: 5, action: 'share_item', measure: (f, inPeriod) => within(f.opens, inPeriod) },
  { key: 'post2', kind: 'weekly', area: 'marketing', title: 'Post 2 drops',
    blurb: '2 posts in your channel this week, so followers have something to pass on.',
    goal: 2, action: 'post', measure: (f, inPeriod) => within(f.posts, inPeriod) },
  { key: 'affiliate3', kind: 'weekly', area: 'marketing', title: 'Pay sharers on 3 items',
    blurb: 'Keep a commission on 3 live items, so buyers earn by sharing them.',
    goal: 3, action: 'affiliate', measure: (f) => f.affiliateItems },
  { key: 'list3', kind: 'weekly', area: 'upkeep', title: 'List 3 items',
    blurb: 'Keep the shelf fresh: 3 new items this week.',
    goal: 3, action: 'list', measure: (f, inPeriod) => within(f.listed, inPeriod) },

  // Monthly.
  { key: 'good8', kind: 'monthly', area: 'reviews', title: '8 good reviews',
    blurb: '8 four- or five-star reviews from buyers this month.',
    goal: 8, action: 'orders', measure: (f, inPeriod) => within(f.goodReviews, inPeriod) },
  { key: 'hearts60', kind: 'monthly', area: 'popularity', title: '60 hearts',
    blurb: '60 hearts from shoppers on your items this month.',
    goal: 60, action: 'share_item', measure: (f, inPeriod) => within(f.hearts, inPeriod) },
  { key: 'follows10', kind: 'monthly', area: 'popularity', title: '{N} new followers',
    blurb: '{N} people follow the shop this month. A bigger shop is asked for more.',
    goal: 10, grows: [10, 20, 40, 100, 200], action: 'share_shop', measure: (f, inPeriod) => within(f.follows, inPeriod) },
  { key: 'sales15', kind: 'monthly', area: 'sales', title: '15 sales',
    blurb: '15 orders placed with the shop this month.',
    goal: 15, action: 'share_item', measure: (f, inPeriod) => within(f.sales, inPeriod) },
  { key: 'deliver10', kind: 'monthly', area: 'sales', title: 'Deliver 10 orders',
    blurb: '10 orders go all the way to delivered this month.',
    goal: 10, action: 'orders', measure: (f, inPeriod) => within(f.delivered, inPeriod) },
  { key: 'fill60', kind: 'monthly', area: 'sales', title: 'Fill a pre-order past 60%',
    blurb: 'Share a pre-order until it is more than half full. Pre-orders travel on WhatsApp.',
    goal: 60, action: 'preorder', measure: (f) => Math.round(f.bestFill * 100) },
  { key: 'affsale1', kind: 'monthly', area: 'marketing', title: 'A sale a sharer made',
    blurb: 'Somebody buys through another person\'s link this month.',
    goal: 1, action: 'affiliate', measure: (f, inPeriod) => within(f.affiliateSales, inPeriod) },
  { key: 'visits25', kind: 'monthly', area: 'marketing', title: '25 visitors from shared links',
    blurb: '25 people arrive through shared links this month.',
    goal: 25, action: 'share_shop', measure: (f, inPeriod) => within(f.opens, inPeriod) },
  { key: 'preorder1', kind: 'monthly', area: 'upkeep', title: 'Open a pre-order',
    blurb: 'Run at least one pre-order this month.',
    goal: 1, action: 'preorder', measure: (f, inPeriod) => within(f.preOrdersRun, inPeriod) },

  // Marketing and selling, added alongside the quests above.
  { key: 'bump1', kind: 'weekly', area: 'marketing', title: 'Bump an item',
    blurb: 'Spend a bump point to put one of your items back at the top of the feed.',
    goal: 1, action: 'share_item', measure: (f, inPeriod) => within(f.bumps ?? [], inPeriod) },
  { key: 'timed1', kind: 'weekly', area: 'sales', title: 'Run a timed drop',
    blurb: 'List an item with an end time. A clock running down gives buyers a reason to decide today.',
    goal: 1, action: 'list', measure: (f, inPeriod) => within(f.timedDrops ?? [], inPeriod) },
  { key: 'game1', kind: 'monthly', area: 'marketing', title: 'Run a competition or a guessing game',
    blurb: 'A photo competition or a guess-the-price brings people to the shop and gets it talked about.',
    goal: 1, action: 'post', measure: (f, inPeriod) => within(f.games ?? [], inPeriod) },
  { key: 'repeat2', kind: 'monthly', area: 'sales', title: '2 repeat buyers',
    blurb: '2 orders this month from buyers who have ordered from you before.',
    goal: 2, action: 'orders', measure: (f, inPeriod) => within(f.repeatSales ?? [], inPeriod) },
];

/*
 * Getting started: one-time steps that set a new shop up to sell, then the
 * unlocks that walk it through the tools beyond listing. Each pays the starter
 * reward once, whatever its area, and no bump points.
 */
interface Starter {
  key: string;
  area: GrowthArea;
  title: string;
  blurb: string;
  goal: number;
  action: GrowthAction;
  have: (facts: GrowthFacts) => number;
}

const STARTERS: readonly Starter[] = [
  { key: 'logo', area: 'upkeep', title: 'Add a shop logo', blurb: 'The picture beside every item and message.',
    goal: 1, action: 'settings', have: (f) => Number(Boolean(f.setup?.logo)) },
  { key: 'cover', area: 'upkeep', title: 'Add a cover photo', blurb: 'The banner across the top of your shop page.',
    goal: 1, action: 'settings', have: (f) => Number(Boolean(f.setup?.cover)) },
  { key: 'bio', area: 'upkeep', title: 'Write your shop bio', blurb: 'What you sell, where you ship from, how long you have been at it.',
    goal: 1, action: 'settings', have: (f) => Number(Boolean(f.setup?.bio)) },
  { key: 'payment', area: 'upkeep', title: 'Add your payment details', blurb: 'UPI or bank details, so buyers can pay you.',
    goal: 1, action: 'settings', have: (f) => Number(Boolean(f.setup?.payment)) },
  { key: 'list3', area: 'upkeep', title: 'List 3 items', blurb: 'A shelf with a few things on it gets followed.',
    goal: 3, action: 'list', have: (f) => f.totals.listings },
  { key: 'post1', area: 'marketing', title: 'Post in your channel', blurb: 'Say hello, show what is coming, ask what people want.',
    goal: 1, action: 'post', have: (f) => f.totals.posts },
  { key: 'share1', area: 'marketing', title: 'Share your shop', blurb: 'Send it to your WhatsApp groups and story.',
    goal: 1, action: 'share_shop', have: (f) => f.shares.length },
  { key: 'affiliate1', area: 'marketing', title: 'Offer a commission', blurb: 'Pay sharers on one item, so buyers earn by spreading it.',
    goal: 1, action: 'affiliate', have: (f) => f.totals.affiliateItems },
  { key: 'preorder1', area: 'sales', title: 'Open your first pre-order', blurb: 'Collect commitments before you import.',
    goal: 1, action: 'preorder', have: (f) => f.totals.preOrders },
  { key: 'sale1', area: 'sales', title: 'Make your first sale', blurb: 'Any order placed with the shop.',
    goal: 1, action: 'share_item', have: (f) => f.sales.length },
  { key: 'deliver1', area: 'sales', title: 'Deliver your first order', blurb: 'All the way to the buyer confirming it arrived.',
    goal: 1, action: 'orders', have: (f) => f.totals.completedSales },
  { key: 'review1', area: 'reviews', title: 'Get your first good review', blurb: 'Four or five stars from a buyer who ordered.',
    goal: 1, action: 'orders', have: (f) => f.totals.tradeGoodReviews },

  /*
   * Unlocks: the tools beyond listing, one quest each, so a shop finds them.
   * The coach opens with followers (shared/prime.ts) - 20 opens it for 15 days.
   */
  { key: 'coach', area: 'popularity', title: 'Unlock the shop coach',
    blurb: `Reach ${PRIME_STEP} followers to open the shop coach for ${PRIME_DAYS} days - tips on what to do next, picked for your shop. ${PRIME_FOREVER} opens it for good.`,
    goal: PRIME_STEP, action: 'share_shop', have: (f) => f.totals.followers },
  { key: 'coachtip1', area: 'marketing', title: 'Act on a coach tip',
    blurb: 'Open the shop coach and press the button on one of its tips.',
    goal: 1, action: 'coach', have: (f) => f.tried?.coachTips ?? 0 },
  { key: 'engage1', area: 'marketing', title: 'Unlock Engage: run a poll or a game',
    blurb: 'Grow → Engage: a poll, a guess-the-price, a photo competition or a debate. Followers take part, and talk about the shop.',
    goal: 1, action: 'engage', have: (f) => f.tried?.engage ?? 0 },
  { key: 'spread1', area: 'marketing', title: 'Unlock Spread the word',
    blurb: 'Grow → Engage → Spread the word: pay credit for new buyers people bring in, for a set time.',
    goal: 1, action: 'engage', have: (f) => f.tried?.spread ?? 0 },
  { key: 'offer1', area: 'sales', title: 'Unlock Offers: put one on an item',
    blurb: 'Grow → Offers: money off, buy 2 get 1, or free shipping over a spend. It gives a browser a reason to buy today.',
    goal: 1, action: 'offers', have: (f) => f.tried?.offers ?? 0 },
];

interface Ladder {
  key: string;
  name: string;
  area: GrowthArea;
  steps: number[];
  blurb: (goal: number) => string;
  action: GrowthAction;
  have: (totals: StoreFacts) => number;
  /**
   * Counts that can go back down - an unfollow, a heart taken back, a rating
   * that slips. A step on one of these only pays while it stays met.
   */
  undoable?: boolean;
}

const goodAverage = (t: StoreFacts) => t.ratingAverage !== null && t.ratingAverage >= 90;

/* Milestones repeat with bigger numbers: collect one step and the next appears. */
const LADDERS: readonly Ladder[] = [
  { key: 'reviewed', name: 'Well reviewed', area: 'reviews', steps: [1, 5, 15, 40, 100],
    blurb: (n) => (n === 1 ? 'Get a four- or five-star review from a buyer.' : `${n} four- or five-star reviews from buyers.`),
    action: 'orders', have: (t) => t.tradeGoodReviews },
  { key: 'rated', name: 'Top rated', area: 'reviews', steps: [5, 20, 60], undoable: true,
    blurb: (n) => `Keep a 4.5★ rating across ${n} ratings.`,
    action: 'orders', have: (t) => (goodAverage(t) ? t.ratingCount : 0) },
  { key: 'flawless', name: 'Flawless', area: 'reviews', steps: [10, 50], undoable: true,
    blurb: (n) => `Deliver ${n} orders without losing a dispute.`,
    action: 'orders', have: (t) => (t.disputesLost === 0 ? t.completedSales : 0) },
  { key: 'trusted', name: 'Trusted', area: 'reviews', steps: [50, 80, 95], undoable: true,
    blurb: (n) => `Reach a trust score of ${n}. It rises with every order completed without a dispute.`,
    action: 'orders', have: (t) => t.trust },
  { key: 'fans', name: 'Following', area: 'popularity', steps: [10, 50, 250, 1000], undoable: true,
    blurb: (n) => `Reach ${n} followers.`, action: 'share_shop', have: (t) => t.followers },
  /* Prime (shared/prime.ts): each step is also what unlocks the shop coach - 15 days at each 20, forever at 100. */
  { key: 'prime', name: 'Unlock the shop coach', area: 'popularity', steps: [20, 40, 60, 80, 100],
    blurb: (n) => (n >= 100
      ? 'Reach 100 followers to unlock the shop coach forever.'
      : `Reach ${n} followers to unlock the shop coach for 15 days.`),
    action: 'share_shop', have: (t) => t.followers },
  { key: 'hearts', name: 'Crowd favourite', area: 'popularity', steps: [10, 100, 500, 2000], undoable: true,
    blurb: (n) => `Collect ${n} hearts across your items.`, action: 'share_item', have: (t) => t.likes },
  { key: 'sales', name: 'Sales', area: 'sales', steps: [1, 10, 25, 100, 250, 500],
    blurb: (n) => (n === 1 ? 'Deliver your first order.' : `Deliver ${n} orders in total.`),
    action: 'orders', have: (t) => t.completedSales },
  { key: 'soldout', name: 'Sell-out', area: 'sales', steps: [1, 5, 20],
    blurb: (n) => (n === 1 ? 'Sell every unit of an item.' : `Sell out ${n} items.`),
    action: 'share_item', have: (t) => t.soldOut },
  { key: 'mouth', name: 'Word of mouth', area: 'marketing', steps: [1, 10, 50, 150],
    blurb: (n) => (n === 1 ? 'Make a sale through somebody\'s affiliate link.' : `${n} sales through affiliate links.`),
    action: 'affiliate', have: (t) => t.affiliateSales },
  { key: 'partner', name: 'Affiliate partner', area: 'marketing', steps: [1, 10, 30], undoable: true,
    blurb: (n) => `Offer a commission on ${n} live item${n === 1 ? '' : 's'}.`,
    action: 'affiliate', have: (t) => t.affiliateItems },
  { key: 'voice', name: 'Broadcaster', area: 'marketing', steps: [1, 20, 100],
    blurb: (n) => (n === 1 ? 'Post in your shop\'s channel.' : `Post ${n} times in your shop's channel.`),
    action: 'post', have: (t) => t.posts },
  { key: 'stickers', name: 'Honour roll', area: 'popularity', steps: [3, 10, 20, 30], undoable: true,
    blurb: (n) => `Earn ${n} honour tiers on your shop's page. Each honour climbs Bronze to Diamond.`,
    action: null, have: (t) => t.stickerSteps ?? 0 },
  { key: 'five', name: '5-star', area: 'reviews', steps: [5, 25, 100, 250],
    blurb: (n) => `${n} five-star reviews from buyers who ordered.`,
    action: 'orders', have: (t) => t.fiveStarReviews ?? 0 },
  { key: 'dispatch', name: 'Lightning dispatch', area: 'sales', steps: [5, 25, 100, 250],
    blurb: (n) => `Dispatch ${n} orders by the date you promised.`,
    action: 'orders', have: (t) => t.dispatchOnTime ?? 0 },
  { key: 'repeat', name: 'Repeat favourite', area: 'sales', steps: [1, 10, 50, 150],
    blurb: (n) => (n === 1 ? 'A buyer comes back for a second order.' : `${n} buyers come back for another order.`),
    action: 'orders', have: (t) => t.repeatBuyers ?? 0 },
  { key: 'reach', name: 'Wide reach', area: 'popularity', steps: [5, 25, 100, 500],
    blurb: (n) => `${n} different buyers have ordered from you.`,
    action: 'share_shop', have: (t) => t.buyers ?? 0 },
  { key: 'host', name: 'Community host', area: 'marketing', steps: [1, 5, 15, 40],
    blurb: (n) => (n === 1 ? 'Run a competition or a guess-the-price.' : `Run ${n} competitions or guessing games.`),
    action: 'post', have: (t) => t.gamesRun ?? 0 },
  { key: 'shelf', name: 'Full shelf', area: 'upkeep', steps: [5, 25, 75],
    blurb: (n) => `List ${n} items.`, action: 'list', have: (t) => t.listings },
  { key: 'launch', name: 'Launcher', area: 'upkeep', steps: [1, 5, 15],
    blurb: (n) => (n === 1 ? 'Run your first pre-order.' : `Run ${n} pre-orders.`), action: 'preorder', have: (t) => t.preOrders },
  { key: 'year', name: 'Veteran', area: 'upkeep', steps: [90, 365, 1095],
    blurb: (n) => `Stay open ${n === 90 ? '3 months' : n === 365 ? 'a year' : '3 years'}.`, action: null, have: (t) => t.ageDays },
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];


function xpOf(kind: GrowthKind, area: GrowthArea, stepIndex = 0): number {
  if (kind === 'starter') return TASK_XP.starter;
  const base = kind === 'milestone' ? TIER_XP[stepIndex] ?? 0 : TASK_XP[kind];
  return isFocus(area) ? base : Math.round(base * UPKEEP_SHARE);
}

const bumpsOf = (kind: GrowthKind, area: GrowthArea) => (isFocus(area) ? BUMPS_FOR[kind] : 0);

function periodOf(kind: GrowthKind, now: number): string {
  if (kind === 'daily') return dayKey(now);
  if (kind === 'weekly') return weekKey(now);
  if (kind === 'monthly') return monthKey(now);
  return 'once';
}

function inPeriodOf(kind: Periodic, now: number): (at: string) => boolean {
  const period = periodOf(kind, now);
  const keyOf = kind === 'daily' ? dayKey : kind === 'weekly' ? weekKey : monthKey;
  return (at) => keyOf(at) === period;
}

export function emptyGrowth(): StoreGrowthState {
  return { claimed: {}, spotlights: 0 };
}

/** What a stored claim was for, and what it is worth. */
function claimInfo(key: string): { area: GrowthArea; xp: number; ladder?: Ladder; goal?: number } | null {
  const id = key.split(':')[0] ?? '';
  const def = DEFS.find((entry) => `${entry.kind}-${entry.key}` === id);
  if (def) return { area: def.area, xp: xpOf(def.kind, def.area) };
  const starter = STARTERS.find((entry) => `starter-${entry.key}` === id);
  if (starter) return { area: starter.area, xp: xpOf('starter', starter.area) };
  for (const ladder of LADDERS) {
    if (!id.startsWith(`ms-${ladder.key}-`)) continue;
    const goal = Number(id.slice(`ms-${ladder.key}-`.length));
    const index = ladder.steps.indexOf(goal);
    if (index >= 0) return { area: ladder.area, xp: xpOf('milestone', ladder.area, index), ladder, goal };
  }
  return null;
}

/** A milestone on a count that can drop pays only while the shop still meets it. */
function stands(info: NonNullable<ReturnType<typeof claimInfo>>, totals: StoreFacts | undefined): boolean {
  if (!info.ladder?.undoable || !totals) return true;
  return info.ladder.have(totals) >= (info.goal ?? 0);
}

/**
 * XP from every quest the shop collected, by area. Pass how the shop stands
 * now so a milestone it has since slipped below stops paying.
 */
export function growthAreas(state: StoreGrowthState | undefined, totals?: StoreFacts): GrowthView['areas'] {
  const sums = new Map<GrowthArea, { xp: number; collected: number }>(GROWTH_AREAS.map((area) => [area, { xp: 0, collected: 0 }]));
  for (const key of Object.keys(state?.claimed ?? {})) {
    const info = claimInfo(key);
    if (!info || !stands(info, totals)) continue;
    const sum = sums.get(info.area)!;
    sum.xp += info.xp;
    sum.collected += 1;
  }
  return GROWTH_AREAS.map((area) => ({ area, label: AREA_LABELS[area], ...sums.get(area)! }));
}

export function growthXp(state: StoreGrowthState | undefined, totals?: StoreFacts): number {
  return growthAreas(state, totals).reduce((sum, area) => sum + area.xp, 0);
}

/*
 * How big a shop is, 0-4, by its followers or its level - whichever is
 * further along - so a quest that grows asks a big shop for more. Both are
 * read as they stood when the period began: followers gained this period and
 * quests collected in it do not move the goal while the shop works on it.
 */
const SIZE_FOLLOWERS = [25, 100, 500, 2000] as const;
const SIZE_LEVELS = [5, 10, 20, 30] as const;

export function shopSize(facts: GrowthFacts, state: StoreGrowthState, inPeriod: (at: string) => boolean): number {
  const followers = Math.max(0, facts.totals.followers - within(facts.follows, inPeriod));
  const before = Object.fromEntries(Object.entries(state.claimed).filter(([, at]) => !inPeriod(at)));
  const level = levelFor(growthXp({ ...state, claimed: before }, facts.totals));
  const step = (floors: readonly number[], have: number) => floors.filter((floor) => have >= floor).length;
  return Math.max(step(SIZE_FOLLOWERS, followers), step(SIZE_LEVELS, level));
}

/** Puts a goal into a title or blurb, in figures: "5 new followers" reads faster than "Five". */
const say = (text: string, goal: number) => text.replace('{N}', String(goal));

function periodicTask(def: Def, facts: GrowthFacts, state: StoreGrowthState, now: number): GrowthTask {
  const id = `${def.kind}-${def.key}`;
  const inPeriod = inPeriodOf(def.kind, now);
  const goal = def.grows?.[Math.min(shopSize(facts, state, inPeriod), def.grows.length - 1)] ?? def.goal;
  const progress = Math.min(goal, def.measure(facts, inPeriod));
  const done = progress >= goal;
  const claimed = Boolean(state.claimed[`${id}:${periodOf(def.kind, now)}`]);
  return {
    id, kind: def.kind, area: def.area, focus: isFocus(def.area), title: say(def.title, goal), blurb: say(def.blurb, goal),
    progress, goal, done, claimed, claimable: done && !claimed,
    bumps: bumpsOf(def.kind, def.area), xp: xpOf(def.kind, def.area), action: def.action,
  };
}

/** The lowest step on a ladder not yet collected (or the top one, once all are). */
function ladderTask(ladder: Ladder, facts: GrowthFacts, state: StoreGrowthState): GrowthTask {
  const have = ladder.have(facts.totals);
  const standing = (goal: number) => {
    if (!state.claimed[`ms-${ladder.key}-${goal}:once`]) return false;
    return !ladder.undoable || have >= goal;
  };
  let index = ladder.steps.findIndex((goal) => !standing(goal));
  const finished = index === -1;
  if (finished) index = ladder.steps.length - 1;
  const goal = ladder.steps[index] ?? 1;
  const done = have >= goal;
  return {
    id: `ms-${ladder.key}-${goal}`,
    kind: 'milestone', area: ladder.area, focus: isFocus(ladder.area),
    title: `${ladder.name} ${ladder.steps.length > 1 ? ROMAN[index] ?? '' : ''}`.trim(),
    blurb: ladder.blurb(goal),
    progress: Math.min(goal, have), goal, done,
    claimed: finished, claimable: done && !finished && !state.claimed[`ms-${ladder.key}-${goal}:once`],
    bumps: 0, xp: xpOf('milestone', ladder.area, index), action: ladder.action,
    step: { index: index + 1, of: ladder.steps.length },
  };
}

/** A Getting started step, collected once. */
function starterTask(starter: Starter, facts: GrowthFacts, state: StoreGrowthState): GrowthTask {
  const id = `starter-${starter.key}`;
  const progress = Math.min(starter.goal, starter.have(facts));
  const done = progress >= starter.goal;
  const claimed = Boolean(state.claimed[`${id}:once`]);
  return {
    id, kind: 'starter', area: starter.area, focus: isFocus(starter.area), title: starter.title, blurb: starter.blurb,
    progress, goal: starter.goal, done, claimed, claimable: done && !claimed,
    bumps: 0, xp: xpOf('starter', starter.area), action: starter.action,
  };
}

/** Focus areas first within each kind, in the order the areas are listed. */
const byArea = (a: GrowthTask, b: GrowthTask) => GROWTH_AREAS.indexOf(a.area) - GROWTH_AREAS.indexOf(b.area);

export function growthView(facts: GrowthFacts, stored: StoreGrowthState | undefined, now: number = Date.now()): GrowthView {
  const state = stored ?? emptyGrowth();
  const tasks = [
    ...DEFS.map((def) => periodicTask(def, facts, state, now)),
    ...LADDERS.map((ladder) => ladderTask(ladder, facts, state)),
    ...STARTERS.map((starter) => starterTask(starter, facts, state)),
  ];
  const kinds: GrowthKind[] = ['starter', 'daily', 'weekly', 'monthly', 'milestone'];
  // Getting started keeps its own order: it is the order the steps are worth doing in.
  tasks.sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind) || (a.kind === 'starter' ? 0 : byArea(a, b)));
  const areas = growthAreas(state, facts.totals);
  const thisWeek = inPeriodOf('weekly', now);
  return {
    tasks,
    bumps: state.spotlights,
    xp: areas.reduce((sum, area) => sum + area.xp, 0),
    areas,
    week: {
      shares: within(facts.shares, thisWeek),
      opens: within(facts.opens, thisWeek),
      affiliateSales: within(facts.affiliateSales, thisWeek),
      sales: within(facts.sales, thisWeek),
      goodReviews: within(facts.goodReviews, thisWeek),
    },
  };
}

function claimKeyOf(task: GrowthTask, now: number): string {
  return `${task.id}:${periodOf(task.kind, now)}`;
}

/**
 * Collects a quest's reward, or says why not. Returns the new state; the
 * caller saves it. Claiming twice in one period is refused, not paid twice.
 */
export function claimGrowth(
  facts: GrowthFacts, stored: StoreGrowthState | undefined, taskId: string, now: number = Date.now(),
): { state: StoreGrowthState; task: GrowthTask } | { refusal: string } {
  const state = stored ?? emptyGrowth();
  const task = growthView(facts, state, now).tasks.find((entry) => entry.id === taskId);
  if (!task) return { refusal: 'There is no such quest.' };
  if (task.claimed || state.claimed[claimKeyOf(task, now)]) return { refusal: 'Already collected for this period.' };
  if (!task.done) return { refusal: 'Not done yet.' };
  return {
    task,
    state: {
      ...state,
      claimed: { ...state.claimed, [claimKeyOf(task, now)]: new Date(now).toISOString() },
      spotlights: state.spotlights + task.bumps,
    },
  };
}

/**
 * Collects everything that is ready at once, climbing each milestone ladder as
 * far as the shop already reaches - so a shop that has done the work does not
 * have to tap through it one step at a time.
 */
export function claimAllGrowth(
  facts: GrowthFacts, stored: StoreGrowthState | undefined, now: number = Date.now(),
): { state: StoreGrowthState; tasks: GrowthTask[] } {
  let state = stored ?? emptyGrowth();
  const tasks: GrowthTask[] = [];
  for (let guard = 0; guard < 100; guard += 1) {
    const ready = growthView(facts, state, now).tasks.filter((task) => task.claimable);
    if (ready.length === 0) break;
    for (const task of ready) {
      const result = claimGrowth(facts, state, task.id, now);
      if ('refusal' in result) continue;
      state = result.state;
      tasks.push(result.task);
    }
  }
  return { state, tasks };
}

/** Keeps the growth lists a size a user document carries easily. */
export function tidyGrowth(state: StoreGrowthState): StoreGrowthState {
  return {
    ...state,
    shares: (state.shares ?? []).slice(-300),
    opens: (state.opens ?? []).slice(-500),
    spotlightLog: (state.spotlightLog ?? []).slice(-100),
  };
}
