import { MayWriteToBuyers } from '../mayWrite';
import { CancelFlagBanner, FeeLockBanner, ProGate, ProOwnerProvider, usePrime, useProLocked } from '../components/Billing';
import { ProBadge } from '../components/ProBadge';
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router-dom';
import { INSIGHT_HOME, isInsightCategory } from '../insightHome';
import { BackBar, scrollToTopOf } from '../components/ScrollManager';
import { SALES_NEWS_EVENT } from '../components/Notifications';
import { jumpToShopTabs } from '../shopJump';
import { warmShopScreensWhenIdle } from '../pageLoaders';
import { SetupChecklist } from '../components/VerifyNudges';
import { OpenBusinessChooser, OpenBusinessHead } from '../components/OpenBusiness';
import { WorkSwitcher, forgetWork } from '../components/WorkSwitcher';
import { confirmAsk } from '../components/Ask';
import { HeldOpen } from '../components/HeldOpen';
import { EXPIRY_WARNING_HOURS } from '@shared/payments';
import { isOpen, waitingOnShop } from '../engage';
import type { StoreAccess } from '@shared/stores';
import { ApiRequestError, api, type PostCard, type SellDashboard as SellDashboardData } from '../api';
import { EmptyState, ErrorNotice, Icon, type IconName, PageError } from '../components/ui';
import { PageLoading } from '../components/Feedback';
import { SkelInline, SkelShopTop } from '../components/PageSkeletons';
import { formatCount, formatMoney } from '../format';
import { useSession } from '../session';
import { CalcIcon } from '../components/CalcIcon';
import { SHOP_STATUS_EVENT, ShopStatusSwitch } from '../components/ShopStatusSwitch';
import '../styles/ShopPage.css';
import { ShopBase, Later } from './ShopParts';
import { MyItems } from './ShopItems';
import { People } from './ShopPeople';

/* Each section is its own file, fetched when its tab is opened. */
const StorefrontEditor = lazy(() => import('./ShopStorefront').then((module) => ({ default: module.StorefrontEditor })));
const Orders = lazy(() => import('./ShopOrders').then((module) => ({ default: module.Orders })));
const Refunds = lazy(() => import('./ShopRefunds').then((module) => ({ default: module.Refunds })));
const Lots = lazy(() => import('./ShopLots').then((module) => ({ default: module.Lots })));
const TemplatesPanel = lazy(() => import('./ShopTemplates').then((module) => ({ default: module.TemplatesPanel })));
const MoneySection = lazy(() => import('./ShopMoney').then((module) => ({ default: module.MoneySection })));


/* The Engage screen carries the whole post card; it arrives when it is opened. */
const EngagePanel = lazy(() => import('../components/EngagePanel').then((module) => ({ default: module.EngagePanel })));
/*
 * The parts that bring a lot of code and styles of their own - the lots
 * console, the route list, power sales - are fetched when one is opened, not
 * with the Sell page. Opening Sell used to download every one of them and their
 * stylesheets: 44 scripts and 21 sheets. Insights, sales and the calculator
 * share the Sell page's own stylesheet, so they still come with it.
 */
const RoutesList = lazy(() => import('./RoutesPage').then((module) => ({ default: module.RoutesList })));
const ShopOffers = lazy(() => import('../components/ShopOffers').then((module) => ({ default: module.ShopOffers })));
const LoyaltyManager = lazy(() => import('../components/LoyaltyManager').then((module) => ({ default: module.LoyaltyManager })));
const CustomersSection = lazy(() => import('./ShopData').then((module) => ({ default: module.CustomersSection })));
const DataOverviewSection = lazy(() => import('./ShopData').then((module) => ({ default: module.DataOverviewSection })));
const ItemsDataSection = lazy(() => import('./ShopData').then((module) => ({ default: module.ItemsDataSection })));
const OperationsSection = lazy(() => import('./ShopData').then((module) => ({ default: module.OperationsSection })));
const RealProfitSection = lazy(() => import('./ShopData').then((module) => ({ default: module.RealProfitSection })));
const ShopCoach = lazy(() => import('../components/ShopCoach').then((module) => ({ default: module.ShopCoach })));
const ProfitCalculator = lazy(() => import('./ShopData').then((module) => ({ default: module.ProfitCalculator })));

type Section = 'items' | 'payments' | 'calculator' | 'profit' | 'refunds' | 'lots' | 'routes' | 'analytics' | 'storefront' | 'people' | 'engage'
  | 'overview' | 'customers' | 'itemdata' | 'operations' | 'offers' | 'loyalty' | 'templates';

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'items', label: 'Listings' },
  // The id stays `payments` - it is the identity, and renaming it would only
  // be a way to break the links and rights that reference it.
  { id: 'payments', label: 'Orders' },
  // Every amount owed back to a buyer - overpaid, cancelled, or a refund the
  // seller starts - in one place, beside the orders it came from.
  { id: 'refunds', label: 'Refunds' },
  { id: 'lots', label: 'Lots' },
  { id: 'routes', label: 'Routes' },
  // Polls, debates, competitions and guesses the shop runs for its buyers.
  { id: 'engage', label: 'Engage' },
  // Every item's offers on one screen, beside the loyalty cards they never stack with.
  { id: 'offers', label: 'Offers' },
  // Stamp cards for repeat buyers - Pro.
  { id: 'loyalty', label: 'Loyalty cards' },
  /* Insights, by job. An old `?tab=insights&view=…` link lands in the right one. */
  { id: 'overview', label: 'Overview' },
  { id: 'customers', label: 'Customers' },
  { id: 'itemdata', label: 'Items' },
  { id: 'operations', label: 'Operations' },
  // Payouts and the orders report. The id stays `analytics`: links and rights name it.
  { id: 'analytics', label: 'Money' },
  // The profit book, per lot and in hand - Pro, set apart just before the calculator.
  { id: 'profit', label: 'Real profit' },
  // Landed cost and margin on the seller's own rates - Pro.
  { id: 'calculator', label: 'Calculator' },
  { id: 'storefront', label: 'Storefront' },
  // Quick fills: written here, used on a listing and on a live drop alike.
  { id: 'templates', label: 'Quick fill' },
  { id: 'people', label: 'Crew' },
];

