/**
 * What the catalog is made of, and how it is narrowed.
 *
 * Two vocabularies, deliberately separate. A *category* says what the thing
 * is - a figure, a pair of sneakers - and is chosen by the seller when they
 * list it. A *kind* says how it is being sold - already in hand, still being
 * pooled into a pre-order, sold as one assorted lot - and is derived from the
 * listing rather than typed.
 *
 * Buyers narrow by both, and they are not interchangeable: "sneakers" and
 * "pre-orders" answer different questions, and a single flat chip row that
 * mixes them makes both harder to read.
 */
import { CATEGORY_SPECS, canonicalCategory } from './category-specs.js';
import { clockEndsAt } from './preorder.js';
import type { PreOrder } from './models.js';

/**
 * The categories a seller may choose from.
 *
 * A fixed list rather than free text: a catalog where one seller writes
 * "Gunpla", another "Model kits" and a third "model kit" has three categories
 * with a third of the stock each, and every filter built on it is wrong. Kept
 * deliberately short - the fine distinctions belong in the title and the tags,
 * which is what search reads.
 */
export const CATEGORIES: readonly string[] = CATEGORY_SPECS.map((spec) => spec.name);
export type Category = string;

/**
 * Whether a category name is one this catalog knows: what the create route and
 * the filters check against.
 */
export function isKnownCategory(name: string | undefined | null): boolean {
  return canonicalCategory(name) !== undefined;
}

// The per-category questions live beside the list and are re-exported so every
// caller that already reaches for `@shared/catalog` finds them there.
export * from './category-specs.js';

/**
 * A broad heading, and the categories that sit under it.
 *
 * The top row of the buy page. Thirteen tags is a list to read; seven headings
 * is a choice to make, and on a phone the difference is whether the row fits. The
 * `members` array is what the filter actually matches on, so a heading is a
 * shorthand for a set of categories rather than a second field on the row -
 * nothing has to be migrated, and a category can be re-housed by editing this
 * file.
 */
export interface CategoryGroup {
  id: string;
  label: string;
  /**
   * A glyph, not an icon set: one character costs nothing to ship.
   *
   * Kept as the fallback and for anywhere text-only. The buy page draws these
   * as vectors instead, because a colour emoji is a different typeface on
   * every platform and lands as somebody else's palette in the one row that
   * is supposed to introduce ours.
   */
  glyph: string;
  /**
   * Which brand hue this heading owns.
   *
   * Presentational, and here rather than in the app so the rail, the chips on
   * a listing and any future category page all reach for the same answer. A
   * heading keeps its colour everywhere, which is what makes it learnable.
   */
  hue: 'violet' | 'coral' | 'aqua' | 'blue' | 'pink' | 'lime';
  members: readonly string[];
}

export const CATEGORY_GROUPS: readonly CategoryGroup[] = [
  {
    id: 'figures',
    label: 'Figures',
    glyph: '🧸',
    hue: 'violet',
    members: ['Figures', 'Anime merch', 'Collectibles'],
  },
  { id: 'models', label: 'Model kits', glyph: '🤖', hue: 'aqua', members: ['Model kits'] },
  { id: 'cards', label: 'Cards', glyph: '🃏', hue: 'pink', members: ['Trading cards'] },
  { id: 'wear', label: 'Sneakers & wear', glyph: '👟', hue: 'lime', members: ['Sneakers', 'Streetwear'] },
  // The ids `tech`, `beauty` and `home` stay: they are in links people have already shared.
  { id: 'tech', label: 'Gaming', glyph: '🎮', hue: 'violet', members: ['Games & consoles'] },
  { id: 'electronics', label: 'Electronics', glyph: '🎧', hue: 'blue', members: ['Electronics'] },
  { id: 'beauty', label: 'Beauty', glyph: '💄', hue: 'coral', members: ['Beauty'] },
  { id: 'bags', label: 'Bags', glyph: '👜', hue: 'pink', members: ['Bags & watches'] },
  { id: 'books', label: 'Books', glyph: '📚', hue: 'lime', members: ['Books & manga'] },
  { id: 'home', label: 'Home', glyph: '🪴', hue: 'aqua', members: ['Home & decor'] },
];

/** The categories under one heading, or an empty list for an unknown one. */
export function categoriesIn(groupId: string): readonly string[] {
  return CATEGORY_GROUPS.find((group) => group.id === groupId)?.members ?? [];
}

/**
 * How a listing is being sold - the second row of chips.
 *
 * `all` is a real member rather than the absence of one so the row always has
 * something switched on: a filter row where nothing is selected reads as
 * broken, and "All" is the honest name for what you are looking at.
 */
