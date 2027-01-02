import { foldText } from '@shared/fold';
import { ProBadge } from './ProBadge';
import { useToast } from './Feedback';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { ApiRequestError, api, messageOf, type ChannelRow, type ChannelThread, type PostCard } from '../api';
import { REACTIONS, REACTION_META, type ReactionKind } from '@shared/social';
import { isAnnouncement } from '@shared/posts';
import { formatDayHeading, formatMoney, timeAgo } from '../format';
import { addOlder, changePost, pinnedIn, readAgain } from '../room-pages';
import { Spinner } from './Spinner';
import { useSession } from '../session';
import { ErrorNote, Avatar, EmptyState, ErrorNotice, PersonLink, Thumb, useConfirm } from './ui';
import { Icon } from './Icon';
import { shrink } from './PhotoManager';
import { Lightbox } from './Lightbox';
import { DropCard, Linked, copyLink, postHref, withReaction } from './SocialPost';
import { PhotoSales } from './PhotoSales';
import { figmarkLink, LinkCard } from './LinkCard';
import { PersonVoice, useVoice } from './SocialVoice';
import { RoomBar, useScrolledPast } from './SocialChrome';
import { useLongPress } from './useLongPress';
import { useGoBack } from './ScrollManager';
import { onChannelChanged } from '../live';
import { OpeningCard } from './Showcase';

/**
 * Channels: one room per shop, where the shop announces and its customers
 * talk back.
 *
 * The list answers "where is something new", so it leads with unread counts
 * and a way into rooms you are not in yet. The room reads like a group chat -
 * days, runs of messages, replies that quote - because that is the shape
 * everybody already knows how to read, with the shop's announcements and pins
 * standing out of it.
 */

/* What you have seen: see channelSeen.ts, kept apart so the header can read it without this screen. */
export { forumHasNews, markSeen, seenMap, unreadOf } from './channelSeen';
import { seenMap, markSeen, unreadOf } from './channelSeen';
import { useDraftUploads } from '../draft-uploads';
import '../styles/Channels.css';

/* ── The list ──────────────────────────────────────────────────────────── */

