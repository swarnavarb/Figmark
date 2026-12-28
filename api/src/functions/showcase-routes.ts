import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { lotIsDone, lotPhase, lotTakesOrders } from '../../../shared/fulfilment.js';
import { lotNo, lotNumberFrom } from '../../../shared/routes.js';
import { isCancelledLike } from '../../../shared/orders.js';
import { isExpired } from '../../../shared/payments.js';
import type { Lot, Post, PowerSale, User } from '../../../shared/models.js';
import { referralPhase } from '../../../shared/referral.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { mapLimit } from '../data/lot-view.js';
import { advancePowerSale, asOf, finishesAt, firstDropAt, nextDropAt, remindOne } from './power-sale.js';
import { error, handler, json } from './http.js';

/**
 * Two shelves on the Buy tab that sell an event rather than an item.
 *
 * Boxes filling up: a shop's lot still taking orders, with what can go in it
 * and how many people are already in. Joining a shared box is cheaper per
 * item and ships with everyone else's, and a box that fills sooner leaves
 * sooner - so the shelf is good for buyer and shop alike.
 *
 * Drops: a power sale from the moment its opening message is posted in the
 * shop's channel, counting down to the first item, with a "Remind me" that
 * notifies the buyer when it starts. Before the opening message a sale is the
 * shop's private plan, and nothing here says it exists.
 *
 * Both are honest by construction: the counts are the real counts, the clock
 * is the sale's own schedule, and an empty shelf is not drawn at all.
 */

/** No one shop fills a shelf: two of its boxes or drops at most. */
const PER_SHOP = 2;
const SHELF = 12;
/** Lots asked about at the same time. */
const LOTS_AT_ONCE = 12;

function shopOf(user: User | undefined) {
  return {
    name: user?.sellerProfile?.storefrontName ?? user?.displayName ?? 'A shop',
    handle: user?.sellerProfile?.username ?? null,
  };
}

function capPerShop<T extends { sellerId: string }>(rows: T[]): T[] {
  const seen = new Map<string, number>();
  return rows.filter((row) => {
    const count = seen.get(row.sellerId) ?? 0;
    if (count >= PER_SHOP) return false;
    seen.set(row.sellerId, count + 1);
    return true;
  }).slice(0, SHELF);
}

/** GET /api/showcase/lots - lots still filling that something can be bought into. */
async function fillingLots(_request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const lots = (await repository.listLots()).filter((lot) => !lotIsDone(lot) && lotTakesOrders(lotPhase(lot)));

  // Several lots at once, both questions about each together: one lot after
  // another, each a trip or two to a database a country away, took seconds.
  const rows = (await mapLimit(lots, LOTS_AT_ONCE, async (lot) => {
    const [inLot, placed] = await Promise.all([repository.listListingsInLot(lot.id), repository.listOrdersForLot(lot.id)]);
    // Only what a buyer can actually press Buy on: a box with nothing for
    // sale in it is a dead end on a shelf.
    const listings = inLot
      .filter((listing) => listing.status === 'active' && !listing.unlisted && !listing.feeHold && !listing.privateFor && !isExpired(listing));
    if (listings.length === 0) return null;
    const orders = placed.filter((order) => !isCancelledLike(order.status));
    return {
      lot,
      listings: listings.slice(0, 6).map((listing) => ({
        id: listing.id,
        title: listing.title,
        priceMinor: listing.priceMinor,
        currency: listing.currency,
        photoUrl: (listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0])?.url || null,
      })),
      people: new Set(orders.map((order) => order.buyerId)).size,
      orders: orders.length,
    };
  })).filter((row) => row !== null);

  // Busiest first: a box with people in it is the stronger invitation.
  rows.sort((a, b) => b.people - a.people || b.lot.createdAt.localeCompare(a.lot.createdAt));
  const picked = capPerShop(rows.map((row) => ({ ...row, sellerId: row.lot.sellerId })));
  const shops = new Map((await repository.listUsersByIds([...new Set(picked.map((row) => row.sellerId))]))
    .map((user) => [user.id, user]));

  return json(200, {
    lots: picked.map(({ lot, listings, people, orders }) => ({
      id: lot.id,
      name: lot.name,
      number: lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt),
      sellerId: lot.sellerId,
      shop: shopOf(shops.get(lot.sellerId)),
      originCountry: lot.originCountry ?? null,
      destinationCountry: lot.destinationCountry ?? null,
      closesAround: lot.estimatedDispatchAt,
      people,
      orders,
      listings,
    })),
  });
}

