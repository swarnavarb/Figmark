import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { isOffSale } from '../../../shared/payments.js';
import { listedInShop } from '../../../shared/shop-status.js';
import { config } from '../config.js';
import { getRepository } from '../data/index.js';
import { handler } from './http.js';
import { siteOrigin } from './og-routes.js';

/**
 * GET /sitemap.xml (rewritten here by staticwebapp.config.json, and by the dev
 * server): every page a search engine may list - what is on sale, the shops
 * selling it and the site's own pages. The app is one page that draws the rest
 * from the API, so without this nothing tells a search engine an item exists
 * until something links to it.
 *
 * Only what a signed-out visitor can open: no private deals, nothing off sale,
 * no shop that has stopped taking orders. A test site lists nothing.
 */

/** The newest this many: far under the 50,000 a sitemap may hold, and one catalog read. */
const MOST = 2_000;
/** Kept this long in memory: crawlers come often, and the answer hardly moves. */
const KEEP_MS = 60 * 60 * 1000;

const PAGES = ['/', '/discover', '/services', '/learn', '/legal', '/legal/terms', '/legal/privacy', '/legal/refunds', '/legal/shipping', '/legal/prohibited', '/legal/grievance'];

interface Entry { path: string; changedAt?: string }

let kept: { entries: Entry[]; at: number } | null = null;

async function entries(): Promise<Entry[]> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.entries;
  const repository = await getRepository();
  const onSale = (await repository.listListings({ limit: MOST }))
    .filter((listing) => listing.status === 'active' && !listing.unlisted && !listing.privateFor && !listing.feeHold && !isOffSale(listing));
  const shops = (await repository.listSellerCardsByIds([...new Set(onSale.map((listing) => listing.sellerId))]))
    .filter((shop) => shop.sellerProfile && listedInShop(shop.sellerProfile.orderStatus));
  const open = new Set(shops.map((shop) => shop.id));
  const found: Entry[] = [
    ...PAGES.map((path) => ({ path })),
    ...shops.flatMap((shop) => (shop.sellerProfile?.username ? [{ path: `/${encodeURIComponent(shop.sellerProfile.username)}` }] : [])),
    ...onSale.filter((listing) => open.has(listing.sellerId))
      .map((listing) => ({ path: `/listing/${encodeURIComponent(listing.id)}`, changedAt: listing.updatedAt })),
  ];
  kept = { entries: found, at: Date.now() };
  return found;
}

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function sitemap(request: HttpRequest, _context: InvocationContext) {
  const testSite = config.siteEnvironment !== null && config.siteEnvironment !== 'production';
  const origin = siteOrigin(request);
  const rows = testSite ? [] : await entries();
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...rows.map((row) => `  <url><loc>${xml(origin + row.path)}</loc>${
      row.changedAt && Number.isFinite(Date.parse(row.changedAt)) ? `<lastmod>${new Date(row.changedAt).toISOString()}</lastmod>` : ''}</url>`),
    '</urlset>',
    '',
  ].join('\n');
  return {
    status: 200,
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
    body,
  };
}

export const sitemapRoute = handler(sitemap);

app.http('sitemap', { authLevel: 'anonymous', methods: ['GET'], route: 'sitemap', handler: sitemapRoute });
