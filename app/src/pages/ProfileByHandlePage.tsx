import { useNoIndex } from '../components/PageTitle';
import { CreditChip } from '../components/Billing';
import { ProBadge } from '../components/ProBadge';
import { PageLoading } from '../components/Feedback';
import { rememberPageKind } from '../components/PageSkeletons';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CommunityAlertBanner } from '../components/CommunityAlerts';
import { VerifiedChips, VerifiedTick } from '../components/VerifiedChips';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { handleShapeProblem, USERNAME_PROBLEMS } from '@shared/handles';
import { ApiRequestError, api, messageOf, type FeedListing, type PostCard, type PublicProfile, type ShelfState } from '../api';
import { listingRarity } from '@shared/quest';
import { BADGE_META, SALE_TIER_NAMES, saleStepOf, topSaleBadge } from '@shared/play';
import { BadgeDialog, useBadgeParam } from '../components/BadgeDialog';
import { LootCard } from './FeedPage';
import { SocialPostCard } from '../components/SocialPost';
import { SkeletonText, useToast } from '../components/Feedback';
import { shopStatusLabel, shopStatusMessage, timeLeft } from '@shared/shop-status';
import { Avatar, EmptyState, ErrorNotice, LevelChip, LoadFailed } from '../components/ui';
import { brandHueFor, formatDate, timeAgo } from '../format';
import { useSession } from '../session';
import { Canopy } from '../components/ListingBlocks';
import {
  Bio, FollowCounts, PageActions, RatingSheet, RatingSlab, ReviewsTab, ShelfCard, EndedLootCard, StoreLevelCard,
} from '../components/ProfileParts';
import { CollectorProfile } from './CollectorProfile';
import { ShopsForYou, shortName, tagPath } from '../components/ShopCards';
import { useShopsForYou } from '../components/useShopsForYou';
import { tagKey } from '@shared/shop-tags';
import type { ShopStatusView } from '../api';
import { ShopDriveBanner } from '../components/SpreadKit';
import '../styles/ProfileByHandlePage.css';

/**
 * Whatever lives at `/<username>`.
 *
 * People and shops share one namespace, so this is one route: the server says
 * which it was. A person gets their collector page; a shop gets its storefront
 * - a banner, who they are, one rating, its level and milestones, then the
 * shelf, live items first. Everything comes back in one request.
 */
type Tab = 'items' | 'feed' | 'reviews';
type Shelf = 'all' | ShelfState;

