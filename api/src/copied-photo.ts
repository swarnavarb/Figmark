import type { Listing, PortfolioPiece, Post, User } from '../../shared/models.js';
import type { getRepository } from './data/index.js';
import { likeness, storedFingerprint } from './image-hash.js';
import { pictureMatches } from './photo-search.js';
import { ownPhotoName } from './storage/index.js';

/** Finding a photo somebody else already put on Figmark: competitions and studio portfolios. */
type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Recent posts a photo is checked against. */
const COPY_CHECK_POSTS = 300;
/** Photos fingerprinted per check, at most: bounds a cold start. */
const COPY_CHECK_PHOTOS = 200;
/** Listings whose photos it is checked against. */
const COPY_CHECK_LISTINGS = 200;
/** New portfolio photos looked at in one save. */
const PORTFOLIO_CHECK_MAX = 8;

/** Every photo on a post: its own, its answers' and its competition entries', with who put each up. */
function photosOn(post: Post): { url: string; by: string }[] {
  const author = post.authorId;
  return [
    ...(post.photoUrls ?? (post.photoUrl ? [post.photoUrl] : [])).map((url) => ({ url, by: author })),
    ...(post.poll?.options ?? []).flatMap((option) => (option.photoUrl ? [{ url: option.photoUrl, by: author }] : [])),
    ...(post.contest?.entries ?? []).map((entry) => ({ url: entry.photoUrl, by: entry.userId })),
  ];
}

export async function fingerprintOfUrl(url: string): Promise<string | null> {
  const name = await ownPhotoName(url);
  return name ? storedFingerprint(name).catch(() => null) : null;
}

/** Whether one of these photos is the same picture. */
async function anySame(mine: string, urls: readonly string[]): Promise<boolean> {
  for (const url of [...new Set(urls)].slice(0, COPY_CHECK_PHOTOS)) {
    const theirs = await fingerprintOfUrl(url);
    if (theirs && likeness(mine, theirs)?.samePhoto) return true;
  }
  return false;
}

/**
 * Whether this photo is one somebody else already put up - in the competition's
 * own post, a recent post, or a listing. Your own photos are yours to enter.
 */
export async function postedBySomebodyElse(mine: string, userId: string, contestPost: Post | null, repository: Repo): Promise<boolean> {
  const recent = await repository.listRecentPosts(COPY_CHECK_POSTS).catch(() => [] as Post[]);
  const urls = [...(contestPost ? [contestPost] : []), ...recent]
    .flatMap(photosOn)
    .filter((photo) => photo.by !== userId)
    .map((photo) => photo.url);
  if (await anySame(mine, urls)) return true;
  const listings = (await repository.listListings({ limit: COPY_CHECK_LISTINGS }).catch(() => [] as Listing[]))
    .filter((listing) => listing.sellerId !== userId);
  return [...(await pictureMatches(listings, mine)).values()].some((match) => match.same);
}

/**
 * The newly added portfolio pieces whose photo somebody else put up first:
 * another studio, a post, or a listing. A match is a question, not a verdict -
 * a customer may well have posted the very piece this studio painted.
 */
export async function copiedPieces(repository: Repo, owner: User, before: readonly PortfolioPiece[], after: readonly PortfolioPiece[]): Promise<PortfolioPiece[]> {
  const had = new Set(before.map((piece) => piece.url));
  const added = after.filter((piece) => !had.has(piece.url)).slice(0, PORTFOLIO_CHECK_MAX);
  if (added.length === 0) return [];
  const others = (await repository.listServiceStoreOwners('artist'))
    .filter((user) => user.id !== owner.id)
    .flatMap((user) => (user.artistProfile?.portfolio ?? []).map((piece) => piece.url));
  const found: PortfolioPiece[] = [];
  for (const piece of added) {
    const mine = await fingerprintOfUrl(piece.url);
    if (mine && (await anySame(mine, others) || await postedBySomebodyElse(mine, owner.id, null, repository))) found.push(piece);
  }
  return found;
}