/** A sale as the shelf and the channel's countdown draw it: as of now, nothing written ahead. */
/**
 * A Spread the word drive on a drop, as its ticket names it: the one counting
 * now before one still to start, the most credit per friend first.
 */
type DriveTag = { rewardMinor: number; welcomeMinor: number; open: boolean; href: string };

function driveTags(games: Post[], now: number): Map<string, DriveTag> {
  const tags = new Map<string, DriveTag>();
  for (const post of games) {
    const referral = post.referral;
    if (!referral || referral.target.kind !== 'drop') continue;
    const phase = referralPhase(referral, now);
    if (phase === 'ended') continue;
    const key = `${referral.storeId}/${referral.target.saleId}`;
    const tag: DriveTag = {
      rewardMinor: referral.rewardMinor,
      welcomeMinor: referral.welcomeMinor ?? 0,
      open: phase === 'open',
      href: `/social/p/${encodeURIComponent(post.channelId)}/${encodeURIComponent(post.id)}`,
    };
    const was = tags.get(key);
    if (!was || (tag.open && !was.open) || (tag.open === was.open && tag.rewardMinor > was.rewardMinor)) tags.set(key, tag);
  }
  return tags;
}

async function drivesFor(repository: Awaited<ReturnType<typeof getRepository>>): Promise<Map<string, DriveTag>> {
  try {
    const now = Date.now();
    return driveTags(await repository.listOpenGames(new Date(now).toISOString(), 500), now);
  } catch {
    // The shelf without its tags beats no shelf.
    return new Map();
  }
}

function dropView(stored: PowerSale, shop: User | undefined, viewerId: string | null, drive: DriveTag | null = null) {
  const sale = asOf(stored);
  const out = sale.items.filter((item) => item.postedAt).length;
  const startsAt = firstDropAt(sale);
  return {
    id: sale.id,
    sellerId: sale.sellerId,
    shop: shopOf(shop),
    name: sale.name,
    message: sale.openingBody,
    openedAt: sale.openedAt,
    startsAt,
    live: out > 0,
    nextAt: nextDropAt(sale),
    endsAt: finishesAt(sale),
    itemCount: sale.items.length,
    itemsOut: out,
    // A taste of what is coming: names and prices, never the photos of items
    // not yet dropped - the reveal is the shop's to make in the channel.
    preview: sale.items.slice(0, 4).map((item) => ({
      title: item.title,
      priceMinor: item.priceMinor,
      listPriceMinor: item.listPriceMinor,
      out: Boolean(item.postedAt),
    })),
    reminders: (sale.reminders ?? []).length,
    reminded: viewerId ? (sale.reminders ?? []).includes(viewerId) : false,
    channel: `/social/c/${encodeURIComponent(sale.sellerId)}`,
    // Bring a friend to it and earn credit: a Spread the word drive on this drop.
    spread: drive,
  };
}

/**
 * Every live sale nudged to where its clock says, so a sale due to open
 * appears on the shelf the moment anyone looks - not only once the minute
 * timer next runs.
 */
async function liveSales(repository: Awaited<ReturnType<typeof getRepository>>): Promise<PowerSale[]> {
  const live = await repository.listLivePowerSales();
  const advanced: PowerSale[] = [];
  for (const sale of live) {
    try {
      advanced.push(await advancePowerSale(repository, sale));
    } catch {
      advanced.push(sale);
    }
  }
  return advanced;
}

/** Still here and not suspended: a shop that is neither has nothing to show. */
const trading = (shop: User | null | undefined): boolean => Boolean(shop && !shop.suspended);

