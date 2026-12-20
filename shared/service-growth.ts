import type { StoreKind } from './service-stores.js';
import {
  ACTION_XP, MAX_LEVEL, TASK_XP, TIER_FLOORS, TIER_XP, XP, actionXp, dayKey, honourHow, honourTier, levelFor,
  levelWithRecord, monthKey, tierOfLevel, weekKey, xpForLevel, type StickerView, type XpLine,
} from './quest.js';

/**
 * A forwarder's or a studio's standing, honours and quests - the same game a
 * shop plays, in its own trade.
 *
 * A shop is graded on what it sells and how buyers rate it. A forwarder is
 * graded on parcels that arrived, lots that landed, quotes that were answered
 * and disputes it did not lose; a studio on commissions finished, pieces sold
 * and the work it shows. So the honours and the quests are their own, while
 * the scale is the one every level on Figmark uses: a level 6 forwarder did
 * about as much as a level 6 shop.
 *
 * Like the shop's game, nothing is counted from a number somebody wrote -
 * only from rows the server recorded: requests, reviews, lots, quotes,
 * channel posts, follows and the store's dispute record.
 */

type Stamp = { at: string };

/** Everything a service store's record, level, honours and quests are read from. */
export interface ServiceFacts {
  kind: StoreKind;
  /** Work that reached the customer: delivered requests, plus lots carried for shops or finished order commissions. */
  completed: number;
  /** Every rating on the page and from finished jobs, merged. 0-5, one decimal, or null. */
  rating: number | null;
  ratingCount: number;
  /** Ratings at each star, five first. */
  stars: number[];
  /** Ratings left on finished jobs: the ones nobody can leave for a friend. */
  verifiedReviews: number;
  /** Verified ratings of four or five stars. */
  goodReviews: number;
  fiveStar: number;
  /** Share of paid work that reached the customer, 0-100. */
  reliability: number | null;
  disputesWon: number;
  disputesLost: number;
  disputesSettled: number;
  /** 0-100, worked out by `serviceTrust`. */
  trust: number;
  followers: number;
  /** Posts by the company and its team in its channel. */
  posts: number;
  /** Different customers who paid for something. */
  customers: number;
  /** Customers who came back for a second job or more. */
  repeatCustomers: number;
  /** Customers the store rated back after the job. */
  customersRated: number;
  ageDays: number;
  /* Forwarder */
  lanes: number;
  coverPlans: number;
  quotesSent: number;
  quotesAccepted: number;
  parcelLots: number;
  lotsLanded: number;
  lotsCarried: number;
  kgShipped: number;
  /* Studio */
  offerings: number;
  portfolio: number;
  piecesSold: number;
  commissions: number;
  /** What the store's page has set up, for Getting started. */
  setup: { logo: boolean; cover: boolean; about: boolean; payment: boolean; username: boolean; offer: boolean };
  /** Coach tips somebody on the team acted on. */
  coachTips: number;
  /** Honour steps earned, filled in once the rest is known. */
  honourSteps?: number;
}

/** Dated rows, for the periodic quests. */
export interface ServiceStamps {
  /** Requests that reached delivered. */
  delivered: Stamp[];
  /** Four- and five-star ratings from customers who paid. */
  goodReviews: Stamp[];
  /** New requests, bookings and paid links. */
  booked: Stamp[];
  follows: Stamp[];
  posts: Stamp[];
  /** Custom quotes answered with a rate. */
  quotesSent: Stamp[];
  /** Customers rated back. */
  customersRated: Stamp[];
  /** Forwarder: own lots opened. Studio: portfolio pieces sold. */
  lots: Stamp[];
  /** Studio: pieces and commissions paid for. */
  pieces: Stamp[];
}

export const emptyStamps = (): ServiceStamps => ({
  delivered: [], goodReviews: [], booked: [], follows: [], posts: [], quotesSent: [], customersRated: [], lots: [], pieces: [],
});

/* ── The record ──────────────────────────────────────────────────────── */

/** The public record, as a store's page and its rating sheet show it. */
export interface ServiceRecordView {
  rating: number | null;
  ratingCount: number;
  stars: number[];
  verified: { rating: number | null; count: number };
  page: { rating: number | null; count: number };
  trust: number | null;
  completed: number;
  reliability: number | null;
  goodRate: number | null;
  disputesWon: number;
  disputesLost: number;
  disputesSettled: number;
  repeatCustomers: number;
  customers: number;
  /** Forwarder: lots landed, quotes sent. Studio: pieces sold, commissions. Shown as the store's own two figures. */
  extra: { label: string; value: number | string }[];
  memberSince: string;
}

/* ── Trust ───────────────────────────────────────────────────────────── */

/**
 * A service store's trust score, 0-100.
 *
 * The rating customers who paid gave it, as a shop's is, with the dispute
 * record on top: every dispute lost takes 15 off, a few won put a little
 * back. A store with finished work and no rating yet starts at 60 - unrated
 * is not badly rated - and one with neither has no score to show.
 */
