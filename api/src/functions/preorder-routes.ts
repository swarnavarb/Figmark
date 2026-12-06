import { shopRefusal } from '../../../shared/shop-status.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { Listing, WaitlistEntry } from '../../../shared/models.js';
import { gistOf } from '../../../shared/notifications.js';
import { allowsMultiple, fullRuleOf, isGoingAhead } from '../../../shared/preorder.js';
import { can } from '../../../shared/stores.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { error, handler, json } from './http.js';
import { notify, shopLink, storeCrew } from './notify.js';
import {
  askedUnits, editPreOrder, payFromOf, holdsPlace, isWaiting, reconcilePreOrder, rosterOf, sellerDecides, shopWaitlist,
  type PreOrderEdit, type SellerAction,
  roundRows,
} from './preorder.js';

/**
 * The waitlist of a full pre-order, and what its seller can do about it.
 *
 * The rest of the pre-order lives on the listing: the threshold, the cutoff,
 * the count. Buyers book a place by buying it; once it has filled and the
 * seller keeps the waitlist on, newcomers queue here instead, and the seller
 * accepts or rejects each of them.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** The most places one person can wait for, so one account cannot fill a waitlist. */
const MAX_WAIT_UNITS = 20;

async function campaign(
  request: HttpRequest,
  repository: Repo,
): Promise<{ listing: Listing } | { refusal: ReturnType<typeof error> }> {
  const id = request.params.id;
  if (!id) return { refusal: error(400, 'invalid_request', 'A listing id is required.') };

  const listing = await repository.getListing(id);
  if (!listing) return { refusal: error(404, 'not_found', 'No such listing.') };
  if (!listing.preOrder) {
    return { refusal: error(409, 'not_a_preorder', 'This item is not being pre-ordered.') };
  }
  return { listing };
}

/** Whether this person runs the campaign: the seller, or a manager of their store. */
async function runsIt(repository: Repo, listing: Listing, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  if (listing.sellerId === userId) return true;
  const owner = await repository.getUserById(listing.sellerId);
  return Boolean(owner && can(owner, userId, 'listings'));
}

/**
 * GET /api/listings/{id}/preorder - the meter and everyone behind it.
 *
 * Public, because the whole point of showing a group is that somebody outside
 * it can see how close it is. A signed-out reader sees the counts and nothing
 * that is theirs; the seller also sees who is waiting.
 */
async function read(request: HttpRequest, _context: InvocationContext) {
  const [repository, auth] = await Promise.all([getRepository(), getAuthService()]);
  const viewer = await auth.getCurrentUser(request);

  const found = await campaign(request, repository);
  if ('refusal' in found) return found.refusal;

  const { listing, entries, orders } = await reconcilePreOrder(repository, found.listing);
  return json(200, await rosterOf(repository, listing, entries, orders, viewer?.id ?? null,
    await runsIt(repository, listing, viewer?.id)));
}

/**
 * POST /api/listings/{id}/waitlist - join the waitlist of a full pre-order, or
 * leave it with a second tap.
 *
 * Only once it has filled, only before bookings close, and only where the
 * seller kept the waitlist on. Joining costs nothing and holds nothing: the
 * seller accepts or rejects each person, and somebody accepted then has a day
 * to buy their place.
 */
