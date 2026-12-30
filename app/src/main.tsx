import { StrictMode, Suspense, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AppShell } from './AppShell';
import { SessionProvider, useSession } from './session';
import { VoiceProvider } from './components/SocialVoice';
import { PageLoading, ToastHost } from './components/Feedback';
import { UndoHost } from './components/Undo';
import { StepMovieHost } from './components/StepMovieHost';
import { QuestProvider } from './components/QuestContext';
import { GuestWall } from './components/GuestWall';
import { registerServiceWorker } from './push';
import { listenForInstallPrompt } from './device';
import { PushHost } from './components/PushControls';
import { FreshOnNavigate, NotificationLinks } from './components/Notifications';
import { keepFresh } from './freshness';
import { PullToRefresh } from './components/PullToRefresh';
import { applyDeferredStyles, liftBootScreen } from './components/Preloader';
import { TOUR_GROUND, TopStrip } from './components/TopStrip';
import { loadRouteWords } from './routeWords';
import { ErrorBoundary } from './components/ErrorBoundary';
import { listenForErrors } from './errors';
import { onDemand } from './onDemand';
import { listenForPresses } from './pressFeedback';
import { pauseOffscreenAnimations } from './pauseOffscreen';
import { primeStartupReads } from './api';
import { loaders, screenCode, warmPage, warmTabsWhenIdle } from './pageLoaders';
import './styles.css';
import { watchMotion } from './motion';
import { atTheDoor, hasOnboarded } from './onboarding';

// The stylesheet index.html fetched without blocking the loading screen's paint.
applyDeferredStyles();
// The reads every screen starts with, as one request, before anything asks.
primeStartupReads();
loadRouteWords();
// This address's screen, fetched alongside the session rather than after it.
// Somebody new at the front door is on their way to the tour.
const opening = warmPage(atTheDoor() ? '/welcome' : location.pathname, location.search);
// An order link starts the order's code and both its reads the moment a finger
// (or the mouse) lands on it - a beat before the tap completes - so the order
// screen draws with its answers instead of a skeleton. Every order link in the
// app at once, rather than each list remembering to.
document.addEventListener('pointerdown', (event) => {
  const link = (event.target as Element | null)?.closest?.('a[href^="/order/"]');
  if (link) warmPage(new URL((link as HTMLAnchorElement).href).pathname);
}, { capture: true, passive: true });

/**
 * A screen, fetched the first time it is opened.
 *
 * Every page used to ship in one 650 KB script that had to arrive before the
 * app drew anything - the Sell console, the order page and the route studio
 * included, for somebody who only came to browse. Each is its own chunk now;
 * AppShell shows the loading mark in the page area while one arrives.
 */
function page<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return onDemand(() => {
    const code = screenCode(load);
    return { then: (done, failed) => code.then((module) => done?.(module[name] as ComponentType), failed) } as PromiseLike<ComponentType>;
  }, 'screen');
}