export function serviceTrust(input: { verifiedStars: readonly number[]; completed: number; disputesLost: number; disputesWon: number }): number {
  const { verifiedStars, completed, disputesLost, disputesWon } = input;
  if (verifiedStars.length === 0 && completed === 0 && disputesLost === 0) return 0;
  const base = verifiedStars.length
    ? (verifiedStars.reduce((sum, stars) => sum + stars, 0) / verifiedStars.length) * 20
    : completed > 0 ? 60 : 40;
  // Few ratings are an opinion: they pull toward 70 until there are ten.
  const weight = Math.min(1, verifiedStars.length / 10);
  const blended = verifiedStars.length ? base * (0.5 + weight / 2) + 70 * (0.5 - weight / 2) : base;
  const score = blended - disputesLost * 15 + Math.min(disputesWon, 3) * 2;
  return Math.max(0, Math.min(100, Math.round(score)));
}

/* ── Levels ──────────────────────────────────────────────────────────── */

export const SERVICE_TIERS: Record<StoreKind, readonly string[]> = {
  forwarder: [
    'New Forwarder', 'Rising Forwarder', 'Trusted Forwarder', 'Prime Forwarder', 'Premier Forwarder',
    'Flagship Carrier', 'Master Forwarder', 'Legendary Carrier', 'Icon Forwarder',
  ],
  artist: [
    'New Studio', 'Rising Artist', 'Trusted Artist', 'Prime Artist', 'Premier Artist',
    'Master Artist', 'Virtuoso', 'Legendary Studio', 'Icon Studio',
  ],
};

export function serviceTitle(kind: StoreKind, level: number): string {
  return SERVICE_TIERS[kind][tierOfLevel(level)]!;
}

/** Every rank with the level it starts at, for the explainer. */
export function serviceLadder(kind: StoreKind) {
  return TIER_FLOORS.map((from, index) => ({ title: SERVICE_TIERS[kind][index]!, from, to: index + 1 < TIER_FLOORS.length ? TIER_FLOORS[index + 1]! - 1 : null }));
}

export interface ServiceLevel {
  level: number;
  title: string;
  points: number;
  floor: number;
  next: number | null;
  progress: number;
  breakdown: XpLine[];
  heldBack: string | null;
}

/**
 * The store's level: finished work and the quests it collected, less low
 * ratings and lost disputes - read on the same scale as a shop's, and held
 * back by the same record rules (`levelWithRecord`).
 */
export function serviceLevel(facts: ServiceFacts, growth: ServiceGrowthState | null | undefined): ServiceLevel {
  const two = facts.stars[3] ?? 0;
  const one = facts.stars[4] ?? 0;
  const areas = serviceAreas(facts.kind, growth, facts);
  const breakdown: XpLine[] = [
    { label: facts.kind === 'forwarder' ? 'Shipments delivered' : 'Work delivered', xp: actionXp(facts.completed, XP.orderDelivered), detail: `${facts.completed} × ${XP.orderDelivered}, up to 100` },
    ...areas.map((area) => ({ label: `${area.label} quests`, xp: area.xp, detail: `${area.collected} collected` })),
    { label: 'Low ratings', xp: -(actionXp(two) + actionXp(one, ACTION_XP * 2)), detail: `${two} two-star × −${ACTION_XP}, ${one} one-star × −${ACTION_XP * 2}` },
    { label: 'Disputes lost', xp: -actionXp(facts.disputesLost, ACTION_XP * 4), detail: `${facts.disputesLost} × −${ACTION_XP * 4}` },
  ].filter((line) => line.xp !== 0);
  const points = Math.max(0, breakdown.reduce((sum, line) => sum + line.xp, 0));
  const { level, heldBack } = levelWithRecord(points, facts.completed, facts.disputesLost);
  const floor = xpForLevel(level);
  const next = level >= MAX_LEVEL ? null : xpForLevel(level + 1);
  return {
    level, title: serviceTitle(facts.kind, level), points, floor, next,
    progress: next === null || heldBack ? 1 : (points - floor) / (next - floor),
    breakdown, heldBack: heldBack?.replace(/orders?/g, (word) => (word.endsWith('s') ? 'jobs' : 'job')) ?? null,
  };
}

/* ── Honours ─────────────────────────────────────────────────────────── */

type HonourDef = Omit<StickerView, 'tier' | 'have' | 'next' | 'earned'> & { have: (facts: ServiceFacts) => number };

/** Finished jobs before a trust score earns the Trusted honour. */
export const SERVICE_TRUSTED_MIN = 5;
const topRated = (f: ServiceFacts) => f.rating !== null && f.rating >= 4.5;