async function waitlist(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  // Waiting for a place is waiting to buy, so it takes what buying takes.
  const user = await auth.requireCapability(request, ['buy']);
  const repository = await getRepository();

  const found = await campaign(request, repository);
  if ('refusal' in found) return found.refusal;
  const listing = found.listing;

  if (listing.sellerId === user.id) {
    return error(400, 'own_listing', 'You cannot join the waitlist for your own item.');
  }

  // Up to date before anything is decided about it: a cutoff that passed a
  // minute ago is passed, whether or not anybody has looked since.
  const current = (await reconcilePreOrder(repository, listing)).listing;
  const preOrder = current.preOrder!;
  if (preOrder.closedAt) return error(409, 'preorder_closed', 'That pre-order is over.');
  const shopClosed = shopRefusal((await repository.getUserById(current.sellerId))?.sellerProfile?.orderStatus);
  if (shopClosed) return error(409, 'shop_closed', shopClosed);
  if (preOrder.decisionDueAt) {
    return error(409, 'preorder_paused', 'The seller is deciding whether this goes ahead. Check back soon.');
  }

  let body: { units?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // A bare tap: one place.
  }

  const { entries } = await roundRows(repository, listing);
  const queued = entries.find((entry) => entry.userId === user.id && isWaiting(entry));
  if (queued) {
    // A second tap is leaving, and leaving is always allowed.
    await repository.deleteWaitlistEntry(queued.id, listing.id);
  } else {
    if (entries.some((entry) => entry.userId === user.id && holdsPlace(entry))) {
      return error(409, 'preorder_accepted', 'The seller accepted you already - buy your spot to keep it.');
    }
    if (!isGoingAhead(preOrder) || preOrder.filledCount < preOrder.fillThreshold) {
      return error(409, 'preorder_open', 'There are spots left - buy one now.');
    }
    const rule = fullRuleOf(preOrder);
    if (rule === 'keep_open') return error(409, 'preorder_open', 'The seller is still taking bookings - buy one now.');
    if (rule === 'close') return error(409, 'preorder_full', 'This one is full, and the seller is not taking more.');
    if (Date.parse(preOrder.cutoffAt) <= Date.now()) {
      return error(409, 'preorder_closed', 'Booking closed for this one.');
    }

    // As many places as they would buy, where the seller lets one buyer have more than one.
    const asked = typeof body.units === 'number' && Number.isFinite(body.units) ? Math.round(body.units) : 1;
    if (asked > 1 && !allowsMultiple(preOrder)) return error(409, 'one_each', 'This pre-order is one spot per buyer.');
    const units = Math.min(MAX_WAIT_UNITS, Math.max(1, asked));

    const now = new Date().toISOString();
    const row: WaitlistEntry = {
      // One per person per pre-order: joining again after a rejection reuses it, at the back of the line.
      id: `wl_${listing.id}_${user.id}`,
      listingId: listing.id,
      userId: user.id,
      sellerId: listing.sellerId,
      units,
      // What they asked for: the seller can accept them for fewer, never more.
      requestedUnits: units,
      admittedAt: null,
      orderId: null,
      rejectedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await repository.saveWaitlistEntry(row);

    // The shop has a decision to make, so it hears about it.
    const seller = await repository.getUserById(listing.sellerId);
    await notify(repository, seller?.sellerProfile ? storeCrew(seller, 'listings') : [listing.sellerId], {
      kind: 'preorder_waitlist',
      title: `${user.displayName ?? 'Someone'} joined the waitlist for ${gistOf(listing.title, 'your pre-order', 40)}`,
      body: 'Accept them and they are asked to pay right away, or reject them. See it under Orders.',
      link: '/shop?tab=payments',
    }, { linkFor: shopLink(listing.sellerId, '?tab=payments') });
  }

  const settled = await reconcilePreOrder(repository, current, { actorId: user.id });
  return json(200, await rosterOf(repository, settled.listing, settled.entries, settled.orders, user.id));
}

/**
 * The campaign, for somebody allowed to run it: the seller, or a manager of
 * their store who can manage its listings.
 */
async function runnable(request: HttpRequest) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();
  const found = await campaign(request, repository);
  if ('refusal' in found) return found;
  if (found.listing.sellerId !== user.id) {
    const owner = await repository.getUserById(found.listing.sellerId);
    if (!owner || !can(owner, user.id, 'listings')) {
      return { refusal: error(403, 'forbidden', 'That item is not in a store you manage.') };
    }
  }
  return { listing: found.listing, repository, user };
}

async function bodyOf<T>(request: HttpRequest): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/**
 * POST /api/listings/{id}/preorder/edit - change the terms or the rules.
 *
 * The threshold and the cutoff until it goes ahead; what happens if it is
 * short, and what happens once it fills, at any time before it is over.
 */
