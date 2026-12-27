import { FEED_PAGE, api, warmReads } from './api';
import { viewSourceFor } from './cameFrom';
import { remembered as rememberedVoice } from './components/SocialVoice';
import { hasVisit } from './discoverVisit';
import { AFFILIATE_PARAM } from '@shared/affiliate';

/**
 * Each screen's code, as the function that fetches it.
 *
 * main.tsx makes its lazy routes from these, and the two warm-ups below call
 * the same functions earlier. A module is fetched once whoever asks first, so
 * a route that renders after a warm-up finds its code already here.
 */
export const loaders = {
  feed: () => import('./pages/FeedPage'),
  discover: () => import('./pages/DiscoverPage'),
  legal: () => import('./pages/LegalPage'),
  track: () => import('./pages/TrackPage'),
  listing: () => import('./pages/ListingPage'),
  sell: () => import('./pages/SellPage'),
  // The Sell tab for somebody signed out, and Learn's tour of selling.
  sellBenefits: () => import('./pages/SellBenefits'),
  shop: () => import('./pages/ShopPage'),
  // The shop console's own lazy parts (ShopPage.tsx imports the same modules).
  shopCoach: () => import('./components/ShopCoach'),
  shopData: () => import('./pages/ShopData'),
  lotBoard: () => import('./pages/LotBoardPage'),
  routes: () => import('./pages/RoutesPage'),
  routeStudio: () => import('./pages/RouteStudioPage'),
  services: () => import('./pages/ServicesPage'),
  storeApply: () => import('./pages/StoreApplyPage'),
  open: () => import('./pages/OpenPage'),
  storeConsole: () => import('./pages/StoreConsolePage'),
  store: () => import('./pages/StorePage'),
  serviceDetail: () => import('./pages/ServiceDetailPage'),
  serviceRequest: () => import('./pages/ServiceRequestPage'),
  crewLot: () => import('./pages/CrewLotPage'),
  social: () => import('./pages/SocialPage'),
  forumRoom: () => import('./components/ForumRoom'),
  messages: () => import('./pages/MessagesPage'),
  order: () => import('./pages/OrderPage'),
  dispute: () => import('./pages/DisputePage'),
  communityService: () => import('./pages/CommunityServicePage'),
  profile: () => import('./pages/ProfilePage'),
  verify: () => import('./pages/VerifyPage'),
  // TEMPORARY: the Aadhaar test page.
  aadhaarTest: () => import('./pages/AadhaarTestPage'),
  purchases: () => import('./pages/PurchasesPage'),
  buyerLot: () => import('./pages/BuyerLotPage'),
  refunds: () => import('./pages/MyRefundsPage'),
  disputes: () => import('./pages/MyDisputesPage'),
  quests: () => import('./pages/QuestsPage'),
  learn: () => import('./pages/LearnPage'),
  buyTour: () => import('./pages/BuyTour'),
  socialTour: () => import('./pages/SocialTour'),
  tag: () => import('./pages/TagPage'),
  dna: () => import('./pages/DnaPage'),
  photoDna: () => import('./pages/PhotoDnaPage'),
  profileByHandle: () => import('./pages/ProfileByHandlePage'),
  shortLink: () => import('./pages/ShortLinkPage'),
  invite: () => import('./pages/InvitePage'),
  powerSale: () => import('./components/PowerSale'),
  billing: () => import('./pages/BillingPages'),
  shipping: () => import('./pages/ShippingPage'),
  notFound: () => import('./pages/NotFoundPage'),
  welcome: () => import('./pages/WelcomePage'),
} as const;

type LoaderName = keyof typeof loaders;

