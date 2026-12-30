import { OfflineBar } from './components/OfflineBar';
import { isProActive, proDaysLeft } from '@shared/billing';
import { notePath } from './cameFrom';
import { type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { FloatingCalc } from './components/FloatingCalcFab';
import { Notifications } from './components/Notifications';
import { ScrollBars } from './components/ScrollBars';
import { ScrollManager } from './components/ScrollManager';
import { TabBar, tabFor, type TabId } from './components/TabBar';
import { PageTitle } from './components/PageTitle';
import { ViewportSync } from './components/ViewportSync';
import { Avatar, ErrorNotice, Icon, Modal } from './components/ui';
import type { IconName } from './components/Icon';
import { createPortal } from 'react-dom';
import { fullyVerified } from '@shared/verification';
import { api, messageOf } from './api';
import { VoicePicker } from './components/SocialVoice';
import { useSession } from './session';
import { DriveWelcome, rememberDriveWelcome } from './components/DriveWelcome';
import { VerifyNudge, VerifyPrompt } from './components/VerifyNudges';
import { inviteCodeFor } from './components/inviteCode';
import { onOpenSearch } from './openSearch';
import { setPhotoQuery } from './photoQuery';
import { PageLoading } from './components/Feedback';
import { TopStrip } from './components/TopStrip';
import { reducedMotion, setMotion, useReducedMotion } from './motion';
import { SiteFooter } from './components/Trust';
import { onDemand } from './onDemand';
import { ErrorBoundary } from './components/ErrorBoundary';

/** The sign-in sheet, fetched the first time somebody needs it. */
const AuthModal = onDemand(() => import('./pages/AuthPage').then((module) => module.AuthModal), 'box');
/** Drawn only now and then, so not part of what every page waits for. */
const MarketSearch = onDemand(() => import('./components/MarketSearch').then((module) => module.MarketSearch), 'box');
const StandingBanner = onDemand(() => import('./components/StandingBanner').then((module) => module.StandingBanner), 'quiet');
const PendingReviewsPrompt = onDemand(() => import('./components/PendingReviewsPrompt').then((module) => module.PendingReviewsPrompt), 'quiet');
const ArrivalPrompt = onDemand(() => import('./components/ArrivalPrompt').then((module) => module.ArrivalPrompt), 'quiet');

/**
 * Persistent chrome: brand, search, the cart and who you are.
 *
 * Search and "+ Sell" stay reachable from every page - the Xianyu pattern
 * where listing something is never more than one tap away.
 */
// A forum's hero opens in this colour (see .forumhero), so the phone's status
// bar takes it too rather than the Social tab's pink.
const FORUM_STATUS = '#C627CB';

/**
 * The first thing a keyboard reaches: past the header's links straight to the
 * page (WCAG 2.4.1). Hidden until focused. Each page draws its own <main>, so
 * it is found when pressed rather than named by id.
 */
function SkipLink() {
  return (
    <a href="#main" className="skiplink" onClick={(event) => {
      const main = document.querySelector<HTMLElement>('main:not([aria-hidden="true"])');
      if (!main) return;
      event.preventDefault();
      if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
      main.focus();
      main.scrollIntoView({ block: 'start' });
    }}>Skip to content</a>
  );
}

export function AppShell() {
  const { user, warning, sessionsInsecure, missingContainers, dataPerWorker, testEnvironment, signOut, authPrompt, closeAuth, promptAuth } = useSession();
  const isStaff = Boolean(user?.capabilities?.isAdmin);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const query = params.get('q') ?? '';
  const [searching, setSearching] = useState(false);
  const { pathname, search: locationSearch } = useLocation();
  // Noted after the screen has drawn, so the screen can still read where the reader came from.
  useEffect(() => { notePath(pathname, locationSearch); }, [pathname, locationSearch]);
  // A signed-out visitor on a members-only social screen gets the locked page,
  // which has no social header of its own: the marketplace header stays, so
  // the logo, search and Log in are still there. A shared post is public and
  // brings its own header either way.
  const guestWall = !user && !pathname.startsWith('/social/p/');
  const social = (pathname.startsWith('/social') || pathname.startsWith('/messages/')) && !guestWall;
  // A room you write in: the tab bar steps aside for the bar you write from.
  const room = (pathname.startsWith('/social/c/') || pathname.startsWith('/messages/')) && !guestWall;

  // A test site is kept out of search results, so nobody finds it instead of
  // the real one. Added once the health check names the environment.
  useEffect(() => {
    if (!testEnvironment) return;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, [testEnvironment]);

  useInviteParam();
  // The invite code goes on every link this person shares; ask for it early
  // so the share sheet never waits on it.
  useEffect(() => { void inviteCodeFor(user?.id); }, [user?.id]);

  // Each section's header carries that section's hue, the same one its pill
  // in the tab bar does; a page outside the six reads as Shop, as the bar does.
  const tone = tabFor(pathname).id;
  // Before paint: Safari picks its status bar colour from the first frame it
  // sees, so a frame in the wrong tone sticks. (public/boot/tone.js sets the first
  // page's tone before any of this loads.)
  useLayoutEffect(() => {
    document.documentElement.dataset.tone = tone;
    // The phone's own status bar takes the header's colour, so the header
    // reads as running to the very top of the screen. A new tag rather than
    // a changed one: Safari does not always notice an edited theme-color.
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = pathname.startsWith('/social/f/') ? FORUM_STATUS : TONE_STATUS[tone];
    document.querySelectorAll('meta[name="theme-color"]').forEach((old) => old.remove());
    document.head.append(meta);
  }, [tone, pathname]);

  // The shop coach sends sellers here to search with a photo.
  useEffect(() => onOpenSearch(() => setSearching(true)), []);
  const closeSearch = useCallback(() => setSearching(false), []);
  const submitSearch = useCallback((term: string) => {
    setSearching(false);
    // On the catalogue a search narrows what is already filtered rather than
    // throwing the filters away; from anywhere else it starts fresh.
    const next = new URLSearchParams(pathname === '/' ? params : undefined);
    // Words replace a photo search rather than narrowing it.
    next.delete('photo');
    if (term) next.set('q', term);
    else next.delete('q');
    const suffix = next.toString();
    navigate(suffix ? `/?${suffix}` : '/');
  }, [navigate, params, pathname]);
  /** A photo search starts the catalogue afresh: the photo is the whole question. */
  const searchPhoto = useCallback((dataUrl: string, original: Blob) => {
    setSearching(false);
    navigate(`/?photo=${setPhotoQuery(dataUrl, original).id}`);
  }, [navigate]);

  return (
    // The social screens bring their own header - one gradient block with the
    // brand, the bell and you on it - so the marketplace one steps aside there.
    <div className={`shell shell--tabbed${social ? ' shell--social' : ''}${room ? ' shell--room' : ''}`}>
      {/* The colour under the clock, and what Safari reads for its status bar. */}
      <TopStrip name={pathname.startsWith('/social/f/') ? `${tone}-forum` : tone} />
      <SkipLink />
      <PageTitle />
      <ScrollManager />
      <ScrollBars />
      <ViewportSync />
      <header className="nav">
        <span className="nav__pattern" aria-hidden="true" />
        <NavLink to="/" className="brand" aria-label="Figmark home">
          <span className="brand__mark" aria-hidden="true" />
          <span className="brand__name">Figmark</span>
        </NavLink>

        {/* Buy, sell and social moved to the tab bar; what belongs up here is
            the things that are not a section - search, who you are, and the
            way out. */}
        <nav className="nav__links">
          {/* Development shares the code and the look of the real site, so the
              header says which one this is, in a word, on every page. */}
          {testEnvironment && (
            <span className="navenv" role="note"
              aria-label={`${testEnvironment}: a test site with test data. Nothing here is real.`}
              title="A test site with test data. Nothing here is real.">DEV</span>
          )}
          {/* The social tab's search, with items in it: a glass icon that
              opens the search sheet, marked while a search is on. */}
          <button type="button" className={`navsearch${query || params.get('photo') ? ' is-set' : ''}`} onClick={() => setSearching(true)}
            aria-label={query ? `Searching for ${query}. Change the search` : 'Search items, shops, people and forums'}>
            <Icon name="search" size={18} />
          </button>
          {/* The cart: every Buy not yet paid or booked. Forwarders, which
              used to sit here, are under Services now. Discover is the
              community side, so it carries Social's green switch instead. */}
          {user && (pathname === '/discover'
            ? <span className="nav__voice"><VoicePicker size={34} switchOnly /></span>
            : <CartButton />)}
          {/* Before the avatar, because it is about you rather than about the
              app, and because that is where a thumb already goes. */}
          {user && <Notifications />}
          {/* A guest sees the same bell, locked, and a way in where the avatar goes. */}
          {!user && (
            <div className="bell">
              <button type="button" className="bell__button" aria-label="Notifications - sign in to see them"
                onClick={() => promptAuth('Sign in to see your notifications.')}>
                <Icon name="bell" size={18} />
              </button>
            </div>
          )}
          {user ? (
            <ProfileMenu name={user.displayName} onSignOut={signOut} />
          ) : (
            <button type="button" className="btn btn--sm navlogin" onClick={() => promptAuth(undefined, 'signin')}>Log in</button>
          )}
        </nav>
      </header>
      {/* Not a dialog: browsing needs no verification, so the reminder waits up here.
          The social screens' headers run to the top of the screen, so there it
          sits under the social header instead (see SocialPage). */}
      {!social && <VerifyNudge />}
      {!social && (user?.tradePause || user?.standing?.warnings.length) && <Suspense fallback={null}><StandingBanner /></Suspense>}

      {isStaff && sessionsInsecure && (
        <div className="page page--notice">
          <p className="notice notice--error notice--standing">
            Sessions are signed with the development key published in this repository, so they can be
            forged. Set <code>AUTH_SESSION_SECRET</code> in the app settings before any real user data.
          </p>
        </div>
      )}

      {/* Setup problems are for the people running the site: a visitor is told
          nothing about how it is built or what is missing. */}
      {/* Staff act on other people's money: until two-factor is on, say so on every screen. */}
      {user?.mfaRequired && <StaffMfaNotice />}

      {/* A feature whose container does not exist fails on its own screen and
          nowhere else, which makes it look like a bug in that screen. Name it
          where every screen can see it. */}
      {isStaff && missingContainers.length > 0 && (
        <div className="page page--notice">
          <p className="notice notice--error notice--standing">
            The database is missing {missingContainers.length === 1 ? 'a container' : 'containers'}:{' '}
            <code>{missingContainers.join(', ')}</code>. Anything that reads {missingContainers.length === 1 ? 'it' : 'them'} will
            fail. Run <code>npm run azure:provision</code> to create {missingContainers.length === 1 ? 'it' : 'them'}.
          </p>
        </div>
      )}


      {/* Each worker has its own memory, so a tester's new account or item is
          there on one page load and gone on the next. Say so before it reads as a bug. */}
      {isStaff && dataPerWorker && (
        <div className="page page--notice">
          <p className="notice notice--warn notice--standing">
            This test server keeps its data in memory on each of its workers, so something you create can be
            missing on the next page load and is lost on restart. Point it at Cosmos DB for shared testing.
          </p>
        </div>
      )}

      {warning && (
        <div className="page page--notice">
          <p className="notice notice--info notice--standing">{warning}</p>
        </div>
      )}

      {/* Each screen is its own download (see main.tsx), fetched the first
          time it is opened; the chrome around it stays put meanwhile. */}
      <RouteFade>
        {/* A screen that fails takes only itself down: the tabs stay, and lead away from it. */}
        <ErrorBoundary at={pathname}>
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </RouteFade>

      {/* Who runs this and how to reach them, under every marketplace page.
          The social screens and chat rooms scroll forever, so not there. */}
      {!social && !room && <SiteFooter />}

      {user && <FloatingCalc />}

      <DriveWelcome />
      <TabBar />
      <OfflineBar />
      {searching && <Suspense fallback={null}><MarketSearch initial={query} onClose={closeSearch} onSubmit={submitSearch} onPhoto={searchPhoto} /></Suspense>}
      {authPrompt && <Suspense fallback={null}><AuthModal reason={authPrompt.reason} mode={authPrompt.mode} onClose={closeAuth} /></Suspense>}
      <VerifyPrompt />
      {user && <Suspense fallback={null}><PendingReviewsPrompt /><ArrivalPrompt /></Suspense>}
    </div>
  );
}

/**
 * The colour each section's header runs in, keyed in the stylesheet by
 * `data-tone` on the root. This is the phone's status bar under the clock, and
 * the same colour as the header's top edge (--top-rgb in the stylesheet), so
 * the two read as one block. public/boot/tone.js repeats the paths and
 * colours, to set the first page's tone before paint.
 */
const TONE_STATUS: Record<TabId, string> = {
  buy: '#B6FF2E',
  discover: '#8B2FC9',
  sell: '#177ACE',
  services: '#3A8C4E',
  social: '#FF3471',
  quests: '#C46A08',
};

/** Screens where the cart can have changed. */
const CART_MOVES = /^\/(listing|order|cart|purchases)(\/|$)/;

/**
 * The cart, with how many items are waiting in it.
 *
 * Re-counted on leaving a screen where an item can have joined it (Buy on a
 * listing) or left it (paid or booked on the order), not on every tap.
 */
function CartButton() {
  const { pathname } = useLocation();
  const [count, setCount] = useState(0);

  // Also re-counted when something is added without leaving the page (Add to cart).
  const [added, setAdded] = useState(0);
  useEffect(() => {
    const bump = () => setAdded((n) => n + 1);
    window.addEventListener('figmark:cart', bump);
    return () => window.removeEventListener('figmark:cart', bump);
  }, []);

  // A new number each time a screen that moves the cart is opened or left.
  const [seen, setSeen] = useState({ pathname, moves: 0 });
  if (seen.pathname !== pathname) {
    const moves = CART_MOVES.test(seen.pathname) || CART_MOVES.test(pathname);
    setSeen({ pathname, moves: seen.moves + (moves ? 1 : 0) });
  }

  useEffect(() => {
    let cancelled = false;
    void api.myItems()
      .then((result) => {
        if (cancelled) return;
        setCount(result.groups.reduce((total, group) => total + group.items.filter((item) => !item.placed).length, 0));
      })
      .catch(() => { /* A count that cannot load is simply not shown. */ });
    return () => { cancelled = true; };
  }, [seen.moves, added]);

  return (
    <NavLink to="/cart" className={({ isActive }) => `navcart${isActive ? ' is-active' : ''}`}
      aria-label={count > 0 ? `Cart, ${count} ${count === 1 ? 'item' : 'items'}` : 'Cart'}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2" />
        <circle cx="10" cy="20" r="1.3" />
        <circle cx="17" cy="20" r="1.3" />
      </svg>
      {count > 0 && <span className="navcart__dot">{count > 9 ? '9+' : count}</span>}
    </NavLink>
  );
}

/** The eight places one tap away, each in its own hue. */
const MENU_TILES: { to: string; label: string; icon: IconName; tone: string }[] = [
  { to: '/purchases', label: 'Purchases', icon: 'bag', tone: 'violet' },
  { to: '/wallet', label: 'Wallet', icon: 'wallet', tone: 'lime' },
  // `#tabs`: opens with the tabs pinned under the header and Saved first in the row.
  { to: '/me?tab=saved#tabs', label: 'Saves', icon: 'heart', tone: 'pink' },
  { to: '/me?tab=collection', label: 'Collection', icon: 'layers', tone: 'gold' },
  // Off the tab bar, which keeps four sections (TabBar's BAR_TABS); reached from here instead.
  { to: '/quests', label: 'Quests', icon: 'trophy', tone: 'gold' },
  { to: '/services', label: 'Services', icon: 'wrench', tone: 'aqua' },
  { to: '/social?view=messages', label: 'Messages', icon: 'message', tone: 'blue' },
  { to: '/disputes', label: 'Disputes', icon: 'scale', tone: 'coral' },
];

/**
 * The avatar opens who you are: a drawer from the right edge, led by the
 * account's member card (trust, deals, verified), then the places one tap
 * away, then settings and the way out. It slides back on the scrim, on
 * Escape, on the close button, or on a swipe to the right.
 */
export function ProfileMenu({ name, onSignOut }: { name: string; onSignOut: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const { signOutEverywhere, user, refresh } = useSession();
  // One Sign Out, and then the question of where: just here, or everywhere.
  const [choosing, setChoosing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [stuck, setStuck] = useState<string | null>(null);
  /** Stays open until it is done: on a shared phone, "signed out" must be true. */
  const leave = async (signOut: () => Promise<void>) => {
    setLeaving(true);
    setStuck(null);
    try {
      await signOut();
      setChoosing(false);
    } catch (err) {
      setStuck(`You are still signed in. ${messageOf(err, 'Could not sign out. Try again.')}`);
    } finally {
      setLeaving(false);
    }
  };
  const isPro = isProActive(user?.pro ?? null);
  // Only somebody who actually sells - a shop, a forwarder, or fees on the books - sees the Selling block;
  // being allowed to sell (verified) is not the same as having a store.
  const hasStore = Boolean(user?.sellerProfile || user?.forwarderProfile || user?.feeLock);
  const feeLocked = Boolean(user?.feeLock);
  const verified = user ? fullyVerified(user) : false;
  // Not every check finished, but an operator reviewed the account and opened
  // selling for it: that is not "unverified".
  const approved = !verified && Boolean(user?.capabilities?.canSell);
  const deals = (user?.buyerTrust.completedTransactions ?? 0) + (user?.sellerTrust.completedTransactions ?? 0);
  const trust = Math.round(Math.max(user?.buyerTrust.score ?? 0, user?.sellerTrust.score ?? 0));
  /* A score comes from ratings others gave, once revealed. Until the first one,
     the account is new rather than scored zero. */
  const rated = Boolean(user?.buyerTrust.computedAt || user?.sellerTrust.computedAt);
  const still = useReducedMotion();
  const panel = useRef<HTMLElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  // Mounted a beat past closing, so the drawer can slide back out.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) { setShown(true); return; }
    if (still) setShown(false);
  }, [open, still]);

  useEffect(() => setOpen(false), [pathname]);
  // The card reads the account as it is now: a verification approved, or a
  // deal completed, since this tab signed in shows the moment it is opened.
  useEffect(() => { if (open) void refresh(); }, [open, refresh]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', escape);
    // The page underneath holds still while the drawer is out.
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    closeBtn.current?.focus({ preventScroll: true });
    const back = trigger.current;
    return () => {
      document.removeEventListener('keydown', escape);
      root.style.overflow = before;
      back?.focus({ preventScroll: true });
    };
  }, [open]);

  // Swipe right to put it away: the drawer follows the finger, then either
  // goes or springs back. Vertical drags stay the list's own scroll.
  const drag = useRef<{ x: number; y: number; t: number; dx: number; on: boolean } | null>(null);
  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.pointerType === 'mouse') return;
    drag.current = { x: event.clientX, y: event.clientY, t: performance.now(), dx: 0, on: false };
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    const d = drag.current;
    const el = panel.current;
    if (!d || !el) return;
    const dx = event.clientX - d.x;
    const dy = event.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; }
      if (dx < 8) return;
      d.on = true;
      el.setPointerCapture(event.pointerId);
      el.classList.add('is-dragging');
    }
    d.dx = Math.max(0, dx);
    el.style.transform = `translateX(${d.dx}px)`;
    const scrim = el.previousElementSibling as HTMLElement | null;
    if (scrim) scrim.style.opacity = String(Math.max(0, 1 - d.dx / el.offsetWidth));
  };
  const onPointerUp = () => {
    const d = drag.current;
    const el = panel.current;
    drag.current = null;
    if (!d?.on || !el) return;
    el.classList.remove('is-dragging');
    const speed = d.dx / Math.max(1, performance.now() - d.t);
    const scrim = el.previousElementSibling as HTMLElement | null;
    if (d.dx > el.offsetWidth * 0.33 || speed > 0.5) {
      // Leave it where the finger let go; the slide out carries on from there.
      el.style.setProperty('--from', `${d.dx}px`);
      setOpen(false);
      return;
    }
    el.style.transform = '';
    scrim?.style.removeProperty('opacity');
  };

  // The member card leans toward the finger, and its foil catches the light.
  const tilt = (event: ReactPointerEvent<HTMLElement>) => {
    if (still) return;
    const box = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - box.left) / box.width;
    const py = (event.clientY - box.top) / box.height;
    event.currentTarget.style.setProperty('--px', px.toFixed(3));
    event.currentTarget.style.setProperty('--py', py.toFixed(3));
  };
  const untilt = (event: ReactPointerEvent<HTMLElement>) => {
    event.currentTarget.style.removeProperty('--px');
    event.currentTarget.style.removeProperty('--py');
  };

  const drawer = shown && createPortal(
    <div className="pmenu" data-state={open ? 'open' : 'closed'}>
      <div className="pmenu__scrim" aria-hidden="true" onClick={() => setOpen(false)} />
      <aside ref={panel} className="pmenu__panel" role="dialog" aria-modal="true" aria-label="Your account"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onAnimationEnd={(event) => {
          if (!open && event.target === event.currentTarget) {
            event.currentTarget.style.removeProperty('--from');
            setShown(false);
          }
        }}>
        <header className="pmenu__top">
          <span className="pmenu__grab" aria-hidden="true" />
          <span className="pmenu__title">Account</span>
          <button ref={closeBtn} type="button" className="pmenu__close" aria-label="Close" onClick={() => setOpen(false)}>
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="pmenu__body">
          <Link to="/me" className={`pmenu__card${isPro ? ' is-pro' : ''}`} onPointerMove={tilt} onPointerLeave={untilt}>
            <span className="pmenu__foil" aria-hidden="true" />
            <span className="pmenu__who">
              <span className="pmenu__ava"><Avatar name={name} size={40} /></span>
              <span className="pmenu__id">
                <span className="pmenu__brand">Figmark · {isPro ? 'Pro member' : 'Collector'}</span>
                <b>{name}</b>
                <small>{user?.username ? `@${user.username}` : 'View your page'}</small>
              </span>
              <span className="pmenu__chip" aria-hidden="true" />
            </span>
            <span className="pmenu__stats">
              <span title={rated ? undefined : 'Your trust score starts once a shop or buyer rates you'}><b>{rated ? trust : 'New'}</b><small>Trust</small></span>
              <span><b>{deals}</b><small>{deals === 1 ? 'Deal' : 'Deals'}</small></span>
              <span className={verified || approved ? 'is-ok' : 'is-todo'}>
                <b>{verified || approved ? <Icon name="check" size={13} /> : '—'}</b>
                <small>{verified ? 'Verified' : approved ? 'Approved' : 'Unverified'}</small>
              </span>
            </span>
          </Link>

          <Link to="/pro" className={`pmenu__pro${isPro ? ' is-on' : ''}`}>
            <Icon name="bolt" size={16} className="pmenu__probolt" />
            <span className="pmenu__protext">
              <b>{isPro ? `Pro · ${proDaysLeft(user?.pro ?? null)} days left` : 'Go Pro'}</b>
              <small>{isPro ? 'Add time, see your perks' : 'Loyalty cards · insights · bumps'}</small>
            </span>
            <Icon name="right" size={16} className="pmenu__go" />
          </Link>

          <nav className="pmenu__tiles" aria-label="Shortcuts">
            {MENU_TILES.map((tile, index) => (
              <Link key={tile.to} to={tile.to} className={`pmenu__tile hue-${tile.tone}`}
                style={{ '--i': index } as CSSProperties}>
                <span className="pmenu__well"><Icon name={tile.icon} size={20} /></span>
                {tile.label}
              </Link>
            ))}
          </nav>

          <section className="pmenu__group">
            <h3>Account</h3>
            <Link to="/me?tab=settings#settings" className="pmenu__row">
              <span className="pmenu__glyph hue-blue"><Icon name="settings" size={15} /></span>
              <span className="pmenu__label">
                Settings
                <small>Username, email, sign-in, display, blocked</small>
              </span>
              <Icon name="right" size={16} className="pmenu__go" />
            </Link>
          </section>

          <section className="pmenu__group">
            <h3>Buying</h3>
            <Link to="/shipping" className="pmenu__row">
              <span className="pmenu__glyph hue-lime"><Icon name="truck" size={15} /></span>
              <span className="pmenu__label">
                Shipping details
                <small>Where sellers send your parcels</small>
              </span>
              <Icon name="right" size={16} className="pmenu__go" />
            </Link>
          </section>

          {hasStore && (
            <section className="pmenu__group">
              <h3>Selling</h3>
              <Link to="/fees" className="pmenu__row">
                <span className="pmenu__glyph hue-gold"><Icon name="receipt" size={15} /></span>
                <span className="pmenu__label">Platform fees</span>
                {feeLocked ? <span className="badge badge--danger">Due</span> : <Icon name="right" size={16} className="pmenu__go" />}
              </Link>
              <Link to="/shop?tab=offers" className="pmenu__row">
                <span className="pmenu__glyph hue-pink"><Icon name="ticket" size={15} /></span>
                <span className="pmenu__label">Offers &amp; loyalty</span>
                <Icon name="right" size={16} className="pmenu__go" />
              </Link>
            </section>
          )}

          <section className="pmenu__group">
            <h3>This device</h3>
            {/* Stays open on a flip, so the change can be seen and undone. */}
            <button role="switch" type="button" aria-checked={still}
              className="pmenu__row" onClick={() => setMotion(still ? 'full' : 'reduced')}>
              <span className="pmenu__glyph hue-aqua"><Icon name="motion" size={15} /></span>
              <span className="pmenu__label">
                Reduce motion
                <small>{still ? 'Still and light on battery' : 'Full animation'}</small>
              </span>
              <span className="pmenu__switch" aria-hidden="true" />
            </button>
          </section>

          <section className="pmenu__group">
            <h3>Help</h3>
            <Link to="/learn" className="pmenu__row">
              <span className="pmenu__glyph hue-blue"><Icon name="book" size={15} /></span>
              <span className="pmenu__label">
                Learn
                <small>How to buy, sell and stay safe</small>
              </span>
              <Icon name="right" size={16} className="pmenu__go" />
            </Link>
            <Link to="/legal" className="pmenu__row">
              <span className="pmenu__glyph hue-violet"><Icon name="file" size={15} /></span>
              <span className="pmenu__label">Terms &amp; policies</span>
              <Icon name="right" size={16} className="pmenu__go" />
            </Link>
          </section>

          <button type="button" className="pmenu__out" onClick={() => { setOpen(false); setStuck(null); setChoosing(true); }}>
            <Icon name="logout" size={18} /> Sign out
          </button>
        </div>
      </aside>
    </div>,
    document.body,
  );

  return (
    <div className="pmenu__anchor">
      <button ref={trigger} type="button" className={`pmenu__btn${open ? ' is-open' : ''}`} aria-haspopup="dialog" aria-expanded={open}
        title={name} onClick={() => setOpen((now) => !now)}>
        <Avatar name={name} size={30} />
      </button>
      {drawer}
      {choosing && (
        <Modal title="Sign out" onClose={() => setChoosing(false)}>
          <div className="stack">
            <p className="muted" style={{ margin: 0 }}>
              Sign out of this device only, or of every phone and computer this account is signed in on?
            </p>
            <button type="button" className="btn" disabled={leaving} onClick={() => void leave(onSignOut)}>
              Sign out from this device
            </button>
            <button type="button" className="btn btn--danger" disabled={leaving} onClick={() => void leave(signOutEverywhere)}>
              Sign out from everywhere
            </button>
            <button type="button" className="btn btn--quiet" onClick={() => setChoosing(false)}>Cancel</button>
            {stuck && <ErrorNotice message={stuck} />}
          </div>
        </Modal>
      )}
    </div>
  );
}