const COMMON_HONOURS: HonourDef[] = [
  { id: 'v-trust', name: 'Trusted', glyph: 'shield', hue: 'aqua', tiers: [80],
    meaning: `A trust score of 80 or more from at least ${SERVICE_TRUSTED_MIN} finished jobs.`,
    how: `Reach a trust score of 80 over ${SERVICE_TRUSTED_MIN} finished jobs.`,
    have: (f) => (f.completed >= SERVICE_TRUSTED_MIN ? f.trust : 0) },
  { id: 'v-rated', name: 'Top rated', glyph: 'star', hue: 'violet', tiers: [5, 20, 60, 150, 400],
    meaning: 'Rated 4.5 or better, by enough people for it to mean something.', how: 'Ratings kept at 4.5★ or better',
    have: (f) => (topRated(f) ? f.ratingCount : 0) },
  { id: 'v-five', name: 'Five-star service', glyph: 'crest', hue: 'gold', tiers: [3, 15, 50, 150, 400],
    meaning: 'Customers who paid gave it five stars.', how: 'Five-star ratings from paying customers',
    have: (f) => f.fiveStar },
  { id: 'v-clean', name: 'Clean record', glyph: 'shield', hue: 'violet', tiers: [10, 50, 100, 250, 500],
    meaning: 'Jobs finished without a single dispute lost.', how: 'Jobs finished with no dispute lost (losing one resets it)',
    have: (f) => (f.disputesLost === 0 ? f.completed : 0) },
  { id: 'v-defended', name: 'Stood its ground', glyph: 'crown', hue: 'blue', tiers: [1, 3, 10],
    meaning: 'Disputes decided in its favour after both sides were heard.', how: 'Contested disputes won',
    have: (f) => f.disputesWon },
  { id: 'v-repeat', name: 'Customers come back', glyph: 'heart', hue: 'lime', tiers: [1, 10, 40, 120, 300],
    meaning: 'Customers who used it again - the surest sign it does the job right.', how: 'Returning customers',
    have: (f) => f.repeatCustomers },
  { id: 'v-fans', name: 'Following', glyph: 'heart', hue: 'pink', tiers: [10, 50, 250, 1000, 5000],
    meaning: 'People who follow its channel for updates.', how: 'Followers', have: (f) => f.followers },
  { id: 'v-voice', name: 'Keeps you posted', glyph: 'chat', hue: 'blue', tiers: [1, 20, 100, 250, 500],
    meaning: 'Updates it put in its channel for customers and followers.', how: 'Posts in the channel', have: (f) => f.posts },
  { id: 'v-fair', name: 'Fair both ways', glyph: 'gift', hue: 'coral', tiers: [5, 25, 100, 250, 500],
    meaning: 'Rates its customers back after the job, so the next store knows who it is working with.', how: 'Customers rated back',
    have: (f) => f.customersRated },
  { id: 'v-year', name: 'Veteran', glyph: 'crest', hue: 'gold', tiers: [90, 365, 730, 1095, 1825],
    meaning: 'How long the store has been open here.', how: 'Days open (3 months, 1, 2, 3 and 5 years)', have: (f) => f.ageDays },
];

const FORWARDER_HONOURS: HonourDef[] = [
  { id: 'f-delivered', name: 'Parcels home', glyph: 'bag', hue: 'gold', tiers: [1, 25, 100, 500, 2000],
    meaning: 'Shipments that reached the customer\'s door.', how: 'Shipments delivered', have: (f) => f.completed },
  { id: 'f-lots', name: 'Lot runner', glyph: 'bolt', hue: 'aqua', tiers: [1, 10, 40, 120, 300],
    meaning: 'Consolidated lots it flew or shipped that landed in India.', how: 'Lots landed', have: (f) => f.lotsLanded },
  { id: 'f-carrier', name: 'Shops\' carrier', glyph: 'chest', hue: 'violet', tiers: [1, 5, 20, 60, 150],
    meaning: 'Lots shops on Figmark booked it to carry, and it took.', how: 'Shop lots carried', have: (f) => f.lotsCarried },
  { id: 'f-heavy', name: 'Heavy lifter', glyph: 'flame', hue: 'coral', tiers: [50, 500, 2500, 10000, 50000],
    meaning: 'Kilograms of customers\' goods it shipped, weighed on arrival.', how: 'Kilograms shipped', have: (f) => Math.floor(f.kgShipped) },
  { id: 'f-quotes', name: 'Quick quoter', glyph: 'clock', hue: 'lime', tiers: [1, 10, 50, 150, 400],
    meaning: 'Custom quotes answered with a rate customers could ship on.', how: 'Custom quotes sent', have: (f) => f.quotesSent },
  { id: 'f-won', name: 'Rate that wins', glyph: 'star', hue: 'pink', tiers: [1, 10, 40, 120, 300],
    meaning: 'Custom quotes customers accepted.', how: 'Quotes accepted', have: (f) => f.quotesAccepted },
  { id: 'f-routes', name: 'Wide network', glyph: 'crown', hue: 'blue', tiers: [1, 3, 6, 12, 24],
    meaning: 'Routes it lists with published rates.', how: 'Routes listed', have: (f) => f.lanes },
  { id: 'f-cover', name: 'Covered', glyph: 'shield', hue: 'lime', tiers: [1, 2, 3],
    meaning: 'Transit cover plans customers can add to a parcel.', how: 'Cover plans offered', have: (f) => f.coverPlans },
];

