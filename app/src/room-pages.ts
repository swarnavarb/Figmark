import type { ChannelThread, PostCard, RoomPage } from './api';

/** Whether a post comes after a page's end: older, or as old with a lower id - the order the server pages in. */
function beyond(card: PostCard, mark: string): boolean {
  const [at = '', id = ''] = mark.split('|');
  const { createdAt, id: own } = card.post;
  return createdAt < at || (createdAt === at && own < id);
}

/**
 * A room read again, keeping the older posts already loaded behind it: the
 * read covers only the newest page, and what was scrolled back to should not
 * vanish because somebody wrote.
 */
export function readAgain(current: ChannelThread | null, next: ChannelThread): ChannelThread {
  const end = next.older;
  const kept = current && end && current.channel.id === next.channel.id
    ? current.posts.filter((card) => beyond(card, end)) : [];
  return kept.length > 0 ? { ...next, posts: [...next.posts, ...kept], older: current!.older } : next;
}

/** Room `id` with the page before its oldest post added. Another room, opened while the page was on its way, is left as it is. */
export function addOlder(current: ChannelThread, id: string, page: RoomPage): ChannelThread {
  if (current.channel.id !== id) return current;
  const held = new Set(current.posts.map((card) => card.post.id));
  return { ...current, posts: [...current.posts, ...page.posts.filter((card) => !held.has(card.post.id))], older: page.older };
}

/** Everything pinned in a room, newest first: on the pages loaded, or sent along from further back. */
export function pinnedIn(room: ChannelThread | null): PostCard[] {
  if (!room) return [];
  const held = new Set(room.posts.map((card) => card.post.id));
  return [...room.posts, ...(room.pinned ?? []).filter((card) => !held.has(card.post.id))].filter((card) => card.post.pinned);
}

/** A room with one post changed, or taken out when `change` answers null, wherever it is held. */
export function changePost(room: ChannelThread, postId: string, change: (card: PostCard) => PostCard | null): ChannelThread {
  const through = (cards: PostCard[]) => cards
    .map((card) => (card.post.id === postId ? change(card) : card))
    .filter((card): card is PostCard => card !== null);
  return { ...room, posts: through(room.posts), ...(room.pinned ? { pinned: through(room.pinned) } : {}) };
}
