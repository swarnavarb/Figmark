import type { ModerationMark } from './moderation.js';
import type { GuessView } from './play.js';
import type { ReferralView } from './referral.js';
/**
 * Reactions, comments, shares and polls on a post: the wire shapes and rules.
 *
 * Kept apart from the Post model because they are one feature with its own
 * vocabulary, and both sides need the same list of reactions, the same caps and
 * the same idea of what a comment thread looks like. A reaction the API accepts
 * and the app has no face for would be a count nobody can explain.
 */

/** The reactions on offer. Order is the order the picker shows them in. */
export const REACTIONS = ['love', 'fire', 'haha', 'wow', 'sad', 'clap'] as const;
export type ReactionKind = (typeof REACTIONS)[number];

/** What each reaction looks like and is called, for the picker and the list. */
export const REACTION_META: Record<ReactionKind, { emoji: string; label: string }> = {
  love: { emoji: '❤️', label: 'Love' },
  fire: { emoji: '🔥', label: 'Fire' },
  haha: { emoji: '😂', label: 'Haha' },
  wow: { emoji: '😮', label: 'Wow' },
  sad: { emoji: '😢', label: 'Sad' },
  clap: { emoji: '👏', label: 'Applause' },
};

export function isReaction(value: unknown): value is ReactionKind {
  return typeof value === 'string' && (REACTIONS as readonly string[]).includes(value);
}

/**
 * The colour a short text post can be set on.
 *
 * Named after the gradients the design system already owns, so a vibe post is
 * Figmark's colours rather than whatever somebody picked from a wheel.
 */
export const VIBES = ['hero', 'cool', 'blue', 'warm', 'sea', 'play'] as const;
export type Vibe = (typeof VIBES)[number];

export function isVibe(value: unknown): value is Vibe {
  return typeof value === 'string' && (VIBES as readonly string[]).includes(value);
}

/** A vibe only suits a line or two; past this it is a wall of text on a poster. */
export const VIBE_MAX_CHARS = 160;

/** Caps, enforced by the API and shown by the app before it asks. */
export const POST_MAX_PHOTOS = 10;
export const COMMENT_MAX_CHARS = 1000;
/** A post is one document; its conversation cannot grow without bound. */
export const POST_MAX_COMMENTS = 500;
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 6;
export const POLL_OPTION_MAX_CHARS = 60;

/**
 * How a poll is drawn. One poll underneath - answers and voters - and four
 * faces for it:
 *
 * - text: answers as bars;
 * - photo: every answer a picture, in a grid;
 * - versus: two pictures side by side with a VS between them;
 * - rating: one photo, rated one to five stars.
 *
 * Absent on polls written before there was a choice: those are text, or
 * versus when the post is a debate.
 */
export const POLL_STYLES = ['text', 'photo', 'versus', 'rating'] as const;
export type PollStyle = (typeof POLL_STYLES)[number];

export function isPollStyle(value: unknown): value is PollStyle {
  return typeof value === 'string' && (POLL_STYLES as readonly string[]).includes(value);
}

/** A rating poll's answers: one star to five, always these five. */
export const RATING_LABELS = ['1', '2', '3', '4', '5'] as const;

/* ── As stored, on the post ─────────────────────────────────────────────── */

/**
 * Who is doing something: a person, or a shop somebody speaks for.
 *
 * One account can react as itself and again as the shop it runs, and those are
 * two reactions from two voices - which is the whole point of letting people
 * choose. So everything that counts "one per person" counts one per actor, and
 * this is the key it counts by.
 */
export function actorKey(userId: string, asStore: string | null | undefined): string {
  return asStore ? `store:${asStore}` : userId;
}

/** One actor's reaction. One per actor: reacting again changes it. */
export interface StoredReaction {
  /** Whoever pressed it, for the record; the actor is `asStore` when set. */
  userId: string;
  /** The shop it was given as. Absent or null: given as the person. */
  asStore?: string | null;
  kind: ReactionKind;
  at: string;
}