const ARTIST_HONOURS: HonourDef[] = [
  { id: 'a-delivered', name: 'Finished work', glyph: 'bag', hue: 'gold', tiers: [1, 10, 50, 200, 500],
    meaning: 'Commissions and services it finished and sent home.', how: 'Jobs delivered', have: (f) => f.completed },
  { id: 'a-commissions', name: 'Commissioned', glyph: 'crown', hue: 'violet', tiers: [1, 5, 25, 100, 250],
    meaning: 'Made-to-order pieces collectors paid it for.', how: 'Commissions paid for', have: (f) => f.commissions },
  { id: 'a-sold', name: 'Collected', glyph: 'gift', hue: 'pink', tiers: [1, 5, 20, 60, 150],
    meaning: 'Pieces from its portfolio that collectors bought.', how: 'Portfolio pieces sold', have: (f) => f.piecesSold },
  { id: 'a-gallery', name: 'Gallery', glyph: 'chest', hue: 'aqua', tiers: [3, 12, 30, 75, 150],
    meaning: 'Work it shows on its page.', how: 'Portfolio pieces', have: (f) => f.portfolio },
  { id: 'a-menu', name: 'Full menu', glyph: 'flame', hue: 'coral', tiers: [1, 3, 6, 10],
    meaning: 'Services it offers with a starting price.', how: 'Services listed', have: (f) => f.offerings },
  { id: 'a-patrons', name: 'Patrons', glyph: 'heart', hue: 'lime', tiers: [3, 15, 50, 150, 400],
    meaning: 'Different collectors who have paid it for work.', how: 'Different customers', have: (f) => f.customers },
];

const PINNED = ['v-trust', 'v-rated'];

/** A store's honours: Trusted and Top rated lead once earned, then by tier; locked last. */
export function serviceHonours(facts: ServiceFacts): (StickerView & { reached: number })[] {
  const defs = [...COMMON_HONOURS.slice(0, 2), ...(facts.kind === 'forwarder' ? FORWARDER_HONOURS : ARTIST_HONOURS), ...COMMON_HONOURS.slice(2)];
  return defs.map(({ have: measure, how, ...def }) => {
    const have = measure(facts);
    const { tier, reached, next } = honourTier(have, def.tiers);
    return { ...def, how: honourHow(how, def.tiers), tier, have, next, earned: tier > 0, reached };
  }).sort((a, b) => {
    const pin = (s: { id: string; earned: boolean }) => (s.earned && PINNED.includes(s.id) ? 0 : 1);
    return Number(b.earned) - Number(a.earned) || pin(a) - pin(b) || b.tier - a.tier;
  });
}

/* ── Quests ──────────────────────────────────────────────────────────── */

/** Kept on the store, beside its profile: which quests were collected, when. */
export interface ServiceGrowthState {
  claimed: Record<string, string>;
  /** XP from daily and weekly quests whose keys were tidied away, by area, so pruning never costs a level. */
  banked?: Partial<Record<ServiceArea, { xp: number; collected: number }>>;
}

export type ServiceQuestKind = 'daily' | 'weekly' | 'monthly' | 'milestone' | 'starter';
type Periodic = 'daily' | 'weekly' | 'monthly';
/** The same five areas as a shop's board; `sales` reads as Work for a store that sells a service. */
export type ServiceArea = 'reviews' | 'popularity' | 'sales' | 'marketing' | 'upkeep';
export const SERVICE_AREA_LABELS: Record<ServiceArea, string> = {
  reviews: 'Reviews', popularity: 'Popularity', sales: 'Work', marketing: 'Marketing', upkeep: 'Upkeep',
};
const UPKEEP_SHARE = 0.25;

/** What to press to work on a quest, in the console's own terms. */
export type ServiceQuestAction = 'requests' | 'quotes' | 'lots' | 'channel' | 'share' | 'settings' | 'routes' | 'services' | 'portfolio' | 'coach' | null;

export interface ServiceQuest {
  id: string;
  kind: ServiceQuestKind;
  area: ServiceArea;
  title: string;
  blurb: string;
  progress: number;
  goal: number;
  done: boolean;
  claimed: boolean;
  claimable: boolean;
  xp: number;
  action: ServiceQuestAction;
  step?: { index: number; of: number };
}

export interface ServiceQuestView {
  quests: ServiceQuest[];
  xp: number;
  areas: { area: ServiceArea; label: string; xp: number; collected: number }[];
  week: { delivered: number; goodReviews: number; booked: number };
}

