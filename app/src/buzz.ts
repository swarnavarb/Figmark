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

/**
 * One word for how an item is landing: from the reactions on its comments and
 * the owners' reviews on its Product DNA when there are enough to say, else
 * from how many who looked went on to save it.
 *
 * Only an average comes with the reviews, so each counts as part warm: 5 stars
 * fully, 4 three-quarters, 3 half, 1 not at all.
 */
export function buzzOf(views: number, saves: number, reactions: Partial<Record<ReactionKind, number>>, wanting = 0,
  reviews: OwnerReviews | null = null) {
  const reviewed = reviews?.average != null ? reviews.count : 0;
  const reviewWarmth = reviewed ? Math.min(1, Math.max(0, (reviews!.average! - 1) / 4)) : 0;
  const reacted = REACTIONS.reduce((sum, kind) => sum + (reactions[kind] ?? 0), 0);
  const total = reacted + reviewed;
  const warm = REACTIONS.reduce((sum, kind) => sum + (WARM.has(kind) ? reactions[kind] ?? 0 : 0), 0) + reviewed * reviewWarmth;
  const top = REACTIONS.map((kind) => ({ kind, count: reactions[kind] ?? 0 }))
    .filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count).slice(0, 3).map((entry) => entry.kind);
  const keen = saves + wanting;
  let tone: BuzzTone;
  let label: string;
  if (total >= 3) {
    const share = warm / total;
    [tone, label] = share >= 0.8 ? ['loved', 'Loved'] : share >= 0.6 ? ['warm', 'Liked'] : ['mixed', 'Mixed'];
  } else if (keen >= 3 && keen / Math.max(views, 1) >= 0.08) {
    [tone, label] = ['hot', 'In demand'];
  } else if (views >= 20 || keen > 0 || total > 0) {
    [tone, label] = ['trending', 'Trending'];
  } else {
    [tone, label] = ['new', 'Just listed'];
  }
  return { tone, label, short: SHORT[tone], top, total, reacted, reviewed };
}
