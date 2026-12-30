import type { Post, User } from '../../shared/models.js';
import { GONE } from '../../shared/parties.js';
import { parseStoreKey } from '../../shared/service-work.js';
import { inBatches } from './data/concurrency.js';
import type { Repository } from './data/repository.js';

/** One post with this person's name brought up to date wherever it was written down. */
function renamed(post: Post, user: User, was: ReadonlySet<string>, theirs: ReadonlySet<string>): Post {
  const name = user.displayName;
  const old = (value: string) => was.has(value);
  // A post on their own wall under their shop's name is the shop speaking.
  const shops = post.channel === 'seller' && user.sellerProfile?.storefrontName === post.authorName;
  const mine = <T extends { userId: string; name: string }>(rows: T[]) => rows.map((row) => (row.userId === user.id ? { ...row, name } : row));
  const spoke = post.comments?.some((comment) => comment.authorId === user.id && !comment.asStore) ?? false;
  return {
    ...post,
    authorName: post.authorId === user.id && !shops && old(post.authorName) ? name : post.authorName,
    ...(post.comments ? {
      comments: post.comments.map((comment) => ({
        ...comment,
        authorName: comment.authorId === user.id && !comment.asStore ? name : comment.authorName,
        ...(spoke && comment.replyToName && old(comment.replyToName) ? { replyToName: name } : {}),
      })),
    } : {}),
    ...(post.replyTo && theirs.has(post.replyTo.postId) && old(post.replyTo.authorName) ? { replyTo: { ...post.replyTo, authorName: name } } : {}),
    ...(post.contest ? { contest: { ...post.contest, entries: mine(post.contest.entries) } } : {}),
    ...(post.guess ? { guess: { ...post.guess, guesses: mine(post.guess.guesses) } } : {}),
    ...(post.referral ? { referral: { ...post.referral, sharers: mine(post.referral.sharers) } } : {}),
    ...(post.debate?.best?.userId === user.id && old(post.debate.best.name)
      ? { debate: { ...post.debate, best: { ...post.debate.best, name } } } : {}),
  };
}

/**
 * Posts, comments, reviews and wants keep the name they were written under.
 * After a change of name those copies are brought up to date, or a surname
 * somebody has just hidden would stay on everything they ever wrote.
 */
export async function renameEverywhere(repository: Repository, user: User, before: readonly string[]): Promise<void> {
  const was = new Set(before.filter((name) => name !== user.displayName));
  if (was.size === 0) return;
  const authored = await repository.listPostsByAuthor(user.id);
  const theirs = new Set(authored.map((post) => post.id));
  const [mentioned, reviews, wants] = await Promise.all([
    repository.listPostsNaming(user.id, [...theirs]),
    repository.listStoreReviewsByAuthor(user.id),
    repository.listWantsBy(user.id),
  ]);
  const posts = new Map([...authored, ...mentioned].map((post) => [post.id, post]));
  const jobs: (() => Promise<unknown>)[] = [
    ...[...posts.values()].map((post) => () => repository.mutatePost(post.channelId, post.id, (now) => renamed(now, user, was, theirs))),
    ...reviews.map((review) => () => repository.saveStoreReview({ ...review, authorName: user.displayName })),
    ...wants.map((want) => () => repository.mutateWant(want.id, want.buyerId, (now) => ({ ...now, buyerName: user.displayName }))),
  ];
  await inBatches(jobs, 10, (job) => job());
}

/** One post with a deleted account's name taken off whatever it wrote there, as itself or as a store of its own. */
function without(post: Post, id: string, theirPosts: ReadonlySet<string>): Post {
  const theirs = (row: { authorId: string; asStore?: string | null }) => row.authorId === id
    && (!row.asStore || (parseStoreKey(row.asStore)?.ownerId ?? row.asStore) === id);
  const comments = post.comments ?? [];
  const names = new Set(comments.filter(theirs).map((row) => row.authorName));
  const nameless = <T extends { userId: string; name: string }>(rows: T[]) => rows.map((row) => (row.userId === id ? { ...row, name: GONE } : row));
  return {
    ...post,
    ...(post.comments ? {
      comments: comments.map((row) => ({
        ...row,
        authorName: theirs(row) ? GONE : row.authorName,
        ...(row.replyToName && names.has(row.replyToName) ? { replyToName: GONE } : {}),
      })),
    } : {}),
    ...(post.replyTo && theirPosts.has(post.replyTo.postId) ? { replyTo: { ...post.replyTo, authorName: GONE } } : {}),
    ...(post.contest ? { contest: { ...post.contest, entries: nameless(post.contest.entries) } } : {}),
    ...(post.guess ? { guess: { ...post.guess, guesses: nameless(post.guess.guesses) } } : {}),
    ...(post.referral ? { referral: { ...post.referral, sharers: nameless(post.referral.sharers) } } : {}),
    ...(post.debate?.best?.userId === id ? { debate: { ...post.debate, best: { ...post.debate.best, name: GONE } } } : {}),
  };
}

/**
 * Takes a deleted account's name off what stays up on other people's pages:
 * its comments, its reviews, its entries and guesses, and quotes of its posts.
 * What they said stays, or the answers under it would answer nothing.
 */
export async function forgetName(repository: Repository, id: string, theirPosts: ReadonlySet<string>): Promise<void> {
  const [posts, comments, reviews] = await Promise.all([
    repository.listPostsNaming(id, [...theirPosts]),
    repository.listCommentsBy(id),
    repository.listStoreReviewsByAuthor(id),
  ]);
  const jobs: (() => Promise<unknown>)[] = [
    ...posts.filter((post) => !theirPosts.has(post.id)).map((post) => () => repository.mutatePost(post.channelId, post.id, (now) => without(now, id, theirPosts))),
    ...comments.map((row) => () => repository.mutateComment(row.listingId, row.id, (now) => ({ ...now, authorName: GONE }))),
    ...reviews.map((review) => () => repository.saveStoreReview({ ...review, authorName: GONE, authorHandle: null })),
  ];
  await inBatches(jobs, 10, (job) => job());
}
