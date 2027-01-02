import { clip } from '../../../shared/clip.js';
import { foldText } from '../../../shared/fold.js';
import { isProActive } from '../../../shared/billing.js';
import { isShareCaption } from '../../../shared/share-captions.js';
import { createHash, randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { FORUM_CAP, FORUM_MODERATORS_MAX, FORUM_UNLOCK_LEVELS, forumLockedMessage, forumSlotsAt } from '../../../shared/enums.js';
import type { Forum, Listing, Post, User } from '../../../shared/models.js';
import {
  COMMENT_MAX_CHARS, FLEX_MAX_HOTSPOTS, HOTSPOT_LABEL_MAX_CHARS, HOTSPOT_STATUSES, POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS, POLL_OPTION_MAX_CHARS, POST_MAX_COMMENTS,
  POST_MAX_PHOTOS, REACTION_META, VIBE_MAX_CHARS, actorKey, isReaction, isVibe, reactionActor, summarise,
  type CommentThread, type CommentView, type HotspotStatus, type PollView, type PostDebate, type PostHotspot,
  type PostSocial, type ReactorRow, type StoredComment, type StoredPoll, type StoredReaction,
} from '../../../shared/social.js';
import { can } from '../../../shared/stores.js';
import { BANNED_FROM_COMMENTING, isBanned } from '../../../shared/shop-bans.js';
import { isLive as storeIsLive, rightsIn, storeOf } from '../../../shared/service-stores.js';
import { parseStoreKey, storeKey, type ChannelMessage } from '../../../shared/service-work.js';
import { isExpired, isMultiple, rupees } from '../../../shared/payments.js';
import { GONE, personRef, sellerRef, type PartyRef } from '../../../shared/parties.js';
import { PERSON_FOLLOW, isPersonFollow, personFollowId } from '../../../shared/storefront.js';
import { getAuthService } from '../auth/index.js';
import { Refusal } from '../community.js';
import { listingsAt } from '../data/batch.js';
import { getRepository } from '../data/index.js';
import { feedOrder, inPage } from '../data/repository.js';
import { ownPhotos } from '../storage/index.js';
import { claimPhotos, releasePostPhotos } from '../storage/release.js';
import { limited, tooFast } from '../rate-limit.js';
import { changeUser } from '../change.js';
import { moderation } from '../moderation.js';
import { error, handler, json } from './http.js';
import type { AnnouncementJob } from '../job-kinds.js';
import { runLater } from '../jobs.js';
import { notify, storeCrew } from './notify.js';
import { actorName, andOthers, gistOf, toWhom, whose } from '../../../shared/notifications.js';
import { levelOf } from './quest-routes.js';
import { NO_SCREEN, learnTaste, lessFrom, lessFromLift, screenOf, screens, tasteAt, type FeedScreen, type TasteSignal } from '../feed-prefs.js';
import {
  DISCOVER_TUNING, contestedness, decodeCursor, encodeCursor, evergreen, excitement, formatOf, indexOf, rankStream, readSnapshot,
  risingSeedPercent, shuffleBy, tasteLiftFor, velocity, whyOf, writeSnapshot,
  type Candidate, type EngagementIndex, type Engaged, type Placed,
} from '../discover-rank.js';
import {
  hashtagsIn, mentionsIn, MENTIONS_MAX,
  type DiscoverWhy, type SpottedItem, type TopicChip, type WantRow,
} from '../../../shared/feed.js';
import { tagKey, tidyLabel } from '../../../shared/shop-tags.js';
import {
  CONTEST_CAPTION_MAX, CONTEST_MAX_ENTRIES, CONTEST_MAX_PRIZES, CONTEST_RULES_MAX, CONTEST_TITLE_MAX, GUESS_MAX_MINOR,
  PHASE_MAX_HOURS, PHASE_MIN_HOURS, PRIZE_MAX_MINOR, PRIZE_NOTE_MAX, SHORTLIST_MAX, SHORTLIST_MIN,
  HELPFUL_MILESTONES, badgeDetail, closestGuess, contestPhase, isJudging, termsFrom, GUESS_MAX_WINNERS, CREDIT_LIFE_MAX_DAYS, creditLifeFrom,
  type ContestPrize, type ContestWinner, type GuessView, type PostContest, type PostGuess,
} from '../../../shared/play.js';
import {
  COMPARE_DEFAULTS, COMPARE_LABEL_MAX, RATING_LABELS, isBlur, isCompareKind, isPollStyle,
  type DebatePrize, type PollStyle, type PostBlur, type PostCompare, type PostQuestion, type VoterReward,
} from '../../../shared/social.js';
import { sellerTierOf, verifiedChecks } from '../../../shared/verification.js';
import { badgeIdOf, badgePagePath, gameAudience, gameWhat, isDue, mayWin, milestone, owing, payOut, prizeUnsettled, settlePlay } from '../play.js';
import {
  REFERRAL_DEFAULT_PER_PERSON, REFERRAL_LEADERS, REFERRAL_MAX_HOURS, REFERRAL_MAX_PER_PERSON, REFERRAL_MAX_SHARERS, REFERRAL_MIN_HOURS,
  REFERRAL_MAX_MILESTONES, goalCount, isReferralTiming, milestonesFrom, referralLeaders, referralPhase,
  type PostReferral, type ReferralTarget, type ReferralTiming, type ReferralView,
} from '../../../shared/referral.js';
import { finishesAt, firstDropAt } from './power-sale.js';
import { ownPhotoName } from '../storage/index.js';
import { photoDnaRecord, savePhotoDna, uploadedBy } from '../photo-dna-gate.js';
import { likeness } from '../image-hash.js';
import { fingerprintOfUrl, postedBySomebodyElse } from '../copied-photo.js';
import { noteHabit } from '../habits.js';
import { pictureMatches } from '../photo-search.js';
import { rankFinds, type FindWhy } from '../../../shared/discover-finds.js';
import { feedCards } from './catalog-routes.js';

/**
 * The social side: what the people you follow are saying, and the forums.
 *
 * A seller channel and a forum are the same shape - an id with posts under it -
 * so they share one store and one set of routes. The difference is who may
 * write: a channel takes posts from its owner only, a forum from anyone.
 */

/** Enough of a listing to render a sale post without a second round trip. */
interface PostCard {
  /** The post, without the lists `social` summarises - who voted is nobody's business. */
  post: Post;
  listing: (Pick<Listing, 'id' | 'title' | 'priceMinor' | 'currency' | 'condition'> & {
    photoUrl: string | null;
    /** Whether it can still be bought, and how many are left when that is a number worth saying. */
    buyable?: boolean;
    left?: number | null;
    /** A group pre-order's fill, for the meter on the card. */
    fill?: { joined: number; total: number; cutoffAt: string } | null;
  }) | null;
  /**
   * Where the author's name goes when tapped.
   *
   * Resolved on read rather than stored on the post: a post keeps the name as
   * it was written, which is right, but an address that was frozen a year ago
   * points at whoever holds that handle now. A shop post opens the shop, a
   * person's post opens the person - the same rule as everywhere else.
   */
  author: PartyRef;
  /** Reactions, comments, shares and the poll, as this viewer sees them. */
  social: PostSocial;
  /**
   * Whether the viewer follows whoever's channel this is in.
   *
   * The feed only holds people you follow, so this is there for trending,
   * which is mostly people you do not - and a trending post with no way to
   * follow its author is a dead end.
   */
  following: boolean;
  /**
   * Who the Follow beside the name follows: the shop for a post said as a
   * shop, the service store for a service's post, and otherwise the person
   * who wrote it. Absent when that is the viewer.
   */
  follow?: { key: string; following: boolean; service?: { kind: 'forwarder' | 'artist'; ownerId: string } } | null;
  /** The post this one passes on, when it is a repost. Null when that post has gone. */
  original?: PostCard | null;
  /**
   * The forum it was said in, for a forum post read anywhere but its forum -
   * on somebody's wall, or in the feed - so it reads "Sana ▸ Deal spotting".
   */
  forum?: { id: string; name: string } | null;
  /** Other forums the same post went to. */
  alsoIn?: { id: string; name: string }[];
  /** Said by a shop, in its own name - which is what has a channel to open. */
  shop?: boolean;
  /** Why the home feed is showing it, beyond "you follow them". See `home`. */
  badges?: Boost[];
  /** Saved by this viewer to read again. */
  saved?: boolean;
  /**
   * People the viewer follows who reacted, commented or voted - the reason a
   * stranger's post is worth a look. Up to three names, and how many in all.
   */
  followedActed?: { count: number; names: string[] } | null;
  /** Discover only: the one line that says why this is in front of this reader. */
  why?: DiscoverWhy | null;
}

/**
 * Trending: among the liveliest posts anywhere. Rising: new, and being tried
 * on a wider audience. Result: a debate this viewer voted in has closed.
 */
export type Boost = 'trending' | 'rising' | 'result';

export type { PostCard };
export type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * Who is acting: the signed-in person, or a shop they speak for.
 *
 * Chosen by the viewer and sent as `?as=<shop id>` on every call, reads
 * included, because "did I react to this" depends on which of your voices is
 * asking. Rights are checked here, once, so no handler has to remember to.
 */
export interface Actor {
  userId: string;
  storeId: string | null;
  key: string;
  name: string;
}

export async function actorFor(request: HttpRequest, user: Viewer, repository: Repo): Promise<Actor | null> {
  const asked = request.query?.get('as')?.trim() || null;
  if (!asked) return { userId: user.id, storeId: null, key: user.id, name: user.displayName };
  // A freight forwarder or an artist, as `kind:ownerId`: whoever has the
  // store's voice reacts, comments and votes as the company, the way they post.
  const service = parseStoreKey(asked);
  if (service) {
    const owner = await repository.getUserById(service.ownerId);
    const store = owner ? storeOf(owner, service.kind) : null;
    if (!owner || !store || !storeIsLive(store) || owner.suspended || !rightsIn(owner, service.kind, user.id).includes('voice')) return null;
    const id = storeKey(service.kind, owner.id);
    return { userId: user.id, storeId: id, key: actorKey(user.id, id), name: store.companyName };
  }
  const owner = asked === user.id ? await repository.getUserById(user.id) : await repository.getUserById(asked);
  if (!owner?.sellerProfile || !can(owner, user.id, 'posts')) return null;
  return {
    userId: user.id,
    storeId: owner.id,
    key: actorKey(user.id, owner.id),
    name: owner.sellerProfile.storefrontName,
  };
}

/** The signed-in account, as much of it as choosing a voice needs. */
type Viewer = { id: string; displayName: string };

export const notYours = () => error(403, 'forbidden', 'You cannot speak for that shop.');

/** The post as it goes over the wire: the heavy lists summarised elsewhere. */
function publicPost(post: Post): Post {
  const {
    reactions: _reactions, comments: _comments, poll: _poll, sharedBy: _sharedBy, boughtBy: _boughtBy,
    audience: _audience, ...rest
  } = post;
  return {
    ...rest,
    likeCount: post.reactions?.length ?? post.likeCount,
    replyCount: post.comments?.length ?? post.replyCount,
    // Sealed until it is revealed: the answer and everybody's guesses are the
    // game, and GuessView says what this viewer may see of them.
    ...(post.guess ? { guess: null } : {}),
    // Who joined through whose link is the shop's and theirs; ReferralView says the counts.
    ...(post.referral ? { referral: null } : {}),
  };
}

/** A guess-the-price as this viewer may see it: their own guess, and the answer only once it is out. */
function guessView(guess: PostGuess | null | undefined, viewerId: string): GuessView | null {
  if (!guess) return null;
  const revealed = Boolean(guess.revealedAt);
  return {
    listingId: guess.listingId,
    revealAt: guess.revealAt,
    count: guess.guesses.length,
    mine: guess.guesses.find((entry) => entry.userId === viewerId)?.amountMinor ?? null,
    revealed,
    answerMinor: revealed ? guess.answerMinor : null,
    winner: revealed ? guess.winner ?? null : null,
    // The shop picking its winner sees ten to choose from; everybody else the
    // podium, or as many places as the prize pays.
    closest: revealed
      ? closestGuess(guess).slice(0, guess.prize?.judge === 'store' ? 10 : Math.max(3, guess.prize?.winners ?? 0))
        .map((entry) => ({ userId: entry.userId, name: entry.name, amountMinor: entry.amountMinor }))
      : [],
    prize: guess.prize
      ? { amountMinor: guess.prize.amountMinor, storeName: guess.prize.storeName, judge: guess.prize.judge, winners: guess.prize.winners, terms: guess.prize.terms ?? null }
      : null,
    winners: guess.winners ?? null,
  };
}

function pollView(poll: StoredPoll | null | undefined, viewerId: string): PollView | null {
  if (!poll) return null;
  const options = poll.options.map((option) => ({
    id: option.id,
    label: option.label,
    votes: option.voterIds.length,
    ...(option.photoUrl ? { photoUrl: option.photoUrl } : {}),
    ...(option.listingId ? { listingId: option.listingId } : {}),
  }));
  return {
    options,
    total: options.reduce((sum, option) => sum + option.votes, 0),
    myVote: poll.options.find((option) => option.voterIds.includes(viewerId))?.id ?? null,
    closesAt: poll.closesAt,
    closed: poll.closesAt !== null && poll.closesAt < new Date().toISOString(),
    ...(poll.style ? { style: poll.style } : {}),
    ...(poll.switches ? { switches: poll.switches } : {}),
    ...(poll.stock ? { stock: true } : {}),
    ...(poll.stocked?.length ? { stocked: poll.stocked.map((entry) => entry.optionId) } : {}),
    ...(poll.reward
      ? { reward: { amountMinor: poll.reward.amountMinor, maxVoters: poll.reward.maxVoters, storeName: poll.reward.storeName, paidCount: poll.reward.paidCount ?? null, terms: poll.reward.terms ?? null } }
      : {}),
  };
}

/**
 * The account to read for a voice: the shop's own id, or for a freight or art
 * store (`kind:ownerId`) the account that owns it.
 */
export const voiceAccount = (asStore: string): string => parseStoreKey(asStore)?.ownerId ?? asStore;

/** A freight or art store's name and page, from its owner's account. */
function serviceRef(asStore: string, people: Map<string, User>, fallback?: string): PartyRef | null {
  const key = parseStoreKey(asStore);
  if (!key) return null;
  const owner = people.get(key.ownerId);
  const store = owner ? storeOf(owner, key.kind) : null;
  if (!store) return { name: fallback ?? 'A store', handle: null };
  return { name: store.companyName, handle: null, href: `/services/${key.kind}/${store.directorySlug}` };
}

/** A name and an address for a reaction or a comment: the shop it was given as, or the person. */
function partyOf(userId: string, asStore: string | null | undefined, people: Map<string, User>, fallback?: string): PartyRef {
  if (!asStore) return personRef(people.get(userId), GONE);
  return serviceRef(asStore, people, fallback) ?? sellerRef(people.get(asStore), fallback);
}

/** Whether this reader speaks for the shop whose channel a post is in. */
function runsChannel(post: Post, userId: string, people: Map<string, User>): boolean {
  const owner = post.channel === 'seller' ? people.get(post.channelId) : undefined;
  return Boolean(owner?.sellerProfile && can(owner, userId, 'posts'));
}

function commentView(comment: StoredComment, post: Post, viewer: Actor, people: Map<string, User>): CommentView {
  return {
    id: comment.id,
    author: partyOf(comment.authorId, comment.asStore, people, comment.authorName),
    authorName: comment.asStore || people.has(comment.authorId) ? comment.authorName : GONE,
    body: comment.body,
    parentId: comment.parentId,
    replyToName: comment.replyToName ?? null,
    likeCount: comment.likedBy.length,
    likedByMe: comment.likedBy.includes(viewer.key),
    canDelete: comment.authorId === viewer.userId || post.authorId === viewer.userId || runsChannel(post, viewer.userId, people),
    createdAt: comment.createdAt,
    ...(comment.side ? { side: comment.side } : {}),
    ...(post.question?.acceptedId === comment.id ? { accepted: true } : {}),
  };
}

/** The whole conversation under a post: top-level oldest first, each with its replies. */
function threadsOf(post: Post, viewer: Actor, people: Map<string, User>): CommentThread[] {
  const comments = post.comments ?? [];
  const byTime = [...comments].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // On a question, the answer its asker marked reads first.
  const accepted = post.question?.acceptedId ?? null;
  return byTime
    .filter((comment) => comment.parentId === null)
    .sort((a, b) => Number(b.id === accepted) - Number(a.id === accepted))
    .map((top) => ({
      ...commentView(top, post, viewer, people),
      replies: byTime
        .filter((reply) => reply.parentId === top.id)
        .map((reply) => commentView(reply, post, viewer, people)),
    }));
}

/**
 * The liveliest comment or two, for the feed.
 *
 * Most liked first, then newest: a feed that shows the first thing anybody
 * said shows "first!" forever.
 */
function previewOf(post: Post): StoredComment[] {
  return [...(post.comments ?? [])]
    .filter((comment) => comment.parentId === null)
    .sort((a, b) => b.likedBy.length - a.likedBy.length || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 2);
}

const newestReactions = (post: Post) =>
  [...(post.reactions ?? [])].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 2);

/** Everyone a set of posts needs a name or an address for, in one read. */
async function peopleFor(posts: readonly Post[], repository: Repo, extra: readonly string[] = []) {
  const ids = new Set<string>(extra);
  for (const post of posts) {
    ids.add(post.authorId);
    // Whose channel it is decides whether the name opens a shop.
    if (post.channel === 'seller') ids.add(post.channelId);
    // Only the names the summary line uses, not every reactor on a busy post.
    for (const reaction of newestReactions(post)) ids.add(reaction.asStore ? voiceAccount(reaction.asStore) : reaction.userId);
    for (const comment of previewOf(post)) ids.add(comment.asStore ? voiceAccount(comment.asStore) : comment.authorId);
  }
  const users = await repository.listUsersByIds([...ids]);
  return new Map(users.map((user) => [user.id, user]));
}

/**
 * What the Buy button on a sale post needs: can it be bought, how many are
 * left (only when few enough to matter), and how full a group pre-order is.
 */
function saleState(listing: Listing) {
  const pre = listing.preOrder;
  const multiple = isMultiple(listing);
  return {
    buyable: listing.status === 'active' && !isExpired(listing) && !listing.privateFor && (multiple || listing.quantityAvailable > 0),
    left: !multiple && !pre && listing.quantityAvailable <= 10 ? listing.quantityAvailable : null,
    fill: pre && pre.fillThreshold > 0
      ? {
          joined: Math.min(pre.fillThreshold, pre.filledCount),
          total: pre.fillThreshold,
          cutoffAt: pre.cutoffAt,
        }
      : null,
  };
}

/** The picture a listing leads with, if it has one. */
function leadPhotoOf(listing: Listing): string | null {
  const photos = listing.photos ?? [];
  return (photos.find((photo) => photo.isPrimary) ?? photos[0])?.url ?? null;
}

export async function decorate(
  posts: Post[],
  repository: Repo,
  viewer: Actor,
  options: {
    nested?: boolean;
    followed?: ReadonlySet<string>;
    /** The viewer's account and who they follow, when the caller has read them already. */
    me?: User | null;
    follows?: Follows;
  } = {},
): Promise<PostCard[]> {
  // A comment taken down after a dispute must not come back as a preview.
  const moderated = await moderation(repository);
  posts = posts.map((post) => (post.comments?.some((comment) => moderated.isRemoved('post_comment', comment.id))
    ? { ...post, comments: post.comments.filter((comment) => !moderated.isRemoved('post_comment', comment.id)) }
    : post));
  // A wall entry is its forum post, read where the author put it. The forum
  // post is fetched and decorated in its place, so reacting on the wall and
  // reacting in the forum are one reaction on one post.
  if (!options.nested && posts.some((post) => post.wallOf)) {
    const forumPosts = new Map<string, Post>();
    await Promise.all(posts.filter((post) => post.wallOf).map(async (post) => {
      const found = await repository.getPost(post.wallOf!.forumId, post.wallOf!.postId);
      if (found) forumPosts.set(post.id, found);
    }));
    // The same forum post can be here twice - its wall entry and itself - and
    // should be read once.
    const seen = new Set<string>();
    const resolved: Post[] = [];
    for (const post of posts) {
      const actual = post.wallOf ? forumPosts.get(post.id) : post;
      if (!actual || seen.has(actual.id)) continue;
      seen.add(actual.id);
      resolved.push(actual);
    }
    return decorate(resolved, repository, viewer, options);
  }

  // A sale post is worth nothing without the item on it, and fetching them one
  // at a time would be a request per post.
  const ids = [...new Set(posts.map((p) => p.listingId).filter((id): id is string => id !== null))];
  const listings = new Map<string, Listing>();
  const originals = new Map<string, Post>();
  const guest = viewer.userId === GUEST.userId;
  const top = !guest && !options.nested;
  // One read of who the viewer follows answers all three questions a card asks
  // of it, and none at all when the caller has it already.
  const [follows, me] = await Promise.all([
    !top ? Promise.resolve(NO_FOLLOWS) : options.follows ?? followsOf(viewer.userId, repository),
    !top ? Promise.resolve(null) : options.me !== undefined ? Promise.resolve(options.me) : repository.getUserById(viewer.userId),
  ]);
  const followedIds = options.followed ?? follows.shops;
  // Who the viewer follows - shops and people both - that took part, named:
  // the line on a card costs a name or two per post, not a read of every reactor.
  const watched = follows.watched;
  // For the Follow beside each author's name.
  const followKeys = follows.keys;
  const actedBy = new Map<string, string[]>();
  if (watched.size > 0) {
    for (const post of posts) {
      const who = [...engagedActors(post)]
        .map((key) => (key.startsWith('store:') ? key.slice('store:'.length) : key))
        .filter((id) => watched.has(id) && id !== viewer.userId);
      if (who.length) actedBy.set(post.id, [...new Set(who)]);
    }
  }
  const savedIds = new Set((me?.feedPrefs?.saved ?? []).map((entry) => entry.postId));
  const forumNames = new Map<string, string>();
  const [people] = await Promise.all([
    peopleFor(posts, repository, [...actedBy.values()].flatMap((list) => list.slice(0, 3))),
    ids.length === 0 ? Promise.resolve() : repository.listListingsByIds(ids).then((found) => {
      // A private deal is its one buyer's: a post never shows it, however it came to name it.
      for (const listing of found) if (!listing.privateFor) listings.set(listing.id, listing);
    }),
    !posts.some((post) => post.channel === 'forum') ? Promise.resolve() : repository.listForums().then((forums) => {
      for (const forum of forums) forumNames.set(forum.id, forum.name);
    }),
    // A repost shows what it passes on. One level only: a repost of a repost
    // already points at the original, so there is never a second hop.
    options.nested
      ? Promise.resolve()
      : Promise.all(
          posts
            .filter((post) => post.repostOf)
            .map(async (post) => {
              const ref = post.repostOf!;
              const original = await repository.getPost(ref.channelId, ref.postId);
              if (original) originals.set(post.id, original);
            }),
        ),
  ]);

  const originalCards = new Map<string, PostCard>();
  if (originals.size > 0) {
    const entries = [...originals.entries()];
    const cards = await decorate(entries.map(([, original]) => original), repository, viewer, {
      nested: true, followed: followedIds,
    });
    entries.forEach(([repostId], index) => originalCards.set(repostId, cards[index]!));
  }

  return posts.map((post) => {
    const listing = post.listingId ? listings.get(post.listingId) : undefined;
    const author = people.get(post.authorId);
    // A post made as the shop opens the shop; one made as the person opens the
    // person. The post already records which voice it was written in.
    const channelOwner = people.get(post.channelId);
    const spokenAsShop = post.channel === 'seller' && (post.voice ?? 'store') === 'store'
      && channelOwner?.sellerProfile?.storefrontName === post.authorName;
    const card: PostCard = {
      post: publicPost(post),
      author: post.service
        ? { name: post.service.name, handle: null, href: `/services/${post.service.kind}/${post.service.slug}` }
        : spokenAsShop ? sellerRef(channelOwner) : personRef(author),
      listing: listing
        ? {
            id: listing.id,
            title: listing.title,
            priceMinor: listing.priceMinor,
            currency: listing.currency,
            condition: listing.condition,
            photoUrl: leadPhotoOf(listing),
            ...saleState(listing),
          }
        : null,
      social: {
        reactions: summarise(post.reactions ?? [], viewer.key, (reaction) => {
          if (reaction.asStore && parseStoreKey(reaction.asStore)) return serviceRef(reaction.asStore, people)?.name ?? null;
          const who = people.get(reaction.asStore ?? reaction.userId);
          return reaction.asStore ? who?.sellerProfile?.storefrontName ?? null : who?.displayName ?? null;
        }),
        commentCount: post.comments?.length ?? post.replyCount,
        preview: previewOf(post).map((comment) => commentView(comment, post, viewer, people)),
        shareCount: post.shareCount ?? 0,
        poll: pollView(post.poll, viewer.userId),
        mine: post.authorId === viewer.userId,
        // Whoever speaks for the shop looks after its channel: what visitors and staff wrote there too.
        ...(runsChannel(post, viewer.userId, people) ? { runs: true } : {}),
        ...(post.guess ? { guess: guessView(post.guess, viewer.userId) } : {}),
        ...(post.referral ? { referral: referralView(post.referral, viewer.userId) } : {}),
        ...((post.contest || post.debate?.prize || post.poll?.stock || post.referral) && (post.authorId === viewer.userId
          || (post.channel === 'seller' && channelOwner?.sellerProfile && can(channelOwner, viewer.userId, 'posts')))
          ? { host: true } : {}),
      },
      following: followedIds.has(post.channelId) || post.channelId === viewer.userId || Boolean(post.service),
      shop: spokenAsShop,
    };
    if (top && !guest) {
      if (post.service) {
        if (post.service.ownerId !== viewer.userId) {
          card.follow = {
            key: post.channelId, following: followKeys.has(post.channelId),
            service: { kind: post.service.kind, ownerId: post.service.ownerId },
          };
        }
      } else if (spokenAsShop) {
        if (post.channelId !== viewer.userId) card.follow = { key: post.channelId, following: followKeys.has(post.channelId) };
      } else if (post.authorId !== viewer.userId) {
        const key = personFollowId(post.authorId);
        card.follow = { key, following: followKeys.has(key) };
      }
    }
    if (savedIds.has(post.id)) card.saved = true;
    const acted = actedBy.get(post.id);
    if (acted) {
      card.followedActed = {
        count: acted.length,
        names: acted.slice(0, 3).map((id) => {
          const who = people.get(id);
          return who?.sellerProfile?.storefrontName ?? who?.displayName ?? 'Someone';
        }),
      };
    }
    if (post.repostOf) card.original = originalCards.get(post.id) ?? null;
    if (post.channel === 'forum') {
      card.forum = { id: post.channelId, name: forumNames.get(post.channelId) ?? 'Forum' };
      if (post.alsoIn?.length) card.alsoIn = post.alsoIn.map((entry) => ({ id: entry.forumId, name: entry.forumName }));
      // A forum is not somebody to follow; its posts are read by joining.
      card.following = true;
    }
    return card;
  });
}

/** Where a post is read in full, for notifications and shared links. */
export function linkTo(post: Pick<Post, 'channelId' | 'id'>): string {
  return `/social/p/${encodeURIComponent(post.channelId)}/${encodeURIComponent(post.id)}`;
}

/** A line of the post, for a notification that has to say which one. */
export function gist(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 60 ? `${clip(line, 57)}…` : line || 'your post';
}

/**
 * Whose a post or comment is, as the notices about it say it: a person's
 * ("your post") or a store's ("Kaiju Imports' post"), and so who hears about
 * it - the person, or everybody who speaks for the store.
 */
interface Owner {
  audience: string[];
  /** The store's name, or null when it is the person's own. */
  store: string | null;
  storeId: string | null;
}

/**
 * Who to tell, minus the voice that did it: a shop reacting under its own
 * post is not news to the people who run the shop.
 */
const listeners = (owner: Owner, actor: Actor) =>
  (owner.storeId && owner.storeId === actor.storeId ? [] : owner.audience);

