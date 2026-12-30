import { firstNameOf, fullNameOf } from '../../../shared/names';
import { TEXT_SIZES, readTextSize, setTextSize, type TextSize } from '../textSize';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { labelFor } from '@shared/fulfilment';
import { actionsFor } from '@shared/orders';
import { orderTotalMinor } from '@shared/service-stores';
import { checkUsername, suggestUsername, USERNAME_PROBLEMS } from '@shared/handles';
import { RestrictDialog } from '../components/RestrictDialog';
import { BAN_SCOPE_LABELS, isFullBan } from '@shared/shop-bans';
import { ApiRequestError, api, type OwnerProof, type SavedStoreCard, type ActivityResponse, type BlockedRow, type ShopBanRow, type CollectorPage, type FeedListing, type PostCard, type PublicProfile } from '../api';
import { listingRarity } from '@shared/quest';
import { LootCard } from './FeedPage';
import { SkeletonText, useToast } from '../components/Feedback';
import { isRestoringScroll, stillLoading } from '../components/ScrollManager';
import { SkelCards, SkelGrid, SkelRows } from '../components/PageSkeletons';
import { CollectionPreview, CollectorHeader, PurchasedCollection, WinsTab, useStuck } from './CollectorProfile';
import { SocialPostCard } from '../components/SocialPost';
import { Avatar, EmptyState, ErrorNotice, LevelChip, LoadFailed, Thumb, TrustBadge, leadPhoto } from '../components/ui';
import { formatMoney, timeAgo } from '../format';
import { useSession } from '../session';
import { verifiedChecks } from '@shared/verification';
import { VerifiedChips } from '../components/VerifiedChips';
import { EarnPill, earnOf } from '../components/EarnPill';
import { PushCard } from '../components/PushControls';
import { TwoFactorSettings } from '../components/TwoFactor';
import { ConfirmGoogle } from '../components/ConfirmGoogle';
import { EmailConfirm, NeedsPassword, PasswordSettings, PhoneNumberSettings, useVerifyStatus } from '../components/AccountSettings';
import { PictureField, TagInput } from '../components/PageFields';
import { useDraftUploads } from '../draft-uploads';
import '../styles/ProfilePage.css';
import { factsOf } from '@shared/catalog';
import { SAVED_STORE_KINDS, type SavedStoreKind } from '@shared/feed';
import { noteStoreSaved } from '../components/SaveStore';
import { Icon } from '../components/Icon';
import { SegPill } from '../components/SegPill';

type Tab = 'collection' | 'saved' | 'posts' | 'photos' | 'wins' | 'listings' | 'sales' | 'following' | 'settings';

const TAB_LABELS: Record<Tab, string> = {
  posts: '📝 Posts',
  collection: '🗂️ Collection',
  photos: '📸 Photos',
  wins: '🏆 Wins',
  saved: '♥ Saved',
  listings: 'My listings',
  sales: 'My sales',
  following: 'Following',
  settings: 'Settings',
};

/**
 * The orders waiting on this person, either way round.
 *
 * Read from the shared rules rather than re-derived, so this can never point at
 * something the server would refuse. Disputing is left out on purpose: it is
 * always available on a held payment, and a standing option is not a task.
 */
function waitingOn(data: ActivityResponse, userId: string) {
  return [...data.orders, ...data.sales].filter((order) => {
    // An unpaid Buy lives in the cart, not here: only placed orders wait on anyone.
    if (order.placedAt === null) return false;
    // An open dispute is waiting on somebody whichever side they are, so it
    // counts whether or not there is an order action behind it.
    if (order.hold.state === 'disputed') return true;
    return actionsFor(order, userId).some((action) => action === 'pay' || action === 'confirm');
  });
}

/**
 * Brings a sticky row of tabs to where it pins - just under the header - and
 * slides its chosen tab into view, as the menu's Saves and Settings open it.
 *
 * Held there while the page above it fills in (the header, the shelf and the
 * verification card all arrive after the tabs), so a late picture does not
 * push the tabs back down; any touch, wheel or key lets go at once.
 */
function pinTabs(row: HTMLElement | null): () => void {
  let frame = 0;
  let quietSince = 0;
  let lastY = -1;
  const started = performance.now();
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) window.removeEventListener(kind, stop);
  };
  const step = (now: number) => {
    const el = row ?? document.querySelector<HTMLElement>('.tabs--sticky');
    if (el) {
      // Where the row sits in the page when not pinned: measured unstuck, in the same frame, so nothing paints.
      const was = el.style.position;
      el.style.position = 'static';
      const natural = el.getBoundingClientRect().top + window.scrollY;
      el.style.position = was;
      const pinAt = parseFloat(getComputedStyle(el).top) || 0;
      const y = Math.max(0, Math.round(natural - pinAt));
      if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
      const on = el.querySelector<HTMLElement>('.tab.is-on');
      if (on) el.scrollLeft = Math.max(0, on.offsetLeft - parseFloat(getComputedStyle(el).paddingLeft || '0'));
      if (y !== lastY) { lastY = y; quietSince = now; }
    }
    // What is still loading above will move the row when it arrives.
    if (stillLoading()) quietSince = now;
    // Settled: the target has not moved for a while, or it has been long enough.
    if ((el && now - quietSince > 1500) || now - started > 12000) { stop(); return; }
    frame = requestAnimationFrame(step);
  };
  for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) window.addEventListener(kind, stop, { passive: true });
  frame = requestAnimationFrame(step);
  return stop;
}