export const CATALOG_KINDS = ['all', 'pre_order', 'mixed_lot', 'in_hand'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

export const CATALOG_KIND_LABELS: Record<CatalogKind, string> = {
  all: 'All',
  pre_order: 'Pre-orders',
  mixed_lot: 'Mixed lots',
  in_hand: 'In hand',
};

/**
 * How the results are ordered.
 *
 * Four, all of them over a field every listing carries. "Closing soon" is
 * deliberately absent: it only means anything for a pre-order, and a sort that
 * quietly hides two thirds of the catalog is a filter wearing a sort's clothes.
 * Urgency on this marketplace belongs to the fill meter, which counts real
 * shortfalls against a real cutoff.
 */
export const CATALOG_SORTS = ['newest', 'price_asc', 'price_desc', 'popular'] as const;
// "popular" orders by `popularity` below: views and saves, not sales.
export type CatalogSort = (typeof CATALOG_SORTS)[number];

export const CATALOG_SORT_LABELS: Record<CatalogSort, string> = {
  newest: 'Newest',
  price_asc: 'Cheapest first',
  price_desc: 'Dearest first',
  popular: 'Popularity',
};

/** What popularity reads: attention, never sales. */
interface PopularityShape {
  viewCount?: number;
  likeCount?: number;
}

/**
 * How much attention a listing is getting: every view counts once and every
 * save ten times, because a save is somebody deciding they want it.
 *
 * Deliberately not sales. Something can be wanted by a lot of people before
 * anyone has bought it, and a listing with one unit left would otherwise never
 * look popular however many people are watching it.
 */
export function popularity(listing: PopularityShape): number {
  return (listing.viewCount ?? 0) + (listing.likeCount ?? 0) * 10;
}

/** The score a listing has to reach before it is called "in demand". */
export const IN_DEMAND_SCORE = 300;

export function isInDemand(listing: PopularityShape): boolean {
  return popularity(listing) >= IN_DEMAND_SCORE;
}

/** How far ahead a timer has to end for the listing to count as ending soon. */
export const ENDING_SOON_HOURS = 7 * 24;

type Timed = { expiresAt?: string | null; preOrder?: PreOrder | null };

/**
 * Hours until a listing's clock runs out, or null when it has no timer or it
 * already ended. A pre-order's clock is its booking cutoff (see clockEndsAt).
 */
export function hoursToEnd(listing: Timed, now: number = Date.now()): number | null {
  const end = clockEndsAt(listing, now);
  if (end === null) return null;
  const left = (end - now) / 3_600_000;
  return left > 0 ? left : null;
}

export function isEndingSoon(listing: Timed, now: number = Date.now()): boolean {
  const left = hoursToEnd(listing, now);
  return left !== null && left <= ENDING_SOON_HOURS;
}

/** What a listing needs to carry for a kind to match it. */
interface KindShape {
  preOrder: unknown;
  bundle?: boolean;
  sourcing: string;
}

/**
 * Whether one listing belongs to one kind.
 *
 * Shared rather than written twice because the in-memory store filters in
 * JavaScript and Cosmos filters in SQL, and two implementations of the same
 * rule drift the moment one of them is edited. The SQL mirrors this function
 * clause for clause; this is the definition.
 */
export function matchesKind(listing: KindShape, kind: string | undefined): boolean {
  switch (kind) {
    case 'pre_order':
      return listing.preOrder !== null && listing.preOrder !== undefined;
    case 'mixed_lot':
      return listing.bundle === true;
    case 'in_hand':
      // Moving an item into or out of a lot moves its sourcing with it, so the
      // field alone answers whether it ships from the seller's shelf today.
      return listing.sourcing === 'in_hand';
    // 'in_stock' is the name the first version of the buy page used. Kept
    // because it is in links people have already shared.
    case 'in_stock':
      return listing.preOrder === null || listing.preOrder === undefined;
    default:
      return true;
  }
}

/** What a free-text search reads. */
interface SearchShape {
  title: string;
  description: string;
  category: string;
  tags: readonly string[];
}

/**
 * The words a search term is made of, lower-cased.
 *
 * Capped, because each word is a clause in the Cosmos query: a pasted
 * paragraph should narrow by its first few words rather than build a
 * statement nobody can afford to run.
 */
export const MAX_SEARCH_WORDS = 8;

export function searchWords(term: string): string[] {
  return term.trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, MAX_SEARCH_WORDS);
}

/**
 * Whether a listing answers a search term.
 *
 * Every word must appear in one of the title, description, category or a
 * tag, so extra words narrow rather than widen - "frieren nendoroid" should
 * not return every Nendoroid ever listed. Cosmos asks the same question in
 * SQL, one clause per word over the same four fields; this is the definition.
 */
export function matchesSearch(listing: SearchShape, term: string): boolean {
  const words = searchWords(term);
  if (words.length === 0) return true;
  const fields = [listing.title, listing.description, listing.category, ...listing.tags].map((field) => field.toLowerCase());
  return words.every((word) => fields.some((field) => field.includes(word)));
}

