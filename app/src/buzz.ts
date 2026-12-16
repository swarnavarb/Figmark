/**
 * How an item is landing with the people who look at it: the listing page and
 * the feed's cards say it in the same words, from the same rules.
 */
import { REACTIONS, type ReactionKind } from '@shared/social';

/** Reactions that read as warmth; only Sad counts against. */
const WARM: ReadonlySet<ReactionKind> = new Set(['love', 'fire', 'haha', 'wow', 'clap']);

export type BuzzTone = 'loved' | 'warm' | 'mixed' | 'hot' | 'looks' | 'new';

/** The same moods in a word, for a card half a phone wide. */
const SHORT: Record<BuzzTone, string> = { loved: 'Loved', warm: 'Liked', mixed: 'Mixed', hot: 'In demand', looks: 'Noticed', new: 'New' };

/**
 * One word for how an item is landing: from the reactions on its comments when
 * there are enough to say, else from how many who looked went on to save it.
 */
export function buzzOf(views: number, saves: number, reactions: Partial<Record<ReactionKind, number>>, wanting = 0) {
  const total = REACTIONS.reduce((sum, kind) => sum + (reactions[kind] ?? 0), 0);
  const warm = REACTIONS.reduce((sum, kind) => sum + (WARM.has(kind) ? reactions[kind] ?? 0 : 0), 0);
  const top = REACTIONS.map((kind) => ({ kind, count: reactions[kind] ?? 0 }))
    .filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count).slice(0, 3).map((entry) => entry.kind);
  const keen = saves + wanting;
  let tone: BuzzTone;
  let label: string;
  if (total >= 3) {
    const share = warm / total;
    [tone, label] = share >= 0.8 ? ['loved', 'Loved'] : share >= 0.6 ? ['warm', 'Mostly positive'] : ['mixed', 'Mixed feelings'];
  } else if (keen >= 3 && keen / Math.max(views, 1) >= 0.08) {
    [tone, label] = ['hot', 'In demand'];
  } else if (views >= 20 || keen > 0 || total > 0) {
    [tone, label] = ['looks', 'Getting noticed'];
  } else {
    [tone, label] = ['new', 'Just listed'];
  }
  return { tone, label, short: SHORT[tone], top, total };
}