async function edit(request: HttpRequest, _context: InvocationContext) {
  const found = await runnable(request);
  if ('refusal' in found) return found.refusal;
  const { listing, repository, user } = found;

  const body = await bodyOf<PreOrderEdit>(request);
  if (!body) return error(400, 'invalid_body', 'Request body must be JSON.');
  const changes: PreOrderEdit = {
    ...(body.fillThreshold !== undefined ? { fillThreshold: body.fillThreshold } : {}),
    ...(body.cutoffAt !== undefined ? { cutoffAt: body.cutoffAt } : {}),
    ...(body.whenShort !== undefined ? { whenShort: body.whenShort } : {}),
    ...(body.whenFull !== undefined ? { whenFull: body.whenFull } : {}),
    ...(body.releaseAt !== undefined ? { releaseAt: body.releaseAt } : {}),
    ...(body.released !== undefined ? { released: body.released } : {}),
    ...(body.allowMultiple !== undefined ? { allowMultiple: body.allowMultiple } : {}),
    ...(body.waitlistPayHours !== undefined ? { waitlistPayHours: body.waitlistPayHours } : {}),
    ...(body.slipRefund !== undefined ? { slipRefund: body.slipRefund } : {}),
  };
  if (Object.keys(changes).length === 0) return error(400, 'invalid_preorder', 'Nothing to change.');

  const result = await editPreOrder(repository, listing, changes, user.id);
  if ('refusal' in result) return error(409, 'invalid_preorder', result.refusal);
  return json(200, await rosterOf(repository, result.listing, result.entries, result.orders, user.id, true));
}

const DECISIONS = new Set(['proceed', 'cancel', 'extend', 'admit', 'dismiss', 'adjust', 'reopen']);

/**
 * POST /api/listings/{id}/preorder/decide - the seller's call.
 *
 * `proceed` goes ahead with whoever is in; `cancel` calls it off and refunds;
 * `extend` gives it a new cutoff. `admit` accepts somebody off the waitlist
 * and `dismiss` rejects them - one person by `entryId`, or everybody waiting.
 * Accepting can say `payDays` (how many days from now to pay) and `units` (fewer
 * spots than they asked for). `adjust` changes one person's `units` or `payDays`
 * at any time before they pay. `reopen` starts a fresh run of bookings on the same listing once they closed.
 */
async function decide(request: HttpRequest, _context: InvocationContext) {
  const found = await runnable(request);
  if ('refusal' in found) return found.refusal;
  const { listing, repository, user } = found;

  const body = await bodyOf<{ action?: string; cutoffAt?: string; entryId?: string; reason?: string; payDays?: unknown; units?: unknown }>(request);
  if (!body?.action || !DECISIONS.has(body.action)) {
    return error(400, 'invalid_decision', 'Say proceed, cancel, extend, admit, dismiss, adjust or reopen.');
  }
  if (body.action === 'adjust' && typeof body.entryId !== 'string') {
    return error(400, 'invalid_decision', 'Say whose request to change.');
  }
  for (const key of ['payDays', 'units'] as const) {
    if (body[key] !== undefined && (typeof body[key] !== 'number' || !Number.isInteger(body[key]))) {
      return error(400, 'invalid_decision', key === 'payDays' ? 'Days to pay must be a whole number.' : 'Spots must be a whole number.');
    }
  }
  if ((body.action === 'extend' || body.action === 'reopen') && typeof body.cutoffAt !== 'string') {
    return error(400, 'invalid_decision', `${body.action === 'extend' ? 'Extending' : 'Reopening'} needs a new date for bookings to close.`);
  }
  if (body.entryId !== undefined && (typeof body.entryId !== 'string' || !body.entryId)) {
    return error(400, 'invalid_decision', 'Say who on the waitlist.');
  }

  const result = await sellerDecides(repository, listing, body as SellerAction, user.id);
  if ('refusal' in result) return error(409, 'invalid_decision', result.refusal);
  return json(200, await rosterOf(repository, result.listing, result.entries, result.orders, user.id, true));
}

/**
 * GET /api/me/waitlist - every pre-order waitlist the signed-in buyer is on,
 * for My Purchases: where they stand, or that the seller accepted them and
 * when to buy by. Newest first.
 */