/**
 * Sections that are wholly Pro: they wear the gold chip and the PRO badge.
 * The other Insights sections are free with Pro parts, marked where they sit.
 */
const PRO_SECTIONS: readonly Section[] = ['profit', 'calculator', 'loyalty'];

/** Sections that read the shop's numbers, and so need its analytics right. */
const DATA_SECTIONS: readonly Section[] = ['overview', 'customers', 'itemdata', 'operations', 'analytics', 'profit', 'calculator'];

/**
 * The five places a shop's daily work lives, named after the job rather than
 * the screen, and the settings behind the header's button. Each opens on its
 * first section; the rest of its sections are chips under it. Setting a shop
 * up is done once and looked at rarely, so it is not a sixth tab.
 */
type Group = 'items' | 'orders' | 'lots' | 'grow' | 'insights' | 'settings';

const SECTION_GROUPS: Record<Group, Section[]> = {
  items: ['items'],
  orders: ['payments', 'refunds'],
  lots: ['lots', 'routes'],
  grow: ['engage', 'offers', 'loyalty'],
  insights: ['overview', 'customers', 'itemdata', 'operations', 'analytics', 'profit', 'calculator'],
  settings: ['storefront', 'templates', 'people'],
};

const GROUP_TABS: { id: Exclude<Group, 'settings'>; label: string; icon: IconName }[] = [
  { id: 'items', label: 'Listings', icon: 'tag' },
  { id: 'orders', label: 'Orders', icon: 'box' },
  { id: 'lots', label: 'Shipments', icon: 'truck' },
  { id: 'grow', label: 'Grow', icon: 'rising' },
  { id: 'insights', label: 'Insights', icon: 'spark' },
];

/** The tabs every shop needs from day one; the rest wait behind "More tools" until opened once. */
const CORE_GROUPS: Group[] = ['items', 'orders'];
const MORE_TOOLS_KEY = 'figmark:more-tools';
function readMoreTools(id: string): boolean {
  try { return localStorage.getItem(`${MORE_TOOLS_KEY}:${id}`) === '1'; } catch { return false; }
}

/**
 * What a section is called in the address, where that differs from its id:
 * the name on its tab. Ids stay as they are, since rights and old links use them.
 */
const SECTION_SLUGS: Partial<Record<Section, string>> = {
  items: 'listings', payments: 'orders', lots: 'shipments', engage: 'grow', overview: 'insights', analytics: 'money',
};
const SLUG_SECTIONS = new Map(Object.entries(SECTION_SLUGS).map(([section, slug]) => [slug, section as Section]));
function slugOf(section: Section | string): string {
  return SECTION_SLUGS[section as Section] ?? section;
}
/** The section a `?tab=` names: by its tab's name, or by its id from an older link. */
function sectionFromSlug(raw: string): Section {
  return SLUG_SECTIONS.get(raw) ?? (raw as Section);
}

function groupOf(section: Section): Group {
  return (Object.entries(SECTION_GROUPS) as [Group, Section[]][]).find(([, ids]) => ids.includes(section))?.[0] ?? 'items';
}

/** The console's address for a shop, as its owner or as somebody who helps run it. */
export function shopBaseFor(store: Pick<StoreAccess, 'ownerId' | 'isOwner'>): string {
  return store.isOwner ? '/shop' : `/services/manage/${encodeURIComponent(store.ownerId)}`;
}

/**
 * The Sell tab's home workspace: your own shop.
 *
 * Before a store exists there is exactly one thing to offer: open one. Items
 * are listed from a shop and only from a shop, so a "list an item" door here
 * would lead to a refusal one screen later. Once a shop exists the tab becomes
 * its console. A shop somebody else owns and you help run is a job, not your
 * shop: it opens from the workspace switcher at the top of the tab.
 */
