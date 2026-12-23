import { Spinner } from '../components/Spinner';
import { DenyChoice, defaultDenyOutcome, lastDenyChance, type DenyOutcome } from '../components/DenyChoice';
import { PaymentProofModal } from '../components/PaymentProof';
import { NewLotButton } from '../components/NewLotButton';
import { FileIntoLot as FileIntoLotDialog, LotPickBody, lotHasMoved } from '../components/FileIntoLot';
import { GiveMoneyPanel } from '../components/GiveMoney';
import { CancelFlagBanner, FeeLockBanner, ProBadge, ProGate, ProOwnerProvider, usePrime, useProLocked } from '../components/Billing';
import { OfferRefundChoice } from '../components/OfferRefundChoice';
import { confirmAsk, confirmSentence } from '../components/Ask';
import { Suspense, createContext, lazy, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router-dom';
import { lotDraftWaitingAt } from '../lotDraft';
import {
  STORE_PERMISSIONS, STORE_PERMISSION_LABELS,
  type StorePermission,
} from '@shared/enums';
import {
  CATEGORIES, canonicalCategory, conditionValueForTag, factsOf, pruneAttributes, specFor, type Attributes,
} from '@shared/catalog';
import { etaLabel } from '@shared/delivery-eta';
import { CategoryFields } from '../components/CategoryFields';
import { countryFlag } from '@shared/countries';
import { SOURCING_LABELS, type Sourcing } from '@shared/enums';
import { CHECKPOINT_CARD_WORDS, furthestStep } from '@shared/board';
import { lotIsDone, lotPhase } from '@shared/fulfilment';
import { ClosedLotNotice } from '../components/ClosedLotNotice';
import { bookingsClosed, isTakingBookings, preOrderView, waitlistPayLabel } from '@shared/preorder';
import { WaitlistDecide, type WaitlistDecision } from '../components/WaitlistDecide';
import { listingRarity } from '@shared/quest';
import { LotPhaseBadge, lotLabel } from '../components/LotName';
import { useUndo } from '../components/Undo';
import { INSIGHT_HOME, isInsightCategory } from '../insightHome';
import { BackBar, scrollToTopOf } from '../components/ScrollManager';
import { QUICK_FILL_BACK } from '../components/QuickFillPicker';
import { RarityRibbon, XpBar } from '../components/Quest';
import { ShipmentChip, StatusBanner, sellerStatus } from '../components/OrderStatus';
import { LBox, OptionTiles } from '../components/ListingForm';
import { MAX_IMPORTED_DRAFTS, MAX_LISTING_DRAFTS, draftDaysLeft, draftExpiryWords, type PostTemplate } from '@shared/templates';
import { pressedWith, type CardButton } from '@shared/buttons';
import { ReceivedDialog } from '../components/ReceivedDialog';
import { SALES_NEWS_EVENT } from '../components/Notifications';
import { jumpToShopTabs } from '../shopJump';
import { warmShopScreensWhenIdle } from '../pageLoaders';
import { SerialButtons, isPackButton, nextItemButton, nextItemNumber, nextStopIsLot } from '../components/SerialButtons';
import { playStepMovie, movieKindFor, stepTitle } from '../components/StepMovieHost';
import { LotMoveDialog } from '../components/LotMoveDialog';
import { AwayLine, ReadyPanel } from '../components/ReadyStrip';
import { DueChip, DueIcon, OwedAlert, ShipDialog, type OwedLine, type Shipment } from '../components/ShipDialog';
import { SetupChecklist } from '../components/VerifyNudges';
import { OpenBusinessChooser, OpenBusinessHead } from '../components/OpenBusiness';
import { WorkSwitcher } from '../components/WorkSwitcher';
import {
  lotNo, lotNumberFrom, lotTag as lotTagOf,
} from '@shared/routes';
import { checkUsername, suggestUsername, USERNAME_PROBLEMS } from '@shared/handles';
import { ALSO_SELLS_GROUPS, ALSO_SELLS_MAX, tagKey } from '@shared/shop-tags';
import { SHOP_NAME_MAX } from '@shared/storefront';
import type { BuyerReversalDetails, Listing, Lot, OrderPhoto, PhotoAudience, SellerPaymentDetails, SellerProfile, StoreManager } from '@shared/models';
import { OrderPhotos } from '../components/OrderPhotos';
import { ItemsByBuyer, PieceCount, pcs, pieceCount } from '../components/OrderItems';
import { RestockChoice } from '../components/RestockChoice';
import { HeldOpen } from '../components/HeldOpen';
import { FreedSpotChoice, spotFor } from '../components/FreedSpotChoice';
import { ConditionTag } from '../components/ConditionTag';
import { EXPIRY_WARNING_HOURS, REFUND_ORIGIN_LABELS, expiresSoon, isLowStock, isOffSale, upiProblem } from '@shared/payments';
import { isOpen, waitingOnShop } from '../engage';
import {
  EditListingDialog, TermsFields, termsDraft, termsFromTemplate, termsProblem, termsToTemplate,
  type TermsDraft,
} from '../components/Buy';
import { AdvanceStrip, DropTag, ExpiryChip, StockChip } from '../components/MoneyParts';
import { ProofPicker } from '../components/ProofPicker';
import type { StoreAccess } from '@shared/stores';
import type { SavedCalc } from '@shared/profit';
import {
  ApiRequestError,
  api,
  mergeSales,
  type DraftCard,
  type PostCard,
  type SellDashboard as SellDashboardData,
  type InsightsResponse,
  type PartyRef,
  type StorefrontDraft,
  type LotSummary,
  type LotsResponse,
  type SaleRow,
  type SalesResponse,
  type ShopCredit,
  type RefundableOrder,

  type ShopWaitlistGroup,
  type FreedSpots,
  type SpotChoice,
} from '../api';
import { ItemHead } from '../components/ItemHead';
import { Avatar, EmptyState, ErrorNotice, Icon, type IconName, Modal, Thumb, leadPhoto, PageError, useConfirm } from '../components/ui';
import { PageLoading } from '../components/Feedback';
import { SegPill } from '../components/SegPill';
import { SkelBlock, SkelCards, SkelInline, SkelRows } from '../components/PageSkeletons';
import {
  currencySymbol, formatCount, formatDate, formatDateOrdinal, formatMoney, formatTotals, fromMinor, timeAgo, toMinor,
} from '../format';
import { useSession } from '../session';
import { Svg } from '../components/ListingBlocks';
import { CalcIcon } from '../components/CalcIcon';
import { PictureField, TagInput } from '../components/PageFields';
import { useDraftUploads } from '../draft-uploads';
import { MoreMenu } from '../components/MoreMenu';
import { EarnPill, earnOf } from '../components/Affiliate';
import { SHOP_STATUS_EVENT, ShopStatusSwitch } from '../components/ShopStatusSwitch';
import { PayoutsPanel } from '../components/Payouts';
import '../styles/ShopPage.css';
import { Select } from '../components/Select';
import { reducedMotion } from '../motion';
import { BuyerName, CustomerShop } from '../components/CustomerPopup';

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
const PowerSalePanel = lazy(() => import('../components/PowerSale').then((module) => ({ default: module.PowerSalePanel })));
const CustomersSection = lazy(() => import('./ShopData').then((module) => ({ default: module.CustomersSection })));
const DataOverviewSection = lazy(() => import('./ShopData').then((module) => ({ default: module.DataOverviewSection })));
const ItemsDataSection = lazy(() => import('./ShopData').then((module) => ({ default: module.ItemsDataSection })));
const OperationsSection = lazy(() => import('./ShopData').then((module) => ({ default: module.OperationsSection })));
const RealProfitSection = lazy(() => import('./ShopData').then((module) => ({ default: module.RealProfitSection })));
const SalesPanel = lazy(() => import('./ShopData').then((module) => ({ default: module.SalesPanel })));
const ShopCoach = lazy(() => import('../components/ShopCoach').then((module) => ({ default: module.ShopCoach })));
const ProfitCalculator = lazy(() => import('./ShopData').then((module) => ({ default: module.ProfitCalculator })));
const LotDetail = lazy(() => import('./LotsPage').then((module) => ({ default: module.LotDetail })));
const NewLotForm = lazy(() => import('./LotsPage').then((module) => ({ default: module.NewLotForm })));

/** A part of the page whose code is still on its way: the loading mark in its place. */
function Later({ children }: { children: ReactNode }) {
  return <Suspense fallback={<SkelCards n={2} />}>{children}</Suspense>;
}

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

/**
 * Where this shop's console lives: the Sell tab for the shop's owner, My
 * services for somebody who helps run it. Every link the console makes to
 * itself is built on this, so a manager moving between a lot and its orders
 * stays in the shop they opened rather than landing in their own.
 */
const ShopBase = createContext('/shop');
const useShopBase = () => useContext(ShopBase);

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
        <StorefrontEditor wizard onSaved={opened} />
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

      <HeldOpen name={`shop-top:${active === 'items' ? 'full' : 'slim'}`} first={!coachShown ? 0 : active === 'items' ? 400 : 122}>
        {!coachOpen && <NeedsYou store={store} todo={data?.todo ?? null} section={active} onGo={setSection} />}

        {/* What needs the shop, what to do next and when, with a button into the tool for each. */}
        {coachShown && <Suspense fallback={null}><ShopCoach store={store} /></Suspense>}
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
        <div className="tab-view sellbody" key={`${store.ownerId}:${active}`}>
          {active === 'items' && <MyItems store={store} />}
          {active === 'payments' && <Orders store={store} />}
          {active === 'overview' && <Later><DataOverviewSection store={store} onGo={(section) => setSection(section)} /></Later>}
          {active === 'customers' && <Later><CustomersSection store={store} /></Later>}
          {active === 'itemdata' && <Later><ItemsDataSection store={store} /></Later>}
          {active === 'operations' && <Later><OperationsSection store={store} /></Later>}
          {active === 'profit' && <ProGate feature="insights" ownerId={store.ownerId}><Later><RealProfitSection store={store} /></Later></ProGate>}
          {active === 'calculator' && <ProGate feature="calculator" ownerId={store.ownerId}><Later><ProfitCalculator store={store} /></Later></ProGate>}
          {active === 'refunds' && <Refunds store={store} />}
          {active === 'lots' && <Lots store={store} spotlightNew={params.get('spotlight') === 'new'} />}
          {active === 'routes' && <Later><RoutesList spotlightNew={params.get('spotlight') === 'new'} /></Later>}
          {active === 'templates' && <TemplatesPanel store={store} />}
          {active === 'analytics' && <MoneySection store={store} />}
          {active === 'storefront' && (
            <div className="sfpage">
              {/* Open, paused or closed for orders: an admin's call, like the payment details. */}
              <ShopStatusSwitch storeId={store.ownerId} />
              {store.isOwner
                ? <StorefrontEditor />
                : <p className="notice notice--info">The storefront itself - its name, photos and payment details - is edited by the shop’s owner.</p>}
            </div>
          )}
          {active === 'people' && <People store={store} onChanged={onChanged} />}
          {active === 'engage' && <Later><EngagePanel store={store} /></Later>}
          {active === 'offers' && <Later><ShopOffers onLoyalty={visible.some((entry) => entry.id === 'loyalty') ? () => setSection('loyalty') : undefined} /></Later>}
          {active === 'loyalty' && <ProGate feature="loyalty" ownerId={store.ownerId}><Later><LoyaltyManager ownerId={store.ownerId} /></Later></ProGate>}
        </div>
      )}
    </main>
    </ProOwnerProvider>
    </ShopBase.Provider>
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
      { label: 'Tier', value: it.tier.charAt(0).toUpperCase() + it.tier.slice(1), go: () => onGo('storefront') },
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

/**
 * The handle a new shop is offered.
 *
 * Made from the same name the person's own handle was, so on its own it is
 * often that handle - already theirs - or another shop's of the same name,
 * and refused the moment the shop is saved. So the name is tried, then the
 * name with "_shop", then with a short tail, and the first one free is offered.
 */
/** A new shop's name: the owner's, as theirs. "Messi" opens "Messi's Shop". */
function shopNameFor(displayName: string): string {
  const name = displayName.trim() || 'My';
  return `${name}${/s$/i.test(name) ? "'" : "'s"} Shop`;
}

/**
 * Starter descriptions for a new shop: generic enough to keep, easy to replace.
 * One is picked at random per sign-up, so a page of new shops does not all
 * open with the same paragraph.
 */
const SHOP_BIOS: readonly ((shopName: string) => string)[] = [
  (n) => `Welcome to ${n}! New pieces go up regularly, each one checked and packed with care. `
    + 'Follow the shop to catch new drops first, and message us with any questions.',
  (n) => `Thanks for stopping by ${n}. Everything here is described honestly and shipped carefully. `
    + 'Follow along for new arrivals, and send a message if you are looking for something in particular.',
  (n) => `${n} is a small shop run by a collector, for collectors. Expect clear photos, careful packing `
    + 'and quick replies. Follow to see what comes in next.',
  (n) => `Welcome to ${n}. We list new finds often, pack every order with care and answer messages quickly. `
    + 'Follow the shop so you never miss a drop.',
  (n) => `Hi, and welcome to ${n}! Browse what is in stock, follow for new arrivals, and message us anytime. `
    + 'We are happy to help you find what you are after.',
];

/** A new shop's description: starter `pick`, naming the shop in full. */
function defaultShopBio(shopName: string, pick: number): string {
  return SHOP_BIOS[pick % SHOP_BIOS.length]!(shopName.trim() || 'our shop');
}

/** Short facts a shop often says about itself, offered as one-tap tags. */
const TAG_IDEAS = ['Ships weekly', 'Pre-orders open', 'Authentic only', 'Imports', 'Sealed boxes',
  'Custom painting', 'Bundles', ...CATEGORIES.slice(0, 4)];

/**
 * "Also sells": what else a shop stocks, picked from a fixed list rather than
 * typed, so every shop means the same thing by it. Tags say what the shop is
 * known for, in its own words; this says what else is on its shelves.
 *
 * Grouped by category; a category opens to the specific lines under it.
 * Anything already one of the shop's tags is not offered again.
 */