interface PeriodicDef {
  key: string; kind: Periodic; area: ServiceArea; title: string; blurb: string; goal: number;
  action: ServiceQuestAction; only?: StoreKind; measure: (s: ServiceStamps, inPeriod: (at: string) => boolean, f: ServiceFacts) => number;
}
const within = (list: Stamp[], inPeriod: (at: string) => boolean) => list.filter((entry) => inPeriod(entry.at)).length;

const PERIODIC: readonly PeriodicDef[] = [
  // Daily
  { key: 'post1', kind: 'daily', area: 'marketing', title: 'Post an update today',
    blurb: 'A rate, a cut-off, a lot that landed, a finished piece - something in your channel today.',
    goal: 1, action: 'channel', measure: (s, p) => within(s.posts, p) },
  { key: 'book1', kind: 'daily', area: 'sales', title: 'Take a booking today',
    blurb: 'Any new request or paid link today counts.', goal: 1, action: 'requests', measure: (s, p) => within(s.booked, p) },
  { key: 'quote1', kind: 'daily', area: 'sales', title: 'Answer a quote today', only: 'forwarder',
    blurb: 'Send a rate on a custom quote somebody asked for.', goal: 1, action: 'quotes', measure: (s, p) => within(s.quotesSent, p) },
  { key: 'deliver1d', kind: 'daily', area: 'sales', title: 'Send a piece home today', only: 'artist',
    blurb: 'A commission or a service that reaches its owner today.', goal: 1, action: 'requests', measure: (s, p) => within(s.delivered, p) },
  // Weekly
  { key: 'good2', kind: 'weekly', area: 'reviews', title: '2 good ratings',
    blurb: '2 paying customers rate you 4 or 5 stars this week. Finish well, then ask.', goal: 2, action: 'requests', measure: (s, p) => within(s.goodReviews, p) },
  { key: 'rateback3', kind: 'weekly', area: 'reviews', title: 'Rate 3 customers back',
    blurb: 'Rate the customers whose jobs finished - it opens their rating of you too.', goal: 3, action: 'requests', measure: (s, p) => within(s.customersRated, p) },
  { key: 'deliver3', kind: 'weekly', area: 'sales', title: 'Deliver 3 jobs',
    blurb: '3 requests go all the way to delivered this week.', goal: 3, action: 'requests', measure: (s, p) => within(s.delivered, p) },
  { key: 'book3', kind: 'weekly', area: 'sales', title: '3 new bookings',
    blurb: '3 new requests or paid links this week.', goal: 3, action: 'share', measure: (s, p) => within(s.booked, p) },
  { key: 'quotes3', kind: 'weekly', area: 'sales', title: 'Answer 3 quotes', only: 'forwarder',
    blurb: 'Reply to 3 custom quote asks with a rate this week.', goal: 3, action: 'quotes', measure: (s, p) => within(s.quotesSent, p) },
  { key: 'lot1', kind: 'weekly', area: 'sales', title: 'Open a lot', only: 'forwarder',
    blurb: 'Put this week\'s parcels in a lot so customers can follow it to India.', goal: 1, action: 'lots', measure: (s, p) => within(s.lots, p) },
  { key: 'paid2', kind: 'weekly', area: 'sales', title: '2 paid pieces', only: 'artist',
    blurb: '2 portfolio pieces or commissions paid for this week.', goal: 2, action: 'portfolio', measure: (s, p) => within(s.pieces, p) },
  { key: 'follows3', kind: 'weekly', area: 'popularity', title: '3 new followers',
    blurb: '3 people follow your channel this week. Share your page where your customers are.', goal: 3, action: 'share', measure: (s, p) => within(s.follows, p) },
  { key: 'posts3', kind: 'weekly', area: 'marketing', title: 'Post 3 updates',
    blurb: '3 posts in your channel this week - rates, cut-offs, lots, finished work.', goal: 3, action: 'channel', measure: (s, p) => within(s.posts, p) },
  // Monthly
  { key: 'good8', kind: 'monthly', area: 'reviews', title: '8 good ratings',
    blurb: '8 four- or five-star ratings from paying customers this month.', goal: 8, action: 'requests', measure: (s, p) => within(s.goodReviews, p) },
  { key: 'deliver12', kind: 'monthly', area: 'sales', title: 'Deliver 12 jobs',
    blurb: '12 requests reach delivered this month.', goal: 12, action: 'requests', measure: (s, p) => within(s.delivered, p) },
  { key: 'lots4', kind: 'monthly', area: 'sales', title: 'Run 4 lots', only: 'forwarder',
    blurb: 'Open 4 lots this month - one a week keeps customers shipping with you.', goal: 4, action: 'lots', measure: (s, p) => within(s.lots, p) },
  { key: 'pieces5', kind: 'monthly', area: 'sales', title: '5 paid pieces', only: 'artist',
    blurb: '5 portfolio pieces or commissions paid for this month.', goal: 5, action: 'portfolio', measure: (s, p) => within(s.pieces, p) },
  { key: 'follows10', kind: 'monthly', area: 'popularity', title: '10 new followers',
    blurb: '10 people follow your channel this month.', goal: 10, action: 'share', measure: (s, p) => within(s.follows, p) },
  { key: 'clean', kind: 'monthly', area: 'reviews', title: 'A month with no dispute lost',
    blurb: 'Finish at least 3 jobs this month and lose no dispute.', goal: 3, action: 'requests',
    measure: (s, p, f) => (f.disputesLost === 0 ? within(s.delivered, p) : 0) },
];