/** Which screen an address opens, as far as its first segment says. Most specific first. */
const BY_PATH: [(path: string) => boolean, LoaderName][] = [
  [(path) => path === '/', 'feed'],
  [(path) => path.startsWith('/welcome'), 'welcome'],
  [(path) => path.startsWith('/listing/'), 'listing'],
  [(path) => path.startsWith('/discover'), 'discover'],
  [(path) => path.startsWith('/dna/'), 'dna'],
  [(path) => path.startsWith('/social/f/'), 'forumRoom'],
  [(path) => path.startsWith('/social'), 'social'],
  [(path) => path.startsWith('/messages/'), 'messages'],
  [(path) => path === '/shop/power-sale', 'powerSale'],
  [(path) => path.startsWith('/shop'), 'shop'],
  [(path) => path.startsWith('/sell'), 'sell'],
  [(path) => path.startsWith('/lot/'), 'lotBoard'],
  [(path) => path.startsWith('/routes/studio'), 'routeStudio'],
  [(path) => path.startsWith('/order/'), 'order'],
  [(path) => path.startsWith('/dispute/'), 'dispute'],
  [(path) => path.startsWith('/disputes'), 'disputes'],
  [(path) => path.startsWith('/services/apply'), 'storeApply'],
  [(path) => path.startsWith('/services/store'), 'storeConsole'],
  [(path) => path.startsWith('/services/crew'), 'crewLot'],
  [(path) => path.startsWith('/services/requests/'), 'serviceRequest'],
  [(path) => path.startsWith('/services/quotes/'), 'serviceDetail'],
  [(path) => path === '/open', 'open'],
  [(path) => /^\/services\/(forwarder|artist)\/[^/]+\/(route|service)\//.test(path), 'serviceDetail'],
  [(path) => /^\/services\/(forwarder|artist)\/[^/]+$/.test(path), 'store'],
  [(path) => path.startsWith('/services') || path.startsWith('/forwarders'), 'services'],
  [(path) => path.startsWith('/community-service'), 'communityService'],
  [(path) => path === '/pro' || path === '/fees', 'billing'],
  [(path) => path === '/shipping', 'shipping'],
  [(path) => path === '/me', 'profile'],
  [(path) => path.startsWith('/verify'), 'verify'],
  [(path) => path.startsWith('/purchases/lot/'), 'buyerLot'],
  [(path) => path.startsWith('/purchases') || path.startsWith('/cart'), 'purchases'],
  [(path) => path.startsWith('/wallet') || path.startsWith('/refunds') || path.startsWith('/buyer-settings'), 'refunds'],
  [(path) => path.startsWith('/quests'), 'quests'],
  [(path) => path === '/learn/selling', 'sellBenefits'],
  [(path) => path === '/learn/buying', 'buyTour'],
  [(path) => path === '/learn/discover-social', 'socialTour'],
  [(path) => path.startsWith('/learn'), 'learn'],
  [(path) => path.startsWith('/legal'), 'legal'],
  [(path) => path.startsWith('/tags/'), 'tag'],
  [(path) => path.startsWith('/r/'), 'shortLink'],
  [(path) => path.startsWith('/i/') || path.startsWith('/s/'), 'invite'],
];

type Loader = () => Promise<unknown>;

/** Screens whose code is already here, by the loader that fetched it. */
const here = new Map<Loader, unknown>();

function fetchScreen(load: Loader): Promise<unknown> {
  return load().then((module) => { here.set(load, module); return module; });
}

/**
 * A screen for React.lazy. One already fetched is handed over on the spot
 * rather than a promise later: a promise, even a settled one, makes React show
 * the skeleton and then keep it up for up to half a second.
 */
export function screenCode<M>(load: () => Promise<M>): PromiseLike<M> {
  const module = here.get(load) as M | undefined;
  if (module === undefined) return fetchScreen(load) as Promise<M>;
  return { then: (done: (value: M) => unknown) => { done(module); } } as unknown as PromiseLike<M>;
}

/**
 * Start fetching the screen an address opens, now.
 *
 * Called before the app has even asked who is signed in: the screen's code
 * used to be asked for only once that answer was back and the route drew,
 * one round trip after another. Now both travel together.
 */
export function warmPage(path: string, search = ''): Promise<unknown> {
  const found = BY_PATH.find(([matches]) => matches(path));
  if (!found) return Promise.resolve();
  const code = fetchScreen(loaders[found[1]] as Loader).catch(() => undefined);
  // The shop's reads too, while its code is on its way - only for the plain
  // catalogue, the one the Shop tab opens; a filtered address asks for its own.
  // After the first load, pressing Shop while on the Shop page warms nothing:
  // that page already has its answers.
  if (found[1] === 'feed' && !search && !(booted && location.pathname === '/')) warmShopReads();
  if (found[1] === 'discover' && !(booted && location.pathname.startsWith('/discover'))) warmDiscoverReads();
  // Social's feed the same way, for the tab itself: a room or a post under it asks for its own.
  if (path === '/social' && !new URLSearchParams(search).get('view') && !(booted && location.pathname === '/social')) warmSocialReads();
  // An item opened straight from a link or a refresh: its read leaves now,
  // beside the session's, rather than once the session, then the page's code,
  // have both come back. Only on the first screen - in the app, where the
  // reader came from (counted with the view) is only settled as the item draws.
  if (found[1] === 'listing' && !booted) warmListingRead(path, search);
  // An order's two reads leave with its code, on the first screen and on every
  // tap of an order card: the screen used to wait for the chunk, then ask.
  if (found[1] === 'order') warmOrderReads(path);
  // The Sell tab: the coach panel and the figures strip are what it draws first,
  // and each used to start only once the page had drawn. They leave with its code.
  if (found[1] === 'shop') warmShopConsole();
  booted = true;
  return code;
}

/** Whether the first screen's warm-up (main.tsx) has run. */
let booted = false;

/**
 * What the shop console draws first, started beside its own code: the coach
 * panel's chunk, and the figures read (the shop's id comes from the startup
 * answer for /me/stores, so this costs no request of its own).
 */
function warmShopConsole(): void {
  void loaders.shopCoach().catch(() => undefined);
  void api.stores()
    .then((result) => {
      const own = result.stores.find((entry) => entry.isOwner);
      if (own) warmReads([() => api.sellDashboard(own.ownerId)]);
    })
    .catch(() => undefined);
}

/** Fetch the console's other screens once the phone is idle, so opening Insights or Sales draws at once. */
export function warmShopScreensWhenIdle(): void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  const idle = (run: () => void) =>
    typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(run, { timeout: 5000 }) : window.setTimeout(run, 2000);
  idle(() => void loaders.shopData().catch(() => undefined));
}

