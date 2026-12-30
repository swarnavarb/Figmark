import { clip } from '../../../shared/clip.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { FirstDibs, FirstDibsView, Listing, Order } from '../../../shared/models.js';
import { actorName } from '../../../shared/notifications.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { error, handler, json } from './http.js';
import { notify } from './notify.js';
import { limited } from '../rate-limit.js';
import { noteUnpaidHolds } from '../behaviour-watch.js';
import { blockedByHold, freeUnits, heldPieceIds, otherHolds } from '../../../shared/stock-holds.js';
import { isPieceSold, piecesLeft } from '../../../shared/pieces.js';
import { BANNED_FROM_BUYING, isBanned } from '../../../shared/shop-bans.js';
import { rupees } from '../../../shared/money.js';
import { isExpired } from '../../../shared/payments.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

/**
 * Two ways a buyer hears about stock before they would have found it:
 *
 * - "Tell me when it's back" on a sold-out item: a list on the listing, told
 *   the moment it goes from sold out to on sale, then emptied.
 * - First dibs for a stock poll's voters: a shop that lists what its poll
 *   asked for gives the people who voted for it a head start before anybody
 *   else may buy. They are told; everybody else sees when it opens.
 */

/** Most people one item will tell when it is back: a cap so one document stays small. */
export const RESTOCK_WATCH_MAX = 2000;

/** How long the voters of a stock poll have the item to themselves. */
export const FIRST_DIBS_HOURS = 24;

/** How long the first person in an item's waiting line has it to themselves when it comes back. */
export const LINE_TURN_MINUTES = 60;

const listingLink = (listing: Pick<Listing, 'id'>) => `/listing/${listing.id}`;

/**
 * Whether nobody but the holders could buy any of it right now: everything
 * left is set aside for buyers paying the seller directly.
 */
export function allHeld(listing: Listing, viewerOrderId: string | null = null, now = Date.now()): boolean {
  if (listing.status !== 'active' || otherHolds(listing, viewerOrderId, now).length === 0) return false;
  if (listing.pieces?.length) {
    const held = heldPieceIds(listing, viewerOrderId, now);
    const left = piecesLeft(listing.pieces);
    return left.length > 0 && left.every((piece) => held.has(piece.id));
  }
  if (listing.quantityMode === 'multiple') return false;
  return listing.quantityAvailable > 0 && freeUnits(listing, viewerOrderId, now) === 0;
}

/** "Someone is buying this right now", as a reader sees it: when it may be back, and whether the holder is them. */
export function holdView(listing: Listing, viewerId: string | null, now = Date.now()) {
  const holds = otherHolds(listing, null, now);
  const mine = viewerId ? holds.find((hold) => hold.buyerId === viewerId) : undefined;
  const blocked = allHeld(listing, mine?.orderId ?? null, now);
  // Nothing to say while some of it is free and none of it is the reader's.
  if (!mine && !blocked) return null;
  const others = holds.filter((hold) => hold !== mine).map((hold) => hold.until).sort();
  return {
    /** When the reader's own hold ends, or else the soonest other one: if that buyer does not pay, it is back then. */
    until: mine ? mine.until : others[0]!,
    mine: Boolean(mine),
    /** Everything left is set aside for somebody else. */
    blocked,
  };
}

/** Whether this checkout could have everything it asks for right now. */
function canHave(listing: Listing, order: Order, now: number): boolean {
  if (listing.status !== 'active') return false;
  if (order.pieces?.length) {
    const held = heldPieceIds(listing, order.id, now);
    return order.pieces.every((wanted) =>
      listing.pieces?.some((piece) => piece.id === wanted.id && !isPieceSold(piece) && !held.has(piece.id)));
  }
  return listing.quantityMode === 'multiple' || order.quantity <= freeUnits(listing, order.id, now);
}