export function ShopPage() {
  const [stores, setStores] = useState<StoreAccess[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  /** Set the moment the wizard opens the shop: the console says so once. */
  const [justOpened, setJustOpened] = useState(false);
  const { refresh } = useSession();
  const cameFor = (useLocation().state as { store?: string } | null)?.store;
  const { search } = useLocation();

  const load = useCallback(async () => {
    try {
      setStores((await api.stores()).stores);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your shop.');
    }
  }, []);

  /* The wizard stays up until the shop it opened is read back: dropping it
     first showed "Open a business" again, its storefront step not done, while
     the read was on its way. The signed-in account is read again too, since
     it now has a shop. */
  const opened = useCallback(async () => {
    setJustOpened(true);
    await Promise.all([load(), refresh()]);
    setOpening(false);
  }, [load, refresh]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <PageError message={error} />;
  if (!stores) return <PageLoading />;

  // A link made for a shop this person helps run goes to that shop's own console.
  const helped = stores.find((entry) => entry.ownerId === cameFor && !entry.isOwner);
  if (helped) return <Navigate to={`${shopBaseFor(helped)}${search}`} replace />;

  const own = stores.find((entry) => entry.isOwner);
  const helping = stores.filter((entry) => !entry.isOwner);

  if (!own && !opening) {
    return <ShopStart onOpen={() => setOpening(true)} helping={helping} />;
  }
  if (!own) {
    return (
      <main className="page">
        <BackBar onBack={() => setOpening(false)} title="Open your storefront" />
        <div className="page__head">
          <div>
            <p className="muted">
              Five short steps. Only the name is needed; everything else can be skipped and changed later.
            </p>
          </div>
        </div>
        {/* Saving is what makes the account a shop, and the console opens
            straight after. How the stock travels is asked when the first lot
            is opened, which is when it starts to matter. */}
        <Later><StorefrontEditor wizard onSaved={opened} /></Later>
      </main>
    );
  }

  return <ShopConsole store={own} onChanged={load} justOpened={justOpened} />;
}

/**
 * A shop you help run, opened from the Sell tab's workspace switcher.
 *
 * The same console its owner has, showing only what your rights there reach.
 */
export function ManagedShopPage() {
  const { ownerId } = useParams();
  const navigate = useNavigate();
  const [stores, setStores] = useState<StoreAccess[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setStores((await api.stores()).stores);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load that shop.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (error) return <PageError message={error} />;
  if (!stores) return <PageLoading />;
  const store = stores.find((entry) => entry.ownerId === ownerId);
  // Your own shop is the Sell tab, whichever door you came through.
  if (store?.isOwner) return <Navigate to="/shop" replace />;
  if (!store) {
    return (
      <main className="page">
        <BackBar onBack={() => navigate('/services/mine')}>All my work</BackBar>
        <EmptyState title="You do not help run this shop">
          Its owner may have changed who has access. The shops you help run are in the switcher at the top of the Sell tab.
        </EmptyState>
      </main>
    );
  }
  return <ShopConsole store={store} onChanged={load} />;
}

/**
 * The sell tab before there is a shop: the three businesses one account can
 * open. The store opens its setup right here; a forwarder or an artist goes
 * to its application.
 */
function ShopStart({ onOpen, helping }: { onOpen: () => void; helping: StoreAccess[] }) {
  return (
    <main className="page">
      {/* No shop of your own, but other work: it is one tap away from here. */}
      <WorkSwitcher title={helping.length > 0 ? 'Shops you help run and more' : undefined} />
      <OpenBusinessHead />
      <SetupChecklist hasStore={false} onOpenStore={onOpen} />
      <OpenBusinessChooser onOpenStore={onOpen} />
    </main>
  );
}

/** The Sell tab's figures and what is waiting on the shop: one read, shared by the strip and the card. */
function useSellData(storeId: string, section: Section | null) {
  const [data, setData] = useState<SellDashboardData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => { setData(null); setFailed(false); }, [storeId]);
  useEffect(() => {
    let cancelled = false;
    /* Read when the console opens or changes section, and again only when the
       bell brings news of an order or a payment - no clock of its own. */
    const read = () => void api.sellDashboard(storeId)
      .then((next) => { if (!cancelled) { setData(next); setFailed(false); } })
      .catch(() => { if (!cancelled) setFailed(true); });
    read();
    window.addEventListener(SALES_NEWS_EVENT, read);
    return () => {
      cancelled = true;
      window.removeEventListener(SALES_NEWS_EVENT, read);
    };
  }, [storeId, section]);

  return { data, failed };
}

/**
 * A shop's console.
 *
 * Sections rather than pages, because running a shop is one sitting: file an
 * item, check what is moving, look at the numbers. From the top: whose shop
 * and whether it is open, what is waiting on it, then the work itself.
 */
function ShopConsole({ store, onChanged, justOpened = false }: { store: StoreAccess; onChanged: () => void | Promise<void>; justOpened?: boolean }) {
  const base = shopBaseFor(store);
  /*
   * The open section lives in the URL, not in this component.
   *
   * Because leaving the console and coming back is normal - Routes, a lot, an
   * order - and a tab held in state puts you back on Listings every time, which
   * reads as the app having forgotten what you were doing.
   */
  const [params, setParams] = useSearchParams();
  /* The address says what the tab is called - ?tab=orders, grow, insights,
     money - while old links naming a section by its inner id (payments,
     engage, overview, analytics) still open it, and are rewritten to the
     name. An old `?tab=insights&view=…` link lands in the section that holds
     that view. */
  useEffect(() => {
    const raw = params.get('tab');
    if (!raw) return;
    const view = params.get('view');
    const section = raw === 'insights' && isInsightCategory(view) ? INSIGHT_HOME[view] as Section : sectionFromSlug(raw);
    const wanted = slugOf(section);
    if (wanted === raw) return;
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.set('tab', wanted);
      return copy;
    }, { replace: true });
  }, [params, setParams]);
  const requested = params.get('tab') ? sectionFromSlug(params.get('tab')!) : null;
  const setSection = (next: Section, extra: Record<string, string> = {}) =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.set('tab', slugOf(next));
      // A sub-view belongs to the tab it was opened in, and so does an order
      // waiting to be filed into a lot about to be opened, an open lot, and
      // a list's search and filters.
      for (const key of ['view', 'file', 'lot', 'show', 'state', 'customer', 'edit', 'shelf', 'find', 'q', 'sort', 'focus', 'import']) copy.delete(key);
      for (const [key, value] of Object.entries(extra)) copy.set(key, value);
      return copy;
    }, { replace: true });

  const isAdmin = store.permissions.includes('admin');
  // A section nobody may open should not be offered: a tab that answers 403 is
  // worse than a tab that is not there.
  const visible = SECTIONS.filter((entry) => {
    if (entry.id === 'items') return store.permissions.includes('listings');
    // The sales book and the money owed back answer to the owner or an admin.
    if (entry.id === 'payments' || entry.id === 'refunds') return isAdmin;
    if (DATA_SECTIONS.includes(entry.id)) return store.permissions.includes('analytics');
    if (entry.id === 'lots' || entry.id === 'routes') return store.permissions.includes('lots');
    if (entry.id === 'storefront' || entry.id === 'people') return isAdmin;
    if (entry.id === 'engage') return store.permissions.includes('posts');
    if (entry.id === 'offers' || entry.id === 'templates') return store.permissions.includes('listings');
    if (entry.id === 'loyalty') return store.isOwner;
    return true;
  });
  // No tab, or a tab this store cannot open: the first section it can, so
  // the console never opens on an empty space under its buttons.
  const active = visible.find((entry) => entry.id === requested)?.id ?? visible[0]?.id ?? null;
  const activeGroup = active ? groupOf(active) : null;
  // A section opened from further down - a card at the foot of Overview, a
  // chip or a tab - starts at its top. Left where the old one was scrolled
  // to, it opens on the footer while its content loads. Going back is the
  // history's job: the spot it left is restored instead.
  const navigationType = useNavigationType();
  const shownSection = useRef(active);
  useLayoutEffect(() => {
    if (shownSection.current === active) return;
    shownSection.current = active;
    if (navigationType === 'POP') return;
    const tabs = document.querySelector('.selltabs');
    const header = document.querySelector('.nav')?.getBoundingClientRect().height ?? 0;
    if (tabs && tabs.getBoundingClientRect().top < header) scrollToTopOf(tabs);
  }, [active, navigationType]);
  /* A link that asks for a section to be brought into view - "Set one up" in
     the floating calculator, say - lands on the section itself rather than
     the top of the console, even when the shop is already open. */
  const location = useLocation();
  const scrollTo = (location.state as { scrollTo?: string } | null)?.scrollTo;
  useEffect(() => {
    if (!scrollTo || scrollTo !== active) return;
    const timer = window.setTimeout(() => scrollToTopOf(document.querySelector('.sellbody')), 120);
    return () => window.clearTimeout(timer);
  }, [location.key, scrollTo, active]);
  const chips = active ? visible.filter((entry) => SECTION_GROUPS[groupOf(active)].includes(entry.id)) : [];
  const { data, failed } = useSellData(store.ownerId, active);
  useEffect(() => { warmShopScreensWhenIdle(); }, []);
  /** A shop already trading - orders, shipments or followers - keeps every tab out from the start. */
  const established = Boolean(data && ((data.orders && (data.orders.open + data.orders.delivered30) > 0)
    || (data.shipments && (data.shipments.open + data.shipments.done) > 0) || (data.shop && data.shop.followers >= 20)));
  const allGroups = GROUP_TABS.filter((group) => visible.some((entry) => SECTION_GROUPS[group.id].includes(entry.id)));
  /* A new shop starts on the basics - Listings and Orders - with Shipments,
     Grow and Insights one tap away under "More tools". Opened once, they stay
     out for good on this device; a link straight into one opens them too. */
  const [moreTools, setMoreTools] = useState(() => !store.isOwner || readMoreTools(store.ownerId));
  const showAllTabs = moreTools || established || (activeGroup !== null && activeGroup !== 'settings' && !CORE_GROUPS.includes(activeGroup));
  const groups = showAllTabs ? allGroups : allGroups.filter((group) => CORE_GROUPS.includes(group.id));
  const hiddenTabs = allGroups.length - groups.length;
  const openMoreTools = () => {
    setMoreTools(true);
    try { localStorage.setItem(`${MORE_TOOLS_KEY}:${store.ownerId}`, '1'); } catch { /* Lasts for this visit. */ }
  };
  const hasSettings = visible.some((entry) => SECTION_GROUPS.settings.includes(entry.id));
  const openGroup = (group: Group) => {
    const first = visible.find((entry) => SECTION_GROUPS[group].includes(entry.id));
    if (first) setSection(first.id);
    // The tabs are below the coach: bring them into view, or the change happens off-screen.
    jumpToShopTabs();
  };
  const canList = store.permissions.includes('listings');
  const dropLocked = useProLocked('powerSale', store.ownerId) === true;
  // While the coach (Prime) is open, its Needs attention says all this; "Needs you" steps aside, and comes back if Prime lapses.
  // The coach is the owner's; the crew sees it only once the owner shares it.
  const coachShown = (store.isOwner || store.coachCrew === true) && (canList || isAdmin);
  // Which shop's coach has its answer: until then the room held for it shows a loader.
  const [coachReadyFor, setCoachReadyFor] = useState<string | null>(null);
  const coachReady = useCallback(() => setCoachReadyFor(store.ownerId), [store.ownerId]);
  const coachOpen = usePrime(store.ownerId)?.open === true && coachShown;

  return (
    <ShopBase.Provider value={base}>
    <ProOwnerProvider ownerId={store.ownerId}>
    <main className="page sellpage">
      {store.isOwner && <FeeLockBanner />}
      {store.isOwner && <CancelFlagBanner />}
      {justOpened && store.isOwner && (
        <p className="notice notice--ok" role="status">
          Your storefront <strong>{store.name}</strong> is open. List your first item to start selling.
        </p>
      )}
      {store.isOwner && <SetupChecklist hasStore />}

      <header className="shophead">
        <div className="shophead__top">
          {/* Your shop, the shops you help run and every other job you do, one
              dropdown apart. The dropdown already names the shop and your part
              in it, so the title shows only when there is nothing to switch to. */}
          <WorkSwitcher className="shophead__switch" fallback={(
            <div className="shophead__id">
              <h1 className="shophead__name">{store.name}</h1>
              {!store.isOwner && <span className="shophead__role">You help run this shop</span>}
            </div>
          )} />
          <div className="shophead__side">
            {hasSettings && (
              <button type="button" className={`iconbtn shophead__gear${activeGroup === 'settings' ? ' is-on' : ''}`}
                aria-label="Shop settings" aria-pressed={activeGroup === 'settings'} title="Shop settings"
                onClick={() => openGroup('settings')}>
                <Icon name="settings" size={18} />
              </button>
            )}
            <ShopStatusPill storeId={store.ownerId} onOpen={isAdmin ? () => { setSection('storefront'); jumpToShopTabs(); } : undefined} />
          </div>
        </div>
        {canList && (
          <div className="shophead__acts">
            <Link to={`/sell?store=${encodeURIComponent(store.ownerId)}`} className="btn shophead__btn">
              <Icon name="plus" size={16} /> List an item
            </Link>
            <Link to={dropLocked ? '/pro?for=powerSale' : `/shop/power-sale?store=${encodeURIComponent(store.ownerId)}`}
              className="btn shophead__btn shophead__drop"
              title={dropLocked ? 'Live drops are part of Pro' : 'Start a live drop'}>
              <span aria-hidden="true">⚡️</span> Live Drop <ProBadge title="Part of Pro" />
            </Link>
            {/* The two quicker ways to list, beside the button they speed up -
                not behind the settings gear and a shelf's small link. */}
            <div className="shophead__more">
              <button type="button" className="shophead__tool" onClick={() => { setSection('templates'); jumpToShopTabs(); }}>
                <span className="shophead__toolicon" aria-hidden="true"><Icon name="spark" size={12} /></span>
                Quick fills
              </button>
              <button type="button" className="shophead__tool" onClick={() => { setSection('items', { import: '1' }); jumpToShopTabs(); }}>
                <span className="shophead__toolicon" aria-hidden="true"><Icon name="layers" size={12} /></span>
                Bulk listing
              </button>
            </div>
          </div>
        )}
      </header>

      <HeldOpen name={`shop-top:${active === 'items' ? 'full' : 'slim'}`} first={!coachShown ? 0 : active === 'items' ? 440 : 122}
        waiting={coachShown && coachReadyFor !== store.ownerId ? <SkelShopTop /> : undefined}>
        {!coachOpen && <NeedsYou store={store} todo={data?.todo ?? null} section={active} onGo={setSection} />}

        {/* What needs the shop, what to do next and when, with a button into the tool for each. */}
        {coachShown && <Suspense fallback={null}><ShopCoach store={store} onReady={coachReady} /></Suspense>}
      </HeldOpen>

      <nav className="selltabs" data-shop-tabs="" role="tablist" aria-label="Shop">
        {groups.map((group) => (
          <button key={group.id} type="button" role="tab" aria-selected={activeGroup === group.id}
            className={`selltab${activeGroup === group.id ? ' is-on' : ''}`}
            onClick={() => openGroup(group.id)}>
            <Icon name={group.icon} size={17} />
            <span>{group.label}</span>
          </button>
        ))}
        {hiddenTabs > 0 && (
          <button type="button" className="selltab selltab--more" onClick={openMoreTools}
            title="Shipments, Grow and Insights">
            <Icon name="plus" size={17} />
            <span>More tools</span>
          </button>
        )}
      </nav>

      {active && chips.length > 1 && (
        <div className="sections sellsections" role="tablist" aria-label="Shop sections">
          {chips.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={active === entry.id}
              className={`chip${PRO_SECTIONS.includes(entry.id) ? ' chip--pro' : ''}${active === entry.id ? ' is-on' : ''}`}
              onClick={() => setSection(entry.id)}
            >
              {entry.id === 'calculator' && <CalcIcon size={16} />}
              {entry.label}
              {PRO_SECTIONS.includes(entry.id) && <span className="probadge">PRO</span>}
            </button>
          ))}
        </div>
      )}

      {activeGroup && <ShopFigures store={store} group={activeGroup} data={data} failed={failed} onGo={setSection} />}

      {!active && (
        <EmptyState title="Nothing to do here yet">
          Your rights in this shop do not open any of its screens. Its owner can change them under People.
        </EmptyState>
      )}

      {/* Keyed so switching sections replays the entrance rather than swapping
          content underneath a static frame. */}
      {active && (
        <MayWriteToBuyers.Provider value={store.permissions.includes('posts')}>
        <div className="tab-view sellbody" key={`${store.ownerId}:${active}`}>
          {active === 'items' && <MyItems store={store} />}
          {active === 'payments' && <Later><Orders store={store} /></Later>}
          {active === 'overview' && <Later><DataOverviewSection store={store} onGo={(section) => setSection(section)} /></Later>}
          {active === 'customers' && <Later><CustomersSection store={store} /></Later>}
          {active === 'itemdata' && <Later><ItemsDataSection store={store} /></Later>}
          {active === 'operations' && <Later><OperationsSection store={store} /></Later>}
          {active === 'profit' && <ProGate feature="insights" ownerId={store.ownerId}><Later><RealProfitSection store={store} /></Later></ProGate>}
          {active === 'calculator' && <ProGate feature="calculator" ownerId={store.ownerId}><Later><ProfitCalculator store={store} /></Later></ProGate>}
          {active === 'refunds' && <Later><Refunds store={store} /></Later>}
          {active === 'lots' && <Later><Lots store={store} spotlightNew={params.get('spotlight') === 'new'} /></Later>}
          {active === 'routes' && <Later><RoutesList spotlightNew={params.get('spotlight') === 'new'} /></Later>}
          {active === 'templates' && <Later><TemplatesPanel store={store} /></Later>}
          {active === 'analytics' && <Later><MoneySection store={store} /></Later>}
          {active === 'storefront' && (
            <div className="sfpage">
              {/* Open, paused or closed for orders: an admin's call, like the payment details. */}
              <ShopStatusSwitch storeId={store.ownerId} />
              {store.isOwner
                ? <Later><StorefrontEditor /></Later>
                : <p className="notice notice--info">The storefront itself - its name, photos and payment details - is edited by the shop’s owner.</p>}
            </div>
          )}
          {active === 'people' && <People store={store} onChanged={onChanged} />}
          {active === 'engage' && <Later><EngagePanel store={store} /></Later>}
          {active === 'offers' && <Later><ShopOffers onLoyalty={visible.some((entry) => entry.id === 'loyalty') ? () => setSection('loyalty') : undefined} /></Later>}
          {active === 'loyalty' && <ProGate feature="loyalty" ownerId={store.ownerId}><Later><LoyaltyManager ownerId={store.ownerId} /></Later></ProGate>}
        </div>
        </MayWriteToBuyers.Provider>
      )}
      {!store.isOwner && <LeaveShop store={store} />}
    </main>
    </ProOwnerProvider>
    </ShopBase.Provider>
  );
}