/** What ListingPage asks for as it opens, with the same arguments, so its request rides this one. */
function warmListingRead(path: string, search: string): void {
  const raw = path.slice('/listing/'.length).split('/')[0];
  if (!raw) return;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return;
  }
  const params = new URLSearchParams(search);
  warmReads([() => api.listing(id, params.get(AFFILIATE_PARAM), viewSourceFor(params))]);
}

/** What OrderPage asks for as it opens - where the parcel is, and what may be done - with the same paths. */
function warmOrderReads(path: string): void {
  const raw = path.slice('/order/'.length).split('/')[0];
  if (!raw) return;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return;
  }
  warmReads([() => api.orderTracking(id), () => api.orderState(id)]);
}

/** What the catalogue asks for as it draws (FeedPage, Showcase, ShopCards, ServiceCards), with the same arguments. */
function warmShopReads(): void {
  warmReads([
    () => api.feed({ sort: 'newest' }),
    api.drops,
    api.fillingLots,
    api.shopsForYou,
    () => api.searchRoutes({}),
    () => api.searchStudios(''),
  ]);
}

/**
 * What Discover asks for as it draws, with the same arguments. The lists are
 * the same for everybody. The stream is too, unless a guest has interests
 * stored on this device: then a guest's address differs from a signed-in
 * reader's, and who is signed in is not known yet, so it is left to the page.
 */
function warmDiscoverReads(): void {
  // Left a moment ago: it draws from where it was, and asks nothing yet.
  if (hasVisit()) return;
  let interests = false;
  try {
    interests = (window.localStorage.getItem('figmark.discover.interests') ?? '[]') !== '[]';
  } catch {
    // No storage: nothing stored either.
  }
  warmReads([...(interests ? [] : [() => api.discoverStream()]), api.discoverLists, api.discoverFinds]);
}

/**
 * What Social asks for as it draws, in the voice last chosen on this device.
 * Members only: a guest gets the locked page, and would only be refused.
 */
function warmSocialReads(): void {
  try {
    if (window.localStorage.getItem('figmark:member') !== '1') return;
  } catch {
    return;
  }
  warmReads([() => api.socialFollowing({ as: rememberedVoice(), kind: null, limit: FEED_PAGE }), () => api.communityNotices(null)]);
}

/** The six tabs' screens, the places a thumb goes next. */
const TAB_PAGES: LoaderName[] = ['feed', 'discover', 'shop', 'services', 'social', 'quests'];

/** How long after the page has loaded the other tabs start to be fetched. */
const WARM_AFTER_MS = 4000;

/**
 * Fetch the tabs' screens once the phone has nothing else to do, so switching
 * tab draws the page rather than its skeleton. Only on a connection the browser
 * reports as fast and not saving data: it is a few hundred kilobytes a reader
 * on a metered plan may never need, and a tab's code is still fetched the
 * moment a finger lands on it (warmTab).
 */
export function warmTabsWhenIdle(signedIn = true): void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!connection || connection.saveData || connection.effectiveType !== '4g') return;
  const idle = (run: () => void) =>
    typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(run, { timeout: 4000 }) : window.setTimeout(run, 1500);
  // One at a time, each in its own quiet moment, so none competes with the page.
  // Somebody just looking has the shop and Discover; the rest ask them to sign in first.
  const queue = signedIn ? [...TAB_PAGES] : TAB_PAGES.slice(0, 2);
  const next = () => {
    const name = queue.shift();
    if (!name) return;
    void loaders[name]().catch(() => undefined).finally(() => idle(next));
  };
  // Not before the page they came for has had the line to itself: the browser is
  // idle while it waits on the network, which is the worst moment to ask for more.
  const begin = () => window.setTimeout(() => idle(next), WARM_AFTER_MS);
  if (document.readyState === 'complete') begin();
  else window.addEventListener('load', begin, { once: true });
}

/** Fetch a tab's screen the moment a finger lands on it, a beat before the tap completes. */
export function warmTab(to: string): void {
  warmPage(to);
}