/** The open checkouts of this item, by buyer. */
async function openCheckouts(repository: Repo, listing: Listing): Promise<Map<string, Order[]>> {
  const byBuyer = new Map<string, Order[]>();
  for (const order of await repository.listCheckoutDrafts(listing.sellerId)) {
    if (order.listingId === listing.id) byBuyer.set(order.buyerId, [...(byBuyer.get(order.buyerId) ?? []), order]);
  }
  return byBuyer;
}

/**
 * The people waiting who can now have what they were after. Somebody whose
 * checkout wants a piece still being paid for, or more than is free, keeps
 * waiting; somebody with no checkout is after any of it.
 */
async function readyWatchers(repository: Repo, listing: Listing, watchers: readonly string[], now = Date.now()): Promise<string[]> {
  if (watchers.length === 0) return [];
  const checkouts = await openCheckouts(repository, listing);
  return watchers.filter((id) => {
    const wants = checkouts.get(id);
    return !wants || wants.some((order) => canHave(listing, order, now));
  });
}

/** Whether any of it can be bought by somebody new right now. */
function someFree(listing: Listing, now: number): boolean {
  if (listing.status !== 'active' || isExpiredAt(listing, now)) return false;
  if (listing.pieces?.length) {
    const held = heldPieceIds(listing, null, now);
    return piecesLeft(listing.pieces).some((piece) => !held.has(piece.id));
  }
  return listing.quantityMode === 'multiple' || freeUnits(listing, null, now) > 0;
}

/**
 * Tell whoever asked that the buyer paying for an item gave it up before
 * their time ran out: they took it out of their cart, or changed what they want.
 */
export async function tellHoldReleased(repository: Repo, listing: Listing, buyerId: string, now = Date.now()): Promise<void> {
  try {
    if (!someFree(listing, now)) return;
    // Not the buyer who just let it go.
    const watchers = (listing.restockWatch ?? []).filter((id) => id !== buyerId);
    const ready = await readyWatchers(repository, listing, watchers, now);
    if (ready.length > 0) await tellLine(repository, listing, ready, 'has it on sale again: the last buyer did not finish paying');
  } catch {
    /* A missed alert is a pity, not a failure of what the buyer was doing. */
  }
}

/**
 * Tell whoever asked that an item somebody was paying for is on sale again:
 * the buyer it was set aside for did not pay in time. Marks each lapsed hold
 * told, so this happens once per hold. Returns how many listings it settled.
 */
export async function tellHoldsLapsed(repository: Repo, listings: readonly Listing[], now = Date.now()): Promise<number> {
  let settled = 0;
  for (const listing of listings) {
    try {
      let watchers: string[] = [];
      let ranOut: { buyerId: string; orderId: string; at: string; listingId: string; sellerId: string; title: string }[] = [];
      const saved = await repository.changeListing(listing.id, listing.sellerId, (current) => {
        const holds = current.stockHolds ?? [];
        const lapsed = holds.filter((hold) => Date.parse(hold.until) <= now && !hold.toldAt);
        if (lapsed.length === 0) return null;
        ranOut = lapsed.map((hold) => ({ buyerId: hold.buyerId, orderId: hold.orderId, at: hold.until, listingId: listing.id, sellerId: listing.sellerId, title: current.title }));
        // Told holds are dropped; those still counting stay.
        const kept = holds.filter((hold) => Date.parse(hold.until) > now);
        const next = { ...current, stockHolds: kept };
        // Back on sale only if some of it is buyable now: the seller may have sold it elsewhere meanwhile.
        watchers = someFree(next, now) ? next.restockWatch ?? [] : [];
        return next;
      });
      if (!saved) continue;
      settled += 1;
      // Each buyer who let a hold run out: counted towards their warning signs.
      await noteUnpaidHolds(repository, ranOut);
      const ready = await readyWatchers(repository, saved, watchers, now);
      if (ready.length > 0) await tellLine(repository, saved, ready, 'has it on sale again: the last buyer did not finish paying');
    } catch {
      /* Still lapsed and untold: the next run tries again. */
    }
  }
  return settled;
}

/** Holds lapsed since the last run, for the clock. */
export async function sweepLapsedHolds(repository: Repo, now = Date.now()): Promise<number> {
  return tellHoldsLapsed(repository, await repository.listListingsWithLapsedHolds(new Date(now).toISOString(), 200), now);
}

