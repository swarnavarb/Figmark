import { clip } from '../../../shared/clip.js';
import { shippingBandsProblem } from '../../../shared/shipping-bands.js';
import { proRefusal } from '../billing.js';
import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { CONDITION_TAGS, type ConditionTag } from '../../../shared/enums.js';
import { cleanCostSheet } from '../../../shared/profit.js';
import { cleanEta, etaProblem } from '../../../shared/delivery-eta.js';
import { canonicalCategory, conditionTagFor, listablePrice, pruneAttributes } from '../../../shared/catalog.js';
import { cleanOffers } from '../../../shared/offers.js';
import type { PowerSale, PowerSaleItem } from '../../../shared/models.js';
import { hasPaymentDetails } from '../../../shared/payments.js';
import { can } from '../../../shared/stores.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { sellerPhotos } from '../seller-photos.js';
import { noPaymentDetails } from './catalog-routes.js';
import { error, handler, json } from './http.js';
import {
  MAX_AHEAD_DAYS,
  MAX_EVERY_MINUTES,
  MAX_SALE_ITEMS,
  MAX_WINDOW_MINUTES,
  MIN_EVERY_MINUTES,
  MIN_LEAD_MINUTES,
  MIN_WINDOW_MINUTES,
  advanceAll,
  advancePowerSale,
  asOf,
  finishesAt,
  stopSale,
  windowLeftMinutes,
} from './power-sale.js';

/**
 * Power selling: a sale a shop schedules once and does not have to sit through.
 *
 * The console half. The runner is in power-sale.ts; the console calls it before
 * answering too, so what it shows is never behind the clock app's timer.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** The shop being acted in, and whether this account may act in it. */
async function shopFor(
  request: HttpRequest,
  repository: Repo,
  userId: string,
): Promise<{ sellerId: string } | { refusal: ReturnType<typeof error> }> {
  const wanted = request.query.get('store') ?? (await bodyStore(request)) ?? userId;
  if (wanted === userId) {
    const mine = await repository.getUserById(userId);
    if (!mine?.sellerProfile) {
      return { refusal: error(409, 'no_storefront', 'Open a storefront first.') };
    }
    return { sellerId: userId };
  }

  const owner = await repository.getUserById(wanted);
  if (!owner?.sellerProfile) return { refusal: error(404, 'not_found', 'No such store.') };
  // Running a sale posts in the shop's name and prices its stock, so it rides
  // on the two rights that cover exactly those things.
  if (!can(owner, userId, 'posts') || !can(owner, userId, 'listings')) {
    return { refusal: error(403, 'forbidden', 'You cannot run sales in that shop.') };
  }
  return { sellerId: owner.id };
}

/**
 * The store id from a JSON body, read without consuming the body twice.
 *
 * Memoised rather than method-gated: a request body can only be read once, and
 * both the shop lookup and the handler want it. Checking the method first
 * looked tidier and quietly broke every call whose request object did not carry
 * one, which is every call in the test harness.
 */
const bodies = new WeakMap<HttpRequest, Record<string, unknown>>();
async function bodyStore(request: HttpRequest): Promise<string | undefined> {
  if (!bodies.has(request)) {
    try {
      bodies.set(request, (await request.json()) as Record<string, unknown>);
    } catch {
      bodies.set(request, {});
    }
  }
  const value = bodies.get(request)!.storeId;
  return typeof value === 'string' ? value : undefined;
}

async function readBody(request: HttpRequest): Promise<Record<string, unknown>> {
  await bodyStore(request);
  return bodies.get(request) ?? {};
}

/** One sale, as the console draws it: as of now, so nothing written ahead shows early. */
function card(stored: PowerSale, now = new Date()) {
  const sale = asOf(stored, now);
  const posted = sale.items.filter((item) => item.postedAt).length;
  return {
    id: sale.id,
    name: sale.name,
    status: sale.status,
    openingBody: sale.openingBody,
    openingAt: sale.openingAt,
    leadMinutes: sale.leadMinutes ?? 0,
    everyMinutes: sale.everyMinutes,
    windowMinutes: sale.windowMinutes,
    closingBody: sale.closingBody,
    openedAt: sale.openedAt,
    closedAt: sale.closedAt,
    afterWindow: sale.afterWindow ?? { channel: false, feed: false },
    /** When the last item hands over and the whole run is public. */
    finishesAt: finishesAt(sale),
    posted,
    total: sale.items.length,
    items: sale.items.map((item) => ({
      id: item.id,
      title: item.title,
      priceMinor: item.priceMinor,
      listPriceMinor: item.listPriceMinor,
      quantity: item.quantity,
      allowMultiple: item.allowMultiple,
      postedAt: item.postedAt,
      windowEndsAt: item.windowEndsAt,
      liftedAt: item.liftedAt,
      listingId: item.listingId,
      /** Minutes of members' price left, so the console never has to guess. */
      windowLeft: windowLeftMinutes(item, now),
    })),
    createdAt: sale.createdAt,
  };
}