interface StarterDef {
  key: string; area: ServiceArea; title: string; blurb: string; goal: number; action: ServiceQuestAction; only?: StoreKind; have: (f: ServiceFacts) => number;
}
const STARTERS: readonly StarterDef[] = [
  { key: 'logo', area: 'upkeep', title: 'Add a logo', blurb: 'The mark beside your name in search, chat and the channel.', goal: 1, action: 'settings', have: (f) => Number(f.setup.logo) },
  { key: 'cover', area: 'upkeep', title: 'Add a cover photo', blurb: 'The banner across the top of your page.', goal: 1, action: 'settings', have: (f) => Number(f.setup.cover) },
  { key: 'about', area: 'upkeep', title: 'Write your About', blurb: 'Where you work from, what you handle, how long you have done it.', goal: 1, action: 'settings', have: (f) => Number(f.setup.about) },
  { key: 'username', area: 'upkeep', title: 'Pick a username', blurb: 'So customers can find and message you as @you.', goal: 1, action: 'settings', have: (f) => Number(f.setup.username) },
  { key: 'payment', area: 'upkeep', title: 'Add payment details', blurb: 'UPI or bank details, so customers can pay you.', goal: 1, action: 'settings', have: (f) => Number(f.setup.payment) },
  { key: 'route', area: 'sales', title: 'List your first route', only: 'forwarder', blurb: 'A lane with a rate per kg - what customers book without asking.', goal: 1, action: 'routes', have: (f) => f.lanes },
  { key: 'cover1', area: 'sales', title: 'Offer transit cover', only: 'forwarder', blurb: 'A cover plan customers can add, free or paid.', goal: 1, action: 'routes', have: (f) => f.coverPlans },
  { key: 'service', area: 'sales', title: 'List your first service', only: 'artist', blurb: 'A repaint, a custom, a restoration - with a starting price.', goal: 1, action: 'services', have: (f) => f.offerings },
  { key: 'portfolio3', area: 'marketing', title: 'Show 3 pieces', only: 'artist', blurb: 'Collectors commission what they can see.', goal: 3, action: 'portfolio', have: (f) => f.portfolio },
  { key: 'post1', area: 'marketing', title: 'Post in your channel', blurb: 'Say hello, share your rates or your latest work.', goal: 1, action: 'channel', have: (f) => f.posts },
  { key: 'job1', area: 'sales', title: 'Deliver your first job', blurb: 'All the way to the customer having it.', goal: 1, action: 'requests', have: (f) => f.completed },
  { key: 'review1', area: 'reviews', title: 'Get your first good rating', blurb: 'Four or five stars from a customer who paid.', goal: 1, action: 'requests', have: (f) => f.goodReviews },
  { key: 'coachtip1', area: 'marketing', title: 'Act on a coach tip', blurb: 'Open the coach and press the button on one of its tips.', goal: 1, action: 'coach', have: (f) => f.coachTips },
];