const FeedPage = page(loaders.feed, 'FeedPage');
const DiscoverPage = page(loaders.discover, 'DiscoverPage');
const LegalPage = page(loaders.legal, 'LegalPage');
const TrackPage = page(loaders.track, 'TrackPage');
const ListingPage = page(loaders.listing, 'ListingPage');
const SellPage = page(loaders.sell, 'SellPage');
const SellBenefits = page(loaders.sellBenefits, 'SellBenefits');
const ShopPage = page(loaders.shop, 'ShopPage');
const ManagedShopPage = page(loaders.shop, 'ManagedShopPage');
const LotBoardPage = page(loaders.lotBoard, 'LotBoardPage');
const RouteRedirect = page(loaders.routes, 'RouteRedirect');
const RouteStudioPage = page(loaders.routeStudio, 'RouteStudioPage');
const ServicesPage = page(loaders.services, 'ServicesPage');
const MyServicesPage = page(loaders.services, 'MyServicesPage');
const ConsignmentsPage = page(loaders.services, 'ConsignmentsPage');
const DistributionPage = page(loaders.services, 'DistributionPage');
const SupplierPage = page(loaders.services, 'SupplierPage');
const ServiceDirectoryPage = page(loaders.services, 'ServiceDirectoryPage');
const StoreApplyPage = page(loaders.storeApply, 'StoreApplyPage');
const OpenPage = page(loaders.open, 'OpenPage');
const StoreConsolePage = page(loaders.storeConsole, 'StoreConsolePage');
const StorePage = page(loaders.store, 'StorePage');
const ServiceDetailPage = page(loaders.serviceDetail, 'ServiceDetailPage');
const ServiceRequestPage = page(loaders.serviceRequest, 'ServiceRequestPage');
const ServiceQuotePage = page(loaders.serviceDetail, 'ServiceQuotePage');
const CrewLotPage = page(loaders.crewLot, 'CrewLotPage');
const SocialPage = page(loaders.social, 'SocialPage');
const ChannelPage = page(loaders.social, 'ChannelPage');
const PostPage = page(loaders.social, 'PostPage');
const ForumRoom = page(loaders.forumRoom, 'ForumRoom');
const ThreadPage = page(loaders.messages, 'ThreadPage');
const OrderPage = page(loaders.order, 'OrderPage');
const DisputePage = page(loaders.dispute, 'DisputePage');
const CommunityServicePage = page(loaders.communityService, 'CommunityServicePage');
const ProfilePage = page(loaders.profile, 'ProfilePage');
const VerifyPage = page(loaders.verify, 'VerifyPage');
// TEMPORARY: the Aadhaar test page.
const AadhaarTestPage = page(loaders.aadhaarTest, 'AadhaarTestPage');
const PurchasesPage = page(loaders.purchases, 'PurchasesPage');
const CartPage = page(loaders.purchases, 'CartPage');
const BuyerLotPage = page(loaders.buyerLot, 'BuyerLotPage');
const MyRefundsPage = page(loaders.refunds, 'MyRefundsPage');
const MyDisputesPage = page(loaders.disputes, 'MyDisputesPage');
const QuestsPage = page(loaders.quests, 'QuestsPage');
const LearnPage = page(loaders.learn, 'LearnPage');
const BuyTour = page(loaders.buyTour, 'BuyTour');
const SocialTour = page(loaders.socialTour, 'SocialTour');
const TagPage = page(loaders.tag, 'TagPage');
const DnaPage = page(loaders.dna, 'DnaPage');
const PhotoDnaPage = page(loaders.photoDna, 'PhotoDnaPage');
const ProfileByHandlePage = page(loaders.profileByHandle, 'ProfileByHandlePage');
const ShortLinkPage = page(loaders.shortLink, 'ShortLinkPage');
const InvitePage = page(loaders.invite, 'InvitePage');
const SharedItem = page(loaders.invite, 'SharedItem');
const SharedPage = page(loaders.invite, 'SharedPage');
const SharedPost = page(loaders.invite, 'SharedPost');
const SharedTopic = page(loaders.invite, 'SharedTopic');
const SharedDiscover = page(loaders.invite, 'SharedDiscover');
const PowerSaleBuilderPage = page(loaders.powerSale, 'PowerSaleBuilderPage');
const ProPage = page(loaders.billing, 'ProPage');
const FeesPage = page(loaders.billing, 'FeesPage');
const ShippingPage = page(loaders.shipping, 'ShippingPage');
const NotFoundPage = page(loaders.notFound, 'NotFoundPage');
const WelcomePage = page(loaders.welcome, 'WelcomePage');

/** An old address, sent on to its new one with whatever it asked for (the tab, a highlight). */
function MovedTo({ pathname }: { pathname: string }) {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname, search, hash }} replace />;
}

/** `/item/<id>`, where /api/og sends a person it could not hand the app to. */
function ItemRedirect() {
  const { id = '' } = useParams<{ id: string }>();
  return <MovedTo pathname={`/listing/${encodeURIComponent(id)}`} />;
}

/**
 * Everyone lands on the catalog. Signed-out visitors can read every public
 * page - items, shops, services - and anything that needs an account opens a
 * sign-in popup over the page they are on (see session.tsx).
 */