async function storeOwner(storeId: string, repository: Repo): Promise<Owner | null> {
  const service = parseStoreKey(storeId);
  if (service) {
    const owner = await repository.getUserById(service.ownerId);
    const store = owner ? storeOf(owner, service.kind) : null;
    if (!owner || !store) return null;
    const voices = (store.team ?? []).filter((member) => rightsIn(owner, service.kind, member.userId).includes('voice'));
    return { audience: [owner.id, ...voices.map((member) => member.userId)], store: store.companyName, storeId: storeKey(service.kind, owner.id) };
  }
  const owner = await repository.getUserById(storeId);
  if (!owner?.sellerProfile) return null;
  return { audience: storeCrew(owner, 'posts'), store: owner.sellerProfile.storefrontName, storeId: owner.id };
}

async function postOwner(post: Post, repository: Repo): Promise<Owner> {
  // A forwarder's or artist's post: whoever may speak for the company hears.
  if (post.channel === 'service' && post.service) {
    const owner = await repository.getUserById(post.service.ownerId);
    const store = owner ? storeOf(owner, post.service.kind) : null;
    if (owner && store) {
      const voices = (store.team ?? []).filter((member) => rightsIn(owner, post.service!.kind, member.userId).includes('voice'));
      return { audience: [owner.id, ...voices.map((member) => member.userId)], store: store.companyName, storeId: storeKey(post.service.kind, owner.id) };
    }
  }
  // Said in a shop's own voice, under the shop's name. A person's post on
  // their own wall shares the channel, so the name is what tells them apart -
  // as `withoutShops` reads it.
  if (post.channel === 'seller' && post.voice !== 'visitor') {
    const owner = await repository.getUserById(post.channelId);
    const name = owner?.sellerProfile?.storefrontName;
    if (owner && name && post.authorName === name && !(post.authorId === owner.id && owner.displayName === name)) {
      return { audience: storeCrew(owner, 'posts'), store: name, storeId: owner.id };
    }
  }
  return { audience: [post.authorId], store: null, storeId: null };
}

async function commentOwner(comment: StoredComment, repository: Repo): Promise<Owner> {
  return (comment.asStore ? await storeOwner(comment.asStore, repository) : null)
    ?? { audience: [comment.authorId], store: null, storeId: null };
}

/** The viewer speaking as themselves, for reads that have no voice to choose. */
function personActor(user: Viewer): Actor {
  return { userId: user.id, storeId: null, key: user.id, name: user.displayName };
}

/**
 * A forum's posts without any said in a shop's name.
 *
 * A shop's voice is recognised the way the rest of this file does it: the
 * post carries the storefront's name rather than the person's.
 */
async function withoutShops(posts: Post[], repository: Repo): Promise<Post[]> {
  const authors = new Map((await repository.listUsersByIds([...new Set(posts.map((post) => post.authorId))]))
    .map((user) => [user.id, user]));
  return posts.filter((post) => {
    const author = authors.get(post.authorId);
    return !author?.sellerProfile || author.sellerProfile.storefrontName !== post.authorName
      || author.displayName === post.authorName;
  });
}

/** How long a debate stays open when its author did not say. */
const DEBATE_DEFAULT_HOURS = 72;

/** Said when a shop tries to take part in a forum. */
const MAX_ALSO_FORUMS = 2;
const FORUM_NAME_MAX = 60;
const FORUM_ABOUT_MAX = 200;
const shopsStayOut = () => error(403, 'people_only', 'Forums are for people. Switch to your profile to take part.');
/** A shop has one room - its own. In anybody else's channel you are a customer. */
const shopsStayHome = () => error(403, 'people_only', 'Only people read and write in other shops\' channels. Switch to your profile.');
/** A channel message, touched by a shop that does not own the channel. */
const shopInSomebodyElsesRoom = (post: Post, actor: Actor) =>
  post.channel === 'seller' && post.reach === 'channel' && Boolean(actor.storeId) && actor.storeId !== post.channelId;

/**
 * How much is happening on a post, discounted by age.
 *
 * Shares weigh most because passing something on costs a reputation; comments
 * next because they cost a sentence; a reaction costs a tap. The age discount
 * is gentle - a day-old post with real conversation still beats a fresh one
 * nobody has touched - but it is there, so the list turns over.
 */
export function heat(post: Post, now: number): number {
  const votes = post.poll?.options.reduce((sum, option) => sum + option.voterIds.length, 0) ?? 0;
  // A sale is the strongest thing a post can do: somebody paid because of it.
  // A vote is a tap like a reaction, and counts as one: polls are what people
  // come back to take part in.
  const engagement = (post.reactions?.length ?? post.likeCount)
    + 2 * (post.comments?.length ?? post.replyCount)
    + 3 * (post.shareCount ?? 0)
    + 4 * (post.buyCount ?? 0)
    + votes
    + (post.guess?.guesses.length ?? 0)
    + 2 * (post.contest?.entries.length ?? 0);
  // Reading counts for something before anybody presses anything: an open is
  // half a reaction, and every twenty seconds people spent on it is one more.
  const reading = 0.5 * (post.opens ?? 0) + (post.dwellMs ?? 0) / 20_000;
  // Shown to plenty and touched by nobody: people are scrolling past it.
  const ignored = (post.views ?? 0) >= IGNORED_AFTER_VIEWS && engagement === 0 ? 0.5 : 1;
  const hours = Math.max(0, (now - new Date(post.createdAt).getTime()) / 3_600_000);
  // Something still open to take part in - a poll, a guess, a competition -
  // is worth more while it is open: a closed one can only be read.
  const lift = isLive(post, now) ? LIVE_LIFT + (endsSoon(post, now) ? ENDING_LIFT : 0) : 1;
  return (lift * ignored * (engagement + reading + (lift > 1 ? 1 : 0))) / Math.pow(hours / 24 + 1, 0.6);
}

/** How much an open poll, guess or competition is lifted, and more again in its last day. */
const LIVE_LIFT = 1.6;
const ENDING_LIFT = 0.6;
const ENDING_WINDOW_MS = 24 * 3_600_000;

/** When whatever is open on this post stops taking part, or null when nothing is open. */
export function liveUntil(post: Post, now: number): number | null {
  if (post.contest && !post.contest.settledAt) {
    const phase = contestPhase(post.contest, now);
    if (phase === 'entries') return Date.parse(post.contest.entriesCloseAt);
    if (phase === 'voting') return Date.parse(post.contest.endsAt);
    if (phase === 'shortlisting' || phase === 'judging') return null;
  }
  if (post.guess && !post.guess.revealedAt && Date.parse(post.guess.revealAt) > now) return Date.parse(post.guess.revealAt);
  if (post.referral) return referralPhase(post.referral, now) === 'ended' ? null : Date.parse(post.referral.endsAt);
  if (post.poll && !post.contest && post.poll.options.length > 0) {
    if (!post.poll.closesAt) return Number.POSITIVE_INFINITY;
    const closes = Date.parse(post.poll.closesAt);
    return closes > now ? closes : null;
  }
  return null;
}

export const isLive = (post: Post, now: number) => liveUntil(post, now) !== null;

/** Whether this person has already taken part: voted, guessed, or entered. */
export function playedBy(post: Post, userId: string | null): boolean {
  if (!userId) return false;
  return Boolean(post.poll?.options.some((option) => option.voterIds.includes(userId))
    || post.guess?.guesses.some((entry) => entry.userId === userId)
    || post.contest?.entries.some((entry) => entry.userId === userId)
    || post.referral?.sharers.some((entry) => entry.userId === userId));
}

/** How many open games the Live strip shows. */
const LIVE_SIZE = 10;
/** How long a finished competition stays on the competitions row, with its podium. */
const CONTEST_SHOWN_MS = 3 * 86_400_000;

/**
 * What is open to take part in right now, for the Live strip: polls, guesses
 * and competitions the reader has not joined yet, hottest first, those about
 * to close lifted. Public broadcasts only, and nothing the reader screened out.
 */
function liveFor(posts: readonly Post[], userId: string | null, now: number, score: (post: Post) => number): Post[] {
  return posts
    .filter((post) => isLive(post, now) && !playedBy(post, userId) && !post.repostOf && !post.wallOf
      && post.authorId !== userId && (post.channel === 'forum' || (post.reach ?? 'feed') === 'feed'))
    .sort((a, b) => score(b) - score(a))
    .slice(0, LIVE_SIZE);
}

/** How many Spread the word drives Discover's row carries. */
const SPREADS_SHOWN = 12;

/**
 * Spread the word drives running or about to, for Discover's "Earn store
 * credit" row: running before upcoming, then the most credit per new buyer,
 * then the soonest to end. Shown whether or not the reader has taken part -
 * the row is where they come back to share their link again.
 */
function spreadsOf(posts: readonly Post[], now: number, cap = SPREADS_SHOWN): Post[] {
  const phaseRank = (post: Post) => (referralPhase(post.referral!, now) === 'open' ? 0 : 1);
  return posts
    .filter((post) => post.referral && referralPhase(post.referral, now) !== 'ended')
    .sort((a, b) => phaseRank(a) - phaseRank(b)
      || b.referral!.rewardMinor - a.referral!.rewardMinor
      || a.referral!.endsAt.localeCompare(b.referral!.endsAt))
    .slice(0, cap);
}

/** Competitions running or just finished, open ones first, those closing soonest first. */
function contestsOf(posts: readonly Post[], now: number): Post[] {
  const open = (post: Post) => contestPhase(post.contest!, now) !== 'ended';
  return posts
    .filter((post) => post.contest && (open(post) || now - Date.parse(post.contest.settledAt ?? post.contest.endsAt) < CONTEST_SHOWN_MS))
    .sort((a, b) => Number(open(b)) - Number(open(a))
      || (liveUntil(a, now) ?? Number.POSITIVE_INFINITY) - (liveUntil(b, now) ?? Number.POSITIVE_INFINITY))
    .slice(0, 12);
}
const endsSoon = (post: Post, now: number) => {
  const until = liveUntil(post, now);
  return until !== null && Number.isFinite(until) && until - now < ENDING_WINDOW_MS;
};

/** Views with nothing pressed before a post counts as scrolled past. */
const IGNORED_AFTER_VIEWS = 30;

/**
 * GET /api/social/trending - what everyone is reacting to, followed or not.
 *
 * The feed only shows people you already chose. This is how you find the next
 * ones: the liveliest public posts from any person or shop, with a follow
 * button attached. Your own posts are left out - you know about those.
 */
