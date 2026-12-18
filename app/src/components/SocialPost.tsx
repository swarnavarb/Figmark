import { askText } from './Ask';
import { SkelRows } from './PageSkeletons';
import { ReportButton } from './ReportButton';
import { useNow } from '../clock';
import { RaiseDisputeModal, ReportModal } from './DisputeFlows';
import { useSession } from '../session';
import { memo, useCallback, useMemo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { ApiRequestError, FOLLOW_EVENT, announceFollow, api, type FollowEventDetail, type PostBoost, type PostCard } from '../api';
import {
  BLUR_LABELS, POST_BLURS, REACTIONS, REACTION_META, VIBE_MAX_CHARS,
  type CommentThread, type CommentView, type PostBlur, type ReactionKind, type ReactionSummary,
  type ReactorRow,
} from '@shared/social';
import { CompareSlider } from './CompareSlider';
import { isAnnouncement } from '@shared/posts';
import { conditionWords } from '@shared/enums';
import { boardOfPath } from '@shared/boards';
import { MentionSuggest } from './MentionSuggest';
import { formatMoney, timeAgo } from '../format';
import { ManagerMark } from './ManagerBadge';
import { Avatar, Modal, PersonLink, Thumb, useConfirm } from './ui';
import { Icon } from './Icon';
import { useVoice, VoiceAvatar } from './SocialVoice';
import { PostInFigmark } from './PostInFigmark';
import { figmarkLink, LinkCard } from './LinkCard';
import { OpeningCard } from './Showcase';
import { useToast } from './Feedback';
import { PhotoSales, type PhotoPost, type PhotoPoster } from './PhotoSales';
import { isShareCaption } from '@shared/share-captions';
import { ContestPlay, GuessPlay, PollPlay, TeamChip } from './PostPlay';
import { SpreadPlay, driveShareSpec } from './SpreadKit';
import { linkFor } from './ShareKit';
import { markOpened, useSeen } from '../seen';
import { HASHTAG, MENTION } from '@shared/feed';
import { tagKey, tagSlug } from '@shared/shop-tags';
import { reducedMotion } from '../motion';
import { FlexShelf } from './FlexShelf';

/**
 * One post, and everything people do with it.
 *
 * The feed, a shared link and a notification all land on this, so a reaction
 * given on one is the same reaction everywhere and nothing has two looks.
 */

/** A post counts as hot when this many people have reacted within a day of it going up. */
const HOT_REACTIONS = 15;
const HOT_WINDOW_MS = 24 * 3_600_000;

/** Where a post can be read on its own, for links and the share sheet. */
export function postHref(post: { channelId: string; id: string }): string {
  return `/social/p/${encodeURIComponent(post.channelId)}/${encodeURIComponent(post.id)}`;
}

/**
 * The address a post is passed on by: it opens the post, and a chat app that
 * reads it first is answered with the post's own picture and words.
 */
export function shareHref(post: { channelId: string; id: string }): string {
  return `/s/x/${encodeURIComponent(post.channelId)}/${encodeURIComponent(post.id)}`;
}

/** The count, shortened once it stops fitting: 1.2k rather than 1,204. */
function compact(count: number): string {
  if (count < 1000) return String(count);
  return `${(count / 1000).toFixed(count < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
}

/**
 * The summary after this viewer reacts, before the server says so.
 *
 * Mirrors the server's rule - the reaction you already have takes it back - so
 * the count moves the instant it is tapped and does not jump when the answer
 * lands.
 */
export function withReaction(summary: ReactionSummary, kind: ReactionKind | null): ReactionSummary {
  const next = kind === summary.mine ? null : kind;
  const tally = new Map(summary.counts.map((entry) => [entry.kind, entry.count]));
  if (summary.mine) tally.set(summary.mine, (tally.get(summary.mine) ?? 1) - 1);
  if (next) tally.set(next, (tally.get(next) ?? 0) + 1);
  const counts = [...tally.entries()]
    .filter(([, count]) => count > 0)
    .map(([k, count]) => ({ kind: k, count }))
    .sort((a, b) => b.count - a.count || REACTIONS.indexOf(a.kind) - REACTIONS.indexOf(b.kind));
  return {
    ...summary,
    counts,
    mine: next,
    total: summary.total - (summary.mine ? 1 : 0) + (next ? 1 : 0),
  };
}

/** mm:ss (or h:mm:ss) until a time, ticking each second; null once it has passed. */
function useCountdown(endsAt: string): string | null {
  const end = Date.parse(endsAt);
  const now = useNow(end > Date.now() ? 1000 : null);
  const left = Math.max(0, Math.floor((end - now) / 1000));
  if (left === 0) return null;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const sec = String(left % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * A power sale drop in the channel: the item, the members' price, a live clock,
 * and what happens when it runs out - the price going up, or the item going public.
 */
export function DropCard({ listing, drop }: { listing: NonNullable<PostCard['listing']>; drop: NonNullable<PostCard['post']['drop']> }) {
  const left = useCountdown(drop.endsAt);
  const rises = drop.publicPriceMinor > drop.memberPriceMinor;
  const off = rises ? Math.round((1 - drop.memberPriceMinor / drop.publicPriceMinor) * 100) : 0;
  return (
    <Link to={`/listing/${listing.id}`} className={`dropcard${left ? '' : ' dropcard--over'}`}>
      <span className="dropcard__top">
        <span className="dropcard__tag">⚡ Drop {drop.index}/{drop.total}</span>
        <span className="dropcard__sale">{drop.saleName}</span>
      </span>
      <span className="dropcard__main">
        {listing.photoUrl ? (
          <img className="dropcard__photo" src={listing.photoUrl} alt="" loading="lazy" />
        ) : (
          <Thumb seed={listing.id} label={listing.title} className="dropcard__photo" />
        )}
        <span className="dropcard__body">
          <span className="dropcard__name">{listing.title}</span>
          <span className="dropcard__cond" title={conditionWords(listing.condition)?.meaning}>{conditionWords(listing.condition)?.words} · members only</span>
          <span className="dropcard__prices">
            <b>{formatMoney(drop.memberPriceMinor, listing.currency)}</b>
            {rises && <s>{formatMoney(drop.publicPriceMinor, listing.currency)}</s>}
            {off > 0 && <span className="dropcard__off">−{off}%</span>}
          </span>
        </span>
      </span>
      <span className="dropcard__clock">
        {left ? (
          <>
            <span className="dropcard__timer" aria-label="Time left">⏱ {left}</span>
            <span>{rises ? `then the price goes up to ${formatMoney(drop.publicPriceMinor, listing.currency)}` : 'then it goes public'}</span>
          </>
        ) : (
          <span>Member price ended{rises ? ` · now ${formatMoney(drop.publicPriceMinor, listing.currency)}` : ' · now public'}</span>
        )}
        <span className="dropcard__cta">Buy <Icon name="right" size={12} /></span>
      </span>
    </Link>
  );
}

/** What each badge says when tapped: the name first, then why the post is in front of you. */
const BOOSTS: Record<PostBoost, { icon: 'bolt' | 'rising' | 'trophy'; title: string; line: string }> = {
  trending: { icon: 'bolt', title: 'Trending', line: 'One of the most talked-about posts on Figmark right now.' },
  rising: { icon: 'rising', title: 'Rising', line: 'A new post picking up fast. You are seeing it early.' },
  result: { icon: 'trophy', title: 'Result', line: 'A debate you voted in has closed. Here is how it ended.' },
};

const TIP_MS = 2600;

/**
 * Why the home feed is showing a post: a small icon that, tapped, says so in a
 * bubble right above itself.
 *
 * Above the icon rather than at the foot of the screen, because the question
 * is "what is this mark" and the answer belongs where the eye already is. It
 * goes by itself after a moment, on a second tap, on Escape, or on a tap
 * anywhere else.
 */
function BoostBadge({ kind }: { kind: PostBoost }) {
  const meta = BOOSTS[kind];
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setOpen(false), TIP_MS);
    const away = (event: Event) => {
      if (!wrap.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  return (
    <span className="boost" ref={wrap}>
      <button type="button" className={`boost__icon boost__icon--${kind}`} aria-label={meta.title}
        aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={meta.icon} size={12} /> <span>{meta.title}</span>
      </button>
      {open && (
        <span className={`boost__tip boost__tip--${kind}`} role="status">
          <strong><Icon name={meta.icon} size={13} /> {meta.title}</strong>
          <span>{meta.line}</span>
        </span>
      )}
    </span>
  );
}

/**
 * The item on a sale post, with the way to buy it right there.
 *
 * Buy opens the item carrying which post it came from, so the post is credited
 * with the sale and can say how many it sold. A group pre-order shows how full
 * it is, a short-stock item how many are left - the two things that make
 * somebody act now rather than later.
 */
function SaleItem({ listing, post, nested, tagged }: {
  listing: NonNullable<PostCard['listing']>;
  post: PostCard['post'];
  nested: boolean;
  /** The card above already carries the For sale tag. */
  tagged: boolean;
}) {
  const href = `/listing/${listing.id}?post=${encodeURIComponent(`${post.channelId}:${post.id}`)}`;
  const fill = listing.fill ?? null;
  const pct = fill ? Math.min(100, Math.round((fill.joined / Math.max(1, fill.total)) * 100)) : 0;
  const sold = post.buyCount ?? 0;
  const gone = listing.buyable === false;
  return (
    <div className={`spost__sale${gone ? ' is-gone' : ''}`}>
      <Link to={href} className="spost__item">
        {listing.photoUrl ? (
          <img className="spost__itemphoto" src={listing.photoUrl} alt="" loading="lazy" />
        ) : (
          <Thumb seed={listing.id} label={listing.title} className="spost__itemphoto" />
        )}
        <span className="spost__itembody">
          {/* Where the card already says "For sale", only a state that differs is said again here. */}
          {(gone || fill || !tagged) && <span className="spost__itemtag">{gone ? 'Sold out' : fill ? 'Group pre-order' : 'For sale'}</span>}
          <span className="spost__itemname">{listing.title}</span>
          <span className="spost__itemmeta">
            <span className="spost__price">{formatMoney(listing.priceMinor, listing.currency)}</span>
            <span className="faint" title={conditionWords(listing.condition)?.meaning}>{conditionWords(listing.condition)?.words}</span>
            {!gone && listing.left != null && listing.left > 0 && (
              <span className="spost__left">{listing.left === 1 ? 'Last one' : `${listing.left} left`}</span>
            )}
          </span>
          {fill && (
            <span className="spost__fill" aria-label={`${fill.joined} of ${fill.total} joined`}>
              <span className="spost__fillbar"><i style={{ width: `${pct}%` }} /></span>
              <span className="faint">{fill.joined} of {fill.total} joined</span>
            </span>
          )}
        </span>
        <span className={`spost__itemcta${gone ? '' : ' spost__itemcta--buy'}`}>
          {gone ? 'View' : fill ? 'Join' : 'Buy'} <Icon name="right" size={12} />
        </span>
      </Link>
      {!nested && sold > 0 && (
        <span className="spost__saleline">
          <span><Icon name="tag" size={12} /> {sold} bought from this post</span>
        </span>
      )}
    </div>
  );
}

function reduceMotion(): boolean {
  return reducedMotion();
}

/* ── The post ──────────────────────────────────────────────────────────── */

/**
 * What a card is, said in capitals at its top, so a mixed feed can be read at
 * a glance: a debate to vote on, a flex to look at, a thing to buy, a hunt.
 */
type ContentType = 'sale' | 'debate' | 'flex' | 'iso' | 'thread';

const CONTENT_TYPES: Record<ContentType, string> = {
  sale: 'For sale',
  debate: 'Debate poll',
  flex: 'Collection flex',
  iso: 'Wanted',
  thread: 'Hot debate',
};

function contentTypeOf(card: PostCard, promoted: boolean): ContentType | null {
  const { post, listing } = card;
  if (post.debate && card.social.poll) return 'debate';
  if (post.flex) return 'flex';
  if (promoted) return 'thread';
  if (post.answersWant) return 'iso';
  if (listing || post.kind === 'sale') return 'sale';
  return null;
}

export function ContentBadge({ type }: { type: ContentType }) {
  return <span className={`ctype ctype--${type}`}>{CONTENT_TYPES[type]}</span>;
}

function SocialPostCardView({
  card: initial, openComments = false, onRemoved, onReposted, nested = false, rank, inForum = false, canModerate = false, onPinned,
  promoted = false, inDiscover = false,
}: {
  card: PostCard;
  /**
   * Read in Discover's stream among many strangers: one line saying why it is
   * there (with a quick "not for me"), and Follow only once
   * the reader has taken part in it.
   */
  inDiscover?: boolean;
  /** Shown because its conversation took off (Discover's hot debates), not for the post alone. */
  promoted?: boolean;
  /** Read by the forum's admin or a moderator, who may take it down or pin it. */
  canModerate?: boolean;
  onPinned?: (id: string, pinned: boolean) => void;
  /** Read inside its own forum, where naming the forum again is noise. */
  inForum?: boolean;
  /** Its place on the trending board, when it is on one. */
  rank?: number;
  /** Open with the conversation showing, as a post read on its own page does. */
  openComments?: boolean;
  onRemoved?: (id: string) => void;
  onReposted?: (card: PostCard) => void;
  /** Rendered inside a repost: the post itself, without its own buttons. */
  nested?: boolean;
}) {
  const [card, setCard] = useState(initial);
  const { voice } = useVoice();
  const as = voice.storeId;
  const { pathname } = useLocation();
  const [following, setFollowing] = useState(initial.following);
  const [followBusy, setFollowBusy] = useState(false);
  /** Whoever the Follow beside the name is for, and whether it is followed now. */
  const [followTarget, setFollowTarget] = useState(initial.follow ?? null);
  /** Followed from this card, so it says Following (and can be undone) rather than vanish. */
  const [followedHere, setFollowedHere] = useState(false);
  const [showComments, setShowComments] = useState(openComments);
  const [sharing, setSharing] = useState(false);
  const [menu, setMenu] = useState(false);
  const toast = useToast();
  const [objecting, setObjecting] = useState<'report' | 'dispute' | null>(null);
  const { user } = useSession();
  const [lightbox, setLightbox] = useState<number | null>(null);
  const [burst, setBurst] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();
  const [saved, setSaved] = useState(Boolean(initial.saved));
  /** Put out of sight by this reader, and how - kept as a stub that can be undone. */
  const [away, setAway] = useState<'hidden' | 'less' | 'topic' | 'muted' | null>(null);
  /** Its words being changed by its author, in place. */
  const [editing, setEditing] = useState<{ body: string; blur: PostBlur | null; busy: boolean } | null>(null);
  /** A blurred post this reader chose to see. */
  const [revealed, setRevealed] = useState(false);
  const shell = useRef<HTMLElement>(null);
  useSeen(shell, initial.post, Boolean(user) && !nested);

  useEffect(() => {
    setCard(initial);
    setFollowing(initial.following);
    setSaved(Boolean(initial.saved));
  }, [initial]);

  // Followed somewhere else on screen - the profile's own button, another
  // post by the same person: this card says so too.
  useEffect(() => {
    const heard = (event: Event) => {
      const { key, following: now } = (event as CustomEvent<FollowEventDetail>).detail;
      setFollowTarget((target) => (target && target.key === key && target.following !== now ? { ...target, following: now } : target));
      if (key === initial.post.channelId) setFollowing(now);
    };
    window.addEventListener(FOLLOW_EVENT, heard);
    return () => window.removeEventListener(FOLLOW_EVENT, heard);
  }, [initial.post.channelId]);

  // Read on its own page, with its conversation open, is a post opened.
  useEffect(() => {
    if (openComments && user && !nested) markOpened(initial.post);
  }, [openComments, user, nested, initial.post]);

  const { post, listing, author, social } = card;
  /** The shop's handle, when this viewer may message it about the item on the post. */
  const offerTo = !nested && listing && card.shop && !social.mine && !voice.storeId ? author.handle : null;
  const photos = post.photoUrls?.length ? post.photoUrls : post.photoUrl ? [post.photoUrl] : [];
  // A Figmark link is drawn as its card, unless the post brought its own pictures.
  const linked = !post.vibe && photos.length === 0 ? figmarkLink(post.body) : null;
  const badges = nested ? [] : card.badges ?? [];
  // The lightning already says it louder; two flames for one post is noise.
  const hot = !badges.includes('trending') && social.reactions.total >= HOT_REACTIONS
    && Date.now() - new Date(post.createdAt).getTime() < HOT_WINDOW_MS;

  const react = useCallback(async (kind: ReactionKind | null) => {
    const before = card.social.reactions;
    const optimistic = withReaction(before, kind);
    setCard((current) => ({ ...current, social: { ...current.social, reactions: optimistic } }));
    try {
      const { reactions } = await api.react(post.channelId, post.id, kind ?? before.mine, as);
      setCard((current) => ({ ...current, social: { ...current.social, reactions } }));
    } catch (err) {
      setCard((current) => ({ ...current, social: { ...current.social, reactions: before } }));
      setError(err instanceof ApiRequestError ? err.message : 'Could not react to that.');
    }
  }, [card.social.reactions, post.channelId, post.id, as]);

  // Double-tap a photo to love it, which never takes a love back: the gesture
  // means "more of this", and a second double-tap undoing the first would be a
  // trap.
  const loveFromPhoto = useCallback(() => {
    setBurst((count) => count + 1);
    if (card.social.reactions.mine !== 'love') void react('love');
  }, [card.social.reactions.mine, react]);

  async function remove() {
    setMenu(false);
    const sure = await confirm({
      title: 'Delete this post?', body: 'Its reactions and comments go with it.', action: 'Delete', danger: true,
    });
    if (!sure) return;
    try {
      await api.deletePost(post.channelId, post.id);
      onRemoved?.(post.id);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not delete that.');
    }
  }

  /** Whose post it is, for muting: the shop it spoke as, or the person. */
  const voiceId = card.shop ? post.channelId : post.authorId;

  async function toggleSave() {
    setMenu(false);
    const was = saved;
    setSaved(!was);
    try {
      setSaved((await api.savePost(post.channelId, post.id)).saved);
    } catch (err) {
      setSaved(was);
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    }
  }

  async function saveEdit() {
    if (!editing) return;
    setEditing({ ...editing, busy: true });
    setError(null);
    try {
      const { card: next } = await api.editPost(post.channelId, post.id, { body: editing.body, blur: editing.blur }, as);
      setCard((current) => ({ ...current, post: next.post }));
      setEditing(null);
      toast('Post updated');
    } catch (err) {
      setEditing((current) => (current ? { ...current, busy: false } : current));
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    }
  }

  async function toggleFollow() {
    if (!followTarget) return;
    const was = followTarget;
    setFollowBusy(true);
    setFollowTarget({ ...was, following: !was.following });
    setFollowedHere(true);
    try {
      const now = was.service
        ? (await api.followStore(was.service.kind, was.service.ownerId, !was.following)).following
        : (await api.follow(was.key)).following;
      if (was.service) announceFollow(was.key, now);
      setFollowTarget({ ...was, following: now });
      if (was.key === post.channelId) setFollowing(now);
    } catch (err) {
      setFollowTarget(was);
      setError(err instanceof ApiRequestError ? err.message : 'Could not follow.');
    } finally {
      setFollowBusy(false);
    }
  }

  async function putAway(how: 'hidden' | 'less' | 'topic' | 'muted') {
    setMenu(false);
    setAway(how);
    try {
      if (how === 'muted') await api.muteFeed(voiceId, true);
      else await api.hidePost(post.channelId, post.id, how === 'hidden' ? { notInterested: false } : { notInterested: true, scope: how === 'topic' ? 'topic' : 'author' });
    } catch (err) {
      setAway(null);
      setError(err instanceof ApiRequestError ? err.message : 'Could not do that.');
    }
  }

  async function bringBack() {
    const how = away;
    setAway(null);
    try {
      if (how === 'muted') await api.muteFeed(voiceId, false);
      else await api.hidePost(post.channelId, post.id, { undo: true });
    } catch (err) {
      setAway(how);
      setError(err instanceof ApiRequestError ? err.message : 'Could not undo that.');
    }
  }

  if (away && !nested) {
    return (
      <article className="spost spost--away" aria-live="polite">
        <p className="spost__awayline">
          <Icon name={away === 'muted' ? 'mute' : 'hide'} size={15} />
          <span>
            {away === 'muted' ? <>You will not see <strong>{post.authorName}</strong> in Discover or suggestions.</>
              : away === 'less' ? 'Hidden. You will see fewer posts like this.'
                : away === 'topic' ? 'Hidden. You will see less about this topic.'
                  : 'Post hidden.'}
          </span>
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => void bringBack()}>Undo</button>
        </p>
        {error && <p className="spost__error" role="alert">{error}</p>}
      </article>
    );
  }

  const kindLine = (
    <>
      {/* The item card below already says it is for sale; the pill is for when it has gone. */}
      {post.kind === 'sale' && !listing && (
        <span className="spost__kind spost__kind--sale"><Icon name="tag" size={11} /> For sale</span>
      )}
      {post.contest ? <span className="spost__kind spost__kind--hot">🏆 Competition</span>
        : social.guess ? <span className="spost__kind spost__kind--poll">🎯 Guess the price</span>
          : social.poll && !post.debate && <span className="spost__kind spost__kind--poll"><Icon name="poll" size={11} /> {social.poll.stock ? 'Stock poll' : 'Poll'}</span>}
      {post.delivered && <span className="spost__kind spost__kind--sale"><Icon name="box" size={11} /> Arrived</span>}
      {post.dnaReview && <span className="spost__kind spost__kind--review"><Icon name="star" size={11} /> Review</span>}
      {post.question && (post.question.acceptedId
        ? <span className="spost__kind spost__kind--answered">✅ Answered</span>
        : <span className="spost__kind spost__kind--question">❓ Question</span>)}
      {post.compare && (
        <span className="spost__kind spost__kind--poll">{post.compare.kind === 'unboxing' ? '📦 Unboxing' : '🎨 Before & after'}</span>
      )}
      {post.answersWant && (
        <Link className="spost__kind spost__kind--poll"
          to={`/social?view=wanted&want=${encodeURIComponent(post.answersWant.id)}&buyer=${encodeURIComponent(post.answersWant.buyerId)}`}>
          <Icon name="target" size={11} /> Answers a want
        </Link>
      )}
      {hot && <span className="spost__kind spost__kind--hot">🔥 Hot</span>}
      {post.powerSale || post.drop ? (
        <span className="spost__kind spost__kind--drop">⚡ Exclusive drop <span className="probadge">PRO</span></span>
      ) : post.channel === 'seller' && post.reach === 'channel' && isAnnouncement(post) && (
        <span className="spost__kind"><Icon name="megaphone" size={11} /> Announcement</span>
      )}
    </>
  );

  const type = nested ? null : contentTypeOf(card, promoted);
  // The line saying why Discover shows it carries the post's menu in Discover.
  const whyShown = !nested && Boolean(card.why) && !(card.why!.kind === 'followed' && card.followedActed && !following);
  const menuInWhy = inDiscover && whyShown;
  // Follow sits on the name's own line, not beside the name-and-level block.
  const followButton = !nested && followTarget && followTarget.key !== voice.storeId && (!followTarget.following || followedHere) ? (
    <button type="button" className={`spost__follow${followTarget.following ? ' is-on' : ''}`} disabled={followBusy}
      aria-pressed={followTarget.following}
      title={voice.storeId && !followTarget.service ? 'Shops do not follow - this follows as you' : undefined}
      onClick={() => void toggleFollow()}>
      <Icon name={followTarget.following ? 'check' : 'plus'} size={11} /> {followTarget.following ? 'Following' : 'Follow'}
    </button>
  ) : null;
  const moreMenu = (
    <div className="spost__menuwrap">
      <button type="button" className="iconbtn" aria-label="More" aria-expanded={menu}
        onClick={() => setMenu(!menu)}>
        <Icon name="more" size={18} />
      </button>
      {menu && (
        <div className="spost__menu" role="menu" onMouseLeave={() => setMenu(false)}>
          <button type="button" role="menuitem" onClick={() => { setMenu(false); void copyLink(post).then((copied) => { if (copied) toast('Link copied'); }); }}>
            <Icon name="link" size={15} /> Copy link
          </button>
          {pathname !== postHref(post) && (
            <Link role="menuitem" to={postHref(post)} onClick={() => setMenu(false)}>
              <Icon name="external" size={15} /> Open post
            </Link>
          )}
          {social.mine && !post.contest && !post.guess && !post.wallOf && (
            <button type="button" role="menuitem" onClick={() => {
              setMenu(false);
              setEditing({ body: post.body, blur: post.blur ?? null, busy: false });
            }}>
              <Icon name="compose" size={15} /> Edit post
            </button>
          )}
          {offerTo && listing && (
            <Link role="menuitem" onClick={() => setMenu(false)}
              to={`/messages/${encodeURIComponent(offerTo)}?about=${encodeURIComponent(listing.id)}`}>
              <Icon name="mail" size={15} /> Message {post.authorName} about this
            </Link>
          )}
          {user && (
            <button type="button" role="menuitem" onClick={() => void toggleSave()}>
              <Icon name="bookmark" size={15} /> {saved ? 'Unsave' : 'Save post'}
            </button>
          )}
          {user && !social.mine && (
            <>
              <button type="button" role="menuitem" onClick={() => void putAway('less')}>
                <Icon name="down" size={15} /> Not interested
              </button>
              {topicWords(post).length > 0 && (
                <button type="button" role="menuitem" onClick={() => void putAway('topic')}>
                  <Icon name="down" size={15} /> Less like this
                </button>
              )}
              <button type="button" role="menuitem" onClick={() => void putAway('hidden')}>
                <Icon name="hide" size={15} /> Hide post
              </button>
              {voiceId !== user.id && (
                <button type="button" role="menuitem" onClick={() => void putAway('muted')}>
                  <Icon name="mute" size={15} /> Mute {post.authorName}
                </button>
              )}
            </>
          )}
          {canModerate && (
            <button type="button" role="menuitem" onClick={async () => {
              setMenu(false);
              try {
                const { pinned } = await api.pinPost(post.channelId, post.id);
                onPinned?.(post.id, pinned);
              } catch (err) {
                setError(err instanceof ApiRequestError ? err.message : 'Could not pin that.');
              }
            }}>
              <Icon name="bolt" size={15} /> {post.pinned ? 'Unpin' : 'Pin to the top'}
            </button>
          )}
          {/* Somebody else's post: report it to Figmark, or raise a dispute a community manager hears. */}
          {user && !social.mine && (
            <>
              <button type="button" role="menuitem" onClick={() => { setMenu(false); setObjecting('report'); }}>
                ⚠️ Report now
              </button>
              <button type="button" role="menuitem" onClick={() => { setMenu(false); setObjecting('dispute'); }}>
                ⚖️ Raise a dispute
              </button>
            </>
          )}
          {(social.mine || canModerate) && (
            <button type="button" role="menuitem" className="is-danger" onClick={() => void remove()}>
              <Icon name="trash" size={15} /> {social.mine ? 'Delete post' : 'Remove post (moderator)'}
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <article ref={shell} data-post-id={nested ? undefined : post.id} data-kind={nested ? undefined : (type ?? categoryOf(card))}
      className={`spost spost--${categoryOf(card)}${nested ? ' spost--nested' : ''}${rank ? ' spost--ranked' : ''}`}>
      {dialog}
      {type && !(inDiscover && (card.why || (card.followedActed && !following))) && <ContentBadge type={type} />}
      {!nested && card.followedActed && !following && !(inDiscover && card.why && card.why.kind !== 'followed') && (
        <p className="spost__social">
          <Icon name="users" size={12} />
          <span>{actedLine(card.followedActed)}</span>
        </p>
      )}
      {!nested && card.why && !(card.why.kind === 'followed' && card.followedActed && !following) && (
        <div className={`spost__social spost__why spost__why--${card.why.kind}`}>
          <span aria-hidden="true">{WHY_MARK[card.why.kind] ?? '✦'}</span>
          <span>{card.why.label}</span>
          {menuInWhy && moreMenu}
        </div>
      )}
      {rank !== undefined && <span className="spost__rank" aria-label={`Trending number ${rank}`}>#{rank}</span>}
      <header className="spost__head">
        <Avatar name={post.authorName} size={nested ? 32 : 42} />
        <div className="spost__who">
          <span className="spost__byline">
            <PersonLink party={author} className="spost__name" levelFrom={3} after={followButton}>{post.authorName}</PersonLink>
            {card.forum && !inForum && (
              <>
                <Icon name="right" size={12} className="spost__in" />
                <Link to={`/social/f/${encodeURIComponent(card.forum.id)}`} className="spost__forum">
                  <Icon name="forum" size={12} /> {card.forum.name}
                </Link>
                {card.alsoIn?.map((other) => (
                  <Link key={other.id} to={`/social/f/${encodeURIComponent(other.id)}`} className="spost__forum">
                    {other.name}
                  </Link>
                ))}
              </>
            )}
          </span>
          <span className="spost__meta">
            <Link to={postHref(post)} className="spost__time">{timeAgo(post.createdAt)}</Link>
            {post.editedAt && <span className="spost__edited" title={`Edited ${timeAgo(post.editedAt)}`}>· edited</span>}
            {badges.map((kind) => <BoostBadge key={kind} kind={kind} />)}
            {saved && !nested && <span className="spost__saved" title="Saved"><Icon name="bookmark" size={12} /></span>}
            {/* Only a message said in the room points back at the room. A post
                that went to the feed is a feed post, wherever else it shows. */}
            {card.shop && !nested && post.reach === 'channel' && (
              <>
                <span aria-hidden="true">·</span>
                <Link to={`/social/c/${post.channelId}`} className="spost__time">channel</Link>
              </>
            )}
            {kindLine}
          </span>
        </div>
        {!nested && !menuInWhy && moreMenu}
      </header>
      {objecting === 'report' && (
        <ReportModal targetType={post.channel === 'forum' ? 'forum_post' : 'post'} targetId={post.id} parentId={post.channelId}
          kind="report" onClose={() => setObjecting(null)} />
      )}
      {objecting === 'dispute' && (
        <RaiseDisputeModal onClose={() => setObjecting(null)}
          target={{
            type: post.channel === 'forum' ? 'forum_post' : 'post', id: post.id, parentId: post.channelId,
            againstId: post.authorId, label: `${post.channel === 'forum' ? 'Forum post' : 'Post'} by ${post.authorName}`,
          }} />
      )}

      {editing && (
        <div className="spost__editor">
          <textarea value={editing.body} rows={4} autoFocus aria-label="Edit your post"
            maxLength={post.vibe ? VIBE_MAX_CHARS : 2000}
            onChange={(event) => setEditing({ ...editing, body: event.target.value })} />
          <div className="spost__editrow">
            <label className="spost__blurpick">
              <span>Blur</span>
              <select value={editing.blur ?? ''} onChange={(event) => setEditing({ ...editing, blur: (event.target.value || null) as PostBlur | null })}>
                <option value="">Not blurred</option>
                {POST_BLURS.map((kind) => <option key={kind} value={kind}>{BLUR_LABELS[kind]}</option>)}
              </select>
            </label>
            <span className="spost__editacts">
              <button type="button" className="btn btn--quiet btn--sm" onClick={() => setEditing(null)}>Cancel</button>
              <button type="button" className="btn btn--sm" disabled={editing.busy} onClick={() => void saveEdit()}>
                {editing.busy ? 'Saving…' : 'Save'}
              </button>
            </span>
          </div>
        </div>
      )}

      <div className={`spost__veil${post.blur && !revealed ? ' is-veiled' : ''}`}>
      {post.blur && !revealed && (
        <button type="button" className="spost__unveil" onClick={() => setRevealed(true)}>
          <span className="spost__unveilmark" aria-hidden="true">{post.blur === 'spoiler' ? '🙈' : '⚠️'}</span>
          <strong>{BLUR_LABELS[post.blur]}</strong>
          <span>{post.blur === 'spoiler' ? 'Tap to see the spoiler' : 'Tap to see it'}</span>
        </button>
      )}
      <div className="spost__veiled" aria-hidden={post.blur && !revealed ? true : undefined}>
      {post.dnaReview && <ReviewOf review={post.dnaReview} />}
      {editing ? null : post.vibe ? (
        <div className={`vibe vibe--${post.vibe}`}><p>{post.body}</p></div>
      ) : (
        (linked ? linked.rest : post.body) && <Body text={linked ? linked.rest : post.body} long={!nested && photos.length === 0 && !linked} />
      )}

      {linked && <LinkCard path={linked.path} compact={nested} />}

      {(() => {
        const vote = async (optionId: string) => {
          const { poll } = await api.votePoll(post.channelId, post.id, optionId, as);
          setCard((current) => ({ ...current, social: { ...current.social, poll } }));
        };
        if (post.contest) {
          return (
            <>
              {photos.length > 0 && (
                <Carousel photos={photos} alt={post.contest.title} burst={burst}
                  onOpen={(index) => { if (user) markOpened(post); setLightbox(index); }} />
              )}
              <ContestPlay card={card} disabled={nested || !user} vote={vote} onCard={setCard} />
            </>
          );
        }
        // A versus poll draws its own two photos; the post's photos are for everything else.
        const versus = social.poll && (social.poll.style === 'versus' || (post.debate && !social.poll.style));
        return (
          <>
            {post.compare && photos.length >= 2 ? (
              <CompareSlider photos={photos} compare={post.compare} alt={post.body || `Photos by ${post.authorName}`}
                onOpen={(index) => { if (user) markOpened(post); setLightbox(index); }} />
            ) : photos.length > 0 && !versus && (post.flex ? (
              <FlexShelf photos={photos} hotspots={post.flex.hotspots} alt={post.body || `Collection of ${post.authorName}`}
                onOpen={(index) => { if (user) markOpened(post); setLightbox(index); }} />
            ) : (
              <Carousel photos={photos} alt={isShareCaption(post.body) ? `A Figmark achievement card: ${post.body}` : post.body || `Photo by ${post.authorName}`} burst={burst}
                onOpen={(index) => { if (user) markOpened(post); setLightbox(index); }} onDoubleTap={nested ? undefined : loveFromPhoto} />
            ))}
            {/* Whether what is in the photo can be bought here, without opening it. */}
            {/* Not on a guess: matching shops would give the answer away. */}
            {photos.length > 0 && !versus && !nested && !social.guess && (
              <PhotoSales url={photos[0]} about={post.body} by={post.authorId} tone="inline" listingId={post.listingId ?? undefined}
                poster={{ name: post.authorName, handle: author.handle, link: postHref(post) }} post={{ channelId: post.channelId, id: post.id }} />
            )}
            {social.poll && <PollPlay card={card} photos={photos} disabled={nested || !user} vote={vote} />}
            {social.guess && <GuessPlay card={card} disabled={nested || !user} onCard={setCard} />}
            {social.referral && <SpreadPlay card={card} disabled={nested} onCard={setCard} />}
            {post.creditDays ? (
              <p className="pcredit-life">⏳ Store credit won here lasts {post.creditDays % 365 === 0 ? `${post.creditDays / 365} year` : `${post.creditDays} days`}, then whatever is unspent lapses.</p>
            ) : null}
          </>
        );
      })()}

      {post.opening && (
        <OpeningCard sellerId={post.opening.sellerId} saleId={post.opening.saleId}
          startsAt={post.opening.startsAt} saleName={post.opening.saleName} itemCount={post.opening.itemCount} />
      )}
      {listing && post.drop && <DropCard listing={listing} drop={post.drop} />}

      {listing && !post.drop && (
        <SaleItem listing={listing} post={post} nested={nested} tagged={type === 'sale'} />
      )}

      {post.repostOf && (
        card.original
          ? <div className="spost__quoted"><SocialPostCard card={card.original} nested /></div>
          : <p className="spost__gone">The original post has been taken down.</p>
      )}
      </div>
      </div>

      {!nested && (
        <>
          <Tally card={card} onComments={() => setShowComments(true)} />

          <div className="spost__actions">
            <ReactButton mine={social.reactions.mine} onReact={(kind) => void react(kind)} />
            <button type="button" className={`spost__action${showComments ? ' is-on' : ''}`}
              onClick={() => {
                if (!showComments && user) markOpened(post);
                setShowComments(!showComments);
              }} aria-expanded={showComments}>
              <Icon name="message" size={18} /> <span>Comment</span>
            </button>
            <button type="button" className="spost__action" onClick={() => setSharing(true)}>
              <Icon name="share" size={18} /> <span>Share</span>
            </button>
          </div>

          {error && <p className="spost__error" role="alert" onClick={() => setError(null)}>{error}</p>}

          {!showComments && social.preview.length > 0 && (
            <button type="button" className="spost__preview" onClick={() => setShowComments(true)}>
              {social.preview.map((comment) => (
                <span key={comment.id} className="spost__previewline">
                  <strong>{comment.authorName}<ManagerMark handle={comment.author?.handle} size={12} /></strong> {comment.body}
                </span>
              ))}
              {social.commentCount > social.preview.length && (
                <span className="faint">View all {social.commentCount} {social.commentCount === 1 ? 'comment' : 'comments'}</span>
              )}
            </button>
          )}

          {showComments && (
            <Comments card={card}
              onCount={(commentCount, preview) =>
                setCard((current) => ({ ...current, social: { ...current.social, commentCount, preview } }))}
              onPost={(next) => setCard((current) => ({ ...current, post: { ...current.post, question: next.question } }))} />
          )}
        </>
      )}

      {sharing && (
        <PostShareSheet card={card} onClose={() => setSharing(false)}
          onShared={(shareCount, repost) => {
            setCard((current) => ({ ...current, social: { ...current.social, shareCount } }));
            if (repost) onReposted?.(repost);
          }} />
      )}

      {lightbox !== null && (
        <Lightbox photos={photos} start={lightbox} about={post.body} by={post.authorId} listingId={post.listingId ?? undefined}
          poster={{ name: post.authorName, handle: author.handle, link: postHref(post) }} post={{ channelId: post.channelId, id: post.id }}
          onClose={() => setLightbox(null)} />
      )}
    </article>
  );
}

/** "Sana reacted", "Sana and Ravi reacted", "Sana, Ravi and 3 others you follow joined in". */
/** The small mark in front of a Discover reason, so the kind of reason reads before the words. */
const WHY_MARK: Record<string, string> = {
  ending: '⏳', scarce: '💎', followed: '👥', forum: '💬', prize: '🏆', popular: '⭐',
  contested: '⚔️', 'taking-off': '🔥', filling: '📦', bought: '🛒', lively: '🗨️', shared: '🔁',
  live: '🗳️', fresh: '✨', explore: '🧭', new: '🚀',
};

/** What a post is about, for "less like this": its #words and the labels on a shelf's pieces. */
function topicWords(post: PostCard['post']): string[] {
  return [
    ...[...post.body.matchAll(HASHTAG)].map((match) => match[2]!),
    ...(post.flex?.hotspots ?? []).map((spot) => spot.label),
  ];
}

function actedLine(acted: NonNullable<PostCard['followedActed']>): string {
  const [first, second] = acted.names;
  if (acted.count === 1) return `${first} took part`;
  if (acted.count === 2 && second) return `${first} and ${second} took part`;
  return `${first}${second ? `, ${second}` : ''} and ${acted.count - (second ? 2 : 1)} others you follow took part`;
}

/**
 * What kind of post this is, for its colours.
 *
 * Each kind gets its own pair of hues, so a feed reads at a glance - the
 * item, the poll, the photo dump - before a word of it is. The first match
 * wins, in the order a reader would name it: an item for sale is a sale post
 * even if it has photos too.
 */
function categoryOf(card: PostCard): 'item' | 'poll' | 'photo' | 'vibe' | 'repost' | 'text' {
  const { post, listing, social } = card;
  if (listing || post.kind === 'sale') return 'item';
  if (social.poll) return 'poll';
  if ((post.photoUrls?.length ?? 0) > 0 || post.photoUrl) return 'photo';
  if (post.vibe) return 'vibe';
  if (post.repostOf) return 'repost';
  return 'text';
}

/** Long text folds after a few lines, so one essay does not push the feed off the screen. */
function Body({ text, long }: { text: string; long: boolean }) {
  const [open, setOpen] = useState(false);
  const folds = text.length > 280 || text.split('\n').length > 6;
  // A short line with nothing else to look at reads better a size up.
  const big = long && text.length < 90 && !text.includes('\n');
  return (
    <div className={`spost__body${big ? ' spost__body--big' : ''}${folds && !open ? ' is-folded' : ''}`}>
      <p><Linked text={text} /></p>
      {folds && !open && (
        <button type="button" className="spost__more" onClick={() => setOpen(true)}>See more</button>
      )}
    </div>
  );
}

/**
 * The @names and #topics in some words, made into links: a handle opens whoever
 * holds it, a topic opens its page. Everything else is left as written.
 */
function Tagged({ text }: { text: string }) {
  const marks = [
    ...[...text.matchAll(MENTION)].map((match) => ({ at: match.index! + match[1]!.length, raw: `@${match[2]!}`, kind: 'mention' as const })),
    ...[...text.matchAll(HASHTAG)].map((match) => ({ at: match.index! + match[1]!.length, raw: `#${match[2]!}`, kind: 'topic' as const })),
  ].sort((a, b) => a.at - b.at);
  if (marks.length === 0) return <>{text}</>;
  const out: ReactNode[] = [];
  let from = 0;
  for (const mark of marks) {
    if (mark.at < from) continue;
    // A handle never ends on a dot or an underscore; that is the sentence's.
    const raw = mark.kind === 'mention' ? mark.raw.replace(/[._]+$/, '') : mark.raw;
    out.push(text.slice(from, mark.at));
    const to = mark.kind === 'mention'
      ? `/${encodeURIComponent(raw.slice(1).toLowerCase())}`
      : `/tags/${encodeURIComponent(tagSlug(tagKey(raw.slice(1).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' '))))}`;
    out.push(
      <Link key={`${mark.at}`} className={`spost__${mark.kind}`} to={to} onClick={(event) => event.stopPropagation()}>{raw}</Link>,
    );
    from = mark.at + raw.length;
  }
  out.push(text.slice(from));
  return <>{out}</>;
}

