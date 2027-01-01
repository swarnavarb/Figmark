import { useCallback, useEffect, useRef, useState } from 'react';
import { SkelBlock, SkelInline, SkelPosts } from './PageSkeletons';
import { CommunityNotices } from './CommunityAlerts';
import { Link, useParams } from 'react-router-dom';
import { foldText } from '@shared/fold';
import { ApiRequestError, api, type ChannelThread, type PostCard } from '../api';
import { EmptyState, ErrorNotice } from './ui';
import { Icon } from './Icon';
import { SocialPostCard } from './SocialPost';
import { Composer } from './SocialComposer';
import { PersonVoice } from './SocialVoice';
import { RoomBar } from './SocialChrome';
import { useGoBack } from './ScrollManager';
import { markSeen } from './Channels';
import { ForumPeople, RoleChip } from './ForumMod';
import '../styles/ForumRoom.css';
import { plural } from '../format';
import { addOlder, changePost, pinnedIn, readAgain } from '../room-pages';
import { LoadsMore } from './LoadsMore';

/**
 * A forum, read as a feed with a subject.
 *
 * Somebody posts, everybody engages: the same cards as the feed, with
 * reactions, comments and polls, rather than a chat. A chat is for a shop
 * talking to its customers; a forum is people comparing notes, and notes are
 * read back later, which a chat is bad at.
 *
 * Always as yourself. Shops have channels, not seats in a forum.
 */
export function ForumRoom() {
  return (
    <PersonVoice>
      <Forum />
    </PersonVoice>
  );
}

type Order = 'latest' | 'top' | 'media';

const score = (card: PostCard) => card.social.reactions.total + 2 * card.social.commentCount;