/** The way off somebody else's team, for whoever is on it: nobody has to ask the owner to be let go. */
function LeaveShop({ store }: { store: StoreAccess }) {
  const { user } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;

  async function leave() {
    if (!user || !await confirmAsk({
      title: `Leave ${store.name}?`, body: 'You will no longer be able to open this shop. Its owner can add you again.', action: 'Leave', danger: true,
    })) return;
    setBusy(true);
    setError(null);
    try {
      await api.updateManager({ storeId: store.ownerId, identifier: user.id, remove: true });
      forgetWork(`/services/manage/${encodeURIComponent(store.ownerId)}`);
      navigate('/services/mine', { replace: true });
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not leave the shop. Try again.');
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ marginTop: 24, justifyItems: 'start' }}>
      {error && <ErrorNotice message={error} />}
      <button type="button" className="btn btn--quiet btn--sm" disabled={busy} onClick={() => void leave()}>
        {busy ? 'Leaving…' : 'Leave this shop'}
      </button>
    </div>
  );
}

const STATUS_WORDS = { open: 'Open', paused: 'Paused', stopped: 'Closed' } as const;

/**
 * Whether the shop is taking orders, as one word beside its name.
 *
 * The three-way switch used to sit above every tab; it is changed a few times
 * a year, so it lives in the settings now and this is what is left on show.
 */