/**
 * A page opened from a shared link carries the sharer's invite as `?i=`.
 *
 * The server counts the open for them, and a guest keeps the invite until
 * they sign up. Then the code comes off the address, so it is not copied on
 * by accident and does not count twice.
 */
function useInviteParam() {
  const [params] = useSearchParams();
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const code = params.get('i');

  useEffect(() => {
    // `/s/...` is about to become the page itself; count it once it has.
    if (!code || pathname.startsWith('/i/') || pathname.startsWith('/s/')) return;
    const item = pathname.match(/^\/listing\/([^/]+)$/);
    const handle = pathname.match(/^\/([A-Za-z0-9_.]+)$/);
    const page = item ? { t: 'item' as const, id: decodeURIComponent(item[1]!) }
      : handle ? { t: 'profile' as const, id: handle[1]! }
        : null;
    void api.openInvite(code, page, false, params.get('d')).then((opened) => {
      if (opened.drive && !opened.self) {
        rememberDriveWelcome({ inviter: opened.inviter.name, storeName: opened.drive.storeName, welcomeMinor: opened.drive.welcomeMinor, endsAt: opened.drive.endsAt });
      }
    }).catch(() => undefined);
    const rest = new URLSearchParams(params);
    rest.delete('i');
    rest.delete('d');
    const suffix = rest.toString();
    navigate(`${pathname}${suffix ? `?${suffix}` : ''}`, { replace: true, state });
    // Only the code arriving somewhere it can be counted is an event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, pathname.startsWith('/s/')]);
}

/** Set once the two-factor reminder is closed; back on the next visit. */
const MFA_NOTICE_HIDDEN_KEY = 'figmark.staffMfa.hidden';

/**
 * Operators and community managers without two-factor: staff actions are
 * refused until it is on, so the reminder comes back every visit - but it can
 * be closed for this one, rather than sitting over every screen.
 */
function StaffMfaNotice() {
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(MFA_NOTICE_HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (hidden) return null;

  function hide() {
    setHidden(true);
    try {
      sessionStorage.setItem(MFA_NOTICE_HIDDEN_KEY, '1');
    } catch {
      /* A private window: it comes back next page load, which is fine. */
    }
  }

  return (
    <div className="page page--notice">
      <p className="notice notice--warn notice--standing notice--closable">
        <span>Turn on two-factor sign-in to keep acting as staff. <Link to="/me?tab=settings#settings">Set it up</Link></span>
        <button type="button" className="notice__close" aria-label="Hide for now" onClick={hide}>✕</button>
      </p>
    </div>
  );
}

/**
 * A short cross-fade whenever the page changes, so moving between screens
 * reads as one app rather than a cut.
 *
 * Opacity only, played with the Web Animations API on the element that is
 * already there: no remount (a page keeps its state when only its id
 * changes), no transform (which would become the containing block for any
 * fixed bar inside the page and move it for the length of the fade), and
 * nothing at all on the first paint or under reduced motion.
 */
function RouteFade({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    // Home opened already drawn, so without its entrances; from here on they play.
    document.documentElement.removeAttribute('data-first');
    document.documentElement.removeAttribute('data-opening');
    const element = ref.current;
    if (!element || typeof element.animate !== 'function') return;
    if (reducedMotion()) return;
    element.animate([{ opacity: 0.001 }, { opacity: 1 }], { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [pathname]);
  return <div ref={ref} className="route-fade">{children}</div>;
}