function App() {
  const { user, loading } = useSession();
  const { pathname, search } = useLocation();

  if (loading) {
    // The shell's strip of colour at the top edge, before there is a shell
    // (see .topstrip in the stylesheet).
    return (
      <>
        <TopStrip colour={pathname === '/welcome' || atTheDoor() ? TOUR_GROUND : undefined} />
        <PageLoading />
      </>
    );
  }

  // Anybody can browse. A screen that is only about your own account shows a
  // locked page and asks you to sign in, without leaving the address.
  // Sell is the exception: it shows what selling here is like (SellBenefits).
  const members = (element: JSX.Element) => (user ? element : <GuestWall />);

  // A first-time visitor opening the front door sees the welcome tour first.
  // Links into the app (an item, a shop, a shared post) still open directly,
  // and once the tour has been seen it never comes back on their own. A search
  // lives at the same address and is something they asked for: it opens too.
  if (!user && pathname === '/' && !new URLSearchParams(search).has('q') && !hasOnboarded()) return <Navigate to="/welcome" replace />;

  return (
    <QuestProvider>
    {/* Notifications: the floating prompt, the steps, and where this copy is used. */}
    <PushHost />
    <NotificationLinks />
    <FreshOnNavigate />
    <PullToRefresh />
    <Routes>
      {/* Full screen, outside the shell: the tour and the sign-up steps. */}
      <Route path="/welcome" element={<Suspense fallback={<PageLoading />}><WelcomePage /></Suspense>} />
      <Route element={<AppShell />}>
        <Route path="/" element={<FeedPage />} />
        {/* Open to everybody, as the catalogue is: the community side, ranked. */}
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/listing/:id" element={<ListingPage />} />
        {/* Where /api/og sends somebody it could not hand the app to: an address the server does not answer itself. */}
        <Route path="/item/:id" element={<ItemRedirect />} />
        {/* A short affiliate link: resolved, remembered, then the item. */}
        <Route path="/r/:code" element={<ShortLinkPage />} />
        {/* Shared from the app: an invite, and items and pages that carry one. */}
        <Route path="/i/:code" element={<InvitePage />} />
        <Route path="/s/l/:id" element={<SharedItem />} />
        <Route path="/s/p/:handle" element={<SharedPage />} />
        <Route path="/s/x/:channel/:id" element={<SharedPost />} />
        <Route path="/s/t/:slug" element={<SharedTopic />} />
        <Route path="/s/d" element={<SharedDiscover />} />
        <Route path="/sell" element={user ? <SellPage /> : <SellBenefits />} />
        <Route path="/shop" element={user ? <ShopPage /> : <SellBenefits />} />
        <Route path="/shop/power-sale" element={members(<PowerSaleBuilderPage />)} />
        <Route path="/lot/:id" element={members(<LotBoardPage />)} />
        {/* Lots live on the Sell tab's own Lots section, not a separate page -
            these both just point there so nothing bookmarked or linked breaks. */}
        <Route path="/lots" element={<Navigate to="/shop?tab=lots" replace />} />
        <Route path="/batches" element={<Navigate to="/shop?tab=lots" replace />} />
        {/* The route list lives in Sell → Lots → Routes, and every route is written
            in the Studio. The old addresses still land in the right place. */}
        <Route path="/routes" element={<Navigate to="/shop?tab=routes" replace />} />
        <Route path="/routes/studio/new" element={members(<RouteStudioPage />)} />
        <Route path="/routes/studio/:id" element={members(<RouteStudioPage />)} />
        <Route path="/routes/:id" element={members(<RouteRedirect />)} />
        <Route path="/services" element={<ServicesPage />} />
        <Route path="/services/mine" element={members(<MyServicesPage />)} />
        <Route path="/services/mine/forwarder" element={members(<ConsignmentsPage />)} />
        <Route path="/services/mine/handler" element={members(<DistributionPage />)} />
        <Route path="/services/mine/supplier" element={members(<SupplierPage />)} />
        <Route path="/services/apply/:kind" element={members(<StoreApplyPage />)} />
        <Route path="/open" element={members(<OpenPage />)} />
        <Route path="/services/store/:kind" element={members(<StoreConsolePage />)} />
        <Route path="/services/store/:kind/:ownerId" element={members(<StoreConsolePage />)} />
        {/* A shop you help run: the Sell tab's console, opened from My services. */}
        <Route path="/services/manage/:ownerId" element={members(<ManagedShopPage />)} />
        <Route path="/services/crew/:sellerId/:lotId" element={members(<CrewLotPage />)} />
        {/* Last of the four, so the static paths above win the match. */}
        <Route path="/services/:kind" element={<ServiceDirectoryPage />} />
        <Route path="/services/:kind/:slug" element={<StorePage />} />
        <Route path="/services/:kind/:slug/:section/:subjectId" element={<ServiceDetailPage />} />
        <Route path="/services/requests/:kind/:ownerId/:id" element={members(<ServiceRequestPage />)} />
        <Route path="/services/quotes/:kind/:ownerId/:id" element={members(<ServiceQuotePage />)} />
        <Route path="/social" element={members(<SocialPage />)} />
        <Route path="/social/c/:id" element={members(<ChannelPage />)} />
        <Route path="/social/f/:id" element={members(<ForumRoom />)} />
        {/* Open, as Discover is: guests land here from it and from shared links. */}
        <Route path="/social/p/:channel/:id" element={<PostPage />} />
        <Route path="/messages" element={<Navigate to="/social?view=messages" replace />} />
        <Route path="/messages/:handle" element={members(<ThreadPage />)} />
        <Route path="/order/:id" element={members(<OrderPage />)} />
        <Route path="/dispute/:id" element={members(<DisputePage />)} />
        <Route path="/community-service" element={members(<CommunityServicePage />)} />
        {/* The buyer protection console became part of the Community Service desk. */}
        <Route path="/forwarders" element={<Navigate to="/services/forwarder" replace />} />
        <Route path="/me" element={members(<ProfilePage />)} />
        <Route path="/verify" element={members(<VerifyPage />)} />
        <Route path="/verify/aadhaar-test" element={members(<AadhaarTestPage />)} />
        <Route path="/purchases" element={members(<PurchasesPage />)} />
        <Route path="/purchases/lot/:lotId" element={members(<BuyerLotPage />)} />
        <Route path="/cart" element={members(<CartPage />)} />
        {/* Old notifications still link here; the details live under My wallet now. */}
        <Route path="/buyer-settings" element={<Navigate to="/wallet?tab=details" replace />} />
        <Route path="/wallet" element={members(<MyRefundsPage />)} />
        {/* My refunds became My wallet; older links and notifications still land, on its one address. */}
        <Route path="/refunds" element={<MovedTo pathname="/wallet" />} />
        <Route path="/disputes" element={members(<MyDisputesPage />)} />
        <Route path="/quests" element={members(<QuestsPage />)} />
        <Route path="/pro" element={members(<ProPage />)} />
        <Route path="/fees" element={members(<FeesPage />)} />
        <Route path="/shipping" element={members(<ShippingPage />)} />
        <Route path="/learn" element={<LearnPage />} />
        {/* What each side of Figmark is like, opened from the blocks on Learn. */}
        <Route path="/learn/selling" element={<SellBenefits />} />
        <Route path="/learn/buying" element={<BuyTour />} />
        <Route path="/learn/discover-social" element={<SocialTour />} />
        <Route path="/legal" element={<LegalPage />} />
        <Route path="/legal/:doc" element={<LegalPage />} />
        {/* Open to anybody with the link: an order's journey, shared by its buyer or shop. */}
        <Route path="/track/:token" element={<TrackPage />} />
        <Route path="/tags/:slug" element={<TagPage />} />
        {/* A product's shared page: every shop, post, hunt and review about it. Open to everybody. */}
        {/* A photo's Product DNA: each thing in it, cut out and followed to its product, and where to get them. */}
        <Route path="/dna/photo" element={<PhotoDnaPage />} />
        <Route path="/dna/:id" element={<DnaPage />} />
        {/* Last, so every screen above keeps its path: `/<username>` is the
            fallback reading of a single segment, not the first one. */}
        <Route path="/:username" element={<ProfileByHandlePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
    </QuestProvider>
  );
}

// Errors in the browser reach the server's log.
listenForErrors();
watchMotion();
// Safari on iPhone draws a pressed (`:active`) state only on pages that listen
// for touches. An empty listener is enough, and every press style in the
// stylesheets (cards, tiles, buttons squashing in) then shows under a finger.
document.addEventListener('touchstart', () => {}, { passive: true });
// A spinner on whichever button was pressed and is now working.
listenForPresses();
pauseOffscreenAnimations();
// Only shows notifications; it caches nothing, so the site loads as before.
registerServiceWorker();
// Android's install prompt can arrive at any moment; keep it for the guide.
listenForInstallPrompt();
// A home-screen app resumes from memory for days; pick up new deploys.
keepFresh();

const container = document.getElementById('root');
if (!container) throw new Error('Root element #root is missing from index.html.');

// By then the header says whether anybody is signed in.
liftBootScreen(() => warmTabsWhenIdle(!document.querySelector('.navlogin')));

/** How long the first drawing waits for the opening screen's code, behind the loading screen. */
const OPENING_WAIT_MS = 700;

const root = createRoot(container);
const draw = () => root.render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <ToastHost>
          <UndoHost>
            <ErrorBoundary>
              {/* Who you are acting as - you, your shop, a service store - for the whole app. */}
              <VoiceProvider>
                <App />
              </VoiceProvider>
            </ErrorBoundary>
            {/* A step's short movie, over whatever page is open. */}
            <StepMovieHost />
          </UndoHost>
        </ToastHost>
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);

// Drawn once, whole, rather than the frame of the app with a skeleton in it and
// the screen half a second later. The loading screen is up meanwhile; code that
// takes longer than this gets the skeleton after all.
void Promise.race([opening, new Promise((resolve) => { window.setTimeout(resolve, OPENING_WAIT_MS); })]).then(draw);