async function trending(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const actor = await actorFor(request, user, repository);
  if (!actor) return notYours();

  const now = Date.now();
  const [recent, moderated] = await Promise.all([repository.listRecentPosts(200), moderation(repository)]);
  const ranked = recent
    .filter((post) => !moderated.isSuspended(post.channelId) && !moderated.isSuspended(post.authorId))
    .filter((post) => post.channel === 'seller' && (post.reach ?? 'feed') === 'feed')
    .filter((post) => post.authorId !== user.id && post.channelId !== user.id)
    .map((post) => ({ post, score: heat(post, now) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((entry) => entry.post);
  return json(200, { posts: await decorate(ranked, repository, actor) });
}

/** Everyone who reacted, commented or voted, not counting whoever wrote it. */
export function engagedActors(post: Post): Set<string> {
  const actors = new Set<string>();
  for (const reaction of post.reactions ?? []) actors.add(reactionActor(reaction));
  for (const comment of post.comments ?? []) actors.add(actorKey(comment.authorId, comment.asStore));
  for (const option of post.poll?.options ?? []) for (const id of option.voterIds) actors.add(id);
  actors.delete(post.authorId);
  actors.delete(`store:${post.channelId}`);
  return actors;
}

/**
 * A stable number 0-99 for a post and a viewer.
 *
 * Picks who a new post is tried on without storing an audience: the same
 * viewer lands in the same bucket on every load, so a post does not flicker
 * in and out of somebody's feed between refreshes.
 */
function bucket(postId: string, viewerId: string): number {
  let hash = 0x811c9dc5;
  for (const char of `${postId}:${viewerId}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return (hash >>> 0) % 100;
}

/** A broadcast on somebody's feed, as opposed to a room message, a forum post or a wall echo of one. */
export const isBroadcast = (post: Post) =>
  post.channel === 'seller' && (post.reach ?? 'feed') === 'feed' && !post.wallOf;

/** How long a post counts as new, and so may rise. */
const RISING_WINDOW_MS = 48 * 3_600_000;
/** Different people engaging before a new post is shown to everyone. */
const RISING_GRADUATE = 3;
/** Followed posts per page of the home feed. */
const HOME_PAGE = 40;
/** How long after a debate closes its result is put back in front of the people who voted. */
const RESULT_WINDOW_MS = 72 * 3_600_000;

/**
 * Who a viewer is, as far as ranking strangers' posts goes: whose posts they
 * engage with, who they follow, what they saved, and what they asked not to see.
 */
interface Reader {
  /** Null for a guest, who is shown what is proven and nothing tried. */
  userId: string | null;
  actorKey: string | null;
  /** Shops and people followed, by id. */
  watched: ReadonlySet<string>;
  /** Listings saved. */
  wished: ReadonlySet<string>;
  screen: FeedScreen;
  /** Forums they joined. */
  forums: ReadonlySet<string>;
}

const followedActed = (post: Post, watched: ReadonlySet<string>) =>
  (post.reactions ?? []).some((reaction) => watched.has(reaction.asStore ?? reaction.userId))
  || (post.comments ?? []).some((comment) => watched.has(comment.asStore ?? comment.authorId));

/**
 * The new posts rising for this reader.
 *
 * New (under two days old), a broadcast, from somebody else, and either
 * proven - enough different people engaged - or tried on this reader first:
 * they engaged with its author before, somebody they follow reacted to it,
 * it answers their hunt or sells what they saved, or they fall in the stable
 * slice of everybody a new post is tried on - a slice that widens as the post
 * proves itself and closes as it is scrolled past (`risingSeedPercent`). It is
 * also tried on every member of the forum it was said in. A guest gets the
 * proven ones.
 */
function risingFor(
  recent: readonly Post[],
  reader: Reader,
  now: number,
  affinity: ReadonlySet<string>,
  actorsOf: (post: Post) => ReadonlySet<string> = engagedActors,
): Set<string> {
  const rising = new Set<string>();
  for (const post of recent) {
    // A new post in a forum they joined is tried on its members too: that is the room it was said to.
    const forumNew = post.channel === 'forum' && reader.forums.has(post.channelId);
    if ((!isBroadcast(post) && !forumNew) || post.repostOf || now - new Date(post.createdAt).getTime() > RISING_WINDOW_MS) continue;
    if (reader.userId && (post.authorId === reader.userId || post.channelId === reader.userId)) continue;
    if (screens(reader.screen, post)) continue;
    const proven = actorsOf(post).size >= RISING_GRADUATE;
    if (proven) {
      rising.add(post.id);
      continue;
    }
    if (!reader.userId) continue;
    const wanted = (post.audience ?? []).includes(reader.userId) || (post.listingId !== null && reader.wished.has(post.listingId));
    const tried = wanted || forumNew || (!reader.watched.has(post.channelId) && (affinity.has(post.channelId)
      || followedActed(post, reader.watched) || bucket(post.id, reader.userId) < risingSeedPercent(post)));
    if (tried) rising.add(post.id);
  }
  return rising;
}

/** Everything one person follows, read once and cut the ways a feed asks for it. */
export interface Follows {
  /** As stored: shops by id, people as `person:<id>`, services as `kind:ownerId`. */
  keys: ReadonlySet<string>;
  /** Shops alone, by id. */
  shops: ReadonlySet<string>;
  /** Shops, people and services by plain id: who their "people you follow" are. */
  watched: ReadonlySet<string>;
}

const NO_FOLLOWS: Follows = { keys: new Set(), shops: new Set(), watched: new Set() };

async function followsOf(userId: string, repository: Repo): Promise<Follows> {
  // Shops and people, and the freight forwarders and artists followed - whose
  // posts live in channel `kind:ownerId`, so the feed reads them the same way.
  const [follows, services] = await Promise.all([
    repository.listFollowsBy(userId),
    repository.listServiceStoresFollowedBy(userId).catch(() => [] as string[]),
  ]);
  const keys = follows.map((follow) => follow.sellerId);
  return {
    keys: new Set([...keys, ...services]),
    shops: new Set(keys.filter((key) => !isPersonFollow(key))),
    watched: new Set([...keys.map((key) => (isPersonFollow(key) ? key.slice(PERSON_FOLLOW.length) : key)), ...services]),
  };
}

/**
 * How much each thing a person does with a post says about their taste.
 * Doing outweighs looking (see `attentionWeight`): a comment or a save is a
 * choice, where time on screen may be a slow scroll.
 */
export const ACTION_WEIGHT = { react: 1.5, comment: 2, vote: 1.2, save: 2.5 } as const;

/** The taste signal one post gives, at a weight. */
export function tasteSignalOf(post: Post, weight: number): TasteSignal {
  return { channelId: post.channelId, kind: formatOf(post), topics: topicKeysOf(post), weight };
}

/**
 * Teach this person's taste from something they did with a post. Their own
 * posts teach nothing. A bookmark, like the seen batch: a lost race or a
 * failed write is not worth failing the reaction for.
 */
async function learnFrom(repository: Repo, userId: string, post: Post, weight: number): Promise<void> {
  if (post.authorId === userId || post.channelId === userId) return;
  try {
    const me = await repository.getUserById(userId);
    if (!me) return;
    const taste = learnTaste(me.feedPrefs?.taste, [tasteSignalOf(post, weight)], Date.now());
    await repository.updateUser({ ...me, feedPrefs: { ...me.feedPrefs, taste } });
  } catch {
    // Taste is a hint; the action itself has been saved.
  }
}

/**
 * Settle the games among these posts that have come due - debates closed,
 * guesses to reveal, competitions to move on, voters to pay (see play.ts) -
 * and hand back the posts with the settled ones read again, so what is drawn
 * is what was decided.
 */
async function settleDebates(recent: Post[], repository: Repo): Promise<Post[]> {
  // Settling on a read is a courtesy - the games clock settles everything
  // anyway - so a game that will not settle (two readers settling it at once,
  // a payout the store refuses) is left for the clock rather than failing the
  // page it happened to be on.
  let touched: Set<string>;
  try {
    touched = await settlePlay(recent, repository);
  } catch {
    return recent;
  }
  if (touched.size === 0) return recent;
  const fresh = new Map<string, Post>();
  await Promise.all(recent.filter((post) => touched.has(post.id)).map(async (post) => {
    const read = await repository.getPost(post.channelId, post.id);
    if (read) fresh.set(post.id, read);
  }));
  return recent.map((post) => fresh.get(post.id) ?? post);
}

/** How long the reader's own post keeps the top of their feed over a debate result. */
const OWN_ON_TOP_MS = 24 * 3_600_000;

/** GET /api/social/following - the Social tab: the people and shops followed, newest first, and nobody else. */
async function following(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const actor = await actorFor(request, user, repository);
  if (!actor) return notYours();

  // `before` is the next page: older followed posts. New posts from people
  // the reader does not follow are mixed in by time (see `othersFor`), so a
  // new voice is seen here before Discover has had a chance to promote it.
  const before = parseFeedCursor(request.query?.get('before'));
  const limit = pageSizeOf(request.query?.get('limit'));
  const kind = feedKindOf(request.query?.get('kind'));
  // One read of who they follow - shops and people both - serves the page and the cards.
  const [follows, me] = await Promise.all([followsOf(user.id, repository), repository.getUserById(user.id)]);
  const watched = follows.watched;
  const screen = screenOf(me);
  const channelIds = [...watched, user.id];
  // The first unfiltered page also carries the results of debates this person
  // voted in, from the recent window - one read every feed on this instance
  // shares for a few seconds.
  const wantResults = !before && !kind;
  const now = Date.now();
  // The recent window is read once for both: the results, and new voices.
  const [paged, window, moderated] = await Promise.all([
    followedPage(repository, channelIds, limit, before, kind, screen),
    kind ? Promise.resolve([] as Post[]) : repository.listRecentPosts(OTHERS_READ),
    moderation(repository),
  ]);
  const recent = wantResults ? window.slice(0, RESULTS_READ) : [];
  const others = othersFor(user.id, me, watched, screen, window, moderated, now);
  // The others that fall between this page's followed posts - or, on the
  // last page, everything older too - so each turns up once, in its place.
  const oldest = paged.posts.at(-1)?.createdAt ?? null;
  const othersHere = others.filter((post) => (!before || post.createdAt < before.at)
    && (paged.next === null || !oldest || post.createdAt >= oldest));
  const otherIds = new Set(othersHere.map((post) => post.id));
  // Games that have come due are settled before they are drawn: only what is about to be shown.
  const ownFeed = await settleDue([...paged.posts.filter((post) => !moderated.isSuspended(post.channelId) && !moderated.isSuspended(post.authorId)), ...othersHere]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)), now, repository);

  // Debates this viewer voted in, closed lately: the ending of an argument
  // they took part in is news, wherever it was had.
  const voted = !wantResults ? [] : recent.filter((post) => post.debate && post.poll?.closesAt
    && post.poll.closesAt < new Date(now).toISOString()
    && now - Date.parse(post.poll.closesAt) < RESULT_WINDOW_MS
    && post.poll.options.some((option) => option.voterIds.includes(user.id))
    && !screen.hidden.has(post.id) && !moderated.hides(post));
  const results = await settleDue(voted, now, repository);
  const resultIds = new Set(results.map((post) => post.id));

  const followedPosts = ownFeed.filter((post) => !resultIds.has(post.id));
  // What the reader has just said themselves stays where they left it, on
  // top: a debate result is news, but not above their own fresh post.
  const ownFirst = results.length === 0 ? 0
    : followedPosts.findIndex((post) => post.authorId !== user.id || now - Date.parse(post.createdAt) > OWN_ON_TOP_MS);
  const leading = followedPosts.slice(0, ownFirst === -1 ? followedPosts.length : ownFirst);
  const merged: Post[] = [...leading, ...results, ...followedPosts.slice(leading.length)];

  // Where the reader got up to: read before it moves, moved on the first
  // unfiltered page only, and written only when it actually moves.
  const lastVisit = me?.feedPrefs?.seenFeedAt ?? null;
  const newest = !before && !kind ? followedPosts.find((post) => post.authorId !== user.id && !otherIds.has(post.id))?.createdAt ?? null : null;
  // Only a bookmark: two loads of the feed at once both move it, and the one
  // that loses must still show its page rather than "someone else changed this".
  // Written beside the cards being made, not before them: nobody waits on a bookmark.
  const moved = me && newest && (!lastVisit || newest > lastVisit)
    ? repository.updateUser({ ...me, feedPrefs: { ...me.feedPrefs, seenFeedAt: newest } }).catch(() => undefined)
    : undefined;

  const [cards] = await Promise.all([decorate(merged, repository, actor, { followed: watched, follows, me }), moved]);
  return json(200, {
    /** Pass back as `before` for the next page; null when there is none. */
    next: paged.next,
    lastVisit: before ? null : lastVisit,
    posts: cards.map((card) => (resultIds.has(card.post.id) ? { ...card, badges: ['result' as Boost] }
      : otherIds.has(card.post.id) ? { ...card, why: OTHERS_WHY } : card)),
  });
}

/** How far back the home feed looks for posts from people the reader does not follow. */
const OTHERS_WINDOW_MS = 3 * 86_400_000;
/** Recent posts read to find them: the same read Discover's stream shares on this instance. */
const OTHERS_READ = DISCOVER_TUNING.window;
/** How many of those are looked through for debates the reader voted in. */
const RESULTS_READ = 200;
/**
 * At or under this many such posts, every one is shown: a quiet Figmark
 * should never look emptier than it is. Over it, only this many - the ones
 * that suit the reader best - so the people they chose still lead the feed.
 */
const OTHERS_ALL = 30;
const OTHERS_WHY: DiscoverWhy = { kind: 'new', label: 'New on Figmark' };
/**
 * Of those places, how many are kept for the newest posts few people have
 * seen yet: those have had no time to earn reactions, and are exactly what
 * Discover has not shown around.
 */
const OTHERS_UNSEEN = 10;

/**
 * New public posts from people and shops the reader does not follow, newest
 * first. All of them when there are few; when there are many, the ones this
 * reader is likeliest to care about - Discover's own ranking of how lively a
 * post is, lifted by the topics, formats and shops they engage with and what
 * people they follow took part in - then put back in time order.
 */
function othersFor(
  userId: string, me: User | null, watched: ReadonlySet<string>, screen: FeedScreen, recent: readonly Post[],
  moderated: Awaited<ReturnType<typeof moderation>>, now: number,
): Post[] {
  const fresh = recent.filter((post) => !post.repostOf && !post.wallOf
    // Feed posts only: a forum's talk stays in the forum and in Discover.
    && post.channel !== 'forum' && (post.reach ?? 'feed') === 'feed'
    && post.authorId !== userId && post.channelId !== userId
    && !watched.has(post.channelId) && !watched.has(post.authorId)
    && now - Date.parse(post.createdAt) < OTHERS_WINDOW_MS
    && !moderated.hides(post) && !screens(screen, post));
  if (fresh.length <= OTHERS_ALL) return fresh;
  const index = indexOf(recent, engagedActors, topicKeysOf);
  const byId = new Map(recent.map((post) => [post.id, post]));
  const reader: Reader = { userId, actorKey: null, watched, wished: new Set(), screen, forums: new Set() };
  const taken = engagedBy(reader, index, byId);
  const tasted = tasteLiftFor(tasteAt(me?.feedPrefs?.taste, now), taken, screen);
  const L = DISCOVER_TUNING.lift;
  const worth = (post: Post) => excitement(post, now, heat(post, now))
    * tasted(post, index.topics.get(post.id) ?? [])
    * (taken.channels.has(post.channelId) ? L.affinity : 1)
    * (followedActed(post, watched) ? L.followedActed : 1)
    * lessFromLift(screen, post);
  const newestFirst = (a: Post, b: Post) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
  const unseen = fresh.filter((post) => (post.views ?? 0) < DISCOVER_TUNING.explore.undiscoveredViews)
    .sort((a, b) => tasted(b, index.topics.get(b.id) ?? []) * lessFromLift(screen, b) - tasted(a, index.topics.get(a.id) ?? []) * lessFromLift(screen, a)
      || newestFirst(a, b))
    .slice(0, OTHERS_UNSEEN);
  const kept = new Set(unseen.map((post) => post.id));
  const best = fresh.filter((post) => !kept.has(post.id))
    .map((post) => ({ post, score: worth(post) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, OTHERS_ALL - unseen.length)
    .map((entry) => entry.post);
  return [...unseen, ...best].sort(newestFirst);
}

/** Followed posts per page of the home feed, unless the app asks for fewer. */
const HOME_PAGE_MIN = 5;
/** Pages read looking for posts of one kind before handing back what was found so far. */
const KIND_ROUNDS = 5;

function pageSizeOf(raw: string | null | undefined): number {
  const asked = Number(raw);
  return Number.isFinite(asked) && asked > 0 ? Math.max(HOME_PAGE_MIN, Math.min(HOME_PAGE, Math.floor(asked))) : HOME_PAGE;
}

/** The kinds of post the feed can be cut to. */
export type FeedKind = 'photos' | 'polls' | 'sale' | 'flexes';
const FEED_KINDS: readonly FeedKind[] = ['photos', 'polls', 'sale', 'flexes'];

function feedKindOf(raw: string | null | undefined): FeedKind | null {
  return FEED_KINDS.includes(raw as FeedKind) ? (raw as FeedKind) : null;
}

/** Where a feed page stopped: the last post's time, and its id to break a tie. */
export interface FeedCursor { at: string; id?: string }

export function parseFeedCursor(raw: string | null | undefined): FeedCursor | null {
  if (!raw) return null;
  const [at, id] = raw.split('|');
  if (!at || Number.isNaN(Date.parse(at))) return null;
  return id ? { at, id } : { at };
}

/** Whether a post - or what it passes on - is of the kind asked for. */
function ofKind(post: Post, kind: FeedKind): boolean {
  switch (kind) {
    case 'photos': return (post.photoUrls?.length ?? 0) > 0 || Boolean(post.photoUrl);
    case 'polls': return Boolean(post.poll);
    // A shop's drop, or a buyer showing what arrived: both are stock landing.
    case 'sale': return post.kind === 'sale' || Boolean(post.drop || post.delivered);
    case 'flexes': return Boolean(post.flex);
  }
}

/**
 * One page of the followed feed, newest first.
 *
 * Room messages never reach the feed, whatever the read let through, and a
 * post hidden is hidden here too. Cut to one kind, it reads on through older
 * pages until the page is full or a few pages have gone by, so a filter shows
 * the older polls rather than "nothing like that" when the newest page had
 * none; `next` then carries on from the last post looked at, not the last one shown.
 */
async function followedPage(
  repository: Repo, channelIds: readonly string[], limit: number, start: FeedCursor | null, kind: FeedKind | null, screen: FeedScreen,
): Promise<{ posts: Post[]; next: string | null }> {
  const kept: Post[] = [];
  let cursor = start;
  for (let round = 0; round < (kind ? KIND_ROUNDS : 1); round += 1) {
    const page = await repository.listPostsForChannels(channelIds, limit, {
      before: cursor?.at, beforeId: cursor?.id, feedOnly: true,
    });
    const visible = page.filter((post) => (post.channel !== 'seller' || (post.reach ?? 'feed') === 'feed') && !screen.hidden.has(post.id));
    if (kind) {
      // A repost or a wall entry is what it passes on.
      const inner = await Promise.all(visible.map((post) => (post.repostOf
        ? repository.getPost(post.repostOf.channelId, post.repostOf.postId)
        : post.wallOf ? repository.getPost(post.wallOf.forumId, post.wallOf.postId) : Promise.resolve(null))));
      kept.push(...visible.filter((post, index) => ofKind(post, kind) || Boolean(inner[index] && ofKind(inner[index]!, kind))));
    } else {
      kept.push(...visible);
    }
    if (page.length < limit) return { posts: kept, next: null };
    cursor = { at: page.at(-1)!.createdAt, id: page.at(-1)!.id };
    if (kept.length >= limit) break;
  }
  return { posts: kept, next: cursor ? `${cursor.at}|${cursor.id}` : null };
}

/** Settle the games on a page that have come due, reading nothing more to find them. */
async function settleDue(posts: Post[], now: number, repository: Repo): Promise<Post[]> {
  const due = posts.filter((post) => isDue(post, now));
  if (due.length === 0) return posts;
  const settled = new Map((await settleDebates(due, repository)).map((post) => [post.id, post]));
  return posts.map((post) => settled.get(post.id) ?? post);
}

/**
 * GET /api/social/home/new?since=<iso> - how many followed posts arrived after
 * the newest one on screen, and from whom: the "new posts" pill, without
 * reading a page of cards to draw it. Only what is newer than `since` is read.
 */
async function homeNew(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const since = request.query?.get('since') ?? '';
  if (!since || Number.isNaN(Date.parse(since))) return error(400, 'invalid_request', 'Say since when.');
  const repository = await getRepository();
  const [{ watched }, me] = await Promise.all([followsOf(user.id, repository), repository.getUserById(user.id)]);
  const screen = screenOf(me);
  const posts = await repository.listPostsForChannels([...watched], HOME_PAGE, { after: since, feedOnly: true });
  const fresh = posts.filter((post) => post.authorId !== user.id && !screen.hidden.has(post.id));
  return json(200, {
    count: fresh.length,
    names: [...new Set(fresh.map((post) => post.authorName))].slice(0, 3),
  });
}

/** How many of each kind one page of Discover shows. */
const DISCOVER_DEBATES = 10;
const DISCOVER_THREADS = 8;
const DISCOVER_FLEXES = 10;
const DISCOVER_RISING = 10;
/** Pages of Discover there are at most: past this, it is the archive, not discovery. */
const DISCOVER_PAGES = 10;
/** Comments before a conversation counts as a hot debate. */
const HOT_THREAD_COMMENTS = 3;
/**
 * Places a second post from the same channel is pushed down, and a third
 * twice as far: so one busy shop cannot fill a page, without dropping it.
 */
const SPREAD_GAP = 6;
/** Topic chips, hunts and spotted items on the first page. */
const DISCOVER_TOPICS = 24;
/** Listings read for Discover's finds: the most wanted, the newest, and the reader's own categories. */
const FINDS_POOL = 120;
/** How many of the reader's saved items say which categories they like. */
const SAVED_READ = 20;
const DISCOVER_WANTS = 8;
const DISCOVER_SPOTTED = 12;
const TOPIC_WINDOW_MS = 14 * 86_400_000;

/** Somebody reading Discover without an account: nothing is theirs, nothing is voted. */
export const GUEST: Actor = { userId: 'guest', storeId: null, key: 'guest', name: 'Guest' };

/**
 * Reorder a ranked list so nobody's posts sit in a run: each further post
 * from the same channel moves `SPREAD_GAP` places further down than its rank.
 */
function spread(posts: readonly Post[]): Post[] {
  const seen = new Map<string, number>();
  return posts
    .map((post, index) => {
      const count = seen.get(post.channelId) ?? 0;
      seen.set(post.channelId, count + 1);
      return { post, at: index + count * SPREAD_GAP };
    })
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.post);
}

/**
 * GET /api/social/discover - the public side, ranked rather than followed.
 *
 * Two shapes of answer, one ranking behind both.
 *
 * `stream` is the endless one: every public post worth a look, not only the
 * four kinds below, in one order made for whoever asks. Each post is scored by
 * how exciting it is right now (how fast people are arriving, how evenly an
 * argument is split, what is about to close), then by what this reader has
 * shown they like - the shops and forums they engage with, the topics and
 * formats they linger on, what the people they follow took part in - and what
 * they asked to see less of. A greedy pass then spreads it so no channel,
 * format or topic fills a run, and every few places is kept for something
 * outside their usual. Each card says why it is there. `nextCursor` pages on:
 * the cursor carries the moment the visit began and where it got to, and the
 * order is remembered for a couple of minutes, so a later page picks up exactly
 * where the last stopped even while the feed moves underneath. Pages are small
 * and drawn as they are needed, not all at once.
 *
 * When every fresh post has been shown the stream does not stop: the cursor
 * carries on with the next `lap` - older posts, reaching further back, in order
 * of how well they did over their whole life, in a different order each lap.
 * The page says which kind it is (`lap`), so the app can show a post again
 * without taking it for a repeat.
 *
 * `stream=1` asks for the first page of the stream alone and `lists=1` for the
 * lists and rails alone: the app sends both at once and draws posts as soon as
 * the stream answers, instead of after the slowest of the rails. `finds=1` is the
 * slowest rail, the finds from the catalogue, alone, and `lists=1&finds=0` the rest.
 *
 * The four lists - debates, threads, flexes, rising - are the same posts cut
 * by kind, for the tabs that show only one. They page with `page`.
 *
 *   - debates: A-versus-B polls, liveliest first;
 *   - threads: posts - in the feed or in a forum - whose conversation has
 *     taken off, promoted for the comments rather than the post;
 *   - flexes: collection photos, most reacted to first;
 *   - rising: new posts being tried on a wider audience (see `risingFor`),
 *     wider as they prove themselves.
 *
 * The first page carries the rails too - the topics people are posting under,
 * the hunts this person could answer, and items seen in posts that can be
 * bought. A request with a `cursor` is the stream and nothing else.
 *
 * Open to guests, as browsing is everywhere else: a guest has no history, so
 * they get what is proven, shaped by any `interests` the app has noted from
 * what they opened on this device.
 */
async function discover(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.getCurrentUser(request);
  const repository = await getRepository();
  const actor = user ? await actorFor(request, user, repository) : GUEST;
  if (!actor) return notYours();

  const T = DISCOVER_TUNING;
  const wall = Date.now();
  const cursor = decodeCursor(request.query?.get('cursor'), wall);
  // Every page of a visit is ranked as of the moment it began.
  const now = cursor?.at ?? wall;
  const lap = cursor?.lap ?? 0;
  const offset = cursor?.offset ?? 0;
  const seed = cursor?.seed ?? `${user?.id ?? 'guest'}:${now}:${randomUUID().slice(0, 8)}`;
  // `hunts=1` is the one rail the column beside Social shows on a wide screen,
  // without ranking a feed nobody there will see.
  if (request.query?.get('hunts') === '1') {
    const [me, liked] = await Promise.all([
      user ? repository.getUserById(user.id) : Promise.resolve(null),
      user ? repository.listLikedListingIds(user.id) : Promise.resolve([] as string[]),
    ]);
    const saved = liked.length ? repository.listListingsByIds(liked.slice(0, SAVED_READ)) : Promise.resolve([] as Listing[]);
    return json(200, { wants: await wantsFor(user?.id ?? null, me, saved, repository) });
  }

  if (request.query?.get('finds') === '1') {
    const liked = user ? await repository.listLikedListingIds(user.id) : [];
    const saved = liked.length ? repository.listListingsByIds(liked.slice(0, SAVED_READ)) : Promise.resolve([] as Listing[]);
    return json(200, await findsFor(user?.id ?? null, liked, saved, repository));
  }

  // The app reads the stream and the lists as two requests, so the first posts
  // never wait on the rails: `stream=1` is the first page of the stream alone,
  // `lists=1` is the lists and rails alone. With neither, both come at once.
  const only = request.query?.get('stream') === '1' ? 'stream' : request.query?.get('lists') === '1' ? 'lists' : null;
  // The finds read the whole top of the catalogue, so the app asks for them apart.
  const withFinds = request.query?.get('finds') !== '0';
  const requested = Math.min(DISCOVER_PAGES - 1, Math.max(0, Math.floor(Number(request.query?.get('page')) || 0)));
  const page = cursor || only === 'stream' ? 0 : requested;
  const wantStream = cursor !== null || only === 'stream' || (only === null && page === 0);
  const wantLists = cursor === null && only !== 'stream';
  const interests = user ? [] : (request.query?.get('interests') ?? '').split(',')
    .map((word) => tagKey(clip(word.trim(), 40))).filter(Boolean).slice(0, 8);

  const [recentRead, me, follows, liked, moderated, forums] = await Promise.all([
    // Going round again reaches back further than the fresh stream does.
    repository.listRecentPosts(lap > 0 ? T.replay.window : T.window),
    user ? repository.getUserById(user.id) : Promise.resolve(null),
    user ? followsOf(user.id, repository) : Promise.resolve(NO_FOLLOWS),
    user ? repository.listLikedListingIds(user.id) : Promise.resolve([] as string[]),
    moderation(repository),
    user ? repository.listForums() : Promise.resolve([] as Forum[]),
  ]);
  const watched = follows.watched;
  const recent = wantLists && page === 0 ? await settleDebates(recentRead, repository) : recentRead;
  const screen = user ? screenOf(me) : NO_SCREEN;
  const reader: Reader = {
    userId: user?.id ?? null,
    actorKey: user ? actor.key : null,
    watched,
    wished: new Set(liked),
    screen,
    forums: new Set(forums.filter((forum) => user && forum.memberIds?.includes(user.id)).map((forum) => forum.id)),
  };
  const index = indexOf(recent, engagedActors, topicKeysOf);
  const actorsOf = (post: Post) => index.actors.get(post.id) ?? engagedActors(post);
  const byId = new Map(recent.map((post) => [post.id, post]));
  const taken = engagedBy(reader, index, byId);
  const affinity = taken.channels;

  const removed = (post: Post) => moderated.hides(post);
  const reported = (post: Post) => moderated.mark(post.channel === 'forum' ? 'forum_post' : 'post', post.id, null).underReview;
  const L = T.lift;
  /** How much this reader's own signals move a post. */
  const lift = (post: Post) => {
    let by = 1;
    if (affinity.has(post.channelId)) by *= L.affinity;
    if (followedActed(post, watched)) by *= L.followedActed;
    if (post.listingId && reader.wished.has(post.listingId)) by *= L.wished;
    by *= lessFromLift(screen, post);
    if (reported(post)) by *= L.reported;
    return by;
  };
  // Public and first-hand: no room messages, no wall echoes, no reposts; and
  // nothing taken down, muted or hidden.
  const open = recent.filter((post) => !post.repostOf && !post.wallOf
    && (post.channel === 'forum' || (post.reach ?? 'feed') === 'feed')
    && !removed(post) && !screens(screen, post));
  const risingIds = risingFor(open, reader, now, affinity, actorsOf);
  const heats = new Map(open.map((post) => [post.id, heat(post, now)]));

  // ── the stream ───────────────────────────────────────────────────────────
  const taste = tasteAt(me?.feedPrefs?.taste, now);
  for (const word of interests) taste.topics[word] = 3;
  // What a member picked while signing up is a start, not a verdict: only where
  // nothing they have done since says otherwise.
  for (const picked of me?.about?.interests ?? []) {
    for (const word of picked.split('&').map((piece) => tagKey(piece.trim())).filter(Boolean)) taste.topics[word] ??= 2;
  }
  const tasted = tasteLiftFor(taste, taken, screen);
  const pool = open.filter((post) => post.authorId !== user?.id && post.channelId !== user?.id);
  let pageIds: Placed[] = [];
  let nextCursor: string | null = null;
  if (wantStream) {
    // Scoring every post is the work; a page of a visit already ranked skips it.
    const build = (): Candidate[] => pool.map((post) => {
      const topics = index.topics.get(post.id) ?? [];
      let by = lift(post) * tasted(post, topics);
      if (post.channel === 'forum' && reader.forums.has(post.channelId)) by *= L.forumMember;
      if (playedBy(post, user?.id ?? null)) by *= L.played;
      const base = heats.get(post.id) ?? 0;
      // Fresh: what is exciting now. A lap: what did best over its whole life, in a new order each time round.
      const worth = lap > 0
        ? (evergreen(post, now, base) + T.replay.floor) * shuffleBy(seed, lap, post.id)
        : excitement(post, now, base);
      const known = affinity.has(post.channelId) || watched.has(post.channelId) || watched.has(post.authorId)
        || (taste.channels[post.channelId] ?? 0) >= 1;
      return {
        id: post.id,
        score: Math.max(1e-9, worth * by),
        channel: post.channelId,
        author: post.authorId,
        format: formatOf(post),
        topics,
        explorer: lap === 0 && !known && (post.views ?? 0) < T.explore.undiscoveredViews && !lessFrom(screen, post),
      };
    });
    const placed = rankedStream(build, new Set(pool.map((post) => post.id)), pool.length,
      `${reader.userId ?? 'guest'}|${now}|${seed}|${lap}`, offset, `${seed}:${lap}`);
    pageIds = placed.slice(offset, offset + T.pageSize);
    if (offset + T.pageSize < pool.length) nextCursor = encodeCursor({ at: now, offset: offset + T.pageSize, seed, lap });
    // Everything has been shown: go round again with what did best, unless there is too little to go round.
    else if (pool.length >= T.replay.minPool && lap < T.replay.maxLaps) nextCursor = encodeCursor({ at: now, offset: 0, seed, lap: lap + 1 });
  }
  const exploring = new Set(pageIds.filter((entry) => entry.explore).map((entry) => entry.id));
  const streamPosts = pageIds.map((entry) => byId.get(entry.id)).filter((post): post is Post => Boolean(post));
  const explain = {
    now, reader, raw: byId,
    risingIds, exploring, replay: lap > 0,
  };

  if (!wantLists) {
    const cards = await decorate(streamPosts, repository, actor, { me, follows });
    return json(200, { stream: explained(cards, explain), nextCursor, lap });
  }

  // ── the lists, for the tabs ──────────────────────────────────────────────
  const score = new Map(open.map((post) => [post.id, heats.get(post.id)! * lift(post)]));
  const ranked = (a: Post, b: Post) => score.get(b.id)! - score.get(a.id)! || b.createdAt.localeCompare(a.createdAt);
  const reactionsOf = (post: Post) => post.reactions?.length ?? post.likeCount;
  const commentsOf = (post: Post) => post.comments?.length ?? post.replyCount;
  const allDebates = spread(open.filter((post) => post.debate && post.poll).sort(ranked));
  const allFlexes = spread(open.filter((post) => post.flex && !post.debate)
    .sort((a, b) => reactionsOf(b) * lift(b) - reactionsOf(a) * lift(a) || ranked(a, b)));
  const kinded = new Set([...allDebates, ...allFlexes].map((post) => post.id));
  const talk = (post: Post) => (commentsOf(post) * lift(post)) / Math.pow((now - Date.parse(post.createdAt)) / 86_400_000 + 1, 0.6);
  const allThreads = spread(open.filter((post) => !kinded.has(post.id) && commentsOf(post) >= HOT_THREAD_COMMENTS)
    .sort((a, b) => talk(b) - talk(a)));
  const threaded = new Set(allThreads.map((post) => post.id));
  const allRising = spread(open.filter((post) => risingIds.has(post.id) && !kinded.has(post.id) && !threaded.has(post.id))
    .sort((a, b) => actorsOf(b).size - actorsOf(a).size || ranked(a, b)));

  const slice = (list: Post[], size: number) => list.slice(page * size, (page + 1) * size);
  const debates = slice(allDebates, DISCOVER_DEBATES);
  const threads = slice(allThreads, DISCOVER_THREADS);
  const flexes = slice(allFlexes, DISCOVER_FLEXES);
  const rising = slice(allRising, DISCOVER_RISING);
  const more = page + 1 < DISCOVER_PAGES && (
    allDebates.length > (page + 1) * DISCOVER_DEBATES || allThreads.length > (page + 1) * DISCOVER_THREADS
    || allFlexes.length > (page + 1) * DISCOVER_FLEXES || allRising.length > (page + 1) * DISCOVER_RISING);

  // The Live strip and the competitions row ride on the first page.
  const live = page === 0 ? liveFor(open, user?.id ?? null, now, (post) => score.get(post.id) ?? 0) : [];
  const contests = page === 0 ? contestsOf(open, now) : [];
  const spreads = page === 0 ? spreadsOf(open, now) : [];
  const listed = [...debates, ...threads, ...flexes, ...rising];
  const listedIds = new Set(listed.map((post) => post.id));
  // With both asked for at once, the stream's page shares the one decorate.
  const streamFirst = wantStream ? streamPosts : [];
  const extra = [...new Map([...live, ...contests, ...spreads, ...streamFirst].filter((post) => !listedIds.has(post.id)).map((post) => [post.id, post])).values()];
  // The cards and the three rails are independent reads: together, not one
  // after another. What the reader saved is read once for the two that ask.
  const saved = page === 0 && liked.length ? repository.listListingsByIds(liked.slice(0, SAVED_READ)) : Promise.resolve([] as Listing[]);
  const [cards, rails] = await Promise.all([
    decorate([...listed, ...extra], repository, actor, { me, follows }),
    page === 0
      ? Promise.all([
          wantsFor(user?.id ?? null, me, saved, repository),
          spottedIn(open, user?.id ?? null, score, repository),
          withFinds ? findsFor(user?.id ?? null, liked, saved, repository) : {},
        ]).then(([wants, spotted, found]) => ({ topics: topicsOf(open, now), wants, spotted, ...found }))
      : {},
  ]);
  const byCard = new Map(cards.map((card) => [card.post.id, card]));
  const pick = (posts: Post[]) => posts.map((post) => byCard.get(post.id)).filter((card): card is PostCard => Boolean(card));

  return json(200, {
    ...(page === 0 ? { live: pick(live), contests: pick(contests), spreads: pick(spreads) } : {}),
    debates: pick(debates),
    threads: pick(threads),
    flexes: pick(flexes),
    rising: pick(rising).map((card) => ({ ...card, badges: ['rising'] as Boost[] })),
    ...(wantStream ? { stream: explained(pick(streamFirst), explain), nextCursor, lap } : {}),
    ...rails,
    next: more ? page + 1 : null,
  });
}

/**
 * Order the candidates for this visit, and remember the order.
 *
 * The first page ranks a little further ahead than it shows; a later page asks
 * for the same visit by key, finds that order and reads on from it - without
 * scoring a single post, which is why `build` is a function and only called
 * when needed. If the remembered order has run out - or was never kept, on
 * another instance - the ranking is redone and carries on after the places
 * already given, so what a reader has seen is never moved, repeated or skipped.
 * What they have not been given yet is dropped if it is no longer fit to show
 * (hidden, taken down, muted) since the order was made.
 */
function rankedStream(
  build: () => Candidate[],
  fit: ReadonlySet<string>,
  poolSize: number,
  key: string,
  offset: number,
  seed: string,
): Placed[] {
  const need = Math.min(poolSize, offset + DISCOVER_TUNING.pageSize * 4);
  const kept = (readSnapshot(key, Date.now()) ?? []).filter((entry, place) => place < offset || fit.has(entry.id));
  if (kept.length >= need || kept.length >= poolSize) return kept;
  const candidates = build();
  const byCandidate = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const given = kept.flatMap((entry) => (byCandidate.has(entry.id) ? [byCandidate.get(entry.id)!] : []));
  const more = rankStream(candidates, need - kept.length, seed, given);
  const out = [...kept, ...more];
  writeSnapshot(key, out, Date.now());
  return out;
}

/** Put the one-line reason on each card of the stream, and the rising badge where it applies. */
function explained(
  cards: PostCard[],
  context: {
    now: number;
    reader: Reader;
    /** The posts as stored: a card's own copy has had its poll and reactions taken out. */
    raw: ReadonlyMap<string, Post>;
    risingIds: ReadonlySet<string>;
    exploring: ReadonlySet<string>;
    /** The stream is going round again with older posts. */
    replay: boolean;
  },
): PostCard[] {
  return cards.map((card) => {
    const post = context.raw.get(card.post.id) ?? card.post;
    const until = liveUntil(post, context.now);
    const live = until !== null;
    const rising = context.risingIds.has(post.id);
    const fill = card.listing?.fill;
    const reason = whyOf({
      endsInMs: until !== null && Number.isFinite(until) ? until - context.now : null,
      live,
      play: !live ? null : post.contest ? 'contest' : post.guess ? 'guess' : post.referral ? 'spread' : 'poll',
      followedActed: card.followedActed?.count ?? 0,
      forumJoined: post.channel === 'forum' && context.reader.forums.has(post.channelId),
      contested: contestedness(post),
      velocity: velocity(post, context.now),
      rising,
      explore: context.exploring.has(post.id),
      replay: context.replay,
      left: card.listing && card.listing.buyable !== false ? card.listing.left ?? null : null,
      fill: fill ? { joined: fill.joined, total: fill.total } : null,
      prize: post.contest?.prizes.length ? 'contest' : post.debate?.prize ? 'debate' : post.poll?.reward ? 'reward' : post.referral ? 'spread' : null,
      bought: post.buyCount ?? 0,
      shared: post.shareCount ?? 0,
      comments: post.comments?.length ?? post.replyCount,
      ageMs: context.now - Date.parse(post.createdAt),
    });
    return { ...card, ...(reason ? { why: reason } : {}), ...(rising ? { badges: ['rising'] as Boost[] } : {}) };
  });
}

/** The topics a post files itself under: its #words and the labels on a shelf's pieces. */
export function topicKeysOf(post: Post): string[] {
  return [...new Set([
    ...hashtagsIn(post.body),
    ...(post.flex?.hotspots ?? []).map((spot) => tagKey(spot.label)).filter((key) => key.length >= 3),
  ])];
}

/** How many of the reader's latest engagements are read for taste: recent ones say the most. */
const ENGAGED_TASTE_POSTS = 80;

function engagedBy(reader: Reader, index: EngagementIndex, byId: ReadonlyMap<string, Post>): Engaged {
  const taken: Engaged = { channels: new Set(), topics: new Map(), formats: new Map() };
  if (!reader.userId) return taken;
  const ids = new Set([...(index.byActor.get(reader.userId) ?? []), ...(reader.actorKey ? index.byActor.get(reader.actorKey) ?? [] : [])]);
  let counted = 0;
  for (const id of ids) {
    const post = byId.get(id);
    if (!post) continue;
    taken.channels.add(post.channelId);
    if (counted++ >= ENGAGED_TASTE_POSTS) continue;
    for (const topic of index.topics.get(id) ?? []) taken.topics.set(topic, (taken.topics.get(topic) ?? 0) + DISCOVER_TUNING.taste.engaged);
    const format = formatOf(post);
    taken.formats.set(format, (taken.formats.get(format) ?? 0) + DISCOVER_TUNING.taste.engaged);
  }
  return taken;
}

/** The topics people are posting under lately, most used first. */
function topicsOf(posts: readonly Post[], now: number): TopicChip[] {
  const counts = new Map<string, TopicChip>();
  for (const post of posts) {
    if (now - Date.parse(post.createdAt) > TOPIC_WINDOW_MS) continue;
    for (const key of topicKeysOf(post)) {
      const chip = counts.get(key) ?? { key, label: tidyLabel(key), posts: 0 };
      chip.posts += 1;
      counts.set(key, chip);
    }
  }
  return [...counts.values()]
    // A word on one post is a word, not a topic - unless there is little else.
    .filter((chip, _index, all) => chip.posts >= 2 || all.length <= DISCOVER_TOPICS)
    .sort((a, b) => b.posts - a.posts || a.key.localeCompare(b.key))
    .slice(0, DISCOVER_TOPICS);
}

/**
 * The top of the catalogue, the same for everybody: the biggest read Discover
 * has, so it is held as the recent posts are (listRecentPosts). For a moment it
 * is handed out as it is, and for a little longer while a new one is read behind it.
 * Who sells each item is read afresh every time (feedCards), so a shop that
 * stops taking orders leaves at once.
 */
const TOP_FRESH_MS = 15_000;
const TOP_STALE_MS = 30_000;
interface TopHeld { at: number; read: Promise<Listing[][]>; next?: boolean }
const topHeld = new WeakMap<object, TopHeld>();

function catalogueTop(repository: Repo): Promise<Listing[][]> {
  const read = (): TopHeld => ({
    at: Date.now(),
    read: Promise.all([
      repository.listListings({ sort: 'popular', limit: FINDS_POOL }),
      repository.listListings({ limit: FINDS_POOL }),
    ]),
  });
  const held = topHeld.get(repository);
  const age = held ? Date.now() - held.at : Infinity;
  if (held && age < TOP_STALE_MS) {
    if (age >= TOP_FRESH_MS && !held.next) {
      held.next = true;
      const next = read();
      next.read.then(() => topHeld.set(repository, next), () => { held.next = false; });
    }
    return held.read;
  }
  const first = read();
  topHeld.set(repository, first);
  // A failed read is not kept: the next reader tries again.
  first.read.catch(() => { if (topHeld.get(repository) === first) topHeld.delete(repository); });
  return first.read;
}

/**
 * Discover's finds, ranked here over the live catalogue rather than on the
 * device over one page of it: the most wanted, the newest (where restocks and
 * price cuts surface) and the categories this reader saves from, which are
 * also what Discover says it is leaning towards.
 */
async function findsFor(userId: string | null, liked: readonly string[], savedRead: Promise<readonly Listing[]>, repository: Repo): Promise<{
  finds: { listing: Awaited<ReturnType<typeof feedCards>>[number]; why: FindWhy }[];
  leaning: string[];
}> {
  const everybodys = catalogueTop(repository);
  // Looked at below; until then a failure here must not go unhandled.
  everybodys.catch(() => undefined);
  const counts = new Map<string, number>();
  for (const listing of await savedRead) counts.set(listing.category, (counts.get(listing.category) ?? 0) + 1);
  const leaning = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([category]) => category);
  const hobbies = new Set(leaning);
  const [shared, theirs] = await Promise.all([
    everybodys,
    hobbies.size ? repository.listListings({ categories: leaning, sort: 'popular', limit: FINDS_POOL }) : Promise.resolve([] as Listing[]),
  ]);
  const pool = [...shared, theirs].flat().filter((listing) => !isExpired(listing)
    && (listing.quantityMode === 'multiple' || listing.quantityAvailable > 0 || Boolean(listing.preOrder)));
  const ranked = rankFinds(pool, hobbies, userId, Date.now());
  const why = new Map(ranked.map((entry) => [entry.listing.id, entry.why]));
  const cards = await feedCards(repository, ranked.map((entry) => entry.listing), new Set(liked));
  return { finds: cards.map((card) => ({ listing: card, why: why.get(card.id)! })), leaning };
}

/**
 * The hunts this person could do something about.
 *
 * A shop sees the hunts in the categories it sells; a collector, the ones in
 * the categories they save from - somebody else hunting the same thing is a
 * reason to join the hunt. Then, for everybody, the hunts with most people on
 * them, newest first.
 */
async function wantsFor(userId: string | null, me: User | null, savedRead: Promise<readonly Listing[]>, repository: Repo): Promise<WantRow[]> {
  const [wants, stock, saved] = await Promise.all([
    repository.listOpenWants({ limit: 60 }),
    userId && me?.sellerProfile ? repository.listListings({ sellerId: userId, limit: 50 }) : Promise.resolve([] as Listing[]),
    savedRead,
  ]);
  const moderated = await moderation(repository);
  const open = wants.filter((want) => want.buyerId !== userId && !moderated.isSuspended(want.buyerId));
  if (open.length === 0) return [];
  const sells = new Set(stock.map((listing) => listing.category));
  const collects = new Set(saved.map((listing) => listing.category));
  const why = (category: string) => (sells.has(category) ? `You sell ${category}` : collects.has(category) ? `You collect ${category}` : null);
  return open
    .map((want) => ({ want, why: why(want.category) }))
    .sort((a, b) => Number(Boolean(b.why)) - Number(Boolean(a.why))
      || (b.want.seekerCount ?? 1) - (a.want.seekerCount ?? 1)
      || b.want.createdAt.localeCompare(a.want.createdAt))
    .slice(0, DISCOVER_WANTS)
    .map(({ want, why: reason }) => ({
      id: want.id,
      buyerId: want.buyerId,
      buyerName: want.buyerName,
      buyerHandle: want.buyerHandle,
      title: want.title,
      category: want.category,
      budgetMinor: want.budgetMinor,
      currency: want.currency,
      photoUrl: want.photoUrls?.[0] ?? null,
      seekerCount: want.seekerCount ?? 1,
      offerCount: want.offerCount,
      why: reason ?? ((want.seekerCount ?? 1) > 1 ? `${want.seekerCount} hunting` : null),
    }));
}

/**
 * Items somebody showed on their shelf or put up in a debate that can be
 * bought right now - the post was the advert nobody paid for. Their own
 * shop's things are not "spotted", and neither are the reader's.
 */
async function spottedIn(posts: readonly Post[], userId: string | null, score: ReadonlyMap<string, number>, repository: Repo): Promise<SpottedItem[]> {
  const seen = new Map<string, { post: Post; how: SpottedItem['how'] }>();
  for (const post of [...posts].sort((a, b) => (score.get(b.id) ?? 0) - (score.get(a.id) ?? 0))) {
    const ids: string[] = [
      ...(post.flex?.hotspots ?? []).flatMap((spot) => (spot.status === 'for_sale' && spot.listingId ? [spot.listingId] : [])),
      ...(post.debate?.listingIds ?? []).flatMap((id) => (id ? [id] : [])),
    ];
    for (const id of ids) if (!seen.has(id)) seen.set(id, { post, how: post.debate ? 'debate' : 'flex' });
    if (seen.size >= DISCOVER_SPOTTED * 2) break;
  }
  if (seen.size === 0) return [];
  const listings = new Map((await repository.listListingsByIds([...seen.keys()])).map((listing) => [listing.id, listing]));
  return [...seen.entries()]
    .map(([id, where]) => ({ listing: listings.get(id), ...where }))
    .filter((entry): entry is { listing: Listing; post: Post; how: SpottedItem['how'] } => Boolean(entry.listing))
    .filter(({ listing, post }) => listing.sellerId !== userId && listing.sellerId !== post.authorId
      && listing.sellerId !== post.channelId && saleState(listing).buyable && !listing.unlisted && !listing.feeHold)
    .slice(0, DISCOVER_SPOTTED)
    .map(({ listing, post, how }) => ({
      listingId: listing.id,
      title: listing.title,
      priceMinor: listing.priceMinor,
      currency: listing.currency,
      photoUrl: leadPhotoOf(listing),
      postId: post.id,
      channelId: post.channelId,
      spottedBy: post.authorName,
      how,
    }));
}

/**
 * GET /api/social/shareable?as=<shop> - the items a shop can put in a post.
 *
 * Only for whoever may speak for the shop: nobody else has a reason to see an
 * unsorted list of somebody's stock, and posting it is theirs alone.
 */
async function shareable(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const actor = await actorFor(request, user, repository);
  if (!actor) return notYours();
  if (!actor.storeId || parseStoreKey(actor.storeId)) return json(200, { listings: [] });
  const listings = await repository.listListings({ sellerId: actor.storeId, limit: 40 });
  return json(200, {
    listings: listings.map((listing) => ({
      id: listing.id,
      title: listing.title,
      priceMinor: listing.priceMinor,
      currency: listing.currency,
      condition: listing.condition,
      photoUrl: leadPhotoOf(listing),
    })),
  });
}

/** GET /api/me/posts - everything this account wrote, newest first, for its own profile. */
async function myPosts(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const posts = (await repository.listPostsByAuthor(user.id))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return json(200, { posts: await decorate(posts, repository, personActor(user)) });
}

/** Posts on one page of a person's own list. */
const PERSON_PAGE = 30;

/** Messages and posts on one page of a channel or forum. */
const ROOM_PAGE = 100;

/** A few more than a page are read: one to know there is another page, the rest for posts not out yet, which the read leaves out. */
const ROOM_SLACK = 10;

/** Where a page of posts ended, to ask for the next with `?before=`. */
const pageMark = (last: Post | undefined): string | null => (last ? `${last.createdAt}|${last.id}` : null);

/** The page asked for with `?before=`: everything, when it was not. */
function pageBefore(request: HttpRequest): { before?: string; beforeId?: string } {
  const [before, beforeId] = (request.query?.get('before') ?? '').split('|');
  return before ? { before, beforeId } : {};
}

/** The posts of one room from a place in it, and where the page after them starts. */
async function roomPage(repository: Repo, channelId: string, from: { before?: string; beforeId?: string; feedOnly?: boolean } = {}) {
  const read = await repository.listPostsForChannels([channelId], ROOM_PAGE + ROOM_SLACK, from);
  const posts = read.slice(0, ROOM_PAGE);
  return { posts, older: read.length > ROOM_PAGE ? pageMark(posts.at(-1)) : null };
}

/**
 * GET /api/users/{id}/posts - what one person has said in the open, newest first.
 *
 * For their collector page: forum posts and the posts on their own feed -
 * polls, debates, flexes - in their own voice. A shop's channel is for its
 * followers, so a person's messages there are not this page's to repeat, a
 * post kept to the channel stays there, and a post in a shop's name belongs on
 * the shop's page.
 */
async function personPosts(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');
  const repository = await getRepository();
  const auth = await getAuthService();
  const viewer = await auth.getCurrentUser(request);
  const open = (await moderation(repository)).isSuspended(id) ? [] : (await repository.listPostsByAuthor(id))
    .filter((post) => post.channel === 'forum' || Boolean(post.wallOf)
      || (post.channel === 'seller' && post.channelId === id && (post.reach ?? 'feed') === 'feed'))
    .sort(feedOrder);
  const actor: Actor = viewer ? personActor(viewer) : { userId: '', storeId: null, key: '', name: '' };
  // A page at a time, saying how many there are and where the next one starts.
  const theirs = await withoutShops(open, repository);
  const rest = theirs.filter((post) => inPage(post, pageBefore(request)));
  const shown = rest.slice(0, PERSON_PAGE);
  return json(200, {
    posts: await decorate(shown, repository, actor),
    total: theirs.length,
    older: rest.length > shown.length ? pageMark(shown.at(-1)) : null,
  });
}

/**
 * GET /api/social/channels - one row per seller you follow, newest post first.
 *
 * The message-list shape: who, what they last said, and when. Ordered by that
 * last post rather than by name, so a channel that just moved comes to the top.
 */
async function channels(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const followed = await repository.listFollowedSellerIds(user.id);
  const followedSet = new Set(followed);
  // Your own shop is always here, whether or not you follow yourself, and
  // whether or not it has ever been posted in: it is the one channel you write
  // rather than read, so an empty one is a prompt, not an absence. Shops you
  // help run count too - a manager posting for a shop needs its channel.
  const owners = await repository.listStoresManagedBy(user.id);
  const run = owners.filter((owner) => can(owner, user.id, 'posts')).map((owner) => owner.id);
  const mineToo = [...new Set([...followed, ...run, user.id])];
  const candidates = await repository.listUsersByIds(mineToo);

  // Only a shop has a channel. A person's page is where their own posts live;
  // a channel is a shopfront's address book, and giving one to every account
  // would fill this list with rooms nobody has any reason to open.
  const shops = candidates.filter((account: User) => account.sellerProfile && !account.suspended);

  const rowFrom = (seller: User, posts: Post[]) => {
    const latest = posts[0] ?? null;
    return {
      sellerId: seller.id,
      name: seller.sellerProfile?.storefrontName ?? seller.displayName,
      handle: seller.sellerProfile?.username ?? seller.username ?? null,
      photoUrl: seller.sellerProfile?.photoUrl ?? null,
      tier: seller.sellerProfile ? sellerTierOf(seller) : null,
      pro: isProActive(seller.pro),
      bio: seller.sellerProfile?.bio ?? '',
      followerCount: seller.sellerProfile?.followerCount ?? 0,
      following: followedSet.has(seller.id),
      mine: can(seller, user.id, 'posts'),
      lastPost: latest?.body ?? null,
      lastPostAt: latest?.createdAt ?? null,
      lastPostKind: latest?.kind ?? null,
      lastPostBy: latest?.authorName ?? null,
      pinned: posts.some((post) => post.pinned),
      recent: posts.filter((post) => post.authorId !== user.id).map((post) => post.createdAt),
    };
  };

  // The newest few per room, not one: the app counts what arrived since you
  // last looked, and it needs the times to do it without a read receipt per room.
  const rows = await Promise.all(shops.map(async (seller) => rowFrom(seller, await repository.listPosts(seller.id, 20))));
  // Yours on top, then whoever spoke most recently.
  rows.sort(
    (a, b) => Number(b.mine) - Number(a.mine) || (b.lastPostAt ?? '').localeCompare(a.lastPostAt ?? ''),
  );

  // Rooms you are not in yet, busiest first: a channel list that only ever
  // shows what you already chose never grows.
  // Read from the newest posts anywhere - one shared, cached window - rather
  // than a query per shop on the platform: a room nobody has spoken in lately
  // is not one to recommend anyway.
  // Only the shops that spoke lately are read, not every shop there is.
  const recent = (await repository.listRecentPosts(200))
    .filter((post) => post.channel === 'seller' && !mineToo.includes(post.channelId));
  const strangers = new Map((await repository.listUsersByIds([...new Set(recent.map((post) => post.channelId))]))
    .filter((owner) => owner.sellerProfile && !owner.suspended)
    .map((owner) => [owner.id, owner]));
  const byRoom = new Map<string, Post[]>();
  for (const post of recent) {
    if (!strangers.has(post.channelId)) continue;
    const list = byRoom.get(post.channelId) ?? [];
    if (list.length < 20) list.push(post);
    byRoom.set(post.channelId, list);
  }
  const discover = [...byRoom.entries()]
    .map(([id, posts]) => rowFrom(strangers.get(id)!, posts))
    .sort((a, b) => b.recent.length - a.recent.length || (b.lastPostAt ?? '').localeCompare(a.lastPostAt ?? ''))
    .slice(0, 8);

  return json(200, { channels: [...rows, ...await serviceChannels(user.id, repository)], discover });
}

/**
 * The company channels of the freight forwarders and artists this person
 * follows or works for, as rows of the same list. Each opens on the store's
 * own page, where its channel lives.
 */
async function serviceChannels(userId: string, repository: Repo) {
  const [followed, owners] = await Promise.all([
    repository.listServiceStoresFollowedBy(userId).catch(() => [] as string[]),
    repository.listServiceStoreOwners(),
  ]);
  const follows = new Set(followed);
  const picked = owners.flatMap((owner) => (['forwarder', 'artist'] as const).flatMap((kind) => {
    const store = storeOf(owner, kind);
    if (!store) return [];
    const key = `${kind}:${owner.id}`;
    const rights = rightsIn(owner, kind, userId);
    return follows.has(key) || rights.length > 0 ? [{ owner, kind, store, key, mine: rights.includes('voice') }] : [];
  }));
  const rows = await Promise.all(picked.slice(0, 40).map(async ({ kind, store, key, mine }) => {
    const latest = (await repository.listServiceWork<ChannelMessage>(key, 'chat', 20));
    const last = latest[0] ?? null;
    return {
      sellerId: key,
      href: `/services/${kind}/${store.directorySlug}?tab=channel`,
      service: kind,
      name: store.companyName,
      handle: null,
      photoUrl: store.logoUrl ?? null,
      tier: null,
      bio: store.tagline ?? '',
      followerCount: 0,
      following: follows.has(key),
      mine,
      lastPost: last?.body ?? null,
      lastPostAt: last?.createdAt ?? null,
      lastPostKind: null,
      lastPostBy: last?.authorName ?? null,
      pinned: false,
      recent: latest.filter((row) => row.authorId !== userId).map((row) => row.createdAt),
    };
  }));
  return rows.sort((a, b) => (b.lastPostAt ?? '').localeCompare(a.lastPostAt ?? ''));
}

/** GET /api/social/channels/{id} - one channel or forum, newest first. */
async function channelThread(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const viewer = await auth.requireAuth(request);
  const channelId = request.params.id;
  if (!channelId) return error(400, 'invalid_channel', 'A channel id is required.');

  const repository = await getRepository();
  const actor = await actorFor(request, viewer, repository);
  if (!actor) return notYours();
  const from = pageBefore(request);
  const [{ posts, older }, followed] = await Promise.all([
    roomPage(repository, channelId, from),
    repository.listFollowedSellerIds(viewer.id),
  ]);
  const forum = await repository.getForum(channelId);
  const seller = forum ? null : await repository.getUserById(channelId);

  if (!forum && (!seller?.sellerProfile || (seller.suspended && !can(seller, viewer.id, 'posts')))) {
    return error(404, 'not_found', 'There is no forum or channel here. The link may be mistyped, or it has closed.');
  }
  if (!forum && actor.storeId && actor.storeId !== channelId) return shopsStayHome();

  // Whoever may speak for the shop. A manager posting for it is the shop
  // speaking, which is why this is a rights check rather than an id comparison.
  const mine = Boolean(seller && can(seller, viewer.id, 'posts'));
  const following = followed.includes(channelId);

  // A channel is for the people who follow the shop. Everybody else sees the
  // door - who it is, how many are inside - and a button to come in.
  const locked = !forum && !mine && !following;

  // Further back in the room: the page on its own, which the app adds to what it has.
  if (from.before) {
    const page = locked ? [] : forum ? await withoutShops(posts, repository) : posts;
    return json(200, {
      posts: await decorate(page, repository, actor, { followed: new Set(followed) }),
      older: locked ? null : older,
    });
  }

  // What was pinned before this page began: a pin is there to be found however
  // much has been said since. Every pin is on the page when it is the whole room.
  const onPage = new Set(posts.map((post) => post.id));
  const pinned = locked || !older ? []
    : (await repository.listPinnedPosts(channelId)).filter((post) => !onPage.has(post.id));

  /* A refresh that already holds this room is told so in a line when nothing
     in it has been written since, rather than decorated afresh: the posts,
     the room and the viewer's place in it are what the page is made of.
     What is only joined in (an item's stock, a name) is caught by the page's
     occasional full refresh. */
  const stamp = locked ? null : createHash('sha1')
    .update(JSON.stringify([posts, pinned, following, mine, forum, seller?.sellerProfile ?? null]))
    .digest('base64url')
    .slice(0, 16);
  if (stamp && request.query?.get('since') === stamp) return json(200, { unchanged: true, stamp });

  // A forum is people talking as themselves. Anything said there in a shop's
  // name predates that rule and is not shown.
  const shown = locked ? [] : forum ? await withoutShops(posts, repository) : posts;
  // Counted over the whole room, less what this page leaves out.
  const postCount = (older ? await repository.countPosts(channelId) : posts.length)
    - (locked ? 0 : posts.length - shown.length);

  // What the shop could put in front of its followers without leaving the
  // channel to go and find it. Only for whoever runs it - nobody else has a
  // reason to see an unsorted list of somebody's stock.
  const light = request.query?.get('light') === '1';
  const shareable = mine && !light
    ? (await repository.listListings({ sellerId: channelId, limit: 30 })).map((listing) => ({
        id: listing.id,
        title: listing.title,
        priceMinor: listing.priceMinor,
        currency: listing.currency,
        condition: listing.condition,
        photoUrl: leadPhotoOf(listing),
      }))
    : [];

  return json(200, {
    locked,
    channel: forum
      ? {
          id: forum.id, kind: 'forum' as const, name: forum.name, description: forum.description, mine: false,
          memberCount: forum.memberIds?.length ?? 0,
          member: (forum.memberIds ?? []).includes(viewer.id),
          role: forumRole(forum, viewer.id),
          rules: forum.rules ?? '',
          banned: (forum.bannedIds ?? []).includes(viewer.id),
          postCount,
        }
      : {
          id: channelId,
          kind: 'seller' as const,
          name: seller!.sellerProfile!.storefrontName,
          handle: seller!.sellerProfile!.username ?? seller!.username ?? null,
          description: seller!.sellerProfile!.bio ?? '',
          photoUrl: seller!.sellerProfile!.photoUrl ?? null,
          tier: sellerTierOf(seller!),
          pro: isProActive(seller!.pro),
          followerCount: seller!.sellerProfile!.followerCount ?? 0,
          following,
          mine,
          postCount,
        },
    shareable,
    posts: await decorate(shown, repository, actor, { followed: new Set(followed) }),
    /** Pinned posts from before this page, newest first. */
    pinned: await decorate(forum ? await withoutShops(pinned, repository) : pinned, repository, actor, { followed: new Set(followed) }),
    /** Where the page before this one starts, or null when this is all of it. */
    older: locked ? null : older,
    ...(stamp ? { stamp } : {}),
  });
}

/**
 * POST /api/social/posts - say something.
 *
 * Posting to a seller channel is posting to your own: a channel is one seller's
 * voice, so the id is taken from the session rather than the body and there is
 * no way to write into someone else's. A forum takes posts from anyone.
 */
/**
 * The news of a new post in a room:
 *
 * - whoever it answers hears they were answered - "Arjun replied to you", or
 *   "to Kaiju Imports" when it was the shop that was answered;
 * - a customer writing in a shop's channel tells whoever runs the shop;
 * - a shop announcing something in its own channel tells its followers.
 *
 * Ordinary conversation in a room is not broadcast to followers: only what
 * the shop marked as an announcement, which is the point of marking it.
 */
async function announcePost(post: Post, answered: Post | null, writerId: string, forumName: string | null, repository: Repo) {
  const writer = actorName(post.authorName);
  const room = post.channel === 'forum'
    ? `/social/f/${encodeURIComponent(post.channelId)}`
    : `/social/c/${encodeURIComponent(post.channelId)}`;
  const toldOfReply = new Set<string>();

  if (answered) {
    const owner = await postOwner(answered, repository);
    // The shop answering its own message is the shop talking, not news to it.
    const spokeAsShop = post.channel === 'seller' && post.voice !== 'visitor';
    const audience = spokeAsShop && owner.storeId === post.channelId ? [] : owner.audience;
    audience.forEach((id) => toldOfReply.add(id));
    await notify(repository, audience, {
      kind: 'comment_replied',
      title: `${writer} replied to ${toWhom(owner.store)}${forumName ? ` in ${forumName}` : ''}`,
      body: gistOf(post.body, 'Sent a photo'),
      link: room,
    }, { except: writerId });
  }

  if (post.channel !== 'seller' || post.reach !== 'channel') return;
  const shop = await storeOwner(post.channelId, repository);
  if (!shop) return;

  if (post.voice === 'visitor') {
    const where = `${whose(shop.store)} channel`;
    await notify(repository, shop.audience.filter((id) => !toldOfReply.has(id)), {
      kind: 'channel_message',
      title: `${writer} wrote in ${where}`,
      body: gistOf(post.body, 'Sent a photo'),
      link: room,
      group: {
        key: `chan:${post.channelId}`,
        actor: writer,
        title: ({ count, actors }) => (actors.length > 1
          ? `${andOthers(actors)} wrote in ${where}`
          : count > 1 ? `${writer} sent ${count} messages in ${where}` : `${writer} wrote in ${where}`),
      },
    }, { except: writerId });
    return;
  }

  if (post.announcement) {
    const name = actorName(shop.store ?? post.authorName);
    const followers = await repository.listFollowerIds(post.channelId);
    const audience = [...new Set(followers)].filter((id) => !shop.audience.includes(id) && id !== writerId);
    // Behind the answer: a shop with thousands of followers does not wait while each is told.
    if (audience.length > 0) {
      await runLater(repository, 'announcement', {
        shop: name, channelId: post.channelId, body: gistOf(post.body, 'Shared a photo'), link: room, audience,
      } satisfies AnnouncementJob);
    }
  }
}

/**
 * The tags on a flex, checked and tidied, or null when any one is wrong.
 *
 * Positions are clamped into the photo rather than refused: a dot dragged a
 * hair past the edge meant the edge.
 */
function readHotspots(raw: unknown, photos: number): PostHotspot[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > FLEX_MAX_HOTSPOTS) return null;
  const spots: PostHotspot[] = [];
  for (const entry of raw as Record<string, unknown>[]) {
    if (!entry || typeof entry !== 'object') return null;
    const photo = Number(entry.photo ?? 0);
    const x = Number(entry.x);
    const y = Number(entry.y);
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    const status = entry.status as HotspotStatus;
    if (!Number.isInteger(photo) || photo < 0 || photo >= photos) return null;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (!label || label.length > HOTSPOT_LABEL_MAX_CHARS) return null;
    if (!HOTSPOT_STATUSES.includes(status)) return null;
    const listingId = typeof entry.listingId === 'string' && entry.listingId.trim() ? entry.listingId.trim() : null;
    const clamp = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
    spots.push({ photo, x: clamp(x), y: clamp(y), label, status, listingId });
  }
  return spots;
}

async function createPost(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);

  let body: {
    body?: string; forumId?: string; listingId?: string; storeId?: string;
    /** Somebody else's shop channel, which a follower may speak in. */
    channelId?: string;
    /** Say it as the person, even in a channel they could speak in as the shop. */
    asMe?: boolean;
    /** The photo is a share card Figmark drew - a medal, a rank - with no product in it. */
    card?: boolean;
    /** Mark it as something followers should not miss. Shops only. */
    announcement?: boolean;
    /** Uploaded photos, in order. Several make a carousel. */
    photoUrls?: unknown;
    /** A question to vote on: the body is the question, these the answers. */
    poll?: {
      options?: unknown; closesInHours?: unknown;
      /** text, photo, versus or rating. */
      style?: unknown;
      /** A shop asking what to stock next. */
      stock?: unknown;
      /** A shop's store credit for whoever voted for the winner. */
      reward?: { amountMinor?: unknown; maxVoters?: unknown } | null;
    } | null;
    /** A short line on one of the brand gradients. */
    vibe?: unknown;
    /** The message in the same room this one answers. */
    replyToId?: unknown;
    /** A forum post that goes on the author's feed too. */
    toWall?: boolean;
    /** Up to two more forums to share the same post into. */
    alsoForumIds?: unknown;
    /** A collection flex: tagged pieces on the photos. */
    flex?: { hotspots?: unknown } | null;
    /** A debate: photo A against photo B, each side optionally an item; a shop may put up a prize. */
    debate?: { listingIds?: unknown; prize?: { amountMinor?: unknown; judge?: unknown; terms?: unknown } | null } | null;
    /** A guess-the-price: the answer, sealed, and when it comes out. */
    guess?: {
      answerMinor?: unknown; revealInHours?: unknown; listingId?: unknown;
      prize?: { amountMinor?: unknown; judge?: unknown; winners?: unknown; terms?: unknown } | null;
    } | null;
    /** A photo competition. Shops run them; Figmark runs the weekly challenge. */
    contest?: {
      title?: unknown; rules?: unknown; entriesHours?: unknown; votingHours?: unknown; judging?: unknown;
      prizes?: unknown; host?: unknown; terms?: unknown;
    } | null;
    /** Blurred until tapped: 'spoiler' or 'sensitive'. */
    blur?: unknown;
    /** Two photos read as one: before and after, or in the box and out of it. */
    compare?: { kind?: unknown; labels?: unknown } | null;
    /** A question, whose comments are its answers. */
    question?: unknown;
    /** Spread the word: store credit for every new buyer somebody brings, for a set time. */
    referral?: ReferralAsk | null;
    /** How many days prize credit won here lasts; null or absent for never. */
    creditDays?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const photoUrls = await ownPhotos(body.photoUrls, POST_MAX_PHOTOS);
  if (!photoUrls) {
    return error(400, 'invalid_post', `Up to ${POST_MAX_PHOTOS} photos, uploaded here first.`);
  }
  // A photo can speak for itself; anything else needs words.
  const text = body.body?.trim() ?? '';
  if (!text && photoUrls.length === 0) return error(400, 'invalid_post', 'Write something first.');
  if (text.length > 2000) return error(400, 'invalid_post', 'Keep a post under 2000 characters.');
  const slow = await tooFast(user.id, 'post');
  if (slow) return slow;

  let poll: StoredPoll | null = null;
  // Photos on the answers themselves, checked as the post's own are.
  const optionPhotos: string[] = [];
  if (body.poll) {
    const raw = Array.isArray(body.poll.options) ? body.poll.options : [];
    const style: PollStyle = isPollStyle(body.poll.style) ? body.poll.style : 'text';
    if (!text) return error(400, 'invalid_poll', 'A poll needs a question.');
    type Draft = { label: string; photoUrl: string | null; listingId: string | null };
    let drafts: Draft[];
    if (style === 'rating') {
      // Rated out of five, on the post's own photo: the answers are always the stars.
      if (photoUrls.length === 0) return error(400, 'invalid_poll', 'A rating needs a photo to rate.');
      drafts = RATING_LABELS.map((label) => ({ label, photoUrl: null, listingId: null }));
    } else {
      drafts = raw.map((entry) => {
        const item = (typeof entry === 'string' ? { label: entry } : entry) as Record<string, unknown> | null;
        const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
        return { label: text(item?.label) ?? '', photoUrl: text(item?.photoUrl), listingId: text(item?.listingId) };
      }).filter((draft) => draft.label);
      if (drafts.length !== raw.length) return error(400, 'invalid_poll', 'Every answer needs a few words.');
      if (drafts.length < POLL_MIN_OPTIONS || drafts.length > POLL_MAX_OPTIONS) {
        return error(400, 'invalid_poll', `A poll takes ${POLL_MIN_OPTIONS} to ${POLL_MAX_OPTIONS} answers.`);
      }
      if (style === 'versus' && drafts.length !== 2) return error(400, 'invalid_poll', 'A versus poll is two sides.');
      if ((style === 'photo' || style === 'versus') && drafts.some((draft) => !draft.photoUrl)) {
        return error(400, 'invalid_poll', 'Every answer needs its photo.');
      }
      if (style === 'text' && drafts.some((draft) => draft.photoUrl)) {
        return error(400, 'invalid_poll', 'Pick a photo poll to put photos on the answers.');
      }
      if (drafts.some((draft) => draft.label.length > POLL_OPTION_MAX_CHARS)) {
        return error(400, 'invalid_poll', `Keep each answer under ${POLL_OPTION_MAX_CHARS} characters.`);
      }
      if (new Set(drafts.map((draft) => draft.label.toLowerCase())).size !== drafts.length) {
        return error(400, 'invalid_poll', 'Two answers say the same thing.');
      }
      const pictures = drafts.flatMap((draft) => (draft.photoUrl ? [draft.photoUrl] : []));
      const owned = await ownPhotos(pictures, POLL_MAX_OPTIONS);
      if (!owned || owned.length !== pictures.length) return error(400, 'invalid_poll', 'Answer photos are uploaded here first.');
      optionPhotos.push(...owned);
    }
    const hours = Number(body.poll.closesInHours);
    poll = {
      options: drafts.map((draft, index) => ({
        id: `opt_${index + 1}`,
        label: draft.label,
        voterIds: [],
        ...(draft.photoUrl ? { photoUrl: draft.photoUrl } : {}),
        ...(draft.listingId ? { listingId: draft.listingId } : {}),
      })),
      closesAt: Number.isFinite(hours) && hours > 0
        ? new Date(Date.now() + Math.min(hours, 24 * 30) * 3_600_000).toISOString()
        : null,
      ...(style !== 'text' ? { style } : {}),
    };
  }

  // A vibe is a poster, and a poster is one line with nothing else on it.
  let vibe: Post['vibe'] = null;
  if (body.vibe !== undefined && body.vibe !== null) {
    if (!isVibe(body.vibe)) return error(400, 'invalid_post', 'No such colour.');
    if (text.length > VIBE_MAX_CHARS || photoUrls.length > 0 || poll || body.listingId) {
      return error(400, 'invalid_post', `A colour post is text only, under ${VIBE_MAX_CHARS} characters.`);
    }
    vibe = body.vibe;
  }

  // A flex is a shelf photo with its pieces tagged; the tags need a photo to sit on.
  let hotspots: PostHotspot[] | null = null;
  if (body.flex) {
    if (photoUrls.length === 0) return error(400, 'invalid_flex', 'A flex needs a photo of the collection.');
    hotspots = readHotspots(body.flex.hotspots, photoUrls.length);
    if (!hotspots) {
      return error(400, 'invalid_flex', `Up to ${FLEX_MAX_HOTSPOTS} tags, each on a photo, named in under ${HOTSPOT_LABEL_MAX_CHARS} characters.`);
    }
  }

  // A debate is A against B: two photos, and a poll whose two answers name them.
  // Either the post's two photos are the sides (as debates were first made),
  // or the poll is a versus poll whose two answers carry their own.
  let debateIds: PostDebate['listingIds'] | null = null;
  if (body.debate) {
    const versus = poll?.style === 'versus';
    if (poll?.options.length !== 2 || (!versus && photoUrls.length !== 2)) {
      return error(400, 'invalid_debate', 'A debate is two photos and a question with two answers.');
    }
    const raw = Array.isArray(body.debate.listingIds) ? body.debate.listingIds : [];
    const side = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
    debateIds = versus
      ? [poll.options[0]!.listingId ?? side(raw[0]), poll.options[1]!.listingId ?? side(raw[1])]
      : [side(raw[0]), side(raw[1])];
  }
  if (hotspots && debateIds) return error(400, 'invalid_post', 'A post is a flex or a debate, not both.');

  // The games a shop runs for money: who may, and for how much, is checked
  // once the voice is known, below.
  const prizeAsked = Boolean(body.debate?.prize || body.poll?.reward || body.poll?.stock || body.contest || body.guess?.prize || body.referral);

  let guess: PostGuess | null = null;
  if (body.guess) {
    const answer = Number(body.guess.answerMinor);
    const hours = Number(body.guess.revealInHours);
    if (!Number.isInteger(answer) || answer < 100 || answer > GUESS_MAX_MINOR) {
      return error(400, 'invalid_guess', 'Set the real price, in rupees.');
    }
    if (!Number.isFinite(hours) || hours < PHASE_MIN_HOURS || hours > PHASE_MAX_HOURS) {
      return error(400, 'invalid_guess', 'Reveal it between an hour and 30 days from now.');
    }
    if (!text) return error(400, 'invalid_guess', 'Say what people are guessing the price of.');
    if (poll || body.listingId) return error(400, 'invalid_guess', 'A guess is a post of its own.');
    const listingId = typeof body.guess.listingId === 'string' && body.guess.listingId.trim() ? body.guess.listingId.trim() : null;
    guess = { listingId, answerMinor: answer, revealAt: new Date(Date.now() + hours * 3_600_000).toISOString(), guesses: [] };
  }

  let blur: PostBlur | null = null;
  if (body.blur !== undefined && body.blur !== null) {
    if (!isBlur(body.blur)) return error(400, 'invalid_post', 'Blur a post as a spoiler or as sensitive.');
    blur = body.blur;
  }

  // Before and after: exactly two photos, and nothing else drawn over them.
  let compare: PostCompare | null = null;
  if (body.compare) {
    if (!isCompareKind(body.compare.kind)) return error(400, 'invalid_compare', 'Say whether it is a before and after or an unboxing.');
    if (photoUrls.length !== 2) return error(400, 'invalid_compare', 'A before and after is two photos.');
    if (poll || hotspots || debateIds || guess || body.contest || body.listingId || vibe) {
      return error(400, 'invalid_compare', 'A before and after is a post of its own.');
    }
    const raw = Array.isArray(body.compare.labels) ? body.compare.labels : [];
    const label = (value: unknown, fallback: string) => {
      const text = typeof value === 'string' ? value.trim() : '';
      return text ? clip(text, COMPARE_LABEL_MAX) : fallback;
    };
    const fallback = COMPARE_DEFAULTS[body.compare.kind];
    compare = { kind: body.compare.kind, labels: [label(raw[0], fallback[0]), label(raw[1], fallback[1])] };
  }

  // A question is words first: the comments are its answers.
  let question: PostQuestion | null = null;
  if (body.question === true) {
    if (text.length < 5) return error(400, 'invalid_question', 'Ask the question in a few words.');
    if (poll || guess || body.contest || debateIds || vibe || compare) {
      return error(400, 'invalid_question', 'A question is a post of its own.');
    }
    question = { acceptedId: null };
  }

  const repository = await getRepository();

  // A freight forwarder or an artist speaking as its company: `storeId` is
  // `kind:ownerId`. Updates, photos, polls and questions - the games with
  // prizes and anything tied to items for sale are a shop's.
  const service = typeof body.storeId === 'string' ? parseStoreKey(body.storeId) : null;
  if (service) {
    if (prizeAsked || guess || debateIds || hotspots?.some((spot) => spot.listingId) || body.listingId || body.forumId || body.channelId
      || poll?.options.some((option) => option.listingId)) {
      return error(400, 'invalid_post', 'A service store posts updates, photos, polls and questions.');
    }
    const owner = await repository.getUserById(service.ownerId);
    const store = owner ? storeOf(owner, service.kind) : null;
    if (!owner || !store || !storeIsLive(store) || owner.suspended || !rightsIn(owner, service.kind, user.id).includes('voice')) {
      return error(403, 'forbidden', 'You cannot post for that store.');
    }
    const at = new Date().toISOString();
    const made = await repository.createPost({
      id: `pst_${randomUUID().slice(0, 12)}`,
      channelId: storeKey(service.kind, owner.id), channel: 'service', kind: 'update',
      authorId: user.id, authorName: store.companyName,
      body: text, listingId: null, photoUrl: photoUrls[0] ?? null, photoUrls,
      likeCount: 0, replyCount: 0, voice: 'store', reach: 'feed', announcement: true,
      reactions: [], comments: [], shareCount: 0, poll, vibe,
      ...(hotspots?.length ? { flex: { hotspots } } : {}),
      ...(blur ? { blur } : {}), ...(compare ? { compare } : {}), ...(question ? { question } : {}),
      service: { kind: service.kind, ownerId: owner.id, name: store.companyName, slug: store.directorySlug },
      createdAt: at, updatedAt: at,
    });
    return json(201, { post: made });
  }

  // Items named on a flex or a debate must be real, public items - anybody's,
  // since a debate is usually about two things neither side sells.
  // A debate settles: three days unless its author said otherwise, so the
  // people who voted find out which side won.
  if (debateIds && poll && !poll.closesAt) {
    poll = { ...poll, closesAt: new Date(Date.now() + DEBATE_DEFAULT_HOURS * 3_600_000).toISOString() };
  }
  // A tagged piece whose item has since sold out or ended keeps its tag and
  // loses the link: a shelf tour shows what somebody owns, not what is on sale.
  if (hotspots?.some((spot) => spot.listingId)) {
    const ids = [...new Set(hotspots.flatMap((spot) => spot.listingId ?? []))];
    const tagged = await listingsAt(repository, ids);
    // An item that never was is a mistake, and refused below; one that was and has gone is history.
    const gone = new Set(tagged.filter((listing): listing is Listing => Boolean(listing
      && (listing.privateFor || listing.status !== 'active'))).map((listing) => listing.id));
    hotspots = hotspots.map((spot) => (spot.listingId && gone.has(spot.listingId) ? { ...spot, listingId: null } : spot));
  }
  const linked = [
    ...(hotspots ?? []).map((spot) => spot.listingId), ...(debateIds ?? []),
    ...(poll?.options ?? []).map((option) => option.listingId ?? null), guess?.listingId ?? null,
  ].filter((id): id is string => id !== null);
  const listed = await listingsAt(repository, [...new Set(linked)]);
  if (listed.some((listing) => !listing || listing.privateFor || listing.status !== 'active')) {
    return error(404, 'not_found', 'One of the tagged items is not on Figmark any more.');
  }

  let channelId = user.id;
  let channel: Post['channel'] = 'seller';
  let kind: Post['kind'] = body.listingId ? 'sale' : 'update';
  // Posting as yourself is the default; posting as a store you manage puts it
  // in that store's channel, under the store's name, for its followers.
  let authorName = user.displayName;
  /** The shop this is said as, when it is: who pays a prize, and whose followers hear. */
  let shop: { id: string; name: string } | null = null;

  if (body.storeId && body.storeId !== user.id) {
    const owner = await repository.getUserById(body.storeId);
    if (!owner?.sellerProfile) return error(404, 'not_found', 'No such store.');
    if (!can(owner, user.id, 'posts')) {
      return error(403, 'forbidden', 'You cannot post as that store.');
    }
    channelId = owner.id;
    authorName = owner.sellerProfile.storefrontName;
    shop = { id: owner.id, name: authorName };
  } else if (body.storeId === user.id) {
    authorName = user.sellerProfile?.storefrontName ?? user.displayName;
    if (user.sellerProfile) shop = { id: user.id, name: authorName };
  }

  // Speaking in a shop's channel. Anybody may - that is the difference between
  // a channel and a broadcast, and a shop that cannot be answered in its own
  // room is a noticeboard. Whether it reads as the shop or as a customer is
  // decided by rights, not by who typed it: a manager is the shop.
  let voice: Post['voice'] = 'store';
  let reach: Post['reach'] = 'feed';
  // A broadcast is an announcement by definition - it went to every follower's
  // feed. Inside a room it is a choice, because most of what is said there is
  // conversation rather than news.
  let announcement = true;
  if (body.channelId) {
    const owner = await repository.getUserById(body.channelId);
    if (!owner?.sellerProfile) return error(404, 'not_found', 'Only a shop has a channel.');
    channelId = owner.id;
    if (can(owner, user.id, 'posts') && body.asMe !== true) {
      authorName = owner.sellerProfile.storefrontName;
      voice = 'store';
      shop = { id: owner.id, name: authorName };
    } else {
      shop = null;
      // A customer is a person. A shop does not speak in another shop's room.
      authorName = user.displayName;
      if (body.storeId) return shopsStayHome();
      voice = 'visitor';
    }
    // A channel message stays in the channel. That is the whole point of
    // having one: somewhere to say "customs cleared, dispatching Tuesday"
    // without it being an announcement to everybody's feed in the same breath.
    reach = 'channel';
    // Only the shop announces in its own room, and only when it says so. A
    // customer's message is never one, whatever they send.
    announcement = voice === 'store' && body.announcement === true;
  }

  let forumName: string | null = null;
  const alsoForums: Forum[] = [];
  if (body.forumId) {
    const forum = await repository.getForum(body.forumId);
    if (!forum) return error(404, 'not_found', 'No such forum.');
    // People only, and only the ones who joined.
    if (body.storeId) return shopsStayOut();
    if (!(forum.memberIds ?? []).includes(user.id)) {
      return error(403, 'not_a_member', `Join ${forum.name} to post in it.`);
    }
    forumName = forum.name;
    authorName = user.displayName;
    channelId = forum.id;
    const extra = Array.isArray(body.alsoForumIds) ? [...new Set(body.alsoForumIds)] : [];
    if (extra.length > MAX_ALSO_FORUMS || extra.some((id) => typeof id !== 'string' || id === forum.id)) {
      return error(400, 'invalid_post', `Share into ${MAX_ALSO_FORUMS + 1} forums at most.`);
    }
    for (const id of extra as string[]) {
      const other = await repository.getForum(id);
      if (!other) return error(404, 'not_found', 'No such forum.');
      if (!(other.memberIds ?? []).includes(user.id)) {
        return error(403, 'not_a_member', `Join ${other.name} to post in it.`);
      }
      alsoForums.push(other);
    }
    channel = 'forum';
    kind = 'thread';
    voice = 'visitor';
    reach = 'channel';
    announcement = false;
    shop = null;
  }

  // Prizes, voter rewards, stock polls and competitions are a shop speaking to
  // the whole feed - and the credit they promise is spent at that shop.
  // Figmark's weekly challenge is the one game run by the operators.
  const figmarkHost = body.contest?.host === 'figmark';
  if (figmarkHost && !user.capabilities.isAdmin) return error(403, 'forbidden', 'Only Figmark runs the weekly challenge.');
  if (prizeAsked && !figmarkHost && (!shop || reach !== 'feed')) {
    return error(403, 'store_only', 'Prizes, rewards and competitions are run by a store, posting to its feed. Switch to your store.');
  }
  // A guess-the-price is a shop teasing what it sells: the answer is its own price.
  if (body.guess && (!shop || reach !== 'feed')) {
    return error(403, 'store_only', 'Guess the price is run by a store, posting to its feed. Switch to your store.');
  }
  /** Store credit as asked for, in paise: null when it is not a whole amount in range. */
  const credit = (value: unknown): number | null => {
    const amount = value === undefined || value === null || value === '' ? 0 : Number(value);
    return Number.isInteger(amount) && amount >= 0 && amount <= PRIZE_MAX_MINOR ? amount : null;
  };
  const badCredit = () => error(400, 'invalid_prize', `A prize is store credit from ₹0 to ${rupees(PRIZE_MAX_MINOR)}.`);

  let debatePrize: DebatePrize | null = null;
  if (body.debate?.prize && shop) {
    const amount = credit(body.debate.prize.amountMinor);
    if (amount === null) return badCredit();
    if (amount === 0) return error(400, 'invalid_prize', 'Set the prize, or leave it off.');
    debatePrize = {
      storeId: shop.id, storeName: shop.name, amountMinor: amount, judge: body.debate.prize.judge === 'store' ? 'store' : 'likes',
      terms: termsFrom(body.debate.prize.terms),
    };
  }

  if (guess && body.guess?.prize && shop) {
    const amount = credit(body.guess.prize.amountMinor);
    if (amount === null) return badCredit();
    if (amount === 0) return error(400, 'invalid_prize', 'Set the prize, or leave it off.');
    const judge = body.guess.prize.judge === 'store' ? 'store' : 'closest';
    const winners = judge === 'store' ? 1 : Number(body.guess.prize.winners ?? 1);
    if (!Number.isInteger(winners) || winners < 1 || winners > GUESS_MAX_WINNERS) {
      return error(400, 'invalid_prize', `Pay between 1 and ${GUESS_MAX_WINNERS} of the closest guesses.`);
    }
    guess = { ...guess, prize: { storeId: shop.id, storeName: shop.name, amountMinor: amount, judge, winners, terms: termsFrom(body.guess.prize.terms) } };
  }

  const pollExtra = body.poll;
  if (poll && shop && pollExtra?.stock === true) poll = { ...poll, stock: true };
  if (poll && shop && pollExtra?.reward) {
    const amount = credit(pollExtra.reward.amountMinor);
    if (amount === null) return badCredit();
    const most = Number(pollExtra.reward.maxVoters);
    if (amount === 0) return error(400, 'invalid_prize', 'Set the reward, or leave it off.');
    if (!Number.isInteger(most) || most < 1 || most > 500) return error(400, 'invalid_prize', 'Reward between 1 and 500 voters.');
    if (!poll.closesAt) return error(400, 'invalid_prize', 'A rewarded poll needs an end, so it is known who won.');
    const voterReward: VoterReward = {
      storeId: shop.id, storeName: shop.name, amountMinor: amount, maxVoters: most, terms: termsFrom((pollExtra.reward as { terms?: unknown }).terms),
    };
    poll = { ...poll, reward: voterReward };
  }

  let contest: PostContest | null = null;
  if (body.contest) {
    const raw = body.contest;
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    const rules = typeof raw.rules === 'string' ? raw.rules.trim() : '';
    const entriesHours = Number(raw.entriesHours);
    const votingHours = Number(raw.votingHours);
    const judging = isJudging(raw.judging) ? raw.judging : 'audience';
    if (!title || title.length > CONTEST_TITLE_MAX) return error(400, 'invalid_contest', `Name the competition, in under ${CONTEST_TITLE_MAX} characters.`);
    if (rules.length > CONTEST_RULES_MAX) return error(400, 'invalid_contest', `Keep the rules under ${CONTEST_RULES_MAX} characters.`);
    const hoursOk = (value: number) => Number.isFinite(value) && value >= PHASE_MIN_HOURS && value <= PHASE_MAX_HOURS;
    if (!hoursOk(entriesHours) || (judging !== 'store' && !hoursOk(votingHours))) {
      return error(400, 'invalid_contest', 'Each phase runs between an hour and 30 days.');
    }
    if (poll || guess || hotspots || debateIds || body.listingId || vibe) return error(400, 'invalid_contest', 'A competition is a post of its own.');
    const prizes: ContestPrize[] = [];
    const rawPrizes = Array.isArray(raw.prizes) ? raw.prizes.slice(0, CONTEST_MAX_PRIZES) : [];
    for (const [index, entry] of (rawPrizes as (Record<string, unknown> | null)[]).entries()) {
      const amount = figmarkHost ? 0 : credit(entry?.amountMinor);
      if (amount === null) return badCredit();
      const note = typeof entry?.note === 'string' ? clip(entry.note.trim(), PRIZE_NOTE_MAX) : '';
      if (amount > 0 || note) prizes.push({ place: (index + 1) as 1 | 2 | 3, amountMinor: amount, note });
    }
    const opens = Date.now();
    const entriesCloseAt = new Date(opens + entriesHours * 3_600_000).toISOString();
    const endsAt = new Date(Date.parse(entriesCloseAt) + (judging === 'store' ? PHASE_MAX_HOURS : votingHours) * 3_600_000).toISOString();
    contest = {
      host: figmarkHost ? 'figmark' : 'store',
      storeId: figmarkHost ? null : shop!.id,
      hostName: figmarkHost ? 'Figmark' : shop!.name,
      title, rules, entriesCloseAt, endsAt, judging, prizes, entries: [],
      ...(prizes.length && termsFrom(raw.terms) ? { terms: termsFrom(raw.terms) } : {}),
    };
    if (figmarkHost) {
      authorName = 'Figmark';
      channelId = user.id;
    }
    // The audience vote is the post's own poll, its answers the entries.
    if (judging !== 'store') poll = { options: [], closesAt: endsAt, style: 'photo' };
  }

  // How long credit won here lasts: the shop's call, on any post that hands credit out.
  const creditDays = creditLifeFrom(body.creditDays);
  if (creditDays === undefined) return error(400, 'invalid_days', `Credit lasts 1 to ${CREDIT_LIFE_MAX_DAYS} days, or never lapses.`);

  let referral: PostReferral | null = null;
  if (body.referral && shop) {
    const made = await referralFrom(body.referral, shop, repository);
    if ('refusal' in made) return made.refusal;
    if (poll || guess || contest || hotspots || debateIds || compare || question || vibe || body.listingId) {
      return error(400, 'invalid_referral', 'Spread the word is a post of its own.');
    }
    if (!text) return error(400, 'invalid_referral', 'Say what people are spreading the word about.');
    referral = made.referral;
  }

  // A sale post has to point at an item this account actually sells.
  let listingId: string | null = null;
  if (body.listingId) {
    const listing = await repository.getListing(body.listingId);
    // Belongs to whoever is being posted as, not to whoever is typing: a
    // manager posts a store's items, not their own. And a visitor cannot
    // advertise in somebody else's channel.
    // A private deal is one buyer's, never something to post.
    if (!listing || listing.sellerId !== channelId || voice === 'visitor' || listing.privateFor) {
      return error(404, 'not_found', 'No such listing of yours to post about.');
    }
    listingId = listing.id;
    kind = 'sale';
  }

  // Answering something: only in a room, and only something said in the same one.
  let replyTo: Post['replyTo'] = null;
  let answered: Post | null = null;
  if (typeof body.replyToId === 'string' && body.replyToId) {
    const original = await repository.getPost(channelId, body.replyToId);
    if (!original || reach !== 'channel') {
      return error(404, 'not_found', 'That message is not in this room any more.');
    }
    replyTo = { postId: original.id, authorName: original.authorName, body: gist(original.body || 'Photo') };
    answered = original;
  }

  const now = new Date().toISOString();
  const post: Post = {
    id: `pst_${randomUUID().slice(0, 12)}`,
    channelId,
    channel,
    kind,
    authorId: user.id,
    authorName,
    body: text,
    listingId,
    photoUrl: photoUrls[0] ?? null,
    likeCount: 0,
    replyCount: 0,
    voice,
    reach,
    announcement,
    photoUrls,
    reactions: [],
    comments: [],
    shareCount: 0,
    poll,
    vibe,
    replyTo,
    ...(hotspots ? { flex: { hotspots } } : {}),
    ...(debateIds ? { debate: { listingIds: debateIds, ...(debatePrize ? { prize: debatePrize } : {}) } } : {}),
    ...(guess ? { guess } : {}),
    ...(contest ? { contest } : {}),
    ...(referral ? { referral } : {}),
    ...(creditDays && shop && prizeAsked ? { creditDays } : {}),
    ...(blur ? { blur } : {}),
    ...(compare ? { compare } : {}),
    ...(question ? { question } : {}),
    ...(shop && reach === 'feed' && (poll || guess || contest || referral) ? { hostShopId: shop.id } : {}),
    createdAt: now,
    updatedAt: now,
  };

  // On the author's wall too, when they asked: an entry there that points
  // back at the forum post, so there is one conversation, not two.
  if (forumName && body.toWall) {
    post.wallPostId = `pst_${randomUUID().slice(0, 12)}`;
  }
  // The same post into the other forums picked: a post of its own in each,
  // each knowing where else it went.
  if (alsoForums.length > 0) {
    const everywhere = [
      { forumId: channelId, forumName: forumName!, postId: post.id },
      ...alsoForums.map((forum) => ({ forumId: forum.id, forumName: forum.name, postId: `pst_${randomUUID().slice(0, 12)}` })),
    ];
    post.alsoIn = everywhere.slice(1);
    for (const copy of everywhere.slice(1)) {
      await repository.createPost({
        ...post,
        id: copy.postId,
        channelId: copy.forumId,
        wallPostId: null,
        alsoIn: everywhere.filter((entry) => entry.forumId !== copy.forumId),
      });
    }
  }
  const saved = await repository.createPost(post);
  await claimPhotos([...photoUrls, ...optionPhotos], `post:${saved.id}`);
  // A share card holds no product: it never carries Product DNA, and is never scanned for one.
  if (body.card === true || isShareCaption(text)) await markCards(repository, photoUrls, text, user.id);
  if (forumName && post.wallPostId) {
    await repository.createPost({
      ...post,
      id: post.wallPostId,
      channelId: user.id,
      channel: 'seller',
      kind: 'update',
      body: '',
      listingId: null,
      photoUrl: null,
      photoUrls: [],
      poll: null,
      flex: null,
      debate: null,
      guess: null,
      contest: null,
      voice: 'store',
      reach: 'feed',
      announcement: false,
      replyTo: null,
      wallPostId: null,
      wallOf: { forumId: channelId, forumName, postId: post.id },
    });
  }
  await announcePost(saved, answered, user.id, forumName, repository);
  if (shop && saved.hostShopId) await announceGame(saved, shop, user.id, repository);
  await tellMentioned(text, saved, { userId: user.id, storeId: null, key: user.id, name: authorName }, 'post', repository);
  return json(201, { post: saved });
}

/** A Spread the word drive, as the studio sends it. */
interface ReferralAsk {
  rewardMinor?: unknown; maxPerPerson?: unknown; topPrizeMinor?: unknown; timing?: unknown; hours?: unknown;
  target?: { kind?: unknown; saleId?: unknown; listingId?: unknown } | null; terms?: unknown;
  welcomeMinor?: unknown; milestones?: unknown;
}

/**
 * A Spread the word drive as the studio asked for it, checked: what it pays,
 * what it points at, and when it runs - worked out from the drop it is tied
 * to, when it is tied to one, so "before the drop" ends as the first item goes
 * out even if the shop typed nothing about times.
 */
async function referralFrom(
  raw: ReferralAsk,
  shop: { id: string; name: string },
  repository: Repo,
): Promise<{ referral: PostReferral } | { refusal: ReturnType<typeof error> }> {
  const refuse = (message: string) => ({ refusal: error(400, 'invalid_referral', message) });
  const amount = (value: unknown) => {
    const number = value === undefined || value === null || value === '' ? 0 : Number(value);
    return Number.isInteger(number) && number >= 0 && number <= PRIZE_MAX_MINOR ? number : null;
  };
  const rewardMinor = amount(raw.rewardMinor);
  if (rewardMinor === null) return refuse(`Credit per new buyer is up to ${rupees(PRIZE_MAX_MINOR)}.`);
  const topPrizeMinor = amount(raw.topPrizeMinor);
  if (topPrizeMinor === null) return refuse(`A bonus is store credit up to ${rupees(PRIZE_MAX_MINOR)}.`);
  const welcomeMinor = amount(raw.welcomeMinor);
  if (welcomeMinor === null) return refuse(`Welcome credit is up to ${rupees(PRIZE_MAX_MINOR)}.`);
  const milestones = milestonesFrom(raw.milestones, PRIZE_MAX_MINOR);
  if (!milestones) {
    return refuse(`Up to ${REFERRAL_MAX_MILESTONES} goals, each a different number of new buyers, each giving credit, a perk or both.`);
  }
  // Something has to be on offer, or there is nothing to spread the word for.
  if (!rewardMinor && !topPrizeMinor && !milestones.length) {
    return refuse('Set credit per new buyer, a bonus for the top sharer, or a goal everyone unlocks together.');
  }
  const maxPerPerson = Number(raw.maxPerPerson ?? REFERRAL_DEFAULT_PER_PERSON);
  if (!Number.isInteger(maxPerPerson) || maxPerPerson < 1 || maxPerPerson > REFERRAL_MAX_PER_PERSON) {
    return refuse(`Pay each person for 1 to ${REFERRAL_MAX_PER_PERSON} people they bring.`);
  }
  const timing: ReferralTiming = isReferralTiming(raw.timing) ? raw.timing : 'now';
  const hours = Number(raw.hours);
  const hoursOk = Number.isFinite(hours) && hours >= REFERRAL_MIN_HOURS && hours <= REFERRAL_MAX_HOURS;
  const now = Date.now();
  const owner = await repository.getUserById(shop.id);
  const storeHandle = owner?.sellerProfile?.username ?? null;

  let target: ReferralTarget = { kind: 'shop' };
  let startsAt = now;
  let endsAt = now + hours * 3_600_000;
  const kind = raw.target?.kind;
  if (kind === 'drop') {
    const saleId = typeof raw.target?.saleId === 'string' ? raw.target.saleId : '';
    const sale = saleId ? await repository.getPowerSale(shop.id, saleId) : null;
    if (!sale || sale.status === 'cancelled' || sale.status === 'draft') return refuse('Pick one of your live drops that is still to come or running.');
    target = { kind: 'drop', saleId: sale.id, name: sale.name };
    const first = Date.parse(firstDropAt(sale));
    const last = finishesAt(sale);
    if (timing === 'before') {
      if (first - now < 10 * 60_000) return refuse('That drop starts too soon to run anything before it. Pick During instead.');
      endsAt = first;
    } else if (timing === 'during') {
      if (sale.status === 'done' || !last) return refuse('That drop has finished. Pick After instead.');
      startsAt = Math.max(now, first);
      endsAt = Date.parse(last);
    } else if (timing === 'after') {
      if (!hoursOk) return refuse('Run it between an hour and 30 days.');
      startsAt = sale.status === 'done' || !last ? now : Math.max(now, Date.parse(last));
      endsAt = startsAt + hours * 3_600_000;
    } else {
      return refuse('Say whether it runs before, during or after the drop.');
    }
  } else {
    if (timing !== 'now') return refuse('Only a drive tied to a live drop runs before, during or after it.');
    if (!hoursOk) return refuse('Run it between an hour and 30 days.');
    if (kind === 'listing') {
      const listingId = typeof raw.target?.listingId === 'string' ? raw.target.listingId : '';
      const listing = listingId ? await repository.getListing(listingId) : null;
      if (!listing || listing.sellerId !== shop.id || listing.privateFor || listing.status !== 'active') {
        return refuse('Pick one of your items that is up for sale.');
      }
      target = { kind: 'listing', listingId: listing.id, title: listing.title };
    }
  }
  if (endsAt - startsAt < 30 * 60_000) return refuse('That leaves under half an hour to share. Pick a longer run.');
  if (endsAt - now > (REFERRAL_MAX_HOURS + 24) * 3_600_000) return refuse('A drive ends within 30 days.');
  return {
    referral: {
      storeId: shop.id, storeName: shop.name, storeHandle, target, timing,
      startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString(),
      rewardMinor, maxPerPerson, topPrizeMinor, terms: termsFrom(raw.terms), sharers: [], joins: [],
      ...(welcomeMinor ? { welcomeMinor } : {}),
      ...(milestones.length ? { milestones, reached: milestones.map(() => null) } : {}),
    },
  };
}

/** A drive as one viewer sees it: counts and the top of the board, never who joined. */
function referralView(referral: PostReferral, viewerId: string): ReferralView {
  const leaders = referralLeaders(referral);
  const mine = viewerId
    ? {
        in: referral.sharers.some((sharer) => sharer.userId === viewerId),
        joins: referral.joins.filter((join) => join.sharerId === viewerId).length,
        paidMinor: referral.payouts?.find((row) => row.userId === viewerId)?.amountMinor ?? null,
      }
    : null;
  return {
    storeId: referral.storeId, storeName: referral.storeName, storeHandle: referral.storeHandle,
    target: referral.target, timing: referral.timing, startsAt: referral.startsAt, endsAt: referral.endsAt,
    rewardMinor: referral.rewardMinor, maxPerPerson: referral.maxPerPerson, topPrizeMinor: referral.topPrizeMinor,
    terms: referral.terms ?? null,
    phase: referralPhase(referral),
    sharers: referral.sharers.length,
    joined: referral.joins.length,
    leaders: leaders.slice(0, REFERRAL_LEADERS).map((row) => ({ name: row.name, joins: row.joins })),
    mine,
    payouts: referral.payouts
      ? referral.payouts.filter((row) => row.amountMinor > 0).map((row) => ({ name: row.name, joins: row.joins, amountMinor: row.amountMinor, top: Boolean(row.top) }))
      : null,
    welcomeMinor: referral.welcomeMinor ?? 0,
    goals: (referral.milestones ?? []).map((goal) => ({ ...goal, reached: goalCount(referral) >= goal.at })),
  };
}

/**
 * A shop starting something to take part in tells its followers and the
 * people who bought from it lately: polls are meant to be seen, and a
 * competition nobody hears about has no entries. Folded per shop, so a shop
 * running three polls is one line in the bell.
 */
async function announceGame(post: Post, shop: { id: string; name: string }, writerId: string, repository: Repo) {
  const { audience } = await gameAudience(repository, shop.id);
  if (audience.length === 0) return;
  const name = actorName(shop.name);
  const what = gameWhat(post);
  const prize = post.contest?.prizes.some((entry) => entry.amountMinor > 0 || entry.note) || post.debate?.prize || post.poll?.reward;
  await notify(repository, audience, {
    kind: 'poll_started',
    title: `${name} started ${what}${prize ? ' 🎁' : ''}`,
    body: post.contest ? (post.contest.rules ? gist(post.contest.rules) : 'Enter a photo before entries close.') : gist(post.body),
    link: linkTo(post),
    group: {
      key: `game:${shop.id}`,
      actor: name,
      title: ({ count }) => (count === 1 ? `${name} started ${what}` : `${name} started ${count} things to vote on`),
    },
  }, { except: writerId, pushLater: audience.length > 1 });
}

/**
 * Tell whoever a post or comment names with an @.
 *
 * A handle can be a person's or a shop's; a shop hears through everybody who
 * speaks for it. Nobody hears twice - `already` holds who has just been told
 * something else about the same words - and nobody hears about a message they
 * could not open, or from somebody they have blocked.
 */
async function tellMentioned(
  text: string, post: Post, actor: Actor, where: 'post' | 'comment', repository: Repo, already: ReadonlySet<string> = new Set(),
): Promise<void> {
  const handles = mentionsIn(text).slice(0, MENTIONS_MAX);
  if (handles.length === 0) return;
  const named = (await Promise.all(handles.map((handle) => repository.getByHandle(handle))))
    .filter((entry): entry is { user: User; isStore: boolean } => Boolean(entry));
  const told = new Set<string>(already);
  const who = actorName(actor.name);
  for (const { user: target, isStore } of named) {
    if (target.messageBlocks?.includes(actor.userId)) continue;
    const audience = isStore ? storeCrew(target, 'posts') : [target.id];
    const fresh: string[] = [];
    for (const id of audience) {
      if (told.has(id) || id === actor.userId || !(await mayRead(post, id, repository))) continue;
      told.add(id);
      fresh.push(id);
    }
    if (fresh.length === 0) continue;
    await notify(repository, fresh, {
      kind: 'mentioned',
      title: `${who} mentioned ${toWhom(isStore ? target.sellerProfile?.storefrontName : null)} in a ${where}`,
      body: gist(text),
      link: linkTo(post),
    }, { except: actor.userId });
  }
}

/* ── Reacting, commenting, sharing, voting ─────────────────────────────── */

/** The post a route names, and the viewer: the two things every handler below starts from. */
async function target(request: HttpRequest) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const channelId = request.params.channel;
  const postId = request.params.id;
  const post = channelId && postId ? await repository.getPost(channelId, postId) : null;
  const actor = await actorFor(request, user, repository);
  return { user, repository, post, actor };
}

/** `target`, for taking part: a post nobody is shown, because its account is suspended, is not there to answer. */
async function openTarget(request: HttpRequest) {
  const found = await target(request);
  return found.post && await fromSuspended(found.post, found.repository) ? { ...found, post: null } : found;
}

/**
 * Whether these two are kept apart: either blocked the other, as themselves or
 * as the shop they are speaking for here. A block says neither can write to
 * the other, and a comment or a reaction reaches them the same way.
 */
async function blockedApart(actor: Actor, writerId: string, writerStore: string | null, repository: Repo): Promise<boolean> {
  const accountOf = (storeId: string | null) => (storeId ? parseStoreKey(storeId)?.ownerId ?? storeId : null);
  const ours = [...new Set([actor.userId, accountOf(actor.storeId)])].filter((id): id is string => Boolean(id));
  const theirs = [...new Set([writerId, accountOf(writerStore)])].filter((id): id is string => Boolean(id) && !ours.includes(id!));
  if (theirs.length === 0) return false;
  const people = new Map((await repository.listUsersByIds([...ours, ...theirs])).map((person) => [person.id, person]));
  const blocks = (from: string, to: string) => Boolean(people.get(from)?.messageBlocks?.includes(to));
  return ours.some((us) => theirs.some((them) => blocks(us, them) || blocks(them, us)));
}

/** The refusal when the post's writer and this person are kept apart, or the shop takes no comments from them; else null. */
async function keptApart(actor: Actor, post: Post, repository: Repo, commenting = false) {
  const owner = await postOwner(post, repository);
  if (await blockedApart(actor, post.authorId, owner.storeId, repository)) return blockedHere();
  if (commenting && owner.storeId && !parseStoreKey(owner.storeId)
    && isBanned(await repository.getUserById(owner.storeId), actor.userId, 'comment')) return error(403, 'banned', BANNED_FROM_COMMENTING);
  return null;
}

/** Not saying who blocked whom: being told is its own message. */
const blockedHere = () => error(403, 'blocked', 'You cannot do this here: one of you has blocked the other.');

export async function readJson<T>(request: HttpRequest): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/** One post, decorated, as this viewer sees it. */
async function cardFor(post: Post, repository: Repo, viewer: Actor): Promise<PostCard> {
  return (await decorate([post], repository, viewer))[0]!;
}

/** The whole conversation, with every commenter's address resolved. */
async function commentsFor(post: Post, repository: Repo, viewer: Actor): Promise<CommentThread[]> {
  const ids = [...new Set([
    ...(post.channel === 'seller' ? [post.channelId] : []),
    ...(post.comments ?? []).map((comment) => (comment.asStore ? voiceAccount(comment.asStore) : comment.authorId)),
  ])];
  const people = new Map((await repository.listUsersByIds(ids)).map((user) => [user.id, user]));
  // Comments an operator took down after a dispute are gone for everybody;
  // the rest carry what the report button under them needs to say.
  const moderated = await moderation(repository);
  const mark = <T extends CommentView>(view: T): T => ({
    ...view,
    mine: (post.comments ?? []).find((comment) => comment.id === view.id)?.authorId === viewer.userId,
    moderation: moderated.mark('post_comment', view.id, viewer.userId),
  });
  return threadsOf(post, viewer, people)
    .filter((thread) => !moderated.isRemoved('post_comment', thread.id))
    .map((thread) => ({
      ...mark(thread),
      replies: thread.replies.filter((reply) => !moderated.isRemoved('post_comment', reply.id)).map(mark),
    }));
}

const noPost = () => error(404, 'not_found', 'That post is not there any more.');
const followFirst = () => error(403, 'follow_required', 'Follow the shop to read its channel.');

/**
 * Whether this person may read a post.
 *
 * Broadcasts are public - they are what trending is made of. What was said
 * inside a shop's channel is for the people who follow the shop, and for
 * whoever runs it.
 */
export async function mayRead(post: Post, userId: string, repository: Repo): Promise<boolean> {
  if (post.channel !== 'seller' || (post.reach ?? 'feed') === 'feed') return true;
  const owner = await repository.getUserById(post.channelId);
  if (!owner?.sellerProfile || can(owner, userId, 'posts')) return true;
  return (await repository.listFollowedSellerIds(userId)).includes(post.channelId);
}

/** Whether a post speaks for a suspended account, so nobody is shown it until that is lifted. */
export async function fromSuspended(post: Post, repository: Repo): Promise<boolean> {
  const { isSuspended } = await moderation(repository);
  return isSuspended(post.channelId) || isSuspended(post.authorId);
}

/**
 * GET /api/social/posts/{channel}/{id} - one post and everything said under it.
 *
 * Open to guests, as Discover is: a post Discover shows them, or a friend
 * shares with them, reads the same signed out. Acting on it still asks them
 * to sign in.
 */
async function readPost(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.getCurrentUser(request);
  const repository = await getRepository();
  const channelId = request.params.channel;
  const postId = request.params.id;
  const post = channelId && postId ? await repository.getPost(channelId, postId) : null;
  const actor = user ? await actorFor(request, user, repository) : GUEST;
  if (!actor) return notYours();
  if (!post || await fromSuspended(post, repository)) return noPost();
  if (!(await mayRead(post, user?.id ?? GUEST.userId, repository))) return followFirst();
  // Opened after its time was up: settled now, so the page shows the result.
  const current = isDue(post, Date.now()) ? (await settleDebates([post], repository))[0]! : post;
  return json(200, {
    card: await cardFor(current, repository, actor),
    comments: await commentsFor(current, repository, actor),
  });
}

/**
 * POST /api/social/posts/{channel}/{id}/react - react, change it, or take it back.
 *
 * `kind: null` takes it back. Sending the reaction you already have also takes
 * it back, because that is what tapping a lit heart means everywhere else.
 */
async function react(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await openTarget(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!(await mayRead(post, user.id, repository))) return followFirst();
  if (post.channel === 'forum' && actor.storeId) return shopsStayOut();
  if (shopInSomebodyElsesRoom(post, actor)) return shopsStayHome();
  const out = await forumBan(repository, post, user.id);
  if (out) return out;
  const body = await readJson<{ kind?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  if (body.kind !== null && !isReaction(body.kind)) {
    return error(400, 'invalid_reaction', 'No such reaction.');
  }
  // Taking a reaction back is always allowed.
  if (body.kind !== null) {
    const apart = await keptApart(actor, post, repository);
    if (apart) return apart;
  }
  const slow = await tooFast(user.id, 'react');
  if (slow) return slow;

  let firstTime = false;
  const saved = await repository.mutatePost(post.channelId, post.id, (current) => {
    const reactions = current.reactions ?? [];
    const had = reactions.find((reaction) => reactionActor(reaction) === actor.key);
    const rest = reactions.filter((reaction) => reactionActor(reaction) !== actor.key);
    const kind = body.kind === null || had?.kind === body.kind ? null : (body.kind as StoredReaction['kind']);
    firstTime = !had && kind !== null;
    const next = kind
      ? [...rest, { userId: user.id, asStore: actor.storeId, kind, at: new Date().toISOString() }]
      : rest;
    return { ...current, reactions: next, likeCount: next.length, updatedAt: current.updatedAt };
  });
  if (!saved) return noPost();
  const learning = firstTime ? learnFrom(repository, user.id, saved, ACTION_WEIGHT.react) : Promise.resolve();

  // Only the first reaction is news. Changing a heart to a laugh is not a
  // second thing to tell anybody about.
  if (firstTime) {
    const kind = body.kind as StoredReaction['kind'];
    const owner = await postOwner(post, repository);
    const who = actorName(actor.name);
    const what = `${whose(owner.store)} post`;
    await notify(repository, listeners(owner, actor), {
      kind: 'post_reacted',
      title: `${who} reacted ${REACTION_META[kind].emoji} to ${what}`,
      body: gist(post.body),
      link: linkTo(post),
      group: {
        key: `react:${post.id}`,
        actor: who,
        title: ({ actors }) => (actors.length > 1
          ? `${andOthers(actors)} reacted to ${what}`
          : `${who} reacted ${REACTION_META[kind].emoji} to ${what}`),
      },
    }, { except: user.id });
  }

  const [card] = await Promise.all([cardFor(saved, repository, actor), learning]);
  return json(200, { reactions: card.social.reactions });
}

/** GET /api/social/posts/{channel}/{id}/reactions - who reacted, and with what. */
async function reactors(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await target(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!(await mayRead(post, user.id, repository))) return followFirst();
  const reactions = [...(post.reactions ?? [])].sort((a, b) => (a.at < b.at ? 1 : -1));
  const people = new Map(
    (await repository.listUsersByIds(reactions.map((reaction) => (reaction.asStore ? voiceAccount(reaction.asStore) : reaction.userId))))
      .map((user) => [user.id, user]),
  );
  const rows: ReactorRow[] = reactions.map((reaction) => ({
    party: partyOf(reaction.userId, reaction.asStore, people),
    kind: reaction.kind,
    at: reaction.at,
  }));
  return json(200, { reactors: rows });
}

/**
 * POST /api/social/posts/{channel}/{id}/comments - say something under a post.
 *
 * `parentId` makes it a reply. A reply to a reply is filed under the same
 * top-level comment and remembers whose it answered, so the thread stays two
 * levels deep however long the back-and-forth runs.
 */
async function addPostComment(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await openTarget(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!(await mayRead(post, user.id, repository))) return followFirst();
  if (post.channel === 'forum' && actor.storeId) return shopsStayOut();
  if (shopInSomebodyElsesRoom(post, actor)) return shopsStayHome();
  const out = await forumBan(repository, post, user.id);
  if (out) return out;
  const body = await readJson<{ body?: unknown; parentId?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');

  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!text) return error(400, 'invalid_comment', 'Write something first.');
  if (text.length > COMMENT_MAX_CHARS) {
    return error(400, 'invalid_comment', `Keep a comment under ${COMMENT_MAX_CHARS} characters.`);
  }
  const apart = await keptApart(actor, post, repository, true);
  if (apart) return apart;
  const slow = await tooFast(user.id, 'comment');
  if (slow) return slow;

  let parent: StoredComment | null = null;
  let answering: StoredComment | null = null;
  if (typeof body.parentId === 'string' && body.parentId) {
    answering = post.comments?.find((comment) => comment.id === body.parentId) ?? null;
    if (!answering) return error(404, 'not_found', 'That comment is not there any more.');
    if (await blockedApart(actor, answering.authorId, answering.asStore ?? null, repository)) return blockedHere();
    parent = answering.parentId
      ? post.comments?.find((comment) => comment.id === answering!.parentId) ?? answering
      : answering;
  }

  const now = new Date().toISOString();
  // In a debate, an argument is on the side its writer voted for.
  const side = post.debate ? post.poll?.options.find((option) => option.voterIds.includes(user.id))?.id ?? null : null;
  const comment: StoredComment = {
    id: `cmt_${randomUUID().slice(0, 12)}`,
    authorId: user.id,
    authorName: actor.name,
    asStore: actor.storeId,
    body: text,
    parentId: parent?.id ?? null,
    replyToName: answering && answering.id !== parent?.id ? answering.authorName : null,
    likedBy: [],
    createdAt: now,
    ...(side ? { side } : {}),
  };

  let full = false;
  const saved = await repository.mutatePost(post.channelId, post.id, (current) => {
    const comments = current.comments ?? [];
    if (comments.length >= POST_MAX_COMMENTS) {
      full = true;
      return null;
    }
    const next = [...comments, comment];
    return { ...current, comments: next, replyCount: next.length };
  });
  if (!saved) return noPost();
  if (full) return error(409, 'comments_full', 'This conversation is full. Start a new post about it.');
  const learning = learnFrom(repository, user.id, saved, ACTION_WEIGHT.comment);

  // The author hears about comments; whoever was answered hears about the
  // reply. Somebody who is both hears once.
  const who = actorName(actor.name);
  const owner = await postOwner(post, repository);
  const replied = new Set<string>();
  if (answering) {
    const them = await commentOwner(answering, repository);
    listeners(them, actor).forEach((id) => replied.add(id));
    await notify(repository, listeners(them, actor), {
      kind: 'comment_replied',
      title: `${who} replied to ${whose(them.store)} comment`,
      body: gist(text),
      link: linkTo(post),
    }, { except: user.id });
  }
  const what = `${whose(owner.store)} post`;
  await notify(repository, listeners(owner, actor).filter((id) => !replied.has(id)), {
    kind: 'post_commented',
    title: `${who} commented on ${what}`,
    body: gist(text),
    link: linkTo(post),
    group: {
      key: `cmt:${post.id}`,
      actor: who,
      title: ({ count, actors }) => (actors.length > 1
        ? `${andOthers(actors)} commented on ${what}`
        : count > 1 ? `${who} left ${count} comments on ${what}` : `${who} commented on ${what}`),
    },
  }, { except: user.id });
  await tellMentioned(text, saved, actor, 'comment', repository,
    new Set([...replied, ...listeners(owner, actor)]));
  await learning;

  return json(201, {
    comment: comment.id,
    card: await cardFor(saved, repository, actor),
    comments: await commentsFor(saved, repository, actor),
  });
}

/** POST /api/social/posts/{channel}/{id}/comments/{comment}/like - a heart on a comment, or not. */
async function likeComment(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await openTarget(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!(await mayRead(post, user.id, repository))) return followFirst();
  if (post.channel === 'forum' && actor.storeId) return shopsStayOut();
  if (shopInSomebodyElsesRoom(post, actor)) return shopsStayHome();
  const out = await forumBan(repository, post, user.id);
  if (out) return out;
  const commentId = request.params.comment;
  if (!post.comments?.some((comment) => comment.id === commentId)) {
    return error(404, 'not_found', 'That comment is not there any more.');
  }
  const comment = post.comments.find((entry) => entry.id === commentId)!;
  // Taking a heart back is always allowed.
  if (!comment.likedBy.includes(actor.key) && await blockedApart(actor, comment.authorId, comment.asStore ?? null, repository)) return blockedHere();
  const slow = await tooFast(user.id, 'react');
  if (slow) return slow;

  const saved = await repository.mutatePost(post.channelId, post.id, (current) => ({
    ...current,
    comments: (current.comments ?? []).map((comment) =>
      comment.id !== commentId
        ? comment
        : {
            ...comment,
            likedBy: comment.likedBy.includes(actor.key)
              ? comment.likedBy.filter((id) => id !== actor.key)
              : [...comment.likedBy, actor.key],
          },
    ),
  }));
  if (!saved) return noPost();
  const liked = saved.comments?.find((comment) => comment.id === commentId);
  const nowLiked = Boolean(liked?.likedBy.includes(actor.key));

  // A like is news to the comment's writer; taking it back is not.
  if (liked && nowLiked) {
    const them = await commentOwner(liked, repository);
    const who = actorName(actor.name);
    const what = `${whose(them.store)} comment`;
    await notify(repository, listeners(them, actor), {
      kind: 'comment_liked',
      title: `${who} liked ${what}`,
      body: gist(liked.body),
      link: linkTo(post),
      group: {
        key: `clike:${liked.id}`,
        actor: who,
        title: ({ actors }) => (actors.length > 1 ? `${andOthers(actors)} liked ${what}` : `${who} liked ${what}`),
      },
    }, { except: user.id });
  }
  return json(200, { liked: nowLiked, likeCount: liked?.likedBy.length ?? 0 });
}

/**
 * POST /api/social/posts/{channel}/{id}/comments/{comment}/delete - take one back.
 *
 * Its writer may, and so may the post's author: it is their post the thing is
 * under. A top-level comment goes with its replies, which have nothing left to
 * answer.
 */
async function deletePostComment(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await target(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  const commentId = request.params.comment;
  const comment = post.comments?.find((entry) => entry.id === commentId);
  if (!comment) return error(404, 'not_found', 'That comment is not there any more.');
  if (comment.authorId !== user.id && post.authorId !== user.id && !(await runsRoom(repository, post, user.id))) {
    return error(403, 'forbidden', 'Only whoever wrote it, the post\'s author or whoever runs the room can remove that.');
  }

  const saved = await repository.mutatePost(post.channelId, post.id, (current) => {
    const next = (current.comments ?? []).filter((entry) => entry.id !== commentId && entry.parentId !== commentId);
    // The answer that was marked is gone: the question is open again.
    const answered = current.question?.acceptedId && !next.some((entry) => entry.id === current.question!.acceptedId);
    return {
      ...current, comments: next, replyCount: next.length,
      ...(answered ? { question: { ...current.question!, acceptedId: null, acceptedAt: null } } : {}),
    };
  });
  if (!saved) return noPost();
  return json(200, {
    card: await cardFor(saved, repository, actor),
    comments: await commentsFor(saved, repository, actor),
  });
}

/**
 * POST /api/social/posts/{channel}/{id}/share - pass it on.
 *
 * `repost` puts it in front of your own followers, with a line of your own if
 * you like. `link` only counts it: the link itself went out through the phone's
 * share sheet or the clipboard, which the server never sees.
 */
async function sharePost(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await openTarget(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!(await mayRead(post, user.id, repository))) return followFirst();
  const body = await readJson<{ mode?: unknown; body?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  if (body.mode !== 'repost' && body.mode !== 'link') {
    return error(400, 'invalid_share', 'Share as a repost or as a link.');
  }
  const slow = await tooFast(user.id, body.mode === 'repost' ? 'post' : 'share');
  if (slow) return slow;

  // A repost of a repost passes on the original, not the wrapper around it.
  const source = post.repostOf ? await repository.getPost(post.repostOf.channelId, post.repostOf.postId) : post;
  if (!source) return noPost();

  if (source !== post && await fromSuspended(source, repository)) return noPost();
  if (body.mode === 'repost') {
    const apart = await keptApart(actor, source, repository);
    if (apart) return apart;
  }

  let repost: Post | null = null;
  if (body.mode === 'repost') {
    // A freight or art store has no wall of its own to pass things on to.
    if (actor.storeId && parseStoreKey(actor.storeId)) {
      return error(400, 'invalid_share', 'A service store shares the link. Switch to your profile to repost.');
    }
    const text = typeof body.body === 'string' ? body.body.trim() : '';
    if (text.length > 2000) return error(400, 'invalid_post', 'Keep a post under 2000 characters.');
    // Posts that stay in a room were said to that room, not to the world.
    if ((source.reach ?? 'feed') !== 'feed') {
      return error(400, 'invalid_share', 'That was said in a room. Share the link instead.');
    }
    const now = new Date().toISOString();
    repost = await repository.createPost({
      id: `pst_${randomUUID().slice(0, 12)}`,
      // A shop passing something on does it in its own channel, to its own followers.
      channelId: actor.storeId ?? user.id,
      channel: 'seller',
      kind: 'update',
      authorId: user.id,
      authorName: actor.name,
      body: text,
      listingId: null,
      photoUrl: null,
      likeCount: 0,
      replyCount: 0,
      voice: 'store',
      reach: 'feed',
      announcement: false,
      photoUrls: [],
      reactions: [],
      comments: [],
      shareCount: 0,
      poll: null,
      vibe: null,
      repostOf: { channelId: source.channelId, postId: source.id },
      createdAt: now,
      updatedAt: now,
    });
  }

  // Once per actor, however many times it goes out: shares weigh most in
  // trending, and a counter anybody can tap forever would rank anything.
  const saved = await repository.mutatePost(source.channelId, source.id, (current) => {
    const sharers = current.sharedBy ?? [];
    if (sharers.includes(actor.key)) return null;
    return { ...current, shareCount: (current.shareCount ?? 0) + 1, sharedBy: [...sharers, actor.key] };
  });
  if (!saved) return noPost();

  if (repost) {
    const owner = await postOwner(source, repository);
    const who = actorName(actor.name);
    const what = `${whose(owner.store)} post`;
    await notify(repository, listeners(owner, actor), {
      kind: 'post_shared',
      title: `${who} shared ${what}`,
      body: gist(source.body),
      link: linkTo(source),
      group: {
        key: `share:${source.id}`,
        actor: who,
        title: ({ actors }) => (actors.length > 1 ? `${andOthers(actors)} shared ${what}` : `${who} shared ${what}`),
      },
    }, { except: user.id });
  }

  return json(repost ? 201 : 200, {
    shareCount: saved.shareCount ?? 0,
    repost: repost ? await cardFor(repost, repository, actor) : null,
  });
}

/** POST /api/social/posts/{channel}/{id}/vote - pick an answer, or change your mind. */
async function vote(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await openTarget(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!(await mayRead(post, user.id, repository))) return followFirst();
  const out = await forumBan(repository, post, user.id);
  if (out) return out;
  if (!post.poll) return error(400, 'invalid_vote', 'That post has nothing to vote on.');
  const body = await readJson<{ optionId?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  const optionId = body.optionId;
  if (!post.poll.options.some((option) => option.id === optionId)) {
    return error(400, 'invalid_vote', 'No such answer.');
  }
  if (post.poll.closesAt && post.poll.closesAt < new Date().toISOString()) {
    return error(409, 'poll_closed', 'Voting on this one has closed.');
  }
  // A competition's vote decides who gets paid, so it is held to more: open
  // only in its voting phase, one verified person one vote, and never for
  // your own entry or by whoever runs it.
  if (post.contest) {
    if (contestPhase(post.contest) !== 'voting') return error(409, 'not_voting', 'Voting is not open on this one.');
    if (!verifiedChecks(user).phone) {
      return error(403, 'verify_to_vote', 'Verify your phone number to vote in competitions.');
    }
    if (post.contest.entries.some((entry) => entry.id === optionId && entry.userId === user.id)) {
      return error(403, 'own_entry', 'Vote for somebody else\'s photo.');
    }
    if (post.authorId === user.id || (post.contest.storeId && actor.storeId === post.contest.storeId)) {
      return error(403, 'host_vote', 'Whoever runs a competition does not vote in it.');
    }
  }
  const slow = await tooFast(user.id, 'react');
  if (slow) return slow;

  const saved = await repository.mutatePost(post.channelId, post.id, (current) => {
    if (!current.poll) return null;
    const had = current.poll.options.find((option) => option.voterIds.includes(user.id))?.id ?? null;
    if (had === optionId) return null;
    return {
      ...current,
      poll: {
        ...current.poll,
        // Changing your mind is part of a debate: counted, so the post can say so.
        ...(had ? { switches: (current.poll.switches ?? 0) + 1 } : {}),
        options: current.poll.options.map((option) => {
          const others = option.voterIds.filter((id) => id !== user.id);
          return { ...option, voterIds: option.id === optionId ? [...others, user.id] : others };
        }),
      },
    };
  });
  if (!saved) return noPost();
  // A first vote says what they care about; changing sides says nothing new.
  if (!post.poll.options.some((option) => option.voterIds.includes(user.id))) {
    await learnFrom(repository, user.id, saved, ACTION_WEIGHT.vote);
  }
  return json(200, { poll: pollView(saved.poll, user.id) });
}

/**
 * POST /api/social/posts/{channel}/{id}/pin - pin it to the top of the room, or unpin it.
 *
 * Whoever speaks for the shop decides what a newcomer reads first; nobody
 * else can move somebody's shop's furniture. At most three at a time, so the
 * pins stay a noticeboard rather than becoming a second feed.
 */
async function pinPost(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await target(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  const owner = post.channel === 'seller' ? await repository.getUserById(post.channelId) : null;
  const moderating = post.channel === 'forum' && await runsForum(repository, post, user.id);
  if (!moderating && (!owner?.sellerProfile || !can(owner, user.id, 'posts'))) {
    return error(403, 'forbidden', 'Only whoever runs the shop can pin in its channel.');
  }
  if (!post.pinned) {
    const all = await repository.listPinnedPosts(post.channelId);
    // Only what the room shows can be unpinned, so only that fills a place.
    const pinned = post.channel === 'forum' ? await withoutShops(all, repository) : all;
    if (pinned.length >= 3) return error(409, 'too_many_pins', 'Three pins at most. Unpin one first.');
  }
  const saved = await repository.mutatePost(post.channelId, post.id, (current) => ({
    ...current,
    pinned: !current.pinned,
  }));
  if (!saved) return noPost();
  return json(200, { pinned: Boolean(saved.pinned) });
}

/**
 * POST /api/social/posts/{channel}/{id}/edit - change the words of a post you
 * wrote, or how it is blurred. The card says "edited" from then on.
 *
 * Only the words: photos, polls and items stay as people reacted to them. A
 * poll's question is fixed once anybody has voted, and a competition's rules
 * and a guess's clue once it is running, because changing them changes the
 * game people already joined.
 */
async function editPost(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await target(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (post.authorId !== user.id) return error(403, 'forbidden', 'Only whoever wrote it can edit it.');
  if (post.wallOf) return error(400, 'invalid_edit', 'Edit the post in the forum; this is where it is shared.');
  const body = await readJson<{ body?: unknown; blur?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');

  const changes: Partial<Post> = {};
  if (body.body !== undefined) {
    if (typeof body.body !== 'string') return error(400, 'invalid_edit', 'Send the new words.');
    const text = body.body.trim();
    if (post.contest || post.guess || post.referral) return error(409, 'locked', 'A game in progress keeps its words.');
    const votes = (post.poll?.options ?? []).reduce((all, option) => all + option.voterIds.length, 0);
    if (post.poll && votes > 0 && text !== post.body) return error(409, 'locked', 'People have voted on this question, so it stays as asked.');
    const photos = post.photoUrls?.length ?? (post.photoUrl ? 1 : 0);
    if (!text && photos === 0 && !post.listingId && !post.repostOf) return error(400, 'invalid_edit', 'Write something first.');
    if (post.question && text.length < 5) return error(400, 'invalid_edit', 'Ask the question in a few words.');
    if (text.length > (post.vibe ? VIBE_MAX_CHARS : 2000)) {
      return error(400, 'invalid_edit', post.vibe ? `A colour post is under ${VIBE_MAX_CHARS} characters.` : 'Keep a post under 2000 characters.');
    }
    if (text !== post.body) changes.body = text;
  }
  if (body.blur !== undefined) {
    if (body.blur !== null && !isBlur(body.blur)) return error(400, 'invalid_edit', 'Blur a post as a spoiler or as sensitive.');
    if ((body.blur ?? null) !== (post.blur ?? null)) changes.blur = body.blur as PostBlur | null;
  }
  if (Object.keys(changes).length === 0) return json(200, { card: await cardFor(post, repository, actor) });

  const now = new Date().toISOString();
  const edit = (current: Post): Post => ({
    ...current, ...changes, ...(changes.body !== undefined ? { editedAt: now } : {}), updatedAt: now,
  });
  const saved = await repository.mutatePost(post.channelId, post.id, edit);
  if (!saved) return noPost();
  // The same post shared into other forums says the same thing everywhere.
  for (const copy of post.alsoIn ?? []) {
    await repository.mutatePost(copy.forumId, copy.postId, edit).catch(() => null);
  }
  return json(200, { card: await cardFor(saved, repository, actor) });
}

/**
 * POST /api/social/posts/{channel}/{id}/accept - mark the comment that
 * answered your question, change your mind, or take the mark off.
 *
 * Its writer is told and credited once per question, however often the asker
 * changes the pick: accepted answers earn the helpful badges.
 */
async function acceptAnswer(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await target(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!post.question) return error(400, 'invalid_accept', 'That post is not a question.');
  if (post.authorId !== user.id) return error(403, 'forbidden', 'Only whoever asked can mark the answer.');
  const body = await readJson<{ commentId?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  const commentId = typeof body.commentId === 'string' && body.commentId ? body.commentId : null;
  const comment = commentId ? (post.comments ?? []).find((entry) => entry.id === commentId) : null;
  if (commentId && !comment) return error(404, 'not_found', 'That comment is not there any more.');
  if (comment && comment.parentId !== null) return error(400, 'invalid_accept', 'Mark an answer, not a reply to one.');
  if (comment && comment.authorId === user.id && !comment.asStore) return error(400, 'invalid_accept', 'Mark somebody else\'s answer.');

  const credit = comment && !(post.question.credited ?? []).includes(comment.authorId) ? comment.authorId : null;
  const now = new Date().toISOString();
  const saved = await repository.mutatePost(post.channelId, post.id, (current) => (commentId && !current.comments?.some((entry) => entry.id === commentId) ? null : {
    ...current,
    question: {
      acceptedId: commentId,
      acceptedAt: commentId ? now : null,
      credited: [...new Set([...(current.question?.credited ?? []), ...(credit ? [credit] : [])])],
    },
  }));
  if (!saved) return noPost();

  if (comment && credit) {
    await notify(repository, [comment.authorId], {
      kind: 'answer_accepted',
      title: `${actorName(post.authorName)} marked your comment as the answer`,
      body: gist(comment.body),
      link: linkTo(post),
    }, { except: user.id });
    const writer = await changeUser(repository, comment.authorId, (now) => ({ ...now, helpfulAnswers: (now.helpfulAnswers ?? 0) + 1 }));
    if (writer) {
      const count = writer.helpfulAnswers ?? 0;
      for (const step of HELPFUL_MILESTONES.filter((entry) => entry.count === count)) {
        // The news opens their page with the badge up close; the badge itself still points at the answer.
        await milestone(repository, writer.id, step, linkTo(post), { open: badgePagePath(writer.username, badgeIdOf(step.kind)) ?? undefined });
      }
    }
  }
  return json(200, {
    card: await cardFor(saved, repository, actor),
    comments: await commentsFor(saved, repository, actor),
  });
}

/** POST /api/social/posts/{channel}/{id}/delete - take a post down. Its author only. */
async function removePost(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await target(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (post.authorId !== user.id && !(await runsRoom(repository, post, user.id))) {
    return error(403, 'forbidden', 'Only whoever posted it, or whoever runs the forum or shop, can take it down.');
  }
  // Both ends, read before they go: whichever one holds the photos is released.
  const ends = [post];
  if (post.wallPostId) {
    const wall = await repository.getPost(post.authorId, post.wallPostId);
    if (wall) ends.push(wall);
  }
  if (post.wallOf) {
    const forum = await repository.getPost(post.wallOf.forumId, post.wallOf.postId);
    if (forum) ends.push(forum);
  }
  // Somebody has taken part and the prize has not gone out: it stays until it has.
  if (ends.some(prizeUnsettled)) {
    return error(409, 'locked', 'People have already taken part, so this stays up until it ends and the prize is settled. You can take it down after that.');
  }
  await repository.deletePost(post.channelId, post.id);
  // A forum post and its wall entry go together, whichever end is deleted.
  if (post.wallPostId) await repository.deletePost(post.authorId, post.wallPostId);
  if (post.wallOf) await repository.deletePost(post.wallOf.forumId, post.wallOf.postId);
  // The photos go with the post that claimed them, unless a copy in another forum still shows them.
  await releasePostPhotos(ends, repository);
  return json(200, { deleted: post.id });
}

/** A forum as a list shows it: who is in it is a count, and whether you are. */
function forumRow(forum: Forum, viewerId: string, latest: Post | null = null) {
  const { memberIds, moderatorIds: _mods, bannedIds: _banned, warnings: _warnings, ...rest } = forum;
  return {
    ...rest,
    role: forumRole(forum, viewerId),
    memberCount: memberIds?.length ?? 0,
    member: (memberIds ?? []).includes(viewerId),
    lastPost: latest ? gist(latest.body || 'Photo') : null,
    lastPostAt: latest?.createdAt ?? null,
    lastPostBy: latest?.authorName ?? null,
  };
}

/** GET /api/social/forums - the rooms, yours first, and how much room is left. */
async function listForums(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const forums = await repository.listForums();
  // Counted from the posts the forum itself shows - the same read, the same
  // filter - so the list never says 2 for a room that opens with 1. The stored
  // tally only ever went up: a deleted post, or one in a shop's name that the
  // room hides, stayed in it.
  const rows = await Promise.all(forums.map(async (forum) => {
    const { posts, older } = await roomPage(repository, forum.id);
    const shown = await withoutShops(posts, repository);
    const postCount = (older ? await repository.countPosts(forum.id) : posts.length) - (posts.length - shown.length);
    return { ...forumRow(forum, user.id, shown[0] ?? null), postCount };
  }));
  rows.sort((a, b) => Number(b.member) - Number(a.member) || (b.lastPostAt ?? '').localeCompare(a.lastPostAt ?? ''));
  const me = await repository.getUserById(user.id);
  const level = me ? await levelOf(repository, me) : 1;
  const opened = forums.filter((forum) => forum.createdBy === user.id).length;
  const allowed = user.capabilities?.isAdmin ? Infinity : forumSlotsAt(level);
  return json(200, {
    forums: rows,
    cap: FORUM_CAP,
    remaining: Math.max(0, FORUM_CAP - forums.length),
    // Your own allowance, earned by level: 5, 7, 8, 9 and 10.
    slots: {
      level,
      opened,
      allowed: Number.isFinite(allowed) ? allowed : FORUM_UNLOCK_LEVELS.length,
      canCreate: opened < allowed,
      nextLevel: FORUM_UNLOCK_LEVELS.find((at) => at > level) ?? null,
      unlockLevels: FORUM_UNLOCK_LEVELS,
      message: opened < allowed ? null : forumLockedMessage(level, opened),
    },
  });
}

/**
 * POST /api/social/forums/{id}/join - join, or leave when already in.
 *
 * As yourself only: a shop has a channel of its own and no seat in a forum.
 */
async function joinForum(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  if (request.query?.get('as')) return shopsStayOut();
  const repository = await getRepository();
  const forum = request.params.id ? await repository.getForum(request.params.id) : null;
  if (!forum) return error(404, 'not_found', 'No such forum.');
  // Say which: `{ join: true }` or `{ join: false }`, so a double tap cannot
  // join and leave again. A bare call still toggles, for older clients.
  const wanted = (await readJson<{ join?: unknown }>(request))?.join;
  const join = typeof wanted === 'boolean' ? wanted : !(forum.memberIds ?? []).includes(user.id);
  // Decided on the room as it is when it is written, so nobody walks in past
  // a ban made at the same moment, or takes somebody else's seat with theirs.
  const saved = await repository.mutateForum(forum.id, (now) => {
    const members = new Set(now.memberIds ?? []);
    if (join === members.has(user.id)) return null;
    if (join && (now.bannedIds ?? []).includes(user.id)) {
      throw new Refusal(403, 'forum_banned', `The moderators of ${now.name} removed you from it.`);
    }
    // The founder cannot walk out of their own room and leave it unrun.
    if (!join && now.createdBy === user.id) {
      throw new Refusal(409, 'forum_founder', 'You run this forum. Founders stay in their own room.');
    }
    if (join) members.add(user.id);
    else members.delete(user.id);
    return { ...now, memberIds: [...members], updatedAt: new Date().toISOString() };
  });
  if (!saved) return error(404, 'not_found', 'No such forum.');
  return json(200, { forum: forumRow(saved, user.id) });
}

/**
 * GET /api/social/search?q= - people, shops and forums by name or handle.
 *
 * The social tab's search is for finding somebody, not something: items have
 * the marketplace search. The store filters and caps what it hands back, so
 * a search costs the matches, not the whole user table.
 */
async function search(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const typed = (request.query?.get('q') ?? '').trim().replace(/^@/, '');
  const needle = foldText(typed);
  if (needle.length < 1) return json(200, { people: [], shops: [], forums: [], stores: [] });
  const repository = await getRepository();
  // A bounded, filtered read rather than every account: twelve of each are shown.
  const [everyone, followed, forums, forwarders, artists] = await Promise.all([
    repository.searchUsers(typed, 60),
    repository.listFollowedSellerIds(user.id),
    repository.listForums(),
    // Forwarders and studios go by their company's name, which is not on the
    // account the people search reads - so they are looked for on their own.
    repository.listForwarders(),
    repository.listServiceStoreOwners('artist'),
  ]);
  const following = new Set(followed);
  const hit = (...fields: (string | null | undefined)[]) =>
    fields.some((field) => field && foldText(field).includes(needle));
  // Starts-with beats contains, so typing a name finds that name first.
  const rank = (name: string, handle: string | null) =>
    Number(!(foldText(name).startsWith(needle) || (handle ?? '').startsWith(needle)));

  const people = everyone
    .filter((person) => person.id !== user.id && !person.suspended && person.username && hit(person.displayName, person.username))
    .map((person) => ({
      id: person.id,
      name: person.displayName,
      handle: person.username ?? null,
      bio: person.bio ?? '',
      following: following.has(person.id),
    }))
    .sort((a, b) => rank(a.name, a.handle) - rank(b.name, b.handle) || a.name.localeCompare(b.name))
    .slice(0, 12);
  const shops = everyone
    .filter((owner) => owner.sellerProfile && !owner.suspended
      && hit(owner.sellerProfile.storefrontName, owner.sellerProfile.username, owner.sellerProfile.bio))
    .map((owner) => ({
      id: owner.id,
      name: owner.sellerProfile!.storefrontName,
      handle: owner.sellerProfile!.username ?? null,
      bio: owner.sellerProfile!.bio ?? '',
      photoUrl: owner.sellerProfile!.photoUrl ?? null,
      followerCount: owner.sellerProfile!.followerCount ?? 0,
      tier: sellerTierOf(owner),
      pro: isProActive(owner.pro),
      following: following.has(owner.id),
      mine: can(owner, user.id, 'posts'),
    }))
    .sort((a, b) => rank(a.name, a.handle) - rank(b.name, b.handle) || b.followerCount - a.followerCount)
    .slice(0, 12);
  const rooms = forums
    .filter((forum) => hit(forum.name, forum.description))
    .map((forum) => forumRow(forum, user.id))
    .slice(0, 6);
  const stores = ([...forwarders.map((owner) => ['forwarder', owner] as const), ...artists.map((owner) => ['artist', owner] as const)])
    .flatMap(([kind, owner]) => {
      const store = storeOf(owner, kind);
      // Only the stores a customer could find in the directory: live, listed, not suspended.
      if (!store || !storeIsLive(store) || !store.listedInDirectory || owner.suspended) return [];
      if (!hit(store.companyName, store.directorySlug, store.tagline)) return [];
      return [{
        kind, ownerId: owner.id, name: store.companyName, slug: store.directorySlug, tagline: store.tagline ?? '',
        logoUrl: store.logoUrl ?? null, accent: store.accent ?? (kind === 'artist' ? 'pink' : 'aqua'),
        mine: rightsIn(owner, kind, user.id).length > 0,
      }];
    })
    .sort((a, b) => rank(a.name, a.slug) - rank(b.name, b.slug) || a.name.localeCompare(b.name))
    .slice(0, 12);
  return json(200, { people, shops, forums: rooms, stores });
}

/**
 * POST /api/social/forums - open a room, while there is room to open one.
 *
 * The cap is deliberate and temporary: a wall of empty rooms reads worse than a
 * few busy ones, so forums stay scarce until there is traffic to fill them.
 */
async function createForum(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);

  let body: { name?: string; description?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const name = body.name?.trim().replace(/\s+/g, ' ');
  if (!name) return error(400, 'invalid_forum', 'Give the forum a name.');
  if (name.length > FORUM_NAME_MAX) return error(400, 'invalid_forum', `Keep the name under ${FORUM_NAME_MAX} characters.`);
  const description = body.description?.trim() ?? '';
  if (description.length > FORUM_ABOUT_MAX) {
    return error(400, 'invalid_forum', `Keep the description under ${FORUM_ABOUT_MAX} characters.`);
  }
  if (request.query?.get('as')) return shopsStayOut();

  const repository = await getRepository();
  const existing = await repository.listForums();
  // Forums are earned: one at level 5, then one more at 7, 8, 9 and 10.
  // Operators seed the rooms and are not counted.
  const opened = existing.filter((forum) => forum.createdBy === user.id).length;
  if (!user.capabilities?.isAdmin) {
    const me = await repository.getUserById(user.id);
    const level = me ? await levelOf(repository, me) : 1;
    if (opened >= forumSlotsAt(level)) return error(403, 'forum_locked', forumLockedMessage(level, opened));
  }
  if (existing.some((forum) => forum.name.toLowerCase() === name.toLowerCase())) {
    return error(409, 'forum_exists', 'A forum with that name already exists.');
  }

  const now = new Date().toISOString();
  const forum: Forum = {
    id: `frm_${randomUUID().slice(0, 12)}`,
    name,
    description,
    createdBy: user.id,
    postCount: 0,
    // Whoever opens a room is in it.
    memberIds: [user.id],
    createdAt: now,
    updatedAt: now,
  };

  return json(201, { forum: forumRow(await repository.createForum(forum), user.id) });
}


/** Who somebody is in a forum: its founder, a moderator, a member, or nobody. */
function forumRole(forum: Forum, userId: string): 'admin' | 'moderator' | 'member' | null {
  if (forum.createdBy === userId) return 'admin';
  if ((forum.moderatorIds ?? []).includes(userId)) return 'moderator';
  return (forum.memberIds ?? []).includes(userId) ? 'member' : null;
}

/** Whether this person keeps order in the forum a post was made in. */
async function runsForum(repository: Repo, post: Post, userId: string): Promise<boolean> {
  if (post.channel !== 'forum') return false;
  const forum = await repository.getForum(post.channelId);
  const role = forum ? forumRole(forum, userId) : null;
  return role === 'admin' || role === 'moderator';
}

/** The refusal for somebody a forum's moderators put out, on anything said or done under its posts. */
async function forumBan(repository: Repo, post: Post, userId: string) {
  if (post.channel !== 'forum') return null;
  const forum = await repository.getForum(post.channelId);
  return forum?.bannedIds?.includes(userId)
    ? error(403, 'forum_banned', `The moderators of ${forum.name} removed you from it.`) : null;
}

/** Whether this person looks after the room a post is in: a forum's moderators, or whoever speaks for the shop whose channel it is. */
async function runsRoom(repository: Repo, post: Post, userId: string): Promise<boolean> {
  if (post.channel === 'forum') return runsForum(repository, post, userId);
  const owner = await repository.getUserById(post.channelId);
  return Boolean(owner?.sellerProfile && can(owner, userId, 'posts'));
}

/** Whether somebody has written in a forum lately, as a member or passing by. */
async function wroteIn(repository: Repo, forumId: string, userId: string): Promise<boolean> {
  return (await repository.listPosts(forumId, 1_000)).some((post) => post.authorId === userId
    || (post.comments ?? []).some((comment) => comment.authorId === userId));
}

/** A person as a forum's member list shows them. */
function memberRow(person: User, forum: Forum) {
  return {
    id: person.id,
    name: person.displayName,
    handle: person.username ?? null,
    role: forumRole(forum, person.id) ?? 'member',
    warnings: (forum.warnings ?? []).filter((entry) => entry.userId === person.id).length,
  };
}

/** GET /api/social/forums/{id}/members - who is in, who runs it, and (to them) who is out. */
async function forumMembers(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const forum = request.params.id ? await repository.getForum(request.params.id) : null;
  if (!forum) return error(404, 'not_found', 'No such forum.');
  const role = forumRole(forum, user.id);
  const runs = role === 'admin' || role === 'moderator';
  const ids = [...new Set([forum.createdBy, ...(forum.moderatorIds ?? []), ...(forum.memberIds ?? []), ...(runs ? forum.bannedIds ?? [] : [])])];
  const people = new Map((await repository.listUsersByIds(ids)).map((person) => [person.id, person]));
  const rank = { admin: 0, moderator: 1, member: 2 } as const;
  const members = [...new Set([forum.createdBy, ...(forum.moderatorIds ?? []), ...(forum.memberIds ?? [])])]
    .map((id) => people.get(id)).filter((person): person is User => Boolean(person))
    .map((person) => memberRow(person, forum))
    .sort((a, b) => rank[a.role] - rank[b.role] || a.name.localeCompare(b.name));
  const banned = runs
    ? (forum.bannedIds ?? []).map((id) => people.get(id)).filter((person): person is User => Boolean(person))
      .map((person) => ({ id: person.id, name: person.displayName, handle: person.username ?? null }))
    : [];
  const warnings = runs
    ? (forum.warnings ?? []).slice(-30).reverse().map((entry) => ({
        ...entry, name: people.get(entry.userId)?.displayName ?? 'Somebody', by: people.get(entry.byId)?.displayName ?? 'A moderator',
      }))
    : [];
  return json(200, { role, members, banned, warnings, moderatorsMax: FORUM_MODERATORS_MAX });
}

type ModAction = 'add' | 'remove' | 'ban' | 'unban' | 'warn' | 'promote' | 'demote' | 'edit';
const MOD_ACTIONS: readonly ModAction[] = ['add', 'remove', 'ban', 'unban', 'warn', 'promote', 'demote', 'edit'];

/**
 * POST /api/social/forums/{id}/moderate - keep a room in order.
 *
 * `{ action, user?, note?, description?, rules? }`. The founder and their (at
 * most two) moderators may add and remove people, keep them out, warn them and
 * edit the room's description and rules. Only the founder appoints or stands
 * down moderators, and nobody can act against the founder.
 */
async function moderateForum(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  if (request.query?.get('as')) return shopsStayOut();
  const repository = await getRepository();
  const forum = request.params.id ? await repository.getForum(request.params.id) : null;
  if (!forum) return error(404, 'not_found', 'No such forum.');
  const role = forumRole(forum, user.id);
  if (role !== 'admin' && role !== 'moderator') return error(403, 'forbidden', 'Only the forum\'s admin and moderators can do that.');

  const body = await readJson<{ action?: unknown; user?: unknown; note?: unknown; description?: unknown; rules?: unknown }>(request);
  const action = body?.action as ModAction;
  if (!body || !MOD_ACTIONS.includes(action)) return error(400, 'invalid_action', 'Say what to do.');

  const now = new Date().toISOString();
  if (action === 'edit') {
    const description = typeof body.description === 'string' ? body.description.trim() : null;
    const rules = typeof body.rules === 'string' ? body.rules.trim() : null;
    if ((description ?? '').length > FORUM_ABOUT_MAX) return error(400, 'invalid_forum', `Keep the description under ${FORUM_ABOUT_MAX} characters.`);
    if ((rules ?? '').length > 1000) return error(400, 'invalid_forum', 'Keep the rules under 1000 characters.');
    const saved = await repository.mutateForum(forum.id, (fresh) => ({
      ...fresh, description: description ?? fresh.description, rules: rules ?? fresh.rules ?? '', updatedAt: now,
    }));
    if (!saved) return error(404, 'not_found', 'No such forum.');
    return json(200, { forum: forumRow(saved, user.id) });
  }

  // Somebody, by id or @handle.
  const who = typeof body.user === 'string' ? body.user.trim().replace(/^@/, '') : '';
  if (!who) return error(400, 'invalid_user', 'Say who.');
  const them = (await repository.getUserById(who)) ?? (await repository.getByHandle(who.toLowerCase()))?.user ?? null;
  if (!them) return error(404, 'not_found', `Nobody is called @${who}.`);
  if (them.id === forum.createdBy) return error(403, 'forbidden', 'Nobody can act against the forum\'s admin.');
  if (them.id === user.id) return error(400, 'invalid_user', 'Not on yourself.');
  const note = typeof body.note === 'string' ? clip(body.note.trim(), 300) : '';
  const slow = await tooFast(user.id, 'moderate');
  if (slow) return slow;
  if (action === 'warn' && !(forum.memberIds ?? []).includes(them.id) && !(await wroteIn(repository, forum.id, them.id))) {
    return error(409, 'not_a_member', 'Only somebody who is in the forum, or has written in it, can be warned.');
  }
  // One forum may tell one person so much a day; past that a ban still works, quietly, and a warning waits.
  const quiet = await limited(`${forum.id}:${them.id}`, 'moderate_news') !== null;
  if (quiet && action === 'warn') return error(429, 'slow_down', 'They have heard from this forum enough for today. Try again tomorrow.');
  let notice: string | null = null;

  // Checked and changed on the room as it is when it is written: a ban, a new
  // moderator and three people joining at once all stand.
  const saved = await repository.mutateForum(forum.id, (fresh) => {
    const mine = forumRole(fresh, user.id);
    if (mine !== 'admin' && mine !== 'moderator') throw new Refusal(403, 'forbidden', 'Only the forum\'s admin and moderators can do that.');
    // Moderators are equals: one cannot remove, warn or ban another.
    if (mine === 'moderator' && forumRole(fresh, them.id) === 'moderator') {
      throw new Refusal(403, 'forbidden', 'Only the admin can act on a moderator.');
    }
    if ((action === 'promote' || action === 'demote') && mine !== 'admin') {
      throw new Refusal(403, 'forbidden', 'Only the forum\'s admin appoints moderators.');
    }

    const members = new Set(fresh.memberIds ?? []);
    const mods = new Set(fresh.moderatorIds ?? []);
    const banned = new Set(fresh.bannedIds ?? []);
    const warnings = [...(fresh.warnings ?? [])];
    switch (action) {
      case 'add':
        if (banned.has(them.id)) throw new Refusal(409, 'forum_banned', `Let @${them.username ?? them.displayName} back in first.`);
        members.add(them.id);
        notice = `You were added to ${fresh.name}.`;
        break;
      case 'remove':
        members.delete(them.id);
        mods.delete(them.id);
        notice = `You were removed from ${fresh.name}.`;
        break;
      case 'ban':
        members.delete(them.id);
        mods.delete(them.id);
        banned.add(them.id);
        notice = `You were removed from ${fresh.name} and cannot rejoin.`;
        break;
      case 'unban':
        banned.delete(them.id);
        notice = `You may join ${fresh.name} again.`;
        break;
      case 'warn':
        if (!note) throw new Refusal(400, 'invalid_note', 'Say what the warning is for.');
        warnings.push({ userId: them.id, byId: user.id, note, at: now });
        notice = `Warning from the moderators of ${fresh.name}`;
        break;
      case 'promote':
        if (!members.has(them.id)) throw new Refusal(409, 'not_a_member', 'Only a member can be a moderator.');
        if (!mods.has(them.id) && mods.size >= FORUM_MODERATORS_MAX) {
          throw new Refusal(409, 'too_many_moderators', `A forum has ${FORUM_MODERATORS_MAX} moderators at most. Stand one down first.`);
        }
        mods.add(them.id);
        notice = `You are now a moderator of ${fresh.name}.`;
        break;
      case 'demote':
        mods.delete(them.id);
        notice = `You are no longer a moderator of ${fresh.name}.`;
        break;
    }
    return {
      ...fresh,
      memberIds: [...members],
      moderatorIds: [...mods],
      bannedIds: [...banned],
      warnings: warnings.slice(-200),
      updatedAt: now,
    };
  });
  if (!saved) return error(404, 'not_found', 'No such forum.');
  if (notice && !quiet) {
    await notify(repository, [them.id], {
      kind: 'forum_moderation',
      title: notice,
      body: action === 'warn' ? note : note || forum.name,
      link: `/social/f/${forum.id}`,
    }, { except: user.id });
  }
  return json(200, { forum: forumRow(saved, user.id), member: memberRow(them, saved) });
}

/**
 * GET /api/social/shops/{id}/feed - what a shop said out loud.
 *
 * Its broadcasts: the same posts its followers see on their home feed and
 * anybody can come across in trending, not the messages kept in its channel.
 */
async function shopFeed(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const actor = await actorFor(request, user, repository);
  if (!actor) return notYours();
  const shopId = request.params.id;
  if (!shopId) return error(400, 'invalid_channel', 'A shop id is required.');
  // A suspended shop's page is down, and what it said goes with it.
  if ((await moderation(repository)).isSuspended(shopId)) return json(200, { posts: [], older: null });
  const { posts, older } = await roomPage(repository, shopId, { ...pageBefore(request), feedOnly: true });
  const broadcast = posts.filter((post) => post.channel === 'seller' && (post.reach ?? 'feed') === 'feed');
  return json(200, { posts: await decorate(broadcast, repository, actor), older });
}

/** A follower, or somebody followed: a person by their own name, a shop by its storefront's. */
function followRow(person: User, asStore: boolean) {
  const shop = asStore ? person.sellerProfile : undefined;
  return {
    id: person.id,
    name: shop?.storefrontName ?? person.displayName,
    handle: (shop ? shop.username : person.username) ?? null,
    isStore: Boolean(shop),
  };
}

/**
 * GET /api/users/{id}/follows?kind=person|store - who follows them, and who they follow.
 *
 * A person and their shop share an id but not followers: following somebody's
 * page is `person:<id>`, following their shop is the bare id. Only people
 * follow, so a shop's `following` is always empty.
 */
async function follows(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const id = request.params.id;
  if (!id) return error(400, 'invalid_user', 'Say whose.');
  const store = request.query?.get('kind') === 'store';
  const [followerIds, followed] = await Promise.all([
    repository.listFollowerIds(store ? id : `${PERSON_FOLLOW}${id}`),
    // Every follow, people as well as shops: listFollowedSellerIds is shops only.
    store ? Promise.resolve([] as string[]) : repository.listFollowsBy(id).then((rows) => rows.map((row) => row.sellerId)),
  ]);
  const targets = followed.map((entry) => ({ id: entry.startsWith(PERSON_FOLLOW) ? entry.slice(PERSON_FOLLOW.length) : entry, asStore: !entry.startsWith(PERSON_FOLLOW) }));
  const people = new Map((await repository.listUsersByIds([...new Set([...followerIds, ...targets.map((t) => t.id)])])).map((p) => [p.id, p]));
  const live = (person: User | undefined): person is User => Boolean(person) && !person!.suspended;
  return json(200, {
    // Followers are always people, whoever they follow.
    followers: followerIds.map((entry) => people.get(entry)).filter(live).map((person) => followRow(person, false)),
    following: targets.flatMap(({ id: target, asStore }) => {
      const person = people.get(target);
      return live(person) && (!asStore || person.sellerProfile) ? [followRow(person, asStore)] : [];
    }),
  });
}

export const myPostsRoute = handler(myPosts);
export const personPostsRoute = handler(personPosts);
export const channelsRoute = handler(channels);
export const channelThreadRoute = handler(channelThread);
/** Each share-card photo of a post, closed to Product DNA - unless staff already decided about it. */
async function markCards(repository: Awaited<ReturnType<typeof getRepository>>, urls: string[], about: string, by: string) {
  await Promise.all(urls.map(async (url) => {
    const blobName = await ownPhotoName(url);
    if (!blobName) return;
    const current = await photoDnaRecord(repository, blobName);
    if (current?.decidedBy || !(await uploadedBy(blobName, by))) return;
    await savePhotoDna(repository, { blobName, url, state: 'card', why: 'Share card', about: clip(about, 300), by, decidedBy: null });
  })).catch(() => undefined);
}

export const createPostRoute = handler(createPost);
export const listForumsRoute = handler(listForums);
export const createForumRoute = handler(createForum);
export const readPostRoute = handler(readPost);
export const trendingRoute = handler(trending);
export const followingRoute = handler(following);
export const shareableRoute = handler(shareable);
export const reactRoute = handler(react);
export const reactorsRoute = handler(reactors);
export const addPostCommentRoute = handler(addPostComment);
export const likeCommentRoute = handler(likeComment);
export const deletePostCommentRoute = handler(deletePostComment);
export const sharePostRoute = handler(sharePost);
export const voteRoute = handler(vote);
export const removePostRoute = handler(removePost);
export const pinPostRoute = handler(pinPost);
export const editPostRoute = handler(editPost);
export const acceptAnswerRoute = handler(acceptAnswer);
export const joinForumRoute = handler(joinForum);
export const socialSearchRoute = handler(search);

/* ── The games: entering, guessing, judging, and who is winning ──────── */

/** Whether this person runs the post's game: wrote it, or speaks for its shop. */
async function runsGame(post: Post, userId: string, repository: Repo): Promise<boolean> {
  if (post.authorId === userId) return true;
  const shopId = post.contest?.storeId ?? post.debate?.prize?.storeId ?? post.referral?.storeId ?? (post.channel === 'seller' ? post.channelId : null);
  if (!shopId) return false;
  const owner = await repository.getUserById(shopId);
  return Boolean(owner?.sellerProfile && can(owner, userId, 'posts'));
}

/** Whether somebody speaks for a shop: its prizes are its own credit, never theirs to win. */
async function crewOf(repository: Repo, storeId: string, userId: string): Promise<boolean> {
  const owner = await repository.getUserById(storeId);
  return Boolean(owner && can(owner, userId, 'posts'));
}

/**
 * POST /api/social/posts/{channel}/{id}/enter - put a photo into a competition.
 *
 * One entry per person, while entries are open, from a verified phone - the
 * prize is real credit. A photo that is the same picture as an entry already
 * in (recompressed, resized or screenshotted) is refused: entering somebody
 * else's photo is the one way to cheat a photo competition.
 */
async function enterContest(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post } = await openTarget(request);
  if (!post) return noPost();
  const contest = post.contest;
  if (!contest) return error(400, 'invalid_entry', 'That post is not a competition.');
  if (contestPhase(contest) !== 'entries') return error(409, 'entries_closed', 'Entries have closed.');
  if (!verifiedChecks(user).phone) return error(403, 'verify_to_enter', 'Verify your phone number to enter competitions.');
  if (await runsGame(post, user.id, repository)) return error(403, 'host_entry', 'Whoever runs a competition does not enter it.');
  const body = await readJson<{ photoUrl?: unknown; caption?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  const photos = await ownPhotos(typeof body.photoUrl === 'string' ? [body.photoUrl] : [], 1);
  if (!photos?.[0]) return error(400, 'invalid_entry', 'Upload your photo first.');
  const caption = typeof body.caption === 'string' ? body.caption.trim() : '';
  if (caption.length > CONTEST_CAPTION_MAX) return error(400, 'invalid_entry', `Keep the caption under ${CONTEST_CAPTION_MAX} characters.`);
  if (contest.entries.some((entry) => entry.userId === user.id)) return error(409, 'already_entered', 'You have already entered this one.');
  if (contest.entries.length >= CONTEST_MAX_ENTRIES) return error(409, 'contest_full', 'This competition is full.');
  const slow = await tooFast(user.id, 'post');
  if (slow) return slow;

  // Fingerprints are worked out once per photo and kept, so this costs a
  // photo read the first time any entry is compared and nothing after.
  const mine = await fingerprintOfUrl(photos[0]);
  // Named by the competition and the picture, so trying one photo twice is one attempt.
  const copied = () => noteHabit(repository, user.id, { kind: 'copied_photos', ref: `${post.id}:${photos[0]}`, link: `/social/p/${encodeURIComponent(post.channelId)}/${encodeURIComponent(post.id)}` });
  if (mine) {
    const theirs = await Promise.all(contest.entries.map((entry) => fingerprintOfUrl(entry.photoUrl)));
    if (theirs.some((hash) => hash && likeness(mine, hash)?.samePhoto)) {
      await copied();
      return error(409, 'same_photo', 'That photo is already in this competition.');
    }
    if (await postedBySomebodyElse(mine, user.id, post, repository)) {
      await copied();
      return error(409, 'copied_photo', 'That photo is already on Figmark. Enter one you took yourself.');
    }
  }

  const entry = { id: `ent_${randomUUID().slice(0, 10)}`, userId: user.id, name: user.displayName, photoUrl: photos[0], caption, at: new Date().toISOString() };
  let refused: ReturnType<typeof error> | null = null;
  const saved = await repository.mutatePost(post.channelId, post.id, (current) => {
    const now = current.contest;
    if (!now || contestPhase(now) !== 'entries') { refused = error(409, 'entries_closed', 'Entries have closed.'); return null; }
    if (now.entries.some((other) => other.userId === user.id)) { refused = error(409, 'already_entered', 'You have already entered this one.'); return null; }
    if (now.entries.length >= CONTEST_MAX_ENTRIES) { refused = error(409, 'contest_full', 'This competition is full.'); return null; }
    return {
      ...current,
      contest: { ...now, entries: [...now.entries, entry] },
      // Audience judging votes on every entry; a shortlist puts its own in later.
      ...(current.poll && now.judging === 'audience'
        ? { poll: { ...current.poll, options: [...current.poll.options, { id: entry.id, label: entry.name, voterIds: [], photoUrl: entry.photoUrl }] } }
        : {}),
    };
  });
  if (refused) return refused;
  if (!saved) return noPost();
  await claimPhotos([entry.photoUrl], `post:${post.id}`);
  const actor = await actorFor(request, user, repository) ?? personActor(user);
  return json(201, { entryId: entry.id, card: await cardFor(saved, repository, actor) });
}

/**
 * POST /api/social/posts/{channel}/{id}/guess - say what you think it costs.
 * One guess per person, changeable until the price is revealed.
 */
async function guessPrice(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await openTarget(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!post.guess) return error(400, 'invalid_guess', 'That post is not a guessing game.');
  if (!(await mayRead(post, user.id, repository))) return followFirst();
  if (post.guess.revealedAt || post.guess.revealAt < new Date().toISOString()) return error(409, 'revealed', 'The price is already out.');
  if (post.authorId === user.id) return error(403, 'own_guess', 'You know the answer to this one.');
  const body = await readJson<{ amountMinor?: unknown }>(request);
  const amount = Number(body?.amountMinor);
  if (!Number.isInteger(amount) || amount < 100 || amount > GUESS_MAX_MINOR) return error(400, 'invalid_guess', 'Guess a price in rupees.');
  const slow = await tooFast(user.id, 'react');
  if (slow) return slow;
  const saved = await repository.mutatePost(post.channelId, post.id, (current) => {
    if (!current.guess || current.guess.revealedAt) return null;
    const others = current.guess.guesses.filter((entry) => entry.userId !== user.id);
    return { ...current, guess: { ...current.guess, guesses: [...others, { userId: user.id, name: user.displayName, amountMinor: amount, at: new Date().toISOString() }] } };
  });
  if (!saved) return noPost();
  return json(200, { guess: guessView(saved.guess, user.id) });
}

/**
 * POST /api/social/posts/{channel}/{id}/spread - take part in a Spread the
 * word: you are on its board from now, and links you share count for you.
 * The shop's own people cannot: it is their credit.
 */
async function joinSpread(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await openTarget(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!post.referral) return error(400, 'invalid_referral', 'That post is not a Spread the word.');
  if (referralPhase(post.referral) === 'ended') return error(409, 'ended', 'This one has ended.');
  const shop = await repository.getUserById(post.referral.storeId);
  if (shop?.sellerProfile && can(shop, user.id, 'posts')) return error(403, 'own_shop', 'Your own shop’s credit is not yours to win. Share it anyway!');
  const at = new Date().toISOString();
  const saved = await repository.mutatePost(post.channelId, post.id, (current) => {
    const now = current.referral;
    if (!now || referralPhase(now) === 'ended' || now.sharers.some((entry) => entry.userId === user.id)) return null;
    if (now.sharers.length >= REFERRAL_MAX_SHARERS) return null;
    return { ...current, referral: { ...now, sharers: [...now.sharers, { userId: user.id, name: user.displayName, at }] } };
  });
  if (!saved) return noPost();
  return json(200, { card: await cardFor(saved, repository, actor) });
}

/** How far back a shop's channel is looked through for a drive that is still running. */
const DRIVE_WINDOW = 60;

/**
 * GET /api/social/shops/{id}/spread - the Spread the word this shop is
 * running or about to run, if any, so its page and its items can say so and
 * every share of them counts.
 */
async function shopSpread(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const viewer = await auth.getCurrentUser(request);
  const repository = await getRepository();
  const shopId = request.params.id ?? '';
  const posts = await repository.listPosts(shopId, DRIVE_WINDOW);
  const now = Date.now();
  const running = posts
    .filter((post) => post.referral && referralPhase(post.referral, now) !== 'ended' && post.referral.storeId === shopId)
    .sort((a, b) => a.referral!.endsAt.localeCompare(b.referral!.endsAt))
    .map((post) => ({ channelId: post.channelId, postId: post.id, body: post.body, referral: referralView(post.referral!, viewer?.id ?? '') }));
  // `drive` is the one the shop's page leads with: one already counting before one still to start.
  const lead = running.find((entry) => entry.referral.phase === 'open') ?? running[0] ?? null;
  return json(200, { drive: lead, drives: running });
}

/** Most drives Discover's Spread the word section lists. */
const SPREADS_ALL = 60;

/**
 * GET /api/social/spreads - every Spread the word drive running or about to,
 * for Discover's own section: read from the open games rather than the recent
 * posts, so a drive posted a week ago and still running is not missed.
 */
async function allSpreads(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.getCurrentUser(request);
  const repository = await getRepository();
  const actor = user ? await actorFor(request, user, repository) : GUEST;
  if (!actor) return notYours();
  const now = Date.now();
  const [games, moderated] = await Promise.all([
    repository.listOpenGames(new Date(now).toISOString(), 500),
    moderation(repository),
  ]);
  const shown = spreadsOf(games.filter((post) => post.referral && !post.repostOf && !post.wallOf
    && (post.reach ?? 'feed') === 'feed' && !moderated.hides(post)), now, SPREADS_ALL);
  return json(200, { spreads: await decorate(shown, repository, actor) });
}

/**
 * POST /api/social/posts/{channel}/{id}/judge - the host's decisions.
 *
 * - shortlist: mixed judging, entries closed - the entries that go to the vote;
 * - winners: store judging, entries closed - first, second and third, in order;
 * - best: a shop's prize debate judged by the shop, closed - the best argument;
 * - sent: a prize that is not credit, marked handed over.
 */
async function judge(request: HttpRequest, _context: InvocationContext) {
  const { user, repository, post, actor } = await target(request);
  if (!actor) return notYours();
  if (!post) return noPost();
  if (!(await runsGame(post, user.id, repository))) return error(403, 'forbidden', 'Only whoever runs it decides.');
  const body = await readJson<{ action?: unknown; entryIds?: unknown; commentId?: unknown; place?: unknown; userId?: unknown }>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  const ids = Array.isArray(body.entryIds) ? [...new Set(body.entryIds.filter((id): id is string => typeof id === 'string'))] : [];
  const nowIso = new Date().toISOString();

  if (body.action === 'shortlist') {
    const contest = post.contest;
    if (!contest || contest.judging !== 'mixed') return error(400, 'invalid_judging', 'Only a shortlisted competition takes a shortlist.');
    if (contestPhase(contest) !== 'shortlisting') return error(409, 'not_now', 'The shortlist is picked once entries close.');
    if (ids.length < SHORTLIST_MIN || ids.length > SHORTLIST_MAX || ids.some((id) => !contest.entries.some((entry) => entry.id === id))) {
      return error(400, 'invalid_shortlist', `Shortlist ${SHORTLIST_MIN} to ${SHORTLIST_MAX} of the entries.`);
    }
    // The vote gets its full length from now: the time spent shortlisting is not taken off it.
    const voteMs = Math.max(Date.parse(contest.endsAt) - Date.parse(contest.entriesCloseAt), 3_600_000);
    const endsAt = new Date(Date.now() + voteMs).toISOString();
    const saved = await repository.mutatePost(post.channelId, post.id, (current) => {
      if (!current.contest || current.contest.shortlist?.length) return null;
      const chosen = current.contest.entries.filter((entry) => ids.includes(entry.id));
      return {
        ...current,
        contest: { ...current.contest, shortlist: chosen.map((entry) => entry.id), endsAt },
        poll: { options: chosen.map((entry) => ({ id: entry.id, label: entry.name, voterIds: [], photoUrl: entry.photoUrl })), closesAt: endsAt, style: 'photo' },
      };
    });
    if (!saved) return noPost();
    const shortlisted = saved.contest!.entries.filter((entry) => ids.includes(entry.id)).map((entry) => entry.userId);
    await notify(repository, shortlisted, {
      kind: 'contest_update', title: `You made the shortlist: ${contest.title}`, body: 'Voting is open. Share it so people vote for yours.', link: linkTo(saved),
    });
    return json(200, { card: await cardFor(saved, repository, actor) });
  }

  if (body.action === 'winners') {
    const contest = post.contest;
    if (!contest || contest.judging !== 'store') return error(400, 'invalid_judging', 'The audience picks this one.');
    if (contestPhase(contest) !== 'judging') return error(409, 'not_now', 'Winners are picked once entries close.');
    const max = Math.min(3, contest.entries.length);
    if (ids.length < 1 || ids.length > max || ids.some((id) => !contest.entries.some((entry) => entry.id === id))) {
      return error(400, 'invalid_winners', 'Pick up to three of the entries, first place first.');
    }
    const winners: ContestWinner[] = ids.map((id, index) => {
      const entry = contest.entries.find((candidate) => candidate.id === id)!;
      return { place: (index + 1) as 1 | 2 | 3, entryId: entry.id, userId: entry.userId, name: entry.name, photoUrl: entry.photoUrl, votes: null };
    });
    // Suspended, gone, or on the shop's own crew by now: no prize can go to them.
    const able = await mayWin(repository, contest.host === 'store' ? contest.storeId : null, winners.map((winner) => winner.userId), { phone: false });
    const barred = winners.filter((winner) => !able.has(winner.userId));
    if (barred.length) {
      return error(400, 'invalid_winner', `${barred.map((winner) => winner.name).join(' and ')} cannot be given this prize. Pick somebody else.`);
    }
    const saved = await repository.mutatePost(post.channelId, post.id, (current) =>
      (!current.contest || current.contest.settledAt || current.contest.judging !== 'store' ? null
        : { ...current, contest: { ...current.contest, winners, settledAt: nowIso, endsAt: nowIso }, ...owing(current, 'contest', nowIso) }));
    if (!saved) return noPost();
    if (saved.contest?.settledAt === nowIso) await payOut(repository, saved, 'contest');
    return json(200, { card: await cardFor(saved, repository, actor) });
  }

  if (body.action === 'best') {
    const debate = post.debate;
    if (!debate?.prize || debate.prize.judge !== 'store') return error(400, 'invalid_judging', 'The likes decide this one.');
    if (!post.poll?.closesAt || post.poll.closesAt > nowIso) return error(409, 'not_now', 'Pick the best argument once the debate closes.');
    const comment = post.comments?.find((entry) => entry.id === body.commentId && entry.parentId === null);
    if (!comment || comment.authorId === post.authorId || comment.asStore) return error(400, 'invalid_best', 'Pick somebody\'s argument.');
    if (await crewOf(repository, debate.prize.storeId, comment.authorId)) return error(400, 'invalid_best', 'The shop\'s own people cannot win its prize.');
    if (!(await mayWin(repository, debate.prize.storeId, [comment.authorId], { phone: false })).size) return error(400, 'invalid_best', 'They cannot be given this prize. Pick somebody else.');
    const saved = await repository.mutatePost(post.channelId, post.id, (current) =>
      (!current.debate || current.debate.best || current.debate.prize?.judge !== 'store' ? null
        : {
          ...current,
          debate: { ...current.debate, best: { userId: comment.authorId, name: comment.authorName, commentId: comment.id, side: comment.side ?? null } },
          ...owing(current, 'best', nowIso),
        }));
    if (!saved) return noPost();
    if (saved.payoutsDue?.best === nowIso) await payOut(repository, saved, 'best');
    return json(200, { card: await cardFor(saved, repository, actor) });
  }

  if (body.action === 'guess_winner') {
    const guess = post.guess;
    if (!guess?.prize || guess.prize.judge !== 'store') return error(400, 'invalid_judging', 'The closest guesses win this one.');
    if (!guess.revealedAt) return error(409, 'not_now', 'Pick the winner once the price is out.');
    if (guess.paidAt) return error(409, 'already_picked', 'The prize has already gone out.');
    const pick = guess.guesses.find((entry) => entry.userId === body.userId);
    if (!pick) return error(400, 'invalid_winner', 'Pick one of the guesses.');
    if (await crewOf(repository, guess.prize.storeId, pick.userId)) return error(400, 'invalid_winner', 'The shop\'s own people cannot win its prize.');
    if (!(await mayWin(repository, guess.prize.storeId, [pick.userId], { phone: false })).size) return error(400, 'invalid_winner', 'They cannot be given this prize. Pick somebody else.');
    const winner = { userId: pick.userId, name: pick.name, amountMinor: pick.amountMinor };
    const saved = await repository.mutatePost(post.channelId, post.id, (current) =>
      (!current.guess?.prize || current.guess.paidAt || current.guess.prize.judge !== 'store' ? null : { ...current, guess: { ...current.guess, winners: [winner], paidAt: nowIso }, ...owing(current, 'guess', nowIso) }));
    if (!saved) return noPost();
    if (saved.guess?.paidAt === nowIso) await payOut(repository, saved, 'guess');
    return json(200, { card: await cardFor(saved, repository, actor) });
  }

  if (body.action === 'sent') {
    const place = Number(body.place);
    if (!post.contest?.winners?.some((winner) => winner.place === place)) return error(400, 'invalid_place', 'No winner in that place.');
    const saved = await repository.mutatePost(post.channelId, post.id, (current) =>
      (!current.contest ? null : { ...current, contest: { ...current.contest, prizeSent: [...new Set([...(current.contest.prizeSent ?? []), place])] } }));
    if (!saved) return noPost();
    return json(200, { card: await cardFor(saved, repository, actor) });
  }

  return error(400, 'invalid_action', 'Shortlist, pick winners, pick the best argument or the winning guess, or mark a prize sent.');
}

/** Posts a shop's Engage screen reads back: the most recent hundred in its channel. */
const GAMES_WINDOW = 100;

/**
 * GET /api/social/shops/{id}/games - everything a shop is running to take part
 * in: polls, debates, guesses and competitions, newest first, settled on the
 * way past so a closed one shows its result. Only for whoever speaks for it.
 */
async function shopGames(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const shopId = request.params.id ?? '';
  const owner = await repository.getUserById(shopId);
  if (!owner?.sellerProfile) return error(404, 'not_found', 'No such store.');
  if (!can(owner, user.id, 'posts')) return notYours();
  const posts = (await repository.listPostsForChannels([shopId], GAMES_WINDOW))
    .filter((post) => post.poll || post.contest || post.guess || post.referral);
  const settled = await settleDebates(posts, repository);
  const actor: Actor = { userId: user.id, storeId: shopId, key: actorKey(user.id, shopId), name: owner.sellerProfile.storefrontName };
  return json(200, { posts: await decorate(settled, repository, actor) });
}

/**
 * GET /api/me/rewards - store credit won and badges earned.
 * The person's own: credit is money, and nobody else's business.
 */
async function myRewards(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const me = await repository.getUserById(user.id);
  return json(200, {
    credits: [...(me?.storeCredits ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    badges: [...(me?.badges ?? [])].sort((a, b) => b.at.localeCompare(a.at)).map((badge) => ({ ...badge, detail: badgeDetail(badge) })),
  });
}

const anon = { authLevel: 'anonymous' } as const;

export const forumMembersRoute = handler(forumMembers);
export const moderateForumRoute = handler(moderateForum);
export const shopFeedRoute = handler(shopFeed);
export const followsRoute = handler(follows);
export const discoverRoute = handler(discover);
export const homeNewRoute = handler(homeNew);
export const enterContestRoute = handler(enterContest);
export const guessPriceRoute = handler(guessPrice);
export const judgeRoute = handler(judge);
export const myRewardsRoute = handler(myRewards);
export const shopGamesRoute = handler(shopGames);
export const joinSpreadRoute = handler(joinSpread);
export const shopSpreadRoute = handler(shopSpread);
export const allSpreadsRoute = handler(allSpreads);
app.http('me-posts', { ...anon, methods: ['GET'], route: 'me/posts', handler: myPostsRoute });
app.http('person-posts', { ...anon, methods: ['GET'], route: 'users/{id}/posts', handler: personPostsRoute });
app.http('social-channels', { ...anon, methods: ['GET'], route: 'social/channels', handler: channelsRoute });
app.http('social-channel', { ...anon, methods: ['GET'], route: 'social/channels/{id}', handler: channelThreadRoute });
app.http('social-post', { ...anon, methods: ['POST'], route: 'social/posts', handler: createPostRoute });
app.http('social-forums', { ...anon, methods: ['GET'], route: 'social/forums', handler: listForumsRoute });
app.http('social-forum-create', { ...anon, methods: ['POST'], route: 'social/forums/new', handler: createForumRoute });

app.http('social-post-read', { ...anon, methods: ['GET'], route: 'social/posts/{channel}/{id}', handler: readPostRoute });
app.http('social-post-react', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/react', handler: reactRoute });
app.http('social-post-reactors', { ...anon, methods: ['GET'], route: 'social/posts/{channel}/{id}/reactions', handler: reactorsRoute });
app.http('social-post-comment', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/comments', handler: addPostCommentRoute });
app.http('social-comment-like', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/comments/{comment}/like', handler: likeCommentRoute });
app.http('social-comment-delete', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/comments/{comment}/delete', handler: deletePostCommentRoute });
app.http('social-post-share', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/share', handler: sharePostRoute });
app.http('social-post-vote', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/vote', handler: voteRoute });
app.http('social-post-delete', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/delete', handler: removePostRoute });
app.http('social-trending', { ...anon, methods: ['GET'], route: 'social/trending', handler: trendingRoute });
app.http('social-following', { ...anon, methods: ['GET'], route: 'social/following', handler: followingRoute });
app.http('social-home-new', { ...anon, methods: ['GET'], route: 'social/home/new', handler: homeNewRoute });
app.http('social-discover', { ...anon, methods: ['GET'], route: 'social/discover', handler: discoverRoute });
app.http('social-shareable', { ...anon, methods: ['GET'], route: 'social/shareable', handler: shareableRoute });
app.http('social-post-pin', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/pin', handler: pinPostRoute });
app.http('social-post-edit', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/edit', handler: editPostRoute });
app.http('social-post-accept', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/accept', handler: acceptAnswerRoute });
app.http('social-forum-join', { ...anon, methods: ['POST'], route: 'social/forums/{id}/join', handler: joinForumRoute });
app.http('social-forum-members', { ...anon, methods: ['GET'], route: 'social/forums/{id}/members', handler: forumMembersRoute });
app.http('social-forum-moderate', { ...anon, methods: ['POST'], route: 'social/forums/{id}/moderate', handler: moderateForumRoute });
app.http('social-shop-feed', { ...anon, methods: ['GET'], route: 'social/shops/{id}/feed', handler: shopFeedRoute });
app.http('user-follows', { ...anon, methods: ['GET'], route: 'users/{id}/follows', handler: followsRoute });
app.http('social-post-enter', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/enter', handler: enterContestRoute });
app.http('social-post-guess', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/guess', handler: guessPriceRoute });
app.http('social-post-judge', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/judge', handler: judgeRoute });
app.http('social-shop-games', { ...anon, methods: ['GET'], route: 'social/shops/{id}/games', handler: shopGamesRoute });
app.http('social-post-spread', { ...anon, methods: ['POST'], route: 'social/posts/{channel}/{id}/spread', handler: joinSpreadRoute });
app.http('social-spreads', { ...anon, methods: ['GET'], route: 'social/spreads', handler: allSpreadsRoute });
app.http('social-shop-spread', { ...anon, methods: ['GET'], route: 'social/shops/{id}/spread', handler: shopSpreadRoute });
app.http('me-rewards', { ...anon, methods: ['GET'], route: 'me/rewards', handler: myRewardsRoute });
app.http('social-search', { ...anon, methods: ['GET'], route: 'social/search', handler: socialSearchRoute });