/**
 * How many typos a search word may carry and still find what it meant: none
 * for short words, where one slip is a different word ("cat" and "car"), one
 * from four letters, two from eight. Looser, asked only when that found
 * nothing, two from six letters - "godzla" is two letters short of Godzilla.
 */
function typosAllowed(word: string, looser: boolean): number {
  if (word.length < 4) return 0;
  return word.length >= (looser ? 6 : 8) ? 2 : 1;
}

/**
 * Whether `a` is within `max` edits (insert, delete, swap a letter, or swap
 * two neighbours) of `b`. Gives up as soon as no cell of a row is within
 * reach, so a long word that is nothing alike costs a row or two.
 */
function withinEdits(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let cell = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cell = Math.min(cell, before[j - 2]! + 1);
      current.push(cell);
      best = Math.min(best, cell);
    }
    if (best > max) return false;
    before = previous;
    previous = current;
  }
  return previous[b.length]! <= max;
}

/**
 * Whether a listing answers a search term typed with a slip or two -
 * "godzila" for Godzilla, "nendroid" for Nendoroid.
 *
 * Every word still has to be found, as in matchesSearch; a word is found when
 * it appears outright, or is a few edits from a word in the title,
 * description, category or a tag, or from the start of one (so a half-typed
 * "godzil" still finds "godzilla"). Only asked once the exact search found
 * nothing, over a capped slice of the catalogue, so it runs in JavaScript on
 * both stores rather than in SQL. `looser` allows a second slip in words of
 * six letters or more: for when the stricter pass found nothing, since asked
 * first it would bury a one-slip match among words that only look alike.
 */
export function matchesSearchLoosely(listing: SearchShape, term: string, looser = false): boolean {
  const words = searchWords(term);
  if (words.length === 0) return true;
  const fields = [listing.title, listing.description, listing.category, ...listing.tags].map((field) => field.toLowerCase());
  const tokens = [...new Set(fields.flatMap((field) => field.split(/[^\p{L}\p{N}]+/u)).filter(Boolean))];
  return words.every((word) => {
    if (fields.some((field) => field.includes(word))) return true;
    const max = typosAllowed(word, looser);
    if (max === 0) return false;
    return tokens.some((token) => withinEdits(word, token, max)
      || (token.length > word.length && withinEdits(word, token.slice(0, word.length), max)));
  });
}

/**
 * The lowest price an item may be listed at, in paise: one rupee.
 *
 * Nothing is listed for nothing. A price that rounds to zero rupees on the
 * card reads as free, so the floor is a whole rupee rather than one paisa.
 */
export const MIN_PRICE_MINOR = 100;

/** A submitted price as paise, or null when it is not one an item may be listed at. */
export function listablePrice(value: unknown): number | null {
  const paise = Math.round(Number(value));
  return Number.isFinite(paise) && paise >= MIN_PRICE_MINOR && paise <= MAX_PRICE_MINOR ? paise : null;
}

/**
 * The most an item may be listed at: ₹1 crore. Far above anything a
 * collectable sells for here, and low enough that a slipped thumb adding four
 * zeros is caught at publishing rather than at somebody's checkout.
 */
export const MAX_PRICE_MINOR = 1_00_00_000_00;

/** The refusal for a price outside the two limits, in the seller's words. */
export const PRICE_RANGE_MESSAGE = 'Enter a price between ₹1 and ₹1,00,00,000.';

/** A price ceiling from a query string, or undefined for none: zero or less is no ceiling. */
export function priceCeiling(value: string | null | undefined): number | undefined {
  const paise = Number(value);
  return Number.isFinite(paise) && paise > 0 ? paise : undefined;
}

interface FreshnessShape {
  createdAt: string;
  bumpedAt?: string | null;
  sellerId: string;
}

/**
 * How long a bump keeps an item at the top. After that it goes back to where
 * it was listed: a bump is a day in the spotlight, not a new listing date.
 */
export const BUMP_TOP_MS = 24 * 3_600_000;

/**
 * When an item last came to the top: a bump from the last 24 hours, or when
 * it was listed. Editing never moves it - only `createdAt` and a recent
 * `bumpedAt` count, and an edit changes neither.
 */
export function freshness(listing: FreshnessShape, now = Date.now()): string {
  const bumped = listing.bumpedAt && listing.bumpedAt > listing.createdAt
    && now - Date.parse(listing.bumpedAt) < BUMP_TOP_MS ? listing.bumpedAt : null;
  return bumped ?? listing.createdAt;
}

/**
 * The "newest" order of the Buy tab: whatever went up most recently leads,
 * whether it was just listed or bumped in the last day. The same for every
 * reader - following a shop does not push its older stock above a new listing.
 */
export function newestOrder(a: FreshnessShape, b: FreshnessShape): number {
  const now = Date.now();
  return freshness(b, now).localeCompare(freshness(a, now));
}