/** GET /api/showcase/drops - sales announced in a channel and not yet over. */
async function drops(request: HttpRequest, _context: InvocationContext) {
  const [repository, auth] = await Promise.all([getRepository(), getAuthService()]);
  const viewer = await auth.getCurrentUser(request);
  const shown = (await liveSales(repository))
    .map((sale) => ({ sale, seen: asOf(sale) }))
    .filter(({ seen }) => seen.openedAt && seen.status === 'running')
    .map(({ sale }) => sale)
    // Soonest to start first; live ones (already started) ahead of all.
    .sort((a, b) => firstDropAt(a).localeCompare(firstDropAt(b)));
  const shopRows = await repository.listUsersByIds([...new Set(shown.map((sale) => sale.sellerId))]);
  const shops = new Map(shopRows.map((user) => [user.id, user]));
  const picked = capPerShop(shown.filter((sale) => trading(shops.get(sale.sellerId))));
  const drives = picked.length > 0 ? await drivesFor(repository) : new Map<string, DriveTag>();
  return json(200, {
    drops: picked.flatMap((sale) => {
      try {
        return [dropView(sale, shops.get(sale.sellerId), viewer?.id ?? null, drives.get(`${sale.sellerId}/${sale.id}`) ?? null)];
      } catch {
        // One sale that cannot be drawn is left out, not the whole shelf.
        return [];
      }
    }),
  });
}

/** GET /api/showcase/drops/{sellerId}/{id} - one, for the channel's countdown. */
async function drop(request: HttpRequest, _context: InvocationContext) {
  const { sellerId, id } = request.params;
  if (!sellerId || !id) return error(400, 'invalid_request', 'A sale is required.');
  const [repository, auth] = await Promise.all([getRepository(), getAuthService()]);
  const viewer = await auth.getCurrentUser(request);
  const sale = await repository.getPowerSale(sellerId, id);
  if (!sale || !asOf(sale).openedAt) return error(404, 'not_found', 'No such drop.');
  const [shop, drives] = await Promise.all([repository.getUserById(sellerId), drivesFor(repository)]);
  if (!trading(shop)) return error(404, 'not_found', 'No such drop.');
  return json(200, { drop: dropView(sale, shop ?? undefined, viewer?.id ?? null, drives.get(`${sellerId}/${id}`) ?? null) });
}

/**
 * POST /api/showcase/drops/{sellerId}/{id}/remind - be told when it starts,
 * or stop being told. `{ on: false }` takes the reminder off.
 */
async function remind(request: HttpRequest, _context: InvocationContext) {
  const { sellerId, id } = request.params;
  if (!sellerId || !id) return error(400, 'invalid_request', 'A sale is required.');
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  let body: { on?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const repository = await getRepository();
  const sale = await repository.getPowerSale(sellerId, id);
  const seen = sale ? asOf(sale) : null;
  if (!sale || !seen?.openedAt || seen.status !== 'running' || !trading(await repository.getUserById(sellerId))) {
    return error(404, 'not_found', 'That drop is not on.');
  }
  if (seen.items.some((item) => item.postedAt)) {
    return error(409, 'already_live', 'It has already started - head to the channel.');
  }
  const on = body.on !== false;
  // Changed in place: everybody who taps in the same second is on the list.
  const saved = await repository.mutatePowerSale(sellerId, id, (current) => {
    const others = (current.reminders ?? []).filter((who) => who !== user.id);
    return { ...current, reminders: on ? [...others, user.id] : others, updatedAt: new Date().toISOString() };
  });
  if (!saved || saved.status !== 'running') return error(404, 'not_found', 'That drop is not on.');
  // The first item may already be written ahead, its reminders held for it.
  await remindOne(repository, saved, user.id, on);
  const [shop, drives] = await Promise.all([repository.getUserById(sellerId), drivesFor(repository)]);
  return json(200, { drop: dropView(saved, shop ?? undefined, user.id, drives.get(`${sellerId}/${id}`) ?? null) });
}

export const fillingLotsRoute = handler(fillingLots);
export const dropsRoute = handler(drops);
export const dropRoute = handler(drop);
export const remindRoute = handler(remind);

const anon = { authLevel: 'anonymous' } as const;

app.http('showcase-lots', { ...anon, methods: ['GET'], route: 'showcase/lots', handler: fillingLotsRoute });
app.http('showcase-drops', { ...anon, methods: ['GET'], route: 'showcase/drops', handler: dropsRoute });
app.http('showcase-drop', { ...anon, methods: ['GET'], route: 'showcase/drops/{sellerId}/{id}', handler: dropRoute });
app.http('showcase-remind', {
  ...anon, methods: ['POST'], route: 'showcase/drops/{sellerId}/{id}/remind', handler: remindRoute,
});
