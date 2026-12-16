/**
 * How an item is landing with the people who look at it: the listing page and
 * the feed's cards say it in the same words, from the same rules.
 */
import { REACTIONS, type ReactionKind } from '@shared/social';

/** Reactions that read as warmth; only Sad counts against. */
const WARM: ReadonlySet<ReactionKind> = new Set(['love', 'fire', 'haha', 'wow', 'clap']);

export type BuzzTone = 'loved' | 'warm' | 'mixed' | 'hot' | 'trending' | 'new';

/** Each mood as a card says it, half a phone wide: the page's words where they fit. */
const SHORT: Record<BuzzTone, string> = { loved: 'Loved', warm: 'Liked', mixed: 'Mixed', hot: 'In demand', trending: 'Trending', new: 'New' };

/** Owners' star reviews of the product, off its Product DNA: an average out of 5 and how many. */
export interface OwnerReviews { average: number | null; count: number }

/** What an item's mood is read from. Only views and saves are needed; the rest sharpen it. */
export interface BuzzSignals {
  views: number;
  saves: number;
  /** Units sold. */
  sold?: number;
  /** People waiting on a restock alert. */
  wanting?: number;
  /** Emoji reactions on the item's comments. */
  reactions?: Partial<Record<ReactionKind, number>>;
  reviews?: OwnerReviews | null;
}

/** Feedback (reactions and reviews) it takes before the mood is read from it. */
const FEEDBACK_ENOUGH = 3;
/** Views and saves it takes before the share of viewers who save it says anything. */
const BEHAVIOUR_VIEWS = 20;
const BEHAVIOUR_SAVES = 3;

/**
 * One word for how an item is landing, read two ways:
 *
 * - From what people said: reactions on its comments and owners' reviews on its
 *   Product DNA, once there are enough. Only an average comes with the reviews,
 *   so each counts as part warm: 5 stars fully, 4 three-quarters, 3 half, 1 not at all.
 * - From what people did, when too few have said anything: the share of
 *   viewers who saved it. Doing tells warmth but not dislike, so this way says
 *   Loved or Liked and never Mixed.
 *
 * Sales and restock waits say In demand; looks alone say Trending.
 */
export function buzzOf({ views, saves, sold = 0, wanting = 0, reactions = {}, reviews = null }: BuzzSignals) {
  const reviewed = reviews?.average != null ? reviews.count : 0;
  const reviewWarmth = reviewed ? Math.min(1, Math.max(0, (reviews!.average! - 1) / 4)) : 0;
  const reacted = REACTIONS.reduce((sum, kind) => sum + (reactions[kind] ?? 0), 0);
  const total = reacted + reviewed;
  const warm = REACTIONS.reduce((sum, kind) => sum + (WARM.has(kind) ? reactions[kind] ?? 0 : 0), 0) + reviewed * reviewWarmth;
  const top = REACTIONS.map((kind) => ({ kind, count: reactions[kind] ?? 0 }))
    .filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count).slice(0, 3).map((entry) => entry.kind);
  const saveRate = saves / Math.max(views, 1);
  let tone: BuzzTone;
  let label: string;
  let basis: 'feedback' | 'behaviour' | 'none' = 'none';
  if (total >= FEEDBACK_ENOUGH) {
    const share = warm / total;
    [tone, label] = share >= 0.8 ? ['loved', 'Loved'] : share >= 0.6 ? ['warm', 'Liked'] : ['mixed', 'Mixed'];
    basis = 'feedback';
  } else if (views >= BEHAVIOUR_VIEWS && saves >= BEHAVIOUR_SAVES && saveRate >= 0.08) {
    [tone, label] = saveRate >= 0.15 ? ['loved', 'Loved'] : ['warm', 'Liked'];
    basis = 'behaviour';
  } else if (sold + wanting >= 3) {
    [tone, label] = ['hot', 'In demand'];
  } else if (views >= BEHAVIOUR_VIEWS || saves + wanting + sold > 0 || total > 0) {
    [tone, label] = ['trending', 'Trending'];
  } else {
    [tone, label] = ['new', 'Just listed'];
  }
  return { tone, label, short: SHORT[tone], top, total, reacted, reviewed, basis, saveRate };
}