interface LadderDef { key: string; name: string; area: ServiceArea; steps: number[]; only?: StoreKind; action: ServiceQuestAction; blurb: (n: number) => string; have: (f: ServiceFacts) => number }
const LADDERS: readonly LadderDef[] = [
  { key: 'delivered', name: 'Delivered', area: 'sales', steps: [1, 10, 25, 100, 250, 500], action: 'requests',
    blurb: (n) => (n === 1 ? 'Deliver your first job.' : `Deliver ${n} jobs in total.`), have: (f) => f.completed },
  { key: 'reviewed', name: 'Well reviewed', area: 'reviews', steps: [1, 5, 15, 40, 100], action: 'requests',
    blurb: (n) => `${n} four- or five-star rating${n === 1 ? '' : 's'} from paying customers.`, have: (f) => f.goodReviews },
  { key: 'trusted', name: 'Trusted', area: 'reviews', steps: [50, 80, 95], action: 'requests',
    blurb: (n) => `Reach a trust score of ${n}. It rises with good ratings and falls with lost disputes.`, have: (f) => f.trust },
  { key: 'fans', name: 'Following', area: 'popularity', steps: [10, 50, 250, 1000], action: 'share',
    blurb: (n) => `Reach ${n} followers.`, have: (f) => f.followers },
  { key: 'voice', name: 'Keeps you posted', area: 'marketing', steps: [1, 20, 100], action: 'channel',
    blurb: (n) => (n === 1 ? 'Post in your channel.' : `Post ${n} times in your channel.`), have: (f) => f.posts },
  { key: 'lots', name: 'Lot runner', area: 'sales', steps: [1, 10, 40, 120], only: 'forwarder', action: 'lots',
    blurb: (n) => (n === 1 ? 'Land your first lot in India.' : `Land ${n} lots.`), have: (f) => f.lotsLanded },
  { key: 'quotes', name: 'Quick quoter', area: 'sales', steps: [1, 10, 50, 150], only: 'forwarder', action: 'quotes',
    blurb: (n) => `Answer ${n} custom quote${n === 1 ? '' : 's'}.`, have: (f) => f.quotesSent },
  { key: 'kg', name: 'Heavy lifter', area: 'sales', steps: [50, 500, 2500, 10000], only: 'forwarder', action: 'requests',
    blurb: (n) => `Ship ${n} kg of customers' goods.`, have: (f) => Math.floor(f.kgShipped) },
  { key: 'commissions', name: 'Commissioned', area: 'sales', steps: [1, 5, 25, 100], only: 'artist', action: 'portfolio',
    blurb: (n) => (n === 1 ? 'Get your first commission.' : `${n} commissions paid for.`), have: (f) => f.commissions },
  { key: 'gallery', name: 'Gallery', area: 'marketing', steps: [3, 12, 30, 75], only: 'artist', action: 'portfolio',
    blurb: (n) => `Show ${n} pieces in your portfolio.`, have: (f) => f.portfolio },
  { key: 'honours', name: 'Honour roll', area: 'popularity', steps: [3, 10, 20, 30], action: null,
    blurb: (n) => `Earn ${n} honour tiers on your page.`, have: (f) => f.honourSteps ?? 0 },
  { key: 'year', name: 'Veteran', area: 'upkeep', steps: [90, 365, 1095], action: null,
    blurb: (n) => `Stay open ${n === 90 ? '3 months' : n === 365 ? 'a year' : '3 years'}.`, have: (f) => f.ageDays },
];

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const fits = (kind: StoreKind) => (def: { only?: StoreKind }) => !def.only || def.only === kind;