export const reactionActor = (reaction: StoredReaction): string => actorKey(reaction.userId, reaction.asStore);

/**
 * A comment, or a reply to one.
 *
 * Replies are one level deep: a reply to a reply is filed under the same
 * top-level comment and names who it answers. Deeper nesting reads as a
 * staircase on a phone and nobody follows it past the third step.
 */
export interface StoredComment {
  id: string;
  authorId: string;
  /** Snapshot, as a post keeps the name it was written under. */
  authorName: string;
  body: string;
  /** The top-level comment this sits under, or null for a top-level one. */
  parentId: string | null;
  /** Who a reply is answering, when it is a reply to a reply. */
  replyToName?: string | null;
  /** The shop it was written as. Absent or null: written as the person. */
  asStore?: string | null;
  /**
   * In a debate: the side the writer had voted for when they wrote it, so the
   * argument reads as Team A and Team B. Taken from their vote, never sent.
   */
  side?: string | null;
  /** Actor keys - see `actorKey` - so a shop's like and its owner's are two likes. */
  likedBy: string[];
  createdAt: string;
}

export interface StoredPollOption {
  id: string;
  label: string;
  voterIds: string[];
  /** The answer's own picture, on a photo or versus poll. */
  photoUrl?: string | null;
  /** The item on Figmark the answer is, so voters can go and buy their pick. */
  listingId?: string | null;
}

/**
 * Store credit for everybody who voted for the winning answer, once the poll
 * closes: a shop thanking the people who told it what they wanted. Paid into
 * each voter's wallet, spendable at that shop only. Figmark holds nothing.
 */
export interface VoterReward {
  storeId: string;
  storeName: string;
  amountMinor: number;
  /** The most voters it is paid to, earliest first, so a shop knows its cost up front. */
  maxVoters: number;
  /** Set once paid, with how many it reached. */
  paidAt?: string | null;
  paidCount?: number;
  /** Who it goes to, decided with `paidAt`. */
  paidTo?: string[];
  terms?: string | null;
}

export interface StoredPoll {
  options: StoredPollOption[];
  /** When voting stops. Null runs until the post goes. */
  closesAt: string | null;
  style?: PollStyle;
  /** Times somebody moved their vote to another answer: "12 changed their mind". */
  switches?: number;
  /** A shop asking its buyers what it should stock next; its results feed the shop's console. */
  stock?: boolean;
  /** What the shop listed from it, answer by answer: the voters had first dibs. */
  stocked?: { optionId: string | null; listingId: string; at: string }[];
  reward?: VoterReward | null;
}

/**
 * What a tagged piece in a collection photo is to whoever took the photo.
 *
 * Three answers, because they are three different invitations: "I have this"
 * starts a conversation, "I want this" is demand a seller can read, and "this
 * one is for sale" is a way to buy it.
 */
export const HOTSPOT_STATUSES = ['owned', 'wishlist', 'for_sale'] as const;
export type HotspotStatus = (typeof HOTSPOT_STATUSES)[number];

export const HOTSPOT_LABELS: Record<HotspotStatus, string> = {
  owned: 'In collection',
  wishlist: 'Wishlist',
  for_sale: 'For sale',
};

/** Most tags on one flex: past this a shelf photo is all dots and no shelf. */
export const FLEX_MAX_HOTSPOTS = 12;
export const HOTSPOT_LABEL_MAX_CHARS = 48;

/**
 * One tagged piece in a collection photo.
 *
 * `x` and `y` are fractions of the photo's width and height, so the dot stays
 * on the piece at any size the photo is drawn.
 */
export interface PostHotspot {
  /** Which of the post's photos, by position. */
  photo: number;
  x: number;
  y: number;
  label: string;
  status: HotspotStatus;
  /** The item on Figmark, when it is one. */
  listingId: string | null;
}

/** A collection flex: photos of a shelf, with its pieces tagged. */
export interface PostFlex {
  hotspots: PostHotspot[];
}