function Forum() {
  const { id } = useParams<{ id: string }>();
  const back = useGoBack('/social?view=forums');
  const [data, setData] = useState<ChannelThread | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [order, setOrder] = useState<Order>('latest');
  const [joining, setJoining] = useState(false);
  const [people, setPeople] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const next = await api.channelThread(id);
      setData((current) => readAgain(current, next));
      markSeen(id);
    } catch (err) {
      setMissing(err instanceof ApiRequestError && err.status === 404);
      setError(err instanceof ApiRequestError ? err.message : 'Could not open this forum.');
    }
  }, [id]);

  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  async function loadOlder() {
    if (!id || !data?.older || loadingOlder) return;
    setLoadingOlder(true);
    setOlderFailed(false);
    try {
      const page = await api.channelOlder(id, null, data.older);
      setData((current) => current && addOlder(current, id, page));
    } catch {
      setOlderFailed(true);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function join() {
    if (!id || !data) return;
    setJoining(true);
    try {
      const { forum } = await api.joinForum(id, !data.channel.member);
      setData((current) => current && {
        ...current,
        channel: { ...current.channel, member: forum.member, memberCount: forum.memberCount },
      });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not join.');
    } finally {
      setJoining(false);
    }
  }

  // Search lives behind an icon, in the hero and in the collapsed bar alike.
  function openSearch() {
    setSearchOpen(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 60);
  }

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: data?.channel.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    } catch { /* cancelled */ }
  }

  const channel = data?.channel;
  const member = Boolean(channel?.member);
  const runs = channel?.role === 'admin' || channel?.role === 'moderator';
  const needle = foldText(query.trim());
  // With the pins from further back than is loaded, so they are on top from the start.
  const loaded = data?.posts ?? [];
  let posts = [...new Set([...loaded, ...pinnedIn(data)])];
  if (needle) posts = posts.filter((card) => foldText(`${card.post.body} ${card.post.authorName}`).includes(needle));
  if (order === 'media') posts = posts.filter((card) => Boolean(card.post.photoUrls?.length || card.post.photoUrl));
  if (order === 'top') posts.sort((a, b) => score(b) - score(a));
  // Pinned first, whatever the order: that is what pinning is for.
  posts.sort((a, b) => Number(Boolean(b.post.pinned)) - Number(Boolean(a.post.pinned)));
  const patchPost = (postId: string, pinned: boolean) => setData((current) => current
    && changePost(current, postId, (card) => ({ ...card, post: { ...card.post, pinned } })));

  return (
    <div className="social">
      <RoomBar tone="forum" onBack={back} reveal
        avatar={<span className="forumav" aria-hidden="true"><Icon name="forum" size={18} /></span>}
        title={channel?.name ?? <span className="skel" style={{ width: 120, height: 12 }} />}
        sub={channel && <>{plural(channel.memberCount ?? 0, 'member')} · {plural(channel.postCount ?? posts.length, 'post')}</>}
        action={channel && (
          <>
            <button type="button" className="roombar__icon" aria-label="Search this forum" onClick={openSearch}>
              <Icon name="search" size={17} />
            </button>
            <button type="button" className={`roombar__btn${member ? ' is-on' : ''}`} disabled={joining}
              onClick={() => void join()}>
              {member ? <><Icon name="check" size={13} /> Joined</> : <><Icon name="plus" size={13} /> Join</>}
            </button>
          </>
        )} />

      <main className="page social forumroom">
        {missing ? (
          <EmptyState icon={<Icon name="forum" size={26} />} title="There is no forum here"
            actions={<Link className="btn btn--sm" to="/social?view=forums">See all forums</Link>}>
            The link may be mistyped, or the forum was deleted.
          </EmptyState>
        ) : error && <ErrorNotice message={error} />}
        {id && <CommunityNotices forumId={id} />}

        {channel && (
          <header className="forumhero">
            <div className="forumhero__row">
              <button type="button" className="forumhero__back" aria-label="Back" onClick={back}>
                <Icon name="back" size={19} />
              </button>
              <h1 className="forumhero__name">{channel.name}</h1>
              <button type="button" className="forumhero__icon" aria-label="Search this forum" onClick={openSearch}>
                <Icon name="search" size={18} />
              </button>
              <button type="button" className="forumhero__icon" aria-label="Share this forum" onClick={() => void share()}>
                <Icon name={copied ? 'check' : 'share'} size={18} />
              </button>
            </div>
            {channel.description && <p className="forumhero__desc">{channel.description}</p>}
            <div className="forumhero__meta">
              <p className="forumhero__stats">
                <button type="button" className="forumhero__people" onClick={() => setPeople(true)}>
                  <strong>{channel.memberCount ?? 0}</strong> {channel.memberCount === 1 ? 'member' : 'members'}
                </button> · <strong>{channel.postCount ?? posts.length}</strong> {(channel.postCount ?? posts.length) === 1 ? 'post' : 'posts'} <RoleChip role={channel.role} />
              </p>
              <span className="forumhero__acts">
                {channel.role !== 'admin' && !channel.banned && (
                  <button type="button" className={`forumhero__join${member ? ' is-on' : ''}`} disabled={joining} onClick={() => void join()}>
                    {member ? <><Icon name="check" size={14} /> Joined</> : <><Icon name="plus" size={14} /> Join</>}
                  </button>
                )}
                <button type="button" className="forumhero__join" onClick={() => setPeople(true)}>
                  <Icon name="users" size={14} /> {runs ? 'Moderate' : 'Members'}
                </button>
              </span>
            </div>
            {channel.banned && <p className="forumhero__banned">The moderators removed you from this forum.</p>}
          </header>
        )}

        {/* Before the forum is read: its own header, with the way back working
            and a shimmer where its name, line and counts go. */}
        {!channel && !error && (
          <header className="forumhero" aria-busy="true">
            <div className="forumhero__row">
              <button type="button" className="forumhero__back" aria-label="Back" onClick={back}>
                <Icon name="back" size={19} />
              </button>
              <span className="forumhero__name"><SkelInline w={170} h={22} /></span>
            </div>
            <p className="forumhero__desc"><SkelInline w={240} /></p>
            <div className="forumhero__meta">
              <p className="forumhero__stats"><SkelInline w={120} /></p>
              <span className="forumhero__acts"><SkelInline w={82} h={28} /><SkelInline w={92} h={28} /></span>
            </div>
          </header>
        )}

        {channel?.rules && (
          <details className="forumrules" open={!member}>
            <summary><Icon name="lock" size={13} /> House rules</summary>
            <p>{channel.rules}</p>
          </details>
        )}

        {people && channel && (
          <ForumPeople forumId={channel.id} description={channel.description} rules={channel.rules ?? ''}
            onClose={() => setPeople(false)}
            onForum={(row) => setData((current) => current && {
              ...current,
              channel: { ...current.channel, description: row.description, rules: row.rules ?? '', memberCount: row.memberCount },
            })} />
        )}

        <div className="feed">
          {searchOpen && (
            <div className="forumsearch">
              <Icon name="search" size={16} />
              <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Search this forum" aria-label="Search this forum" />
              <button type="button" aria-label="Close search" onClick={() => { setQuery(''); setSearchOpen(false); }}>
                <Icon name="close" size={15} />
              </button>
            </div>
          )}

          {member && channel && (
            <Composer forum={{ id: channel.id, name: channel.name }} onPosted={load} />
          )}

          {data && data.posts.length > 1 && (
            <div className="streams streams--3" role="tablist" aria-label="Order">
              {([['latest', 'Latest', 'spark'], ['top', 'Top', 'bolt'], ['media', 'Photos', 'image']] as const).map(([key, label, icon]) => (
                <button key={key} type="button" role="tab" aria-selected={order === key}
                  className={`streams__tab${order === key ? ' is-on' : ''}`} onClick={() => setOrder(key)}>
                  <Icon name={icon} size={15} /> {label}
                </button>
              ))}
            </div>
          )}

          {!data && !error && (
            <div className="stack" aria-hidden="true">
              <SkelBlock h={112} />
              <SkelBlock h={52} r={14} />
              <SkelPosts n={2} />
            </div>
          )}

          {data && posts.length === 0 && !data.older && (
            <EmptyState title={needle || order === 'media' ? 'Nothing matches' : 'Nobody has posted yet'}>
              {member ? 'Start the first conversation here.' : 'Join, and start the first conversation.'}
            </EmptyState>
          )}

          {posts.map((card) => (
            <SocialPostCard key={`${card.post.id}-${card.post.pinned ? 'p' : ''}`} card={card} inForum
              canModerate={runs} onPinned={patchPost}
              onRemoved={(postId) => setData((current) => current && changePost(current, postId, () => null))} />
          ))}
          {/* Searching, or looking at photos, this carries on back through the forum until something fills the screen. */}
          {data?.older && <LoadsMore onReach={() => void loadOlder()} busy={loadingOlder} failed={olderFailed} />}
        </div>
      </main>
    </div>
  );
}