/**
 * Links in a post's words, made pressable. One into Figmark opens in place;
 * anything else opens in a new tab, and is never vouched for. @names and
 * #topics in between are links too.
 */
export function Linked({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"']+)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (index % 2 === 0) return <Tagged key={index} text={part} />;
        // A sentence's full stop or closing bracket is not part of the address.
        const url = part.replace(/[.,!?;:)\]]+$/, '');
        const tail = part.slice(url.length);
        let inside: string | null = null;
        try {
          const parsed = new URL(url);
          if (parsed.origin === window.location.origin) inside = `${parsed.pathname}${parsed.search}${parsed.hash}`;
        } catch {
          return part;
        }
        // A board reads as an invitation to it, not as its address.
        const board = inside ? boardOfPath(inside) : null;
        const shown = board ? `${board.glyph} Join the ${board.label} board →` : url.replace(/^https?:\/\//, '').replace(/[?#].*$/, '');
        return (
          <span key={index}>
            {inside
              ? <Link className={`spost__link${board ? ' spost__link--join' : ''}`} to={inside} onClick={(event) => event.stopPropagation()}>{shown}</Link>
              : <a className="spost__link" href={url} target="_blank" rel="noopener noreferrer nofollow ugc" onClick={(event) => event.stopPropagation()}>{shown}</a>}
            {tail}
          </span>
        );
      })}
    </>
  );
}