function isExpiredAt(listing: Listing, now: number): boolean {
  return Boolean(listing.expiresAt && Date.parse(listing.expiresAt) <= now);
}

/** The reader's side of an item's back-in-stock list. */
export function restockView(listing: Listing, viewerId: string | null) {
  const watch = listing.restockWatch ?? [];
  const at = viewerId ? watch.indexOf(viewerId) : -1;
  return { on: at >= 0, count: watch.length, place: at >= 0 ? at + 1 : null };
}

/** A first-dibs window as this reader may see it. */
export function firstDibsView(listing: Listing, viewerId: string | null): FirstDibsView | null {
  const dibs = listing.firstDibs;
  if (!dibs) return null;
  return {
    until: dibs.until,
    label: dibs.label,
    mine: Boolean(viewerId && (dibs.voterIds.includes(viewerId) || viewerId === listing.sellerId)),
    open: Date.parse(dibs.until) > Date.now(),
    ...(dibs.line ? { line: true } : {}),
  };
}

/**
 * Tell whoever asked that an item is back. Called with the listing as it was
 * and as it is now, after any change that can put stock back: an edit, a
 * cancelled order returning its units. While some of it was on sale all along,
 * that is whoever could not have what their checkout wants before and can now.
 */
export async function tellRestocked(repository: Repo, before: Listing, after: Listing): Promise<number> {
  if (after.status !== 'active') return 0;
  let watchers = after.restockWatch ?? [];
  if (watchers.length === 0) return 0;
  try {
    if (before.status !== 'sold_out') {
      const now = Date.now();
      const checkouts = await openCheckouts(repository, after);
      watchers = watchers.filter((id) => checkouts.get(id)?.some((order) => !canHave(before, order, now) && canHave(after, order, now)));
      if (watchers.length === 0) return 0;
    }
    await tellLine(repository, after, watchers, 'has it again');
  } catch {
    /* A missed alert is a pity, not a failure of the edit that caused it. */
  }
  return watchers.length;
}

/**
 * Hand an item that is back on sale to the people waiting for it, in the
 * order they joined. A one-of-a-kind item is the first person's alone for a
 * while (they were first; a crowd racing for one piece is how the person who
 * waited longest loses it); everyone else is told when it opens to all. An
 * item with more than one to go round is simply announced. The line is
 * emptied either way: it was a line for this coming back.
 */
async function tellLine(repository: Repo, listing: Listing, watchers: string[], what: string): Promise<void> {
  const shop = await repository.getUserById(listing.sellerId);
  const shopName = actorName(shop?.sellerProfile?.storefrontName ?? 'The shop');
  const now = Date.now();
  const cleared = watchers;
  // Anybody the shop has since kept out of buying loses their place.
  watchers = watchers.filter((id) => !isBanned(shop, id, 'buy'));
  const oneOff = listing.quantityMode !== 'multiple' && !listing.pieces?.length && listing.quantityAvailable <= 1;
  const pollOpen = listing.firstDibs && !listing.firstDibs.line && Date.parse(listing.firstDibs.until) > now;
  const [first, ...rest] = watchers;
  const turn = oneOff && !pollOpen && first ? new Date(now + LINE_TURN_MINUTES * 60_000).toISOString() : null;
  await repository.changeListing(listing.id, listing.sellerId, (current) => ({
    ...current,
    restockWatch: (current.restockWatch ?? []).filter((id) => !cleared.includes(id)),
    ...(turn && first ? {
      firstDibs: { until: turn, voterIds: [first], channelId: '', postId: '', label: 'First in line', line: true },
    } : {}),
  }));
  if (turn && first) {
    await notify(repository, [first], {
      kind: 'back_in_stock',
      title: `Your turn: ${listing.title} is back`,
      body: `${shopName} ${what}. You were first in line, so it is yours to buy for the next ${LINE_TURN_MINUTES} minutes. After that anybody can.`,
      link: listingLink(listing),
    });
    if (rest.length > 0) {
      await notify(repository, rest, {
        kind: 'back_in_stock',
        title: `Back on sale soon: ${listing.title}`,
        body: `${shopName} ${what}. The person ahead of you in line has first pick for ${LINE_TURN_MINUTES} minutes; if they pass, anybody can buy it.`,
        link: listingLink(listing),
      });
    }
    return;
  }
  if (watchers.length === 0) return;
  await notify(repository, watchers, {
    kind: 'back_in_stock',
    title: `Back in stock: ${listing.title}`,
    body: `${shopName} ${what}. You asked to be told.`,
    link: listingLink(listing),
  });
}