async function myWaitlist(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const ids = [...new Set(await repository.listWaitlistListingIds(user.id))];
  const rows = [];
  for (const id of ids) {
    const stored = await repository.getListing(id);
    if (!stored?.preOrder || stored.preOrder.closedAt) continue;
    // Brought up to date first, so a lapsed place is not shown and every
    // accepted one has the deadline its countdown runs to.
    const listing = (await reconcilePreOrder(repository, stored)).listing;
    if (!listing.preOrder || listing.preOrder.closedAt) continue;
    const { entries } = await roundRows(repository, listing);
    const waiting = entries.filter(isWaiting).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const mine = entries.find((entry) => entry.userId === user.id && (isWaiting(entry) || holdsPlace(entry)));
    if (!mine) continue;
    const seller = await repository.getUserById(listing.sellerId);
    const photos = listing.photos ?? [];
    rows.push({
      listingId: listing.id,
      title: listing.title,
      photo: (photos.find((photo) => photo.isPrimary) ?? photos[0])?.url ?? null,
      shopName: seller?.sellerProfile?.storefrontName ?? seller?.displayName ?? 'The shop',
      priceMinor: listing.priceMinor,
      currency: listing.currency,
      units: mine.units,
      requestedUnits: askedUnits(mine),
      unitsWas: mine.unitsWas ?? null,
      accepted: holdsPlace(mine),
      // Where they stand, counting from 1; null once accepted.
      position: isWaiting(mine) ? waiting.findIndex((entry) => entry.id === mine.id) + 1 : null,
      dueAt: holdsPlace(mine) ? mine.payBy ?? null : null,
      payFrom: holdsPlace(mine) ? payFromOf(mine) : null,
      joinedAt: mine.createdAt,
    });
  }
  rows.sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
  return json(200, { entries: rows });
}

/**
 * GET /api/me/waitlist-requests?store= - every pre-order waitlist in the shop
 * that needs the seller, for the Orders tab: who is waiting, who was accepted
 * and has not paid, and the date bookings-closed waitlists must be decided by.
 */
async function waitlistRequests(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const storeId = request.query.get('store') ?? user.id;
  if (storeId !== user.id) {
    const owner = await repository.getUserById(storeId);
    if (!owner || !can(owner, user.id, 'listings')) return error(403, 'forbidden', 'That is not a store you manage.');
  }
  const listings = (await repository.listListings({ sellerId: storeId, limit: 10_000, includeHidden: true }))
    .filter((listing) => listing.preOrder && listing.status !== 'archived');
  // Brought up to date first, so a window that just ended is acted on, not shown.
  const fresh = [];
  for (const listing of listings) fresh.push((await reconcilePreOrder(repository, listing)).listing);
  return json(200, { groups: await shopWaitlist(repository, fresh) });
}

export const preOrderReadRoute = handler(read);
export const waitlistRequestsRoute = handler(waitlistRequests);
export const myWaitlistRoute = handler(myWaitlist);
export const preOrderWaitlistRoute = handler(waitlist);
export const preOrderEditRoute = handler(edit);
export const preOrderDecideRoute = handler(decide);

const anon = { authLevel: 'anonymous' } as const;

app.http('preorder-read', { ...anon, methods: ['GET'], route: 'listings/{id}/preorder', handler: preOrderReadRoute });
app.http('preorder-waitlist', { ...anon, methods: ['POST'], route: 'listings/{id}/waitlist', handler: preOrderWaitlistRoute });
app.http('preorder-edit', { ...anon, methods: ['POST'], route: 'listings/{id}/preorder/edit', handler: preOrderEditRoute });
app.http('me-waitlist-requests', { ...anon, methods: ['GET'], route: 'me/waitlist-requests', handler: waitlistRequestsRoute });
app.http('me-waitlist', { ...anon, methods: ['GET'], route: 'me/waitlist', handler: myWaitlistRoute });
app.http('preorder-decide', { ...anon, methods: ['POST'], route: 'listings/{id}/preorder/decide', handler: preOrderDecideRoute });