export async function copyLink(post: { channelId: string; id: string }): Promise<boolean> {
  const url = `${window.location.origin}${shareHref(post)}`;
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    // No clipboard here (an old browser, or permission refused): the link in
    // a field, selected, to copy by hand.
    await askText({ title: 'Copy this link', label: 'Link', initial: url, action: 'Done' });
    return false;
  }
}

/* ── Photos ────────────────────────────────────────────────────────────── */

/**
 * The photos on a post, one at a time.
 *
 * Native scroll snapping does the swiping, so it has the phone's own momentum
 * and nothing here has to reimplement a gesture. Arrows appear for a pointer,
 * dots and a counter for everyone.
 */
function Carousel({ photos, alt, burst, onOpen, onDoubleTap }: {
  photos: string[];
  alt: string;
  burst: number;
  onOpen: (index: number) => void;
  onDoubleTap?: () => void;
}) {
  const track = useRef<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);
  const lastTap = useRef(0);
  const single = useRef<number | null>(null);

  const go = (to: number) => {
    const node = track.current;
    if (!node) return;
    const next = Math.max(0, Math.min(photos.length - 1, to));
    node.scrollTo({ left: next * node.clientWidth, behavior: reduceMotion() ? 'auto' : 'smooth' });
  };

  // One tap opens the photo, two love the post. The single tap waits out the
  // double-tap window so the second tap is not also an open.
  const tap = (at: number) => {
    const now = Date.now();
    if (onDoubleTap && now - lastTap.current < 280) {
      if (single.current) window.clearTimeout(single.current);
      single.current = null;
      lastTap.current = 0;
      onDoubleTap();
      return;
    }
    lastTap.current = now;
    single.current = window.setTimeout(() => {
      single.current = null;
      onOpen(at);
    }, onDoubleTap ? 280 : 0);
  };

  useEffect(() => () => {
    if (single.current) window.clearTimeout(single.current);
  }, []);

  return (
    <div className={`carousel${photos.length === 1 ? ' carousel--single' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') go(index + 1);
        if (event.key === 'ArrowLeft') go(index - 1);
      }}>
      <div className="carousel__track" ref={track} tabIndex={0}
        aria-roledescription="carousel" aria-label={`${photos.length} photo${photos.length === 1 ? '' : 's'}`}
        onScroll={(event) => {
          const node = event.currentTarget;
          setIndex(Math.round(node.scrollLeft / Math.max(1, node.clientWidth)));
        }}>
        {photos.map((url, at) => (
          <button key={`${url}-${at}`} type="button" className="carousel__slide"
            aria-label={`Photo ${at + 1} of ${photos.length}`} onClick={() => tap(at)}>
            <img src={url} alt={at === 0 ? alt : ''} loading="lazy" draggable={false} />
          </button>
        ))}
      </div>

      {burst > 0 && <span key={burst} className="carousel__heart" aria-hidden="true">❤️</span>}

      {photos.length > 1 && (
        <>
          <span className="carousel__count">{index + 1}/{photos.length}</span>
          {index > 0 && (
            <button type="button" className="carousel__arrow carousel__arrow--prev" aria-label="Previous photo"
              onClick={() => go(index - 1)}>
              <Icon name="left" size={18} />
            </button>
          )}
          {index < photos.length - 1 && (
            <button type="button" className="carousel__arrow carousel__arrow--next" aria-label="Next photo"
              onClick={() => go(index + 1)}>
              <Icon name="right" size={18} />
            </button>
          )}
          <div className="carousel__dots" aria-hidden="true">
            {photos.map((url, at) => (
              <span key={`${url}-dot-${at}`} className={`carousel__dot${at === index ? ' is-on' : ''}`} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** A photo filling the screen, with the rest a swipe or an arrow key away. */
export function Lightbox({ photos, start, onClose, title, caption, about, by, poster, post, origin, royal, listingId, plain = false }: {
  /** Just the photo: no where-to-buy or Product DNA under it - a parcel on its way is not for sale. */
  plain?: boolean;
  /** The post the photos are in, for staff on each photo's Product DNA page. */
  post?: PhotoPost | null;
  photos: string[];
  /** The listing these photos are of: one thing sold sends Product DNA straight to its product. */
  listingId?: string;
  start: number;
  onClose: () => void;
  /** Where the tapped photo sat, so the viewer grows out of it and shrinks back into it. */
  origin?: DOMRect | null;
  /** The listing's dress: a blurred wash of the photo behind it and gold chrome. */
  royal?: boolean;
  /** A heading over the photo - a collection card's name. */
  title?: string;
  /** One line under the heading - when it joined the collection. */
  caption?: string;
  /** The words shown with the photos - a post's text - searched with them for where to buy. Defaults to the title. */
  about?: string;
  /** Who posted the photos, so their own listings rank first among probable matches. */
  by?: string;
  /** Who posted them, to ask about a photo with nothing of theirs tagged on it. */
  poster?: PhotoPoster | null;
}) {
  const [index, setIndex] = useState(start);
  const touch = useRef<number | null>(null);
  const img = useRef<HTMLImageElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const closing = useRef(false);
  const still = reducedMotion();

  /** The transform that puts the full-size photo exactly over the thumbnail it came from. */
  const fromOrigin = () => {
    const box = img.current?.getBoundingClientRect();
    if (!origin || !box || !box.width) return null;
    const dx = origin.left + origin.width / 2 - (box.left + box.width / 2);
    const dy = origin.top + origin.height / 2 - (box.top + box.height / 2);
    return `translate(${dx}px, ${dy}px) scale(${origin.width / box.width})`;
  };

  // Grows out of the photo that was tapped. Only the first photo does it: once
  // they have swiped on, the thumbnail on the page is no longer the one shown.
  useEffect(() => {
    const el = img.current;
    if (!el || still || !origin) return;
    const run = () => {
      const from = fromOrigin();
      if (from) el.animate([{ transform: from, borderRadius: '12px' }, { transform: 'none', borderRadius: '4px' }],
        { duration: 460, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
    };
    if (el.complete) run(); else el.addEventListener('load', run, { once: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const from = index === start ? fromOrigin() : null;
    if (still || !img.current) { onClose(); return; }
    shell.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
    img.current.animate(from
      ? [{ transform: 'none' }, { transform: from }]
      : [{ transform: 'none', opacity: 1 }, { transform: 'scale(0.92)', opacity: 0 }],
    { duration: 320, easing: 'cubic-bezier(0.32, 0.72, 0, 1)', fill: 'forwards' }).finished.then(onClose, onClose);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, start, onClose, still]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowRight') setIndex((at) => Math.min(photos.length - 1, at + 1));
      if (event.key === 'ArrowLeft') setIndex((at) => Math.max(0, at - 1));
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [close, photos.length]);

  return createPortal(
    <div ref={shell} className={`lightbox${royal ? ' lightbox--royal' : ''}`} role="dialog" aria-modal="true" aria-label="Photo"
      onClick={(event) => event.target === event.currentTarget && close()}
      onTouchStart={(event) => { touch.current = event.touches[0]?.clientX ?? null; }}
      onTouchEnd={(event) => {
        const from = touch.current;
        const to = event.changedTouches[0]?.clientX;
        touch.current = null;
        if (from === null || to === undefined || Math.abs(to - from) < 40) return;
        setIndex((at) => Math.max(0, Math.min(photos.length - 1, at + (to < from ? 1 : -1))));
      }}>
      {royal && <img loading="lazy" decoding="async" className="lightbox__wash" src={photos[index]} alt="" aria-hidden="true" />}
      <button type="button" className="lightbox__close" aria-label="Close" onClick={close}>
        <Icon name="close" size={20} />
      </button>
      {(title || caption) && (
        <div className="lightbox__head">
          {title && <b className="lightbox__title">{title}</b>}
          {caption && <span className="lightbox__caption">{caption}</span>}
        </div>
      )}
      <img loading="lazy" decoding="async" ref={img} key={index} className="lightbox__img" src={photos[index]} alt={`Photo ${index + 1} of ${photos.length}`} />
      {/* Following a link out of it leaves the photo behind, without the shrink back into the page. */}
      {!plain && <PhotoSales url={photos[index]} about={about ?? title} by={by} poster={poster} post={post} onLeave={onClose} listingId={listingId} />}
      {photos.length > 1 && (
        <>
          <span className="lightbox__count">{index + 1} / {photos.length}</span>
          {index > 0 && (
            <button type="button" className="lightbox__nav lightbox__nav--prev" aria-label="Previous photo"
              onClick={() => setIndex(index - 1)}>
              <Icon name="left" size={22} />
            </button>
          )}
          {index < photos.length - 1 && (
            <button type="button" className="lightbox__nav lightbox__nav--next" aria-label="Next photo"
              onClick={() => setIndex(index + 1)}>
              <Icon name="right" size={22} />
            </button>
          )}
        </>
      )}
    </div>,
    document.body,
  );
}

/* ── Reactions ─────────────────────────────────────────────────────────── */

/**
 * The react button: a tap loves, a hold (or a hover) offers the rest.
 *
 * The one-tap path stays the fast one because most reactions are a heart. The
 * picker is there for everything else, and the arrow key opens it for anyone
 * not holding a mouse or a phone.
 */
function ReactButton({ mine, onReact }: { mine: ReactionKind | null; onReact: (kind: ReactionKind | null) => void }) {
  const [picking, setPicking] = useState(false);
  const [pop, setPop] = useState(0);
  const hold = useRef<number | null>(null);
  const held = useRef(false);
  const hoverOpen = useRef<number | null>(null);
  const hoverClose = useRef<number | null>(null);

  const clear = (timer: { current: number | null }) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(() => () => {
    clear(hold);
    clear(hoverOpen);
    clear(hoverClose);
  }, []);

  const choose = (kind: ReactionKind) => {
    setPicking(false);
    setPop((count) => count + 1);
    onReact(kind);
  };

  return (
    <div className="react"
      onMouseEnter={() => {
        clear(hoverClose);
        hoverOpen.current = window.setTimeout(() => setPicking(true), 450);
      }}
      onMouseLeave={() => {
        clear(hoverOpen);
        hoverClose.current = window.setTimeout(() => setPicking(false), 300);
      }}>
      {picking && (
        <div className="react__picker" role="menu" aria-label="Pick a reaction">
          {REACTIONS.map((kind, index) => (
            <button key={kind} type="button" role="menuitem"
              className={`react__option${mine === kind ? ' is-on' : ''}`}
              style={{ animationDelay: `${index * 28}ms` }}
              aria-label={REACTION_META[kind].label}
              title={REACTION_META[kind].label}
              onClick={() => choose(kind)}>
              <span>{REACTION_META[kind].emoji}</span>
            </button>
          ))}
        </div>
      )}
      <button type="button"
        className={`spost__action react__button${mine ? ` is-on react__button--${mine}` : ''}`}
        aria-haspopup="menu" aria-expanded={picking}
        aria-label={mine ? `You reacted ${REACTION_META[mine].label}. Tap to take it back` : 'React'}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
          if (event.pointerType === 'mouse') return;
          held.current = false;
          hold.current = window.setTimeout(() => {
            held.current = true;
            setPicking(true);
            navigator.vibrate?.(12);
          }, 380);
        }}
        onPointerUp={() => clear(hold)}
        onPointerLeave={() => clear(hold)}
        onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setPicking(true);
          }
          if (event.key === 'Escape') setPicking(false);
        }}
        onClick={() => {
          // The hold already opened the picker; letting go is not also a tap.
          if (held.current) {
            held.current = false;
            return;
          }
          clear(hoverOpen);
          setPicking(false);
          setPop((count) => count + 1);
          onReact(mine ? null : 'love');
        }}>
        <span key={pop} className={`react__glyph${pop > 0 ? ' is-popping' : ''}`}>
          {mine ? REACTION_META[mine].emoji : <Icon name="heart" size={18} />}
        </span>
        <span>{mine ? REACTION_META[mine].label : 'React'}</span>
      </button>
    </div>
  );
}

/** The line above the buttons: who reacted, how much talk, how many shares. */
function Tally({ card, onComments }: { card: PostCard; onComments: () => void }) {
  const [who, setWho] = useState(false);
  const { reactions, commentCount, shareCount } = card.social;
  if (reactions.total === 0 && commentCount === 0 && shareCount === 0) {
    return <p className="spost__nudge">Be the first to react ✨</p>;
  }

  // "You, Meera and 23 others", in whatever combination is true.
  const others = reactions.total - (reactions.mine ? 1 : 0);
  const named = reactions.names.slice(0, reactions.mine ? 1 : 2);
  const rest = Math.max(0, others - named.length);
  const parts = [...(reactions.mine ? ['You'] : []), ...named];
  const label = rest > 0
    ? `${parts.join(', ')}${parts.length ? ' and ' : ''}${compact(rest)}${parts.length ? (rest === 1 ? ' other' : ' others') : ''}`
    : parts.join(' and ');

  return (
    <div className="spost__tally">
      {reactions.total > 0 ? (
        <button type="button" className="spost__reacted" onClick={() => setWho(true)}
          aria-label={`${reactions.total} ${reactions.total === 1 ? 'reaction' : 'reactions'}. See who reacted`}>
          <span className="spost__stack">
            {reactions.counts.slice(0, 3).map((entry) => (
              <span key={entry.kind} className="spost__stackitem">{REACTION_META[entry.kind].emoji}</span>
            ))}
          </span>
          <span className="spost__reactedlabel">{label || `${compact(reactions.total)} ${reactions.total === 1 ? 'reaction' : 'reactions'}`}</span>
        </button>
      ) : <span />}
      <span className="spost__counts">
        {commentCount > 0 && (
          <button type="button" className="spost__countlink" onClick={onComments}>
            {compact(commentCount)} comment{commentCount === 1 ? '' : 's'}
          </button>
        )}
        {shareCount > 0 && <span>{compact(shareCount)} share{shareCount === 1 ? '' : 's'}</span>}
      </span>
      {who && <Reactors card={card} onClose={() => setWho(false)} />}
    </div>
  );
}

/** Everyone who reacted, filterable by reaction. */
function Reactors({ card, onClose }: { card: PostCard; onClose: () => void }) {
  const [rows, setRows] = useState<ReactorRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [only, setOnly] = useState<ReactionKind | 'all'>('all');

  useEffect(() => {
    let live = true;
    api.reactors(card.post.channelId, card.post.id)
      .then((result) => live && setRows(result.reactors))
      .catch((err: unknown) => live && setError(err instanceof ApiRequestError ? err.message : 'Could not load who reacted.'));
    return () => {
      live = false;
    };
  }, [card.post.channelId, card.post.id]);

  const kinds = REACTIONS.filter((kind) => rows?.some((row) => row.kind === kind));
  const shown = (rows ?? []).filter((row) => only === 'all' || row.kind === only);

  return (
    <Modal title="Reactions" onClose={onClose}>
      <div className="reactors__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={only === 'all'}
          className={`reactors__tab${only === 'all' ? ' is-on' : ''}`} onClick={() => setOnly('all')}>
          All <span>{rows?.length ?? card.social.reactions.total}</span>
        </button>
        {kinds.map((kind) => (
          <button key={kind} type="button" role="tab" aria-selected={only === kind}
            className={`reactors__tab${only === kind ? ' is-on' : ''}`} onClick={() => setOnly(kind)}>
            {REACTION_META[kind].emoji} <span>{rows?.filter((row) => row.kind === kind).length}</span>
          </button>
        ))}
      </div>
      {error && <p className="notice notice--error">{error}</p>}
      {!rows && !error && <SkelRows n={4} />}
      <ul className="reactors__list">
        {shown.map((row, index) => (
          <li key={`${row.party.handle ?? row.party.name}-${index}`} className="reactors__row">
            <span className="reactors__avatar">
              <Avatar name={row.party.name} size={38} />
              <span className="reactors__badge">{REACTION_META[row.kind].emoji}</span>
            </span>
            <span className="reactors__name">
              <PersonLink party={row.party} />
              <span className="faint">{timeAgo(row.at)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/* ── Comments ──────────────────────────────────────────────────────────── */

function Comments({ card, onCount, onPost }: {
  card: PostCard;
  onCount: (count: number, preview: CommentView[]) => void;
  /** The post as it now stands, when something in the thread changed it: an answer marked. */
  onPost?: (post: PostCard['post']) => void;
}) {
  const [threads, setThreads] = useState<CommentThread[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<CommentView | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const { channelId, id } = card.post;
  const { user, promptAuth } = useSession();
  const { voice } = useVoice();
  const as = voice.storeId;
  // Who is already here - the post's author, then whoever replied, latest
  // first - so a bare "@" offers them before anyone has to know a handle.
  const inConversation = useMemo(() => {
    const rows: { id: string; name: string; handle: string; shop: boolean }[] = [];
    const add = (party: { name: string; handle: string | null } | null | undefined) => {
      if (party?.handle && !rows.some((row) => row.handle === party.handle)) {
        rows.push({ id: `in:${party.handle}`, name: party.name, handle: party.handle, shop: false });
      }
    };
    add(card.author);
    if (replyTo) add(replyTo.author);
    for (const thread of [...(threads ?? [])].reverse()) {
      for (const reply of [...thread.replies].reverse()) add(reply.author);
      add(thread.author);
    }
    return rows;
  }, [card.author, threads, replyTo]);

  useEffect(() => {
    let live = true;
    api.socialPost(channelId, id, as)
      .then((detail) => live && setThreads(detail.comments))
      .catch((err: unknown) => live && setError(err instanceof ApiRequestError ? err.message : 'Could not load the comments.'));
    return () => {
      live = false;
    };
  }, [channelId, id, as]);

  const apply = (detail: { card: PostCard; comments: CommentThread[] }) => {
    setThreads(detail.comments);
    onCount(detail.card.social.commentCount, detail.card.social.preview);
    onPost?.(detail.card.post);
  };

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    try {
      const detail = await api.commentOnPost(channelId, id, body, replyTo?.id ?? null, as);
      apply(detail);
      setFresh(detail.comment);
      setText('');
      setReplyTo(null);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not post that comment.');
    } finally {
      setBusy(false);
    }
  }

  const startReply = (comment: CommentView) => {
    setReplyTo(comment);
    window.setTimeout(() => input.current?.focus(), 0);
  };

  return (
    <section className="cmts" aria-label="Comments">
      {error && <p className="notice notice--error">{error}</p>}
      {!threads && !error && <SkelRows n={2} />}
      {threads && threads.length === 0 && (
        <p className="cmts__empty">No comments yet. Start the conversation 💬</p>
      )}
      {threads?.map((thread) => (
        <Thread key={thread.id} thread={thread} fresh={fresh} card={card}
          onReply={startReply} onChanged={apply} />
      ))}

      <div className="cmts__write">
        {replyTo && (
          <div className="cmts__replying">
            <span>Replying to <strong>{replyTo.authorName}</strong></span>
            <button type="button" className="iconbtn iconbtn--sm" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>
              <Icon name="close" size={13} />
            </button>
          </div>
        )}
        {!user ? (
          // A guest reads the conversation; joining it needs an account.
          <button type="button" className="btn btn--quiet btn--sm" onClick={() => promptAuth('Sign in to comment.')}>
            Sign in to comment
          </button>
        ) : (
        <div className="cmts__row">
          <span className="cmts__as" title={`Commenting as ${voice.name}`}>
            <VoiceAvatar voice={voice} size={32} />
          </span>
          <textarea ref={input} className="cmts__input" rows={1} value={text} maxLength={1000}
            placeholder={replyTo
              ? `Reply to ${replyTo.authorName.split(' ')[0]} as ${voice.name}…`
              : `Comment as ${voice.name}…`}
            onChange={(event) => {
              setText(event.target.value);
              event.target.style.height = 'auto';
              event.target.style.height = `${Math.min(event.target.scrollHeight, 140)}px`;
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
              if (event.key === 'Escape') setReplyTo(null);
            }} />
          <button type="button" className="cmts__send" aria-label="Send comment"
            disabled={busy || !text.trim()} onClick={() => void send()}>
            <Icon name="send" size={17} />
          </button>
        </div>
        )}
        {user && <MentionSuggest field={input} value={text} onChange={setText} nearby={inConversation} />}
      </div>
    </section>
  );
}

/** A comment and its replies, folded once there are more than a couple. */
function Thread({ thread, fresh, card, onReply, onChanged }: {
  thread: CommentThread;
  fresh: string | null;
  card: PostCard;
  onReply: (comment: CommentView) => void;
  onChanged: (detail: { card: PostCard; comments: CommentThread[] }) => void;
}) {
  const [open, setOpen] = useState(thread.replies.length <= 2);
  useEffect(() => {
    if (fresh && thread.replies.some((reply) => reply.id === fresh)) setOpen(true);
  }, [fresh, thread.replies]);

  return (
    <div className="cmts__thread">
      <Comment comment={thread} fresh={fresh === thread.id} card={card} onReply={onReply} onChanged={onChanged} />
      {thread.replies.length > 0 && (
        <div className="cmts__replies">
          {open ? (
            thread.replies.map((reply) => (
              <Comment key={reply.id} comment={reply} fresh={fresh === reply.id} card={card}
                onReply={onReply} onChanged={onChanged} small />
            ))
          ) : (
            <button type="button" className="cmts__more" onClick={() => setOpen(true)}>
              <span className="cmts__line" aria-hidden="true" />
              View {thread.replies.length} {thread.replies.length === 1 ? 'reply' : 'replies'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Comment({ comment, fresh, card, onReply, onChanged, small = false }: {
  comment: CommentView;
  fresh: boolean;
  card: PostCard;
  onReply: (comment: CommentView) => void;
  onChanged: (detail: { card: PostCard; comments: CommentThread[] }) => void;
  small?: boolean;
}) {
  const [liked, setLiked] = useState(comment.likedByMe);
  const [likes, setLikes] = useState(comment.likeCount);
  const { channelId, id } = card.post;
  const { voice } = useVoice();

  useEffect(() => {
    setLiked(comment.likedByMe);
    setLikes(comment.likeCount);
  }, [comment.likedByMe, comment.likeCount]);

  const { confirm, dialog } = useConfirm();
  const debate = card.post.debate;
  const best = debate?.best?.commentId === comment.id;
  // A shop that put up a prize and kept the judging picks the best argument, once the debate has closed.
  const canPick = !small && Boolean(card.social.host) && debate?.prize?.judge === 'store' && !debate.best
    && Boolean(card.social.poll?.closed) && !comment.mine;
  const [picking, setPicking] = useState(false);
  // On a question, whoever asked marks the answer: a top-level comment, not their own.
  const question = card.post.question;
  const canAccept = !small && Boolean(question) && card.social.mine && !comment.mine;

  async function accept() {
    setPicking(true);
    try {
      onChanged(await api.acceptAnswer(channelId, id, comment.accepted ? null : comment.id, voice.storeId));
    } finally {
      setPicking(false);
    }
  }

  async function pickBest() {
    setPicking(true);
    try {
      await api.judge(channelId, id, { action: 'best', commentId: comment.id });
      const detail = await api.socialPost(channelId, id, voice.storeId);
      onChanged(detail);
    } catch {
      setPicking(false);
    }
  }

  async function like() {
    setLiked(!liked);
    setLikes(likes + (liked ? -1 : 1));
    try {
      const result = await api.likePostComment(channelId, id, comment.id, voice.storeId);
      setLiked(result.liked);
      setLikes(result.likeCount);
    } catch {
      setLiked(liked);
      setLikes(likes);
    }
  }

  async function remove() {
    if (!(await confirm({ title: 'Delete this comment?', body: 'Replies to it go with it.', action: 'Delete', danger: true }))) return;
    try {
      onChanged(await api.deletePostComment(channelId, id, comment.id, voice.storeId));
    } catch {
      /* It stays; the list is still the truth. */
    }
  }

  return (
    <div className={`cmt${small ? ' cmt--small' : ''}${fresh ? ' is-fresh' : ''}${best ? ' is-best' : ''}${comment.accepted ? ' is-answer' : ''}`}>
      {dialog}
      <Avatar name={comment.authorName} size={small ? 26 : 32} />
      <div className="cmt__main">
        <div className="cmt__bubble">
          <PersonLink party={comment.author} className="cmt__name" levelFrom={3}>{comment.authorName}</PersonLink>
          {debate && comment.side && <TeamChip poll={card.social.poll} side={comment.side} />}
          {best && <span className="teamchip teamchip--best">🎤 Best argument</span>}
          {comment.accepted && <span className="teamchip teamchip--answer">✅ Best answer</span>}
          <p className="cmt__body">
            {comment.replyToName && <span className="cmt__to">@{comment.replyToName} </span>}
            <Tagged text={comment.body} />
          </p>
        </div>
        <div className="cmt__meta">
          <span>{timeAgo(comment.createdAt)}</span>
          <button type="button" className={liked ? 'is-on' : ''} onClick={() => void like()}>
            {liked ? 'Liked' : 'Like'}
          </button>
          <button type="button" onClick={() => onReply(comment)}>Reply</button>
          {canPick && <button type="button" disabled={picking} onClick={() => void pickBest()}>🎤 Pick as best</button>}
          {canAccept && (
            <button type="button" disabled={picking} onClick={() => void accept()}>
              {comment.accepted ? 'Unmark answer' : '✅ Mark as answer'}
            </button>
          )}
          {/* Delete lives in the ⋮ menu where there is one; without it, here.
              Your own validated (or awaiting-validation) words get no menu. */}
          {comment.canDelete && !(comment.moderation && !(comment.mine && (comment.moderation.validated || comment.moderation.reportedByMe)))
            && <button type="button" onClick={() => void remove()}>Delete</button>}
          {likes > 0 && <span className="cmt__likes">❤️ {likes}</span>}
          {/* Only in the full thread, where the comment carries its moderation state. */}
          {comment.moderation && (
            <ReportButton targetType="post_comment" targetId={comment.id} parentId={`${channelId}:${id}`}
              mine={Boolean(comment.mine)} moderation={comment.moderation}
              onDelete={comment.canDelete ? () => void remove() : undefined} />
          )}
        </div>
      </div>
    </div>
  );
}

/* ── Sharing ───────────────────────────────────────────────────────────── */

function PostShareSheet({ card, onClose, onShared }: {
  card: PostCard;
  onClose: () => void;
  onShared: (shareCount: number, repost: PostCard | null) => void;
}) {
  const [thought, setThought] = useState('');
  const { voice } = useVoice();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elsewhere, setElsewhere] = useState(false);
  const [reposted, setReposted] = useState(false);
  const toast = useToast();
  // Share the original when this is a repost: that is what the link should open.
  const target = card.original?.post ?? card.post;
  // A freight or art store has no wall to repost onto: it shares the link.
  const canRepost = (target.reach ?? 'feed') === 'feed' && !voice.storeId?.includes(':');
  const canNative = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const { user } = useSession();
  // A Spread the word goes out of the app on the sharer's own link, so whoever
  // signs up through it counts for them.
  const owner = card.original ?? card;
  const drive = owner.social.referral && owner.social.referral.phase !== 'ended' ? owner.social.referral : null;

  /** This person's link to the drive, taking part first when they have not yet. */
  async function driveUrl(): Promise<string> {
    if (!drive) return `${window.location.origin}${shareHref(target)}`;
    if (user && !owner.social.host && !drive.mine?.in) {
      await api.joinSpread(target.channelId, target.id).catch(() => undefined);
    }
    return linkFor(driveShareSpec(drive, target.channelId, target.id, target.body).link, user?.id ?? null);
  }

  async function count(mode: 'repost' | 'link', body?: string) {
    const result = await api.sharePost(target.channelId, target.id, mode, body, voice.storeId);
    onShared(result.shareCount, result.repost);
    return result;
  }

  async function repost() {
    // One share per tap: a second tap while it is going, or after it went, does nothing.
    if (busy || reposted) return;
    setBusy(true);
    setError(null);
    try {
      await count('repost', thought.trim());
      setReposted(true);
      setThought('');
      // Shared is the end of it: say so and close, rather than leave the box
      // full with the button live again.
      toast(voice.storeId ? `Shared as ${voice.name} 🎉` : 'Shared to your feed 🎉', 'ok');
      onClose();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not share that.');
    } finally {
      setBusy(false);
    }
  }

  async function link(native: boolean) {
    setError(null);
    try {
      const url = await driveUrl();
      if (native) {
        await navigator.share({ title: `${target.authorName} on Figmark`, text: target.body.slice(0, 120), url });
      } else if (drive) {
        await navigator.clipboard.writeText(url)
          .catch(() => askText({ title: 'Copy your link', label: 'Link', initial: url, action: 'Done' }));
      } else {
        await copyLink(target);
      }
      await count('link').catch(() => undefined);
      setDone(native ? 'Shared ✨' : 'Link copied 📋');
    } catch {
      /* Closing the phone's share sheet is not an error worth showing. */
    }
  }

  return (
    <Modal title="Share post" onClose={onClose}>
      <div className="sharesheet">
        {drive && (
          <p className="sharesheet__drive">
            📣 <b>Your link counts.</b> Copy it or send it anywhere: you earn {formatMoney(drive.rewardMinor, 'INR')} store credit at {drive.storeName} for every new buyer who joins through it before the timer runs out.
          </p>
        )}
        {canRepost && (
          <div className="sharesheet__repost">
            <textarea rows={2} value={thought} maxLength={2000}
              placeholder="Say something about this (optional)…"
              onChange={(event) => setThought(event.target.value)} />
            <button type="button" className="btn btn--block" disabled={busy || reposted} onClick={() => void repost()}>
              <Icon name="repost" size={16} /> {busy ? 'Sharing…' : voice.storeId ? `Share to ${voice.name}` : 'Share to my feed'}
            </button>
          </div>
        )}
        <div className="sharesheet__row">
          <button type="button" className="sharesheet__tile" onClick={() => void link(false)}>
            <span className="sharesheet__glyph sharesheet__glyph--link"><Icon name="link" size={20} /></span>
            Copy link
          </button>
          {canNative && (
            <button type="button" className="sharesheet__tile" onClick={() => void link(true)}>
              <span className="sharesheet__glyph sharesheet__glyph--out"><Icon name="share" size={20} /></span>
              More apps
            </button>
          )}
          <Link to={`/social?view=messages`} className="sharesheet__tile" onClick={onClose}>
            <span className="sharesheet__glyph sharesheet__glyph--dm"><Icon name="mail" size={20} /></span>
            Message
          </Link>
          <button type="button" className={`sharesheet__tile${elsewhere ? ' is-on' : ''}`} aria-expanded={elsewhere}
            onClick={() => setElsewhere((open) => !open)}>
            <span className="sharesheet__glyph sharesheet__glyph--room"><Icon name="repost" size={20} /></span>
            Forum or channel
          </button>
        </div>
        {elsewhere && (
          <PostInFigmark feed={false}
            text={`${thought.trim() ? `${thought.trim()}\n` : ''}${window.location.origin}${shareHref(target)}`}
            onPosted={() => void count('link').catch(() => undefined)} />
        )}
        {done && <p className="sharesheet__done" role="status">{done}</p>}
        {error && <p className="notice notice--error">{error}</p>}
      </div>
    </Modal>
  );
}

export { Confetti } from './Confetti';

/**
 * A post in a stream. Kept from drawing again when nothing it was given
 * changed: a long stream re-renders whenever the page around it does (a
 * "new posts" note, a lens count), and every post redrawing for that is most
 * of what made scrolling Discover heavy.
 */
export const SocialPostCard = memo(SocialPostCardView);

/**
 * The product a review post is about: its picture, its name and the stars,
 * opening its Product DNA, where the other reviews are.
 */
function ReviewOf({ review }: { review: NonNullable<PostCard['post']['dnaReview']> }) {
  return (
    <Link to={`/dna/${encodeURIComponent(review.dnaId)}#review-${encodeURIComponent(review.reviewId)}`} className="spost__review"
      aria-label={`Review of ${review.name}: ${review.rating} out of 5 stars. Open its Product DNA`}>
      <span className="spost__reviewpic">{review.cover ? <img src={review.cover} alt="" loading="lazy" decoding="async" /> : <Icon name="dna" size={18} />}</span>
      <span className="spost__reviewtext">
        <small>Reviewed</small>
        <b>{review.name}</b>
        <span className="spost__reviewstars" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= review.rating ? 'is-on' : ''}>★</span>)}
        </span>
      </span>
      <Icon name="right" size={14} />
    </Link>
  );
}