/** Who made the best case in a debate: the most-liked comment, or the shop's pick. */
export interface DebateBest {
  userId: string;
  name: string;
  commentId: string;
  side: string | null;
}

/**
 * A shop's prize on a debate it started: store credit for the best argument.
 * Never for being on the winning side - that is luck, and a prize for luck
 * makes people pile onto whichever side is ahead.
 */
export interface DebatePrize {
  storeId: string;
  storeName: string;
  amountMinor: number;
  /** The shop picks, or the most-liked argument wins when the debate closes. */
  judge: 'store' | 'likes';
  terms?: string | null;
}

/**
 * A side-by-side debate: the post's two photos are A and B, its poll's two
 * answers name them, and each side may point at an item on Figmark so the
 * argument ends somewhere it can be bought.
 */
export interface PostDebate {
  listingIds: [string | null, string | null];
  prize?: DebatePrize | null;
  /** Set when it is decided: on close for most-liked, on the shop's pick otherwise. */
  best?: DebateBest | null;
}

/**
 * Asked to be blurred until tapped: a spoiler for a show or a set people have
 * not opened yet, or something some readers would rather not see in passing.
 */
export const POST_BLURS = ['spoiler', 'sensitive'] as const;
export type PostBlur = (typeof POST_BLURS)[number];
export const BLUR_LABELS: Record<PostBlur, string> = { spoiler: 'Spoiler', sensitive: 'Sensitive' };
export const isBlur = (value: unknown): value is PostBlur => POST_BLURS.includes(value as PostBlur);

/**
 * Two photos read as one: drag the line to see before against after - a
 * repaint, a custom, a figure out of its box.
 */
export const COMPARE_KINDS = ['before_after', 'unboxing'] as const;
export type CompareKind = (typeof COMPARE_KINDS)[number];
export const COMPARE_DEFAULTS: Record<CompareKind, [string, string]> = {
  before_after: ['Before', 'After'],
  unboxing: ['In the box', 'Out of the box'],
};
export const COMPARE_LABEL_MAX = 24;
export const isCompareKind = (value: unknown): value is CompareKind => COMPARE_KINDS.includes(value as CompareKind);

export interface PostCompare {
  kind: CompareKind;
  /** What the first and the second photo are. */
  labels: [string, string];
}

/**
 * A question: the comments are its answers, and whoever asked marks the one
 * that answered it. That answer reads first, and its writer is credited.
 */
export interface PostQuestion {
  acceptedId: string | null;
  acceptedAt?: string | null;
  /** People already credited for an answer here, so changing the pick never counts twice. */
  credited?: string[];
}

/** Most photos on a shelf tour picked from a collection. */
export const SHELF_TOUR_MAX = 10;

/** A post that is somebody else's post, passed on. */
export interface RepostRef {
  postId: string;
  channelId: string;
}

/* ── As the app reads them ─────────────────────────────────────────────── */

/** A voice the viewer may use: themselves, or a shop they may post for. */
export interface SocialIdentity {
  /** The shop's owner id, or null for the person. */
  storeId: string | null;
  name: string;
  handle: string | null;
}

/** Somebody named on a screen, and the page their name opens. */
export interface SocialParty {
  name: string;
  handle: string | null;
}

export interface ReactionSummary {
  total: number;
  /** Only the reactions somebody used, most used first. */
  counts: { kind: ReactionKind; count: number }[];
  mine: ReactionKind | null;
  /** A name or two, for "Meera and 23 others". */
  names: string[];
}

export interface PollView {
  options: { id: string; label: string; votes: number; photoUrl?: string | null; listingId?: string | null }[];
  total: number;
  /** Which option this viewer picked; null until they vote. */
  myVote: string | null;
  closesAt: string | null;
  closed: boolean;
  style?: PollStyle;
  switches?: number;
  stock?: boolean;
  /** On a stock poll: the answers the shop has listed (null: one listed for the whole poll). */
  stocked?: (string | null)[];
  reward?: { amountMinor: number; maxVoters: number; storeName: string; paidCount?: number | null; terms?: string | null } | null;
}