function xpOf(kind: ServiceQuestKind, area: ServiceArea, step = 0): number {
  if (kind === 'starter') return TASK_XP.starter;
  const base = kind === 'milestone' ? TIER_XP[step] ?? 0 : TASK_XP[kind];
  return area === 'upkeep' ? Math.round(base * UPKEEP_SHARE) : base;
}
function periodOf(kind: ServiceQuestKind, now: number): string {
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

/** The claim key a quest id is collected under now: its id and period. */
export function serviceClaimKey(id: string, now: number = Date.now()): string | null {
  const [kind] = id.split(':') as [ServiceQuestKind];
  if (!['daily', 'weekly', 'monthly', 'milestone', 'starter'].includes(kind)) return null;
  return `${id}:${periodOf(kind, now)}`;
}

export function serviceQuests(facts: ServiceFacts, stamps: ServiceStamps, stored: ServiceGrowthState | null | undefined, now: number = Date.now()): ServiceQuestView {
  const claimed = stored?.claimed ?? {};
  const fit = fits(facts.kind);
  const quests: ServiceQuest[] = [];
  const push = (q: Omit<ServiceQuest, 'done' | 'claimed' | 'claimable'>) => {
    const done = q.progress >= q.goal;
    const was = Boolean(claimed[`${q.id}:${periodOf(q.kind, now)}`]);
    quests.push({ ...q, progress: Math.min(q.progress, q.goal), done, claimed: was, claimable: done && !was });
  };
  for (const def of STARTERS.filter(fit)) {
    push({ id: `starter:${def.key}`, kind: 'starter', area: def.area, title: def.title, blurb: def.blurb, goal: def.goal,
      progress: def.have(facts), xp: xpOf('starter', def.area), action: def.action });
  }
  for (const def of PERIODIC.filter(fit)) {
    push({ id: `${def.kind}:${def.key}`, kind: def.kind, area: def.area, title: def.title, blurb: def.blurb, goal: def.goal,
      progress: def.measure(stamps, inPeriodOf(def.kind, now), facts), xp: xpOf(def.kind, def.area), action: def.action });
  }
  for (const ladder of LADDERS.filter(fit)) {
    // The first step not yet collected is the one on the board.
    const index = ladder.steps.findIndex((_, i) => !claimed[`milestone:${ladder.key}:${i}:once`]);
    if (index < 0) continue;
    const goal = ladder.steps[index]!;
    push({ id: `milestone:${ladder.key}:${index}`, kind: 'milestone', area: ladder.area, title: `${ladder.name} ${ROMAN[index] ?? index + 1}`,
      blurb: ladder.blurb(goal), goal, progress: ladder.have(facts), xp: xpOf('milestone', ladder.area, index), action: ladder.action,
      step: { index: index + 1, of: ladder.steps.length } });
  }
  const areas = serviceAreas(facts.kind, stored, facts);
  const week = inPeriodOf('weekly', now);
  return {
    quests,
    xp: areas.reduce((sum, area) => sum + area.xp, 0),
    areas,
    week: { delivered: within(stamps.delivered, week), goodReviews: within(stamps.goodReviews, week), booked: within(stamps.booked, week) },
  };
}

/** XP each area's collected quests are worth. */
export function serviceAreas(kind: StoreKind, stored: ServiceGrowthState | null | undefined, _facts?: ServiceFacts): ServiceQuestView['areas'] {
  const totals = new Map<ServiceArea, { xp: number; collected: number }>();
  const areaOf = areaIndex();
  for (const [area, row] of Object.entries(stored?.banked ?? {}) as [ServiceArea, { xp: number; collected: number }][]) {
    totals.set(area, { ...row });
  }
  for (const key of Object.keys(stored?.claimed ?? {})) {
    const found = claimWorth(key, areaOf);
    if (!found) continue;
    const row = totals.get(found.area) ?? { xp: 0, collected: 0 };
    totals.set(found.area, { xp: row.xp + found.xp, collected: row.collected + 1 });
  }
  void kind;
  return (['reviews', 'popularity', 'sales', 'marketing', 'upkeep'] as const)
    .map((area) => ({ area, label: SERVICE_AREA_LABELS[area], ...(totals.get(area) ?? { xp: 0, collected: 0 }) }));
}

function claimWorth(key: string, areaOf: Map<string, ServiceArea>): { area: ServiceArea; xp: number } | null {
  const id = key.slice(0, key.lastIndexOf(':'));
  const area = areaOf.get(id);
  if (!area) return null;
  const [kind, , step] = id.split(':') as [ServiceQuestKind, string, string?];
  return { area, xp: xpOf(kind, area, kind === 'milestone' ? Number(step) : 0) };
}

function areaIndex(): Map<string, ServiceArea> {
  const areaOf = new Map<string, ServiceArea>();
  for (const def of STARTERS) areaOf.set(`starter:${def.key}`, def.area);
  for (const def of PERIODIC) areaOf.set(`${def.kind}:${def.key}`, def.area);
  for (const ladder of LADDERS) ladder.steps.forEach((_, i) => areaOf.set(`milestone:${ladder.key}:${i}`, ladder.area));
  return areaOf;
}

/** Collect one quest, or every one that is ready. Returns the new state and what it paid, or null if nothing was ready. */
export function claimServiceQuests(view: ServiceQuestView, stored: ServiceGrowthState | null | undefined, which: string | 'all', now: number = Date.now()):
  { state: ServiceGrowthState; gained: { xp: number; quests: number } } | null {
  const ready = view.quests.filter((q) => q.claimable && (which === 'all' || q.id === which));
  if (ready.length === 0) return null;
  const state: ServiceGrowthState = { claimed: { ...(stored?.claimed ?? {}) }, banked: { ...(stored?.banked ?? {}) } };
  const areaOf = areaIndex();
  const at = new Date(now).toISOString();
  for (const q of ready) state.claimed[`${q.id}:${periodOf(q.kind, now)}`] = at;
  // Old daily and weekly keys stop mattering once their period is over; keep the record small.
  const cutoff = now - 70 * 86_400_000;
  for (const [key, when] of Object.entries(state.claimed)) {
    if ((key.startsWith('daily:') || key.startsWith('weekly:')) && Date.parse(when) < cutoff) {
      const worth = claimWorth(key, areaOf);
      if (worth) {
        const row = state.banked![worth.area] ?? { xp: 0, collected: 0 };
        state.banked![worth.area] = { xp: row.xp + worth.xp, collected: row.collected + 1 };
      }
      delete state.claimed[key];
    }
  }
  return { state, gained: { xp: ready.reduce((sum, q) => sum + q.xp, 0), quests: ready.length } };
}

/** Level from XP alone, for places that only need a number. */
export const serviceLevelFor = levelFor;

/**
 * How long a store usually takes to answer, in words a customer reads at a
 * glance: "Under 1 hr", "~3 hrs", "~2 days". The median, so one slow week does
 * not define a store; "—" until there is anything to measure.
 */
export function replyTimeWords(minutes: readonly number[]): string {
  if (minutes.length === 0) return '—';
  const sorted = [...minutes].sort((a, b) => a - b);
  const mid = sorted.length % 2 ? sorted[(sorted.length - 1) / 2]! : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2;
  if (mid < 60) return 'Under 1 hr';
  const hours = Math.round(mid / 60);
  if (hours < 24) return `~${hours} hr${hours === 1 ? '' : 's'}`;
  const days = Math.round(mid / 1440);
  return `~${days} day${days === 1 ? '' : 's'}`;
}