function AlsoSellsField({ value, tags, onChange }: { value: string[]; tags: string[]; onChange: (next: string[]) => void }) {
  const labelId = useId();
  const [find, setFind] = useState('');
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const tagged = new Set(tags.map(tagKey));
  const picked = new Set(value.map(tagKey));
  const full = value.length >= ALSO_SELLS_MAX;
  const toggle = (name: string) => onChange(picked.has(tagKey(name))
    ? value.filter((row) => tagKey(row) !== tagKey(name))
    : full ? value : [...value, name]);
  const q = tagKey(find);
  const chip = (name: string, main = false) => {
    const on = picked.has(tagKey(name));
    return (
      <button key={name} type="button" aria-pressed={on} disabled={!on && full}
        className={`alsopick__opt${main ? ' alsopick__opt--main' : ''}${on ? ' is-on' : ''}`} onClick={() => toggle(name)}>
        {on ? '✓ ' : '+ '}{name}
      </button>
    );
  };
  const groups = ALSO_SELLS_GROUPS
    .map((group) => ({
      ...group,
      options: [group.category, ...group.lines].filter((name) => !tagged.has(tagKey(name)) && (!q || tagKey(name).includes(q) || tagKey(group.category).includes(q))),
    }))
    .filter((group) => group.options.length > 0);
  return (
    <div className="field" role="group" aria-labelledby={labelId}>
      <span id={labelId}>Also sells</span>
      {value.length > 0 && (
        <div className="alsopick__picked" aria-label="Picked">
          {value.map((name) => (
            <button key={name} type="button" className="alsopick__opt is-on" onClick={() => toggle(name)} aria-label={`Remove ${name}`}>
              {name} <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
      <input className="alsopick__find" value={find} onChange={(e) => setFind(e.target.value)}
        placeholder="Find: plushies, LEGO, skincare…" aria-label="Find something to add" />
      <div className="alsopick">
        {groups.map((group) => {
          const count = [group.category, ...group.lines].filter((name) => picked.has(tagKey(name))).length;
          const open = Boolean(q) || openGroup === group.category;
          return (
            <div key={group.category} className={`alsopick__group${open ? ' is-open' : ''}`}>
              <button type="button" className="alsopick__head" aria-expanded={open}
                onClick={() => setOpenGroup(open && !q ? null : group.category)}>
                <span>{group.category}</span>
                {count > 0 && <b>{count}</b>}
                <span className="alsopick__caret" aria-hidden="true">▾</span>
              </button>
              {open && (
                <div className="alsopick__opts">
                  {group.options.map((name) => chip(name, name === group.category))}
                </div>
              )}
            </div>
          );
        })}
        {groups.length === 0 && <span className="faint">Nothing on the list matches. Say it in your tags instead.</span>}
      </div>
      <span className="field__hint">
        Other things you stock, beyond what your tags say you are known for. Used to suggest your shop to buyers
        who like them; the Data tab shows how each does.{' '}
        {full ? `${ALSO_SELLS_MAX} is the most. Remove one to pick another.` : `${ALSO_SELLS_MAX - value.length} left.`}
      </span>
    </div>
  );
}

/**
 * A handle for a shop nobody has named yet: the owner's own, plus "_shop".
 *
 * "@messi" opens "@messi_shop". A shop shares one namespace with people, so
 * the owner's handle itself is never offered; a taken one gets a short tail.
 */
async function shopHandleFor(own: string | null, displayName: string): Promise<string> {
  const base = (own || suggestUsername(displayName)).slice(0, 25).replace(/[._]+$/, '');
  const tries = [`${base}_shop`, `${base.slice(0, 20)}_shop_${Math.random().toString(36).slice(2, 6)}`];
  for (const handle of tries) {
    if (checkUsername(handle)) continue;
    const free = await api.usernameAvailable(handle).then((answer) => answer.available).catch(() => null);
    // Unknown is not a refusal: offer it, and the save says if it is taken.
    if (free !== false) return handle;
  }
  return tries[tries.length - 1]!;
}

/* ── Storefront ─────────────────────────────────────────────────────────── */

/** The walkthrough's steps, in order. */
const SHOP_STEPS = [
  { id: 'name', label: 'Name' },
  { id: 'photos', label: 'Photos' },
  { id: 'about', label: 'About' },
  { id: 'payment', label: 'Payment' },
  { id: 'review', label: 'Review' },
] as const;
type ShopStep = (typeof SHOP_STEPS)[number]['id'];

/**
 * Design the storefront.
 *
 * A name, a picture, what you sell, and one link. The single link is the point:
 * a row of them is a link farm, one is a front door.
 *
 * Opening a shop is a walkthrough - one thing per screen, with a timeline of
 * what is done and what is still to come - and editing one later is the same
 * fields on a single form. Pictures are uploaded, never linked: a linked
 * picture can change, vanish or track whoever opens the shop.
 */
function StorefrontEditor({ onSaved, wizard = false }: { onSaved?: () => void | Promise<void>; wizard?: boolean } = {}) {
  const { user } = useSession();
  const [draft, setDraft] = useState<StorefrontDraft | null>(null);
  const [saved, setSaved] = useState<SellerProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<ShopStep>('name');
  /** The draft as last loaded or saved, to tell whether anything is unsaved. */
  const [baseline, setBaseline] = useState('');
  /** Pictures picked here and not saved are deleted when this closes. */
  const pictures = useDraftUploads();
  /** Which starter description this sign-up got. */
  const [bioPick] = useState(() => Math.floor(Math.random() * SHOP_BIOS.length));
  /** The furthest step reached, so the timeline can say what is done. */
  const [reached, setReached] = useState(0);
  /** Whether the shop username is free, asked a moment after typing stops. */
  const [handleFree, setHandleFree] = useState<{ name: string; free: boolean | null } | null>(null);
  const location = useLocation();
  const loaded = draft !== null;

  // Edit shop (from the shop's page) lands on these settings, scrolled to
  // rather than left under the Sell home - once the form is in, so the page
  // is tall enough to scroll that far.
  // A "+ Cover" or "+ Bio" from the figures above lands on its own section.
  const focus = new URLSearchParams(location.search).get('focus');
  useEffect(() => {
    if (wizard || !loaded || !focus) return;
    const node = document.getElementById(`sfsec-${focus}`);
    if (!node) return;
    requestAnimationFrame(() => {
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
      node.classList.remove('is-flash');
      void node.offsetWidth;
      node.classList.add('is-flash');
    });
  }, [wizard, loaded, focus, location.key]);

  useEffect(() => {
    if (wizard || !loaded || location.hash !== '#settings') return;
    requestAnimationFrame(() => document.getElementById('settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [wizard, loaded, location.hash, location.key]);

  useEffect(() => {
    void api
      .storefront()
      .then(async (result) => {
        const fresh = !result.storefront;
        const shopName = shopNameFor(result.displayName);
        const handle = result.storefront?.username ?? await shopHandleFor(user?.username ?? null, result.displayName);
        setSaved(result.storefront);
        const first: StorefrontDraft = {
          storefrontName: result.storefront?.storefrontName ?? shopName,
          username: handle,
          // A new shop starts with words it can keep or replace, not a blank box.
          bio: result.storefront?.bio ?? (fresh ? defaultShopBio(shopName, bioPick) : ''),
          dispatchRegion: result.storefront?.dispatchRegion ?? '',
          photoUrl: result.storefront?.photoUrl ?? '',
          link: result.storefront?.link ?? '',
          payment: result.storefront?.payment ?? null,
          coverUrl: result.storefront?.coverUrl ?? '',
          tags: result.storefront?.tags ?? [],
          alsoSells: result.storefront?.alsoSells ?? [],
        };
        setDraft(first);
        setBaseline(JSON.stringify(first));
        // Where the shop dispatches from, guessed on the server from the
        // connection - never by asking the browser for a location.
        if (!result.storefront?.dispatchRegion) {
          const guess = await api.regionGuess().then((answer) => answer.region).catch(() => null);
          if (guess) setDraft((now) => (now && !now.dispatchRegion ? { ...now, dispatchRegion: guess } : now));
        }
      })
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load your storefront.'),
      );
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const handle = draft?.username ?? '';
  const handleProblem = draft ? checkUsername(handle) : null;
  const handleIsSaved = handle === (saved?.username ?? null);
  useEffect(() => {
    if (!handle || handleProblem || handleIsSaved) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api.usernameAvailable(handle, controller.signal)
        .then((answer) => setHandleFree({ name: handle, free: answer.available }))
        .catch(() => { if (!controller.signal.aborted) setHandleFree({ name: handle, free: null }); });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [handle, handleProblem, handleIsSaved]);

  // Only a failed load stands in for the form; a failed save is said beside
  // Save, with everything typed still there to fix.
  if (error && !draft) return <ErrorNotice message={error} />;
  if (!draft) return <SkelCards n={3} h={120} mark={false} chips={0} />;

  const set = <K extends keyof StorefrontDraft>(key: K, value: StorefrontDraft[K]) => {
    // The starter description names the shop; while it is still untouched it
    // follows a rename, so "Monsoon Minis" never welcomes people to "Nisha's Shop".
    // Compared on the trimmed name, so a space typed mid-name ("Axis C…")
    // does not freeze the description at the first word.
    const untouchedBio = key === 'storefrontName' && draft.bio === defaultShopBio(draft.storefrontName ?? '', bioPick);
    setDraft({
      ...draft,
      [key]: value,
      ...(untouchedBio ? { bio: defaultShopBio(String(value), bioPick) } : {}),
    });
  };

  /** One payment field at a time, without losing the others already typed. */
  const setPayment = (key: keyof SellerPaymentDetails, value: string) =>
    setDraft({ ...draft, payment: { ...(draft.payment ?? {}), [key]: value } });

  // Unknown is not a refusal: the save checks again.
  const handleTaken = !handleIsSaved && handleFree?.name === handle && handleFree.free === false;
  const handleChecking = !handleIsSaved && !handleProblem && handleFree?.name !== handle;
  const nameReady = Boolean(draft.storefrontName?.trim()) && !handleProblem && !handleTaken;

  async function save() {
    setBusy(true);
    setFlash(null);
    setError(null);
    try {
      const result = await api.saveStorefront(draft!);
      setSaved(result.storefront);
      setBaseline(JSON.stringify(draft));
      setFlash('Saved');
      await onSaved?.();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save your storefront.');
      // A clash on the handle is fixed on the first screen.
      if (wizard && err instanceof ApiRequestError && err.code === 'username_taken') setStep('name');
    } finally {
      setBusy(false);
    }
  }

  const name = draft.storefrontName?.trim() || user?.displayName || 'Your storefront';
  const hasPayment = Boolean(draft.payment?.upiId?.trim() || draft.payment?.accountNumber?.trim() || draft.payment?.qrUrl);
  const tags = draft.tags ?? [];
  const city = draft.dispatchRegion?.split(',')[0]?.trim();
  const tagIdeas = [...(city ? [`Ships from ${city}`] : []), ...TAG_IDEAS];

  const nameFields = (
    <>
      <label className="field">
        <span>Storefront name *</span>
        <input value={draft.storefrontName ?? ''} onChange={(e) => set('storefrontName', e.target.value.slice(0, SHOP_NAME_MAX))}
          placeholder="Kaiju Imports" maxLength={Math.max(SHOP_NAME_MAX, saved?.storefrontName.length ?? 0)} required />
        <span className="field__hint">
          What buyers see instead of your own name. {(draft.storefrontName ?? '').length}/{SHOP_NAME_MAX}
        </span>
      </label>

      {/* The shop's own address, not the owner's: a shop is followed,
          linked to and messaged as itself, and the person behind it keeps a
          separate handle of their own. */}
      <label className="field">
        <span>Shop username *</span>
        <input value={handle} onChange={(e) => set('username', e.target.value.toLowerCase())}
          placeholder="kaiju_imports" autoCapitalize="off" autoCorrect="off" spellCheck={false} required
          aria-invalid={Boolean(handleProblem) || handleTaken} />
        <span className="field__hint" aria-live="polite">
          {handleProblem
            ? USERNAME_PROBLEMS[handleProblem]
            : handleTaken
              ? <>@{handle} is already taken. Try another.</>
              : (
                <>
                  {handleChecking ? 'Checking… ' : !handleIsSaved && handleFree?.free ? <>@{handle} is free. </> : null}
                  Your shop lives at <code>/{handle}</code> and is messaged at <code>@{handle}</code>.
                  This is the shop's, not yours —{' '}
                  {user?.username
                    ? <>you are <code>@{user.username}</code>.</>
                    : <Link to="/me?tab=settings">pick your own username</Link>}
                </>
              )}
        </span>
      </label>
    </>
  );

  const photoFields = (
    <>
      <PictureField uploads={pictures} label="Shop photo" shape="square" value={draft.photoUrl ?? ''}
        onChange={(url) => set('photoUrl', url)}
        hint="Your logo, or a photo of your shelf. Square works best." />
      <PictureField uploads={pictures} label="Banner" shape="wide" value={draft.coverUrl ?? ''}
        onChange={(url) => set('coverUrl', url)}
        hint="The wide band behind your shop's name." />
    </>
  );

  const aboutFields = (
    <>
      <label className="field">
        <span>Description</span>
        <textarea value={draft.bio ?? ''} onChange={(e) => set('bio', e.target.value)}
          placeholder="What you sell, where you import from, how often you run a lot." rows={4} />
      </label>

      <TagInput value={tags} onChange={(next) => set('tags', next)} ideas={tagIdeas}
        hint="Shown on your shop, and how buyers find you in search and on tag pages. Mix what you sell (Gunpla, Nendoroid) with how you work (Ships weekly)."
        fullHint="Six tags is the most a shop shows. Remove one (×) to add another." />

      <AlsoSellsField value={draft.alsoSells ?? []} tags={tags} onChange={(next) => set('alsoSells', next)} />

      <div className="field-row">
        <label className="field">
          <span>Dispatch region</span>
          <input value={draft.dispatchRegion ?? ''}
            onChange={(e) => set('dispatchRegion', e.target.value)}
            placeholder="Mumbai, MH" />
        </label>
        <label className="field">
          <span>Link</span>
          <input value={draft.link ?? ''} onChange={(e) => set('link', e.target.value)}
            placeholder="instagram.com/yourshop" inputMode="url" />
          <span className="field__hint">One only. Instagram, a group, a price list.</span>
        </label>
      </div>
    </>
  );

  const paymentFields = (
    <fieldset className="fieldset">
      <legend>How buyers pay you directly</legend>
      <p className="faint" style={{ marginTop: 0 }}>
        Shown only to somebody checking out an order with you, never on the storefront. Without
        at least one of these, buyers cannot buy from you directly at all. Figmark does not move
        this money and cannot check the account exists, so send yourself ₹1 to test it.
      </p>
      <label className="field">
        <span>UPI ID</span>
        <input value={draft.payment?.upiId ?? ''}
          onChange={(e) => setPayment('upiId', e.target.value)}
          aria-invalid={upiProblem(draft.payment?.upiId) ? true : undefined}
          inputMode="email" autoCapitalize="off" autoCorrect="off" spellCheck={false}
          placeholder="yourshop@okhdfcbank" />
        {upiProblem(draft.payment?.upiId)
          ? <span className="field__error" role="alert">{upiProblem(draft.payment?.upiId)}</span>
          : <span className="field__hint">Copy it exactly as your UPI app shows it. Figmark checks it reads as a real UPI ID, not that the account exists.</span>}
      </label>
      <PictureField uploads={pictures} label="UPI QR code" shape="qr" value={draft.payment?.qrUrl ?? ''}
        onChange={(url) => setPayment('qrUrl', url)}
        hint="A screenshot of the QR from your UPI app. Buyers scan it at checkout." />
      <div className="field-row">
        <label className="field">
          <span>Account name</span>
          <input value={draft.payment?.accountName ?? ''}
            onChange={(e) => setPayment('accountName', e.target.value)} />
        </label>
        <label className="field">
          <span>Account number</span>
          <input value={draft.payment?.accountNumber ?? ''}
            onChange={(e) => setPayment('accountNumber', e.target.value)} />
        </label>
      </div>
      <div className="field-row">
        <label className="field">
          <span>IFSC</span>
          <input value={draft.payment?.ifsc ?? ''}
            onChange={(e) => setPayment('ifsc', e.target.value.toUpperCase())} />
        </label>
        <label className="field">
          <span>Anything else they should do</span>
          <input value={draft.payment?.instructions ?? ''}
            onChange={(e) => setPayment('instructions', e.target.value)}
            placeholder="Quote the order number in the note" />
        </label>
      </div>
    </fieldset>
  );

  const preview = (
    <div className="sfcard">
      <div className="sfcard__cover">
        {draft.coverUrl && <img loading="lazy" decoding="async" src={draft.coverUrl} alt="" />}
      </div>
      <div className="sfcard__body">
        <span className="sfcard__avatar">
          {draft.photoUrl ? (
            <img loading="lazy" decoding="async" src={draft.photoUrl} alt=""
              onError={(e) => ((e.currentTarget.style.display = 'none'))} />
          ) : (
            <Avatar name={name} size={64} />
          )}
        </span>
        <div>
          <div className="sfcard__name">{name}</div>
          <div className="sfcard__handle">@{handle}{draft.dispatchRegion ? <> · {draft.dispatchRegion}</> : null}</div>
        </div>
        <p className={`sfcard__bio${draft.bio ? '' : ' is-empty'}`}>
          {draft.bio || 'No description yet — buyers use this to decide whether to follow you.'}
        </p>
        {tags.length > 0 && (
          <div className="sfcard__tags">
            {tags.map((tag) => <span key={tag}>{tag}</span>)}
          </div>
        )}
        {(draft.alsoSells ?? []).length > 0 && (
          <span className="sfcard__also">Also sells {(draft.alsoSells ?? []).join(' · ')}</span>
        )}
        <div className="sfcard__meta">
          <span className="sfcard__tier">{saved?.tier ?? 'unverified'}</span>
          <span>{saved?.followerCount ?? 0} {saved?.followerCount === 1 ? 'follower' : 'followers'}</span>
          {draft.link && <span className="sfcard__link">{draft.link.replace(/^https?:\/\//, '')}</span>}
        </div>
      </div>
    </div>
  );

  if (!wizard) {
    const dirty = JSON.stringify(draft) !== baseline;
    return (
      <div className="sfset">
        <form className="sfset__form" onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }}>
          <SettingsSection id="name" title="Name" note="How buyers find and follow you.">
            {nameFields}
          </SettingsSection>
          <SettingsSection id="photos" title="Photos" note="Your shop photo and the banner behind it.">
            {photoFields}
          </SettingsSection>
          <SettingsSection id="about" title="About" note="What you sell, in a few lines and tags.">
            {aboutFields}
          </SettingsSection>
          <SettingsSection id="paid" title="Getting paid" note="Only shown to a buyer paying you directly.">
            {paymentFields}
          </SettingsSection>

          <div className={`sfset__bar${dirty ? ' is-dirty' : ''}`}>
            <span className="sfset__state" role="status">
              {error ? null : dirty
                ? <><i aria-hidden="true" /> Unsaved changes</>
                : flash
                  ? <><Icon name="check" size={14} /> {flash}</>
                  : 'All changes saved'}
            </span>
            {error && <ErrorNotice message={error} />}
            <button type="submit" className="btn" disabled={busy || !nameReady || !dirty}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>

        <aside className="sfset__aside">
          <span className="sfset__eyebrow">Preview</span>
          {preview}
        </aside>
      </div>
    );
  }

  const index = SHOP_STEPS.findIndex((row) => row.id === step);
  const go = (to: number) => {
    setError(null);
    setStep(SHOP_STEPS[to]!.id);
    setReached((was) => Math.max(was, to));
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };
  // A step counts as done once it has been left behind going forward.
  const doneAt = (at: number) => at < reached && at !== index;
  /** An optional step with nothing filled in: passed, but not done. */
  const emptyAt = (id: ShopStep) => (id === 'photos' && !draft.photoUrl && !draft.coverUrl)
    || (id === 'about' && !draft.bio?.trim() && tags.length === 0 && !(draft.alsoSells ?? []).length && !draft.dispatchRegion?.trim() && !draft.link?.trim())
    || (id === 'payment' && !hasPayment);
  const optionalEmpty = emptyAt(step);

  return (
    <div className="sfwiz">
      <ol className="sfwiz__line" aria-label="Storefront set-up">
        {SHOP_STEPS.map((row, at) => {
          const state = at === index ? 'on' : !doneAt(at) ? 'todo' : emptyAt(row.id) ? 'skipped' : 'done';
          return (
            <li key={row.id} className={`sfwiz__step is-${state}`}>
              <button type="button" className="sfwiz__jump" disabled={at > reached || (at > 0 && !nameReady)}
                aria-current={at === index ? 'step' : undefined} onClick={() => go(at)}>
                <span className="sfwiz__dot" aria-hidden="true">{state === 'done' ? '✓' : state === 'skipped' ? '–' : at + 1}</span>
                <span className="sfwiz__label">{row.label}</span>
                <span className="sfwiz__state">
                  {{ done: 'Done', skipped: 'Skipped', on: 'Now', todo: 'Pending' }[state]}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <form className="form card card--pad sfwiz__card" onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (index < SHOP_STEPS.length - 1) {
          if (index === 0 && !nameReady) return;
          go(index + 1);
        } else void save();
      }}>
        <p className="sfwiz__count">Step {index + 1} of {SHOP_STEPS.length}</p>
        {step === 'name' && (
          <>
            <h2 className="sfwiz__title">Name your shop</h2>
            <p className="muted sfwiz__lede">What buyers will follow, and the handle they find you at.</p>
            {nameFields}
          </>
        )}
        {step === 'photos' && (
          <>
            <h2 className="sfwiz__title">Add your photos</h2>
            <p className="muted sfwiz__lede">Upload from your phone or computer. You can skip this and add them later.</p>
            {photoFields}
          </>
        )}
        {step === 'about' && (
          <>
            <h2 className="sfwiz__title">Tell buyers about it</h2>
            <p className="muted sfwiz__lede">A few lines and facts so people know whether to follow you. All optional.</p>
            {aboutFields}
          </>
        )}
        {step === 'payment' && (
          <>
            <h2 className="sfwiz__title">How you get paid</h2>
            <p className="muted sfwiz__lede">Optional now, but buyers cannot pay you directly until one of these is filled.</p>
            {paymentFields}
          </>
        )}
        {step === 'review' && (
          <>
            <h2 className="sfwiz__title">Check and open</h2>
            <p className="muted sfwiz__lede">This is how buyers will see your shop. Everything can be changed later.</p>
            {preview}
            {!hasPayment && (
              <p className="notice">No payment details yet — add them from Shop settings before your first sale.</p>
            )}
          </>
        )}

        {error && <ErrorNotice message={error} />}

        <div className="sfwiz__nav">
          {index > 0 && (
            <button type="button" className="btn btn--quiet" onClick={() => go(index - 1)}>
              <Icon name="back" size={14} /> Back
            </button>
          )}
          <button type="submit" className="btn btn--lg sfwiz__next"
            disabled={busy || (index === 0 && (!nameReady || handleChecking))}>
            {index === SHOP_STEPS.length - 1
              ? (busy ? 'Opening…' : 'Open my storefront')
              : optionalEmpty ? 'Skip for now' : 'Next'}
          </button>
        </div>
      </form>
    </div>
  );
}

/** One titled block of Shop settings: a quiet heading, then its fields. */
function SettingsSection({ id, title, note, children }: { id?: string; title: string; note: string; children: ReactNode }) {
  return (
    <section className="sfsec" id={id ? `sfsec-${id}` : undefined}>
      <header className="sfsec__head">
        <h3 className="sfsec__title">{title}</h3>
        <p className="sfsec__note">{note}</p>
      </header>
      <div className="sfsec__body">{children}</div>
    </section>
  );
}

/* ── Items ──────────────────────────────────────────────────────────────── */

/** What is listed, and the way back to the lots that carry it. */
type Shelf = 'available' | 'drafts' | 'sold_out' | 'expired' | 'drops';
type ItemSort = 'new' | 'price_high' | 'price_low' | 'views' | 'stock';

const ITEM_SORTS: { id: ItemSort; label: string }[] = [
  { id: 'new', label: 'Newest' },
  { id: 'price_high', label: 'Price: high to low' },
  { id: 'price_low', label: 'Price: low to high' },
  { id: 'views', label: 'Most viewed' },
  { id: 'stock', label: 'Lowest stock' },
];

/** A narrower look at the shelf, reached from a count above it. */
const FINDS: Record<string, { label: string; test: (listing: Listing) => boolean }> = {
  low: { label: 'Low on stock', test: (listing) => isLowStock(listing) },
  ending: { label: `Ending in ${EXPIRY_WARNING_HOURS}h`, test: (listing) => !isOffSale(listing) && expiresSoon(listing) },
  // The shop coach's "need more detail": fewer than three photos, or a description too short to say much.
  thin: { label: 'Needs more detail', test: (listing) => listing.photos.length < 3 || (listing.description ?? '').trim().length < 60 },
};

/**
 * The shop's shelf: what is on sale, what was started, what ran out.
 *
 * One row to find things - a search and a sort - one row of shelves, and the
 * items. Everything a shop does to several at once is behind Select.
 */
function MyItems({ store }: { store: StoreAccess }) {
  const [data, setData] = useState<{ listings: Listing[] } | null>(null);
  const [drafts, setDrafts] = useState<DraftCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // "Add to a power sale" from a saved calculation lands here, with it.
  const saleCalcs = (useLocation().state as { saleCalcs?: SavedCalc[] } | null)?.saleCalcs;
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const base = useShopBase();
  /* Shelf, search and sort live in the URL, so opening an item and coming
     back lands on the same list - and a count above the tab can point at one. */
  const find = FINDS[params.get('find') ?? ''] ? params.get('find')! : null;
  const shelf: Shelf = saleCalcs?.length || params.get('view') === 'power' ? 'drops'
    : find ? 'available'
      : (['drafts', 'sold_out', 'expired', 'drops'] as const).find((entry) => entry === params.get('shelf')) ?? 'available';
  const query = params.get('q') ?? '';
  const sort = ITEM_SORTS.find((entry) => entry.id === params.get('sort'))?.id ?? 'new';
  const setParam = (changes: Record<string, string | null>) => setParams((current) => {
    const copy = new URLSearchParams(current);
    for (const [key, value] of Object.entries(changes)) {
      if (value) copy.set(key, value); else copy.delete(key);
    }
    return copy;
  }, { replace: true });

  const [editing, setEditing] = useState<Listing | null>(null);
  /** An import listing being pointed at a lot, from its own card. */
  const [notice, setNotice] = useState<string | null>(null);
  /** Several listings picked to change at once; null while not picking. */
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkPct, setBulkPct] = useState('');
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  /** Drafts whose delete is on its way, so their row shows a spinner. */
  const [deletingDrafts, setDeletingDrafts] = useState<ReadonlySet<string>>(new Set());
  // Opened from the shop header's "Bulk listing".
  useEffect(() => {
    if (params.get('import') !== '1') return;
    setImporting(true);
    setParams((current) => { const copy = new URLSearchParams(current); copy.delete('import'); return copy; }, { replace: true });
  }, [params, setParams]);

  const load = useCallback(() => {
    void api
      .myListings(store.ownerId, { deals: true })
      .then(setData)
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load your listings.'),
      );
    void api.drafts(store.ownerId).then((result) => setDrafts(result.drafts)).catch(() => setDrafts([]));
  }, [store.ownerId]);
  useEffect(load, [load]);

  if (error) return <ErrorNotice message={error} />;

  const all = data?.listings ?? [];
  // Expired is read off the clock, and takes in a pre-order whose bookings
  // closed; sold out only ever applies to a counted item.
  const shelfOf = (listing: Listing): Shelf =>
    listing.status === 'draft' ? 'drafts' : isOffSale(listing) ? 'expired' : listing.status === 'sold_out' ? 'sold_out' : 'available';
  const counts = { available: 0, expired: 0, sold_out: 0, drafts: 0 };
  for (const listing of all) counts[shelfOf(listing) as keyof typeof counts] += 1;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (listing: Listing) => words.every((word) =>
    `${listing.title} ${listing.category} ${(listing.tags ?? []).join(' ')}`.toLowerCase().includes(word));
  /** Listings saved without being published: on the Drafts shelf, under the forms kept half-written. */
  const unpublished = all.filter((listing) => listing.status === 'draft' && matches(listing));
  const order: Record<ItemSort, (a: Listing, b: Listing) => number> = {
    new: (a, b) => b.createdAt.localeCompare(a.createdAt),
    price_high: (a, b) => b.priceMinor - a.priceMinor,
    price_low: (a, b) => a.priceMinor - b.priceMinor,
    views: (a, b) => b.viewCount - a.viewCount,
    // A counted item before one with no fixed count, fewest left first.
    stock: (a, b) => (a.quantityMode === 'multiple' ? Infinity : a.quantityAvailable)
      - (b.quantityMode === 'multiple' ? Infinity : b.quantityAvailable),
  };
  const mine = all
    .filter((listing) => shelfOf(listing) === shelf && matches(listing) && (!find || FINDS[find]!.test(listing)))
    .sort(order[sort]);
  const shownDrafts = (drafts ?? []).filter((draft) => words.every((word) => draft.title.toLowerCase().includes(word)));
  const chosen = picked ? mine.filter((listing) => picked.has(listing.id)) : [];
  const many = (n: number) => (n === 1 ? '1 listing' : `${n} listings`);

  /* The same change to every picked listing, in one request. Each is answered
     for by name, so one refused (a price below the floor, an offer it would
     break) is said and the rest still change. */
  async function applyToPicked(label: string, change: (listing: Listing) => Parameters<typeof api.batchListings>[0][number]) {
    if (chosen.length === 0) return;
    setBulkBusy(true);
    setNotice(null);
    setBulkError(null);
    try {
      const answer = await api.batchListings(chosen.map(change));
      const refused = answer.results.filter((entry) => !entry.ok)
        .map((entry) => `${chosen.find((listing) => listing.id === entry.id)?.title ?? 'One listing'}: ${entry.message ?? 'not changed'}`);
      if (refused.length > 0) setBulkError(`${answer.done} ${label}. ${refused.join(' ')}`);
      else setNotice(`${many(answer.done)} ${label}.`);
    } catch (err) {
      setBulkError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    }
    setBulkBusy(false);
    setPicked(null);
    setBulkPct('');
    load();
  }

  const pct = Number(bulkPct);
  const pctOk = bulkPct.trim() !== '' && Number.isFinite(pct) && pct !== 0 && pct > -90 && pct <= 500;
  /** A new price a whole rupee, so ₹999 up 10% reads ₹1,099 and not ₹1,098.90. */
  const repriced = (listing: Listing) => Math.max(100, Math.round((listing.priceMinor * (1 + pct / 100)) / 100) * 100);

  async function removeDraft(draft: DraftCard) {
    if (!await confirmAsk({
      title: 'Delete this draft?',
      body: `${draft.title || 'This untitled draft'} has not been published. Deleting it cannot be undone.`,
      action: 'Delete draft',
    })) return;
    setDeletingDrafts((current) => new Set(current).add(draft.id));
    const gone = await api.deleteDraft(draft.id, store.ownerId).then(() => true, () => false);
    // Drop the row as soon as the server says it is gone, rather than
    // waiting on the reload; on a failure the row comes back to life.
    if (gone) setDrafts((current) => current?.filter((each) => each.id !== draft.id) ?? current);
    setDeletingDrafts((current) => { const next = new Set(current); next.delete(draft.id); return next; });
    load();
  }

  const shelves: { id: Shelf; label: string; count?: number }[] = [
    { id: 'available', label: 'On sale', count: counts.available },
    { id: 'drafts', label: 'Drafts', count: (drafts?.length ?? 0) + counts.drafts },
    { id: 'sold_out', label: 'Sold out', count: counts.sold_out },
    { id: 'expired', label: 'Expired', count: counts.expired },
    { id: 'drops', label: 'Live drops' },
  ];

  return (
    <div className="stack">
      <div className="findbar">
        <label className="findbar__search">
          <Icon name="search" size={16} />
          <input type="search" value={query} placeholder="Search your listings" aria-label="Search your listings"
            onChange={(event) => setParam({ q: event.target.value || null })} />
        </label>
        {shelf !== 'drafts' && shelf !== 'drops' && (
          <Select className="findbar__sort" value={sort} aria-label="Sort listings"
            onChange={(event) => setParam({ sort: event.target.value === 'new' ? null : event.target.value })}>
            {ITEM_SORTS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </Select>
        )}
      </div>

      <div className="segwrap">
        <SegTabs label="Shelf" value={shelf}
          onChange={(next) => { setPicked(null); setParam({ shelf: next === 'available' ? null : next, find: null, view: null }); }}
          tabs={shelves.filter((entry) => entry.id === 'available' || entry.id === 'drops' || entry.id === shelf || (entry.count ?? 0) > 0)} />
      </div>

      {find && (
        <p className="findnote">
          Showing <b>{FINDS[find]!.label.toLowerCase()}</b>
          <button type="button" className="linkbtn" onClick={() => setParam({ find: null })}>Show all</button>
        </p>
      )}

      {notice && <p className="notice notice--ok" role="status">{notice}</p>}
      {bulkError && <ErrorNotice message={bulkError} />}

      {shelf !== 'drops' && shelf !== 'drafts' && picked ? (
        <div className="bulkbar itembulk" role="group" aria-label="Change several listings">
          <span><b>{picked.size}</b> picked ·{' '}
            <button type="button" className="linkbtn" onClick={() => setPicked(
              picked.size === mine.length ? new Set() : new Set(mine.map((listing) => listing.id)))}>
              {picked.size === mine.length ? 'None' : 'All'}
            </button>
          </span>
          {shelf === 'available' && (
            <>
              <label className="bulkbar__pct">
                Price
                <input inputMode="decimal" placeholder="+10 or -15" value={bulkPct} aria-label="Change price by percent"
                  onChange={(event) => setBulkPct(event.target.value.replace(/[^\d.+-]/g, ''))} />%
              </label>
              <button type="button" className="btn btn--sm" disabled={bulkBusy || chosen.length === 0 || !pctOk}
                onClick={() => void applyToPicked('repriced', (listing) => ({ id: listing.id, edit: { priceMinor: repriced(listing) } }))}>
                Apply
              </button>
              <button type="button" className="btn btn--sm btn--ghost" disabled={bulkBusy || chosen.length === 0}
                onClick={async () => {
                  if (!await confirmAsk({
                    title: `Take ${many(chosen.length)} off sale?`,
                    body: 'They move to Expired, where they can be made available again. Orders already placed are not touched.',
                    action: 'Take off sale',
                  })) return;
                  void applyToPicked('taken off sale', (listing) => ({ id: listing.id, expire: true }));
                }}>
                Take off sale
              </button>
            </>
          )}
          {shelf === 'expired' && (
            <button type="button" className="btn btn--sm" disabled={bulkBusy || chosen.length === 0}
              onClick={() => {
                // Clearing the expiry cannot reopen a pre-order: its booking cutoff
                // has passed. That is moved on the listing, under its pre-order.
                const closed = chosen.filter((listing) => listing.preOrder && bookingsClosed(listing.preOrder));
                if (closed.length > 0) {
                  setNotice(null);
                  setBulkError(`${closed.map((listing) => listing.title).join(', ')}: bookings closed. Open ${closed.length === 1 ? 'it' : 'each'} and tap Reopen bookings to start a fresh run on the same listing, or unpick ${closed.length === 1 ? 'it' : 'them'}.`);
                  return;
                }
                void applyToPicked('back on sale', (listing) => ({ id: listing.id, edit: { expiresAt: null } }));
              }}>
              Make available again
            </button>
          )}
          {shelf !== 'available' && (
            <button type="button" className="btn btn--sm btn--ghost" disabled={bulkBusy || chosen.length === 0}
              onClick={async () => {
                if (!await confirmAsk({
                  title: `Remove ${many(chosen.length)} from your shop?`,
                  body: 'They leave your shelf for good. Orders already placed keep their own record of what was bought.',
                  action: 'Remove',
                })) return;
                void applyToPicked('removed', (listing) => ({ id: listing.id, remove: true }));
              }}>
              Remove
            </button>
          )}
          <button type="button" className="btn btn--sm btn--quiet" disabled={bulkBusy}
            onClick={() => { setPicked(null); setBulkPct(''); }}>Done</button>
        </div>
      ) : (
        <div className="shelfacts">
          {shelf !== 'drops' && shelf !== 'drafts' && mine.length > 1 && (
            <button type="button" className="linkbtn" onClick={() => setPicked(new Set())}>
              <Icon name="check" size={14} /> Select
            </button>
          )}
          {shelf !== 'drops' && (
            <button type="button" className="linkbtn" onClick={() => setImporting(true)}>
              <Icon name="layers" size={14} /> Bulk listing
            </button>
          )}
        </div>
      )}

      {shelf === 'drops' ? (
        <Later><PowerSalePanel storeId={store.ownerId} storeName={store.name} startWith={saleCalcs} /></Later>
      ) : shelf === 'drafts' ? (
        !drafts ? <SkelCards n={2} h={72} /> : shownDrafts.length + unpublished.length === 0 ? (
          <EmptyState title={query ? 'No draft matches that' : 'No drafts'}>
            A listing you start and leave is kept here, on every device, for 3 months. You can keep up to {MAX_LISTING_DRAFTS}.
          </EmptyState>
        ) : (
          <div className="draftlist">
            <p className="draftlist__note faint">
              {drafts.filter((draft) => !draft.imported).length} of {MAX_LISTING_DRAFTS} drafts used
              {drafts.some((draft) => draft.imported) && <>, and {drafts.filter((draft) => draft.imported).length} of {MAX_IMPORTED_DRAFTS} imported from a spreadsheet</>}. Each draft, with its photos, is deleted for good 3 months after you start it.
            </p>
            {shownDrafts.map((draft) => {
              const deleting = deletingDrafts.has(draft.id);
              return (
              <div key={draft.id} className={`draftrow${deleting ? ' draftrow--deleting' : ''}`} aria-busy={deleting || undefined}>
                <Link to={`/sell?store=${encodeURIComponent(store.ownerId)}&draft=${encodeURIComponent(draft.id)}`} className="draftrow__main">
                  <Thumb seed={draft.id} label={draft.title || 'Draft'} photo={draft.photoUrl ? { url: draft.photoUrl } : null} className="thumb draftrow__art" />
                  <span className="draftrow__text">
                    <b>{draft.title || 'Untitled draft'}</b>
                    <span className="faint">
                      {[draft.priceMinor ? formatMoney(draft.priceMinor) : 'No price yet', draft.category, `edited ${timeAgo(draft.updatedAt)}`]
                        .filter(Boolean).join(' · ')}
                    </span>
                    <span className={`draftrow__ends${draftDaysLeft(draft.createdAt) <= 7 ? ' draftrow__ends--soon' : ''}`}>
                      {draftExpiryWords(draft.createdAt)}
                    </span>
                  </span>
                  <span className="draftrow__go">Continue</span>
                </Link>
                <button type="button" className="iconbtn" aria-label={`Delete draft ${draft.title || 'Untitled draft'}`}
                  disabled={deleting} onClick={() => void removeDraft(draft)}>
                  {deleting ? <Spinner size={16} label="Deleting draft" /> : <Icon name="trash" size={16} />}
                </button>
              </div>
              );
            })}
            {unpublished.map((listing) => (
              <div key={listing.id} className="draftrow">
                <Link to={`/listing/${listing.id}`} className="draftrow__main">
                  <Thumb seed={listing.id} label={listing.title} photo={leadPhoto(listing)} className="thumb draftrow__art" />
                  <span className="draftrow__text">
                    <b>{listing.title}</b>
                    <span className="faint">{[formatMoney(listing.priceMinor, listing.currency), listing.category, 'not published'].join(' · ')}</span>
                  </span>
                  <span className="draftrow__go">Open</span>
                </Link>
              </div>
            ))}
          </div>
        )
      ) : !data ? (
        <SkelCards n={3} h={96} chips={1} />
      ) : (
        <>
          {mine.length === 0 && (
            <EmptyState title={query || find ? 'Nothing matches that'
              : shelf === 'expired' ? 'Nothing expired' : shelf === 'sold_out' ? 'Nothing sold out' : 'Nothing listed yet'}>
              {query || find
                ? 'Try another word, or clear the search.'
                : shelf === 'available'
                  ? `Everything you list goes out under ${store.name}. It takes about a minute.`
                  : 'Items land here on their own and can be brought back from here.'}
            </EmptyState>
          )}
          {/* The same collectible card buyers see on the Buy tab, so a shop
              reads its shelf the way its customers do - rarity included. */}
          <div className="grid qgrid">
            {mine.map((listing) => (
              <ShelfCard key={listing.id} listing={listing} onEdit={() => setEditing(listing)}
                picked={picked ? picked.has(listing.id) : undefined}
                onPick={() => setPicked((current) => {
                  if (!current) return current;
                  const next = new Set(current);
                  if (next.has(listing.id)) next.delete(listing.id); else next.add(listing.id);
                  return next;
                })}
                onOpenLot={(lotId) => navigate(`${base}?tab=lots&lot=${encodeURIComponent(lotId)}`)} />
            ))}
          </div>
        </>
      )}
      {editing && (
        <EditListingDialog listing={editing} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }} />
      )}
      {importing && (
        <ImportListings store={store} importedNow={(drafts ?? []).filter((draft) => draft.imported).length} onClose={() => setImporting(false)}
          onDone={(made) => {
            setImporting(false);
            setNotice(`${made === 1 ? '1 draft' : `${made} drafts`} made. Add photos to each and publish.`);
            setParam({ shelf: 'drafts', find: null });
            load();
          }} />
      )}
    </div>
  );
}

/** One line of a spreadsheet, split on commas, with "quoted, fields" kept whole. */
function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ',' || char === '\t') { cells.push(cell.trim()); cell = ''; }
    else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

interface ImportRow { title: string; price: string; category: string; quantity: string; description: string; tags: string }

/** The rows of a pasted or uploaded sheet: a header naming the columns, then one item a line. */
function readSheet(text: string): { rows: ImportRow[]; problem: string | null } {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) return { rows: [], problem: lines.length === 0 ? null : 'Add at least one item under the header row.' };
  const head = csvCells(lines[0]!).map((name) => name.toLowerCase());
  const at = (names: string[]) => head.findIndex((name) => names.includes(name));
  const cols = {
    title: at(['title', 'name', 'item']), price: at(['price', 'price (₹)', 'price (inr)', 'mrp']),
    category: at(['category']), quantity: at(['quantity', 'qty', 'stock']),
    description: at(['description', 'details']), tags: at(['tags']),
  };
  if (cols.title < 0) return { rows: [], problem: 'The first row needs a "title" column.' };
  const rows = lines.slice(1).map((line) => {
    const cells = csvCells(line);
    const pick = (index: number) => (index >= 0 ? cells[index] ?? '' : '');
    const category = canonicalCategory(pick(cols.category)) ?? '';
    return {
      title: pick(cols.title), price: pick(cols.price).replace(/[^\d.]/g, ''), category,
      quantity: pick(cols.quantity).replace(/\D/g, ''), description: pick(cols.description), tags: pick(cols.tags),
    };
  }).filter((row) => row.title);
  return { rows, problem: rows.length === 0 ? 'No row has a title.' : null };
}

const IMPORT_MAX = MAX_IMPORTED_DRAFTS;
const IMPORT_SAMPLE = 'title,price,category,quantity,tags\n"1/7 scale figure, sealed",1450,Figures,3,"resin, sealed"';

/**
 * Many listings started at once, from a spreadsheet.
 *
 * A shop that lists forty of the same kind of thing already has them in a
 * sheet. Each row becomes a draft - not a live listing - because a listing
 * needs its photos and its category's own answers, and those are added on the
 * listing form, one tap from the Drafts shelf.
 */
function ImportListings({ store, importedNow, onClose, onDone }: {
  store: StoreAccess;
  /** Imported drafts the shop already has: the allowance left is what this import can make. */
  importedNow: number;
  onClose: () => void;
  onDone: (made: number) => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { rows, problem } = useMemo(() => readSheet(text), [text]);
  const room = Math.max(0, IMPORT_MAX - importedNow);
  const taking = rows.slice(0, room);

  async function make() {
    setBusy(true);
    setError(null);
    let made = 0;
    try {
      for (const row of taking) {
        await api.saveDraft({
          title: row.title, price: row.price, description: row.description, tags: row.tags,
          ...(row.category ? { category: row.category } : {}),
          ...(row.quantity ? { terms: { quantityMode: 'fixed', quantity: row.quantity } } : {}),
        }, null, store.ownerId, true);
        made += 1;
      }
      onDone(made);
    } catch (err) {
      setError(`${made} made. ${err instanceof ApiRequestError ? err.message : 'The rest did not save.'}`);
      setBusy(false);
    }
  }

  return (
    <Modal title="Bulk listing" onClose={onClose}>
      <div className="stack">
        <p className="muted">
          Paste rows from a sheet, or choose a .csv file. The first row names the columns: <b>title</b>, and any of
          price, category, quantity, description, tags. Each row becomes a draft to add photos to and publish.
          Imports do not use up your {MAX_LISTING_DRAFTS} drafts: up to {IMPORT_MAX} imported drafts can wait at once
          {importedNow > 0 ? <> ({room} {room === 1 ? 'place' : 'places'} left)</> : null}.
        </p>
        <textarea rows={7} value={text} placeholder={IMPORT_SAMPLE} aria-label="Spreadsheet rows"
          onChange={(event) => setText(event.target.value)} />
        <input type="file" accept=".csv,text/csv,text/plain" aria-label="Choose a CSV file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void file.text().then(setText);
          }} />
        {problem && <p className="field__hint" role="status">{problem}</p>}
        {taking.length > 0 && (
          <div className="importlist" aria-label="What will be made">
            {taking.slice(0, 5).map((row, index) => (
              <span key={index} className="importlist__row">
                <b>{row.title}</b>
                <span className="faint">{[row.price ? `₹${row.price}` : null, row.category, row.quantity ? `${row.quantity} in stock` : null].filter(Boolean).join(' · ')}</span>
              </span>
            ))}
            {taking.length > 5 && <span className="faint">and {taking.length - 5} more</span>}
            {rows.length > room && <span className="field__hint">Only the first {room} rows are taken now. Publish some imported drafts to make room for the rest.</span>}
          </div>
        )}
        {error && <ErrorNotice message={error} />}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn--quiet" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="btn" disabled={busy || taking.length === 0} onClick={() => void make()}>
            {busy ? 'Making drafts…' : taking.length ? `Make ${taking.length === 1 ? '1 draft' : `${taking.length} drafts`}` : 'Make drafts'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * One of the shop's own listings as a Quest loot card: framed in its rarity,
 * the condition stamped on, with the shop's own numbers - stock, views,
 * saves, lot - where a buyer would see the seller's crest.
 */
function ShelfCard({ listing, onEdit, onOpenLot, picked, onPick }: {
  listing: Listing;
  /** Set while several are being picked: the card toggles instead of opening. */
  picked?: boolean;
  onPick?: () => void;
  onEdit: () => void;
  /** Open the lot this listing's sales go into. */
  onOpenLot: (lotId: string) => void;
  /** Point an import with no lot at one. */
}) {
  const rarity = listingRarity(listing);
  const tier = rarity.tier;
  const view = listing.preOrder ? preOrderView(listing.preOrder) : null;
  const sourcing = listing.sourcing;
  const expired = isOffSale(listing);
  return (
    <Link to={`/listing/${listing.id}`} className={`qloot qloot--${tier ?? 'plain'}${picked ? ' qpicked' : ''}`}
      aria-pressed={picked === undefined ? undefined : picked}
      onClick={picked === undefined ? undefined : (event) => { event.preventDefault(); onPick?.(); }}>
      <Thumb seed={listing.id} label={listing.title} photo={leadPhoto(listing)} className="thumb qloot__art">
        {picked !== undefined && <span className={`qpick${picked ? ' is-on' : ''}`} aria-hidden="true">{picked ? '✓' : ''}</span>}
        {tier && <RarityRibbon tier={tier} />}
        <span className="qgrade" title="Condition">{factsOf(listing).condition}</span>
        {expired
          ? <span className="qsticker-tag qsticker-tag--drop">Expired</span>
          : listing.status === 'sold_out'
            ? <span className="qsticker-tag qsticker-tag--drop">Sold out</span>
            : listing.privateFor ? <span className="qsticker-tag">🤝 Private deal</span>
            : isTakingBookings(listing.preOrder) && <span className="qsticker-tag">Pre-order</span>}
        <DropTag on={listing.channelDrop} />
      </Thumb>
      <AdvanceStrip percent={listing.advancePercent} flatMinor={listing.advanceFlatMinor} />

      <div className="qloot__body">
        <span className="qloot__title">{listing.title}</span>
        <span className="pricerow">
          <span className="qloot__price">{formatMoney(listing.priceMinor, listing.currency)}</span>
          <EarnPill amountMinor={earnOf(listing)} currency={listing.currency} />
        </span>
        <span className="qloot__meta">
          <b className={sourcing === 'in_hand' ? 'qok' : ''}>{SOURCING_LABELS[sourcing]}</b>
          {' · '}{listing.category}
        </span>
        <span className="shelf__chips">
          <StockChip listing={listing} />
          {isLowStock(listing) && !expired && <span className="lowchip">Low stock</span>}
        </span>
        <ExpiryChip listing={listing} />

        {view && (
          <span className="qloot__lv">
            <span className="qloot__lvlabel">LV {view.committed}/{view.fillThreshold}</span>
            <XpBar progress={view.committed / view.fillThreshold} tone={tier === 'legendary' ? 'gold' : 'violet'} />
          </span>
        )}
        {/* The ⏳ chip above already counts down to the end: "Ends in 2h" beside
            "1h left" said the same thing twice, and disagreed. As on the feed's cards. */}
        {(() => {
          const why = rarity.reasons
            .filter((reason) => !listing.expiresAt || !(reason.startsWith('Ends in') || reason === 'Last hour'))
            .slice(0, 2);
          return why.length > 0 ? <span className="qloot__why">{why.join(' · ')}</span> : null;
        })()}

        <span className="qloot__foot shelf__foot">
          <span className="faint"><Svg name="views" size={13} /> {listing.viewCount} · ♥ {listing.likeCount ?? 0}</span>
          {/* A listing joins a lot only through its orders; once one has,
              the badge is the way to that lot. */}
          {listing.lotId ? (
            <button type="button" className="badge badge--link"
              onClick={(event) => { event.preventDefault(); event.stopPropagation(); onOpenLot(listing.lotId!); }}>
              📦 Open its lot
            </button>
          ) : null}
        </span>
        <button type="button" className="btn btn--ghost btn--sm shelf__edit"
          onClick={(event) => { event.preventDefault(); event.stopPropagation(); onEdit(); }}>
          {expired ? '✨ Make available again' : '✏️ Edit'}
        </button>
      </div>
    </Link>
  );
}

/** What a seller can be looking for on this screen. */
type OrderFilter = 'all' | 'answer' | 'nolot' | 'unpaid' | 'moving';

/** Delivered: the buyer confirmed it, or the seller ticked it delivered on the
 *  lot's own item list. The parcel's journey is over - but the order is not
 *  finished until the buyer has had their say (see isCompleted). */
function isDelivered(row: SaleRow): boolean {
  return !isClosed(row) && (row.status === 'delivered' || Boolean(row.deliveredAt));
}

/** Completed: delivered, and the buyer said it arrived (or the window to say
 *  so closed, or the held money was settled). The seller's own Delivered tick
 *  alone keeps it Active, waiting on the buyer. */
function isCompleted(row: SaleRow): boolean {
  return isDelivered(row) && row.buyerSettled !== false;
}

/** Delivered by the seller's word, and the buyer has not said it arrived yet. */
function awaitingBuyer(row: SaleRow): boolean {
  return isDelivered(row) && row.buyerSettled === false;
}

/** Called off for good - turned down, cancelled, or cancelled with the money sent back. */
function isClosed(row: SaleRow): boolean {
  return row.status === 'rejected' || row.status === 'cancelled' || row.status === 'cancelled_reversed';
}

/** The item's own presses on its line, in route order - the lot's moves left out. */
function itemButtonsOf(row: SaleRow) {
  return (row.serial ?? []).flatMap((button) => (button.kind === 'item' ? [button] : []));
}

/**
 * Whether the order has reached its packing stage: its pack button (or
 * Dispatched, on a route with none) is next, or already behind it. From here
 * on money still owed is shown with a shaking sign, and said before every press.
 */
function fromPacking(row: SaleRow): boolean {
  if (!row.serial) {
    return Boolean(row.dispatchedAt) || Boolean(row.next
      && (isPackButton({ key: row.next.checkpoint, label: row.next.label }) || row.next.checkpoint === 'dispatched' || row.next.checkpoint === 'delivered'));
  }
  const items = itemButtonsOf(row);
  const pack = items.findIndex((button) => isPackButton(button));
  const from = pack >= 0 ? pack : items.findIndex((button) => button.key === 'dispatched');
  if (from < 0) return false;
  if (items.slice(from).some((button) => button.done)) return true;
  const next = nextItemButton(row.serial);
  return next ? items.findIndex((button) => button.key === next.key) >= from : false;
}

/** Money still owed on an order at its packing stage or later. */
function dueFromPacking(row: SaleRow): boolean {
  return row.outstandingMinor > 0 && !isClosed(row) && !isDelivered(row) && fromPacking(row);
}

/** Whether this order has the button pressed. */
function isPressed(row: SaleRow, key: string): boolean {
  if (key === 'delivered' && isDelivered(row)) return true;
  if (key === 'dispatched' && row.dispatchedAt) return true;
  return itemButtonsOf(row).some((button) => button.key === key && button.done);
}

/**
 * The customer's other orders pressed together with this one on `key` - one
 * press for their box - and still pressed there: an undo of it takes them
 * back too. Empty when it was pressed on its own.
 */
function pressedTogether(row: SaleRow, key: string, rows: readonly SaleRow[]): SaleRow[] {
  return pressedWith(key, row.pressTags, rows.filter((other) => other.id !== row.id && other.buyerId === row.buyerId),
    (other) => other.pressTags, (other) => isPressed(other, key));
}

/**
 * Whether a group's box is older than the press being undone: they were all
 * packed by one press. If not, the press being undone is the one that boxed
 * them, and undoing it unpacks them too.
 */
function packedTogether(row: SaleRow, group: readonly SaleRow[]): boolean {
  return itemButtonsOf(row).filter((button) => isPackButton(button)).some((button) => {
    const id = row.pressTags?.[button.key]?.id;
    return Boolean(id) && group.every((other) => other.pressTags?.[button.key]?.id === id);
  });
}

/** The warning said with a press on an order with money still owed, from the packing stage on. */
function owedAlertFor(rows: readonly SaleRow[], key: string, label: string) {
  const act = key === 'dispatched' ? 'dispatch' : key === 'delivered' ? 'deliver' : isPackButton({ key, label }) ? 'pack' : 'step';
  return <OwedAlert act={act} who={rows[0]?.buyer?.name ?? 'The customer'} lines={owedLines(rows)} />;
}

type OrderState = 'active' | 'completed' | 'closed';

function stateOf(row: SaleRow): OrderState {
  return isClosed(row) ? 'closed' : isCompleted(row) ? 'completed' : 'active';
}

const ORDER_STATE_LABELS: Record<OrderState, string> = {
  active: 'Active',
  completed: 'Completed',
  closed: 'Cancelled',
};

/**
 * Every customer purchase, one card each.
 *
 * This was the Payments screen, and payments was too narrow a name for it.
 * Money is one of six things an order needs answering about and the other five
 * had nowhere to live: whether the piece has reached the warehouse, whether it
 * is in a lot, which lot, where that lot has got to, and whether the
 * buyer has been told any of it. Those answers were spread across three
 * screens, so the normal working day was a tour.
 *
 * Nothing that answered a payment has been taken away. It is on the card now,
 * next to the rest of what the order needs.
 */
export function Orders({ store, lotId, onChanged, onTracking, onCrew }: {
  store: StoreAccess;
  /**
   * One lot's orders only, worked customer by customer - the lot's own
   * Customers & Orders section. The cards are these same cards, so the two
   * screens can never disagree about what an order needs.
   */
  lotId?: string;
  /** Something here moved the lot or an item in it: the lot screen re-reads its header. */
  onChanged?: () => void;
  /** Where "check the items in" goes when this is drawn inside the lot. */
  onTracking?: () => void;
  /** The lot's Crew, where a domestic handler is added - drawn inside the lot only. */
  onCrew?: () => void;
}) {
  const [data, setData] = useState<SalesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<SaleRow | null>(null);
  const [cancelling, setCancelling] = useState<SaleRow | null>(null);
  const [filing, setFiling] = useState<SaleRow[] | null>(null);
  /** Said once something is filed, so the order leaving the list is not a mystery. */
  const [notice, setNotice] = useState<string | null>(null);
  const [denyingClaim, setDenyingClaim] = useState<SaleRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirm();
  /** A lot being moved on to its next step, from a Move button on a card. */
  const [movingLot, setMovingLot] = useState<string | null>(null);
  /*
   * Both filters live in the URL, so opening an order and coming back lands
   * on the same list it was opened from - not "All, Active" with the order
   * somewhere below the fold.
   */
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const filter = (['all', 'answer', 'nolot', 'unpaid', 'moving'] as const).find((entry) => entry === params.get('show')) ?? 'all';
  /** Typed into the search box: a buyer, an item, or an order's number. */
  const query = lotId ? '' : params.get('q') ?? '';
  /** Delivered is done, called off is closed; everything else is still being worked. */
  const statusFilter: OrderState = (['completed', 'closed'] as const)
    .find((entry) => entry === params.get('state')) ?? 'active';
  const setParam = (key: string, value: string) => setParams((current) => {
    const copy = new URLSearchParams(current);
    copy.set(key, value);
    return copy;
  }, { replace: true });
  const setFilter = (next: OrderFilter) => setParam('show', next);
  const setStatusFilter = (next: OrderState) => setParam('state', next);
  const here = `${location.pathname}${location.search}`;
  const focusOrder = (location.state as { focusOrder?: string } | null)?.focusOrder ?? null;
  const [glowing, setGlowing] = useState<string | null>(null);
  /*
   * Inside a lot, each customer folds to one line. The whole-list choice is
   * remembered on this device, because a seller who likes it folded likes it
   * folded every time; a customer opened on its own is just for now.
   */
  const [allOpen, setAllOpenState] = useState<boolean>(() => readCustomersOpen());
  const [openOverride, setOpenOverride] = useState<Record<string, boolean>>({});
  const setAllOpen = (open: boolean) => {
    setAllOpenState(open);
    setOpenOverride({});
    writeCustomersOpen(open);
  };

  /* Finished orders from the last ninety days, until the seller asks for the rest. */
  const [allHistory, setAllHistory] = useState(false);
  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.sales(store.ownerId, allHistory ? { history: 'all' } : {}));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your orders.');
    }
  }, [store.ownerId, allHistory]);

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * After a press: those orders and the rest of their lots, laid over the
   * book on screen - not the shop's whole book read again for one tick.
   */
  const refreshRows = useCallback(async (ids: string[]) => {
    try {
      const update = await api.sales(store.ownerId, { ids });
      setData((current) => (current ? mergeSales(current, update, ids) : update));
    } catch {
      await load();
    }
  }, [store.ownerId, load]);

  /* Coming back from an order: put it in the middle of the screen and let it
     glow for a moment, then forget the request so a reload does not repeat it. */
  useEffect(() => {
    if (!data || !focusOrder) return;
    const card = document.getElementById(`order-${focusOrder}`);
    if (card) {
      card.scrollIntoView({ block: 'center' });
      setGlowing(focusOrder);
    }
    /* It was drawn open to be found; keep it open once the request is forgotten. */
    const row = data.orders.find((entry) => entry.id === focusOrder);
    if (row) {
      setOpenOverride((current) => ({
        ...current,
        [customerKey(row)]: true,
        ...Object.fromEntries(groupKeysOf(row).map((key) => [key, true])),
      }));
    }
    navigate(here, { replace: true, state: null });
    const timer = window.setTimeout(() => setGlowing(null), 1800);
    return () => window.clearTimeout(timer);
  }, [data, focusOrder, here, navigate]);

  /** A press can be taken back for three minutes, from the undo bar. */
  const offerUndo = useUndo();

  /**
   * The order's next button, pressed from its card - or undone. The card's
   * next button comes from the server, read off the same route its timeline
   * draws, so the list is read again rather than guessed at here.
   */
  /** The order whose warehouse button was pressed with no lot to say what that means. */
  const [receiving, setReceiving] = useState<{ row: SaleRow; button: CardButton } | null>(null);
  /** An optional photo picked in that dialog, compressed; it goes with the press. */
  const [receivedPhoto, setReceivedPhoto] = useState<string | null>(null);
  const [receivedShowTo, setReceivedShowTo] = useState<PhotoAudience[]>(['buyer']);

  async function refresh(ids: string[]) {
    await refreshRows(ids);
    onChanged?.();
  }

  /**
   * Taking back a press made for several of the customer's orders at once:
   * one take-back for all of them, as it was one press. The confirmation
   * (on the order's buttons) has already listed every one.
   */
  async function undoTogether(row: SaleRow, group: SaleRow[], button: CardButton) {
    const all = [row, ...group];
    const ids = all.map((one) => one.id);
    const tag = row.pressTags?.[button.checkpoint];
    const pending = tag?.until && Date.parse(tag.until) > Date.now() ? tag.id : undefined;
    const unpack = isPackButton({ key: button.checkpoint, label: button.label }) || !packedTogether(row, group);
    setBusy(row.id);
    setError(null);
    try {
      const result = await api.setBox(ids, button.checkpoint, false, { pack: unpack, ...(pending ? { undoOf: pending } : {}) });
      const undo = result.undo;
      if (undo && !unpack) {
        offerUndo({
          label: `${row.buyer.name}'s ${all.length} orders: ${button.label} (undone)`,
          until: undo.until,
          undo: async () => { await api.setBox(ids, button.checkpoint, true, { undoOf: undo.id }); },
          onUndone: () => void refresh(ids),
          redo: true,
          onSettled: () => void refresh(ids),
        });
      }
      await refresh(ids);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  /** What an undo of `key` on this order takes back with it, for its confirmation: null when it was pressed alone. */
  function togetherOf(row: SaleRow, key: string) {
    const group = pressedTogether(row, key, book);
    if (group.length === 0) return null;
    return {
      names: [row.itemName, ...group.map((one) => one.itemName)],
      unpacks: !isPackButton({ key, label: '' }) && !packedTogether(row, group),
    };
  }

  async function press(row: SaleRow, button: CardButton, on: boolean, label?: string, shipment?: Shipment, asked = false) {
    /* Pressed for several of the customer's orders at once: taken back for all of them. */
    if (!on) {
      const group = pressedTogether(row, button.checkpoint, book);
      if (group.length > 0) {
        const items = itemButtonsOf(row);
        const at = items.findIndex((entry) => entry.key === button.checkpoint);
        const ahead = group.filter((other) => items.slice(at + 1).some((later) => isPressed(other, later.key)));
        if (ahead.length > 0) {
          setError(`${button.label} was pressed together with ${ahead.map((one) => one.itemName).join(', ')}, which ${ahead.length === 1 ? 'has' : 'have'} moved on since. Undo the later step there first.`);
          return;
        }
        await undoTogether(row, group, button);
        return;
      }
    }
    /* No lot yet: ask whether it really arrived, then put it in a lot. */
    const needsLot = on && button.checkpoint === 'china_received' && !row.lotId && !row.inHand;
    if (needsLot && receiving?.row.id !== row.id) {
      setReceivedPhoto(null);
      setReceivedShowTo(['buyer']);
      setReceiving({ row, button });
      return;
    }
    /* Packing it unpaid too: allowed, and said first - once: the order's own buttons already asked with it. */
    if (on && !asked && isPackButton({ key: button.checkpoint, label: button.label }) && row.outstandingMinor > 0
      && !await confirmAsk({
        title: `📦 ${button.label} · ${pcs(pieceCount([row]))}?`,
        alert: <OwedAlert act="pack" who={row.buyer?.name ?? 'The customer'} lines={owedLines([row])} />,
        body: row.itemName,
        action: `📦 ${button.label}`,
      })) return;
    /* Sending it unpaid is allowed, but never by a slip. */
    if (on && !asked && (button.checkpoint === 'dispatched' || button.checkpoint === 'delivered')
      && row.paymentStatus !== 'paid' && row.outstandingMinor > 0
      && !await confirmAsk({
        title: `${formatMoney(row.outstandingMinor, row.currency)} is not paid yet`,
        alert: owedAlertFor([row], button.checkpoint, button.label),
        body: row.itemName,
        action: button.checkpoint === 'dispatched' ? 'Dispatch anyway' : 'Mark delivered anyway',
      })) return;
    /* Any other press from the packing stage on, with money still owed: said first too. */
    if (on && !asked && dueFromPacking(row) && !isPackButton({ key: button.checkpoint, label: button.label })
      && button.checkpoint !== 'dispatched' && button.checkpoint !== 'delivered'
      && !await confirmAsk({
        title: `${button.label}?`,
        alert: owedAlertFor([row], button.checkpoint, button.label),
        body: row.itemName,
        action: `✓ ${button.label}`,
      })) return;
    setBusy(row.id);
    setError(null);
    try {
      const photo = needsLot && receivedPhoto ? { photo: receivedPhoto, photoShowTo: receivedShowTo } : {};
      const result = await api.setCheckpoint(row.id, button.checkpoint, on, { ...(label ? { label } : shipment), ...photo });
      if (on) {
        playStepMovie({
          kind: movieKindFor(button.checkpoint, button.step || button.label), title: stepTitle(button.checkpoint, button.step || button.label),
          sub: shipment?.awb ? `${row.itemName} · AWB ${shipment.awb}` : `${row.itemName} · ${pcs(pieceCount([row]))}`,
          items: [{ name: row.itemName, photoUrl: row.photoUrl }],
        });
      }
      setReceiving(null);
      setReceivedPhoto(null);
      const undo = result.undo;
      if (undo) {
        offerUndo({
          label: `${row.itemName}: ${button.label}${on ? '' : ' (undone)'}`,
          until: undo.until,
          undo: async () => { await api.setCheckpoint(row.id, button.checkpoint, !on, undefined, undo.id); },
          onUndone: () => void refresh([row.id]),
          redo: !on,
          onSettled: () => void refresh([row.id]),
        });
      }
      await refresh([row.id]);
      /* Received, and still not in a lot: that is the next and only step. */
      if (needsLot) setFiling([row]);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  /** The seller's go-ahead for several orders at once - a customer's whole parcel. */
  async function markReady(rows: SaleRow[], on: boolean) {
    const todo = rows.filter((row) => Boolean(row.readyAt) !== on && (!on || row.arrived));
    if (todo.length === 0) return;
    setBusy(todo[0]!.id);
    setError(null);
    try {
      // The whole parcel in one request; any one refused is said, not swallowed.
      const result = await api.setCheckpoints(todo.map((row) => row.id), 'ready_to_dispatch', on);
      await refresh(todo.map((row) => row.id));
      if (result.failed > 0) {
        setError(result.results.find((entry) => !entry.ok)?.message ?? `${result.failed} could not be marked.`);
      }
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
      await load();
    } finally {
      setBusy(null);
    }
  }

  /**
   * One customer's orders as one box. Pack all puts them in one box; the box
   * then goes out on one AWB. One request, all or none, one Undo for the lot.
   */
  async function pressBox(rows: SaleRow[], button: CardButton, opts: { pack?: boolean; shipment?: Shipment } = {}) {
    if (rows.length === 0) return;
    const sending = button.checkpoint === 'dispatched';
    const owed = rows.reduce((sum, row) => sum + Math.max(0, row.outstandingMinor), 0);
    if (opts.pack && !sending && owed > 0 && !await confirmAsk({
      title: `📦 Pack ${rows.length} orders · ${pcs(pieceCount(rows))}?`,
      alert: <OwedAlert act="pack" who={rows[0]!.buyer?.name ?? 'The customer'} lines={owedLines(rows)} />,
      body: 'They go in one box, sent later on one AWB.',
      action: `📦 Pack ${rows.length} orders`,
    })) return;
    if (!opts.pack && !sending && (button.checkpoint === 'delivered' || owed > 0) && !await confirmAsk({
      title: `${button.checkpoint === 'delivered' ? '📬 Mark delivered' : button.label} · ${rows.length} orders?`,
      alert: owed > 0 ? owedAlertFor(rows, button.checkpoint, button.label) : undefined,
      body: <>One press for all of them, undone together too: {rows.map((row) => row.itemName).join(' · ')}.
        {button.checkpoint === 'delivered' ? ' The customer is told each one arrived.' : ''}</>,
      action: button.checkpoint === 'delivered' ? `📬 Mark ${rows.length} delivered` : `✓ ${button.label} · ${rows.length} orders`,
    })) return;
    if (sending && owed > 0 && !opts.shipment && !await confirmAsk({
      title: `${formatMoney(owed, rows[0]!.currency)} is not paid yet`,
      body: `Part of this box is still owed for. You can send it on trust: the buyer is told it is unpaid, and the orders stay open until they pay or you close them.`,
      action: 'Dispatch anyway',
    })) return;
    setBusy(rows[0]!.id);
    setError(null);
    const ids = rows.map((row) => row.id);
    const items = rows.map((row) => ({ name: row.itemName, photoUrl: row.photoUrl }));
    const pieces = pcs(pieceCount(rows));
    try {
      const result = await api.setBox(ids, button.checkpoint, true, {
        pack: opts.pack, courier: opts.shipment?.courier, awb: opts.shipment?.awb,
      });
      playStepMovie({
        kind: opts.pack ? 'packed' : movieKindFor(button.checkpoint, button.step || button.label),
        title: opts.pack ? `Packed in one box` : sending ? 'Box dispatched' : button.checkpoint === 'delivered' ? 'Box delivered' : stepTitle(button.checkpoint, button.step || button.label),
        sub: sending && opts.shipment?.awb ? `${rows.length} orders · AWB ${opts.shipment.awb}` : `${rows.length} orders · ${pieces}`,
        items,
      });
      const undo = result.undo;
      if (undo) {
        offerUndo({
          label: `${rows[0]!.buyer.name}'s box: ${opts.pack ? 'packed' : button.label}`,
          until: undo.until,
          undo: async () => { await api.setBox(ids, button.checkpoint, false, { pack: opts.pack, undoOf: undo.id }); },
          onUndone: () => void refresh(ids),
          onSettled: () => void refresh(ids),
        });
      }
      await refresh(ids);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
      await load();
    } finally {
      setBusy(null);
    }
  }

  /* Several claimed payments confirmed at once - for the seller who has just
     been through their bank statement and found every one of them there. */
  async function receivedAll(rows: SaleRow[]) {
    if (rows.length === 0) return;
    if (!await confirmAsk({
      title: `Confirm ${rows.length} payments arrived?`,
      body: `${formatTotals(rows.map((row) => ({ amountMinor: row.claim?.amountMinor ?? 0, currency: row.currency })))} in all. Check each one is in your account first: a buyer is told their payment was received, and that cannot be quietly taken back.`,
      action: `Confirm all ${rows.length}`,
    })) return;
    await answerMany(rows, 'received', 'payments confirmed');
  }

  /* One request for the lot of them; one refused (sold out since, cancelled
     by the buyer) is named and the rest still go through. */
  async function answerMany(rows: SaleRow[], action: 'received', done: string) {
    setBusy(rows[0]!.id);
    setError(null);
    setNotice(null);
    try {
      const answer = await api.answerOrders(rows.map((row) => row.id), action);
      const refused = answer.results.filter((entry) => !entry.ok)
        .map((entry) => `${rows.find((row) => row.id === entry.id)?.itemName ?? 'One order'}: ${entry.message ?? 'not done'}`);
      if (refused.length > 0) setError(`${answer.done} ${done}. ${refused.join(' ')}`);
      else setNotice(`${answer.done} ${done}.`);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    }
    await load();
    setBusy(null);
  }

  /* Confirming that a claimed payment arrived needs nothing typed, so it is
     done from the row - but it cannot be taken back, so it asks once first.
     Denying still needs a reason, so that opens its own small dialog. */
  async function settleReceived(row: SaleRow) {
    const sure = await confirm({
      title: row.claim?.amountMinor ? `Is ${formatMoney(row.claim.amountMinor)} in your account?` : 'Did this payment arrive?',
      body: `Check your bank or UPI app first. Confirming tells ${row.buyer.name} you were paid and moves the order on to shipping - it cannot be undone.`,
      action: 'Yes, I received it',
    });
    if (!sure) return;
    setBusy(row.id);
    setError(null);
    try {
      await api.settleClaim(row.id, { accept: true });
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not confirm that.');
    } finally {
      setBusy(null);
    }
  }

  if (error && !data) return <ErrorNotice message={error} />;
  if (!data) return <SkelCards n={3} h={110} />;

  const needsAnswer = new Set([...data.waiting, ...data.placed].map((row) => row.id));
  /* Inside a lot, the book is that lot's orders and nothing else. */
  const book = lotId ? data.orders.filter((row) => row.lotId === lotId) : data.orders;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = (row: SaleRow) => words.every((word) =>
    `${row.itemName} ${row.buyer.name} ${row.buyer.handle ?? ''} ${row.id}`.toLowerCase().includes(word));
  const scoped = book.filter((row) => stateOf(row) === statusFilter && found(row));
  const unpaid = scoped.filter((row) => row.paymentStatus === 'unpaid' || row.paymentStatus === 'partially_paid');
  const moving = scoped.filter((row) => row.status === 'shipped' || Boolean(row.dispatchedAt));
  /* The "All / To answer / No lot" split only means anything for active
     orders - a completed or cancelled one needs nothing answered and rides
     no lot search. */
  const toAnswer = scoped.filter((row) => needsAnswer.has(row.id));
  /* Paid (or taken on trust) and not sent yet: nothing to answer, but still
     the shop's move - so an empty "To answer" never reads as nothing to do. */
  const toShip = scoped.filter((row) => !needsAnswer.has(row.id) && !row.dispatchedAt
    && row.status !== 'shipped' && row.status !== 'delivered'
    && (row.paymentStatus === 'paid' || row.paymentStatus === 'partially_paid' || row.accepted));
  const withoutLot = scoped.filter((row) => row.awaitingLot);
  /* "No lot" means nothing inside a lot, where every order has one. */
  /* Inside a lot "To answer" only shows while something needs answering, so
     with nothing left to answer the list falls back to everything. */
  const chip = lotId && (filter !== 'answer' || toAnswer.length === 0) ? 'all' : filter;
  const shown = statusFilter !== 'active' || chip === 'all'
    ? scoped
    : chip === 'answer' ? toAnswer : chip === 'unpaid' ? unpaid : chip === 'moving' ? moving : withoutLot;
  const countOfState = (state: OrderState) => book.filter((row) => stateOf(row) === state).length;
  /* One customer at a time, inside a lot: a parcel goes to a person, not to a
     line item, so that is how a lot is worked. */
  const customers = lotId ? byCustomer(shown) : null;
  const isOpen = (customer: CustomerGroup) =>
    openOverride[customer.key] ?? (allOpen || customer.rows.some((row) => row.id === focusOrder));
  const everyOpen = customers ? customers.every(isOpen) : true;
  /* Off a lot: newest first with each pre-order kept together, or grouped by
     lot or by customer. The choice lives in the URL with the other filters. */
  const grouping: Grouping | null = lotId ? null
    : (['lot', 'customer'] as const).find((entry) => entry === params.get('group')) ?? 'recent';
  const laid = grouping ? groupOrders(shown, grouping) : null;
  const groupIsOpen = (group: OrderGroupOf) => openOverride[group.key] ?? group.rows.some((row) => row.id === focusOrder);

  /* How many open orders share each box, so a boxed order's card defers to its box. */
  const boxSizes = new Map<string, number>();
  for (const row of shown) {
    if (row.parcelId && !isDelivered(row) && !isClosed(row)) boxSizes.set(row.parcelId, (boxSizes.get(row.parcelId) ?? 0) + 1);
  }
  const card = (row: SaleRow, index: number) => (
    <OrderRow
      key={row.id}
      boxOf={row.parcelId && !isDelivered(row) ? boxSizes.get(row.parcelId) ?? 0 : 0}
      index={index}
      row={row}
      store={store}
      from={here}
      inLot={Boolean(lotId)}
      glowing={glowing === row.id}
      busy={busy === row.id}
      needsAnswer={needsAnswer.has(row.id)}
      onPress={(button, on, shipment, asked) => void press(row, button, on, undefined, shipment, asked)}
      togetherOf={(key) => togetherOf(row, key)}
      onPhotos={(photos) => setData((current) => current && {
        ...current,
        orders: current.orders.map((entry) => (entry.id === row.id ? { ...entry, photos } : entry)),
      })}
      onLotTracking={() => (row.lotId ? setMovingLot(row.lotId) : onTracking?.())}
      onFile={() => setFiling([row])}
      onReject={() => setRejecting(row)}
      onCancel={() => setCancelling(row)}
      onSettleReceived={() => void settleReceived(row)}
      onSettleDenied={() => setDenyingClaim(row)}
    />
  );

  if (lotId && book.length === 0) {
    return (
      <EmptyState title="Nobody in this lot yet">
        Customers and their orders appear here as orders are added to this lot.
      </EmptyState>
    );
  }

  if (book.length === 0) {
    return (
      <EmptyState title="No orders yet">
        Every purchase lands here — the money, the warehouse, the lot it travels in, and the one
        tick that tells the customer it has arrived.
      </EmptyState>
    );
  }

  return (
    <CustomerShop.Provider value={store.ownerId}>
    <div className="stack">
      {confirmDialog}
      {error && <ErrorNotice message={error} />}
      {notice && <p className="notice notice--ok" role="status">{notice}</p>}

      {/* Waitlist requests first: people waiting to hear from the shop. */}
      {!lotId && <WaitlistRequests store={store} onChanged={() => void load()} />}

      {lotId && <LotPulse rows={book} />}

      {/* Three big tiles for where orders are, each in its own colour, then
          chips for what an active order needs - the one that needs the
          seller lights up when anything is in it. */}
      {lotId ? (
        /* Inside a lot, one row: where orders are, the answer chip only when
           there is something to answer, and the switch that folds every customer. */
        <div className="ofilters">
          <div className="segwrap">
            <SegPill label="Order status" value={statusFilter} onChange={setStatusFilter}
              options={(['active', 'completed', 'closed'] as const).map((entry) => ({
                id: entry, label: ORDER_STATE_LABELS[entry], count: countOfState(entry),
              }))} />
          </div>
          {statusFilter === 'active' && toAnswer.length > 0 && (
            <button type="button" className={`ofilters__answer${chip === 'answer' ? ' is-on' : ''}`}
              aria-pressed={chip === 'answer'} aria-label={`To answer: ${toAnswer.length}`} title="To answer"
              onClick={() => setFilter(chip === 'answer' ? 'all' : 'answer')}>
              <Icon name="bell" size={14} /> <b>{toAnswer.length}</b>
            </button>
          )}
          {customers && customers.length > 0 && (
            <button type="button" className="ofilters__fold" aria-pressed={everyOpen}
              aria-label={everyOpen ? 'Collapse all customers' : 'Expand all customers'}
              title={everyOpen ? 'Collapse all' : 'Expand all'}
              onClick={() => setAllOpen(!everyOpen)}>
              <Icon name={everyOpen ? 'up' : 'down'} size={16} />
            </button>
          )}
        </div>
      ) : (() => {
        /* One row: the active list and its two shortcuts, then the finished
           ones. A shortcut or bucket with nothing in it is left off, unless
           it is the one open. */
        type View = OrderFilter | 'completed' | 'closed';
        const view: View = statusFilter === 'active' ? chip : statusFilter;
        const activeCount = countOfState('active');
        const answerCount = book.filter((row) => stateOf(row) === 'active' && needsAnswer.has(row.id)).length;
        const nolotCount = book.filter((row) => stateOf(row) === 'active' && row.awaitingLot).length;
        const tabs: { id: View; label: ReactNode; count?: number; hot?: boolean }[] = [
          { id: 'all', label: 'All', count: activeCount },
          { id: 'answer', label: 'To answer', count: answerCount, hot: answerCount > 0 },
          { id: 'nolot', label: 'No lot', count: nolotCount },
          // Reached from the figures above the tab; on the row only while open.
          { id: 'unpaid', label: 'Not paid' },
          { id: 'moving', label: 'On the way' },
          { id: 'completed', label: ORDER_STATE_LABELS.completed, count: countOfState('completed') },
          { id: 'closed', label: ORDER_STATE_LABELS.closed, count: countOfState('closed') },
        ];
        return (
          <>
          <div className="findbar">
            <label className="findbar__search">
              <Icon name="search" size={16} />
              <input type="search" value={query} placeholder="Search by buyer, item or order number"
                aria-label="Search orders" onChange={(event) => setParams((current) => {
                  const copy = new URLSearchParams(current);
                  if (event.target.value) copy.set('q', event.target.value); else copy.delete('q');
                  return copy;
                }, { replace: true })} />
            </label>
          </div>
          {/* Active, Completed, Cancelled: the same switch as every other desk. */}
          <SegPill label="Order status" value={statusFilter}
            onChange={(next) => setParams((current) => {
              const copy = new URLSearchParams(current);
              copy.set('state', next);
              copy.set('show', 'all');
              return copy;
            }, { replace: true })}
            options={(['active', 'completed', 'closed'] as const).map((entry) => ({ id: entry, label: ORDER_STATE_LABELS[entry], count: countOfState(entry) }))} />
          {/* The sorting chips only when there is more than "All" to choose from. */}
          {statusFilter === 'active' && tabs.filter((tab) => tab.id !== 'all' && tab.id !== 'completed' && tab.id !== 'closed' && (tab.id === view || (tab.count ?? 0) > 0)).length > 0 && (
            <div className="segwrap">
              <SegTabs label="Which active orders" value={view}
                onChange={(next) => setParams((current) => {
                  const copy = new URLSearchParams(current);
                  copy.set('state', 'active');
                  copy.set('show', next);
                  return copy;
                }, { replace: true })}
                tabs={tabs.filter((tab) => tab.id !== 'completed' && tab.id !== 'closed' && (tab.id === 'all' || tab.id === view || (tab.count ?? 0) > 0))} />
            </div>
          )}
          <div className="ogroup" role="group" aria-label="Group orders">
            <span className="ogroup__label">Group</span>
            {GROUPINGS.map((entry) => (
              <button key={entry.id} type="button" className={`ogroup__opt${grouping === entry.id ? ' is-on' : ''}`}
                aria-pressed={grouping === entry.id} title={entry.hint}
                onClick={() => setParams((current) => {
                  const copy = new URLSearchParams(current);
                  if (entry.id === 'recent') copy.delete('group'); else copy.set('group', entry.id);
                  return copy;
                }, { replace: true })}>
                {entry.label}
              </button>
            ))}
          </div>
          </>
        );
      })()}

      {statusFilter === 'active' && chip === 'answer' && (() => {
        const claimed = shown.filter((row) => row.paymentStatus === 'claimed' && row.claim);
        return claimed.length > 1 ? (
          <div className="bulkbar" role="group" aria-label="Answer several orders">
            {claimed.length > 1 && (
              <>
                <span><b>{claimed.length}</b> payments to confirm</span>
                <button type="button" className="btn btn--sm btn--ghost" disabled={busy !== null}
                  onClick={() => void receivedAll(claimed)}>
                  <Icon name="check" size={14} /> All received
                </button>
              </>
            )}
          </div>
        ) : null;
      })()}

      {shown.length === 0 ? (
        <div className="oempty">
          <span className="oempty__icon" aria-hidden="true">
            {statusFilter === 'completed' ? '📬' : statusFilter === 'closed' ? '🕊️'
              : chip === 'answer' ? (toShip.length > 0 ? '📦' : '🎉') : chip === 'nolot' ? '✅' : '🛍️'}
          </span>
          <b className="oempty__title">
            {statusFilter === 'completed'
              ? 'Nothing delivered yet'
              : statusFilter === 'closed'
                ? 'Nothing cancelled or turned down'
                : words.length > 0 ? 'No order matches that'
                : chip === 'answer'
                  ? (toShip.length > 0 ? 'No payments or orders to answer' : 'All caught up!')
                  : chip === 'nolot' ? 'Every order is in a lot'
                    : chip === 'unpaid' ? 'Nothing waiting to be paid' : chip === 'moving' ? 'Nothing on the way' : 'No active orders right now'}
          </b>
          <span className="faint">
            {statusFilter === 'completed'
              ? 'Orders land here once the customer confirms they arrived, or the time to say so runs out.'
              : statusFilter === 'closed'
                ? 'Good news — every order is still going.'
                : words.length > 0 ? 'Try a buyer’s name, an item, or part of the order number.'
                : chip === 'answer'
                  ? (toShip.length > 0
                    ? <>But {toShip.length === 1 ? '1 order is' : `${toShip.length} orders are`} still waiting to be shipped.{' '}
                      <button type="button" className="linkbtn" onClick={() => setFilter('all')}>See {toShip.length === 1 ? 'it' : 'them'}</button></>
                    : 'Nothing is waiting on you.')
                  : chip === 'nolot' ? 'Nothing is waiting to be filed.'
                    : chip === 'unpaid' ? 'Every active order is paid for.' : chip === 'moving' ? 'Dispatched orders show here until they are delivered.'
                      : 'New orders show up here the moment someone buys.'}
          </span>
        </div>
      ) : customers ? (
        <div className="ocusts">
          {/* The lot's pulse above already counts the whole lot; this counts only a filtered view. */}
          {(shown.length !== book.length) && (
            <span className="ocusts__count faint">
              {customers.length} {customers.length === 1 ? 'customer' : 'customers'} · {shown.length}{' '}
              {shown.length === 1 ? 'order' : 'orders'}
            </span>
          )}
          {customers.map((customer) => (
            <CustomerOrders key={customer.key} customer={customer} shopName={store.name}
              open={isOpen(customer)} needsAnswer={needsAnswer}
              busy={busy !== null} working={customer.rows.some((row) => row.id === busy)}
              onReady={(ids, on) => void markReady(customer.rows.filter((row) => ids.includes(row.id)), on)}
              onBox={(rows, button, opts) => void pressBox(rows, button, opts)}
              onLotTracking={() => (lotId ? setMovingLot(lotId) : onTracking?.())}
              onCrew={onCrew}
              onToggle={(open) => setOpenOverride((current) => ({ ...current, [customer.key]: open }))}>
              {customer.rows.map((row, index) => card(row, customer.start + index))}
            </CustomerOrders>
          ))}
        </div>
      ) : laid ? (
        <div className="orows">
          {(() => {
            /* Cards keep counting through the groups, for the stagger. */
            let at = 0;
            return laid.map((entry) => {
              if (entry.kind === 'row') return card(entry.row, at++);
              const start = at;
              at += entry.rows.length;
              return (
                <OrderGroup key={entry.key} group={entry} open={groupIsOpen(entry)} needsAnswer={needsAnswer}
                  busy={busy !== null}
                  onToggle={(open) => setOpenOverride((current) => ({ ...current, [entry.key]: open }))}
                  onFile={(rows) => setFiling(rows)}>
                  {entry.rows.map((row, index) => card(row, start + index))}
                </OrderGroup>
              );
            });
          })()}
        </div>
      ) : (
        <div className="orows">
          {shown.map((row, index) => card(row, index))}
        </div>
      )}

      {statusFilter !== 'active' && !allHistory && (data.olderCount ?? 0) > 0 && (
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setAllHistory(true)}>
          {/* The count is the shop's, so a lot's own list does not quote it. */}
          {lotId ? 'Show older orders' : `Show ${data.olderCount} older ${data.olderCount === 1 ? 'order' : 'orders'}`}
        </button>
      )}

      {movingLot && (
        <LotMoveDialog lotId={movingLot} onClose={() => setMovingLot(null)}
          onMoved={async () => { await load(); onChanged?.(); }} />
      )}

      {rejecting && (
        <RejectOrder
          row={rejecting}
          onClose={() => setRejecting(null)}
          onDone={() => { setRejecting(null); void load(); }}
        />
      )}

      {denyingClaim && (
        <DenyClaimRow
          row={denyingClaim}
          onClose={() => setDenyingClaim(null)}
          onDone={() => { setDenyingClaim(null); void load(); }}
        />
      )}

      {cancelling && (
        <CancelOrderRow
          row={cancelling}
          onClose={() => setCancelling(null)}
          onDone={() => { setCancelling(null); void load(); }}
        />
      )}

      {receiving && (
        <ReceivedDialog itemName={receiving.row.itemName} busy={busy === receiving.row.id}
          photo={receivedPhoto} onPhoto={setReceivedPhoto} showTo={receivedShowTo} onShowTo={setReceivedShowTo}
          onConfirm={() => void press(receiving.row, receiving.button, true)}
          onClose={() => setReceiving(null)} />
      )}

      {filing && (
        <FileIntoLot
          rows={filing}
          store={store}
          onClose={() => setFiling(null)}
          onDone={(said) => { const ids = filing.map((row) => row.id); setFiling(null); setNotice(said); void refresh(ids); }}
        />
      )}
    </div>
    </CustomerShop.Provider>
  );
}

/**
 * A lot at a glance, above its customers: how many people and orders, the
 * money still out, how far along the route the orders have got step by step,
 * and which couriers took the ones already sent.
 */
/**
 * Every pre-order waitlist in the shop that needs the seller, on the Orders
 * tab: accept someone and they are asked to pay right away; reject them and
 * they are let go. An accepted buyer who has not paid can be rejected too,
 * so the place goes to the next one. Once bookings close the seller has a
 * week to decide, and the date is said.
 */
function WaitlistRequests({ store, onChanged }: { store: StoreAccess; onChanged?: () => void }) {
  const [groups, setGroups] = useState<ShopWaitlistGroup[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setGroups((await api.waitlistRequests(store.ownerId)).groups);
    } catch {
      setGroups([]);
    }
  }, [store.ownerId]);
  useEffect(() => { void load(); }, [load]);

  async function decide(listingId: string, decision: WaitlistDecision) {
    setBusy(decision.entryId);
    setProblem(null);
    try {
      await api.decidePreOrder(listingId, decision);
      await load();
      onChanged?.();
    } catch (err) {
      setProblem(err instanceof ApiRequestError ? err.message : 'Could not do that.');
    } finally {
      setBusy(null);
    }
  }

  if (!groups || groups.length === 0) return null;
  const waiting = groups.reduce((sum, group) => sum + group.waiting.length, 0);

  return (
    <section className="wlreq" aria-label="Waitlist requests">
      <header className="wlreq__head">
        <span className="wlreq__icon" aria-hidden="true">⏳</span>
        <span>
          <b>Waitlist requests</b>
          <small>{waiting > 0 ? `${waiting} waiting for you to accept or reject` : 'Accepted buyers still to pay'}</small>
        </span>
      </header>
      {problem && <p className="notice notice--error">{problem}</p>}
      {groups.map((group) => (
        <div key={group.listingId} className="wlreq__group">
          <Link to={`/listing/${group.listingId}`} className="wlreq__item">
            <Thumb seed={group.listingId} label={group.title} photo={group.photo ? { url: group.photo } : null} />
            <span>
              <b>{group.title}</b>
              {group.decideBy
                ? <small className="wlreq__due">Bookings closed · by {formatDate(group.decideBy)} anyone not accepted and paid is rejected automatically</small>
                : <small className="faint">{formatMoney(group.priceMinor, group.currency)} · pre-order</small>}
            </span>
          </Link>
          {[...group.accepted, ...group.waiting].map((entry) => (
            <div key={entry.id} className={`wlreq__row${entry.acceptedAt ? ' is-accepted' : ''}`}>
              <span className="wlreq__who">
                <b>{entry.ref.name}</b>
                <small className="faint">
                  {entry.acceptedAt
                    ? 'Accepted · waiting for their payment'
                    : `joined ${timeAgo(entry.joinedAt)}`}
                </small>
              </span>
              <WaitlistDecide entry={entry} name={`${entry.ref.name} for ${group.title}`} busy={busy !== null}
                standardPay={waitlistPayLabel(group.waitlistPayHours).toLowerCase()}
                onDecide={(decision) => void decide(group.listingId, decision)}
                message={{ item: group.title, listingId: group.listingId, as: store.handle ?? null }} />
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

function LotPulse({ rows }: { rows: readonly SaleRow[] }) {
  const live = rows.filter((row) => !isClosed(row));
  const people = new Set(live.map(customerKey)).size;
  const money = (pick: (row: SaleRow) => number) =>
    formatTotals(live.map((row) => ({ amountMinor: pick(row), currency: row.currency })), live[0]?.currency);
  const pendingCount = live.filter((row) => row.outstandingMinor > 0).length;

  /* Every order in a lot rides the same route, so one order's line of
     buttons names the steps and each order's own line says which are done.
     Only the orders' own presses: the lot's moves are said on Tracking. */
  const template = live.find((row) => row.serial && row.serial.length > 0)?.serial ?? [];
  const steps = template.flatMap((button, index) => button.kind === 'lot' ? [] : [{
    label: button.label,
    index,
    done: live.filter((row) => row.serial?.[index]?.done).length,
  }]);
  /** The step whose who's-there-and-who-isn't is open. */
  const [shown, setShown] = useState<number | null>(null);
  const shownStep = steps.find((step) => step.index === shown) ?? null;

  const couriers = new Map<string, number>();
  for (const row of live) {
    const name = row.shipment?.courier?.trim();
    if (name) couriers.set(name, (couriers.get(name) ?? 0) + 1);
  }

  return (
    <section className="lpulse lpulse--slim" aria-label="This lot at a glance">
      {/* Money first, as three tiles: what it comes to, what is in, and - the
          one that needs chasing - what is still owed, bigger and in amber. */}
      {(() => {
        const totalMinor = live.reduce((acc, row) => acc + row.totalMinor, 0);
        const paidMinor = live.reduce((acc, row) => acc + Math.min(row.paidMinor, row.totalMinor), 0);
        const share = totalMinor > 0 ? Math.min(100, Math.round((paidMinor / totalMinor) * 100)) : 0;
        return (
          <>
          {/* Who and how much, as three small blocks; items opens the list. */}
          <div className="lpulse__counts">
            <span className="lpulse__count" style={{ '--i': 0 } as CSSProperties}><b>{people}</b>{people === 1 ? 'customer' : 'customers'}</span>
            <span className="lpulse__count" style={{ '--i': 1 } as CSSProperties}><b>{live.length}</b>{live.length === 1 ? 'order' : 'orders'}</span>
            {live.length > 0 && (
              <span className="lpulse__count lpulse__itemcount" style={{ '--i': 2 } as CSSProperties}>
                <PieceCount rows={live} title={live[0]?.lotName || 'This lot'} />
              </span>
            )}
          </div>
          <div className="lpulse__money">
            <div className="lpulse__tile" style={{ '--i': 0 } as CSSProperties}>
              <small>Total</small>
              <b>{money((row) => row.totalMinor)}</b>
              <span>Order value</span>
            </div>
            <div className="lpulse__tile lpulse__tile--paid" style={{ '--i': 1, '--fill': `${share}%` } as CSSProperties}>
              <small>Paid</small>
              <b>{money((row) => Math.min(row.paidMinor, row.totalMinor))}</b>
              <span>{share}% collected</span>
            </div>
            <div className={`lpulse__tile lpulse__tile--${pendingCount > 0 ? 'due' : 'clear'}`} style={{ '--i': 2 } as CSSProperties}>
              <small>{pendingCount > 0 ? 'To collect' : 'Balance'}</small>
              <b>{money((row) => row.outstandingMinor)}</b>
              <span>{pendingCount > 0 ? `${pendingCount} ${pendingCount === 1 ? 'order owes' : 'orders owe'}` : 'All paid ✓'}</span>
            </div>
          </div>
          </>
        );
      })()}

      {steps.length > 0 && live.length > 0 && (
        <div className="lpulse__progress">
          <small className="lpulse__head">Orders done at each step</small>
          <ol className="lpulse__strip" aria-label="Orders at each step">
            {steps.map((step, index) => {
              const state = step.done === live.length ? 'all' : step.done > 0 ? 'some' : 'none';
              return (
                <li key={index}>
                  <button type="button" className={`lpulse__chip lpulse__chip--${state}`}
                    aria-haspopup="dialog" aria-label={`${step.label}: ${step.done} of ${live.length} orders. See who`}
                    onClick={() => setShown(step.index)}>
                    <span className="lpulse__chipname">{step.label}</span>
                    <b>{state === 'all' ? '✓' : `${step.done}/${live.length}`}</b>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {shownStep && (
        <StepWhoDialog label={shownStep.label} rows={live}
          isDone={(row) => Boolean(row.serial?.[shownStep.index]?.done)} onClose={() => setShown(null)} />
      )}

      {couriers.size > 0 && (
        <div className="lpulse__couriers">
          <small>Sent with</small>
          {[...couriers].sort((a, b) => b[1] - a[1]).map(([name, count]) => (
            <span key={name} className="lpulse__courier">🚚 {name} <b>{count}</b></span>
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * One step of the lot's route, opened from its chip: whose orders have
 * reached it and whose have not, each side grouped by customer.
 */
function StepWhoDialog({ label, rows, isDone, onClose }: {
  label: string;
  rows: readonly SaleRow[];
  isDone: (row: SaleRow) => boolean;
  onClose: () => void;
}) {
  const reached = byCustomer(rows.filter(isDone));
  const waiting = byCustomer(rows.filter((row) => !isDone(row)));
  const count = (groups: CustomerGroup[]) => groups.reduce((sum, group) => sum + group.rows.length, 0);
  const side = (title: string, tone: 'ok' | 'wait', groups: CustomerGroup[]) => (
    <section className={`stepwho__side stepwho__side--${tone}`}>
      <h3 className="stepwho__head">
        <span aria-hidden="true">{tone === 'ok' ? '✓' : '…'}</span> {title}
        <b>{count(groups)} {count(groups) === 1 ? 'order' : 'orders'}</b>
      </h3>
      {groups.length === 0
        ? <p className="stepwho__none">{tone === 'ok' ? 'Nobody yet.' : 'Everyone is here.'}</p>
        : <ItemsByBuyer rows={groups.flatMap((group) => group.rows)} />}
    </section>
  );
  return (
    <Modal title={label} layout="panel" onClose={onClose}>
      <div className="stepwho">
        {side('Reached', 'ok', reached)}
        {side('Not yet', 'wait', waiting)}
      </div>
    </Modal>
  );
}

/* ── Grouping the Orders list ───────────────────────────────────────────── */

/** How the Orders list is laid out, off a lot. */
type Grouping = 'recent' | 'lot' | 'customer';

const GROUPINGS: { id: Grouping; label: string; hint: string }[] = [
  { id: 'recent', label: 'Newest', hint: 'Newest first, each pre-order kept together' },
  { id: 'lot', label: 'By lot', hint: 'One group per lot, and the orders in none' },
  { id: 'customer', label: 'By customer', hint: 'One group per customer' },
];

/** A group of orders on the list: one pre-order, one lot, the ones in no lot, or one customer. */
interface OrderGroupOf {
  kind: 'group';
  key: string;
  type: 'preorder' | 'lot' | 'nolot' | 'inhand' | 'customer';
  title: string;
  rows: SaleRow[];
  lotId: string | null;
  buyer: PartyRef | null;
}

/** What the list draws, top to bottom: an order on its own, or a group of them. */
type Laid = { kind: 'row'; row: SaleRow } | OrderGroupOf;

/** Every group an order could sit in, so the one it is in opens when it is asked for. */
function groupKeysOf(row: SaleRow): string[] {
  return [
    `grp-pre-${row.listingId}`,
    row.lotId ? `grp-lot-${row.lotId}` : row.inHand ? 'grp-inhand' : 'grp-nolot',
    `grp-buyer-${customerKey(row)}`,
  ];
}

/**
 * The list laid out newest first. Grouped, each group sits where its newest
 * order would, and its orders keep their newest-first order inside it.
 *
 * - recent: every order on its own, except a pre-order's, which go together
 *   so a pre-order reads (and can be put in a lot) as the one thing it is.
 * - lot: one group per lot; the orders in no lot first, as the ones that need
 *   filing, then the in-hand ones that never need a lot.
 * - customer: one group per buyer.
 */
function groupOrders(rows: readonly SaleRow[], grouping: Grouping): Laid[] {
  const newest = [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const out: Laid[] = [];
  const groups = new Map<string, OrderGroupOf>();
  const into = (row: SaleRow, key: string, make: () => Omit<OrderGroupOf, 'kind' | 'key' | 'rows'>) => {
    let group = groups.get(key);
    if (!group) {
      group = { kind: 'group', key, rows: [], ...make() };
      groups.set(key, group);
      out.push(group);
    }
    group.rows.push(row);
  };
  for (const row of newest) {
    if (grouping === 'recent') {
      if (row.preOrder) into(row, `grp-pre-${row.listingId}`, () => ({ type: 'preorder', title: row.itemName, lotId: null, buyer: null }));
      else out.push({ kind: 'row', row });
    } else if (grouping === 'lot') {
      if (row.lotId) into(row, `grp-lot-${row.lotId}`, () => ({ type: 'lot', title: lotTag(row), lotId: row.lotId, buyer: null }));
      else if (row.inHand) into(row, 'grp-inhand', () => ({ type: 'inhand', title: 'In hand · no lot needed', lotId: null, buyer: null }));
      else into(row, 'grp-nolot', () => ({ type: 'nolot', title: 'Not in a lot', lotId: null, buyer: null }));
    } else {
      into(row, `grp-buyer-${customerKey(row)}`, () => ({ type: 'customer', title: row.buyer.name, lotId: null, buyer: row.buyer }));
    }
  }
  if (grouping === 'lot') {
    const rank = (entry: Laid) => (entry.kind === 'group' && entry.type === 'nolot' ? 0 : entry.kind === 'group' && entry.type === 'inhand' ? 1 : 2);
    out.sort((a, b) => rank(a) - rank(b));
  }
  return out;
}

const GROUP_ICONS: Record<OrderGroupOf['type'], string> = {
  preorder: '⏳', lot: '📦', nolot: '!', inhand: '🏠', customer: '',
};

/**
 * One group on the Orders list, shaped like a lot's customer: a head with
 * what the group is, how many orders and what is still owed, folding to one
 * line of its orders. A pre-order, or the orders in no lot, can go into a lot
 * from the head in one go.
 */
function OrderGroup({ group, open, needsAnswer, busy, onToggle, onFile, children }: {
  group: OrderGroupOf;
  open: boolean;
  needsAnswer: ReadonlySet<string>;
  busy: boolean;
  onToggle: (open: boolean) => void;
  /** Put these orders into a lot together. */
  onFile: (rows: SaleRow[]) => void;
  children: ReactNode;
}) {
  const base = useShopBase();
  const { rows, type } = group;
  const live = rows.filter((row) => !isClosed(row));
  const currency = rows[0]?.currency;
  const owing = live.filter((row) => row.outstandingMinor > 0);
  const paid = live.reduce((acc, row) => acc + Math.min(row.paidMinor, row.totalMinor), 0);
  const tone = live.length === 0 ? 'quiet' : owing.length > 0 ? (paid > 0 ? 'purple' : 'warn') : 'ok';
  /* The ones a lot could still take: live, imported, and in none yet. */
  const fileable = live.filter((row) => !row.lotId && !row.inHand);
  const canFile = fileable.length > 0 && (type === 'preorder' || type === 'nolot');
  /* A pre-order whose orders all ride one lot names it. */
  const lots = new Set(live.map((row) => row.lotId));
  const sharedLot = type === 'preorder' && lots.size === 1 && live[0]?.lotId ? live[0] : null;
  const panelId = `ogrp-${group.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  return (
    <section className={`ocust ocust--${tone} ogrp ogrp--${type}${open ? ' is-open' : ' is-folded'}`}>
      <header className={`ocust__head${open ? '' : ' ocust__head--slim'}${type === 'customer' ? '' : ' ogrp__head--icon'}`}>
        <button type="button" className="ocust__fold" aria-expanded={open} aria-controls={panelId}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${group.title}`}
          onClick={() => onToggle(!open)}>
          <Icon name={open ? 'down' : 'right'} size={16} />
        </button>
        {type === 'customer'
          ? (open && <Avatar name={group.title} size={32} />)
          : <span className={`ogrp__icon ogrp__icon--${type}`} aria-hidden="true">{GROUP_ICONS[type]}</span>}
        <div className="ocust__who">
          {/* The two groups that are not just a heading wear their own label. */}
          {type === 'preorder' && <span className="ogrp__eyebrow ogrp__eyebrow--preorder">Pre-order</span>}
          {type === 'nolot' && <span className="ogrp__eyebrow ogrp__eyebrow--nolot">Needs a lot</span>}
          {type === 'lot' && group.lotId
            ? <Link to={`${base}?tab=lots&lot=${encodeURIComponent(group.lotId)}`} className="ocust__name">{group.title}</Link>
            : type === 'customer' && group.buyer
              ? <BuyerName buyer={{ ...group.buyer, name: group.title }} buyerId={rows[0]?.buyerId} className="ocust__name"
                  shipTo={[...rows].reverse().find((row) => row.shipTo)?.shipTo ?? null} />
              : <span className="ocust__name">{group.title}</span>}
          <span className="ocust__meta">
            {live.length} {live.length === 1 ? 'order' : 'orders'}
            {live.length > 0 && <> · <PieceCount rows={live} title={group.title} /></>}
            {rows.length !== live.length && ` · ${rows.length - live.length} cancelled`}
            {type === 'lot' && rows[0]?.lotStep && <> · {rows[0].lotStep}</>}
            {sharedLot && <> · {lotTag(sharedLot)}</>}
            {type === 'preorder' && !sharedLot && fileable.length > 0 && fileable.length < live.length && <> · {fileable.length} not in a lot</>}
          </span>
        </div>
        <div className="ocust__total">
          <span className={`badge badge--${tone === 'quiet' ? 'accent' : tone}`}>
            {live.length === 0 ? 'Nothing owed'
              : owing.length > 0 ? `${formatTotals(owing.map((row) => ({ amountMinor: row.outstandingMinor, currency: row.currency })), currency)} due`
                : 'Paid'}
          </span>
          {canFile && (
            <button type="button" className="ogrp__file" disabled={busy} onClick={() => onFile(fileable)}>
              📦 {fileable.length === 1 ? 'Add to a lot' : `Add all ${fileable.length} to a lot`}
            </button>
          )}
        </div>
      </header>

      {!open && (
        <div className="ocust__line" onClick={() => onToggle(true)}>
          {rows.map((row) => {
            const { tone: rowTone, label } = orderTone(row, needsAnswer.has(row.id));
            /* A customer's group names the item; every other group the buyer. */
            const name = type === 'customer' ? row.itemName : row.buyer.name;
            const step = shortStep(row);
            return (
              <span key={row.id} className={`ocust__chip ocust__chip--${rowTone}`}
                title={`${row.itemName} · ${row.buyer.name} · ${step} · ${label}`}>
                <i aria-hidden="true" />
                <span className="ocust__chipname">{name}</span>
                <span className="ocust__chipstep">{step}</span>
              </span>
            );
          })}
        </div>
      )}

      {open && (
        <div id={panelId} className="ocust__body">
          <div className="orows">{children}</div>
        </div>
      )}
    </section>
  );
}

/** One customer's orders in a lot, and what they come to between them. */
interface CustomerGroup {
  key: string;
  buyer: PartyRef;
  rows: SaleRow[];
  /** Where this customer's first card sits in the whole list, for the stagger. */
  start: number;
}

/* A buyer with no handle is still one person: their name keeps them together. */
function customerKey(row: SaleRow): string {
  return row.buyer.handle ?? `name:${row.buyer.name}`;
}

/** Whether a lot's customers start open, as last chosen on this device. */
const CUSTOMERS_OPEN_KEY = 'figmark.lot.customersOpen';

function readCustomersOpen(): boolean {
  try {
    /* Folded unless the seller chose open: a lot reads as a list of people first. */
    return window.localStorage.getItem(CUSTOMERS_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCustomersOpen(open: boolean) {
  try {
    window.localStorage.setItem(CUSTOMERS_OPEN_KEY, open ? '1' : '0');
  } catch {
    /* Private mode or blocked storage: the choice lasts as long as the screen. */
  }
}

/** Orders grouped by who bought them, in the order each customer first appears. */
function byCustomer(rows: readonly SaleRow[]): CustomerGroup[] {
  const groups = new Map<string, CustomerGroup>();
  for (const row of rows) {
    const key = customerKey(row);
    const group = groups.get(key);
    if (group) group.rows.push(row);
    else groups.set(key, { key, buyer: row.buyer, rows: [row], start: 0 });
  }
  let start = 0;
  return [...groups.values()].map((group) => {
    const placed = { ...group, start };
    start += group.rows.length;
    return placed;
  });
}

/**
 * Where one order has got to, in a word or two, for its customer's folded
 * line: called off, delivered, or the furthest step pressed on its route.
 */
function shortStep(row: SaleRow): string {
  if (isClosed(row)) return ORDER_STATE_LABELS.closed;
  if (awaitingBuyer(row)) return 'Delivered · buyer to confirm';
  if (isCompleted(row)) return 'Delivered';
  if (row.done) return row.done.label;
  return 'Not started';
}

/**
 * One customer, as the head of their own little stack of order cards: who they
 * are, how many orders, and the money across all of them - what they come to,
 * what has landed, and what is still pending - so a seller packing their parcel
 * knows whether to chase before it goes out.
 *
 * Folded, it is two lines: the customer with their order count and what is
 * pending, then each order's name and where it has got to - enough to scan a
 * whole lot without the cards.
 */
/** The orders a ready press can still mean something for: live, and not gone out yet. */
function readyable(rows: readonly SaleRow[]): SaleRow[] {
  return rows.filter((row) => !isClosed(row) && !isDelivered(row) && !row.dispatchedAt && !row.inHand && !row.canReject);
}

/** A live order in a lot whose next stop is the lot's move, pressed once for the whole crate. */
function travelsWithLot(row: SaleRow): boolean {
  return !isClosed(row) && !row.canReject && nextStopIsLot(row.serial);
}

/** The money still owed on each order, for the payment-pending alert. */
function owedLines(rows: readonly SaleRow[]): OwedLine[] {
  return rows.map((row) => ({ itemName: row.itemName, owedMinor: Math.max(0, row.outstandingMinor), currency: row.currency }));
}

/** An order still to go out: open, taken on, not dispatched. */
function stillToGo(row: SaleRow): boolean {
  return !isClosed(row) && !isDelivered(row) && !row.canReject && !row.dispatchedAt && row.status !== 'delivered';
}

/**
 * What one press can do for a customer's orders as one box: pack the ones
 * waiting to be packed into a single box, move a packed box on - Dispatch
 * box, on one AWB, then Delivered - and, for orders packed one by one, send
 * or deliver them together. Null when there is nothing a box press would add.
 */
function boxPlan(rows: readonly SaleRow[]) {
  const open = rows.filter(stillToGo);
  /* Still on its way: not delivered yet, whether sent or not. */
  const live = rows.filter((row) => !isClosed(row) && !isDelivered(row) && !row.canReject && row.status !== 'delivered');
  const next = (row: SaleRow) => nextItemButton(row.serial);
  /* The packed box: its live orders, and the press they all wait on - up to Delivered. */
  const parcels = new Map<string, SaleRow[]>();
  for (const row of live) if (row.parcelId) parcels.set(row.parcelId, [...(parcels.get(row.parcelId) ?? []), row]);
  const boxed = [...parcels.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  const boxKey = boxed.length >= 2 ? next(boxed[0]!)?.key ?? null : null;
  const box = boxKey && boxed.every((row) => next(row)?.key === boxKey)
    ? { rows: boxed, button: next(boxed[0]!)! }
    : null;
  /* Waiting to be packed, and not in a box yet. */
  const toPack = open.filter((row) => !row.parcelId && isPackButton(next(row)));
  const waiting = open.filter((row) => !row.parcelId && !toPack.includes(row));
  const pack = toPack.length >= 2 ? { rows: toPack, button: next(toPack[0]!)!, waiting } : null;
  /* Packed one by one, all ready for the courier: still one box, one AWB. */
  const toSend = open.filter((row) => !row.parcelId && next(row)?.lastMile === 'dispatched');
  const send = !pack && toSend.length >= 2 ? { rows: toSend, button: next(toSend[0]!)! } : null;
  /* Sent one by one, all waiting on Delivered: one press for all of them. */
  const toDeliver = live.filter((row) => !row.parcelId && next(row)?.lastMile === 'delivered');
  const deliver = toDeliver.length >= 2 ? { rows: toDeliver, button: next(toDeliver[0]!)! } : null;
  return box || pack || send || deliver ? { box, pack, send, deliver, open } : null;
}

/** The customer's box: Pack all, then Dispatch box, then Delivered - each one press for every order in it. */
function BoxPanel({ rows, buyerName, busy, onBox }: {
  rows: readonly SaleRow[];
  buyerName: string;
  busy: boolean;
  onBox: (rows: SaleRow[], button: CardButton, opts?: { pack?: boolean; shipment?: Shipment }) => void;
}) {
  const [shipping, setShipping] = useState<{ rows: SaleRow[]; pack: boolean } | null>(null);
  const plan = boxPlan(rows);
  if (!plan) return null;
  const { box, pack, send, deliver } = plan;
  const asCard = (button: { key: string; label: string; step: string }): CardButton => ({ checkpoint: button.key, label: button.label, step: button.step });
  const names = (list: readonly SaleRow[]) => list.map((row) => row.itemName).join(' · ');
  const owedOn = (list: readonly SaleRow[], act: 'pack' | 'dispatch') => (
    <OwedAlert act={act} who={buyerName} lines={owedLines(list)} />
  );
  /* Money still owed on a row's orders, from the packing stage on: shaking, beside its button. */
  const due = (list: readonly SaleRow[]) => {
    const owing = list.filter(dueFromPacking);
    return owing.length > 0
      ? <DueChip owedMinor={owing.reduce((sum, row) => sum + row.outstandingMinor, 0)} currency={owing[0]!.currency} many={owing.length} />
      : null;
  };
  const goButton = (list: SaleRow[], icon: ReactNode, label: ReactNode, onClick: () => void) => (
    <button type="button" className="obox__go" disabled={busy} onClick={onClick}>
      <span className="obox__n" aria-hidden="true">{busy ? <Spinner size={15} label="Saving" /> : icon}</span>
      <span className="obox__label">
        {label}
        <span className="obox__more"> · {list.length} orders · {pcs(pieceCount(list))}</span>
      </span>
    </button>
  );
  return (
    <div className="obox">
      {pack && (
        <div className="obox__row">
          <div className="obox__what">
            <b>📦 One box for {buyerName}</b>
            <span className="obox__sub">
              {pack.rows.length === plan.open.length ? 'Every order' : `${pack.rows.length} of ${plan.open.length} orders`} packed together, sent on one AWB.
              {pack.waiting.length > 0 && <> Not ready yet: {names(pack.waiting)}.</>}
            </span>
            {due(pack.rows)}
          </div>
          {goButton(pack.rows, nextItemNumber(pack.rows[0]!.serial) ?? '📦',
            <>{pack.rows.length === plan.open.length ? 'Pack all' : 'Pack'} {pack.rows.length} orders</>,
            () => onBox(pack.rows, asCard(pack.button), { pack: true }))}
        </div>
      )}
      {box && (
        <div className="obox__row obox__row--box">
          <div className="obox__what">
            <b>📦 {box.button.lastMile === 'delivered' ? 'Box sent' : 'Packed box'} · {box.rows.length} orders · {pcs(pieceCount(box.rows))}</b>
            <span className="obox__sub">{names(box.rows)}</span>
            {due(box.rows)}
          </div>
          {goButton(box.rows, nextItemNumber(box.rows[0]!.serial) ?? '📦',
            box.button.lastMile === 'dispatched' ? 'Dispatch box' : box.button.lastMile === 'delivered' ? 'Mark box delivered' : `${box.button.label} · box`,
            () => (box.button.lastMile === 'dispatched'
              ? setShipping({ rows: box.rows, pack: false })
              : onBox(box.rows, asCard(box.button))))}
        </div>
      )}
      {send && (
        <div className="obox__row obox__row--box">
          <div className="obox__what">
            <b>🚚 One parcel for {buyerName}</b>
            <span className="obox__sub">{names(send.rows)} - all ready to go: send them in one box, on one AWB.</span>
            {due(send.rows)}
          </div>
          {goButton(send.rows, '🚚', <>Dispatch {send.rows.length} orders together</>,
            () => setShipping({ rows: send.rows, pack: true }))}
        </div>
      )}
      {deliver && (
        <div className="obox__row obox__row--box">
          <div className="obox__what">
            <b>📬 Delivered together to {buyerName}</b>
            <span className="obox__sub">{names(deliver.rows)} - one press for all of them.</span>
            {due(deliver.rows)}
          </div>
          {goButton(deliver.rows, '📬', <>Mark {deliver.rows.length} orders delivered</>,
            () => onBox(deliver.rows, asCard(deliver.button)))}
        </div>
      )}
      {shipping && (
        <ShipDialog busy={busy} title="🚚 Dispatch the box" submit={`🚚 Dispatch ${shipping.rows.length} orders · ${pcs(pieceCount(shipping.rows))}`}
          alert={owedOn(shipping.rows, 'dispatch')}
          intro={<><b>{shipping.rows.length} orders · {pcs(pieceCount(shipping.rows))}</b> for <b>{buyerName}</b>, in one box. One AWB goes on every order in it.</>}
          onClose={() => setShipping(null)}
          onSave={(shipment) => {
            const { rows: list, pack: packing } = shipping;
            setShipping(null);
            const button = packing ? send?.button : box?.button;
            if (button) onBox(list, asCard(button), { shipment, pack: packing });
          }} />
      )}
    </div>
  );
}

function CustomerOrders({ customer, shopName, open, needsAnswer, onToggle, busy, working = false, onReady, onBox, onLotTracking, onCrew, children }: {
  /** One press for the customer's box: Pack all, Dispatch box. */
  onBox?: (rows: SaleRow[], button: CardButton, opts?: { pack?: boolean; shipment?: Shipment }) => void;
  customer: CustomerGroup;
  /** Printed at the top of the customer's packing slip. */
  shopName: string;
  open: boolean;
  needsAnswer: ReadonlySet<string>;
  onToggle: (open: boolean) => void;
  busy: boolean;
  /** One of their orders is saving right now. */
  working?: boolean;
  /** Ready to dispatch, for the orders of theirs the seller ticked. */
  onReady: (ids: string[], on: boolean) => void;
  /** The lot's Tracking, where the crate is moved. */
  onLotTracking: () => void;
  /** The lot's Crew, where a handler is added. */
  onCrew?: () => void;
  children: ReactNode;
}) {
  const { buyer, rows } = customer;
  const toGo = readyable(rows);
  const away = toGo.length > 0 && toGo.every((row) => !row.arrived && !row.readyAt);
  /* Orders whose next stop is the lot's move: they travel in one crate, so
     that move is one press for all of them, not one on each card. */
  const travelling = rows.filter(travelsWithLot);
  const lead = travelling.reduce<SaleRow | null>((best, row) =>
    (!best || (row.routeStep?.at ?? 0) < (best.routeStep?.at ?? 0) ? row : best), null);
  /* Called-off orders owe nothing; they are listed but not counted. */
  const live = rows.filter((row) => !isClosed(row));
  const sum = (pick: (row: SaleRow) => number) =>
    live.map((row) => ({ amountMinor: pick(row), currency: row.currency }));
  const total = live.reduce((acc, row) => acc + row.totalMinor, 0);
  const paid = live.reduce((acc, row) => acc + Math.min(row.paidMinor, row.totalMinor), 0);
  const pending = live.reduce((acc, row) => acc + row.outstandingMinor, 0);
  const share = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
  const currency = rows[0]?.currency;
  const tone = live.length === 0 ? 'quiet' : pending > 0 ? (paid > 0 ? 'purple' : 'warn') : 'ok';
  const payWord = live.length === 0 ? 'Nothing owed' : pending <= 0 ? 'Paid' : paid > 0 ? 'Partially paid' : 'Not paid';
  const panelId = `ocust-${customer.key.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

  return (
    <section className={`ocust ocust--${tone}${open ? ' is-open' : ' is-folded'}`}>
      <header className={`ocust__head${open ? '' : ' ocust__head--slim'}`}>
        <button type="button" className="ocust__fold" aria-expanded={open} aria-controls={panelId}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${buyer.name}'s orders`}
          onClick={() => onToggle(!open)}>
          <Icon name={open ? 'down' : 'right'} size={16} />
        </button>
        {open && <Avatar name={buyer.name} size={32} />}
        <div className="ocust__who">
          {/* Pressed, the name opens their customer card: history with the shop, rating, address. */}
          <BuyerName buyer={buyer} buyerId={rows[0]?.buyerId} className="ocust__name"
            shipTo={[...rows].reverse().find((row) => row.shipTo)?.shipTo ?? null} />
          <span className="ocust__meta">
            {/* A cancelled order is listed, never counted as one. */}
            {live.length} {live.length === 1 ? 'order' : 'orders'}
            {live.length > 0 && <> · <PieceCount rows={live} title={buyer.name} /></>}
            {rows.length !== live.length && ` · ${rows.length - live.length} cancelled`}
            {/* Open, the sums ride along here instead of taking a row of their own. */}
            {/* The money rides along here, folded or open. */}
            {live.length > 0 && paid > 0 && pending > 0 && <> · Paid <b>{formatTotals(sum((row) => Math.min(row.paidMinor, row.totalMinor)), currency)}</b> of {formatTotals(sum((row) => row.totalMinor), currency)}</>}
            {live.length > 0 && (paid <= 0 || pending <= 0) && <> · Total <b>{formatTotals(sum((row) => row.totalMinor), currency)}</b></>}
          </span>
        </div>
        <div className="ocust__total">
          <span className={`badge badge--${tone === 'quiet' ? 'accent' : tone}`}>
            {pending > 0 && live.some(dueFromPacking) && <DueIcon label="Payment pending at packing" />}{' '}
            {pending <= 0 ? payWord : `${formatTotals(sum((row) => row.outstandingMinor), currency)} due`}
          </span>
          {open && live.length > 0 && (
            <button type="button" className="linkbtn ocust__slip" onClick={() => printPackingSlip(shopName, buyer.name, live)}>
              Packing slip
            </button>
          )}
        </div>
        {open && live.length > 0 && (
          <div className="ocust__bar" role="progressbar" aria-label="Paid so far" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${share}%` }} />
          </div>
        )}
      </header>

      {!open && (
        /* Each order on one line: a dot in its money colour, its name, and its step. */
        <div className="ocust__line" onClick={() => onToggle(true)}>
          {rows.map((row) => {
            const { tone: rowTone, label } = orderTone(row, needsAnswer.has(row.id));
            const step = shortStep(row);
            return (
              <span key={row.id} className={`ocust__chip ocust__chip--${rowTone}`}
                title={`${row.itemName} · ${step} · ${label}`}>
                <i aria-hidden="true" />
                <span className="ocust__chipname">{row.itemName}</span>
                <span className="ocust__chipstep">{step}</span>
              </span>
            );
          })}
        </div>
      )}

      {open && (
        <div id={panelId} className="ocust__body">
          {/* One press for the whole parcel: everything of theirs can go. The
              lot's handler waits for exactly this before dispatching. */}
          {/* Before anything of theirs has arrived there is nothing to clear
              or chase yet: just where it stands, in one line. */}
          {(away || lead) && (
            <AwayLine rows={away ? toGo : travelling}>
              {lead && (
                <SerialButtons lotOnly
                  buttons={lead.serial!}
                  busy={busy}
                  who={{ itemName: `${travelling.length} ${travelling.length === 1 ? 'order' : 'orders'}`, buyerName: buyer.name }}
                  onItem={() => undefined}
                  onLot={onLotTracking}
                  stepOf={lead.routeStep}
                />
              )}
            </AwayLine>
          )}
          {toGo.length > 0 && toGo.some((row) => row.arrived || row.readyAt) && (
            <ReadyPanel rows={toGo} buyerName={buyer.name} busy={busy} working={working} onReady={onReady} onAddHandler={onCrew} />
          )}
          {/* Their orders as one box: one press packs them, one sends them. */}
          {onBox && <BoxPanel rows={rows} buyerName={buyer.name} busy={busy} onBox={onBox} />}
          {/* Then their orders, in a tray of their own under the customer. */}
          <div className="ocust__orders">
            <div className="lrows">{children}</div>
          </div>
        </div>
      )}
    </section>
  );
}

/** Where one order stands on its customer's Ready to dispatch, as a chip on its card. */
function ReadyChip({ row }: { row: SaleRow }) {
  // No handler on the lot: no Ready to dispatch, so nothing is held for it.
  if (readyable([row]).length === 0 || !row.lotCrew?.readyGate) return null;
  const [tone, text] = row.readyAt ? ['ok', 'Ready'] : !row.arrived ? ['away', 'Not arrived'] : ['held', 'Held'];
  return <span className={`readychip readychip--${tone}`} title={row.readyAt ? 'Cleared to dispatch' : !row.arrived ? 'Still on its way to the destination' : 'Not cleared to dispatch yet'}>{text}</span>;
}

/**
 * Total, paid and balance on one small line over a thin bar of how much has
 * landed. The same line sits under a customer and under each of their
 * orders, so a lot and the Orders list read alike.
 */
/** The buyer said it has not reached them yet: how long after dispatch, on the card so the shop chases the courier. */
function NotReceivedChip({ said }: { said: { at: string; daysSinceDispatch: number } }) {
  return (
    <span className="due-chip" role="status" title={`Said on ${formatDate(said.at)}`}>
      <DueIcon /> 📭 Not received yet · {said.daysSinceDispatch} {said.daysSinceDispatch === 1 ? 'day' : 'days'} since dispatch
    </span>
  );
}

function MoneyLine({ total, paid, balance, share, due, alert, children }: {
  total: string;
  paid: string;
  balance: string;
  /** How much of the total has landed, 0-100. */
  share: number;
  due: boolean;
  /** Money still owed on something packed or further along: the warning shakes beside the balance. */
  alert?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="mline">
      <div className="mline__bar" aria-hidden="true"><span style={{ '--p': `${share}%` } as CSSProperties} /></div>
      <div className="mline__row">
        <span>Total <b>{total}</b></span>
        <span>Paid <b>{paid}</b></span>
        <span className={due ? 'is-due' : 'is-clear'}>Balance <b>{alert && <DueIcon label="Payment pending" />}{alert && ' '}{balance}</b></span>
        {children}
      </div>
    </div>
  );
}

/* ── Quick fill ─────────────────────────────────────────────────────────── */

/**
 * The stationery a shop lists from.
 *
 * A shop that sells Marvel Legends lists forty of them a month, and every one
 * has the same category, the same answers about it, the same tags and two
 * lines, and the same terms. Typing that forty times is how a listing screen
 * becomes a chore - and a chore is how a shop ends up with forty listings that
 * describe themselves forty different ways.
 *
 * Written here, in one place, and picked from a listing and from a live drop
 * alike. A quick fill is not a kind of listing and it is not attached to one:
 * it fills the form in and gets out of the way, and every field it touches
 * stays editable. Tracking is not part of it - an item follows the tracking of
 * the lot it travels in.
 */
function TemplatesPanel({ store }: { store: StoreAccess }) {
  const [templates, setTemplates] = useState<PostTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // The one open for writing lives in the URL, so Add / edit on a listing or a
  // live drop can land straight on it: `edit=new`, or a template's id.
  const [params, setParams] = useSearchParams();
  const editId = params.get('edit');
  const setEditing = (id: string | null) => setParams((current) => {
    const copy = new URLSearchParams(current);
    if (id) copy.set('edit', id); else copy.delete('edit');
    return copy;
  }, { replace: true });
  /* Opened from a listing or a live drop, in this tab: done here steps back to
     it, where what was typed is kept and the new quick fill is one tap away. */
  const navigate = useNavigate();
  const cameFrom = params.get(QUICK_FILL_BACK) === '1'
    && ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0;
  const done = () => { if (cameFrom) navigate(-1); else setEditing(null); };

  const load = useCallback(async () => {
    try {
      setTemplates((await api.templates(store.ownerId)).templates);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your quick fills.');
    }
  }, [store.ownerId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(template: PostTemplate) {
    if (!await confirmSentence(`Delete the quick fill "${template.name}"? Items already listed from it keep what it filled in.`)) return;
    setBusy(template.id);
    setError(null);
    try {
      await api.deleteTemplate(template.id, store.ownerId);
      await load();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not delete.');
    } finally {
      setBusy(null);
    }
  }

  // Only a first load that fails has nothing to show; a failed delete says so
  // above the list and leaves the list where it is.
  if (error && templates === null) return <ErrorNotice message={error} />;
  if (templates === null) return <SkelRows n={3} />;

  const editing = editId === 'new' ? 'new' : templates.find((row) => row.id === editId) ?? null;
  if (editing) {
    return (
      <TemplateForm
        key={editing === 'new' ? 'new' : editing.id}
        store={store}
        template={editing === 'new' ? null : editing}
        onCancel={done}
        onSaved={(saved) => {
          if (cameFrom) { navigate(-1); return; }
          // In the list at once: waiting for the re-read showed "No quick fills yet" for a few seconds.
          setTemplates((current) => current && [saved, ...current.filter((row) => row.id !== saved.id)]);
          setEditing(null);
          void load();
        }}
      />
    );
  }

  return (
    <div className="stack">
      {cameFrom && (
        <button type="button" className="btn btn--quiet btn--sm" style={{ justifySelf: 'start' }} onClick={() => navigate(-1)}>
          ← Back to what you were filling in
        </button>
      )}
      {error && <ErrorNotice message={error} />}
      <p className="muted" style={{ margin: 0 }}>
        Quick fill template helps you to list an item or setup a live drop instantly - you create and save the
        recurring texts to fill in the category, its details, tags, description, delivery time, terms, etc.
        Everything stays editable.
      </p>
      <button type="button" className="btn" style={{ justifySelf: 'start' }}
        onClick={() => setEditing('new')}>
        <Icon name="plus" size={15} /> Add Template
      </button>

      {templates.length === 0 ? (
        <EmptyState icon="⚡" title="No quick fills yet">
          Make one for the kind of thing you list most. The next item - or a whole live drop - starts
          half-written.
        </EmptyState>
      ) : (
        templates.map((template) => {
          const category = canonicalCategory(template.category);
          const facts = category ? factsOf({ category, condition: template.condition ?? '', attributes: template.attributes ?? {} }) : null;
          const eta = etaLabel(template.terms?.deliveryEta);
          return (
            <article key={template.id} className="tplcard">
              <div className="tplcard__top">
                <span className="tplcard__name">{template.name}</span>
                <span className="badge">{category ?? 'No category'}</span>
              </div>
              <span className="faint">
                {[
                  facts?.condition || null,
                  facts?.authenticity?.label ?? null,
                  ...(facts?.details.map((detail) => detail.value) ?? []),
                ].filter(Boolean).join(' · ') || 'Details asked on each item'}
              </span>
              <span className="faint">
                {[
                  template.defaultLotId || template.sourcing === 'import' ? 'Importing' : 'In hand',
                  eta ? `Arrives in ${eta}` : null,
                  template.tags.length > 0 ? template.tags.join(', ') : null,
                ].filter(Boolean).join(' · ')}
              </span>
              {template.description && <p className="tplcard__body">{template.description}</p>}
              <div className="tplcard__foot">
                <button type="button" className="btn btn--quiet btn--sm" onClick={() => setEditing(template.id)}>
                  Edit
                </button>
                <button type="button" className="btn btn--ghost btn--sm" disabled={busy === template.id}
                  onClick={() => void remove(template)}>
                  Delete
                </button>
              </div>
            </article>
          );
        })
      )}
    </div>
  );
}

/** The two answers to "where is it?", as the listing form asks them. */
const QUICK_FILL_WHERE: { id: Sourcing; icon: string; title: string; note: string }[] = [
  { id: 'in_hand', icon: '🏠', title: 'In hand', note: 'On your shelf, ready to ship' },
  { id: 'import', icon: '✈️', title: 'Importing', note: 'Coming in from abroad' },
];

/** Write one, or correct one. The same form either way, asking what the listing form asks. */
function TemplateForm({ store, template, onCancel, onSaved }: {
  store: StoreAccess;
  template: PostTemplate | null;
  onCancel: () => void;
  onSaved: (saved: PostTemplate) => void;
}) {
  const [name, setName] = useState(template?.name ?? '');
  const [category, setCategory] = useState(canonicalCategory(template?.category) ?? CATEGORIES[0]!);
  // The category's own answers; an older quick fill only knew a grade.
  const [attributes, setAttributes] = useState<Attributes>(() => {
    const start = canonicalCategory(template?.category) ?? CATEGORIES[0]!;
    if (template?.attributes && Object.keys(template.attributes).length > 0) return pruneAttributes(start, template.attributes);
    const legacy = conditionValueForTag(start, template?.condition);
    return legacy ? { condition: legacy } : {};
  });
  const [tags, setTags] = useState((template?.tags ?? []).join(', '));
  const [sourcing, setSourcing] = useState<Sourcing>(template?.defaultLotId ? 'import' : template?.sourcing ?? 'in_hand');
  const [description, setDescription] = useState(template?.description ?? '');
  /** Delivery time, stock and payment, shipping and offers, commission, expiry. */
  const [terms, setTerms] = useState<TermsDraft>(() => termsFromTemplate(termsDraft(), template?.terms));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /* Opened from a listing or a live drop (or from Add Template above it), the
     form sits under the shop's header and figures: brought into view, rather
     than left below the fold with the page at its top. Those load in after it,
     pushing it down, so it is followed until they settle - and let go of the
     moment the person scrolls or types themselves. */
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    // The name first, without the browser's own jump fighting the scroll.
    form.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    const started = Date.now();
    let aimed = Number.NaN;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) window.removeEventListener(kind, stop);
    };
    const follow = () => {
      const top = form.getBoundingClientRect().top + window.scrollY;
      if (top !== aimed) {
        aimed = top;
        form.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (Date.now() - started > 2500) { stop(); return; }
      frame = requestAnimationFrame(follow);
    };
    for (const kind of ['wheel', 'touchstart', 'keydown', 'mousedown'] as const) {
      window.addEventListener(kind, stop, { passive: true, once: true });
    }
    frame = requestAnimationFrame(follow);
    return stop;
  }, []);

  // A delivery time is optional here, but one half-typed is not saved as nonsense.
  const etaIssue = terms.etaMin || terms.etaMax ? termsProblem(terms) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (etaIssue) return;
    setBusy(true);
    setError(null);
    try {
      const { template: saved } = await api.saveTemplate({
        ...(template ? { id: template.id } : {}),
        name: name.trim(),
        category,
        attributes,
        tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean),
        sourcing,
        description: description.trim(),
        // A quick fill never files its listings into a lot: their orders go in once placed.
        defaultLotId: null,
        // One buyer taking several is a live drop's question; kept as it was.
        terms: { ...termsToTemplate(terms), allowMultiple: template?.terms?.allowMultiple ?? false },
      }, store.ownerId);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} className="sellform tplform" onSubmit={submit}>
      <h2 style={{ margin: 0 }}>{template ? 'Edit quick fill' : 'New quick fill'}</h2>

      <LBox icon="⚡" title="Name" hint="What you pick it by on a listing or a live drop. Buyers never see it.">
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Quick fill name"
          placeholder="Marvel Legends, sealed" required />
      </LBox>

      <LBox icon="🏷️" title="The item" hint="Anything left blank is asked on each item. Everything stays editable.">
        <div className="field" role="group" aria-label="Category">
          <span>Category</span>
          <div className="tags">
            {CATEGORIES.map((entry) => (
              <button key={entry} type="button" className={`tag${category === entry ? ' is-on' : ''}`}
                aria-pressed={category === entry}
                onClick={() => {
                  setCategory(entry);
                  setAttributes((current) => pruneAttributes(entry, current));
                }}>
                {entry}
              </button>
            ))}
          </div>
          <span className="field__hint">{specFor(category)?.blurb}</span>
        </div>
        <CategoryFields category={category} value={attributes} onChange={setAttributes} />
        <label className="field">
          <span>Description</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3}
            placeholder={'Original Marvel Legends figure.\nShips in a double box.'} />
        </label>
        <label className="field">
          <span>Tags</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Marvel, Action figure, 1/12" />
        </label>
      </LBox>

      <LBox icon="🚚" title="Where is it?">
        <OptionTiles label="Where is it?" value={sourcing} onChange={setSourcing} options={QUICK_FILL_WHERE} />
        {sourcing === 'import' && (
          <span className="field__hint">Orders of these listings go into a lot once they are placed, from Orders.</span>
        )}
      </LBox>

      <TermsFields value={terms} onChange={setTerms} forTemplate />

      {error && <ErrorNotice message={error} />}
      {etaIssue && <p className="field__hint" role="status">{etaIssue}</p>}
      <div className="row">
        <button type="submit" className="btn" disabled={busy || !name.trim() || Boolean(etaIssue)}>
          {busy ? 'Saving…' : 'Save quick fill'}
        </button>
        <button type="button" className="btn btn--quiet" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/** The payment words a seller uses, rather than the ones the model stores. */
const PAYMENT_WORDS: Record<string, string> = {
  unpaid: 'Not paid',
  claimed: 'Says paid',
  paid: 'Paid',
  refunded: 'Refunded',
};

/**
 * The one state worth colouring the edge of a row with.
 *
 * A queue is read down its left edge before any word in it is, so the stripe
 * has to answer the only question a shop is asking while scrolling: does this
 * one need me. Disputes first, then anything waiting on an answer, then money
 * that has landed, then everything quietly in progress.
 */
function orderTone(row: SaleRow, needsAnswer: boolean): { tone: string; label: string } {
  if (row.status === 'dispute_raised') return { tone: 'danger', label: 'Dispute Raised' };
  if (row.status === 'payment_reversal_pending') return { tone: 'accent', label: 'Payment Reversal Pending' };
  if (row.status === 'cancelled_reversed') return { tone: 'ok', label: 'Cancelled + Reversed' };
  if (row.status === 'rejected') return { tone: 'danger', label: 'Rejected' };
  if (row.status === 'cancelled') return { tone: 'quiet', label: 'Cancelled' };
  if (row.holdState === 'disputed') return { tone: 'danger', label: 'In dispute' };
  if (row.closure) return { tone: 'quiet', label: 'Closed unpaid' };
  if (row.managerClosure) return { tone: 'quiet', label: row.outstandingMinor > 0 ? 'Closed unpaid' : 'Closed' };
  if (row.canReject) return { tone: 'warn', label: 'Unpaid — nothing sent yet' };
  if (needsAnswer) return { tone: 'warn', label: PAYMENT_WORDS[row.paymentStatus] ?? 'To answer' };
  if (row.paymentStatus === 'paid') return { tone: 'ok', label: 'Paid' };
  if (row.paymentStatus === 'partially_paid') return { tone: 'purple', label: 'Partially paid' };
  if (row.paymentStatus === 'refunded') return { tone: 'quiet', label: 'Refunded' };
  return { tone: 'quiet', label: PAYMENT_WORDS[row.paymentStatus] ?? row.paymentStatus };
}

/** "Lot - PO", "Lot - 0042": the lot an order rides, as the card names it. */
function lotTag(row: Pick<SaleRow, 'lotName' | 'lotNumber'>): string {
  return lotTagOf(row.lotName, row.lotNumber);
}

/**
 * Where the item itself has got to, in its route's words: the furthest of
 * its own steps done - its own presses, or the lot's moves it rode along on -
 * or, before any, the first one it is waiting for. Never the lot's step on its
 * own: a lot filling at the warehouse says nothing about whether this item has
 * been checked in there.
 */
function itemWhere(row: SaleRow): { text: string; done: boolean } | null {
  if (awaitingBuyer(row)) return { text: 'Delivered · waiting for the buyer to confirm', done: true };
  if (isCompleted(row)) return { text: 'Delivered', done: true };
  const steps = row.serial ?? [];
  let last = -1;
  steps.forEach((button, index) => { if (button.done) last = index; });
  if (last >= 0) return { text: steps[last]!.step, done: true };
  const first = steps[0];
  if (first) return { text: `Not yet: ${first.step}`, done: false };
  if (row.done) return { text: row.done.label, done: true };
  return null;
}

/** The two presses a buyer is told about, which ask before they happen. */
const LAST_MILE = new Set<string>(['dispatched', 'delivered']);

/**
 * One purchase, as a card that reads top to bottom: what it is and who
 * bought it, where the money has got to, and then - on a line of its own -
 * whatever it needs from the seller right now.
 *
 * A card needing an answer wears a slowly turning aura in its own colour, so
 * a seller scrolling a long list sees what is waiting on them before reading
 * a word. The decisions themselves are always labelled and coloured - green
 * for yes, red for no - because touch has no hover and a bare glyph is a
 * guess.
 */
/** Everything about one order's money, in full: what the strip on its card has to shorten. */
function OrderMoneyDialog({ row, onClose }: { row: SaleRow; onClose: () => void }) {
  const money = (minor: number) => formatMoney(minor, row.currency);
  const paid = Math.min(row.paidMinor, row.totalMinor);
  const due = Math.max(0, row.outstandingMinor);
  const share = row.totalMinor > 0 ? Math.min(100, Math.round((paid / row.totalMinor) * 100)) : 0;
  const lines: { label: string; value: string; tone?: 'ok' | 'warn' | 'dim' }[] = [
    ...(row.quantity > 1 ? [
      { label: 'Each', value: money(Math.round(row.totalMinor / row.quantity)) },
      { label: 'Quantity', value: `×${row.quantity}` },
    ] : []),
    { label: 'Total', value: money(row.totalMinor) },
    { label: 'Paid', value: money(paid), tone: 'ok' },
    { label: 'Due', value: money(due), tone: due > 0 ? 'warn' : 'dim' },
    { label: 'Collected', value: `${share}%` },
    ...(row.creditMinor > 0 ? [{ label: 'Paid extra', value: money(row.creditMinor), tone: 'ok' as const }] : []),
    ...(row.keptCreditMinor > 0 ? [{ label: 'Kept as credit', value: money(row.keptCreditMinor) }] : []),
    ...(row.claim && row.claim.decision === null
      ? [{ label: 'Says they paid', value: money(row.claim.amountMinor ?? row.totalMinor), tone: 'warn' as const }] : []),
    ...(row.closure ? [{ label: 'Closed owing', value: money(row.closure.owedMinor), tone: 'warn' as const }] : []),
  ];
  return (
    <Modal title={row.itemName} onClose={onClose}>
      <dl className="omoney">
        {lines.map((line) => (
          <div key={line.label} className={`omoney__line${line.tone ? ` omoney__line--${line.tone}` : ''}`}>
            <dt>{line.label}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
      <span className="omoney__bar" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
    </Modal>
  );
}

function OrderRow({
  index, row, store, from, inLot = false, glowing, busy, needsAnswer, onPress, togetherOf, onPhotos, onLotTracking, onFile, onReject,
  onCancel, onSettleReceived, onSettleDenied, boxOf = 0,
}: {
  /** Open orders in the box this one was packed in (0: not in one): the box is pressed, not each order. */
  boxOf?: number;
  index: number;
  row: SaleRow;
  store: StoreAccess;
  /** Where this list is, so the order page can come back to exactly here. */
  from: string;
  /**
   * Drawn inside its own lot, under its customer's head: the buyer and the
   * lot are already said above it, so the card does not say them again.
   */
  inLot?: boolean;
  glowing: boolean;
  busy: boolean;
  needsAnswer: boolean;
  /** `asked`: the order's own buttons already confirmed it, money owed included - do not ask twice. */
  onPress: (button: CardButton, on: boolean, shipment?: Shipment, asked?: boolean) => void;
  /** What an undo of a button takes back with it: the customer's orders pressed together with this one. */
  togetherOf?: (key: string) => { names: readonly string[]; unpacks: boolean } | null;
  onPhotos: (photos: OrderPhoto[]) => void;
  /** The Lot stop on this card's buttons: opens the lot's Tracking, where the crate is moved. */
  onLotTracking: () => void;
  onFile: () => void;
  onReject: () => void;
  onCancel: () => void;
  onSettleReceived: () => void;
  onSettleDenied: () => void;
}) {
  const base = useShopBase();
  /** The money strip's full breakdown, opened by pressing it. */
  const [moneyOpen, setMoneyOpen] = useState(false);
  /** The decision button last pressed: it turns a spinner while the card is busy. */
  const [pressed, setPressed] = useState<'received' | 'denied' | 'reject' | null>(null);
  /** The claimed payment's proof - reference and screenshot - opened from its line. */
  const [proofOpen, setProofOpen] = useState(false);
  useEffect(() => { if (!busy) setPressed(null); }, [busy]);
  const awaitingClaim = Boolean(row.claim && row.claim.decision === null);
  /* The lot's own page, the same place its Lot button on the route line opens. */
  const lotHref = row.lotId ? `${base}?tab=lots&lot=${encodeURIComponent(row.lotId)}` : null;
  /* Something to press: not called off, and not an unpaid order nobody has taken on. */
  const working = !isClosed(row) && !row.canReject;
  const { tone, label } = orderTone(row, needsAnswer);
  const paidShare = row.totalMinor > 0 ? Math.min(100, Math.round((row.paidMinor / row.totalMinor) * 100)) : 0;
  const orderLink = { pathname: `/order/${row.id}` };
  const linkState = { from };
  const statusLine = sellerStatus({
    placed: true,
    status: row.status,
    paymentStatus: row.paymentStatus,
    accepted: row.accepted,
    canPay: false,
    claimDenied: row.claim?.decision === 'denied' && row.paymentStatus !== 'paid',
    outstandingMinor: row.outstandingMinor,
    currency: row.currency,
    dispatched: Boolean(row.dispatchedAt) || row.status === 'shipped',
    shipment: row.shipment,
    receivedAt: null,
    inHand: row.inHand,
    disputed: row.holdState === 'disputed',
    closure: row.closure,
    managerClosure: row.managerClosure ?? null,
    keptCreditMinor: row.keptCreditMinor,
    claimOpen: awaitingClaim,
  });
  /* The badge already says "In dispute"; the banner would only say it again. */
  const disputed = row.holdState === 'disputed' || row.status === 'dispute_raised';
  /* What a card can do but rarely does, behind its ⋯. */
  const moreItems = [
    { label: <><Svg name="open" size={13} /> See the listing</>, to: `/listing/${row.listingId}` },
    row.canCancel && !awaitingClaim && { label: 'Cancel order', danger: true, disabled: busy, onClick: onCancel },
  ];

  /* Inside its lot: a slim row like the handler's - picture, name, tags, buttons. */
  if (inLot) {
    return (
      <article id={`order-${row.id}`}
        className={`lrow lrow--${tone}${needsAnswer ? ' is-urgent' : ''}${glowing ? ' is-glowing' : ''}${busy ? ' is-busy' : ''}`}>
        <Link to={orderLink} state={linkState} className="lrow__pic" tabIndex={-1} aria-hidden="true">
          <Thumb seed={row.id} label={row.itemName} photo={row.photoUrl ? { url: row.photoUrl } : null} className="thumb lrow__img" />
        </Link>
        <div className="lrow__top">
          <Link to={orderLink} state={linkState} className="lrow__name">{row.itemName}</Link>
          <span className={`badge badge--${tone === 'quiet' ? 'accent' : tone} lrow__badge`}>{label}</span>
        </div>
        <div className="lrow__meta">
          <ConditionTag condition={row.condition} />
          <ReadyChip row={row} />
          <span>{pcs(pieceCount([row]))}</span>
          {row.privateDeal && <span>🤝 Private</span>}
          <span>{timeAgo(row.createdAt)}</span>
        </div>

        {/* The money, always: what it costs, what has landed, what is left. */}
        <button type="button" className={`lrow__money lrow__wide${row.outstandingMinor > 0 ? ' is-due' : ' is-clear'}`}
          aria-haspopup="dialog" aria-label={`Money for ${row.itemName}: see the breakdown`} onClick={() => setMoneyOpen(true)}>
          <span className="lrow__cell"><small>Total</small><b>{formatMoney(row.totalMinor, row.currency)}</b></span>
          <span className="lrow__cell lrow__cell--paid"><small>Paid</small><b>{formatMoney(Math.min(row.paidMinor, row.totalMinor), row.currency)}</b></span>
          <span className="lrow__cell lrow__cell--due"><small>Due</small><b>{dueFromPacking(row) && <DueIcon label="Payment pending" />} {formatMoney(Math.max(0, row.outstandingMinor), row.currency)}</b></span>
          <span className="lrow__bar" aria-hidden="true"><span style={{ width: `${paidShare}%` }} /></span>
          {row.creditMinor > 0 && <span className="ocard__extra lrow__extra">{formatMoney(row.creditMinor, row.currency)} extra</span>}
        </button>
        {moneyOpen && <OrderMoneyDialog row={row} onClose={() => setMoneyOpen(false)} />}
        {row.notReceived && !isCompleted(row) && <div className="lrow__wide"><NotReceivedChip said={row.notReceived} /></div>}

        {/* Where it stands, in words: accepted and waiting to be paid, paid, on its way... */}
        {/* Where it stands, unless that is only "paid": the badge and the
            money line above already say so. */}
        {statusLine && !awaitingClaim && !disputed
          && !(row.paymentStatus === 'paid' && statusLine.tone === 'ok' && !row.dispatchedAt && row.status !== 'delivered') && (
          <div className="lrow__wide lrow__status">
            <StatusBanner compact line={statusLine} />
          </div>
        )}

        {proofOpen && row.claim && (
          <PaymentProofModal reference={row.claim.reference} claim={row.claim} currency={row.currency} onClose={() => setProofOpen(false)} />
        )}
        {awaitingClaim && row.claim && (
          <div className="ocard__claim lrow__wide">
            💸 Customer says they paid <b>{formatMoney(row.claim.amountMinor ?? row.totalMinor, row.currency)}</b>
            {(row.claim.reference || row.claim.screenshot) && (
              <> · <button type="button" className="ocard__ref ocard__ref--link" onClick={() => setProofOpen(true)}>
                {row.claim.reference ? `ref ${row.claim.reference}` : 'see screenshot'}{row.claim.reference && row.claim.screenshot ? ' 🖼' : ''}
              </button></>
            )}
          </div>
        )}
        {(row.canReject || awaitingClaim) && (
          <div className="ocard__decide lrow__wide">
            {row.canReject ? (
              <button type="button" className="orow__decide orow__decide--danger" disabled={busy} onClick={() => { setPressed("reject"); onReject(); }}>
                {busy && pressed === "reject" ? <Spinner size={15} label="Saving" /> : <Icon name="close" size={15} />} Reject
              </button>
            ) : (
              <>
                <button type="button" className="orow__decide orow__decide--ok" disabled={busy}
                  aria-label="Confirm the payment arrived" onClick={() => { setPressed("received"); onSettleReceived(); }}>
                  {busy && pressed === "received" ? <Spinner size={15} label="Saving" /> : <Icon name="check" size={15} />} Received
                </button>
                <button type="button" className="orow__decide orow__decide--danger" disabled={busy}
                  aria-label="Say the payment has not arrived" onClick={() => { setPressed("denied"); onSettleDenied(); }}>
                  {busy && pressed === "denied" ? <Spinner size={15} label="Saving" /> : <Icon name="close" size={15} />} Not received
                </button>
              </>
            )}
          </div>
        )}

        {/* While the crate is travelling, its move is pressed once under the
            customer; each order gets its own buttons back once it has landed. */}
        {working && row.serial && row.serial.length > 0 && !nextStopIsLot(row.serial) && (
          <div className="lrow__wide">
            {/* Folded as on the Orders tab: where it is and the next press,
                with All steps for the rest. */}
            <SerialButtons fold shipHere
              buttons={row.serial}
              busy={busy}
              more={(button) => (isPackButton(button) ? pcs(pieceCount([row])) : null)}
              held={boxOf > 1 && nextItemButton(row.serial)?.lastMile === 'dispatched' ? `Goes in the box of ${boxOf} - dispatch it above`
                : boxOf > 1 && nextItemButton(row.serial)?.lastMile === 'delivered' ? `Sent in the box of ${boxOf} - mark it delivered above` : null}
              alertFor={dueFromPacking(row) ? (button) => owedAlertFor([row], button.key, button.label) : undefined}
              together={togetherOf}
              who={{ itemName: row.itemName, buyerName: row.buyer.name }}
              onItem={(key, on, shipment) => {
                const button = row.serial!.find((entry) => entry.kind === 'item' && entry.key === key);
                onPress({ checkpoint: key, label: button?.label ?? key, step: button?.step ?? key }, on, shipment, true);
              }}
              onLot={onLotTracking}
              orderLink={{ to: `/order/${row.id}`, state: linkState }}
              stepOf={row.routeStep}
            />
          </div>
        )}

        <div className="lrow__acts lrow__wide">
          <OrderPhotos orderId={row.id} photos={row.photos} seller compact onChange={onPhotos}
            audiences={['buyer', ...(row.lotCrew?.supplier ? ['supplier' as const] : []), ...(row.lotCrew?.handler ? ['handler' as const] : [])]} />
          <span className="ocard__spacer" />
          <MoreMenu label={`More for ${row.itemName}`} items={moreItems} />
          <Link to={orderLink} state={linkState} className="ocard__open" aria-label="Open this order">
            Open <Icon name="right" size={13} />
          </Link>
        </div>
      </article>
    );
  }

  return (
    <article id={`order-${row.id}`}
      className={`ocard ocard--${tone}${needsAnswer ? ' is-urgent' : ''}${glowing ? ' is-glowing' : ''}${busy ? ' is-busy' : ''}`}
      style={{ '--i': Math.min(index, 12) } as CSSProperties}>
      <ItemHead id={row.id} name={row.itemName} photoUrl={row.photoUrl} to={orderLink.pathname} state={linkState}
        badges={<>
          {row.privateDeal && <span className="badge badge--pink">🤝 Private deal</span>}
        </>}
        meta={<>
          {!inLot && <BuyerName buyer={row.buyer} buyerId={row.buyerId} shipTo={row.shipTo} className="ocard__buyer" />}
          {!inLot && <span aria-hidden="true">·</span>}
          <span>{timeAgo(row.createdAt)}</span>
          <span aria-hidden="true">·</span><span>{pcs(pieceCount([row]))}</span>
          <ConditionTag condition={row.condition} />
          {inLot && <ReadyChip row={row} />}
        </>}
        side={<span className={`badge badge--${tone === 'quiet' ? 'accent' : tone}`}>{label}</span>} />

      {/* The money on one small line: what it costs, what has landed, what is left. */}
      <MoneyLine share={paidShare} due={row.outstandingMinor > 0} alert={dueFromPacking(row) && row.outstandingMinor > 0}
        total={formatMoney(row.totalMinor, row.currency)}
        paid={formatMoney(Math.min(row.paidMinor, row.totalMinor), row.currency)}
        balance={formatMoney(Math.max(0, row.outstandingMinor), row.currency)}>
        {row.creditMinor > 0 && <span className="ocard__extra">{formatMoney(row.creditMinor, row.currency)} extra</span>}
      </MoneyLine>
      {row.notReceived && !isCompleted(row) && <NotReceivedChip said={row.notReceived} />}

      {/* The one line on where it stands. A claimed payment already has its
          own line below, with the amount and the reference. */}
      {statusLine && !awaitingClaim && !(row.serial && statusLine.tone === 'ok') && !disputed && (
        <StatusBanner line={statusLine} compact />
      )}

      {/* In hand: no lot and no warehouse, so what it needs is a courier. */}
      {row.inHand && (
        <div className="ocard__chips">
          <span className="ocard__chip ocard__chip--ok">🏠 In hand</span>
          {row.shipment
            ? <ShipmentChip shipment={row.shipment} />
            : row.dispatchedAt && (
              <Link to={orderLink} state={linkState} className="ocard__chip ocard__chip--none">➕ Add courier & AWB</Link>
            )}
        </div>
      )}

      {/* Where the item itself is - read off its own presses, never the
          lot's, so an order not yet checked in never reads as received. The
          lot it rides is named on the bottom row, by Open. */}
      {!row.inHand && !inLot && lotHref && (() => {
        const where = itemWhere(row);
        return where && (
          <div className="ocard__chips">
            <span className={`ocard__chip ocard__chip--${where.done ? 'ok' : 'none'}`}>
              <span className="ocard__chipname">{where.done ? '✓' : '⏳'} {where.text}</span>
            </span>
          </div>
        );
      })()}

      {proofOpen && row.claim && (
        <PaymentProofModal reference={row.claim.reference} claim={row.claim} currency={row.currency} onClose={() => setProofOpen(false)} />
      )}
      {awaitingClaim && row.claim && (
        <div className="ocard__claim">
          💸 Customer says they paid <b>{formatMoney(row.claim.amountMinor ?? row.totalMinor, row.currency)}</b>
          {(row.claim.reference || row.claim.screenshot) && (
              <> · <button type="button" className="ocard__ref ocard__ref--link" onClick={() => setProofOpen(true)}>
                {row.claim.reference ? `ref ${row.claim.reference}` : 'see screenshot'}{row.claim.reference && row.claim.screenshot ? ' 🖼' : ''}
              </button></>
            )}
        </div>
      )}

      {/* The decision, when there is one, gets a row of its own: two equal
          buttons, yes on the left in green and no on the right in red. */}
      {(row.canReject || awaitingClaim) && (
        <div className="ocard__decide">
          {row.canReject ? (
            <button type="button" className="orow__decide orow__decide--danger" disabled={busy}
              aria-label="Reject this order" onClick={() => { setPressed("reject"); onReject(); }}>
              {busy && pressed === "reject" ? <Spinner size={15} label="Saving" /> : <Icon name="close" size={15} />} Reject
            </button>
          ) : (
            <>
              <button type="button" className="orow__decide orow__decide--ok" disabled={busy}
                aria-label="Confirm the payment arrived" onClick={() => { setPressed("received"); onSettleReceived(); }}>
                {busy && pressed === "received" ? <Spinner size={15} label="Saving" /> : <Icon name="check" size={15} />} Received
              </button>
              <button type="button" className="orow__decide orow__decide--danger" disabled={busy}
                aria-label="Say the payment has not arrived" onClick={() => { setPressed("denied"); onSettleDenied(); }}>
                {busy && pressed === "denied" ? <Spinner size={15} label="Saving" /> : <Icon name="close" size={15} />} Not received
              </button>
            </>
          )}
        </div>
      )}

      {/* Tracking is never pressed on this list: it is updated on the lot,
          where every order riding it sits together. Not in one yet, adding it
          is what turns tracking on for the customer; in one, this opens the lot
          scrolled to this very order. */}
      {working && !row.inHand && (lotHref ? (
        <Link to={lotHref} state={{ focusOrder: row.id }} className="ocard__track ocard__track--update"
          aria-label={`Update tracking for ${row.buyer.name} - opens the lot at this order`}>
          <span className="ocard__track-icon" aria-hidden="true">📍</span>
          <span className="ocard__track-text">
            <b>Update tracking for customer</b>
            {row.routeStep && <small>Step {Math.min(row.routeStep.at + 1, row.routeStep.of)} of {row.routeStep.of} · on the lot</small>}
          </span>
          <Icon name="right" size={14} />
        </Link>
      ) : (
        <button type="button" className="ocard__track ocard__track--file" disabled={busy} onClick={onFile}
          aria-label="Add this order to a lot to enable tracking for its customer">
          <span className="ocard__track-icon" aria-hidden="true">📦</span>
          <span className="ocard__track-text">
            <b>Add to a lot</b>
            <small>Enable tracking for customer</small>
          </span>
          <Icon name="right" size={14} />
        </button>
      ))}

      {/* Inside its lot: its photos. Ready to dispatch is on its customer's strip. */}
      {inLot && (
        <OrderPhotos orderId={row.id} photos={row.photos} seller onChange={onPhotos}
          audiences={['buyer', ...(row.lotCrew?.supplier ? ['supplier' as const] : []), ...(row.lotCrew?.handler ? ['handler' as const] : [])]} />
      )}

      <div className="ocard__acts">
        {/* A domestic sale never goes near a warehouse and never joins a lot,
            and one that has been called off is not going anywhere at all. */}
        {/* The one press this order is waiting on, in its route's words - the
            same button its timeline shows. The two that tell the buyer
            something (dispatched, delivered) open the order, where they ask
            for the courier or a confirmation first. */}
        {working && row.inHand && !row.serial && row.next && (LAST_MILE.has(row.next.checkpoint) ? (
          <Link to={orderLink} state={{ ...linkState, act: row.next.checkpoint }} className="ocard__next"
            aria-label={`${row.next.label} - opens the order to confirm`}>
            <span aria-hidden="true">⚡</span> {row.next.label}
          </Link>
        ) : (
          <button type="button" className="ocard__next" disabled={busy}
            title={`Press when this has happened: ${row.next.step}`}
            onClick={() => onPress(row.next!, true)}>
            <span aria-hidden="true">⚡</span> {row.next.label}
          </button>
        ))}
        {/* Adding it to a lot is the tracking button above, not a small button here. */}
        {lotHref && !inLot && (
          <Link to={lotHref} className="ocard__lot" title={row.lotStep ? `Lot now: ${row.lotStep}` : undefined}>
            📦 {lotTag(row)}
          </Link>
        )}
        <span className="ocard__spacer" />
        <MoreMenu label={`More for ${row.itemName}`} items={moreItems} />
        <Link to={orderLink} state={linkState} className="ocard__open" aria-label="Open this order">
          Open <Icon name="right" size={13} />
        </Link>
      </div>
    </article>
  );
}

/**
 * Everything the shop owes back, and everything it has sent back.
 *
 * Three ways money ends up owed to a buyer - they paid more than the item
 * cost, the seller cancelled after they had paid, or the seller decided to
 * refund some of it themselves (a dispute settled between them, a damaged
 * box) - and one place to deal with all three. Each can be returned whole or
 * in parts, moved onto another of that buyer's orders, or kept for their
 * next one; every return waits on the buyer to say it arrived, and every
 * one is kept in the history: to whom, for what, how much and when.
 */
function Refunds({ store }: { store: StoreAccess }) {
  const [data, setData] = useState<SalesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'owed' | 'history'>('owed');
  const [starting, setStarting] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.sales(store.ownerId));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load refunds.');
    }
  }, [store.ownerId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) return <ErrorNotice message={error} />;
  if (!data) return <SkelCards n={2} />;

  // Kept for the buyer's next order is decided: it is credit, not a refund
  // still to make, so it is counted on its own.
  const deciding = data.credits.filter((credit) => credit.status === 'open');
  const kept = data.credits.filter((credit) => credit.status === 'held');
  const waiting = data.credits.filter((credit) => credit.status === 'refund_pending' || credit.status === 'choosing');
  // Per currency: a shop selling in two never sees them added together.
  const owed = formatTotals(data.credits.filter((credit) => credit.status !== 'held')
    .map((credit) => ({ amountMinor: credit.leftMinor, currency: credit.currency })));
  const sent = formatTotals(data.refundHistory
    .filter((entry) => entry.kind === 'refund' && entry.status === 'received')
    .map((entry) => ({ amountMinor: entry.amountMinor, currency: entry.currency })));

  return (
    <div className="stack">
      {error && <ErrorNotice message={error} />}

      {store.permissions.includes('admin') && <GiveMoneyPanel kind="shop" ownerId={store.ownerId} />}

      <section className="rfhero">
        <div className="rfhero__main">
          <small>Still to refund</small>
          <b>{owed}</b>
          <span>
            {deciding.length} to decide{kept.length > 0 ? ` · ${kept.length} kept as credit` : ''} · {waiting.length} waiting on the buyer · {sent} refunded so far
          </span>
          <span className="rfhero__never">🔒 Refunds never lapse - kept as credit or not, it stays the buyer&apos;s until it is used or returned.</span>
        </div>
        <button type="button" className="rfhero__new" onClick={() => setStarting((open) => !open)}>
          {starting ? 'Close' : '＋ New refund'}
        </button>
      </section>

      {starting && (
        <NewRefund refundable={data.refundable} onClose={() => setStarting(false)} onChanged={load}
          onDone={async () => { setStarting(false); setView('history'); await load(); }} />
      )}

      <div className="seg" role="tablist" aria-label="Refunds">
        <button type="button" role="tab" aria-selected={view === 'owed'} className={view === 'owed' ? 'is-on' : ''}
          onClick={() => setView('owed')}>
          To refund {data.credits.length}
        </button>
        <button type="button" role="tab" aria-selected={view === 'history'} className={view === 'history' ? 'is-on' : ''}
          onClick={() => setView('history')}>
          History {data.refundHistory.length}
        </button>
      </div>

      {view === 'owed' && (data.credits.length === 0 ? (
        <EmptyState title="Nothing to refund">
          When a buyer pays more than they owe, or you cancel an order they have paid for, the money
          they are owed lands here. You can also start a refund yourself with New refund.
        </EmptyState>
      ) : data.credits.map((credit) => <RefundCard key={credit.creditId} credit={credit} onChanged={load} />))}

      {view === 'history' && (data.refundHistory.length === 0 ? (
        <p className="muted">No refunds sent yet.</p>
      ) : (
        <ul className="rfhist">
          {data.refundHistory.map((entry) => (
            <li key={entry.id} className={`rfhist__row rfhist__row--${entry.kind === 'moved' ? 'moved' : entry.status}`}>
              <span className="rfhist__icon" aria-hidden="true">{entry.kind === 'moved' ? '➡️' : entry.storeCreditMinor ? '🎁' : '↩️'}</span>
              <span className="rfhist__body">
                <b>{entry.buyer.name}</b>
                <small>
                  {entry.kind === 'moved' ? `Moved to ${entry.movedTo} · from ${entry.itemName}` : entry.itemName}
                  {' · '}{REFUND_ORIGIN_LABELS[entry.origin]}{entry.reason ? ` — ${entry.reason}` : ''}
                </small>
                <small>
                  {formatDateOrdinal(entry.at)}{entry.reference ? ` · ref ${entry.reference}` : ''}
                  {entry.screenshotUrl && (
                    <> · <a href={entry.screenshotUrl} target="_blank" rel="noopener noreferrer">📎 screenshot</a></>
                  )}
                </small>
              </span>
              <span className="rfhist__side">
                <b>{formatMoney(entry.amountMinor, entry.currency)}</b>
                <span className={`badge ${entry.kind === 'moved' ? 'badge--aqua'
                  : entry.status === 'received' ? 'badge--ok' : entry.status === 'awaiting' ? 'badge--warn' : 'badge--danger'}`}>
                  {entry.kind === 'moved' ? 'Moved' : entry.storeCreditMinor ? `${formatMoney(entry.storeCreditMinor, entry.currency)} store credit` : entry.status === 'received' ? 'Received'
                    : entry.status === 'awaiting' ? 'Awaiting buyer' : 'Not received'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

/** One amount owed back, and the three things a seller can do with it. */
function RefundCard({ credit, onChanged }: { credit: ShopCredit; onChanged: () => Promise<void> }) {
  const [mode, setMode] = useState<'refund' | 'apply' | null>(null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [shot, setShot] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState('');
  const [inPerson, setInPerson] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = credit.status === 'refund_pending';
  const chosen = credit.targets.find((entry) => entry.orderId === target);
  const typedMinor = toMinor(amount);
  const cap = mode === 'apply' && chosen ? Math.min(credit.leftMinor, chosen.outstandingMinor) : credit.leftMinor;

  function open(next: 'refund' | 'apply') {
    setMode(next);
    setError(null);
    setReference('');
    setShot(null);
    setInPerson(false);
    // Filled with what is owed, and editable: refund less and the rest stays here.
    if (next === 'refund') {
      setAmount(fromMinor(credit.leftMinor));
      setMessage('');
    } else {
      const first = credit.targets[0];
      setTarget(first?.orderId ?? '');
      setAmount(first ? fromMinor(Math.min(credit.leftMinor, first.outstandingMinor)) : '');
    }
  }

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      setMode(null);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not save.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={`xcredit xcredit--${credit.status} xcredit--from-${credit.origin}`}>
      <div className="xcredit__head">
        <span className="xcredit__amt">{formatMoney(credit.leftMinor, credit.currency)}</span>
        <span className="xcredit__who">
          <b>{credit.buyer.name}</b>
          <small>
            <Link to={`/order/${credit.orderId}`}>{credit.itemName}</Link> · {timeAgo(credit.createdAt)}
          </small>
        </span>
        <span className="xcredit__tags">
          <span className="badge badge--accent">{REFUND_ORIGIN_LABELS[credit.origin]}</span>
          <span className={`badge ${pending || credit.status === 'choosing' ? 'badge--warn' : credit.status === 'held' ? 'badge--purple' : 'badge--pink'}`}>
            {pending ? 'Awaiting buyer' : credit.status === 'choosing' ? 'Buyer choosing' : credit.status === 'held' ? 'Kept for future'
              : credit.chosen === 'refund' ? 'Refund chosen' : 'To decide'}
          </span>
        </span>
      </div>

      {credit.reason && <p className="faint xcredit__note">“{credit.reason}”</p>}
      {credit.detailsCheck?.requestedAt && !credit.detailsCheck.confirmedAt && (
        <p className="faint xcredit__note">
          ⏳ Waiting for {credit.buyer.name} to {credit.buyerDetails ? 'confirm' : 'add'} their payment reversal details.
        </p>
      )}
      {(credit.refundedMinor > 0 || credit.applications.length > 0) && (
        <p className="faint xcredit__note">
          Of {formatMoney(credit.amountMinor, credit.currency)}:
          {credit.refundedMinor > 0 && ` ${formatMoney(credit.refundedMinor, credit.currency)} refunded`}
          {credit.applications.map((moved) => ` · ${formatMoney(moved.amountMinor, credit.currency)} → ${moved.itemName}`)}
        </p>
      )}
      {credit.disputable.map((entry) => (
        <div key={entry.subject} className="disputebar">
          <span>⚠️ {entry.label}. Check, and send it again - or dispute it.</span>
          <button type="button" className="btn btn--sm btn--danger" disabled={busy !== null}
            onClick={() => void run(`dispute-${entry.subject}`, () => api.flagDispute(credit.orderId, { subject: entry.subject }))}>
            {busy === `dispute-${entry.subject}` ? 'Recording…' : '⚖️ Dispute'}
          </button>
        </div>
      ))}
      {credit.refundDenials > 0 && !pending && credit.disputable.length === 0 && (
        <p className="notice notice--warn xcredit__note">
          The buyer said an earlier refund of this did not arrive - it is on record under My disputes.
        </p>
      )}
      {pending && credit.pendingRefund && (
        <p className="faint xcredit__note">
          ↩️ You refunded {formatMoney(credit.pendingRefund.amountMinor, credit.currency)}
          {credit.pendingRefund.reference ? ` (ref ${credit.pendingRefund.reference})` : ''} {timeAgo(credit.pendingRefund.sentAt)} —
          waiting for {credit.buyer.name} to confirm it arrived.
        </p>
      )}

      {/* An offer's money back: the buyer chooses refund or store credit; the shop may offer more credit. */}
      {credit.status === 'choosing' && (
        <OfferRefundChoice orderId={credit.orderId} creditId={credit.creditId} amountMinor={credit.amountMinor}
          offerMinor={credit.storeCreditOfferMinor} currency={credit.currency} side="seller" onDone={onChanged}
          chatHref={credit.buyer.handle ? `/messages/${encodeURIComponent(credit.buyer.handle)}` : null} />
      )}
      {credit.chosen === 'refund' && !pending && (
        <p className="faint xcredit__note">↩️ {credit.buyer.name} chose a refund over store credit. Send it, with the reference.</p>
      )}

      {!pending && !mode && credit.status !== 'choosing' && (
        <div className="xcredit__acts">
          <button type="button" className="btn btn--sm btn--ok" onClick={() => open('refund')}>↩️ Refund</button>
          {credit.chosen !== 'refund' && <button type="button" className="btn btn--sm btn--ghost" disabled={credit.targets.length === 0}
            title={credit.targets.length === 0 ? 'This buyer has no other order that still owes anything' : undefined}
            onClick={() => open('apply')}>
            ➡️ Use for an order
          </button>}
          {credit.status === 'open' && credit.chosen !== 'refund' && (
            <button type="button" className="btn btn--sm btn--quiet" disabled={busy !== null}
              onClick={() => void run('hold', () => api.holdCredit(credit.orderId, credit.creditId))}>
              {busy === 'hold' ? 'Saving…' : '🕒 Keep for future orders'}
            </button>
          )}
        </div>
      )}

      {mode && (
        <div className="xcredit__form">
          {mode === 'refund' && (
            <>
              <InPersonTick checked={inPerson} onChange={setInPerson} buyerName={credit.buyer.name} />
              {!inPerson && (
                <PayoutDetails orderId={credit.orderId} buyerName={credit.buyer.name}
                  details={credit.buyerDetails} check={credit.detailsCheck} onChanged={onChanged} />
              )}
            </>
          )}
          {mode === 'apply' && (
            <label className="field">
              <span>Put it towards</span>
              <Select value={target} onChange={(e) => {
                setTarget(e.target.value);
                const next = credit.targets.find((entry) => entry.orderId === e.target.value);
                if (next) setAmount(fromMinor(Math.min(credit.leftMinor, next.outstandingMinor)));
              }}>
                {credit.targets.map((entry) => (
                  <option key={entry.orderId} value={entry.orderId}>
                    {entry.itemName} — {formatMoney(entry.outstandingMinor, credit.currency)} owed
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label className="field">
            <span>Amount ({currencySymbol(credit.currency)})</span>
            <input type="number" inputMode="decimal" min="1" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <span className="field__hint">
              {typedMinor > cap
                ? `At most ${formatMoney(cap, credit.currency)}.`
                : typedMinor > 0 && typedMinor < credit.leftMinor
                  ? `${formatMoney(credit.leftMinor - typedMinor, credit.currency)} stays here to refund later.`
                  : `The full ${formatMoney(credit.leftMinor, credit.currency)}.`}
            </span>
          </label>
          {mode === 'refund' && (
            <>
              <ProofFields inPerson={inPerson} reference={reference} onReference={setReference}
                shot={shot} onShot={setShot} />
              <label className="field">
                <span>Message to {credit.buyer.name}</span>
                <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)}
                  placeholder="Optional — a standard note is sent if you leave this empty." />
                <span className="field__hint">They are notified and asked to confirm it arrived.</span>
              </label>
            </>
          )}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn--ok"
              disabled={busy !== null || typedMinor <= 0 || typedMinor > cap || (mode === 'apply' && !target)
                || (mode === 'refund' && ((inPerson ? !reference.trim() : !shot)
                  || (!inPerson && !payoutReady(credit.buyerDetails, credit.detailsCheck))))}
              onClick={() => void run(mode, () => (mode === 'refund'
                ? api.refundCredit(credit.orderId, {
                    creditId: credit.creditId, amountMinor: typedMinor, screenshotUrl: shot ?? undefined,
                    reference: reference.trim() || undefined, message: message.trim() || undefined,
                    inPerson,
                  })
                : api.applyCredit(credit.orderId, { creditId: credit.creditId, targetOrderId: target, amountMinor: typedMinor })))}>
              {busy ? 'Saving…' : mode === 'refund'
                ? `I've refunded ${formatMoney(typedMinor, credit.currency)}`
                : 'Apply to this order'}
            </button>
            <button type="button" className="btn btn--quiet" onClick={() => setMode(null)}>Back</button>
          </div>
        </div>
      )}
      {error && <ErrorNotice message={error} />}
    </section>
  );
}

/**
 * Where the buyer's money goes back to, shown in the refund window itself.
 *
 * The seller should not have to leave the refund to find out, or trust a
 * UPI id from a months-old chat. If the details are missing - or the seller
 * just wants to be sure they are still right - they ask from here: the buyer
 * gets a message and a notification, and the refund waits until the buyer
 * confirms them or saves new ones.
 */
function PayoutDetails({ orderId, buyerName, details, check, onChanged }: {
  orderId: string;
  buyerName: string;
  details: BuyerReversalDetails | null;
  check: ShopCredit['detailsCheck'];
  onChanged: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = Boolean(check?.requestedAt && !check.confirmedAt);

  function open() {
    setMessage(details
      ? 'Before I refund you, please check your payment reversal details are up to date (My wallet → Payment reversal details) and confirm them, or update them if anything has changed.'
      : 'I need to refund you. Please add your payment reversal details (My wallet → Payment reversal details) so I know where to send it.');
    setAsking(true);
    setError(null);
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await api.requestReversalDetails(orderId, message.trim() || undefined);
      setAsking(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not send.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`payout${details ? '' : ' payout--missing'}${pending ? ' payout--pending' : ''}`}>
      <div className="payout__head">
        <b>💳 Send it to</b>
        {details && (
          <small>
            Updated {formatDateOrdinal(details.updatedAt)}
            {check?.confirmedAt ? ` · confirmed ${formatDateOrdinal(check.confirmedAt)}` : ''}
          </small>
        )}
      </div>
      {details ? (
        <div className="payout__body">
          <dl className="payout__grid">
            <dt>Method</dt><dd>{details.method}</dd>
            <dt>Account / UPI</dt><dd className="mono">{details.identifier}</dd>
            <dt>Name</dt><dd>{details.accountName}</dd>
            {details.notes && <><dt>Notes</dt><dd>{details.notes}</dd></>}
          </dl>
          {details.qrCodeUrl && (
            <a href={details.qrCodeUrl} target="_blank" rel="noopener noreferrer" className="payout__qr">
              <img loading="lazy" decoding="async" src={details.qrCodeUrl} alt={`${buyerName}'s payment QR code`} />
            </a>
          )}
        </div>
      ) : (
        <p className="payout__none">{buyerName} has not added payment reversal details yet.</p>
      )}
      {pending && check && (
        <p className="payout__wait">
          ⏳ You asked {buyerName} to {details ? 'check' : 'add'} these {timeAgo(check.requestedAt)}. You can
          refund once they confirm or update them.
        </p>
      )}
      {asking ? (
        <div className="payout__ask">
          <label className="field">
            <span>Message to {buyerName}</span>
            <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} />
            <span className="field__hint">They get it in their messages and as a notification.</span>
          </label>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void send()}>
              {busy ? 'Sending…' : '💬 Send'}
            </button>
            <button type="button" className="btn btn--sm btn--quiet" onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn btn--sm btn--ghost payout__askbtn" onClick={open}>
          💬 {pending ? `Remind ${buyerName}` : details ? `Ask ${buyerName} to confirm these` : `Ask ${buyerName} to add them`}
        </button>
      )}
      {error && <ErrorNotice message={error} />}
    </div>
  );
}

/**
 * Money handed back across a counter rather than sent to an account.
 *
 * Without it a buyer who never added payout details could never be recorded
 * as refunded, however the money actually went back. The buyer still confirms
 * it arrived, the same as any other refund.
 */
function InPersonTick({ checked, onChange, buyerName }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  buyerName: string;
}) {
  return (
    <label className="row" style={{ gap: 9, alignItems: 'flex-start' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} style={{ marginTop: 3 }} />
      <span>
        <span style={{ fontSize: 'var(--t-sm)' }}>Handed back in person (cash)</span>
        <span className="field__hint" style={{ display: 'block' }}>
          No account needed. {buyerName} is still asked to confirm they got it.
        </span>
      </span>
    </label>
  );
}

/** The proof a refund carries: a transfer's id and screenshot, or a note of the hand-over. */
function ProofFields({ inPerson, reference, onReference, shot, onShot }: {
  inPerson: boolean;
  reference: string;
  onReference: (next: string) => void;
  shot: string | null;
  onShot: (next: string | null) => void;
}) {
  if (inPerson) {
    return (
      <label className="field">
        <span>When and where</span>
        <input value={reference} onChange={(e) => onReference(e.target.value)}
          placeholder="Cash at the Sunday meet, 14 Sept" />
        <span className="field__hint">What the buyer will recognise when asked to confirm it.</span>
      </label>
    );
  }
  return (
    <>
      <label className="field">
        <span>Transaction id (UTR, optional)</span>
        <input value={reference} onChange={(e) => onReference(e.target.value)} placeholder="e.g. 412345678901" />
      </label>
      <div className="field">
        <span>Screenshot of the transfer (required)</span>
        <ProofPicker value={shot} onChange={onShot} />
        <span className="field__hint">Compressed before it is sent. The buyer checks it before confirming the money arrived.</span>
      </div>
    </>
  );
}

/** A refund needs somewhere to go, and the seller's own doubt about it answered. */
function payoutReady(details: BuyerReversalDetails | null, check: ShopCredit['detailsCheck']): boolean {
  return Boolean(details) && !(check?.requestedAt && !check.confirmedAt);
}

/**
 * A refund the seller starts themselves - after a dispute, a damaged box, a
 * goodwill gesture. Nothing is owed until they say so, so nothing is filled
 * in for them: they choose the order, type the amount, and say why.
 */
function NewRefund({ refundable, onClose, onDone, onChanged }: {
  refundable: RefundableOrder[];
  onClose: () => void;
  onDone: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const [orderId, setOrderId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [shot, setShot] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [inPerson, setInPerson] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const chosen = refundable.find((entry) => entry.orderId === orderId);
  const typedMinor = toMinor(amount);

  async function submit() {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      await api.startRefund(chosen.orderId, {
        amountMinor: typedMinor, reason: reason.trim(), screenshotUrl: shot ?? undefined,
        reference: reference.trim() || undefined, message: message.trim() || undefined,
        inPerson,
      });
      await onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not start that refund.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rfnew">
      <h3>＋ New refund</h3>
      {refundable.length === 0 ? (
        <p className="muted">No order has a payment on it that has not already been refunded.</p>
      ) : (
        <>
          <label className="field">
            <span>Order</span>
            <Select value={orderId} onChange={(e) => { setOrderId(e.target.value); setAmount(''); }}>
              <option value="">Choose an order…</option>
              {refundable.map((entry) => (
                <option key={entry.orderId} value={entry.orderId}>
                  {entry.buyer.name} — {entry.itemName} (up to {formatMoney(entry.refundableMinor, entry.currency)})
                </option>
              ))}
            </Select>
          </label>
          {chosen && (
            <>
              <InPersonTick checked={inPerson} onChange={setInPerson} buyerName={chosen.buyer.name} />
              {!inPerson && (
                <PayoutDetails orderId={chosen.orderId} buyerName={chosen.buyer.name}
                  details={chosen.buyerDetails} check={chosen.detailsCheck} onChanged={onChanged} />
              )}
            </>
          )}
          <label className="field">
            <span>Amount ({currencySymbol(chosen?.currency)})</span>
            <input type="number" inputMode="decimal" min="1" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
            {chosen && typedMinor > chosen.refundableMinor && (
              <span className="field__hint">At most {formatMoney(chosen.refundableMinor, chosen.currency)} on this order.</span>
            )}
          </label>
          <label className="field">
            <span>What is it for?</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="Box arrived dented — settled after the dispute" />
          </label>
          <ProofFields inPerson={inPerson} reference={reference} onReference={setReference}
            shot={shot} onShot={setShot} />
          <label className="field">
            <span>Message to the buyer</span>
            <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder="Optional — a standard note is sent if you leave this empty." />
          </label>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn btn--ok"
              disabled={busy || !chosen || typedMinor <= 0 || typedMinor > (chosen?.refundableMinor ?? 0)
                || reason.trim().length < 3 || (inPerson ? !reference.trim() : !shot)
                || (!inPerson && !payoutReady(chosen?.buyerDetails ?? null, chosen?.detailsCheck ?? null))}
              onClick={() => void submit()}>
              {busy ? 'Sending…' : typedMinor > 0 && chosen ? `Refund ${formatMoney(typedMinor, chosen.currency)}` : 'Refund'}
            </button>
            <button type="button" className="btn btn--quiet" onClick={onClose}>Cancel</button>
          </div>
        </>
      )}
      {error && <ErrorNotice message={error} />}
    </section>
  );
}

/** Put orders in a lot, from the orders list: the shared picker. */
function FileIntoLot({ rows, store, onClose, onDone }: {
  /** One order, or a whole group - a pre-order's buyers - going in together. */
  rows: readonly SaleRow[];
  store: StoreAccess;
  onClose: () => void;
  /** Handed what to tell the seller, now the order has left this list. */
  onDone: (said: string) => void;
}) {
  return <FileIntoLotDialog rows={rows} ownerId={store.isOwner ? undefined : store.ownerId} onClose={onClose} onDone={onDone} />;
}

/**
 * Turning an order down.
 *
 * Every order is a promise made before anything moves, and sometimes it cannot
 * be kept: the stock went, the supplier pulled the line, the lot will not
 * fill. The reason is required because the buyer is owed one - they may have
 * already sent money - and because "cancelled" with no explanation is how a
 * shop loses somebody who would otherwise have waited.
 */
function RejectOrder({ row, onClose, onDone }: {
  row: SaleRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.rejectOrder(row.id, reason.trim());
      rememberReply('reject', reason);
      onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not turn that down.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Turn this order down" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">
          {row.itemName} — {row.buyer.name}, {formatMoney(row.totalMinor, row.currency)}.
        </p>
        <label className="field">
          <span>Why</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3}
            placeholder="Sold the last one this morning — sorry. Happy to put you first on the next run." />
          <SavedReplies kind="reject" onPick={setReason} />
          <span className="field__hint">
            They see this word for word. If they have already sent money, say what happens to it.
          </span>
        </label>
        {error && <p className="notice notice--error">{error}</p>}
        <p className="notice notice--warn" style={{ margin: 0 }}>
          The stock goes back on sale and, if they paid, the payment is marked for refund. This
          cannot be undone — a new order would have to be placed.
        </p>
        <button type="submit" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 4}>
          {busy ? 'Sending…' : 'Turn it down'}
        </button>
      </form>
    </Modal>
  );
}

/**
 * Saying a claimed payment has not landed, from the row rather than the
 * order screen - the same "did it arrive" question, just answered "no"
 * here, which is the one answer that needs a reason attached for the buyer.
 */
function DenyClaimRow({ row, onClose, onDone }: {
  row: SaleRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const deniedBefore = row.claimsDenied ?? 0;
  const [outcome, setOutcome] = useState<DenyOutcome>(defaultDenyOutcome(deniedBefore));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Nothing paid on the order yet: the seller decides whether the item stays reserved.
  const firstMoney = row.firstMoney ?? (row.status === 'pending_payment' && row.claim?.plan !== 'additional');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.settleClaim(row.id, { accept: false, reason: reason.trim(), ...(firstMoney ? { keepWaiting: outcome === 'chance' && !lastDenyChance(deniedBefore) } : {}) });
      onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not send that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Say this payment has not arrived" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">
          {row.itemName} — {row.buyer.name}, {formatMoney(row.claim?.amountMinor ?? row.totalMinor, row.currency)}.
        </p>
        <label className="field">
          <span>What is wrong</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2}
            placeholder="Nothing has arrived, the amount is short, the reference does not match…" />
          <span className="field__hint">The buyer reads this and acts on it.</span>
        </label>
        {firstMoney && <DenyChoice name={`deny-row-${row.id}`} deniedBefore={deniedBefore} value={outcome} onChange={setOutcome} />}
        {error && <p className="notice notice--error">{error}</p>}
        <button type="submit" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 4}>
          {busy ? <><Spinner size={15} label="Sending" /> Sending…</> : 'It has not arrived'}
        </button>
      </form>
    </Modal>
  );
}

/* ── Saved replies ─────────────────────────────────────────────────────── */

type ReplyKind = 'reject' | 'cancel';
const REPLY_KEY = (kind: ReplyKind) => `figmark.sell.replies.${kind}`;
const REPLY_STARTERS: Record<ReplyKind, string[]> = {
  reject: ['Sold the last one before your order came in — sorry.', 'I can no longer source this item.', 'I cannot ship to your address.'],
  cancel: ['Out of stock from my supplier.', 'Cancelled at the buyer’s request.', 'Payment was not received in time.'],
};

/** The reasons this seller has given before, newest first, then the starters. */
function savedReplies(kind: ReplyKind): string[] {
  let own: string[] = [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(REPLY_KEY(kind)) ?? '[]') as unknown;
    if (Array.isArray(raw)) own = raw.filter((entry): entry is string => typeof entry === 'string');
  } catch {
    /* A private window: the starters alone. */
  }
  return [...new Set([...own, ...REPLY_STARTERS[kind]])].slice(0, 5);
}

/** Keep a reason just given, so the next order like it is one tap. */
function rememberReply(kind: ReplyKind, reason: string): void {
  const text = reason.trim();
  if (text.length < 4 || text.length > 200) return;
  try {
    const kept = savedReplies(kind).filter((entry) => entry !== text && !REPLY_STARTERS[kind].includes(entry));
    window.localStorage.setItem(REPLY_KEY(kind), JSON.stringify([text, ...kept].slice(0, 4)));
  } catch {
    /* Nothing kept. */
  }
}

/**
 * Reasons to tap rather than retype.
 *
 * Turning an order down is usually one of the same three sentences. What was
 * said before is offered under the box; a tap fills it in, still editable.
 */
function SavedReplies({ kind, onPick }: { kind: ReplyKind; onPick: (text: string) => void }) {
  const [replies] = useState(() => savedReplies(kind));
  return (
    <span className="sayagain" role="group" aria-label="Saved replies">
      {replies.map((text) => (
        <button key={text} type="button" className="sayagain__one" onClick={() => onPick(text)}>{text}</button>
      ))}
    </span>
  );
}

/* ── Packing slip ──────────────────────────────────────────────────────── */

const slipText = (value: string) => value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!);

/**
 * One customer's parcel on a sheet of paper: who it is for and what goes in
 * the box, with a tick box per line for whoever packs it. No price, because a
 * slip travels inside a parcel that may be a gift.
 */
function printPackingSlip(shop: string, buyer: string, rows: readonly SaleRow[]): void {
  const sheet = window.open('', '_blank', 'width=640,height=800');
  if (!sheet) return;
  const lines = rows.map((row) => `<tr><td class="tick"></td><td>${slipText(row.itemName)}</td><td class="qty">× ${row.quantity}</td><td class="id">${slipText(row.id.slice(-8).toUpperCase())}</td></tr>`).join('');
  const units = rows.reduce((sum, row) => sum + row.quantity, 0);
  sheet.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Packing slip - ${slipText(buyer)}</title><style>
    body{font:14px/1.5 system-ui,sans-serif;color:#111;margin:32px}
    h1{font-size:20px;margin:0 0 2px} p{margin:0;color:#555}
    table{width:100%;border-collapse:collapse;margin-top:20px} td{padding:9px 6px;border-bottom:1px solid #ddd;vertical-align:top}
    .tick{width:18px}.tick::before{content:"";display:block;width:14px;height:14px;border:1.5px solid #111;border-radius:3px;margin-top:3px}
    .qty{white-space:nowrap;text-align:right;font-weight:600}.id{white-space:nowrap;text-align:right;color:#777;font-size:12px}
    footer{margin-top:20px;color:#555}
  </style></head><body><h1>${slipText(buyer)}</h1><p>Packing slip · ${slipText(shop)} · ${new Date().toLocaleDateString()}</p>
  <table>${lines}</table><footer>${rows.length} ${rows.length === 1 ? 'line' : 'lines'} · ${units} ${units === 1 ? 'piece' : 'pieces'}</footer></body></html>`);
  sheet.document.close();
  sheet.focus();
  sheet.print();
}

/**
 * Calling off an order already accepted or placed.
 *
 * The X button's other meaning: once the buyer has been told yes, turning the
 * order down is `Cancel`, never `Reject` again — the two statuses must stay
 * apart, and this dialog is the one that produces `Cancelled` (or, once
 * anything was paid, starts the payment reversal that ends in
 * `Cancelled + Reversed`).
 */
function CancelOrderRow({ row, onClose, onDone }: {
  row: SaleRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [restock, setRestock] = useState<boolean | null>(null);
  // A pre-order booking frees spots rather than stock: the seller says where they go.
  const [spot, setSpot] = useState<SpotChoice | 'leave' | null>(null);
  const [freed, setFreed] = useState<FreedSpots | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const paid = row.paymentStatus === 'paid' || row.paymentStatus === 'partially_paid';
  const isBooking = freed !== null && freed.spots > 0;
  const askStock = row.status !== 'shipped' && freed !== null && !isBooking;
  const spotPending = freed === null || (isBooking && spot === null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.cancelOrder(row.id, { reason: reason.trim(), message: message.trim() || undefined, restock: restock === true, spot: spotFor(spot) });
      rememberReply('cancel', reason);
      onDone();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not cancel that.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Cancel this order" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p className="muted">
          {row.itemName} — {row.buyer.name}, {formatMoney(row.totalMinor, row.currency)}.
        </p>
        <label className="field">
          <span>Why</span>
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={3}
            placeholder="Out of stock, buyer requested it…" />
          <SavedReplies kind="cancel" onPick={setReason} />
        </label>
        <label className="field">
          <span>Message to the buyer</span>
          <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={2}
            placeholder={`Your order for ${row.itemName} has been cancelled.`} />
          <span className="field__hint">Edit it, or leave it blank for the default.</span>
        </label>
        {askStock && <RestockChoice quantity={row.quantity} value={restock} onChange={setRestock} />}
        <FreedSpotChoice orderId={row.id} value={spot} onChange={setSpot} onLoaded={setFreed} />
        {error && <p className="notice notice--error">{error}</p>}
        {paid ? (
          <p className="notice notice--warn" style={{ margin: 0 }}>
            Money has already been paid. This moves the order to <strong>Payment Reversal Pending</strong>
            {' '}until the reversal is recorded on the order page.
          </p>
        ) : (
          <p className="notice notice--warn" style={{ margin: 0 }}>
            The order becomes <strong>Cancelled</strong>. This cannot be undone.
          </p>
        )}
        <button type="submit" className="btn btn--danger btn--block" disabled={busy || reason.trim().length < 4 || (askStock && restock === null) || spotPending}>
          {busy ? 'Cancelling…' : 'Cancel order'}
        </button>
      </form>
    </Modal>
  );
}

/**
 * Every order of the shop's still not in a lot: active, imported, and bound
 * for one. Only orders go into a lot - a listing never does on its own - so
 * an import with no buyer yet is not waiting on anything. The Sell-home tile
 * and the Lots tab's waiting note both open this.
 */
function Unlotted({ store, onBack }: {
  store: StoreAccess;
  onBack: () => void;
}) {
  const base = useShopBase();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<SaleRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shipping, setShipping] = useState(false);
  /** One order being put in a lot from its own card. */
  const [filing, setFiling] = useState<SaleRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    void api.sales(store.ownerId)
      .then((sales) => {
        setOrders(sales.orders.filter((row) => row.awaitingLot && stateOf(row) === 'active'));
      })
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load what is waiting for a lot.'));
  }, [store.ownerId]);
  useEffect(load, [load]);

  return (
    <div className="stack">
      <BackBar onBack={onBack}>Not in a lot yet</BackBar>
      <div>
        <p className="faint">Their buyers see no shipment tracking until they are in one.</p>
      </div>
      {error && <ErrorNotice message={error} />}
      {notice && <p className="notice notice--ok" role="status">{notice}</p>}

      {!orders ? (
        !error && <SkelCards n={2} />
      ) : (
        <>
          {orders.length > 0 && (
            <button type="button" className="btn" style={{ justifySelf: 'start' }}
              onClick={() => { setNotice(null); setShipping(true); }}>
              Ship them together
            </button>
          )}
          <section className="stack">
            <h3 className="card__title">Active orders · {orders.length}</h3>
            {orders.length === 0 ? (
              <p className="faint">Every active order is in a lot.</p>
            ) : (
              <div className="wcards">
                {orders.map((row) => (
                  <WaitingOrderCard key={row.id} row={row}
                    onFile={() => { setNotice(null); setFiling(row); }}
                    onOpen={() => navigate(`${base}?tab=payments&show=nolot`, { state: { focusOrder: row.id } })} />
                ))}
              </div>
            )}
          </section>

        </>
      )}
      {filing && (
        <FileIntoLot rows={[filing]} store={store} onClose={() => setFiling(null)}
          onDone={(said) => { setFiling(null); setNotice(said); load(); }} />
      )}
      {shipping && orders && (
        <ShipTogether store={store} orders={orders} onClose={() => setShipping(false)}
          onDone={(said) => { setShipping(false); setNotice(said); load(); }} />
      )}
    </div>
  );
}

/** Days since an order was placed, whole. */
function daysSince(at: string): number {
  return Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000));
}

/**
 * An order sold and waiting for a lot, as a card: what was bought, by whom,
 * whether the money is in, and how long it has waited - with the one job it
 * needs, putting it in a lot, as the main button. A week without a lot turns
 * its edge amber, since the buyer has been without tracking that long.
 */
function WaitingOrderCard({ row, onFile, onOpen }: {
  row: SaleRow;
  onFile: () => void;
  onOpen: () => void;
}) {
  const days = daysSince(row.createdAt);
  const late = days >= 7;
  const due = row.outstandingMinor > 0;
  return (
    <article className={`wcard${late ? ' wcard--late' : ''}`}>
      <div className="wcard__top">
        <Thumb seed={row.listingId} label={row.itemName} photo={row.photoUrl ? { url: row.photoUrl } : null}
          className="thumb wcard__thumb" />
        <div className="wcard__body">
          <span className="wcard__title">{row.itemName}</span>
          <span className="wcard__tags">
            <ConditionTag condition={row.condition} />
            {row.quantity > 1 && <span className="badge">× {row.quantity}</span>}
            {row.privateDeal && <span className="badge badge--accent">Private deal</span>}
          </span>
          <span className="wcard__buyer">
            <Avatar name={row.buyer.name} size={20} />
            <span className="wcard__who">{row.buyer.name}{row.buyer.handle ? <span className="faint"> · @{row.buyer.handle}</span> : null}</span>
          </span>
        </div>
      </div>
      <div className="wcard__facts">
        <span className="wcard__fact">
          <span className="wcard__label">Total</span>
          <b>{formatMoney(row.totalMinor, row.currency)}</b>
        </span>
        <span className="wcard__fact">
          <span className="wcard__label">Payment</span>
          {due
            ? <span className="badge badge--warn">{formatMoney(row.outstandingMinor, row.currency)} due</span>
            : <span className="badge badge--ok">Paid</span>}
        </span>
        <span className="wcard__fact">
          <span className="wcard__label">Waiting</span>
          <span className={late ? 'wcard__late' : ''}>{days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`}</span>
        </span>
      </div>
      <div className="wcard__actions">
        <button type="button" className="btn btn--sm" onClick={onFile}>📦 Add to a lot</button>
        <button type="button" className="btn btn--sm btn--quiet" onClick={onOpen}>Open order</button>
      </div>
    </article>
  );
}

/**
 * One lot for many orders at once: an open lot or a new one, and whichever of
 * the active orders not in a lot go into it. Everything
 * starts ticked - shipping them together is the point - and the seller
 * unticks what belongs to another run.
 */
function ShipTogether({ store, orders, onClose, onDone }: {
  store: StoreAccess;
  orders: SaleRow[];
  onClose: () => void;
  /** Handed what to tell the seller, once the lot has them. */
  onDone: (said: string) => void;
}) {
  const [lots, setLots] = useState<LotSummary[] | null>(null);
  /** The open lot picked to fill. */
  const [lotId, setLotId] = useState('');
  const [orderIds, setOrderIds] = useState<Set<string>>(() => new Set(orders.map((row) => row.id)));
  /** Picked items held while the new lot's details are filled in. */
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.myLots(store.isOwner ? undefined : store.ownerId)
      .then((result) => {
        const open = result.lots.filter((entry) => !lotIsDone(entry.lot));
        setLots(open);
        setLotId(open.length === 1 ? open[0]!.lot.id : '');
      })
      .catch(() => setLots([]));
  }, [store.ownerId, store.isOwner]);

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  const count = orderIds.size;
  const picked = lots?.find((entry) => entry.lot.id === lotId)?.lot ?? null;
  /* Nothing goes into a closed lot: it is said here, with the way to reopen it. */
  const pickedClosed = picked?.status === 'filled';
  const reopened = (lot: Lot) => setLots((current) => current && current.map((entry) => (
    entry.lot.id === lot.id ? { ...entry, lot } : entry)));

  async function fill(lot: Lot) {
    setBusy(true);
    setError(null);
    try {
      // One request for every order - not one per item.
      const added = orderIds.size > 0 ? (await api.addItemsToLot(lot.id, [...orderIds])).added : 0;
      const parts = [added > 0 ? (added === 1 ? '1 order' : `${added} orders`) : null].filter(Boolean);
      const left = orderIds.size - added;
      onDone(`${parts.length > 0 ? parts.join(' and ') : 'Nothing'} filed into ${lotLabel(lot)}.${
        left > 0 ? ` ${left === 1 ? '1 order' : `${left} orders`} could not go in and ${left === 1 ? 'is' : 'are'} still waiting.` : ''}`);
    } catch (err) {
      setCreating(false);
      setError(err instanceof ApiRequestError ? err.message : 'That did not work.');
      setBusy(false);
    }
  }

  if (creating) {
    return (
      <Modal title="New lot" onClose={onClose}>
        {busy ? <p className="muted">Filing {count === 1 ? '1 item' : `${count} items`}…</p> : (
          <Later><NewLotForm bare onCancel={() => setCreating(false)} onDone={(lot) => void fill(lot)} /></Later>
        )}
      </Modal>
    );
  }

  const group = <T,>(title: string, items: T[], idOf: (item: T) => string, set: Set<string>,
    setSet: (next: Set<string>) => void, render: (item: T) => ReactNode) => (
    <fieldset className="pickset">
      <legend className="row" style={{ justifyContent: 'space-between', width: '100%', gap: 8 }}>
        <span>{title} · {set.size}/{items.length}</span>
        {items.length > 0 && (
          <button type="button" className="btn btn--sm btn--quiet"
            onClick={() => setSet(set.size === items.length ? new Set() : new Set(items.map(idOf)))}>
            {set.size === items.length ? 'Clear' : 'Select all'}
          </button>
        )}
      </legend>
      {items.length === 0 ? (
        <p className="faint" style={{ margin: 0 }}>None waiting.</p>
      ) : items.map((item) => (
        <label key={idOf(item)} className={`pick${set.has(idOf(item)) ? ' is-on' : ''}`}>
          <input type="checkbox" checked={set.has(idOf(item))} onChange={() => setSet(toggle(set, idOf(item)))} />
          <span className="pick__body">{render(item)}</span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <Modal title="Ship them together" onClose={onClose}>
      <div className="stack">
        {lots?.length !== 0 && <fieldset className="pickset">
          <legend>Choose a lot</legend>
          {lots === null ? (
            <SkelRows n={2} />
          ) : (
            <>
              {lots.map(({ lot }) => (
                <label key={lot.id} className={`pick${lotId === lot.id ? ' is-on' : ''}`}>
                  <input type="radio" name="ship-lot" checked={lotId === lot.id} onChange={() => setLotId(lot.id)} />
                  <LotPickBody lot={lot} />
                </label>
              ))}
            </>
          )}
        </fieldset>}

        {picked && pickedClosed && (
          <ClosedLotNotice lotId={picked.id} moved={lotHasMoved(picked)} onReopened={reopened} />
        )}

        <NewLotButton disabled={busy || count === 0} onClick={() => setCreating(true)}
          note={count === 0 ? 'Tick something below to ship first' : 'Set it up next; what you tick below goes in once it is saved'} />

        {group('Active orders', orders, (row) => row.id, orderIds, setOrderIds, (row) => (
          <>
            <span className="pick__name">{row.itemName}{row.quantity > 1 ? ` × ${row.quantity}` : ''}</span>
            <span className="faint" style={{ fontSize: 'var(--t-xs)' }}>
              {row.buyer.name} · {formatMoney(row.totalMinor, row.currency)} · {timeAgo(row.createdAt)}
            </span>
          </>
        ))}

        {error && <ErrorNotice message={error} />}
        {(lots === null || lots.length > 0) && (
          <button type="button" className="btn btn--block" disabled={busy || !picked || count === 0 || pickedClosed}
            onClick={() => picked && void fill(picked)}>
            {busy ? 'Filing…'
              : !picked ? 'Pick a lot first'
                : pickedClosed ? 'Lot is closed'
                : count === 0 ? 'Tick something to ship'
                  : `Put ${count === 1 ? '1 item' : `${count} items`} in ${lotLabel(picked)}`}
          </button>
        )}
      </div>
    </Modal>
  );
}

/**
 * Consignments: opening them, filling them, and watching them move.
 *
 * These were two screens - "Manage lots" out on its own page, and a tracking
 * board in here - asking the database for the same rows twice and disagreeing
 * about what a lot card looks like. A lot is one object with one lifecycle;
 * splitting "administer it" from "watch it" put a trip out of the tab between a
 * seller and the thing they were already looking at.
 */
function Lots({ store, spotlightNew = false }: { store: StoreAccess; spotlightNew?: boolean }) {
  const base = useShopBase();
  const [data, setData] = useState<LotsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  /*
   * Which lot is open lives in the URL, like the tab does, so a lot is a place
   * that can be linked to. An order's timeline sends its seller straight here
   * to move the lot on, and "go to Track, find the lot, open it" is not a
   * thing anybody should be told to do from a screen that knows which lot.
   */
  const [params, setParams] = useSearchParams();
  const openId = params.get('lot');
  /** An order sent here from Orders to be filed into the lot about to be opened. */
  const fileOrder = params.get('file');
  /* Back from writing a route for a new lot: the form opens again, as it was left. */
  const location = useLocation();
  const [creating, setCreating] = useState(() => Boolean(fileOrder) || lotDraftWaitingAt(`${location.pathname}${location.search}`));
  const [notice, setNotice] = useState<string | null>(null);

  /* The lot is open; put the order that asked for it inside, and take the
     seller back to that order on the Orders screen. */
  async function created(lot: Lot) {
    setCreating(false);
    if (!fileOrder) {
      void load();
      return;
    }
    /* A whole pre-order can come along: its orders, comma-separated. */
    const ids = fileOrder.split(',').filter(Boolean);
    try {
      for (const id of ids) await api.assignOrderToLot(id, { lotId: lot.id });
      navigate(`${base}?tab=payments`, { replace: true, state: { focusOrder: ids[0] } });
    } catch (err) {
      dropFileOrder();
      // Read first: a reload clears the error, and this one has to stay up.
      await load();
      setError(err instanceof ApiRequestError
        ? `The lot is open, but the order was not filed into it: ${err.message}`
        : 'The lot is open, but the order was not filed into it.');
    }
  }
  const dropFileOrder = () =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.delete('file');
      return copy;
    }, { replace: true });
  const setOpenId = (next: string | null) =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      if (next) copy.set('lot', next);
      else copy.delete('lot');
      copy.delete('view');
      copy.delete('focus');
      return copy;
    }, { replace: true });

  /** Delivered is done; everything else is still being worked. */
  const [statusFilter, setStatusFilter] = useState<'active' | 'completed'>('active');

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await api.myLots(store.isOwner ? undefined : store.ownerId));
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not load your lots.');
    }
  }, [store.ownerId, store.isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  /* Everything not in a lot yet - active orders and active import listings -
     on one page, opened from the Sell-home tile and the waiting note. */
  const openUnlotted = () =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.set('view', 'unlotted');
      return copy;
    }, { replace: true });
  const closeUnlotted = () =>
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.delete('view');
      return copy;
    }, { replace: true });

  if (!openId && params.get('view') === 'unlotted') {
    return (
      <Unlotted store={store} onBack={() => { closeUnlotted(); void load(); }} />
    );
  }

  if (openId) {
    return (
      <>
      {notice && <p className="notice notice--ok" role="status">{notice}</p>}
      <Later>
        <LotDetail lotId={openId} onBack={() => { setNotice(null); setOpenId(null); void load(); }}
          customers={({ onChanged, onTracking, onCrew }) => (
            <Orders store={store} lotId={openId} onChanged={onChanged} onTracking={onTracking} onCrew={onCrew} />
          )} />
      </Later>
      </>
    );
  }

  if (error && !data) return <ErrorNotice message={error} />;
  if (!data) {
    // The lot list as it will be: New lot, the two shelves, the lot cards.
    return (
      <div className="stack">
        <SkelBlock w={120} h={40} r={12} />
        <SkelBlock h={46} r={14} />
        <SkelCards n={2} h={150} chips={3} />
      </div>
    );
  }

  /* Closed or fully delivered, and no buyer still to say their parcel arrived.
     A lot the seller marked delivered stays Active until every buyer in it
     confirmed (or their window to say so closed). */
  const lotCompleted = (entry: LotSummary) => lotIsDone(entry.lot) && !(entry.awaitingBuyers && entry.awaitingBuyers > 0);
  const filtered = data.lots.filter((entry) =>
    statusFilter === 'completed' ? lotCompleted(entry) : !lotCompleted(entry));

  return (
    <div className="stack">
      {error && <ErrorNotice message={error} />}
      {creating ? (
        <Later>
          <NewLotForm
            onDone={(lot) => void created(lot)}
            onCancel={() => { setCreating(false); dropFileOrder(); }}
          />
        </Later>
      ) : (
        // Routes now live on their own Sell-home card, not beside this button.
        <span className="spotlight-row" style={{ justifySelf: 'start' }}>
          <NewLotButton fit onClick={() => setCreating(true)} note="Orders that ship together, tracked as one" />
          {spotlightNew && (
            <span className="spotlight-badge" aria-hidden="true">
              <Icon name="left" size={18} />
            </span>
          )}
        </span>
      )}

      {/* Orders sold, bound for a lot, and in none - the ones actually
          waiting on the seller. One tap takes them to that list. */}
      {data.awaitingOrders > 0 && (
        <div className="note-row">
          <div style={{ minWidth: 0 }}>
            <span className="card__title">
              {data.awaitingOrders === 1 ? '1 order is' : `${data.awaitingOrders} orders are`} waiting for a lot
            </span>
            <span className="faint">Their buyers see no shipment tracking until they are in one.</span>
          </div>
          <button type="button" className="btn btn--sm" onClick={openUnlotted}>
            See what is not in a lot
          </button>
        </div>
      )}

      {data.lots.length === 0 ? (
        <EmptyState icon="◲" title="No lots yet">
          A lot is one consignment. Open one for your next run, then file the items travelling in
          it — buyers never see the lot, only the tracking it produces.
        </EmptyState>
      ) : (
        <>
          <SegPill label="Lot status" value={statusFilter} onChange={setStatusFilter}
            options={(['active', 'completed'] as const).map((entry) => ({
              id: entry, label: entry === 'active' ? 'Active' : 'Completed',
              count: data.lots.filter((summary) => (lotCompleted(summary) ? 'completed' : 'active') === entry).length,
            }))} />

          {filtered.length === 0 ? (
            <p className="muted">No {statusFilter} lots.</p>
          ) : (
            <div className="lot-grid">
              {filtered.map((summary) => (
                <LotCard key={summary.lot.id} summary={summary} onOpen={() => setOpenId(summary.lot.id)} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * A lid colour per lot, stable across reloads and filtering.
 *
 * Hashed off the id rather than the list position, so a lot does not change
 * colour when another one above it leaves the filtered view.
 */
const CARTON_HUES = ['violet', 'coral', 'aqua', 'blue', 'pink', 'lime'] as const;
function hueOf(id: string): (typeof CARTON_HUES)[number] {
  let sum = 0;
  for (let i = 0; i < id.length; i++) sum += id.charCodeAt(i);
  return CARTON_HUES[sum % CARTON_HUES.length]!;
}

/** A country as a card says it: its flag, or a question mark for one not set. */
function flagOf(country: string | null | undefined): string {
  return country ? countryFlag(country) : '?';
}

/** How long the lid takes to swing open before the lot itself is shown. */
const LID_OPEN_MS = 460;

/**
 * One consignment, drawn as the box it is: a coloured lid with a strip of
 * tape over a carton that says what is inside. Small enough for two on a
 * phone's row; the whole box opens the lot, lid first.
 */
function LotCard({ summary, onOpen }: {
  summary: LotSummary;
  onOpen: () => void;
}) {
  const { lot, tally } = summary;
  const hue = hueOf(lot.id);
  const phase = lotPhase(lot);
  const number = lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt);
  /* How far the items have got: the furthest step any of them has passed, so a
     lot dispatched at the destination says so rather than "0/2 packed". Before
     anything is ticked it reads as packing, which is the first job. */
  const reached = furthestStep(tally);
  const stepTotal = reached?.total ?? summary.orderCount;
  const stepDone = reached?.done ?? 0;
  const share = stepTotal > 0 ? stepDone / stepTotal : 0;
  const stepWord = CHECKPOINT_CARD_WORDS[reached?.checkpoint ?? 'packed'];
  const stepLine = reached && stepDone === stepTotal
    ? `All ${stepWord}`
    : `${stepDone}/${stepTotal} ${stepWord}`;
  const [opening, setOpening] = useState(false);

  function open() {
    if (opening) return;
    const still = typeof window !== 'undefined'
      && reducedMotion();
    if (still) { onOpen(); return; }
    setOpening(true);
    window.setTimeout(onOpen, LID_OPEN_MS);
  }

  return (
    <article role="button" tabIndex={0} aria-label={`Open ${lotTagOf(lot.name)}`}
      className={`lotbox lotbox--${hue}${opening ? ' is-opening' : ''}`}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); }
      }}>
      <span className="lotbox__glow" aria-hidden="true" />
      <span className="lotbox__lid" aria-hidden="true">
        <span className="lotbox__tape" />
      </span>
      <div className="lotbox__body">
        <span className="lotbox__name">{lotTagOf(lot.name)}</span>
        {/* The lot's code is for the crew's labels; the card says only the
            lane, with where the lot stands on the right of the same row. */}
        <span className="lotbox__meta" title={`LOT ${number}`}>
          {(lot.originCountry || lot.destinationCountry) && (
            <span className="lotbox__lane">
              {flagOf(lot.originCountry)} → {flagOf(lot.destinationCountry)}
            </span>
          )}
          <LotPhaseBadge phase={phase} />
        </span>
        {/* What is in it, as three small blocks. */}
        <span className="lotbox__stats">
          <span className="lotbox__stat"><b>{summary.orderCount}</b>{summary.orderCount === 1 ? 'order' : 'orders'}</span>
          <span className="lotbox__stat"><b>{summary.unitCount}</b>{summary.unitCount === 1 ? 'item' : 'items'}</span>
          <span className="lotbox__stat"><b>{tally.customers}</b>{tally.customers === 1 ? 'buyer' : 'buyers'}</span>
        </span>
        {summary.valueMinor > 0 && <b className="lotbox__value">{formatMoney(summary.valueMinor)}</b>}
        {summary.orderCount > 0 && (
          <>
            <span className="lotbox__bar" aria-hidden="true">
              <span style={{ width: `${share * 100}%` }} />
            </span>
            <span className="lotbox__packed">{stepLine}</span>
          </>
        )}
        {lotIsDone(lot) && (summary.awaitingBuyers ?? 0) > 0 && (
          <span className="lotbox__waiting">
            📬 Waiting on {summary.awaitingBuyers} {summary.awaitingBuyers === 1 ? 'buyer' : 'buyers'} to confirm
            {(summary.awaitingOrders ?? 0) > 1 ? ` ${summary.awaitingOrders} orders arrived` : ' it arrived'}
          </span>
        )}
      </div>
    </article>
  );
}

/* ── Analytics ──────────────────────────────────────────────────────────── */

/** The numbers worth checking, and nothing that cannot be acted on. */
/**
 * The shop's money: what is held and released, what is in flight, and the
 * orders report with its export.
 *
 * The all-time revenue, thirty-day bars and best sellers that used to lead
 * this screen are gone: they were a second, older copy of the figures above
 * the tab and of Overview, read from an endpoint that only ever answered for
 * the caller's own shop - so somebody helping run a shop saw their own
 * numbers under its name.
 */
function MoneySection({ store }: { store: StoreAccess }) {
  const shop = store.isOwner ? undefined : store.ownerId;
  const [pro, setPro] = useState<InsightsResponse | null>(null);
  const [proError, setProError] = useState<string | null>(null);

  useEffect(() => {
    setPro(null);
    setProError(null);
    void api
      .insights(shop)
      .then(setPro)
      .catch((err: unknown) =>
        setProError(err instanceof ApiRequestError ? err.message : 'Could not load what is in flight.'));
  }, [shop]);

  return (
    <div className="stack">
      {store.permissions.includes('admin') && <PayoutsPanel storeId={shop} />}
      {proError && <p className="faint">{proError}</p>}
      {pro && <RunningShop data={pro} />}
      <Later><SalesPanel shop={shop} /></Later>
    </div>
  );
}

/* ── Running the shop ───────────────────────────────────────────────────── */

/** A customer's name, linking to their page when they have one. */
function Person({ who }: { who: PartyRef }) {
  return who.handle ? (
    <Link to={`/${who.handle}`} className="ins__who">{who.name}</Link>
  ) : (
    <span className="ins__who">{who.name}</span>
  );
}

/**
 * What is moving and who owes what - the day-to-day figures every shop needs,
 * so they stay free. The why and the who-to-chase live in Insights (Pro).
 */
function RunningShop({ data }: { data: InsightsResponse }) {
  const { headline, pending, toCollect } = data;
  const owed = toCollect.reduce((sum, row) => sum + row.outstandingMinor, 0);
  return (
    <>
      <div className="stats">
        <Stat
          label="In flight"
          value={String(headline.ordersInFlight)}
          note={`${headline.customers} customer${headline.customers === 1 ? '' : 's'} in all`}
        />
        <Stat
          label="Awaiting payment"
          value={formatMoney(headline.unpaidMinor)}
          note={
            headline.oldestWaitingDays > 0
              ? `oldest landed ${headline.oldestWaitingDays} days ago`
              : 'nothing landed and unpaid'
          }
        />
        <Stat label="To collect" value={formatMoney(owed)} note="on orders you accepted" />
      </div>

      {toCollect.length > 0 && (
        <div className="card card--pad stack">
          <div>
            <h2>To collect</h2>
            <span className="field__hint">Balances on orders you have accepted, by buyer. Largest first.</span>
          </div>
          {toCollect.map((row) => (
            <div key={row.who.handle ?? row.who.name} className="ins__row">
              <span style={{ minWidth: 0 }}>
                <Person who={row.who} />
                <span className="faint"> · {row.orders} order{row.orders === 1 ? '' : 's'}</span>
              </span>
              <span className="badge badge--warn">{formatMoney(row.outstandingMinor, row.currency)}</span>
            </div>
          ))}
        </div>
      )}

      {pending.length > 0 && (
        <div className="card card--pad stack">
          <div>
            <h2>Landed and not paid for</h2>
            <span className="field__hint">In India, waiting on money. Most owed first.</span>
          </div>
          {pending.map((row) => (
            <div key={row.buyerId} className="ins__row">
              <span style={{ minWidth: 0 }}>
                <Person who={row.who} />
                <span className="faint">
                  {' '}· {row.orders} order{row.orders === 1 ? '' : 's'} ·{' '}
                  {row.waitingDays === 0
                    ? 'landed today'
                    : `waiting ${row.waitingDays} day${row.waitingDays === 1 ? '' : 's'}`}
                </span>
              </span>
              <span className="badge badge--warn">{formatMoney(row.totalMinor)}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/* ── People ─────────────────────────────────────────────────────────────── */

/**
 * Who else runs this shop, and what they may do.
 *
 * Separate rights rather than one "manager" switch, because the jobs are
 * different: whoever lists the items is often not whoever should see the
 * revenue, and neither of them should be handing out access.
 */
function People({ store, onChanged }: { store: StoreAccess; onChanged: () => void | Promise<void> }) {
  const [managers, setManagers] = useState<StoreManager[] | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [granted, setGranted] = useState<StorePermission[]>(['listings']);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    void api
      .storefront()
      .then((result) => setManagers(result.storefront?.managers ?? []))
      .catch((err: unknown) =>
        setError(err instanceof ApiRequestError ? err.message : 'Could not load the people here.'),
      );
  }, [store.ownerId]);

  /** Whether it worked, so the caller only clears what was typed when it did. */
  async function run(fn: () => Promise<{ managers: StoreManager[] }>, message: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setFlash(null);
    try {
      setManagers((await fn()).managers);
      setFlash(message);
      await onChanged();
      return true;
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'That did not work.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  const toggle = (permission: StorePermission) =>
    setGranted((current) =>
      current.includes(permission)
        ? current.filter((entry) => entry !== permission)
        : [...current, permission],
    );

  const count = (managers?.length ?? 0) + 1;

  return (
    <div className="crewset">
      <section className="sfsec">
        <header className="sfsec__head crewset__head">
          <h3 className="sfsec__title">Team</h3>
          <p className="sfsec__note">{managers ? `${count} ${count === 1 ? 'person' : 'people'}` : <SkelInline w={64} />}</p>
        </header>
        <ul className="crewset__list">
          <li className="crewset__row">
            <Avatar name={store.name} size={40} />
            <div className="crewset__who">
              <span className="crewset__name">{store.isOwner ? 'You' : 'The owner'}</span>
              <span className="crewset__rights"><span className="crewset__chip crewset__chip--owner">Owner</span> Everything, and cannot be removed.</span>
            </div>
          </li>
          {(managers ?? []).map((manager) => (
            <li key={manager.userId} className="crewset__row">
              <Avatar name={manager.displayName} size={40} />
              <div className="crewset__who">
                <span className="crewset__name">{manager.displayName}</span>
                <span className="crewset__rights">
                  {manager.permissions.map((p) => <span key={p} className="crewset__chip">{STORE_PERMISSION_LABELS[p]}</span>)}
                </span>
              </div>
              <button type="button" className="crewset__remove" disabled={busy}
                aria-label={`Remove ${manager.displayName}`}
                onClick={async () => {
                  if (!await confirmSentence(`Remove ${manager.displayName} from this shop? They lose every right here at once.`)) return;
                  void run(
                    () => api.updateManager({ storeId: store.ownerId, identifier: manager.userId, remove: true }),
                    `${manager.displayName} removed.`,
                  );
                }}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        {managers?.length === 0 && (
          <p className="crewset__empty">Nobody else yet. A shop runs fine with one person.</p>
        )}
      </section>

      <section className="sfsec">
        <header className="sfsec__head">
          <h3 className="sfsec__title">Add someone</h3>
          <p className="sfsec__note">Type @ and their username. They need a Figmark account already.</p>
        </header>
        <form className="sfsec__body" onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (busy || !identifier.trim() || granted.length === 0) return;
          void run(
            () => api.updateManager({ storeId: store.ownerId, identifier: identifier.trim(), permissions: granted }),
            'Added to the shop.',
          ).then((ok) => { if (ok) setIdentifier(''); });
        }}>
          <PersonPicker value={identifier} onChange={setIdentifier} />

          <div className="field" role="group" aria-labelledby="crewset-rights">
            <span id="crewset-rights">What they may do</span>
            <div className="crewset__picks">
              {STORE_PERMISSIONS.map((permission) => {
                const on = granted.includes(permission);
                return (
                  <button key={permission} type="button" aria-pressed={on}
                    className={`crewset__pick${on ? ' is-on' : ''}`} onClick={() => toggle(permission)}>
                    <span className="crewset__tick" aria-hidden="true">{on && <Icon name="check" size={12} />}</span>
                    {STORE_PERMISSION_LABELS[permission]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="crewset__foot">
            <span className="crewset__msg" role="status">
              {flash && <><Icon name="check" size={14} /> {flash}</>}
            </span>
            <button type="submit" className="btn" disabled={busy || !identifier.trim() || granted.length === 0}>
              {busy ? 'Saving…' : 'Add to shop'}
            </button>
          </div>
          {error && <ErrorNotice message={error} />}
        </form>
      </section>
    </div>
  );
}

/**
 * Who to add, found by @username as it is typed. People only: a shop's handle
 * is not somebody who can be handed rights. An email or phone still works.
 */
function PersonPicker({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const [matches, setMatches] = useState<{ id: string; name: string; handle: string }[]>([]);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const query = /^@([a-z0-9][a-z0-9_.]{0,29})$/i.exec(value.trim())?.[1] ?? null;

  useEffect(() => {
    if (!query) { setMatches([]); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      api.socialSearch(query).then((found) => {
        if (!live) return;
        const word = query.toLowerCase();
        setMatches(found.people
          .filter((row): row is typeof row & { handle: string } => Boolean(row.handle))
          .map((row) => ({ id: row.id, name: row.name, handle: row.handle }))
          .sort((a, b) => Number(!a.handle.toLowerCase().startsWith(word)) - Number(!b.handle.toLowerCase().startsWith(word)))
          .slice(0, 6));
        setAt(0);
      }).catch(() => live && setMatches([]));
    }, 160);
    return () => { live = false; window.clearTimeout(timer); };
  }, [query]);

  // Picked already: nothing left to suggest.
  const exact = matches.length === 1 && `@${matches[0]!.handle}`.toLowerCase() === value.trim().toLowerCase();
  const shown = open && query !== null && matches.length > 0 && !exact;
  const pick = (handle: string) => { onChange(`@${handle}`); setOpen(false); };

  return (
    <div className="field crewpick">
      <label htmlFor="crewpick-input">Who</label>
      <input id="crewpick-input" value={value} placeholder="@username"
        autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off"
        role="combobox" aria-expanded={shown} aria-controls="crewpick-list" aria-autocomplete="list"
        onFocus={() => setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (!shown) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % matches.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + matches.length) % matches.length); }
          else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[at]!.handle); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {shown && (
        <ul id="crewpick-list" className="crewpick__list" role="listbox">
          {matches.map((match, index) => (
            <li key={match.id} role="option" aria-selected={index === at}
              className={`crewpick__row${index === at ? ' is-on' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); pick(match.handle); }}>
              <Avatar name={match.name} size={30} />
              <span className="crewpick__who">
                <b>{match.name}</b>
                <span>@{match.handle}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <span className="field__hint">Or the email or phone they signed up with.</span>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <div className="stat__label">{label}</div>
      <div className="stat__value">{value}</div>
      {note && <div className="stat__note">{note}</div>}
    </div>
  );
}

/**
 * A full-width row of tabs sharing one track. `ext` is the row under it -
 * narrower, lighter and joined on, so it reads as the first row opened up.
 */
function SegTabs<T extends string>({ label, value, onChange, tabs, ext = false }: {
  label: string;
  value: T;
  onChange: (next: T) => void;
  tabs: { id: T; label: ReactNode; count?: number; hot?: boolean }[];
  ext?: boolean;
}) {
  return (
    <div className={`segtabs${ext ? ' segtabs--ext' : ''}`} role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" aria-selected={value === tab.id}
          className={`segtab${value === tab.id ? ' is-on' : ''}${tab.hot ? ' segtab--hot' : ''}`}
          onClick={() => onChange(tab.id)}>
          <span className="segtab__label">{tab.label}</span>
          {tab.count !== undefined && <span className="segtab__n">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}