const PRICE_MEMORY_MS = 30 * 86_400_000;

/** The least it was on sale for in the last month, up to and including its price until now. */
function lowestLately(listing: Listing, now = Date.now()): number {
  const history = listing.priceHistory ?? [];
  // A price held until the next one replaced it; the last holds still.
  const lately = history.filter((_, at) => at === history.length - 1 || Date.parse(history[at + 1]!.at) >= now - PRICE_MEMORY_MS);
  return Math.min(listing.priceMinor, ...lately.map((entry) => entry.priceMinor));
}

/**
 * Tell the people who saved an item that it just got cheaper.
 *
 * A save is the buyer saying "not at this price, not yet"; a lower price is
 * the answer to that, and the one moment worth a notification. Only on a real
 * drop - lower than it has been all month, so putting a price up and taking it
 * down again is not one - never on a private deal, and never to the shop itself.
 */
export async function tellPriceDropped(repository: Repo, before: Listing, after: Listing): Promise<number> {
  if (after.privateFor || after.feeHold || after.unlisted || after.priceMinor >= lowestLately(before)) return 0;
  // Only news while it can be bought: not sold out, a draft, taken down or past its time.
  if (after.status !== 'active' || isExpired(after)) return 0;
  try {
    const shop = await repository.getUserById(after.sellerId);
    // Somebody the shop does not sell to is not told it is cheaper.
    const savers = [...new Set((await repository.listLikesForListings([after.id])).map((like) => like.userId))]
      .filter((id) => id !== after.sellerId && !isBanned(shop, id, 'buy'));
    if (savers.length === 0 || await limited(after.id, 'price_news')) return 0;
    const shopName = shop?.sellerProfile?.storefrontName ?? 'The shop';
    const off = Math.round(((before.priceMinor - after.priceMinor) / before.priceMinor) * 100);
    await notify(repository, savers, {
      kind: 'price_drop',
      title: `Price drop: ${after.title}`,
      body: `${actorName(shopName)} cut it ${off > 0 ? `${off}% ` : ''}to ${rupees(after.priceMinor)}. You saved it.`,
      link: listingLink(after),
    }, { pushLater: true });
    return savers.length;
  } catch {
    /* A missed alert is a pity, not a failure of the edit that caused it. */
    return 0;
  }
}

/**
 * Whether this buyer's own checkout of the item is waiting on somebody else's
 * hold. Some of it may be free - another piece from the photo, or fewer than
 * they want - while what they asked for is not, and their checkout says so.
 */
async function checkoutBlocked(repository: Repo, listing: Listing, buyerId: string): Promise<boolean> {
  if (listing.status !== 'active' || otherHolds(listing, null).length === 0) return false;
  return (await repository.listOrdersForBuyer(buyerId))
    .some((order) => order.listingId === listing.id && order.placedAt === null && blockedByHold(listing, order));
}

/**
 * POST /api/listings/{id}/restock-alert - `{ on }`: be told when this item is
 * back, or stop. Not on your own item; only while it is sold out, or while
 * somebody else is paying for the last of it - then they are told if that
 * buyer does not finish, or, if they do, when the shop puts it on sale again.
 */