/** The last state each shop's pill showed, so coming back to the console shows it at once rather than blank while it asks again. */
const pillStates = new Map<string, keyof typeof STATUS_WORDS>();

function ShopStatusPill({ storeId, onOpen }: { storeId: string; onOpen?: () => void }) {
  const [state, setLocal] = useState<keyof typeof STATUS_WORDS | null>(() => pillStates.get(storeId) ?? null);
  useEffect(() => {
    let cancelled = false;
    const setState = (next: keyof typeof STATUS_WORDS) => { pillStates.set(storeId, next); setLocal(next); };
    setLocal(pillStates.get(storeId) ?? null);
    void api.shopPulse(storeId).then((pulse) => { if (!cancelled) setState(pulse.orderStatus.state); }).catch(() => undefined);
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<{ storeId: string; status: { state: keyof typeof STATUS_WORDS } }>).detail;
      if (detail?.storeId === storeId) setState(detail.status.state);
    };
    window.addEventListener(SHOP_STATUS_EVENT, changed);
    return () => {
      cancelled = true;
      window.removeEventListener(SHOP_STATUS_EVENT, changed);
    };
  }, [storeId]);
  if (!state) return <span className="statuspill statuspill--wait" aria-hidden="true">&nbsp;</span>;
  const body = <><i aria-hidden="true" />{STATUS_WORDS[state]}</>;
  return onOpen ? (
    <button type="button" className={`statuspill statuspill--${state}`} onClick={onOpen}
      aria-label={`Shop is ${STATUS_WORDS[state].toLowerCase()} for orders. Change`}>{body}</button>
  ) : <span className={`statuspill statuspill--${state}`}>{body}</span>;
}