export function ChannelList() {
  const [rows, setRows] = useState<ChannelRow[] | null>(null);
  const [discover, setDiscover] = useState<ChannelRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [seen] = useState(seenMap);

  const load = useCallback(async () => {
    try {
      const result = await api.channels();
      setRows(result.channels);
      setDiscover(result.discover ?? []);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your channels.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <ErrorNotice message={error} />;
  if (!rows) return <ListSkeleton />;

  const needle = foldText(query.trim());
  const match = (row: ChannelRow) => !needle || foldText(row.name).includes(needle)
    || foldText(row.lastPost ?? '').includes(needle);
  const mine = rows.filter((row) => row.mine && match(row));
  const following = rows.filter((row) => !row.mine && match(row));
  const strangers = discover.filter(match);
  /** Channels with something unread: the same number as the tab's badge. */
  const withNews = following.filter((row) => unreadOf(row, seen) > 0).length;

  return (
    <div className="chlist">
      <label className="chlist__search">
        <Icon name="search" size={16} />
        <input value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="Search channels and messages" aria-label="Search channels" />
      </label>

      {mine.length > 0 && (
        <section className="chsection">
          <h2 className="chsection__title">Your channels</h2>
          <div className="chmine-list">
            {mine.map((row) => (
              <Link key={row.sellerId} to={row.href ?? `/social/c/${row.sellerId}`} className="chmine">
                <Avatar name={row.name} size={44} />
                <span className="chmine__body">
                  <strong className="chmine__name">
                    {row.name}
                    {row.service && <span className="chmine__tag">{row.service === 'forwarder' ? 'Freight' : 'Studio'}</span>}
                  </strong>
                  <span className="chmine__stats">
                    {row.service ? 'Company channel' : `${row.followerCount ?? 0} ${row.followerCount === 1 ? 'follower' : 'followers'}`}
                    {row.lastPostAt && <> · last post {timeAgo(row.lastPostAt)}</>}
                  </span>
                </span>
                <span className="chmine__cta"><Icon name="megaphone" size={14} /> Post</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="chsection">
        <h2 className="chsection__title">
          Following
          {withNews > 0 && <span className="chsection__count">{withNews} with news</span>}
        </h2>
        {following.length === 0 ? (
          <p className="chsection__empty">
            {needle ? 'No channel matches that.' : 'Follow a shop and its room shows up here.'}
          </p>
        ) : (
          <div className="chrows">
            {following.map((row) => <ChannelRowView key={row.sellerId} row={row} unread={unreadOf(row, seen)} />)}
          </div>
        )}
      </section>

      {strangers.length > 0 && (
        <section className="chsection">
          <h2 className="chsection__title"><Icon name="bolt" size={14} /> Discover channels</h2>
          <div className="chdiscover">
            {strangers.map((row) => <DiscoverCard key={row.sellerId} row={row} onFollowed={load} />)}
          </div>
        </section>
      )}
    </div>
  );
}

function ChannelRowView({ row, unread }: { row: ChannelRow; unread: number }) {
  return (
    <Link to={row.href ?? `/social/c/${row.sellerId}`} className={`chrow${unread > 0 ? ' is-unread' : ''}`}>
      <span className={`chrow__ring${unread > 0 ? ' is-lit' : ''}`}>
        {row.photoUrl ? <img loading="lazy" decoding="async" className="chrow__photo" src={row.photoUrl} alt="" /> : <Avatar name={row.name} size={48} />}
      </span>
      <span className="chrow__body">
        <span className="chrow__top">
          <span className="chrow__name">
            {row.name}
            {row.pro && <ProBadge />}
            {row.service && <span className="chrow__tier">{row.service === 'forwarder' ? 'FREIGHT' : 'ARTIST'}</span>}
            {row.pinned && <Icon name="star" size={11} />}
          </span>
          <span className="chrow__time">{row.lastPostAt ? timeAgo(row.lastPostAt) : ''}</span>
        </span>
        <span className="chrow__bottom">
          <span className="chrow__last">
            {row.lastPostKind === 'sale' && <Icon name="tag" size={12} />}
            {row.lastPostBy && row.lastPostBy !== row.name && <strong>{row.lastPostBy.split(' ')[0]}: </strong>}
            {row.lastPost ?? 'No messages yet'}
          </span>
          {unread > 0 && <span className="chrow__badge">{unread > 9 ? '9+' : unread}</span>}
        </span>
      </span>
    </Link>
  );
}

function DiscoverCard({ row, onFollowed }: { row: ChannelRow; onFollowed: () => void }) {
  const { voice } = useVoice();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <div className="chcard">
      <Link to={`/social/c/${row.sellerId}`} className="chcard__open">
        <Avatar name={row.name} size={46} />
        <strong className="chcard__name">{row.name}{row.pro && <ProBadge />}</strong>
        <span className="chcard__bio">{row.bio || row.lastPost || 'A shop on Figmark'}</span>
        <span className="chcard__stats">{row.followerCount ?? 0} {row.followerCount === 1 ? 'follower' : 'followers'}</span>
      </Link>
      {/* People follow; a shop does not. */}
      {!voice.storeId && <button type="button" className="followbtn chcard__follow" disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api.follow(row.sellerId);
            onFollowed();
          } catch (err) {
            toast(messageOf(err, `Could not follow ${row.name}. Try again.`), 'error');
          } finally {
            setBusy(false);
          }
        }}>
        <Icon name="plus" size={12} /> Follow
      </button>}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="chlist" aria-hidden="true">
      {[0, 1, 2, 3].map((key) => (
        <div key={key} className="chrow">
          <span className="skel" style={{ width: 48, height: 48, borderRadius: '50%' }} />
          <span className="chrow__body">
            <span className="skel" style={{ width: '45%', height: 12 }} />
            <span className="skel" style={{ width: '80%', height: 11 }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/* ── The room ──────────────────────────────────────────────────────────── */

type Show = 'announcements' | 'everything' | 'media';

/** Every this many refreshes is a whole one, for what the room's stamp does not cover (an item's stock). */
const FULL_EVERY = 10;
/** Messages this close together from the same voice read as one run. */
const RUN_GAP_MS = 5 * 60_000;

export function ChannelRoom() {
  const { id } = useParams<{ id: string }>();
  // Forums moved to a room of their own; old links still land there.
  if (id?.startsWith('frm_')) return <Navigate to={`/social/f/${id}`} replace />;
  // Always as yourself. A shop has one room, its own, and runs it from there
  // whichever voice you picked; in anybody else's it would be a customer, and
  // shops are not customers here. The server refuses it as well.
  return (
    <PersonVoice>
      <Room />
    </PersonVoice>
  );
}

function photosOf(card: PostCard): string[] {
  return card.post.photoUrls?.length ? card.post.photoUrls : card.post.photoUrl ? [card.post.photoUrl] : [];
}

function dayLabel(iso: string): string {
  const day = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(day, today)) return 'Today';
  if (same(day, yesterday)) return 'Yesterday';
  return formatDayHeading(day);
}

function Room() {
  const { id } = useParams<{ id: string }>();
  const { user } = useSession();
  const { voice } = useVoice();
  const [data, setData] = useState<ChannelThread | null>(null);
  const [error, setError] = useState<string | null>(null);
  // No such channel, rather than one that would not load.
  const [missing, setMissing] = useState(false);
  const [show, setShow] = useState<Show>('everything');
  const [replyTo, setReplyTo] = useState<PostCard | null>(null);
  const [fresh, setFresh] = useState(0);
  const [pinAt, setPinAt] = useState(0);
  const [lightbox, setLightbox] = useState<{ photos: string[]; start: number; about?: string; by?: string } | null>(null);
  const [following, setFollowing] = useState(false);
  // Said through the app's one toast, like every other confirmation.
  const toast = useToast();
  const setNotice = useCallback((text: string | null) => { if (text) toast(text, 'info'); }, [toast]);
  const known = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);
  // What the room was when last read, for a refresh to be told "unchanged" against.
  const stamp = useRef<string | null>(null);
  const back = useGoBack('/social?view=channels');
  // At the top the views keep their names and the pin its own line; once the
  // hero has gone they fold into one row under the bar.
  const folded = useScrolledPast(150);

  const nearBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 220;
  // The very bottom of the page, not the last message: the bar you write from
  // sits there, and stopping at the message would leave it under the bar.
  const toBottom = (smooth = true) => window.scrollTo({
    top: document.documentElement.scrollHeight,
    behavior: smooth ? 'smooth' : 'auto',
  });

  const load = useCallback(async (quiet = false, since: string | null = null) => {
    if (!id) return;
    try {
      const reply = since ? await api.channelSince(id, voice.storeId, since) : await api.channelThread(id, voice.storeId, quiet);
      if ('unchanged' in reply) {
        markSeen(id);
        return;
      }
      const next = reply;
      stamp.current = next.stamp ?? null;
      const arrived = next.posts.filter((card) => !known.current.has(card.post.id));
      const wasNear = nearBottom();
      // A light refresh leaves the item list out; keep the one already here.
      setData((current) => readAgain(current, quiet && current ? { ...next, shareable: current.shareable } : next));
      setFollowing(Boolean(next.channel.following));
      next.posts.forEach((card) => known.current.add(card.post.id));
      if (quiet && arrived.length > 0 && !wasNear) setFresh((count) => count + arrived.length);
      if (quiet && arrived.length > 0 && wasNear) window.setTimeout(() => toBottom(), 50);
      markSeen(id);
    } catch (err) {
      if (quiet) return;
      setMissing(err instanceof ApiRequestError && err.status === 404);
      setError(err instanceof ApiRequestError ? err.message : 'Could not load this channel.');
    }
  }, [id, voice.storeId]);

  /* The page before the first message here, kept in place on screen. `held`
     is the room as it stands, for walking back several pages in one go. */
  const [loadingOlder, setLoadingOlder] = useState(false);
  const hold = useRef<{ height: number; top: number } | null>(null);
  const loadOlder = async (held: ChannelThread, still = true): Promise<ChannelThread | null> => {
    if (!id || !held.older) return null;
    setLoadingOlder(true);
    try {
      const page = await api.channelOlder(id, voice.storeId, held.older);
      page.posts.forEach((card) => known.current.add(card.post.id));
      if (still) hold.current = { height: document.documentElement.scrollHeight, top: window.scrollY };
      setData((current) => current && addOlder(current, id, page));
      return addOlder(held, id, page);
    } catch (err) {
      toast(messageOf(err, 'Could not load earlier messages. Try again.'), 'error');
      return null;
    } finally {
      setLoadingOlder(false);
    }
  };

  useEffect(() => {
    known.current = new Set();
    firstLoad.current = true;
    setData(null);
    setError(null);
    void load();
  }, [load]);

  // A room is live while you are looking at it, and quiet while you are not
  // (live.ts keeps the time); most refreshes hear "unchanged" in a line.
  useEffect(() => {
    if (!id) return undefined;
    let ticks = 0;
    return onChannelChanged(`/social/c/${encodeURIComponent(id)}`, async () => {
      ticks += 1;
      await load(true, ticks % FULL_EVERY === 0 ? null : stamp.current);
    });
  }, [id, load]);

  // Open at the newest message, as every chat does.
  useLayoutEffect(() => {
    if (data && firstLoad.current) {
      firstLoad.current = false;
      toBottom(false);
    }
    // Hold the reader where they were as earlier messages go in above, rather than jumping to the top.
    if (hold.current) {
      const { height, top } = hold.current;
      hold.current = null;
      window.scrollTo({ top: top + document.documentElement.scrollHeight - height, behavior: 'instant' });
    }
  }, [data]);

  useEffect(() => {
    const onScroll = () => {
      if (nearBottom()) setFresh(0);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isForum = data?.channel.kind === 'forum';
  const ordered = useMemo(() => [...(data?.posts ?? [])].reverse(), [data]);
  // Oldest first, as the room reads, and with the pins from further back than is loaded.
  const pinned = useMemo(() => pinnedIn(data).reverse(), [data]);
  const media = ordered.filter((card) => photosOf(card).length > 0);
  const photoCount = media.reduce((sum, card) => sum + photosOf(card).length, 0);
  const shown = show === 'media'
    ? media
    : show === 'announcements' && !isForum
      ? ordered.filter((card) => isAnnouncement(card.post))
      : ordered;

  if (error) {
    return (
      <div className="social">
        <RoomBar onBack={back} avatar={<Avatar name="?" size={34} />} title="Channel" />
        <main className="page social">
          {missing ? (
            <EmptyState icon={<Icon name="forum" size={26} />} title="There is no channel here"
              actions={<Link className="btn btn--sm" to="/social?view=channels">See all channels</Link>}>
              The link may be mistyped, or the shop has closed.
            </EmptyState>
          ) : <ErrorNotice message={error} />}
        </main>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="social">
        <RoomBar onBack={back} avatar={<span className="skel" style={{ width: 34, height: 34, borderRadius: '50%' }} />}
          title={<span className="skel" style={{ width: 120, height: 12 }} />} />
        <main className="page social chroom">
          <div className="chhero chhero--loading" aria-hidden="true" />
        </main>
      </div>
    );
  }

  const { channel } = data;
  const follow = async () => {
    try {
      const { following: now } = await api.follow(channel.id);
      setFollowing(now);
      if (now !== following) void load();
    } catch (err) {
      toast(messageOf(err, `Could not ${following ? 'unfollow' : 'follow'}. Try again.`), 'error');
    }
  };
  const canPin = channel.mine && !isForum;

  const patch = (postId: string, change: (card: PostCard) => PostCard | null) =>
    setData((current) => current && changePost(current, postId, change));

  const jump = (postId: string) => {
    const node = document.getElementById(`msg-${postId}`);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.classList.remove('is-flash');
    void node.offsetWidth;
    node.classList.add('is-flash');
  };

  // Group into days, and mark where a run of messages from one voice starts.
  const blocks: ReactNode[] = [];
  let lastDay = '';
  shown.forEach((card, index) => {
    const day = dayLabel(card.post.createdAt);
    if (day !== lastDay) {
      blocks.push(<div key={`day-${card.post.id}`} className="chday"><span>{day}</span></div>);
      lastDay = day;
    }
    const before = shown[index - 1];
    const startsRun = !before || before.post.authorName !== card.post.authorName
      || dayLabel(before.post.createdAt) !== day
      || new Date(card.post.createdAt).getTime() - new Date(before.post.createdAt).getTime() > RUN_GAP_MS
      || isAnnouncement(before.post) !== isAnnouncement(card.post);
    blocks.push(
      <Message key={card.post.id} card={card} startsRun={startsRun}
        mine={card.post.authorId === user?.id} isForum={Boolean(isForum)} canPin={canPin}
        onReply={() => setReplyTo(card)} onJump={jump}
        onOpenPhoto={(start) => setLightbox({ photos: photosOf(card), start, about: card.post.body, by: card.post.authorId })}
        onChange={(change) => patch(card.post.id, change)}
        onNotice={setNotice} />,
    );
  });

  const current = pinned[pinAt % Math.max(1, pinned.length)];

  /** To a pinned message, loading back to it first when it is from before what is here. */
  const goToPin = async (postId: string) => {
    for (let held: ChannelThread | null = data; held && !held.posts.some((card) => card.post.id === postId);) {
      held = await loadOlder(held, false);
    }
    window.setTimeout(() => jump(postId), 0);
  };
  const earlier = data.older ? (
    <button type="button" className="chmore" disabled={loadingOlder} onClick={() => void loadOlder(data)}>
      {loadingOlder && <Spinner size={14} label="Loading" />} Load earlier messages
    </button>
  ) : null;

  return (
    <div className="social">
      <RoomBar onBack={back} reveal
        avatar={channel.photoUrl ? <img loading="lazy" decoding="async" className="roombar__photo" src={channel.photoUrl} alt="" /> : <Avatar name={channel.name} size={34} />}
        title={<>{channel.name}{channel.pro && <ProBadge />}</>}
        sub={<>{channel.followerCount ?? 0} {channel.followerCount === 1 ? 'follower' : 'followers'}{channel.handle && <> · @{channel.handle}</>}</>}
        action={channel.handle && (
          <Link to={`/${channel.handle}`} className="roombar__btn"><Icon name="tag" size={13} /> Shop</Link>
        )} />
    <main className="page social chroom">
      <header className="chhero">
        <button type="button" className="chhero__back" aria-label="Back" onClick={back}>
          <Icon name="back" size={18} />
        </button>
        <div className="chhero__row">
          {channel.photoUrl ? <img loading="lazy" decoding="async" className="chhero__photo" src={channel.photoUrl} alt="" /> : <Avatar name={channel.name} size={64} />}
          <div className="chhero__text">
            <h1 className="chhero__name">{channel.name}</h1>
            {channel.pro && <ProBadge size="md" />}
            <p className="chhero__meta">
              {channel.postCount ?? 0} {channel.postCount === 1 ? 'message' : 'messages'} · {channel.followerCount ?? 0} {channel.followerCount === 1 ? 'follower' : 'followers'}
              {channel.handle && <> · @{channel.handle}</>}
            </p>
          </div>
        </div>
        {channel.description && <p className="chhero__bio">{channel.description}</p>}
        <div className="chhero__actions">
          {channel.mine ? (
            <span className="chhero__you"><Icon name="megaphone" size={14} /> You run this channel</span>
          ) : (
            <button type="button" className={`chhero__follow${following ? ' is-on' : ''}`} onClick={() => void follow()}>
              {following ? <><Icon name="check" size={14} /> Following</> : <><Icon name="plus" size={14} /> Follow</>}
            </button>
          )}
          {channel.handle && (
            <Link to={`/${channel.handle}`} className="chhero__shop"><Icon name="tag" size={14} /> Shop</Link>
          )}
        </div>
      </header>

      {data.locked ? (
        <div className="chgate">
          <span className="chgate__lock" aria-hidden="true"><Icon name="lock" size={22} /></span>
          <strong>Follow to step inside</strong>
          <span className="faint">
            {channel.name}'s channel is for its followers - {channel.postCount ?? 0} messages, announcements and
            drops are waiting. Following the shop opens it.
          </span>
          <button type="button" className="chhero__follow" onClick={() => void follow()}>
            <Icon name="plus" size={14} /> Follow {channel.name}
          </button>
        </div>
      ) : (
      <>
      {/* One locked row: the pinned message gets the room, the three views
          shrink to icons beside it. Without a pin they keep their names. */}
      <div className={`chstrip${current && folded ? ' chstrip--pin' : ''}${folded ? '' : ' chstrip--open'}`}>
        <div className="chtabs" role="tablist">
          {([
            ...(isForum ? [] : [['announcements', 'Announcements', 'megaphone'] as const]),
            ['everything', 'Everything', 'message'] as const,
            ['media', `Media${photoCount ? ` · ${photoCount}` : ''}`, 'image'] as const,
          ]).map(([key, label, icon]) => (
            <button key={key} type="button" role="tab" aria-selected={show === key} aria-label={label} title={label}
              className={`chtabs__tab${show === key ? ' is-on' : ''}`} onClick={() => setShow(key)}>
              <Icon name={icon} size={15} />{!(current && folded) && <span>{label}</span>}
            </button>
          ))}
        </div>
        {current && (
          <button type="button" className="chpin" disabled={loadingOlder} onClick={() => {
            if (show !== 'everything' && !(show === 'announcements' && isAnnouncement(current.post))) setShow('everything');
            void goToPin(current.post.id);
            setPinAt((at) => at + 1);
          }}>
            <span className="chpin__bar" aria-hidden="true">
              {pinned.map((card, at) => (
                <span key={card.post.id} className={at === pinAt % pinned.length ? 'is-on' : ''} />
              ))}
            </span>
            <span className="chpin__body">
              <span className="chpin__label"><Icon name="star" size={11} /> Pinned{pinned.length > 1 && ` · ${(pinAt % pinned.length) + 1}/${pinned.length}`}</span>
              <span className="chpin__text">{current.post.body || 'Photo'}</span>
            </span>
          </button>
        )}
      </div>

      {show === 'media' ? (
        media.length === 0 ? (
          <>
            {earlier}
            <EmptyState title="No photos yet">Photos shared in this room collect here.</EmptyState>
          </>
        ) : (
          <>
          {earlier}
          <div className="chmedia">
            {media.flatMap((card) => photosOf(card).map((url, at) => (
              <button key={`${card.post.id}-${at}`} type="button" className="chmedia__tile"
                onClick={() => setLightbox({ photos: photosOf(card), start: at, about: card.post.body, by: card.post.authorId })}>
                <img src={url} alt={card.post.body || `Photo from ${card.post.authorName}`} loading="lazy" />
              </button>
            )))}
          </div>
          </>
        )
      ) : (
        <div className="chthread">
          {earlier}
          {shown.length === 0 ? (
            <EmptyState title={channel.mine ? 'Say the first thing' : 'Nothing here yet'}>
              {channel.mine
                ? 'Tell the people who follow you what is happening - a lot closing, customs cleared, a delay.'
                : show === 'announcements'
                  ? 'Nothing announced yet. Try Everything.'
                  : 'Nobody has said anything here yet. Ask something.'}
            </EmptyState>
          ) : blocks}
        </div>
      )}

      {fresh > 0 && (
        <button type="button" className="chnew" onClick={() => {
          setFresh(0);
          toBottom();
        }}>
          <Icon name="down" size={14} /> {fresh} new message{fresh === 1 ? '' : 's'}
        </button>
      )}

      <RoomComposer data={data} replyTo={replyTo} onClearReply={() => setReplyTo(null)}
        onPosted={async () => {
          setReplyTo(null);
          if (show === 'media' || (show === 'announcements' && !channel.mine)) setShow('everything');
          await load();
          window.setTimeout(() => toBottom(), 60);
        }} />

      </>
      )}

      {lightbox && <Lightbox photos={lightbox.photos} start={lightbox.start} about={lightbox.about} by={lightbox.by} onClose={() => setLightbox(null)} />}
    </main>
    </div>
  );
}

/* ── One message ───────────────────────────────────────────────────────── */

function Message({ card, startsRun, mine, isForum, canPin, onReply, onJump, onOpenPhoto, onChange, onNotice }: {
  card: PostCard;
  startsRun: boolean;
  mine: boolean;
  isForum: boolean;
  canPin: boolean;
  onReply: () => void;
  onJump: (postId: string) => void;
  onOpenPhoto: (start: number) => void;
  onChange: (change: (card: PostCard) => PostCard | null) => void;
  onNotice: (text: string) => void;
}) {
  const { voice } = useVoice();
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const press = useLongPress(() => {
    setOpen(true);
    setPicking(false);
  });
  const { post, listing, author, social } = card;

  // Anywhere else closes it, as a menu does.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const fromShop = !isForum && (post.voice ?? 'store') === 'store';
  const announced = !isForum && isAnnouncement(post) && fromShop;
  const photos = photosOf(card);
  const linked = photos.length === 0 && !post.drop ? figmarkLink(post.body) : null;

  async function react(kind: ReactionKind) {
    const before = social.reactions;
    onChange((current) => ({ ...current, social: { ...current.social, reactions: withReaction(before, kind) } }));
    setPicking(false);
    setOpen(false);
    try {
      const { reactions } = await api.react(post.channelId, post.id, kind, voice.storeId);
      onChange((current) => ({ ...current, social: { ...current.social, reactions } }));
    } catch (err) {
      onChange((current) => ({ ...current, social: { ...current.social, reactions: before } }));
      onNotice(err instanceof ApiRequestError ? err.message : 'Could not react.');
    }
  }

  const { confirm, dialog } = useConfirm();

  async function pin() {
    try {
      const { pinned } = await api.pinPost(post.channelId, post.id);
      onChange((current) => ({ ...current, post: { ...current.post, pinned } }));
      onNotice(pinned ? 'Pinned to the top' : 'Unpinned');
    } catch (err) {
      onNotice(err instanceof ApiRequestError ? err.message : 'Could not pin that.');
    }
    setOpen(false);
  }

  async function remove() {
    setOpen(false);
    if (!(await confirm({ title: 'Delete this message?', action: 'Delete', danger: true }))) return;
    try {
      await api.deletePost(post.channelId, post.id);
      onChange(() => null);
    } catch (err) {
      onNotice(err instanceof ApiRequestError ? err.message : 'Could not delete that.');
    }
  }

  const side = mine ? 'mine' : fromShop ? 'shop' : 'visitor';

  return (
    <div id={`msg-${post.id}`} ref={box}
      className={`cmsg cmsg--${side}${startsRun ? ' is-first' : ''}${announced ? ' cmsg--announce' : ''}${open ? ' is-open' : ''}`}>
      {dialog}
      {!mine && (
        <span className="cmsg__avatar">{startsRun ? <Avatar name={post.authorName} size={32} /> : null}</span>
      )}
      <div className="cmsg__col">
        {startsRun && !mine && (
          <span className="cmsg__who">
            <PersonLink party={author}>{post.authorName}</PersonLink>
            {fromShop && <span className="cmsg__role">Shop</span>}
          </span>
        )}
        {/* Hold for reply, react and the rest - the same gesture as in a
            conversation - and double-tap to love. */}
        <div className="cmsg__bubble" role="group" tabIndex={0}
          aria-label="Message. Press Enter, or press and hold, for actions" {...press}
          onDoubleClick={() => void react('love')}
          onKeyDown={(event) => (event.key === 'Enter' || event.key === 'ContextMenu') && setOpen(!open)}>
          {post.powerSale || post.drop ? (
            <span className="cmsg__announce cmsg__announce--drop">⚡ Exclusive drop <span className="probadge">PRO</span></span>
          ) : announced && (
            <span className="cmsg__announce"><Icon name="megaphone" size={12} /> Announcement</span>
          )}
          {post.pinned && <span className="cmsg__pinned"><Icon name="star" size={11} /> Pinned</span>}
          {post.replyTo && (
            <button type="button" className="cmsg__quote" onClick={() => onJump(post.replyTo!.postId)}>
              <strong>{post.replyTo.authorName}</strong>
              <span>{post.replyTo.body}</span>
            </button>
          )}
          {photos.length > 0 && (
            <div className={`cmsg__photos cmsg__photos--${Math.min(photos.length, 4)}`}>
              {photos.slice(0, 4).map((url, at) => (
                <button key={`${url}-${at}`} type="button" className="cmsg__photo" onClick={() => onOpenPhoto(at)}
                  aria-label={`Open photo ${at + 1} of ${photos.length}${at === 3 && photos.length > 4 ? `, +${photos.length - 4} more` : ''}`}>
                  <img src={url} alt="" loading="lazy" />
                  {at === 3 && photos.length > 4 && <span className="cmsg__more">+{photos.length - 4}</span>}
                </button>
              ))}
            </div>
          )}
          {photos.length > 0 && (
            <PhotoSales url={photos[0]} about={card.post.body} by={card.post.authorId} tone="inline"
              poster={{ name: post.authorName, handle: author.handle, link: postHref(post) }} />
          )}
          {(linked ? linked.rest : post.body) && !(listing && post.drop) && <p className="cmsg__body"><Linked text={linked ? linked.rest : post.body} /></p>}
          {linked && <LinkCard path={linked.path} compact />}
          {post.opening && (
            <OpeningCard sellerId={post.opening.sellerId} saleId={post.opening.saleId}
              startsAt={post.opening.startsAt} saleName={post.opening.saleName} itemCount={post.opening.itemCount} />
          )}
          {listing && post.drop && <DropCard listing={listing} drop={post.drop} />}
          {listing && !post.drop && (
            <Link to={`/listing/${listing.id}`} className="cmsg__item">
              {listing.photoUrl
                ? <img loading="lazy" decoding="async" src={listing.photoUrl} alt="" className="cmsg__itemimg" />
                : <Thumb seed={listing.id} label={listing.title} className="cmsg__itemimg" />}
              <span className="cmsg__itembody">
                <span className="cmsg__itemname">{listing.title}</span>
                <span className="cmsg__itemprice">{formatMoney(listing.priceMinor, listing.currency)}</span>
              </span>
              <Icon name="right" size={14} />
            </Link>
          )}
          <span className="cmsg__time">{timeAgo(post.createdAt)}</span>
        </div>

        {social.reactions.total > 0 && (
          <div className="cmsg__reactions">
            {social.reactions.counts.map((entry) => (
              <button key={entry.kind} type="button"
                className={`cmsg__chip${social.reactions.mine === entry.kind ? ' is-mine' : ''}`}
                aria-label={`${REACTION_META[entry.kind].label}, ${entry.count}`}
                onClick={() => void react(entry.kind)}>
                {REACTION_META[entry.kind].emoji} {entry.count}
              </button>
            ))}
          </div>
        )}

        {open && (
          <div className="cmsg__actions">
            {picking ? (
              <span className="cmsg__picker">
                {REACTIONS.map((kind, index) => (
                  <button key={kind} type="button" aria-label={REACTION_META[kind].label}
                    style={{ animationDelay: `${index * 25}ms` }} onClick={() => void react(kind)}>
                    {REACTION_META[kind].emoji}
                  </button>
                ))}
              </span>
            ) : (
              <>
                <button type="button" onClick={() => setPicking(true)}><Icon name="smile" size={14} /> React</button>
                <button type="button" onClick={() => { onReply(); setOpen(false); }}><Icon name="back" size={14} /> Reply</button>
                <button type="button" onClick={async () => {
                  setOpen(false);
                  onNotice((await copyLink(post)) ? 'Link copied' : 'Link ready');
                }}><Icon name="link" size={14} /> Link</button>
                {canPin && (
                  <button type="button" onClick={() => void pin()}>
                    <Icon name="star" size={14} /> {post.pinned ? 'Unpin' : 'Pin'}
                  </button>
                )}
                {social.mine && (
                  <button type="button" className="is-danger" onClick={() => void remove()}>
                    <Icon name="trash" size={14} /> Delete
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Writing in the room ───────────────────────────────────────────────── */

interface Draft {
  key: string;
  preview: string;
  url: string | null;
  failed: boolean;
}

function RoomComposer({ data, replyTo, onClearReply, onPosted }: {
  data: ChannelThread;
  replyTo: PostCard | null;
  onClearReply: () => void;
  onPosted: () => void | Promise<void>;
}) {
  const uploads = useDraftUploads();
  const { voice } = useVoice();
  const { channel, shareable } = data;
  const isForum = channel.kind === 'forum';
  // Whoever may speak for this room's shop speaks as it here, whichever voice
  // is picked - the server decides that by rights - and only the shop can
  // announce or put its items in front of its followers.
  const asThisShop = !isForum && channel.mine;
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState<Draft[]>([]);
  const [itemId, setItemId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [announce, setAnnounce] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement | null>(null);
  const files = useRef<HTMLInputElement | null>(null);
  const bar = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (replyTo) input.current?.focus();
  }, [replyTo]);

  // The bar is fixed over the bottom of the room and changes height - a reply,
  // photos, the item, a second line of text. The room pads by what it measures
  // now rather than by a guess, so the last message always clears it; and if
  // you were reading the end when it grew, you still are.
  useLayoutEffect(() => {
    const node = bar.current;
    const room = node?.closest<HTMLElement>('.chroom');
    if (!node || !room) return;
    const fit = () => {
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 48;
      room.style.setProperty('--cbar-h', `${Math.ceil(node.getBoundingClientRect().height)}px`);
      if (atEnd) window.scrollTo({ top: document.documentElement.scrollHeight });
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(fit);
    watch.observe(node);
    return () => {
      watch.disconnect();
      room.style.removeProperty('--cbar-h');
    };
  }, []);

  const item = shareable.find((entry) => entry.id === itemId) ?? null;
  const uploading = photos.some((photo) => !photo.url && !photo.failed);
  const ready = !busy && !uploading && (text.trim().length > 0 || photos.some((photo) => photo.url) || Boolean(item));

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const chosen = [...list].filter((file) => file.type.startsWith('image/')).slice(0, 10 - photos.length);
    const drafts = chosen.map((file) => ({
      key: `${file.name}-${Math.random().toString(36).slice(2, 7)}`,
      preview: URL.createObjectURL(file),
      url: null,
      failed: false,
    }));
    setPhotos((all) => [...all, ...drafts]);
    await Promise.all(chosen.map(async (file, index) => {
      const key = drafts[index]!.key;
      try {
        const stored = await uploads.upload(await shrink(file));
        setPhotos((all) => all.map((photo) => (photo.key === key ? { ...photo, url: stored.url } : photo)));
      } catch (err) {
        setPhotos((all) => all.map((photo) => (photo.key === key ? { ...photo, failed: true } : photo)));
        setError(err instanceof ApiRequestError ? err.message : 'A photo would not upload.');
      }
    }));
  }

  async function send() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await api.createPost({
        body: text.trim() || (item ? item.title : ''),
        ...(isForum ? { forumId: channel.id } : { channelId: channel.id }),
        ...(voice.storeId && voice.storeId !== channel.id ? { storeId: voice.storeId } : {}),
        ...(item && asThisShop ? { listingId: item.id } : {}),
        ...(announce && asThisShop ? { announcement: true } : {}),
        photoUrls: photos.map((photo) => photo.url).filter((url): url is string => Boolean(url)),
        ...(replyTo ? { replyToId: replyTo.post.id } : {}),
      });
      photos.forEach((photo) => URL.revokeObjectURL(photo.preview));
      setText('');
      setPhotos([]);
      setItemId(null);
      setAnnounce(false);
      if (input.current) input.current.style.height = 'auto';
      await onPosted();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not send that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cbar" ref={bar}>
      {error && <ErrorNote onClose={() => setError(null)}>{error}</ErrorNote>}

      {replyTo && (
        <div className="cbar__reply">
          <span className="cbar__replybody">
            <strong>Replying to {replyTo.post.authorName}</strong>
            <span>{replyTo.post.body || 'Photo'}</span>
          </span>
          <button type="button" className="iconbtn" aria-label="Cancel reply" onClick={onClearReply}>
            <Icon name="close" size={13} />
          </button>
        </div>
      )}

      {photos.length > 0 && (
        <div className="writer__photos">
          {photos.map((photo, index) => (
            <div key={photo.key} className={`writer__photo${photo.failed ? ' is-failed' : ''}`}>
              <img loading="lazy" decoding="async" src={photo.preview} alt={`Attached photo ${index + 1}`} />
              {!photo.url && !photo.failed && <span className="writer__spin" aria-label="Uploading" />}
              <button type="button" className="writer__unphoto" aria-label="Remove photo"
                onClick={() => {
                  if (photo.url) uploads.discard(photo.url);
                  setPhotos((all) => all.filter((entry) => entry.key !== photo.key));
                }}>
                <Icon name="close" size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {item && (
        <div className="writer__item">
          {item.photoUrl
            ? <img loading="lazy" decoding="async" src={item.photoUrl} alt="" className="writer__itemimg" />
            : <Thumb seed={item.id} label={item.title} className="writer__itemimg" />}
          <span className="writer__itembody">
            <span className="spost__itemtag">For sale</span>
            <strong>{item.title}</strong>
            <span className="spost__price">{formatMoney(item.priceMinor, item.currency)}</span>
          </span>
          <button type="button" className="iconbtn" aria-label="Remove item" onClick={() => setItemId(null)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {picking && (
        <div className="stockpick">
          {shareable.length === 0 ? <p className="faint">Nothing listed to share yet.</p> : shareable.map((entry) => (
            <button key={entry.id} type="button" className="stockpick__item"
              onClick={() => { setItemId(entry.id); setPicking(false); }}>
              {entry.photoUrl
                ? <img loading="lazy" decoding="async" src={entry.photoUrl} alt="" className="stockpick__img" />
                : <Thumb seed={entry.id} label={entry.title} className="stockpick__img" />}
              <span className="stockpick__name">{entry.title}</span>
              <span className="stockpick__price">{formatMoney(entry.priceMinor, entry.currency)}</span>
            </button>
          ))}
        </div>
      )}

      {asThisShop && (
        <div className="cbar__tools">
          <button type="button" className={`cbar__toggle${announce ? ' is-on' : ''}`} aria-pressed={announce}
            onClick={() => setAnnounce(!announce)}>
            <Icon name="megaphone" size={14} /> {announce ? 'Announcement' : 'Announce'}
          </button>
          <button type="button" className={`cbar__toggle${picking || item ? ' is-on' : ''}`}
            onClick={() => setPicking(!picking)}>
            <Icon name="tag" size={14} /> Item
          </button>
        </div>
      )}

      <div className="cbar__row">
        <button type="button" className="cbar__attach" aria-label="Add photos" onClick={() => files.current?.click()}>
          <Icon name="image" size={18} />
        </button>
        <textarea ref={input} className="cbar__input" rows={1} value={text} maxLength={2000}
          placeholder={replyTo ? 'Write a reply…' : asThisShop ? 'Message your followers…' : `Message as ${voice.name}…`}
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
            if (event.key === 'Escape') onClearReply();
          }} />
        <button type="button" className="cbar__send" disabled={!ready} aria-label="Send" onClick={() => void send()}>
          {busy || uploading ? <span className="writer__spin cbar__spin" /> : <Icon name="send" size={18} />}
        </button>
      </div>
      <input ref={files} type="file" accept="image/*" multiple hidden
        onChange={(event) => {
          void addFiles(event.target.files);
          event.target.value = '';
        }} />
    </div>
  );
}