async function restockAlert(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const id = request.params.id;
  const listing = id ? await repository.getListing(id) : null;
  if (!listing || listing.privateFor) return error(404, 'not_found', 'No such listing.');
  if (listing.sellerId === user.id) return error(400, 'own_item', 'This is your own item.');
  let body: { on?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const on = body.on !== false;
  // Sold out, or what this buyer wants is set aside for somebody paying for it right now.
  if (on && listing.status !== 'sold_out' && !allHeld(listing) && !await checkoutBlocked(repository, listing, user.id)) return error(409, 'in_stock', 'It is on sale now - no need to wait.');
  if (on && isBanned(await repository.getUserById(listing.sellerId), user.id, 'buy')) {
    return error(403, 'banned', BANNED_FROM_BUYING);
  }
  if (on && (listing.restockWatch ?? []).length >= RESTOCK_WATCH_MAX) {
    return error(409, 'too_many', 'Too many people are waiting on this one already.');
  }
  const saved = await repository.changeListing(listing.id, listing.sellerId, (current) => {
    const watch = current.restockWatch ?? [];
    // Asking again keeps your place; it does not send you to the back.
    if (on && watch.includes(user.id)) return current;
    const others = watch.filter((who) => who !== user.id);
    return { ...current, restockWatch: on ? [...others, user.id] : others };
  });
  if (!saved) return error(404, 'not_found', 'No such listing.');
  return json(200, restockView(saved, user.id));
}

/**
 * Give a stock poll's voters first dibs on an item the shop just listed from
 * it, and tell them. `optionId` names the answer it is; without one, everybody
 * who voted gets it. Returns the window, or a message saying why not.
 */
export async function startFirstDibs(
  repository: Repo, sellerId: string, from: { channelId?: unknown; postId?: unknown; optionId?: unknown },
): Promise<{ dibs: FirstDibs; optionId: string | null } | string> {
  const channelId = typeof from.channelId === 'string' ? from.channelId : '';
  const postId = typeof from.postId === 'string' ? from.postId : '';
  const post = channelId && postId ? await repository.getPost(channelId, postId) : null;
  if (!post || !post.poll?.stock || post.channelId !== sellerId) return 'That is not one of your stock polls.';
  const optionId = typeof from.optionId === 'string' && from.optionId ? from.optionId : null;
  const option = optionId ? post.poll.options.find((entry) => entry.id === optionId) : null;
  if (optionId && !option) return 'That poll has no such answer.';
  const voters = (option ? [option] : post.poll.options)
    .flatMap((entry) => entry.voterIds)
    // A shop's vote is its owner's, and it is their own stock.
    .filter((id) => !id.startsWith('store:') && id !== sellerId);
  return {
    optionId,
    dibs: {
      until: new Date(Date.now() + FIRST_DIBS_HOURS * 3_600_000).toISOString(),
      voterIds: [...new Set(voters)],
      channelId,
      postId,
      label: option?.label ?? clip(post.body, 80),
    },
  };
}

/** Once the listing exists: mark the poll as stocked and tell the voters. */
export async function announceFirstDibs(repository: Repo, listing: Listing, optionId: string | null): Promise<void> {
  const dibs = listing.firstDibs;
  if (!dibs) return;
  const now = new Date().toISOString();
  await repository.mutatePost(dibs.channelId, dibs.postId, (current) => (current.poll ? {
    ...current,
    poll: { ...current.poll, stocked: [...(current.poll.stocked ?? []), { optionId, listingId: listing.id, at: now }] },
  } : null)).catch(() => null);
  if (dibs.voterIds.length === 0) return;
  const shop = await repository.getUserById(listing.sellerId);
  const shopName = shop?.sellerProfile?.storefrontName ?? 'A shop';
  await notify(repository, dibs.voterIds, {
    kind: 'first_dibs',
    title: `${actorName(shopName)} stocked what you voted for`,
    body: `${listing.title} - yours first for ${FIRST_DIBS_HOURS} hours, before anybody else can buy.`,
    link: listingLink(listing),
  });
}

export const restockAlertRoute = handler(restockAlert);

app.http('listing-restock-alert', {
  authLevel: 'anonymous', methods: ['POST'], route: 'listings/{id}/restock-alert', handler: restockAlertRoute,
});