/**
 * What is waiting on the shop, in one line over every tab.
 *
 * It used to be said three times: on a dashboard card, on a row of tiles under
 * it, and again on the list's own filter. Now it is said here once, only when
 * there is something to say, and each one is the way to the list it counts.
 */
function NeedsYou({ store, todo, section, onGo }: {
  store: StoreAccess;
  todo: SellDashboardData['todo'] | null;
  section: Section | null;
  onGo: (section: Section, extra?: Record<string, string>) => void;
}) {
  const [seen, setSeen] = useState(() => readAnswerSeen(store.ownerId));
  useEffect(() => setSeen(readAnswerSeen(store.ownerId)), [store.ownerId]);

  /* Opening Orders is looking at them: whatever was new is not any more. */
  const since = todo?.answerSince ?? null;
  useEffect(() => {
    if (section !== 'payments' || !since) return;
    const latest = since.reduce((max, at) => (at > max ? at : max), seen ?? '');
    if (latest && latest !== seen) {
      writeAnswerSeen(store.ownerId, latest);
      setSeen(latest);
    }
  }, [section, since, seen, store.ownerId]);

  if (!todo) return null;
  const fresh = (since ?? []).filter((at) => !seen || at > seen).length;
  const answer = todo.answer ?? 0;
  const noLot = todo.noLot ?? 0;
  const low = todo.lowStock ?? 0;
  const items: { id: string; count: number; label: string; hot?: boolean; fresh?: number; go: () => void }[] = [
    { id: 'answer', count: answer, label: answer === 1 ? 'order to answer' : 'orders to answer', hot: true, fresh,
      go: () => onGo('payments', { show: 'answer' }) },
    /* Active orders waiting for a lot. Only orders go into a lot, so an
       import on sale that nobody has bought yet is not counted. */
    { id: 'nolot', count: noLot, label: 'not in a lot', go: () => onGo('lots', { view: 'unlotted' }) },
    { id: 'low', count: low, label: 'low on stock', go: () => onGo('items', { find: 'low' }) },
    { id: 'waitlist', count: todo.waitlist ?? 0, label: (todo.waitlist ?? 0) === 1 ? 'waitlist request' : 'waitlist requests', hot: true,
      go: () => onGo('payments') },
  ].filter((item) => item.count > 0);
  if (items.length === 0) return null;

  return (
    <div className="needsyou" role="group" aria-label="Needs you">
      <span className="needsyou__label">Needs you</span>
      {items.map((item) => (
        <button key={item.id} type="button" className={`needsyou__item${item.hot ? ' is-hot' : ''}`} onClick={() => { item.go(); jumpToShopTabs(); }}
          aria-label={`${item.count} ${item.label}${item.fresh ? `, ${item.fresh} new` : ''}`}>
          <b>{item.count}</b> {item.label}
          {item.fresh ? <span className="needsyou__new" aria-hidden="true">{item.fresh > 1 ? `${item.fresh} new` : 'new'}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** One figure on the card, and the list a tap on it opens. */
interface DashTile { label: string; value: string; hint?: string; go?: () => void }

const DASH_TITLES: Record<Group, string> = {
  items: 'Your listings',
  orders: 'Your orders',
  lots: 'Your shipments',
  grow: 'Your games',
  insights: 'Last 30 days',
  settings: 'Your shop',
};

/**
 * A few figures about whichever tab is open: Listings shows the shelf, Orders
 * the book, Insights the money. Each one opens the list it counts, already
 * filtered to it - a count that only opened the whole list was a number with
 * nowhere to go.
 *
 * Nothing here repeats the "needs you" line above: what is waiting is said
 * there, and these are the rest.
 */
function ShopFigures({ store, group, data, failed, onGo }: {
  store: StoreAccess;
  group: Group;
  data: SellDashboardData | null;
  failed: boolean;
  onGo: (section: Section, extra?: Record<string, string>) => void;
}) {
  const [games, setGames] = useState<PostCard[] | null>(null);
  const wantsGames = group === 'grow';

  useEffect(() => setGames(null), [store.ownerId]);
  useEffect(() => {
    if (!wantsGames || games) return;
    let cancelled = false;
    api.shopGames(store.ownerId).then((result) => !cancelled && setGames(result.posts)).catch(() => !cancelled && setGames([]));
    return () => {
      cancelled = true;
    };
  }, [wantsGames, games, store.ownerId]);

  const money = (minor: number) => formatMoney(minor, data?.currency);
  const count = (value: number) => formatCount(value);
  let tiles: DashTile[] | null = null;
  let note: ReactNode = null;
  let chart: { date: string; revenueMinor: number }[] | null = null;

  if (group === 'items' && data?.listings) {
    const it = data.listings;
    tiles = [
      { label: 'On sale', value: count(it.onSale), go: () => onGo('items', { shelf: 'available' }) },
      { label: 'Drafts', value: count(it.drafts), go: () => onGo('items', { shelf: 'drafts' }) },
      { label: 'Sold out', value: count(it.soldOut), go: () => onGo('items', { shelf: 'sold_out' }) },
      { label: `Ending in ${EXPIRY_WARNING_HOURS}h`, value: count(it.endingSoon), go: () => onGo('items', { find: 'ending' }) },
    ];
    note = (
      <>
        <span>{count(it.views)} views</span>
        <span><Icon name="heart" size={13} /> {count(it.saves)} saves</span>
        {it.best && <span className="sdash__best">Best this month: <b>{it.best.title}</b> · {count(it.best.units)} sold</span>}
      </>
    );
  } else if (group === 'orders' && data?.orders) {
    const it = data.orders;
    tiles = [
      { label: 'Open', value: count(it.open), go: () => onGo('payments') },
      { label: 'Not paid yet', value: count(it.unpaid), go: () => onGo('payments', { show: 'unpaid' }) },
      { label: 'On the way', value: count(it.inTransit), go: () => onGo('payments', { show: 'moving' }) },
      { label: 'Delivered', value: count(it.delivered30), go: () => onGo('payments', { state: 'completed' }) },
    ];
    note = <span>Delivered counts the last 30 days{it.cancelled30 > 0 ? ` · ${count(it.cancelled30)} called off` : ''}</span>;
  } else if (group === 'lots' && data?.shipments) {
    const it = data.shipments;
    tiles = [
      { label: 'Open to join', value: count(it.open), go: () => onGo('lots') },
      { label: 'On the move', value: count(it.moving), go: () => onGo('lots') },
      { label: 'Delivered or closed', value: count(it.done), go: () => onGo('lots') },
    ];
  } else if (group === 'grow' && games) {
    const waiting = games.filter((card) => waitingOnShop(card)).length;
    const stock = games.filter((card) => card.social.poll?.stock).length;
    const running = games.filter((card) => isOpen(card)).length;
    tiles = [
      { label: 'Running now', value: count(running), go: () => onGo('engage') },
      { label: 'Waiting on you', value: count(waiting), go: () => onGo('engage') },
      { label: 'Stock polls', value: count(stock), go: () => onGo('engage') },
      { label: 'Run so far', value: count(games.length), go: () => onGo('engage') },
    ];
  } else if (group === 'insights' && data?.money) {
    const it = data.money;
    const change = it.revenuePrev30Minor > 0 ? (it.revenue30Minor - it.revenuePrev30Minor) / it.revenuePrev30Minor : null;
    tiles = [
      { label: 'Takings', value: money(it.revenue30Minor),
        hint: change === null ? undefined : `${change >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(change * 100))}%`,
        go: () => onGo('analytics') },
      { label: 'Orders', value: count(it.orders30), go: () => onGo('analytics') },
      { label: 'Average order', value: money(it.averageMinor), go: () => onGo('analytics') },
      { label: 'Conversion', value: `${(it.conversion * 100).toFixed(1)}%`, go: () => onGo('itemdata') },
    ];
    // A flat line over a quiet fortnight says nothing the ₹0 does not.
    chart = it.daily.some((day) => day.revenueMinor > 0) ? it.daily : null;
    note = <span>{count(it.units30)} {it.units30 === 1 ? 'piece' : 'pieces'} sold in 30 days</span>;
  } else if (group === 'settings' && data?.shop) {
    const it = data.shop;
    const setup = [
      { done: it.setup.photo, label: 'Shop photo', focus: 'photos' },
      { done: it.setup.cover, label: 'Cover', focus: 'photos' },
      { done: it.setup.bio, label: 'Bio', focus: 'about' },
      { done: it.setup.payment, label: 'Payment details', focus: 'paid' },
    ];
    const ready = setup.filter((step) => step.done).length;
    tiles = [
      { label: 'Followers', value: count(it.followers), go: () => onGo('storefront') },
      { label: 'Crew', value: count(it.team + 1), go: () => onGo('people') },
      { label: 'Tick', value: it.tier === 'pro' ? 'Business' : it.tier === 'verified' ? 'Verified' : 'None', go: () => onGo('storefront') },
      { label: 'Set up', value: `${ready}/${setup.length}`, go: () => onGo('storefront') },
    ];
    note = ready < setup.length ? setup.filter((step) => !step.done).map((step) => (
      <button key={step.label} type="button" className="sdash__step" onClick={() => onGo('storefront', { focus: step.focus })}>
        <Icon name="plus" size={12} /> {step.label}
      </button>
    )) : null;
  }

  // A card this person may not see is left out, rather than shown empty.
  const hidden = data && !tiles && group !== 'grow';
  if (hidden || (failed && !data)) return null;

  return (
    <section className="sdash" aria-label={DASH_TITLES[group]} aria-busy={!tiles}>
      <div className="sdash__body" key={group}>
        <div className="sdash__grid" style={{ ['--n' as string]: (tiles ?? [0, 0, 0, 0]).length }}>
          {(tiles ?? Array.from({ length: 4 }, () => null)).map((tile, index) => tile ? (
            <button key={tile.label} type="button" className="sdash__tile" onClick={tile.go}>
              <b className="sdash__value">{tile.value}{tile.hint && <small className="sdash__hint">{tile.hint}</small>}</b>
              <span className="sdash__label">{tile.label}</span>
            </button>
          ) : (
            <span key={index} className="sdash__tile sdash__tile--wait" aria-hidden="true">
              <b className="sdash__value"><SkelInline w={24} h={20} /></b>
              <span className="sdash__label"><SkelInline w={56} h={9} /></span>
            </span>
          ))}
        </div>
        {chart && <DashLine days={chart} />}
        {note && <p className="sdash__note">{note}</p>}
      </div>
    </section>
  );
}

/** Fourteen days of takings, as a line under the Data card's title. */
function DashLine({ days }: { days: { date: string; revenueMinor: number }[] }) {
  const most = Math.max(1, ...days.map((day) => day.revenueMinor));
  const step = 100 / Math.max(1, days.length - 1);
  const points = days.map((day, index) => `${(index * step).toFixed(2)},${(28 - (day.revenueMinor / most) * 26).toFixed(2)}`);
  return (
    <svg className="sdash__line" viewBox="0 0 100 30" preserveAspectRatio="none" role="img"
      aria-label="Takings over the last fourteen days">
      <polygon className="sdash__area" points={`0,30 ${points.join(' ')} 100,30`} />
      <polyline className="sdash__stroke" points={points.join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** When the seller last looked at their orders to answer, per store, on this device. */
function answerSeenKey(storeId: string) {
  return `figmark.sell.answerSeen.${storeId}`;
}

function readAnswerSeen(storeId: string): string | null {
  try {
    return window.localStorage.getItem(answerSeenKey(storeId));
  } catch {
    return null;
  }
}

function writeAnswerSeen(storeId: string, at: string) {
  try {
    window.localStorage.setItem(answerSeenKey(storeId), at);
  } catch {
    /* Blocked storage: the sticker comes back next visit, which is harmless. */
  }
}
