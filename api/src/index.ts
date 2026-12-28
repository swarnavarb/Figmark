/**
 * Function host entry point.
 *
 * The v4 programming model registers routes as a side effect of import, so
 * every route module must be imported here to be reachable.
 */
import { codeLoaded } from './start-times.js';
import { runningInAzure } from './config.js';
import { getRepository } from './data/index.js';
import { moderation } from './moderation.js';
import { syncRouteWords } from './route-library.js';
import './functions/health.js';
import './functions/proof-routes.js';
import './functions/auth-routes.js';
import './functions/verify-routes.js';
import './functions/catalog-routes.js';
import './functions/fulfilment-routes.js';
import './functions/crew-routes.js';
import './functions/seller-routes.js';
import './functions/social-routes.js';
import './functions/message-routes.js';
import './functions/ban-routes.js';
import './functions/order-routes.js';
import './functions/dispute-routes.js';
import './functions/profile-routes.js';
import './functions/want-routes.js';
import './functions/dna-check-routes.js';
import './functions/notification-routes.js';
import './functions/push-routes.js';
import './functions/device-routes.js';
import './functions/preorder-routes.js';
import './functions/power-sale-routes.js';
import './functions/showcase-routes.js';
import './functions/insight-routes.js';
import './functions/coach-routes.js';
import './functions/ai-routes.js';
import './functions/profit-routes.js';
import './functions/pro-routes.js';
import './functions/billing-routes.js';
import './functions/cancel-routes.js';
import './functions/loyalty-routes.js';
import './functions/customer-routes.js';
import './functions/service-routes.js';
import './functions/store-routes.js';
import './functions/service-work-routes.js';
import './functions/service-growth-routes.js';
import './functions/tracking-routes.js';
import './functions/public-track-routes.js';
import './functions/template-routes.js';
import './functions/seller-desk-routes.js';
import './functions/admin-routes.js';
import './functions/overview-routes.js';
import './functions/action-centre-routes.js';
import './functions/quest-routes.js';
import './functions/board-routes.js';
import './functions/collection-routes.js';
import './functions/learn-routes.js';
import './functions/settings-routes.js';
import './functions/route-admin-routes.js';
import './functions/report-routes.js';
import './functions/affiliate-routes.js';
import './functions/share-routes.js';
import './functions/og-routes.js';
import './functions/sitemap-routes.js';
import './functions/shop-tag-routes.js';
import './functions/feed-routes.js';
import './functions/saved-store-routes.js';
import './functions/dna-routes.js';
import './functions/stock-alert-routes.js';
import './functions/account-routes.js';
import './functions/shipping-routes.js';
import './functions/bootstrap-routes.js';
import './functions/home-routes.js';

// Inert under Static Web Apps (HTTP triggers only); live under `func start`.
// The clock Function App loads them through clock-host.ts instead.
import './clocks.js';

codeLoaded();

// A new copy opens its database while Azure is still registering the routes,
// rather than once the request that is waiting for it gets through.
if (runningInAzure()) {
  void getRepository()
    .then((repository) => Promise.all([syncRouteWords(repository), moderation(repository)]))
    .catch(() => { /* The first request tries again, and says what is wrong. */ });
}
