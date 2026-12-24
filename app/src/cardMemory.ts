import { FOLLOW_EVENT, type FollowEventDetail, type PostCard } from './api';

/**
 * What the reader did to a post, for a list drawn from memory.
 *
 * Discover and Social draw what they showed last while they ask again, and
 * those cards were read before the reader reacted, voted, saved or put one
 * away. Each card notes its changes here, and a list coming back is put right
 * with them, so a love given a moment ago does not look taken back.
 */

const KEPT = 200;
const changed = new Map<string, { at: number; post: PostCard['post']; social: PostCard['social']; saved: boolean }>();
const away = new Set<string>();
const follows = new Map<string, boolean>();

if (typeof window !== 'undefined') {
  window.addEventListener(FOLLOW_EVENT, (event) => {
    const { key, following } = (event as CustomEvent<FollowEventDetail>).detail;
    follows.set(key, following);
  });
}

/** This card as it now reads, after something the reader did to it. */
export function noteCard(card: PostCard, saved: boolean): void {
  changed.delete(card.post.id);
  changed.set(card.post.id, { at: Date.now(), post: card.post, social: card.social, saved });
  if (changed.size > KEPT) changed.delete(changed.keys().next().value!);
}

/** A post hidden, muted or deleted - or, with false, brought back. */
export function noteAway(id: string, gone: boolean): void {
  if (gone) away.add(id);
  else away.delete(id);
}

/** Cards read at `since`, with what the reader has done to them after that. */
export function remembered(cards: PostCard[], since = 0): PostCard[] {
  return cards.filter((card) => !away.has(card.post.id)).map((card) => {
    const note = changed.get(card.post.id);
    const next = note && note.at >= since ? { ...card, post: note.post, social: note.social, saved: note.saved } : card;
    const following = next.follow ? follows.get(next.follow.key) : undefined;
    return next.follow && following !== undefined && following !== next.follow.following
      ? { ...next, follow: { ...next.follow, following } } : next;
  });
}

/** Another account's changes are not this one's. */
export function forgetCards(): void {
  changed.clear();
  away.clear();
  follows.clear();
}