/** The mean of a rating poll's stars, one decimal; null before anybody rated. */
export function ratingOf(poll: Pick<PollView, 'options' | 'total'>): number | null {
  if (poll.total === 0) return null;
  const sum = poll.options.reduce((all, option) => all + Number(option.label) * option.votes, 0);
  return Math.round((sum / poll.total) * 10) / 10;
}

export interface CommentView {
  id: string;
  author: SocialParty;
  authorName: string;
  body: string;
  parentId: string | null;
  replyToName: string | null;
  likeCount: number;
  likedByMe: boolean;
  /** Whether this viewer may delete it: the one who wrote it, or the post's author. */
  canDelete: boolean;
  createdAt: string;
  /** Whether this viewer wrote it: their report button asks for validation, not a dispute. */
  mine?: boolean;
  /** In a debate, the side the writer was on. */
  side?: string | null;
  /** Disputed, validated, or waiting on an operator (shared/moderation.ts). */
  moderation?: ModerationMark;
  /** On a question: the answer its asker marked. */
  accepted?: boolean;
}

/** A top-level comment and its replies, oldest reply first. */
export interface CommentThread extends CommentView {
  replies: CommentView[];
}

/** Everything about a post that is not the post: who reacted, who replied. */
export interface PostSocial {
  reactions: ReactionSummary;
  commentCount: number;
  /** The liveliest comment or two, so a feed shows there is a conversation. */
  preview: CommentView[];
  shareCount: number;
  poll: PollView | null;
  /** Whether this viewer wrote it, and so may delete it. */
  mine: boolean;
  /** A guess-the-price, as far as this viewer may see it. */
  guess?: GuessView | null;
  /** Spread the word, as far as this viewer may see it. */
  referral?: ReferralView | null;
  /**
   * Whether this viewer runs the post's game: wrote it, or speaks for the shop
   * whose post it is - the one who shortlists, picks winners and judges.
   */
  host?: boolean;
  /** Whether you look after the shop channel this post is in, so you may take it down. */
  runs?: boolean;
}

/** One row in "who reacted". */
export interface ReactorRow {
  party: SocialParty;
  kind: ReactionKind;
  at: string;
}

/**
 * The reaction summary from the stored list.
 *
 * Shared so an optimistic update in the app and the answer from the API are
 * computed the same way, and the count never jumps when the answer lands.
 */
/**
 * Whole percentages for a split that add up to exactly 100 (or are all 0 when
 * nobody voted): each share is rounded down, and the points left over go to
 * the largest remainders. Rounding each share alone can show 63% and 38%.
 */
export function percentages(counts: readonly number[]): number[] {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total <= 0) return counts.map(() => 0);
  const exact = counts.map((count) => (count * 100) / total);
  const shares = exact.map(Math.floor);
  let left = 100 - shares.reduce((sum, share) => sum + share, 0);
  const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    shares[index]! += 1;
    left -= 1;
  }
  return shares;
}

export function summarise(
  reactions: readonly StoredReaction[],
  viewerKey: string | null,
  nameOf: (actor: StoredReaction) => string | null = () => null,
): ReactionSummary {
  const tally = new Map<ReactionKind, number>();
  for (const reaction of reactions) tally.set(reaction.kind, (tally.get(reaction.kind) ?? 0) + 1);
  const counts = [...tally.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || REACTIONS.indexOf(a.kind) - REACTIONS.indexOf(b.kind));
  const newest = [...reactions].sort((a, b) => (a.at < b.at ? 1 : -1));
  // Others only: the viewer's own reaction is said as "You", not by name too.
  const names = newest
    .filter((reaction) => reactionActor(reaction) !== viewerKey)
    .map((reaction) => nameOf(reaction))
    .filter((name): name is string => Boolean(name))
    .slice(0, 2);
  return {
    total: reactions.length,
    counts,
    mine: reactions.find((reaction) => reactionActor(reaction) === viewerKey)?.kind ?? null,
    names,
  };
}