export function ProfileByHandlePage() {
  const { username } = useParams<{ username: string }>();
  const { user } = useSession();
  const navigate = useNavigate();
  const [data, setData] = useState<PublicProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Nobody is at this address, rather than the page failing to load. */
  const [nobody, setNobody] = useState(false);
  useNoIndex(nobody);

  useEffect(() => {
    if (!username) return;
    // A path that could never be a username is a wrong turn, not a lookup.
    // Only the shape: a handle claimed before its word was reserved still opens.
    const problem = handleShapeProblem(username);
    setNobody(Boolean(problem));
    if (problem) {
      setError(`There is no page at /${username}. ${USERNAME_PROBLEMS[problem]}`);
      return;
    }
    setError(null);
    setData(null);
    void api.profile(username)
      .then((page) => {
        // A forwarder's or studio's username opens its store page.
        if (page.redirect) { navigate(page.redirect, { replace: true }); return; }
        // The next visit's loading screen is drawn as this kind of page.
        rememberPageKind(username, page.isStore ? 'shop' : 'person');
        setData(page);
      })
      .catch((err: unknown) => {
        setNobody(err instanceof ApiRequestError && err.status === 404);
        setError(err instanceof ApiRequestError ? err.message : 'Could not open that page.');
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once per username
  }, [username]);

  if (error) {
    return (
      <main className="page">
        <ErrorNotice message={error} />
        <Link to="/" className="btn btn--ghost" style={{ marginTop: 14, justifySelf: 'start' }}>Back to the feed</Link>
      </main>
    );
  }
  if (!data) return <PageLoading label="Loading the page" />;

  const isMe = user?.id === data.sellerId;
  const reload = () => void api.profile(data.handle).then(setData).catch(() => undefined);
  const onFollow = (following: boolean, followers?: number) => setData((page) => page && {
    ...page,
    following,
    followerCount: followers ?? Math.max(0, page.followerCount + (following === page.following ? 0 : following ? 1 : -1)),
  });

  // The follower count and the open sign as they are now, read while the page is open.
  const onPulse = (pulse: { followerCount: number; orderStatus: ShopStatusView }) => setData((page) => page && {
    ...page, followerCount: pulse.followerCount, orderStatus: pulse.orderStatus,
  });

  return (
    <>
      {/* What a community manager's final decision put on this page, if anything. */}
      <CommunityAlertBanner userId={data.sellerId} />
      {data.isStore
        ? <Storefront data={data} isMe={isMe} onFollow={onFollow} reload={reload} onPulse={onPulse} />
        : <CollectorProfile profile={data} isMe={isMe} onFollow={onFollow} reload={reload} />}
    </>
  );
}

/** How often an open shop page looks again at its followers and open sign. */
const PULSE_MS = 12_000;

/** How many parts of 100 a shop's live items are read in, at most: as far as the catalogue goes. */
const SHOP_PARTS = 10;

function Storefront({ data, isMe, onFollow, reload, onPulse }: {
  data: PublicProfile;
  isMe: boolean;
  onFollow: (following: boolean, followers?: number) => void;
  reload: () => void;
  onPulse: (pulse: { followerCount: number; orderStatus: ShopStatusView }) => void;
}) {
  const toast = useToast();
  // Live while on screen: a follow from somebody else, or the shop pausing,
  // shows up without a reload. Nothing is asked from a tab nobody can see.
  const pulseRef = useRef(onPulse);
  pulseRef.current = onPulse;
  useEffect(() => {
    let gone = false;
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      void api.shopPulse(data.sellerId).then((pulse) => { if (!gone) pulseRef.current(pulse); }).catch(() => undefined);
    };
    const timer = window.setInterval(look, PULSE_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, [data.sellerId]);
  const status: ShopStatusView = data.orderStatus ?? { state: 'open', until: null };
  const tellStatus = () => {
    const owner = isMe ? ' Change it from Sell.' : '';
    toast(`${shopStatusMessage(status)}${owner}`, status.state === 'open' ? 'ok' : status.state === 'paused' ? 'info' : 'error');
  };
  const [tab, setTab] = useState<Tab>('items');
  const [shelf, setShelf] = useState<Shelf>('all');
  const [ratingOpen, setRatingOpen] = useState(false);
  // `?badge=bdg_sales_10` - where the news of a badge opens - shows it up close.
  // A shop wears one sales badge, so any of its steps opens the one it wears now.
  const saleBadge = topSaleBadge(data.gameBadges ?? []);
  const saleStep = saleBadge ? saleStepOf(saleBadge) : null;
  const { asked, open: openBadge, close: closeBadge } = useBadgeParam(data.gameBadges ?? []);
  // Opened from the news of a badge: bring the level card, where it sits, into view under the popup.
  const levelRef = useRef<HTMLDivElement>(null);
  const arrivedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!asked || arrivedFor.current === asked.id) return;
    arrivedFor.current = asked.id;
    levelRef.current?.scrollIntoView({ block: 'center' });
  }, [asked]);
  // Live items as the Buy tab shows them: rarity, saves, the lot.
  const [live, setLive] = useState<Map<string, FeedListing>>(new Map());
  useEffect(() => {
    let gone = false;
    setLive(new Map());
    // A part at a time until all of a big shop is in, so its later items get their full cards too.
    void (async () => {
      const held = new Map<string, FeedListing>();
      let after: string | undefined;
      for (let part = 1; part <= SHOP_PARTS && !gone; part += 1) {
        const result = await api.feed({ seller: data.sellerId, ...(part > 1 ? { limit: String(part * 100), after } : {}) });
        if (gone) return;
        for (const listing of result.listings) held.set(listing.id, listing);
        setLive(new Map(held));
        after = result.next;
        if (!after) return;
      }
    })().catch(() => undefined);
    return () => { gone = true; };
  }, [data.sellerId]);
  const now = Date.now();
  const forYou = useShopsForYou();
  // What else the shop carries: the categories it declared under Also sells,
  // or, for a shop that has not picked any, what its listings say beyond its tags.
  const chosen = new Set(data.tags.map(tagKey));
  const declared = (data.alsoSells ?? []).map((label) => ({ key: tagKey(label), label }));
  const alsoSells = declared.length > 0
    ? declared
    : data.identity.filter((tag) => !tag.own && !chosen.has(tag.key)).slice(0, 4);

  const shown = data.listings.filter((listing) => shelf === 'all' || listing.state === shelf);
  const filters = ([
    ['all', 'All', data.counts.listings],
    ['active', 'Live', data.counts.onSale],
    ['reserved', 'Reserved', data.counts.reserved ?? 0],
    ['closed', 'Bookings closed', data.counts.closed ?? 0],
    ['sold', 'Sold out', data.counts.sold],
    ['expired', 'Expired', data.counts.expired],
  ] as const).filter(([id, , count]) => id === 'all' || count > 0);

  return (
    <main className="storefront storefront--shop">
      <CreditChip storeId={data.sellerId} />
      {/* An unset banner is a full gradient in the shop's own hue, so every
          storefront opens with colour and no two look like the same shop. */}
      <div className={`storefront__cover storefront__cover--${brandHueFor(data.handle)}`}>
        {data.coverUrl && <img loading="lazy" decoding="async" src={data.coverUrl} alt="" />}
        <Canopy />
        {/* Green open, amber paused, red stopped; a tap says what that means for a buyer. */}
        <button type="button" className={`storefront__open storefront__open--${status.state}`} onClick={tellStatus}
          aria-label={`${shopStatusLabel(status.state)}. Tap for details.`}>
          <i aria-hidden="true" />
          {shopStatusLabel(status.state)}
          {status.state === 'paused' && status.until && <small>· {timeLeft(status.until)}</small>}
        </button>
      </div>

      <div className="storefront__body">
        {/* The shop's name sits on its cover, just above the edge; its details line up under it. */}
        <header className="phead phead--shop">
          <div className="phead__face storefront__avatar">
            {data.photoUrl ? <img loading="lazy" decoding="async" src={data.photoUrl} alt="" /> : <Avatar name={data.displayName} size={64} />}
          </div>
          <div className="phead__name">
            <h1 title={data.displayName} className={data.displayName.length > 18 ? 'phead__title--long' : undefined}>{data.isStore ? shortName(data.displayName) : data.displayName}
              {/* Tick then Pro, kept together so they wrap as one after the last word. */}
              <span className="phead__marks"><VerifiedTick checks={data.verified} business={data.isStore && data.tier === 'pro'} />{data.isStore && data.pro && <ProBadge size="sm" />}</span>
            </h1>
            <span className="phead__line">
              <span className="phead__handle">@{data.handle}</span>
              <LevelChip tag={data.levelTag} inline />
            </span>
          </div>
          <div className="phead__details">
            <p className="phead__since">
              Open since {formatDate(data.memberSince)}
              {data.lastSeenAt && ` · seen ${timeAgo(data.lastSeenAt)}`}
            </p>
            <VerifiedChips checks={data.verified} passedOnly />
          </div>
        </header>

        <PageActions profile={data} isMe={isMe} onFollow={onFollow}
          edit={<Link to="/shop?tab=storefront#settings" className="pbtn pbtn--follow">Edit shop</Link>} />

        {/* While the shop runs a Spread the word, every share of it counts. */}
        <ShopDriveBanner shopId={data.sellerId} isMe={isMe} />

        <div className="pstats">
          <FollowCounts userId={data.sellerId} followerCount={data.followerCount} isStore />
          <span className="pstat"><b>{data.counts.onSale}</b><small>live</small></span>
          <span className="pstat"><b>{data.counts.sold}</b><small>sold out</small></span>
          {/* A shop nobody has rated yet is new, not a shop scoring nought. */}
          {data.rating.count === 0 || !data.trustScore
            ? <span className="pstat" title="Trust starts once buyers rate this shop"><b className="ptrust--new">New</b><small>trust</small></span>
            : <span className="pstat"><b className={`ptrust ptrust--${trustTone(data.trustScore)}`}>{data.trustScore}</b><small>trust</small></span>}
        </div>

        {/* Earned, not typed: read off the shop's orders. */}
        {data.earned.length > 0 && (
          <div className="chips chips--tight">
            {data.earned.map((badge) => (
              <span key={badge.id} className="chip earnedtag">✓ {badge.label}</span>
            ))}
          </div>
        )}

        {asked && (
          <BadgeDialog badge={asked} isMe={isMe} salesCount={data.salesCount ?? null}
            owner={{ handle: data.handle, name: data.displayName, isStore: true }} onClose={closeBadge} />
        )}

        {/* Who they are, in one place: what they said, then one labelled row per
            kind of fact - what they sell, what else, where from, who runs it. */}
        {(data.bio.trim() || data.tags.length > 0 || data.dispatchRegion || data.link || data.ownerHandle || alsoSells.length > 0) && (
        <section className="ppanel" aria-label="About">
          <h2 className="ppanel__title">About</h2>
          <Bio text={data.bio} />
          <dl className="pabout__facts">
            {data.tags.length > 0 && (
              <div className="pabout__row">
                <dt>Known for</dt>
                {/* Each tag opens every shop that carries it. */}
                <dd className="pabout__chips">
                  {data.tags.map((tag) => <Link key={tag} to={tagPath(tag)} className="pabout__chip">{tag}</Link>)}
                </dd>
              </div>
            )}
            {/* Other categories it carries, beyond the tags it chose. */}
            {alsoSells.length > 0 && (
              <div className="pabout__row">
                <dt>Also sells</dt>
                <dd className="pabout__chips">
                  {alsoSells.map((tag) => <Link key={tag.key} to={tagPath(tag.label)} className="pabout__chip pabout__chip--more">{tag.label}</Link>)}
                </dd>
              </div>
            )}
            {data.dispatchRegion && (
              <div className="pabout__row">
                <dt>Ships from</dt>
                <dd className="pabout__chips"><span className="pabout__chip pabout__chip--fact">📦 {data.dispatchRegion}</span></dd>
              </div>
            )}
            {/* The person behind a shop is a separate page, rated as a buyer. */}
            {data.ownerHandle && (
              <div className="pabout__row">
                <dt>Run by</dt>
                <dd className="pabout__chips"><Link to={`/${data.ownerHandle}`} className="pabout__chip pabout__chip--fact">👤 @{data.ownerHandle}</Link></dd>
              </div>
            )}
            {data.link && (
              <div className="pabout__row">
                <dt>Link</dt>
                <dd className="pabout__chips">
                  <a className="pabout__chip pabout__chip--fact" href={withScheme(data.link)} target="_blank" rel="noreferrer noopener">
                    🔗 {data.link.replace(/^https?:\/\//, '')}
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </section>
        )}

        <RatingSlab rating={data.rating} side="store" onOpen={() => setRatingOpen(true)} />

        {/* Level and honours, with the shop's sales badge first among them: one
            badge at the step it reached - First sale, 10th sale, up to Diamond.
            The news of a badge lands here, scrolled to, with it open. */}
        {data.level && (
          <div ref={levelRef} className="storefront__level">
            <StoreLevelCard level={data.level} stickers={data.stickers} whose={isMe ? 'mine' : 'theirs'}
              page={{ handle: data.handle, name: data.displayName }}
              lead={saleBadge && saleStep ? (
                <button type="button" className="qsticker qsticker--tap" onClick={() => openBadge(saleBadge.id)}
                  aria-label={`${BADGE_META[saleBadge.kind].label}, ${SALE_TIER_NAMES[saleStep.tier - 1]} sales badge. Open it`}>
                  <span className={`qsticker__hex qhue--coral qtier--${saleStep.tier}`}>
                    <span className="salebadge__emoji" aria-hidden="true">{BADGE_META[saleBadge.kind].emoji}</span>
                  </span>
                  <span className="qsticker__name">{BADGE_META[saleBadge.kind].label}</span>
                  <span className={`qsticker__tier qsticker__tier--${saleStep.tier}`}>{SALE_TIER_NAMES[saleStep.tier - 1]}</span>
                </button>
              ) : null} />
          </div>
        )}

        <div className="tabs" style={{ marginTop: 16 }}>
          <button type="button" className={`tab${tab === 'items' ? ' is-on' : ''}`} onClick={() => setTab('items')}>
            Items {data.counts.listings}
          </button>
          <button type="button" className={`tab${tab === 'feed' ? ' is-on' : ''}`} onClick={() => setTab('feed')}>
            Feed
          </button>
          <button type="button" className={`tab${tab === 'reviews' ? ' is-on' : ''}`} onClick={() => setTab('reviews')}>
            Reviews {data.rating.count}
          </button>
        </div>

        {tab === 'feed' ? (
          <ShopFeed shopId={data.sellerId} />
        ) : tab === 'reviews' ? (
          <ReviewsTab profile={data} canWrite={!isMe} onWritten={reload} />
        ) : data.listings.length === 0 ? (
          <EmptyState title="Nothing listed yet">
            This shop has not put anything up. Following it puts new items on your feed.
          </EmptyState>
        ) : (
          <>
            {filters.length > 2 && (
              <div className="chips chips--tight">
                {filters.map(([id, label, count]) => (
                  <button key={id} type="button" className={`chip${shelf === id ? ' is-on' : ''}`} onClick={() => setShelf(id)}>
                    {label} {count}
                  </button>
                ))}
              </div>
            )}
            <div className="grid qgrid">
              {shown.map((listing, i) => {
                const full = live.get(listing.id);
                return full
                  ? <LootCard key={listing.id} listing={{ ...full, rarity: listingRarity(full, now) }} />
                  : listing.state !== 'active'
                    ? <EndedLootCard key={listing.id} listing={listing} index={i} />
                    : <ShelfCard key={listing.id} listing={listing} index={i} />;
              })}
            </div>
          </>
        )}

        <div className="storefront__similar">
          <ShopsForYou shops={forYou} skip={data.sellerId} />
        </div>
      </div>

      {ratingOpen && (
        <RatingSheet profile={data} rating={data.rating} onClose={() => setRatingOpen(false)} onReviews={() => setTab('reviews')} />
      )}
    </main>
  );
}

/**
 * What the shop said out loud: its posts on the social feed, which anybody can
 * read - not the messages kept for followers in its channel.
 */
function ShopFeed({ shopId }: { shopId: string }) {
  const { user, gate } = useSession();
  const [posts, setPosts] = useState<PostCard[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** Where the page after these starts; null once the shop's first post is in. */
  const [older, setOlder] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const toast = useToast();
  const load = useCallback(() => {
    if (!user) return;
    setPosts(null);
    setFailed(false);
    void api.shopFeed(shopId).then((result) => { setPosts(result.posts); setOlder(result.older); }).catch(() => setFailed(true));
  }, [shopId, user]);
  async function loadOlder() {
    if (!older) return;
    setLoadingOlder(true);
    try {
      const page = await api.shopFeed(shopId, older);
      setPosts((current) => {
        const held = new Set((current ?? []).map((card) => card.post.id));
        return [...(current ?? []), ...page.posts.filter((card) => !held.has(card.post.id))];
      });
      setOlder(page.older);
    } catch (err) {
      toast(messageOf(err, 'Could not load older posts. Try again.'), 'error');
    } finally {
      setLoadingOlder(false);
    }
  }
  useEffect(load, [load]);

  if (!user) {
    return (
      <EmptyState title="Posts">
        <button type="button" className="pbtn pbtn--follow" onClick={gate(() => undefined, 'Sign in to see the shop feed.')}>Sign in</button>
      </EmptyState>
    );
  }
  if (failed) return <LoadFailed what="this shop's posts" onRetry={load} />;
  if (!posts) return <SkeletonText lines={3} />;
  if (posts.length === 0) return <EmptyState title="Nothing posted yet">When the shop posts to the feed, it shows up here.</EmptyState>;
  return (
    <div className="stack">
      {posts.map((card) => <SocialPostCard key={card.post.id} card={card} />)}
      {older && (
        <button type="button" className="btn btn--ghost btn--block" disabled={loadingOlder} onClick={() => void loadOlder()}>
          {loadingOlder ? 'Loading…' : 'Show older posts'}
        </button>
      )}
    </div>
  );
}

/** Links are stored as typed, so give a bare domain a scheme before opening it. */
function withScheme(link: string) {
  return /^https?:\/\//i.test(link) ? link : `https://${link}`;
}

function trustTone(score: number | null): string {
  if (score === null) return 'none';
  return score >= 80 ? 'ok' : score >= 50 ? 'warn' : 'low';
}