/** GET /api/power-sales - a shop's runs, advanced to where the clock says. */
async function list(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();

  const shop = await shopFor(request, repository, user.id);
  if ('refusal' in shop) return shop.refusal;

  const sales = await advanceAll(repository, shop.sellerId);
  return json(200, { sales: sales.map((sale) => card(sale)) });
}

function trimmed(value: unknown, max: number): string {
  return typeof value === 'string' ? clip(value.trim(), max) : '';
}

function positive(value: unknown, fallback: number): number {
  const parsed = Math.round(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/** One item as the builder submits it, refused rather than repaired. */
function readItem(raw: unknown): { item: PowerSaleItem } | { why: string } {
  const entry = (raw ?? {}) as Record<string, unknown>;
  const title = trimmed(entry.title, 120);
  if (!title) return { why: 'Every item needs a title.' };

  const priceMinor = listablePrice(entry.priceMinor);
  if (priceMinor === null) return { why: `${title} needs a members' price of at least ₹1.` };

  // The public price is what it moves to when the window shuts. The same
  // number is fine - no discount, it just goes public - but never lower.
  const asked = positive(entry.listPriceMinor, 0);
  const listPriceMinor = asked ? listablePrice(asked) : priceMinor;
  if (listPriceMinor === null) return { why: `${title}: the price after the window has to be between ₹1 and ₹1,00,00,000.` };
  if (listPriceMinor < priceMinor) {
    return { why: `${title}: the price after the window can't be below the members' price.` };
  }

  const category = canonicalCategory(trimmed(entry.category, 40)) ?? 'Collectibles';
  const condition = trimmed(entry.condition, 10);
  /* The category's own answers, as a quick fill or the item set them. Only
     options the category still offers are kept; nothing is required, because
     a run is many items and one unanswered size should not stop it. */
  const rawAttributes = entry.attributes && typeof entry.attributes === 'object' && !Array.isArray(entry.attributes)
    ? Object.fromEntries(Object.entries(entry.attributes as Record<string, unknown>)
      .filter((pair): pair is [string, string] => typeof pair[1] === 'string' && pair[1].trim() !== '')
      .map(([key, value]) => [key.slice(0, 40), clip(value.trim(), 80)]))
    : {};
  const attributes = pruneAttributes(category, rawAttributes);

  const offers = cleanOffers(entry.offers, priceMinor);
  if (offers.error) return { why: `${title}: ${offers.error}` };
  const bandsProblem = shippingBandsProblem(entry.shippingBands);
  if (bandsProblem) return { why: `${title}: ${bandsProblem}` };
  const bands = Array.isArray(entry.shippingBands) && entry.shippingBands.length > 0 ? entry.shippingBands as number[] : null;
  // The first step is what one piece costs to ship, as on any listing.
  const shipping = bands ? bands[0]! : entry.shippingMinor == null ? null : Math.round(Number(entry.shippingMinor));

  return {
    item: {
      id: `psi_${randomUUID().slice(0, 10)}`,
      title,
      description: trimmed(entry.description, 600),
      category,
      condition: conditionTagFor(category, attributes)
        ?? ((CONDITION_TAGS as readonly string[]).includes(condition) ? (condition as ConditionTag) : 'MISB'),
      ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
      ...(shipping !== null && Number.isFinite(shipping) && shipping >= 0
        ? { shippingMinor: Math.min(10_000_000, shipping) } : {}),
      ...(bands ? { shippingBands: bands } : {}),
      ...(offers.offers.length > 0 ? { offers: offers.offers } : {}),
      priceMinor,
      listPriceMinor,
      quantity: Math.min(999, positive(entry.quantity, 1)),
      allowMultiple: entry.allowMultiple === true,
      postedAt: null,
      windowEndsAt: null,
      liftedAt: null,
      listingId: null,
      costSheet: (() => {
        try {
          return cleanCostSheet(entry.costSheet, new Date().toISOString());
        } catch {
          return null;
        }
      })(),
      ...listingOptions(entry),
    },
  };
}

/**
 * The sell page's own options for one item - photos, tags, where it ships
 * from, stock, expiry, advance - read the same way the listing route reads
 * them, so an item from a sale is listed exactly as one listed by hand.
 */
function listingOptions(entry: Record<string, unknown>): Partial<PowerSaleItem> {
  const tags = (Array.isArray(entry.tags) ? entry.tags : [])
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => clip(tag.trim(), 30))
    .filter(Boolean)
    .slice(0, 12);

  const expires = typeof entry.expiresAt === 'string' ? new Date(entry.expiresAt) : null;
  const advance = Math.round(Number(entry.advancePercent) || 0);
  const flat = Math.round(Number(entry.advanceFlatMinor) || 0);
  return {
    tags,
    sourcing: entry.sourcing === 'import' ? 'import' : 'in_hand',
    quantityMode: entry.quantityMode === 'multiple' ? 'multiple' : 'fixed',
    expiresAt: expires && !Number.isNaN(expires.getTime()) ? expires.toISOString() : null,
    advancePercent: flat >= 100 ? null : advance > 0 && advance < 100 ? advance : null,
    advanceFlatMinor: flat >= 100 ? flat : null,
    deliveryEta: cleanEta(entry.deliveryEta),
    lotId: typeof entry.lotId === 'string' && entry.lotId ? entry.lotId : null,
    limitedDays: Math.min(365, Math.max(0, Math.round(Number(entry.limitedDays) || 0))) || null,
  };
}

/**
 * POST /api/power-sales - schedule a run.
 *
 * Written whole rather than assembled a field at a time: a half-configured sale
 * that starts posting is worse than no sale, and every knob here changes what
 * lands in somebody's channel.
 */
async function create(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();

  const shop = await shopFor(request, repository, user.id);
  if ('refusal' in shop) return shop.refusal;
  const locked = await proRefusal(repository, shop.sellerId, 'powerSale');
  if (locked) return locked;
  // The same rule as listing an item: nobody could pay for what it drops.
  const owner = await repository.getUserById(shop.sellerId);
  if (!hasPaymentDetails(owner?.sellerProfile?.payment)) return noPaymentDetails(shop.sellerId !== user.id);
  const body = await readBody(request);

  const openingBody = trimmed(body.openingBody, 600);
  if (!openingBody) return error(400, 'invalid_sale', 'Write the message that opens the sale.');

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) return error(400, 'invalid_sale', 'Add at least one item to sell.');
  if (rawItems.length > MAX_SALE_ITEMS) {
    return error(400, 'invalid_sale', `A run carries at most ${MAX_SALE_ITEMS} items.`);
  }

  const costsLocked = Boolean(await proRefusal(repository, shop.sellerId, 'costs'));
  const items: PowerSaleItem[] = [];
  for (const raw of rawItems) {
    const read = readItem(raw);
    if ('why' in read) return error(400, 'invalid_sale', read.why);
    // Every item says how long it takes to arrive, however it is listed.
    const etaIssue = etaProblem((raw as { deliveryEta?: unknown })?.deliveryEta as never);
    if (etaIssue) return error(400, 'invalid_eta', `${read.item.title}: ${etaIssue}`);
    // A lot has to be one of the shop's own; another shop's id does not resolve.
    if (read.item.lotId && !(await repository.getLot(shop.sellerId, read.item.lotId))) {
      return error(404, 'not_found', `${read.item.title}: no such lot of yours.`);
    }
    const photos = await sellerPhotos((raw as { photos?: unknown })?.photos, {
      sellerId: shop.sellerId, actorId: user.id, kept: [], repository, unread: true,
    });
    if (!photos) return error(400, 'invalid_photo', `${read.item.title}: add photos you uploaded here. Links to other pictures are not accepted.`);
    items.push({ ...read.item, photos, ...(costsLocked ? { costSheet: null } : {}) });
  }

  const now = new Date();
  const openingAt = typeof body.openingAt === 'string' && Date.parse(body.openingAt)
    ? new Date(body.openingAt).toISOString()
    // "Post immediately" is a time, not a mode: one less branch everywhere
    // downstream, and a sale that starts now is a sale whose opening time is
    // now.
    : now.toISOString();
  if (Date.parse(openingAt) - now.getTime() > MAX_AHEAD_DAYS * 86_400_000) {
    return error(400, 'invalid_sale', 'A sale can start at most a year from now.');
  }
  const everyMinutes = Math.max(MIN_EVERY_MINUTES, positive(body.everyMinutes, 5));
  if (everyMinutes > MAX_EVERY_MINUTES) return error(400, 'invalid_sale', 'Leave at most a day (1,440 minutes) between items.');
  const windowMinutes = Math.max(MIN_WINDOW_MINUTES, positive(body.windowMinutes, 60));
  if (windowMinutes > MAX_WINDOW_MINUTES) return error(400, 'invalid_sale', "The members' price can last at most 7 days (10,080 minutes).");

  const sale: PowerSale = {
    id: `pws_${randomUUID().slice(0, 12)}`,
    sellerId: shop.sellerId,
    name: trimmed(body.name, 80) || 'Channel sale',
    status: 'scheduled',
    openingBody,
    openingAt,
    // Thirty minutes at least, and thirty when not given: see MIN_LEAD_MINUTES.
    leadMinutes: Math.max(MIN_LEAD_MINUTES, Math.min(1440, Math.round(Number(body.leadMinutes) || MIN_LEAD_MINUTES))),
    everyMinutes,
    windowMinutes,
    closingBody: trimmed(body.closingBody, 600),
    items,
    openedAt: null,
    closedAt: null,
    // Announced when each item goes public, unless the shop said not to.
    afterWindow: {
      channel: (body.afterWindow as { channel?: unknown } | undefined)?.channel !== false,
      feed: (body.afterWindow as { feed?: unknown } | undefined)?.feed !== false,
    },
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  const saved = await repository.savePowerSale(sale);
  // Starting now means starting now: the first pass runs here rather than
  // waiting for whoever next opens the console.
  return json(201, { sale: card(await advancePowerSale(repository, saved)) });
}

/** GET /api/power-sales/{id} - one run, advanced. */
async function read(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();

  const shop = await shopFor(request, repository, user.id);
  if ('refusal' in shop) return shop.refusal;

  const id = request.params.id;
  const sale = id ? await repository.getPowerSale(shop.sellerId, id) : null;
  if (!sale) return error(404, 'not_found', 'No such sale.');

  return json(200, { sale: card(await advancePowerSale(repository, sale)) });
}

/**
 * POST /api/power-sales/{id}/stop - call it off.
 *
 * Whatever has already been posted stays posted. A shop can stop a sale; it
 * cannot un-say things in a room people were reading.
 */
async function stop(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();

  const shop = await shopFor(request, repository, user.id);
  if ('refusal' in shop) return shop.refusal;

  const id = request.params.id;
  const sale = id ? await repository.getPowerSale(shop.sellerId, id) : null;
  if (!sale) return error(404, 'not_found', 'No such sale.');

  // What was written ahead and has not shown yet is taken back, held notices
  // included. Whatever it already dropped goes to the catalog rather than
  // being stranded out of it, priced for a window that will never close.
  const stopped = await stopSale(repository, shop.sellerId, sale.id);
  if (!stopped) return error(409, 'already_over', 'That sale is already over.');
  return json(200, { sale: card(stopped) });
}

export const powerSalesRoute = handler(list);
export const powerSaleCreateRoute = handler(create);
export const powerSaleReadRoute = handler(read);
export const powerSaleStopRoute = handler(stop);

const anon = { authLevel: 'anonymous' } as const;

app.http('power-sales', { ...anon, methods: ['GET'], route: 'power-sales', handler: powerSalesRoute });
app.http('power-sale-create', { ...anon, methods: ['POST'], route: 'power-sales/new', handler: powerSaleCreateRoute });
app.http('power-sale-read', { ...anon, methods: ['GET'], route: 'power-sales/{id}', handler: powerSaleReadRoute });
app.http('power-sale-stop', { ...anon, methods: ['POST'], route: 'power-sales/{id}/stop', handler: powerSaleStopRoute });