/**
 * One profile, both sides of the account.
 *
 * "My Listings" and "My Purchases" sit side by side as tabs rather than behind
 * a buyer/seller mode switch - the account is both at once, so the UI should
 * not ask which one you are.
 */
export function ProfilePage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<ActivityResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const asked = params.get('tab');
  const named = asked && asked in TAB_LABELS ? asked as Tab : null;
  // With no tab named, the page opens on your posts - the shelf above already
  // shows the collection - unless a delivery is waiting to be added to it.
  const [waiting, setWaiting] = useState<boolean | null>(null);
  useEffect(() => {
    if (named || waiting !== null) return;
    let settled = false;
    void api.myCollection()
      .then((result) => { if (!settled) setWaiting(result.candidates.length > 0); })
      .catch(() => { if (!settled) setWaiting(false); })
      .finally(() => { settled = true; });
    // Never held up on it: settling every purchase can take a while on a cold
    // server, and the page must not sit on a skeleton for it. Past a moment it
    // opens on posts, and a late answer does not move the tab under the reader.
    const timer = window.setTimeout(() => { if (!settled) { settled = true; setWaiting(false); } }, 700);
    return () => { window.clearTimeout(timer); settled = true; };
  }, [named, waiting]);
  const tab: Tab = named ?? (waiting ? 'collection' : 'posts');
  const deciding = !named && waiting === null;
  const [posts, setPosts] = useState<PostCard[] | null>(null);
  const [postsFailed, setPostsFailed] = useState(false);
  const [publicPage, setPublicPage] = useState<PublicProfile | null>(null);
  const [pageFailed, setPageFailed] = useState(false);
  const [podiums, setPodiums] = useState<CollectorPage['podiums'] | null>(null);
  const username = user?.username;
  const loadPage = useCallback(() => {
    if (!username) return;
    setPageFailed(false);
    void api.profile(username).then(setPublicPage).catch(() => { setPublicPage(null); setPageFailed(true); });
  }, [username]);
  useEffect(loadPage, [loadPage]);
  const setTab = (next: Tab) => setParams({ tab: next }, { replace: true });
  const [tabsRef, stuck, tabsAttach] = useStuck<HTMLDivElement>();
  const verify = useVerifyStatus();
  const location = useLocation();
  /** The history entry this page opened on, to tell arriving on a tab from tapping one. */
  const openedAt = useRef(location.key);
  /** Edit profile: the Settings tab, scrolled to, so the tap lands somewhere visible. */
  const editProfile = () => navigate({ search: '?tab=settings', hash: '#settings' }, { replace: true });

  // `#settings` (from the profile menu or Edit profile), or arriving on the
  // Settings tab from another page, pins the tabs under the header with
  // Settings showing in them, its cards right below; `#phone`, `#notifications`
  // and `#password` (from Quests and elsewhere) bring their own section.
  // `#ready` (from Add to collection on an order) brings the deliveries
  // waiting to be added into view; a hash naming nothing on the page lands on
  // the tabs, so the opened tab is at least on screen.
  useEffect(() => {
    if (deciding) return;
    const arrived = location.key === openedAt.current && asked === 'settings';
    const id = location.hash.slice(1) || (arrived ? 'settings' : '');
    if (!id) return;
    // `#tabs` (Saves and the like, from the profile menu): the row of tabs
    // pinned under the header, the opened one first in it, from the start.
    if (id === 'tabs' || id === 'settings') {
      // Coming Back here returns to the spot you left instead.
      return isRestoringScroll() ? undefined : pinTabs(tabsRef.current);
    }
    // The section may render a while after the tab (the collection waits on
    // the server): keep looking for a few seconds, then settle for the tabs.
    let tries = 0;
    let timer = 0;
    const find = () => {
      const target = document.getElementById(id);
      // Once the shelf has loaded without it (nothing waiting), stop looking.
      const settled = id === 'ready' && document.querySelector('.qcollection');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else if (!settled && ++tries < 60) timer = window.setTimeout(find, 100);
      else tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const frame = requestAnimationFrame(find);
    return () => { cancelAnimationFrame(frame); window.clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the ref is read when it runs
  }, [tab, deciding, location.hash, location.key]);

  useEffect(() => {
    let cancelled = false;
    void api
      .activity()
      .then((result) => !cancelled && setData(result))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, []);

  // Posts are read when first wanted: most visits to this page are not for them.
  useEffect(() => {
    if ((tab === 'posts' || tab === 'photos') && posts === null && !postsFailed) {
      void api.myPosts().then((result) => setPosts(result.posts)).catch(() => setPostsFailed(true));
    }
  }, [tab, posts, postsFailed]);
  const postsAgain = <LoadFailed what="your posts" onRetry={() => setPostsFailed(false)} />;

  // Purchases have their own page now; old links to the tab still land there.
  if (asked === 'purchases') return <Navigate to="/purchases" replace />;
  if (!user) return <main className="page"><p className="muted">Signed out.</p></main>;

  const checks = verifiedChecks(user);
  const verified = checks.email && checks.phone && checks.aadhaar;

  return (
    <main className="storefront qprofile">
      {/* The same header everybody else sees on your page - level, record,
          ratings, showcase - so what you see here is what they see. */}
      <CollectorHeader
        person={{
          userId: user.id,
          displayName: user.displayName,
          handle: user.username,
          // Read from the session, so a save in Settings shows up here at once.
          photoUrl: user.photoUrl ?? user.sellerProfile?.photoUrl ?? null,
          coverUrl: user.coverUrl ?? null,
          bio: user.bio ?? '',
          tags: user.tags ?? [],
          memberSince: publicPage?.memberSince,
          lastSeenAt: null,
        }}
        page={publicPage}
        onRetryPage={pageFailed ? loadPage : undefined}
        isMe
        onReviews={() => user.username && navigate(`/${user.username}`)}
        onWins={() => {
          setTab('wins');
          tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
        onLoaded={(collector) => setPodiums(collector.podiums)}
        actions={
          <div className="pacts">
            <button type="button" className="pbtn pbtn--follow" onClick={editProfile}>Edit profile</button>
          </div>
        } />

      <div className="storefront__body">
      <div className="qme__facts">
        <span className="faint">
          {user.username ? (
            <Link to={`/${user.username}`} style={{ color: 'inherit' }}>View your public page</Link>
          ) : (
            <button type="button" className="linklike" onClick={editProfile}>Pick a username</button>
          )}
          {user.sellerProfile?.username && (
            <>
              {' · shop '}
              <Link to={`/${user.sellerProfile.username}`} style={{ color: 'inherit' }}>@{user.sellerProfile.username}</Link>
            </>
          )}
        </span>
        <div className="badges">
          {user.capabilities.canBuy && <span className="badge badge--ok">Can buy</span>}
          {user.capabilities.canSell && <span className="badge badge--ok">Can sell</span>}
          {user.capabilities.canForward && <span className="badge badge--accent">Forwarder</span>}
          {user.capabilities.isAdmin && <span className="badge badge--accent">Admin</span>}
          {!verified && <span className="badge badge--warn">Not verified</span>}
          <span className="badge" title={user.buyerTrust.computedAt ? undefined : 'Starts once a shop rates you'}>Buyer trust {user.buyerTrust.computedAt ? user.buyerTrust.score : 'new'}</span>
          {user.sellerProfile && <span className="badge" title={user.sellerTrust.computedAt ? undefined : 'Starts once a buyer rates you'}>Seller trust {user.sellerTrust.computedAt ? user.sellerTrust.score : 'new'}</span>}
        </div>
        <div className="card card--pad stack" style={{ margin: 0 }}>
          <div className="row row--between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="card__title">Verification</span>
            <VerifiedChips checks={checks} />
          </div>
          {verified ? (
            <p className="faint" style={{ margin: 0 }}>Email, WhatsApp and Aadhaar verified - shown on your page and your shop.</p>
          ) : (
            <>
              <p className="faint" style={{ margin: 0 }}>
                {user.capabilities.canSell
                  ? 'An operator has opened trading for you; verifying still adds the ticks to your page.'
                  : user.capabilities.canBuy
                    ? 'You can buy. Selling - including private deals and live drops - opens once your Aadhaar is verified too.'
                    : 'Buying opens once your email and WhatsApp are verified; selling needs your Aadhaar as well.'}
              </p>
              <Link to="/verify" className="btn" style={{ justifySelf: 'start' }}>Verify now</Link>
            </>
          )}
        </div>
      </div>

      {/* Something with money on it and a person waiting. Above the tabs,
          because it is the reason to have opened this page at all. */}
      {data && waitingOn(data, user.id).length > 0 && (
        <div className="card card--pad stack" style={{ marginBottom: 18, borderColor: 'var(--accent-line)' }}>
          <span className="card__title">Waiting on you</span>
          {waitingOn(data, user.id).map((order) => (
            <Link key={order.id} to={`/order/${order.id}`} className="row row--between"
              style={{ color: 'inherit', textDecoration: 'none' }}>
              <span>{order.itemName}</span>
              <span className="badge badge--accent">
                {order.hold.state === 'disputed' ? 'disputed'
                  : order.paymentStatus === 'unpaid' ? 'pay'
                  : 'confirm delivery'}
              </span>
            </Link>
          ))}
        </div>
      )}

      <CollectionPreview userId={user.id} onOpen={() => {
        setTab('collection');
        tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }} />

      <div ref={tabsAttach} className={`tabs tabs--sticky${stuck ? ' is-stuck' : ''}`} id="settings">
        {(Object.keys(TAB_LABELS) as Tab[]).map((entry) => (
          <button key={entry} className={`tab${tab === entry ? ' is-on' : ''}`} onClick={() => setTab(entry)}>
            {TAB_LABELS[entry]}
            {entry === 'wins' && (publicPage?.gameBadges?.length ?? 0) + (podiums?.length ?? 0) > 0 && (
              <span className="faint" style={{ marginLeft: 6 }}>{(publicPage?.gameBadges?.length ?? 0) + (podiums?.length ?? 0)}</span>
            )}
            {data && entry !== 'settings' && entry !== 'posts' && entry !== 'photos' && entry !== 'collection' && entry !== 'saved' && (
              <span className="faint" style={{ marginLeft: 6 }}>
                {entry === 'listings' ? data.listings.length
                  : entry === 'sales' ? data.sales.length
                  : data.following.length}
              </span>
            )}
          </button>
        ))}
      </div>

      {error && <ErrorNotice message={error} />}
      {/* Tall enough that a tab opened from above can scroll up under the header. */}
      <div className="tabpanel">
      {deciding ? (
        <SkeletonText lines={3} />
      ) : tab === 'collection' ? (
        <PurchasedCollection userId={user.id} isMe />
      ) : tab === 'saved' ? (
        <SavedItems />
      ) : tab === 'wins' ? (
        <WinsTab wins={publicPage?.gameBadges ?? []} podiums={podiums} isMe name={user.displayName}
          owner={user.username ? { handle: user.username, name: user.displayName, isStore: false } : null} />
      ) : tab === 'settings' ? (
        <>
          <NameSettings />
          <MyPageSettings />
          <UsernameSettings />
          <EmailSettings verify={verify} />
          <PhoneNumberSettings verify={verify} />
          <PasswordSettings />
          <TwoFactorSettings />
          {/* Notifications for this device and what reaches it, with a test,
              so "am I getting them?" has an answer on the spot. */}
          <div id="notifications" style={{ marginTop: 18, maxWidth: 560, scrollMarginTop: 80 }}>
            <PushCard />
          </div>
          <DisplaySettings />
          <BlockedList />
          {user.sellerProfile && <RestrictedList />}
          <DeleteAccount />
        </>
      ) : tab === 'posts' ? (
        postsFailed ? postsAgain : posts === null ? <SkelCards n={2} h={160} />
          : posts.length === 0 ? (
            <EmptyState icon="📝" title="No posts yet">
              Say hi to your followers — <Link to="/social">write your first post</Link>.
            </EmptyState>
          ) : (
            <div className="stack">
              {posts.map((card) => (
                <SocialPostCard key={card.post.id} card={card}
                  onRemoved={(id) => setPosts((list) => list?.filter((entry) => entry.post.id !== id) ?? list)} />
              ))}
            </div>
          )
      ) : tab === 'photos' ? (
        postsFailed ? postsAgain : <PhotoGrid posts={posts} listings={data?.listings ?? null} />
      ) : !data ? (
        <SkelGrid n={4} />
      ) : tab === 'listings' ? (
        data.listings.length === 0 ? (
          <EmptyState icon="✦" title="You haven't listed anything yet">
            <Link to="/sell" className="btn" style={{ marginTop: 10 }}>List your first item</Link>
          </EmptyState>
        ) : (
          <div className="grid">
            {data.listings.map((listing) => (
              <Link key={listing.id} to={`/listing/${listing.id}`} className={`card card--link${listing.affiliate ? ' is-affiliate' : ''}`}>
                <Thumb seed={listing.id} label={listing.title} photo={leadPhoto(listing)}>
                  <div className="thumb__badges">
                    <span className="badge badge--solid">{factsOf(listing).condition}</span>
                    <span className={`badge badge--${listing.status === 'active' ? 'ok' : 'warn'}`}>{listing.status}</span>
                  </div>
                </Thumb>
                <div className="listing__body">
                  <span className="listing__title">{listing.title}</span>
                  <span className="pricerow">
                    <span className="listing__price">{formatMoney(listing.priceMinor, listing.currency)}</span>
                    <EarnPill amountMinor={earnOf(listing)} currency={listing.currency} />
                  </span>
                  <span className="faint">{listing.viewCount} view{listing.viewCount === 1 ? "" : "s"} · {listing.likeCount} saved</span>
                </div>
              </Link>
            ))}
          </div>
        )
      ) : tab === 'sales' ? (
        (tab === 'sales' ? data.sales : data.orders).length === 0 ? (
          <EmptyState icon="◫" title={tab === 'sales' ? 'No sales yet' : 'No purchases yet'}>
            {tab === 'sales'
              ? 'Orders placed with you show up here, with anything needing an answer.'
              : 'Anything you buy shows up here with its tracking.'}
          </EmptyState>
        ) : (
          <div className="card table-scroll">
            <table className="table">
              <thead>
                <tr><th>Item</th><th>Qty</th><th>Total</th><th>Tracking</th><th>Payment</th><th>Protection</th><th>Ordered</th></tr>
              </thead>
              <tbody>
                {(tab === 'sales' ? data.sales : data.orders).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link to={`/order/${order.id}`} style={{ color: 'var(--accent-text)', fontWeight: 550 }}>
                        {order.itemName}
                      </Link>
                    </td>
                    <td>{order.quantity}</td>
                    <td>{formatMoney(orderTotalMinor(order), order.currency)}</td>
                    <td><span className="badge">{labelFor(order.stage)}</span></td>
                    <td>
                      <span className={`badge badge--${order.paymentStatus === 'paid' ? 'ok' : 'warn'}`}>
                        {order.paymentStatus.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td><span className={`badge badge--${order.hold.state === 'held' ? 'ok' : ''}`}>{order.hold.state}</span></td>
                    <td className="faint">{timeAgo(order.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : data.following.length === 0 ? (
        <EmptyState icon="☆" title="Not following anyone yet">
          Follow sellers and their listings surface first in your feed.
        </EmptyState>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          {data.following.map((seller) => (
            <article key={seller.id} className="card card--pad row">
              <Avatar name={seller.storefrontName} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="card__title">{seller.storefrontName}</div>
                <LevelChip tag={seller.level} />
                <span className="faint">{seller.dispatchRegion} · {seller.followerCount} {seller.followerCount === 1 ? 'follower' : 'followers'}</span>
              </div>
              <TrustBadge score={seller.trustScore} tier={seller.tier} />
            </article>
          ))}
        </div>
      )}
      </div>
      </div>
    </main>
  );
}

/**
 * Your own page, as distinct from your shop's.
 *
 * A buyer is somebody a seller decides whether to deal with, so the page at
 * `/<your username>` is worth as much care as a storefront — and gets the same
 * three controls. Kept apart from the shop's on purpose: an account can be
 * both, and they are two different faces.
 */
/** How the app looks on this device: for now, how big its text is. */
function DisplaySettings() {
  const [size, setSize] = useState<TextSize>(readTextSize);
  return (
    <div className="card card--pad form" style={{ marginBottom: 16 }}>
      <h2 style={{ margin: 0 }}>Display</h2>
      <p className="muted" style={{ margin: 0 }}>Text size on this device.</p>
      <div className="seg" role="radiogroup" aria-label="Text size">
        {TEXT_SIZES.map((option) => (
          <button key={option.value} type="button" role="radio" aria-checked={size === option.value}
            className={size === option.value ? 'is-on' : undefined}
            onClick={() => { setTextSize(option.value); setSize(option.value); }}>
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Whether other people see the whole name or only the first. Saved as it is ticked. */
function NameSettings() {
  const { user, refresh } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;
  const on = user.fullName != null;
  const name = fullNameOf(user);

  async function change(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      await api.saveProfile({ firstNameOnly: next });
      await refresh();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card--pad form" id="name" style={{ marginBottom: 16 }}>
      <h2 style={{ margin: 0 }}>Your name</h2>
      <p className="muted" style={{ margin: 0 }}>{name}</p>
      <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer' }}>
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => void change(e.target.checked)}
          style={{ width: 20, height: 20, flex: 'none' }} />
        <span>Show only my first name</span>
      </label>
      <p className="faint" style={{ margin: 0 }} role="status">
        {busy ? 'Saving…' : <>Other people see <b>{on ? user.displayName : name}</b>{on ? '.' : `. Tick this and they see ${firstNameOf(name)}.`}</>}
      </p>
      <p className="faint" style={{ margin: 0 }}>
        Your username and shop name stay as they are. A seller still sees the name on your delivery address.
      </p>
      {error && <p className="notice notice--error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}

function MyPageSettings() {
  const { user, refresh } = useSession();
  const [bio, setBio] = useState(user?.bio ?? '');
  const [photoUrl, setPhotoUrl] = useState(user?.photoUrl ?? '');
  const [coverUrl, setCoverUrl] = useState(user?.coverUrl ?? '');
  /** Pictures picked here and not saved are deleted when this closes. */
  const pictures = useDraftUploads();
  const [tags, setTags] = useState<string[]>(user?.tags ?? []);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;

  async function save() {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      await api.saveProfile({ bio: bio.trim(), photoUrl, coverUrl, tags });
      await refresh();
      setFlash('Saved.');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card card--pad form" style={{ marginBottom: 16 }}>
      <h2 style={{ margin: 0 }}>Your page</h2>
      <p className="faint" style={{ marginTop: 0 }}>
        What a seller sees when they look you up before shipping to you.
        {user.username && (
          <> It is at <Link to={`/${user.username}`}>/{user.username}</Link>.</>
        )}
      </p>

      <PictureField uploads={pictures} label="Profile photo" shape="square" value={photoUrl} onChange={setPhotoUrl}
        hint="A clear, square picture of you works best." />

      <PictureField uploads={pictures} label="Cover photo" shape="wide" value={coverUrl} onChange={setCoverUrl}
        hint="The wide banner across the top of your page." />

      <label className="field">
        <span>About you</span>
        <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3}
          placeholder="What you collect, what you are hunting for." />
      </label>

      <TagInput value={tags} onChange={setTags}
        hint="Short facts about you, like Gunpla, Mumbai or pays fast." fullHint="Six tags is the most a page shows." />

      {flash && <p className="notice notice--ok">{flash}</p>}
      {error && <ErrorNotice message={error} />}

      <button className="btn" style={{ justifySelf: 'start' }} disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save your page'}
      </button>
    </div>
  );
}

/**
 * The username on your own profile.
 *
 * Its own thing, and not the shop's: an account is addressed at `/username`
 * and messaged at `@username`, and running a shop gives that shop a second
 * address rather than replacing this one. Accounts made before handles existed
 * have none, so this is also where the gap gets closed.
 */
function UsernameSettings() {
  const { user, refresh } = useSession();
  const [draft, setDraft] = useState(user?.username ?? '');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user) return null;

  // The same rules the server enforces, checked while it is being typed.
  const problem = checkUsername(draft);
  const suggestion = suggestUsername(user.displayName);
  const unchanged = draft.trim().toLowerCase() === (user.username ?? '');

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFlash(null);
    setError(null);
    try {
      const result = await api.setUsername(draft.trim().toLowerCase());
      await refresh();
      setFlash(`You are @${result.username}.`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save that username.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ maxWidth: 560 }}>
      <form className="card card--pad form" onSubmit={save}>
        <label className="field">
          <span>Your username</span>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value.toLowerCase())}
            placeholder={suggestion}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
          />
          <span className="field__hint">
            {problem ? (
              USERNAME_PROBLEMS[problem]
            ) : (
              <>Your page is <code>/{draft.trim()}</code> and people message you at <code>@{draft.trim()}</code>.</>
            )}
          </span>
        </label>

        {flash && <p className="notice notice--ok">{flash}</p>}
        {error && <ErrorNotice message={error} />}

        <button type="submit" className="btn" style={{ justifySelf: 'start' }}
          disabled={busy || problem !== null || unchanged}>
          {busy ? 'Saving…' : user.username ? 'Change username' : 'Claim username'}
        </button>
      </form>

      <div className="card card--pad stack">
        <span className="card__title">Your addresses</span>
        <dl className="kv">
          <dt>You</dt>
          <dd>{user.username ? <Link to={`/${user.username}`}>@{user.username}</Link> : 'Not picked yet'}</dd>
        </dl>
        <dl className="kv">
          <dt>Your shop</dt>
          <dd>
            {user.sellerProfile?.username ? (
              <Link to={`/${user.sellerProfile.username}`}>@{user.sellerProfile.username}</Link>
            ) : user.sellerProfile ? (
              <Link to="/shop?tab=storefront#settings">Set one in the storefront editor</Link>
            ) : (
              <Link to="/shop">No storefront yet</Link>
            )}
          </dd>
        </dl>
        <p className="faint">
          Two separate addresses, and messages to each are separate conversations — so a question for the
          shop does not land in the same thread as a message to you.
        </p>
      </div>
    </div>
  );
}

/** Everything this account has posted a picture of, as a tight square grid. */
function PhotoGrid({ posts, listings }: { posts: PostCard[] | null; listings: ActivityResponse['listings'] | null }) {
  if (posts === null || listings === null) return <SkelGrid n={6} />;
  const photos = [
    ...posts.filter((card) => card.post.photoUrl)
      .map((card) => ({ key: card.post.id, url: card.post.photoUrl!, to: card.listing ? `/listing/${card.listing.id}` : null })),
    ...listings.flatMap((listing) => listing.photos.filter((photo) => photo.url)
      .map((photo, index) => ({ key: `${listing.id}-${index}`, url: photo.url, to: `/listing/${listing.id}` }))),
  ];
  if (photos.length === 0) {
    return <EmptyState icon="📸" title="No photos yet">Photos from your posts and listings land here.</EmptyState>;
  }
  return (
    <div className="photogrid">
      {photos.map((photo) => photo.to ? (
        <Link key={photo.key} to={photo.to} className="photogrid__cell"><img src={photo.url} alt="" loading="lazy" /></Link>
      ) : (
        <span key={photo.key} className="photogrid__cell"><img src={photo.url} alt="" loading="lazy" /></span>
      ))}
    </div>
  );
}

type SavedView = 'items' | 'shops';

const STORE_KIND_TAG: Record<SavedStoreKind, string> = { shop: 'Shop', forwarder: 'Forwarder', artist: 'Artist' };

/**
 * Everything saved, in one place: items saved with the heart in Buy, and the
 * shops, forwarders and artists saved from their pages. Two tabs, Items and
 * Shops, each with its count, so neither hides the other.
 */
function SavedItems() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const view: SavedView = params.get('saved') === 'shops' ? 'shops' : 'items';
  const setView = (next: SavedView) => setParams((current) => {
    const copy = new URLSearchParams(current);
    if (next === 'items') copy.delete('saved'); else copy.set('saved', next);
    return copy;
  }, { replace: true });
  const [items, setItems] = useState<(FeedListing & { gone: boolean })[] | null>(null);
  const [stores, setStores] = useState<SavedStoreCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<SavedStoreKind | 'all'>('all');
  useEffect(() => {
    void api.saved().then((result) => setItems(result.listings))
      .catch((err: unknown) => setError(err instanceof ApiRequestError ? err.message : 'Could not load your saves.'));
  }, []);
  const [storesFailed, setStoresFailed] = useState(false);
  const loadStores = () => {
    setStoresFailed(false);
    void api.savedStores().then((result) => setStores(result.stores)).catch(() => setStoresFailed(true));
  };
  useEffect(loadStores, []);

  async function unsave(store: SavedStoreCard) {
    setStores((list) => list?.filter((entry) => entry.key !== store.key) ?? list);
    noteStoreSaved(store.key, false);
    try {
      await api.toggleSavedStore(store.kind, store.ownerId, false);
      toast(`${store.name} removed from your saves.`, 'ok');
    } catch (err) {
      setStores((list) => list && [store, ...list].sort((a, b) => b.savedAt.localeCompare(a.savedAt)));
      noteStoreSaved(store.key, true);
      toast(err instanceof ApiRequestError ? err.message : 'Could not remove it.', 'error');
    }
  }

  const kinds = SAVED_STORE_KINDS.filter((entry) => stores?.some((store) => store.kind === entry));
  const shown = (stores ?? []).filter((store) => kind === 'all' || store.kind === kind);
  const now = Date.now();
  return (
    <div className="stack">
      <div className="savedtabs">
        <SegPill label="What you saved" value={view} onChange={setView}
          options={[{ id: 'items', label: 'Items', count: items?.length }, { id: 'shops', label: 'Shops', count: stores?.length }]} />
      </div>
      {view === 'items' ? (
        error ? <ErrorNotice message={error} />
          : !items ? <SkelGrid n={4} />
          : items.length === 0 ? (
            <EmptyState icon="♥" title="Nothing saved yet">
              Tap the heart on anything in <Link to="/">Buy</Link> to keep it here.
            </EmptyState>
          ) : (
            <div className="grid qgrid">
              {items.map((listing) => (
                <div key={listing.id} className={listing.gone ? 'is-gone' : undefined}>
                  <LootCard listing={{ ...listing, rarity: listingRarity(listing, now) }} />
                </div>
              ))}
            </div>
          )
      ) : storesFailed ? <LoadFailed what="your saved shops" onRetry={loadStores} /> : !stores ? <SkelRows n={3} /> : stores.length === 0 ? (
        <EmptyState icon="♥" title="No shops saved yet">
          Tap the heart on a shop, a <Link to="/services/forwarder">forwarder</Link> or
          an <Link to="/services/artist">artist</Link> to keep them here.
        </EmptyState>
      ) : (
        <>
          {kinds.length > 1 && (
            <div className="chips chips--tight" role="radiogroup" aria-label="Show">
              {(['all', ...kinds] as const).map((entry) => (
                <button key={entry} type="button" role="radio" aria-checked={kind === entry}
                  className={`chip${kind === entry ? ' is-on' : ''}`} onClick={() => setKind(entry)}>
                  {entry === 'all' ? 'All' : `${STORE_KIND_TAG[entry]}s`}
                </button>
              ))}
            </div>
          )}
          <ul className="savedshops">
            {shown.map((store) => (
              <li key={store.key} className={`savedshop${store.gone ? ' is-gone' : ''}`}>
                <Link to={store.link} className="savedshop__main">
                  {store.photoUrl
                    ? <img className="savedshop__face" src={store.photoUrl} alt="" loading="lazy" />
                    : <Avatar name={store.name} size={46} />}
                  <span className="savedshop__text">
                    <span className="savedshop__name">
                      <strong>{store.name}</strong>
                      <span className={`savedshop__kind savedshop__kind--${store.kind}`}>{STORE_KIND_TAG[store.kind]}</span>
                    </span>
                    <span className="faint savedshop__line">
                      {store.gone ? 'Not taking orders right now'
                        : [store.handle && `@${store.handle}`, store.place, store.line].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </Link>
                <button type="button" className="savedshop__heart" aria-label={`Remove ${store.name} from your saves`}
                  title="Remove from saves" onClick={() => void unsave(store)}>
                  <Icon name="heart" size={18} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** People and shops you blocked, each one tap from being let back in. */
function BlockedList() {
  const toast = useToast();
  const [rows, setRows] = useState<BlockedRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void api.blocked().then((result) => setRows(result.blocked)).catch(() => setFailed(true));
  };
  useEffect(load, []);
  async function unblock(row: BlockedRow) {
    try {
      await api.unblock(row.id);
      setRows((current) => current?.filter((entry) => entry.id !== row.id) ?? current);
      toast(`${row.name} unblocked.`, 'ok');
    } catch (err) {
      toast(err instanceof ApiRequestError ? err.message : 'Could not unblock.', 'error');
    }
  }
  return (
    <section className="card card--pad stack" style={{ marginTop: 18 }}>
      <span className="card__title">Blocked people and shops</span>
      <p className="faint" style={{ margin: 0 }}>Blocking someone blocks their shop too. Neither of you can message the other.</p>
      {failed ? <LoadFailed what="who you blocked" onRetry={load} /> : !rows ? <SkelRows n={2} /> : rows.length === 0 ? <p className="muted">You have not blocked anyone.</p> : (
        <ul className="followlist">
          {rows.map((row) => (
            <li key={row.id} className="followlist__row">
              <Avatar name={row.name} size={34} />
              <span style={{ flex: 1 }}>
                <strong>{row.name}</strong>
                <span className="faint">
                  {row.handle && `@${row.handle}`}{row.shop && ` · shop: ${row.shop.name}`}
                </span>
              </span>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => void unblock(row)}>Unblock</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** People the shop keeps out - fully or in part - each one a tap from changing. */
function RestrictedList() {
  const [rows, setRows] = useState<ShopBanRow[] | null>(null);
  const [editing, setEditing] = useState<ShopBanRow | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    void api.shopBans().then((result) => setRows(result.bans)).catch(() => setFailed(true));
  };
  useEffect(load, []);
  return (
    <section id="restricted" className="card card--pad stack" style={{ marginTop: 18 }}>
      <span className="card__title">Restricted from your shop</span>
      <p className="faint" style={{ margin: 0 }}>
        People you keep out of buying, messaging or commenting. Restrict someone from their customer card or from your chat with them.
      </p>
      {failed ? <LoadFailed what="who you restricted" onRetry={load} /> : !rows ? <SkelRows n={2} /> : rows.length === 0 ? <p className="muted">Nobody is restricted.</p> : (
        <ul className="followlist">
          {rows.map((row) => (
            <li key={row.userId} className="followlist__row">
              <Avatar name={row.name} size={34} />
              <span style={{ flex: 1 }}>
                <strong>{row.name}</strong>{' '}
                <span className={`badge ${isFullBan(row.scopes) ? 'badge--danger' : 'badge--warn'}`} style={{ width: 'fit-content', justifySelf: 'start', alignSelf: 'flex-start' }}>
                  {isFullBan(row.scopes) ? 'Banned' : 'Partly restricted'}
                </span>
                <span className="faint" style={{ display: 'block' }}>
                  {row.handle && `@${row.handle} · `}No {row.scopes.map((scope) => BAN_SCOPE_LABELS[scope].toLowerCase()).join(', ')}
                  {row.reason && ` · “${row.reason}”`}
                </span>
              </span>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(row)}>Change</button>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <RestrictDialog userId={editing.userId} name={editing.name} onClose={() => setEditing(null)} onDone={load} />
      )}
    </section>
  );
}

/**
 * Deleting the account, by its owner. Who it is is asked again, and the
 * server refuses - saying why - while the account owes anybody, or a dispute
 * is open. What is still owed to them they may give up, once told. Orders stay with the other side of each trade; listings, lots and
 * posts go.
 */
function DeleteAccount() {
  const { user, signOut, googleClientId } = useSession();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What they would lose by going now, and whether they said that is fine. */
  const [losing, setLosing] = useState<string | null>(null);
  const [giveUp, setGiveUp] = useState(false);

  async function submit(proof: OwnerProof) {
    setBusy(true);
    setError(null);
    try {
      await api.deleteAccount(giveUp ? { ...proof, giveUp } : proof);
      await signOut().catch(() => undefined);
      navigate('/', { replace: true });
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'would_give_up') setLosing(err.message);
      else setError(err instanceof ApiRequestError ? err.message : 'Could not delete the account. Try again.');
      setBusy(false);
    }
  }

  function close() {
    setOpen(false);
    setPassword('');
    setError(null);
    setLosing(null);
    setGiveUp(false);
  }

  const loss = losing && (
    <div className="notice" role="alert">
      <p style={{ margin: 0 }}>{losing}</p>
      <label className="tick" style={{ marginTop: 8 }}>
        <input type="checkbox" checked={giveUp} onChange={(e) => setGiveUp(e.target.checked)} />
        <span>I understand, and I give this up</span>
      </label>
    </div>
  );

  return (
    <>
    <section className="card card--pad stack" style={{ marginTop: 18 }}>
      <span className="card__title">Your data</span>
      <p className="faint" style={{ margin: 0 }}>
        What your account holds and took part in - profile, listings, orders, studio work, messages, posts, reviews - as one file.
      </p>
      <a className="btn btn--ghost" style={{ justifySelf: 'start' }} href={api.exportUrl} download>Download my data</a>
    </section>

    <section className="card card--pad stack" style={{ marginTop: 18 }}>
      <span className="card__title">Delete your account</span>
      <p className="faint" style={{ margin: 0 }}>
        Your listings, lots and posts are deleted with it. Comments and reviews you left on other people's pages stay,
        without your name. Orders and chats stay with the person on the other side. This cannot be undone.
      </p>
      {!open ? (
        <button type="button" className="btn btn--danger" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}>
          Delete my account…
        </button>
      ) : googleClientId ? (
        <div className="stack">
          {loss}
          {error && <ErrorNotice message={error} />}
          <ConfirmGoogle clientId={googleClientId} label={busy ? 'Deleting…' : 'Delete it for good'} danger disabled={busy || Boolean(losing && !giveUp)} onCredential={(credential) => void submit({ credential })} />
          <button type="button" className="btn btn--quiet" style={{ justifySelf: 'start' }} onClick={close}>
            Keep my account
          </button>
        </div>
      ) : !user?.hasPassword ? <NeedsPassword to="delete your account" /> : (
        <form className="form" onSubmit={(event) => { event.preventDefault(); void submit({ password }); }}>
          <label className="field">
            <span>Your password, to confirm</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password" required />
          </label>
          {loss}
          {error && <ErrorNotice message={error} />}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn--danger" disabled={busy || !password || Boolean(losing && !giveUp)}>
              {busy ? 'Deleting…' : 'Delete it for good'}
            </button>
            <button type="button" className="btn btn--quiet" onClick={close}>
              Keep my account
            </button>
          </div>
        </form>
      )}
    </section>
    </>
  );
}

/**
 * Moving the account to another email. A code goes to the new address and
 * nothing changes until it comes back; the old address is told afterwards.
 */
function EmailSettings({ verify }: { verify: ReturnType<typeof useVerifyStatus> }) {
  const { user, refresh, googleClientId } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  async function start(proof: OwnerProof) {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      const result = await api.startEmailChange(email, proof);
      setSentTo(result.sentTo);
      setPassword('');
      if (result.devCode) setCode(result.devCode);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not send the code.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.confirmEmailChange(code);
      await refresh();
      setFlash(`Your email is now ${sentTo}.`);
      void verify.reload();
      setSentTo(null);
      setEmail('');
      setCode('');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not change the email.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card card--pad stack" style={{ marginTop: 18, maxWidth: 560 }}>
      <span className="card__title">Your email</span>
      <p className="faint" style={{ margin: 0 }}>Now <b>{user.email}</b>. {googleClientId ? 'Receipts and updates go here. You still sign in with the same Google account if you change it.' : 'Sign-in, reset codes and receipts go here.'}</p>
      <EmailConfirm status={verify.status} onChanged={verify.setStatus} />
      {sentTo === null && !googleClientId && !user.hasPassword ? <NeedsPassword to="change your email" /> : sentTo === null ? (
        <form className="form" onSubmit={(event) => { event.preventDefault(); if (!googleClientId) void start({ password }); }}>
          <label className="field">
            <span>New email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
          </label>
          {!googleClientId && <label className="field">
            <span>Your password, to confirm</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>}
          {flash && <p className="notice notice--ok">{flash}</p>}
          {error && <ErrorNotice message={error} />}
          {googleClientId ? (
            <ConfirmGoogle clientId={googleClientId} label={busy ? 'Sending…' : 'Send a code to it'} disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())}
              onCredential={(credential) => void start({ credential })} />
          ) : (
            <button type="submit" className="btn" style={{ justifySelf: 'start' }} disabled={busy || !email || !password}>
              {busy ? 'Sending…' : 'Send a code to it'}
            </button>
          )}
        </form>
      ) : (
        <form className="form" onSubmit={confirm}>
          <p className="notice notice--info" role="status">We sent a code to <b>{sentTo}</b>.</p>
          <label className="field">
            <span>Code from the email</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code" required />
          </label>
          {error && <ErrorNotice message={error} />}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="submit" className="btn" disabled={busy || code.length !== 6}>{busy ? 'Saving…' : 'Change my email'}</button>
            <button type="button" className="btn btn--quiet" onClick={() => { setSentTo(null); setCode(''); setError(null); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
