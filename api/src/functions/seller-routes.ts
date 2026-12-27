import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { sellerTierOf } from '../../../shared/verification.js';
import { STORE_PERMISSIONS, type StorePermission } from '../../../shared/enums.js';
import type { BuyerReversalDetails, Listing, Order, SellerProfile } from '../../../shared/models.js';
import { awaitingLot, inLot, isDirect, lotIsDone } from '../../../shared/fulfilment.js';
import { currentStepOf, itemStepOn, lotEndIndex, lotNo, lotNumberFrom, lotOffset, renderStepText, routeOf, type RouteStep, ticksOf } from '../../../shared/routes.js';
import { cardButtons, holdsLotBack, ladderBeforeLot, pressTagsOf, serialButtons, withLastMile, withReceivedAs } from '../../../shared/buttons.js';
import { accessFor, can, managerEntry, type StoreAccess } from '../../../shared/stores.js';
import { actionsFor, buyerSettled, countsAsSale, disputeSubjects, isCancelledLike, isPlaced, isStopped, shippingOwedMinor, shippingToComeMinor, unitsAwaitingCheck } from '../../../shared/orders.js';
import { creditIsLive, creditLeft, expiresSoon, isExpired, isLowStock, keptCreditMinor, orderMoney, upiProblem } from '../../../shared/payments.js';
import { orderTotalMinor } from '../../../shared/service-stores.js';
import { payoutsOf } from '../../../shared/payouts.js';
import { dayKey as indiaDay, lastDays, viewsBetween } from '../../../shared/seller-data.js';
import { orderLines } from '../../../shared/pieces.js';
import { USERNAME_PROBLEMS, checkUsername, suggestUsername } from '../../../shared/handles.js';
import { keepAddress, savingRename } from '../voices.js';
import { personRef } from '../../../shared/parties.js';
import { hasArrived, readyGated, supplierIdOf } from '../../../shared/services.js';
import { getAuthService } from '../auth/index.js';
import { claimForList } from '../storage/proofs.js';
import { getRepository } from '../data/index.js';
import { mapLimit } from '../data/lot-view.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;
import { error, handler, json } from './http.js';
import { shopWaitlist } from './preorder.js';
import { getPhotoStore, ownPhotoName } from '../storage/index.js';
import { tooFast } from '../rate-limit.js';
import { messagesBlocked } from './message-routes.js';
import { notify } from './notify.js';
import { readPhoto } from './template-routes.js';
import { clientIp } from '../rate-limit.js';
import { guessRegion, placeIp } from '../region.js';
import { forgetIndex, identityFor } from '../shop-identity.js';
import { realFollowerCount } from '../follower-count.js';
import { ALSO_SELLS_OPTIONS, cleanAlsoSells } from '../../../shared/shop-tags.js';
import { SHOP_NAME_MAX } from '../../../shared/storefront.js';
import { SHOP_ORDER_STATES, nextShopStatus, shopStatusOf, type ShopOrderState } from '../../../shared/shop-status.js';

/**
 * The seller's own side of the app: storefront, tracking, analytics.
 *
 * Everything here is scoped to the signed-in account by construction - the id
 * comes from the session, never from the request - so there is no way to read
 * or edit another seller's storefront or numbers through these.
 */

/** A slug that survives being in a URL, derived from the storefront name. */
function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'storefront'
  );
}

/**
 * Accept only a link that is safe to render as one.
 *
 * `javascript:` and `data:` URLs in an href are the classic stored-XSS vector,
 * and this value is shown on a public storefront, so the scheme is checked here
 * rather than trusted and patched over in the client.
 */
function safeLink(raw: string | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

/** What a shelf sale walks: no lot, no warehouse, only the last mile. */
const DIRECT_LADDER: RouteStep[] = [
  { id: 'placed', name: 'Order placed', description: '', position: 0 },
  { id: 'dispatched', name: 'Dispatched', description: '', position: 1, trigger: 'dispatched' },
  { id: 'delivered', name: 'Delivered', description: '', position: 2, trigger: 'delivered' },
];

/** GET /api/me/storefront - the storefront as it stands, blank profile included. */
async function getStorefront(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const record = await repository.getUserById(user.id);
  if (!record) return error(404, 'not_found', 'This account no longer exists.');

  return json(200, {
    storefront: record.sellerProfile && { ...record.sellerProfile, tier: sellerTierOf(record) },
    displayName: record.displayName,
  });
}

/**
 * A storefront picture as saved: cleared, kept as it was, or a photo this
 * account uploaded here. Undefined refuses it - a link to somewhere else is a
 * picture that can change, vanish or track whoever opens the shop.
 */
async function storefrontPhoto(value: string | null, current: string | null, userId: string): Promise<string | null | undefined> {
  const url = (value ?? '').trim();
  if (!url) return null;
  if (url === current) return current;
  if (url.length > 500) return undefined;
  const name = await ownPhotoName(url);
  if (!name) return undefined;
  const info = await (await getPhotoStore()).publicInfo(name);
  if (!info || (info.uploadedBy !== null && info.uploadedBy !== userId)) return undefined;
  return url;
}

/**
 * POST /api/me/storefront/photo - upload the shop's photo or banner.
 *
 * Any signed-in account: a storefront is opened before the account is
 * verified, and its pictures are part of opening it. Listing photos stay
 * behind verification. The same checks as every other upload - the bytes
 * decide what it is, it is rebuilt and compressed - and the same rate limit.
 */
async function uploadStorefrontPhoto(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const slow = await tooFast(user.id, 'upload');
  if (slow) return slow;

  let body: { dataUrl?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const read = await readPhoto(body.dataUrl);
  if ('refusal' in read) return read.refusal;
  const stored = await (await getPhotoStore()).upload(read.photo.bytes, read.photo.contentType, user.id, read.photo.thumb);
  return json(201, { ...stored, size: read.photo.bytes.byteLength });
}

/**
 * GET /api/me/region-guess - a dispatch region to pre-fill, from the IP address.
 *
 * Null whenever it cannot tell. Never asks the browser for a location.
 */
async function regionGuess(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  await auth.requireAuth(request);
  return json(200, { region: await guessRegion(placeIp(request.headers, clientIp(request))) });
}

/**
 * POST /api/me/storefront - design the storefront.
 *
 * Creates the profile on first save rather than requiring a separate "become a
 * seller" step: an account is a seller the moment it has a storefront, which is
 * the same rule listing something already follows.
 */
async function updateStorefront(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);

  let body: {
    storefrontName?: string;
    username?: string;
    bio?: string;
    dispatchRegion?: string;
    photoUrl?: string;
    coverUrl?: string;
    tags?: string[];
    alsoSells?: string[];
    link?: string;
    payment?: {
      upiId?: string;
      accountName?: string;
      accountNumber?: string;
      ifsc?: string;
      instructions?: string;
      qrUrl?: string;
    } | null;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  const record = await repository.getUserById(user.id);
  if (!record) return error(404, 'not_found', 'This account no longer exists.');

  const existing: SellerProfile = record.sellerProfile ?? {
    storefrontSlug: slugify(body.storefrontName ?? record.displayName),
    storefrontName: record.displayName,
    bio: '',
    tier: 'unverified',
    openLotCap: 1,
    depositHeldMinor: 0,
    dispatchRegion: '',
    followerCount: 0,
    photoUrl: null,
    link: null,
  };

  // The shop's own handle, out of the same namespace as people's: a store is
  // addressed and messaged as itself, not as whoever owns it.
  const wanted = (body.username ?? existing.username ?? suggestUsername(body.storefrontName ?? existing.storefrontName))
    .trim()
    .toLowerCase();
  const was = existing.username;
  if (wanted !== was) {
    const problem = checkUsername(wanted);
    if (problem) return error(400, 'invalid_storefront', USERNAME_PROBLEMS[problem]);
    if (!(await repository.reserveHandle(wanted, record.id, true))) {
      return error(409, 'username_taken', `@${wanted} is already taken.`);
    }
    // The old one is let go only once the shop is saved under the new one.
    keepAddress(existing, was);
    existing.username = wanted;
  }

  if (body.storefrontName !== undefined) {
    const name = (body.storefrontName ?? '').trim();
    if (!name) return error(400, 'invalid_storefront', 'A storefront needs a name.');
    // Only a new name is held to the limit: a shop named before it keeps saving.
    if (name.length > SHOP_NAME_MAX && name !== existing.storefrontName) {
      return error(400, 'invalid_storefront', `Keep the shop name to ${SHOP_NAME_MAX} characters or fewer.`);
    }
    existing.storefrontName = name;
    // The slug follows the name only while nobody has linked to it yet, which
    // for now is always - a stable public URL is a separate promise to make.
    existing.storefrontSlug = slugify(name);
  }
  if (body.bio !== undefined) existing.bio = (body.bio ?? '').trim().slice(0, 600);
  if (body.dispatchRegion !== undefined) existing.dispatchRegion = String(body.dispatchRegion ?? '').trim().slice(0, 80);
  if (body.photoUrl !== undefined) {
    const photo = await storefrontPhoto(body.photoUrl, existing.photoUrl ?? null, record.id);
    if (photo === undefined) return error(400, 'invalid_storefront', 'Upload the shop photo here; links to photos are not accepted.');
    existing.photoUrl = photo;
  }
  if (body.link !== undefined) {
    const link = safeLink(body.link);
    if (link === undefined) return error(400, 'invalid_storefront', 'That link is not a valid http(s) URL.');
    existing.link = link;
  }
  if (body.coverUrl !== undefined) {
    const cover = await storefrontPhoto(body.coverUrl, existing.coverUrl ?? null, record.id);
    if (cover === undefined) return error(400, 'invalid_storefront', 'Upload the banner here; links to photos are not accepted.');
    existing.coverUrl = cover;
  }
  if (body.tags) {
    // Six, short, deduplicated. A row of chips is scanned; twenty of them is a
    // wall, and a wall is skipped.
    existing.tags = [...new Set(body.tags.map((tag) => tag.trim()).filter(Boolean))]
      .map((tag) => tag.slice(0, 24))
      .slice(0, 6);
  }
  // Side lines come from a fixed list, never free text; one a tag already says is dropped.
  if (body.alsoSells !== undefined || body.tags !== undefined) {
    const raw = Array.isArray(body.alsoSells) ? body.alsoSells : (existing.alsoSells ?? []);
    existing.alsoSells = cleanAlsoSells(raw, ALSO_SELLS_OPTIONS, existing.tags ?? []);
  }
  if (body.payment !== undefined) {
    // The platform does not move this money and cannot verify an account
    // exists, but a UPI ID that cannot be real (no @, or a handle no UPI app
    // issues) would send every buyer's money nowhere, so that much is checked.
    const trim = (value: string | undefined) => (value ?? '').trim().slice(0, 120) || null;
    const badUpi = upiProblem(body.payment?.upiId);
    if (badUpi) return error(400, 'invalid_upi', badUpi);
    // The QR is a picture like the shop's own: uploaded here, never a link.
    const qrUrl = body.payment
      ? await storefrontPhoto(body.payment.qrUrl ?? '', existing.payment?.qrUrl ?? null, record.id)
      : null;
    if (qrUrl === undefined) return error(400, 'invalid_storefront', 'Upload the payment QR code here; links to images are not accepted.');
    const payment = body.payment
      ? {
          upiId: trim(body.payment.upiId),
          qrUrl,
          accountName: trim(body.payment.accountName),
          accountNumber: trim(body.payment.accountNumber),
          ifsc: trim(body.payment.ifsc),
          instructions: (body.payment.instructions ?? '').trim().slice(0, 400) || null,
        }
      : null;
    existing.payment = payment && Object.values(payment).some(Boolean) ? payment : null;
  }

  // The shop's own tags weigh most in what it is known for; recounted with the save.
  existing.identity = await identityFor(repository, record, existing.tags ?? [], existing.alsoSells ?? []);
  record.sellerProfile = existing;
  record.updatedAt = new Date().toISOString();
  const saved = await savingRename(repository, existing, was, wanted, () => repository.updateUser(record));
  forgetIndex();
  return json(200, { storefront: saved.sellerProfile && { ...saved.sellerProfile, tier: sellerTierOf(saved) } });
}

/**
 * GET /api/me/sales - orders waiting on the seller, and the ones just settled.
 *
 * A direct sale ends with the seller checking their own bank and saying whether
 * the money arrived. That is a job, not a notification, so it gets a queue: what
 * is waiting on them first, then what they have already answered, so a decision
 * they regret is at least visible afterwards.
 */
async function sales(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const storeId = request.query.get('store') ?? user.id;
  // A manager acts in the shop, so the shop's orders are the ones they answer -
  // but only where the store has actually granted them that.
  if (storeId !== user.id) {
    const owner = await repository.getUserById(storeId);
    // Answering for the money is an owner's decision, so it rides on `admin`
    // rather than on the rights that only cover stock and shipping.
    if (!owner || !can(owner, user.id, 'admin')) {
      return error(403, 'forbidden', 'You do not have rights to answer payments in this shop.');
    }
  }

  /* `?ids=` answers for those orders alone, and everything riding in the
     same lots - one press changes the buttons of the rest of its crate (the
     warehouse check-in gate counts them), but nothing outside it. That is
     what a card reads after a press, instead of the shop's whole book. */
  const ids = [...new Set((request.query.get('ids') ?? '').split(',').map((id) => id.trim()).filter(Boolean))].slice(0, 100);
  const scoped = ids.length > 0;
  const orders = scoped ? await scopedOrders(repository, storeId, ids) : await repository.listOrdersForSeller(storeId);
  const lotIds = [...new Set(orders.filter(inLot).map((order) => order.lotId))];

  /* The buyers, the lots and the listings behind these orders, read side by
     side and each once: one lookup for every buyer, one per lot rather than
     per row, and one query for the shop's listings - so the "add to a lot"
     screen can pre-select the route the Quick Fill template set up. A scoped
     answer reads just the listings its few orders came from. */
  const [people, lotRows, listingRows, routeRows] = await Promise.all([
    repository.listUsersByIds([...new Set(orders.map((order) => order.buyerId))]),
    Promise.all(lotIds.map((id) => repository.getLot(storeId, id))),
    scoped
      ? mapLimit([...new Set(orders.map((order) => order.listingId))], 8, (id) => repository.getListing(id))
        .then((rows) => rows.filter((row): row is Listing => row !== null))
      : repository.listListings({ sellerId: storeId, includeHidden: true, limit: 10_000 }),
    repository.listRoutes(storeId),
  ]);
  const routes = new Map(routeRows.map((route) => [route.id, route]));
  const buyerById = new Map(people.map((person) => [person.id, person]));
  const buyers = new Map(orders.map((order) => [order.buyerId, personRef(buyerById.get(order.buyerId) ?? null)]));
  /* Where each buyer's money goes back to - shown only in Refunds, beside a
     refund this shop owes them, because that is what it is for. */
  const payouts = new Map<string, BuyerReversalDetails | null>(
    orders.map((order) => [order.buyerId, buyerById.get(order.buyerId)?.reversalDetails ?? null]),
  );
  const lots = new Map(lotIds.map((id, index) => [id, lotRows[index] ?? null]));
  const listings = new Map(listingRows.map((listing) => [listing.id, listing]));

  /* Worked out once per order: the money is read by the card, the credits and
     the refund picker, and each used to recompute it. */
  const moneyOf = new Map(orders.map((order) => [order.id, orderMoney(order)]));
  const money = (order: (typeof orders)[number]) => moneyOf.get(order.id)!;

  /*
   * The seller's next press, on the card itself: the same ladder the order's
   * timeline draws, so the button here and the one on the timeline are one
   * button in the same words. An item in a lot reads its lot's route; one
   * still waiting for a lot reads the steps before it; one sold from the
   * shelf has only the last mile.
   */
  const buttonsFor = (
    order: (typeof orders)[number],
    lot: Awaited<ReturnType<typeof repository.getLot>>,
    template: Awaited<ReturnType<typeof repository.getRoute>>,
  ) => {
    if (isDirect(order)) return cardButtons(DIRECT_LADDER, null, undefined, ticksOf(order));
    if (lot) {
      const track = withLastMile(withReceivedAs(routeOf(lot).steps, order.receivedAs));
      return cardButtons(
        track.steps, track.at(currentStepOf(lot)),
        typeof order.currentStep === 'number' ? track.at(order.currentStep) : undefined,
        ticksOf(order), { origin: lot.originCountry, destination: lot.destinationCountry },
      );
    }
    return cardButtons(withReceivedAs(ladderBeforeLot(order, template).steps, order.receivedAs), null, undefined, ticksOf(order));
  };

  /*
   * The lot's own next move, offered on every order riding in it - the same
   * "Move to" the lot's Tracking section has, so a seller working down their
   * orders can move the crate without leaving the card. `unchecked` counts the
   * orders not yet ready for that move - their own buttons not pressed up to
   * it - which the lot waits for, so the card can say so as the lot screen does.
   */
  /** Orders in a lot that would hold it back from moving to `to`. */
  const uncheckedIn = (lotId: string, steps: readonly RouteStep[], to: number) => orders.filter((order) => order.lotId === lotId
    && !isCancelledLike(order.status) && order.status !== 'delivered'
    && holdsLotBack(withReceivedAs(steps, order.receivedAs), to, ticksOf(order)) !== null).length;

  const lotNextFor = (lot: Awaited<ReturnType<typeof repository.getLot>>) => {
    if (!lot || lot.status === 'closed') return null;
    const route = routeOf(lot);
    /* Never into the half before the lot's own: a lot sitting further back
       than "filling" moves onto its own first step. */
    const to = Math.max(currentStepOf(lot) + 1, lotOffset(route));
    const step = route.steps[to];
    if (!step || to > lotEndIndex(route)) return null;
    const unchecked = uncheckedIn(lot.id, route.steps, to);
    return {
      to,
      label: renderStepText(step.name, { origin: lot.originCountry, destination: lot.destinationCountry }),
      unchecked,
    };
  };

  /*
   * Every button an item in a lot has - its own presses and the lot's moves -
   * in the order they happen, so the card lays them out one after another.
   */
  const serialFor = (
    order: (typeof orders)[number],
    lot: Awaited<ReturnType<typeof repository.getLot>>,
  ) => {
    if (!lot || isDirect(order)) return null;
    const route = routeOf(lot);
    return serialButtons(
      withReceivedAs(route.steps, order.receivedAs), currentStepOf(lot), ticksOf(order),
      { origin: lot.originCountry, destination: lot.destinationCountry },
    ).map((button) => (button.kind === 'lot' && !button.done
      ? { ...button, gated: uncheckedIn(lot.id, route.steps, button.to) > 0 }
      : button));
  };

  const row = (order: (typeof orders)[number]) => {
    const lot = inLot(order) ? lots.get(order.lotId) ?? null : null;
    const listing = listings.get(order.listingId);
    const photo = listing?.photos.find((entry) => entry.isPrimary) ?? listing?.photos[0] ?? null;
    const { paidMinor, outstandingMinor, creditMinor } = money(order);
    const actions = actionsFor(order, storeId);
    return {
      ...buttonsFor(order, lot, listing?.lotRouteId ? routes.get(listing.lotRouteId) ?? null : null),
      photoUrl: photo?.url ?? null,
      /** The things it carries, each with its place in that photo, for the item list and its count. */
      lines: orderLines(order, listing),
      /** Bought from a private deal made in a chat. */
      privateDeal: order.privateDeal === true,
      paidMinor,
      outstandingMinor,
      creditMinor,
      /** Shipping still to be charged, once this can be sent, and what is due when only shipping is. */
      shippingToComeMinor: shippingToComeMinor(order),
      shippingOwedMinor: shippingOwedMinor(order),
      id: order.id,
      listingId: order.listingId,
      itemName: order.itemName,
      quantity: order.quantity,
      totalMinor: orderTotalMinor(order),
      currency: order.currency,
      buyer: buyers.get(order.buyerId) ?? personRef(null),
      /* Who, to open the customer card from the orders list, and where it goes. */
      buyerId: order.buyerId,
      shipTo: order.shipTo ?? null,
      paymentStatus: order.paymentStatus,
      status: order.status,
      claim: claimForList(order),
      /** Earlier payments on this order the seller said never arrived: the deny form's default follows it. */
      claimsDenied: (order.pastClaims ?? []).filter((past) => past.decision === 'denied').length,
      /** Nothing paid on it yet, so a denial decides whether the item stays reserved. */
      firstMoney: order.status === 'pending_payment' && !order.accepted && (order.payments ?? []).length === 0,
      createdAt: order.createdAt,
      /* Everything the order card shows, so one screen answers "where is this
         and what does it need" without opening anything. */
      holdState: order.hold.state,
      /** A domestic sale is in hand by definition: there is nothing to import. */
      inHand: isDirect(order),
      /** The courier and AWB it went out with, once dispatched. */
      shipment: order.shipment ?? null,
      /** The box it was packed in with this customer's other orders. */
      parcelId: order.parcelId ?? null,
      dispatchedAt: order.checkpoints?.dispatched ?? null,
      /** Closed by the seller while still owed money, and why. */
      closure: order.closure ? { reason: order.closure.reason, owedMinor: order.closure.owedMinor } : null,
      /** Closed by the community manager on its dispute. */
      managerClosure: order.managerClosure ? { round: order.managerClosure.round, byName: order.managerClosure.byName } : null,
      /** A cancelled order's money kept as the buyer's credit. */
      keptCreditMinor: keptCreditMinor(order),
      awaitingLot: awaitingLot(order),
      lotId: lot?.id ?? null,
      lotName: lot?.name ?? null,
      lotNumber: lot ? lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt) : null,
      /* A lot still behind its own first step is filling: the steps before
         that are each item's own presses, not somewhere the crate has been. */
      lotStep: lot
        ? currentStepOf(lot) < lotOffset(routeOf(lot))
          ? 'Filling'
          : renderStepText(routeOf(lot).steps[currentStepOf(lot)]?.name ?? '', { origin: lot.originCountry, destination: lot.destinationCountry }) || null
        : null,
      /** Bought on a pre-order, so the Orders list can keep a pre-order's buyers together. */
      preOrder: Boolean(listing?.preOrder),
      /**
       * Where this order is on its lot's route, counted over every step of
       * it - the same "step 3 of 6" the Studio, the lot and the buyer's
       * timeline count, so no two screens number one route differently.
       */
      routeStep: lot ? {
        at: itemStepOn(routeOf(lot), currentStepOf(lot), order.currentStep, ticksOf(order)),
        of: routeOf(lot).steps.length,
      } : null,
      /** The lot's next move, pressed from the order card - null once it cannot move further. */
      lotNext: lotNextFor(lot),
      /** The route's buttons and the lot's moves, in order - null when not in a lot. */
      serial: serialFor(order, lot),
      /** The press behind each pressed button: orders sharing one were pressed together, and are undone together. */
      pressTags: pressTagsOf(order),
      /** The buyer's latest "Not received yet", while it still has not reached them. */
      notReceived: !order.receivedAt ? order.notReceived?.[order.notReceived.length - 1] ?? null : null,
      /** The seller's go-ahead that this customer's parcel can ship. */
      readyAt: order.checkpoints?.ready_to_dispatch ?? null,
      /** Reached the destination, so it can be marked Ready to dispatch. */
      arrived: hasArrived(order, lot),
      /** Who works its lot, so the card offers the ready press and photo audiences that mean something. */
      lotCrew: lot ? {
        readyGate: readyGated(lot),
        supplier: Boolean(supplierIdOf(lot)),
        handler: Boolean(lot.handler?.handlerUserId),
        /** Who Ready to dispatch tells to send it, named on the button. */
        handlerName: lot.handler?.name || null,
      } : null,
      /** The grade it was sold as - MISB, MIB... - so the shop packs it as sold. */
      condition: order.condition,
      /** Photos of the piece on its way - the shop sees every one. */
      photos: order.photos ?? [],
      /** The one tick a seller makes from this screen. */
      chinaReceivedAt: order.checkpoints?.china_received ?? null,
      /** Ticked on the lot screen, not this one - read here so this screen's
       *  own Active/Completed split can tell without asking `order.status`,
       *  which a seller's tick deliberately never touches (see setCheckpoint
       *  in fulfilment-routes.ts). */
      deliveredAt: order.checkpoints?.delivered ?? null,
      /** The buyer said it arrived, or the window to say so closed: only then
       *  is a delivered order Completed. The seller's own tick never finishes it. */
      buyerSettled: buyerSettled(order),
      /** When the buyer last said it arrived, for the card's line. */
      receivedAt: order.receivedAt ?? null,
      /**
       * The route the item's template said a lot carrying it should travel.
       *
       * Pre-selected when the seller opens a lot from this order, which is
       * the last link in the chain a Quick Fill template sets up: pick the
       * template once, and the buyer's whole journey is configured.
       */
      lotRouteId: listing?.lotRouteId ?? null,
      accepted: order.accepted ?? false,
      cancelReason: order.cancelReason ?? null,
      reversal: order.reversal ?? null,
      /** From the one shared rule, so this card never offers a button the
       *  server would refuse. */
      canReject: actions.includes('reject'),
      canCancel: actions.includes('cancel'),
    };
  };

  // Two piles, because they need two different things from the seller.
  // Somebody who has said they paid is waiting on a yes or no about money.
  // Somebody who has only ordered is waiting to hear whether it can be served
  // at all - that used to be invisible here, so an order the shop could not
  // fill simply sat there and the buyer found out by never receiving anything.
  // A payment being reversed is waiting on the seller too, for as long as it
  // takes to record it.
  const waiting = orders
    .filter((order) =>
      (order.paymentStatus === 'claimed' || order.status === 'payment_reversal_pending')
      && !isCancelledLike(order.status))
    .sort((a, b) => (a.paymentClaim?.claimedAt ?? a.updatedAt).localeCompare(b.paymentClaim?.claimedAt ?? b.updatedAt));

  const placed = orders
    // The same rule that draws the Accept button, so an order or booking is in
    // this pile exactly when the seller has a yes or no to give on it.
    .filter((order) => actionsFor(order, storeId).includes('reject'))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  /*
   * Every extra payment a buyer has made in this shop, in one place.
   *
   * An overpayment lands on whichever order the payment happened to reach
   * last, which is no place to manage it from. Collected here with the
   * buyer's other orders that still owe something, so the seller can decide
   * in one step: send it back, move it onto one of those, or keep it for
   * whatever the buyer orders next. Settled ones drop off; one waiting on the
   * buyer to confirm a return stays, so it is not forgotten either.
   */
  const credits = orders.flatMap((order) => (order.credits ?? [])
    .filter((credit) => creditIsLive(credit) || credit.status === 'refund_pending' || credit.status === 'choosing')
    .map((credit) => ({
      orderId: order.id,
      itemName: order.itemName,
      currency: order.currency,
      buyer: buyers.get(order.buyerId) ?? personRef(null),
      creditId: credit.id,
      createdAt: credit.createdAt,
      origin: credit.origin ?? 'overpaid',
      reason: credit.reason ?? null,
      amountMinor: credit.amountMinor,
      refundedMinor: credit.refundedMinor,
      leftMinor: creditLeft(credit),
      status: credit.status,
      pendingRefund: credit.pendingRefund ?? null,
      storeCreditOfferMinor: credit.storeCreditOfferMinor ?? null,
      chosen: credit.chosen ?? null,
      refundDenials: credit.refundDenials?.length ?? 0,
      buyerDetails: payouts.get(order.buyerId) ?? null,
      detailsCheck: order.detailsCheck ?? null,
      /** A refund of this the buyer said never came, which the seller may dispute. */
      disputable: disputeSubjects(order, storeId).filter((entry) =>
        (credit.refundLog ?? []).some((logged) => entry.subject === `refund:${logged.id}`)),
      applications: credit.applications ?? [],
      targets: orders
        .filter((other) => other.id !== order.id && other.buyerId === order.buyerId
          && !isStopped(other.status) && other.placedAt !== null && other.paymentStatus !== 'claimed'
          && money(other).outstandingMinor > 0)
        .map((other) => ({ orderId: other.id, itemName: other.itemName, outstandingMinor: money(other).outstandingMinor })),
    })))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  /* Every refund this shop has ever sent, and every amount it moved onto
     another order instead - to whom, for what, and when - newest first. */
  const refundHistory = orders.flatMap((order) => (order.credits ?? []).flatMap((credit) => {
    const common = {
      orderId: order.id, itemName: order.itemName, currency: order.currency,
      buyer: buyers.get(order.buyerId) ?? personRef(null),
      origin: credit.origin ?? 'overpaid', reason: credit.reason ?? null,
    };
    return [
      ...(credit.refundLog ?? []).map((entry) => ({
        ...common, id: entry.id, kind: 'refund' as const, amountMinor: entry.amountMinor, at: entry.sentAt,
        reference: entry.reference, screenshotUrl: entry.screenshotUrl ?? null,
        status: entry.status, answeredAt: entry.answeredAt, movedTo: null, storeCreditMinor: entry.storeCreditMinor ?? null,
      })),
      ...(credit.applications ?? []).map((moved, at) => ({
        ...common, id: `${credit.id}-mv${at}`, kind: 'moved' as const, amountMinor: moved.amountMinor, at: moved.at,
        reference: null, screenshotUrl: null, status: 'received' as const, answeredAt: moved.at, movedTo: moved.itemName, storeCreditMinor: null,
      })),
    ];
  })).sort((a, b) => b.at.localeCompare(a.at));

  /* What a fresh refund could be started against: anything paid for that a
     cancellation or an earlier refund has not already claimed. */
  const refundable = orders
    .map((order) => {
      const reserved = (order.credits ?? [])
        .filter((credit) => credit.origin === 'cancelled' || credit.origin === 'manual' || credit.origin === 'offer')
        .reduce((sum, credit) => sum + credit.amountMinor, 0);
      return {
        orderId: order.id, itemName: order.itemName, currency: order.currency, createdAt: order.createdAt,
        buyer: buyers.get(order.buyerId) ?? personRef(null),
        buyerDetails: payouts.get(order.buyerId) ?? null,
        detailsCheck: order.detailsCheck ?? null,
        refundableMinor: Math.max(0, money(order).paidMinor - reserved),
      };
    })
    .filter((entry) => entry.refundableMinor > 0)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  /* The book: every open order, and the finished ones from the last ninety
     days unless the seller asks for all of history. A shop two years old drew
     a card - buttons, lot, route - for every sale it ever made on every visit.
     The money lists above still read the whole book: they are its record. */
  const allHistory = scoped || request.query.get('history') === 'all';
  const since = new Date(Date.now() - BOOK_DAYS * 86_400_000).toISOString();
  const inBook = (order: (typeof orders)[number]) => allHistory || !isFinished(order) || order.updatedAt >= since;
  const book = orders.filter(inBook);

  return json(200, {
    credits,
    refundHistory,
    refundable,
    waiting: waiting.map(row),
    placed: placed.map(row),
    /* Every purchase, newest first. The two piles above are the ones that
       need an answer; this is the shop's whole book, which is what the seller
       is actually working from - cancelled and turned-down orders included,
       so there is a record of them. */
    orders: [...book]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(row),
    /** Finished orders older than the window, left out until asked for. */
    olderCount: orders.length - book.length,
    /** True on a `?ids=` answer: these rows replace their own, and nothing else changed. */
    partial: scoped,
  });
}

/**
 * GET /api/me/sell/dashboard - the figures over the Sell tab, one card per tab,
 * and what is waiting on the shop.
 *
 * One read for every tab, so moving between Listings, Orders, Shipments and
 * Insights swaps the card at once rather than waiting on the server. The
 * "needs you" counts ride in the same answer: they are counted from the same
 * orders, listings and lots, and used to be a second request that read all
 * three again. A card is null where this person may not see that part of the
 * store.
 */
async function sellDashboard(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const storeId = request.query.get('store') ?? user.id;

  const owner = await repository.getUserById(storeId);
  if (!owner?.sellerProfile) return error(404, 'not_found', 'No such store.');
  const may = (permission: StorePermission) => storeId === user.id || can(owner, user.id, permission);
  const seesListings = may('listings');
  // Orders and money are the sales book's, which asks for admin.
  const seesOrders = may('admin');
  const seesMoney = may('analytics');
  const seesLots = may('lots') && await auth.requireCapability(request, ['sell']).then(() => true, () => false);
  if (!seesListings && !seesOrders && !seesMoney && !seesLots) {
    return error(403, 'forbidden', 'You cannot see that store’s work.');
  }

  const [figures, everyListing, lots, drafts] = await Promise.all([
    seesOrders || seesMoney || seesLots ? repository.listOrderFiguresForSeller(storeId) : Promise.resolve([]),
    // Every listing of theirs, not only those on sale: sold-out and expired
    // items are counted below, and the on-sale filter does the rest.
    repository.listListings({ sellerId: storeId, limit: 10_000, includeHidden: true }),
    seesLots ? repository.listLots({ sellerId: storeId, limit: 10_000 }) : Promise.resolve([]),
    seesListings ? repository.listListingDrafts(storeId) : Promise.resolve([]),
  ]);
  const listings = everyListing.filter((listing) => listing.status !== 'archived');

  const now = Date.now();
  const dayMs = 86_400_000;
  const monthAgo = new Date(now - 30 * dayMs).toISOString();
  const twoMonthsAgo = new Date(now - 60 * dayMs).toISOString();
  const placed = figures.filter((order) => isPlaced(order));
  const reserved = unitsAwaitingCheck(placed);
  // An "I paid" the shop has not confirmed is not takings yet.
  const sold = placed.filter((order) => countsAsSale(order) && order.status !== 'cancelled_reversed');
  const value = (order: (typeof figures)[number]) => order.quantity * order.unitPriceMinor;
  const recent = sold.filter((order) => order.createdAt >= monthAgo);
  const before = sold.filter((order) => order.createdAt >= twoMonthsAgo && order.createdAt < monthAgo);
  const active = placed.filter((order) => !isFinished(order));
  const onSale = listings.filter((listing) => listing.status === 'active' && !listing.unlisted && !isExpired(listing));
  const shelf = listings.filter((listing) => !listing.unlisted);
  /* Waiting on the shop: a payment to confirm, a reversal to make, an order to say yes to. */
  const waiting = seesOrders
    ? figures.filter((order) => !isFinished(order) && (
      ((order.paymentStatus === 'claimed' || order.status === 'payment_reversal_pending') && !isCancelledLike(order.status))
      || actionsFor(order, storeId).includes('reject')))
    : null;
  const ordersNoLot = figures.filter((order) => !isFinished(order) && awaitingLot(order)).length;
  const listingsNoLot = onSale.filter((listing) => !listing.lotId && listing.sourcing === 'import').length;

  // Fourteen days of takings, oldest first, for the Data card's line.
  const start = now - 13 * dayMs;
  const daily = Array.from({ length: 14 }, (_, index) => ({
    // India days, the same as the views chart beside it: an order at 1am IST is that day's, not yesterday's.
    date: indiaDay(start + index * dayMs), revenueMinor: 0,
  }));
  const dayOf = new Map(daily.map((day) => [day.date, day]));
  for (const order of sold) {
    const day = dayOf.get(indiaDay(order.createdAt));
    if (day) day.revenueMinor += value(order);
  }

  const unitsByListing = new Map<string, number>();
  for (const order of recent) unitsByListing.set(order.listingId, (unitsByListing.get(order.listingId) ?? 0) + order.quantity);
  const best = [...unitsByListing.entries()].sort((a, b) => b[1] - a[1])[0];
  const bestListing = best ? listings.find((listing) => listing.id === best[0]) : undefined;

  const views = listings.reduce((sum, listing) => sum + listing.viewCount, 0);
  const days30 = lastDays(30, new Date(now));
  // Items taken down since still had their views, and their orders are counted too.
  const views30 = everyListing.reduce((sum, listing) => sum + viewsBetween(listing.viewLog, days30[0]!, days30[days30.length - 1]!), 0);
  const revenue = recent.reduce((sum, order) => sum + value(order), 0);
  const profile = owner.sellerProfile;

  return json(200, {
    currency: listings[0]?.currency ?? 'INR',
    listings: seesListings ? {
      onSale: onSale.length,
      // Forms kept half-written, and any listing saved without being published.
      drafts: drafts.length + shelf.filter((listing) => listing.status === 'draft').length,
      // Not one a buyer's unchecked "I paid" is holding: that is reserved, and comes back if the money never came.
      soldOut: shelf.filter((listing) => listing.status === 'sold_out' && !isExpired(listing) && !reserved.has(listing.id)).length,
      expired: shelf.filter((listing) => listing.status !== 'draft' && isExpired(listing)).length,
      lowStock: onSale.filter((listing) => isLowStock(listing)).length,
      endingSoon: onSale.filter((listing) => expiresSoon(listing)).length,
      views,
      saves: listings.reduce((sum, listing) => sum + listing.likeCount, 0),
      best: bestListing ? { id: bestListing.id, title: bestListing.title, units: best![1] } : null,
    } : null,
    orders: seesOrders ? {
      open: active.length,
      unpaid: active.filter((order) => order.paymentStatus === 'unpaid' || order.paymentStatus === 'partially_paid').length,
      claimed: active.filter((order) => order.paymentStatus === 'claimed').length,
      inTransit: active.filter((order) => order.status === 'shipped' || Boolean(order.checkpoints?.dispatched)).length,
      delivered30: placed.filter((order) => (order.status === 'delivered' || Boolean(order.checkpoints?.delivered))
        && order.updatedAt >= monthAgo).length,
      cancelled30: placed.filter((order) => (isCancelledLike(order.status) || order.status === 'cancelled_reversed')
        && order.updatedAt >= monthAgo).length,
    } : null,
    shipments: seesLots ? {
      open: lots.filter((lot) => lot.status === 'open').length,
      moving: lots.filter((lot) => !lotIsDone(lot)).length,
      done: lots.filter((lot) => lotIsDone(lot)).length,
      ordersNoLot,
      listingsNoLot,
    } : null,
    /* What is waiting on the shop, on every tab. `answerSince` is when each
       one started waiting - a claim, or the order itself - so the tab can
       mark the ones that arrived since the seller last looked. */
    todo: {
      answer: waiting ? waiting.length : null,
      answerSince: waiting
        ? waiting.map((order) => order.paymentClaim?.claimedAt ?? order.placedAt ?? order.createdAt)
        : null,
      noLot: seesLots ? ordersNoLot : null,
      noLotListings: seesLots ? listingsNoLot : null,
      lowStock: seesListings ? onSale.filter((listing) => isLowStock(listing)).length : null,
      // Waitlist requests waiting for the seller to accept or reject.
      waitlist: seesListings
        ? (await shopWaitlist(repository, listings)).reduce((total, group) => total + group.waiting.length, 0)
        : null,
    },
    money: seesMoney ? {
      revenue30Minor: revenue,
      revenuePrev30Minor: before.reduce((sum, order) => sum + value(order), 0),
      orders30: recent.length,
      units30: recent.reduce((sum, order) => sum + order.quantity, 0),
      averageMinor: recent.length ? Math.round(revenue / recent.length / 100) * 100 : 0,
      // Orders per view over the same 30 days, as the Overview under it counts them.
      conversion: views30 > 0 ? recent.length / views30 : 0,
      daily,
    } : null,
    shop: may('admin') ? {
      followers: profile.followerCount,
      team: (profile.managers ?? []).length,
      tier: sellerTierOf(owner),
      setup: {
        photo: Boolean(profile.photoUrl),
        cover: Boolean(profile.coverUrl),
        bio: Boolean(profile.bio?.trim()),
        payment: Boolean(profile.payment?.upiId || profile.payment?.accountNumber),
      },
    } : null,
  });
}

/** How many days of finished orders the book carries before "Show older". */
const BOOK_DAYS = 90;

/** Delivered, or called off for good: nothing left for the seller to do on it. */
function isFinished(order: Pick<Order, 'status' | 'checkpoints'>): boolean {
  return order.status === 'rejected' || order.status === 'cancelled' || order.status === 'cancelled_reversed'
    || order.status === 'delivered' || Boolean(order.checkpoints?.delivered);
}

/** These orders of the shop's, and every other order in the lots they ride in. */
async function scopedOrders(repository: Repo, storeId: string, ids: readonly string[]): Promise<Order[]> {
  const picked = (await mapLimit(ids, 8, (id) => repository.getOrder(id)))
    .filter((order): order is Order => order !== null && order.sellerId === storeId && isPlaced(order));
  const lots = [...new Set(picked.filter(inLot).map((order) => order.lotId))];
  const mates = (await mapLimit(lots, 4, (lotId) => repository.listOrdersForLot(lotId))).flat();
  const byId = new Map<string, Order>();
  for (const order of [...picked, ...mates]) if (order.sellerId === storeId) byId.set(order.id, order);
  return [...byId.values()];
}

/**
 * GET /api/me/stores - every store this account may act in.
 *
 * Their own if they have opened one, plus any they have been given rights in.
 * The sell tab asks this first: with nothing here, the only thing to offer is
 * opening a store.
 */
async function myStores(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  const mine = await repository.getUserById(user.id);
  const stores: StoreAccess[] = [];

  if (mine?.sellerProfile) {
    const access = accessFor(mine, user.id);
    if (access) stores.push({ ...access, followers: mine.sellerProfile.followerCount ?? 0 });
  }

  // Stores that named this account as a manager, found by the database from
  // the membership list itself rather than by reading every store there is.
  for (const owner of await repository.listStoresManagedBy(user.id)) {
    if (owner.id === user.id) continue;
    const access = accessFor(owner, user.id);
    if (access) stores.push({ ...access, followers: owner.sellerProfile?.followerCount ?? 0 });
  }

  return json(200, { stores });
}

/**
 * POST /api/me/storefront/managers - add, change or remove someone.
 *
 * Only an admin may hand out access, and only the owner is beyond removal: a
 * store that can be left with nobody able to administer it is a store somebody
 * eventually locks themselves out of.
 */
async function updateManagers(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);

  let body: { storeId?: string; identifier?: string; permissions?: StorePermission[]; remove?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  const owner = await repository.getUserById(body.storeId ?? user.id);
  if (!owner?.sellerProfile) return error(404, 'not_found', 'No such store.');
  const existing = owner.sellerProfile.managers ?? [];
  // Anybody may take themselves off a team, whatever they were given to do on it.
  if (body.remove && body.identifier === user.id && user.id !== owner.id) {
    owner.sellerProfile.managers = existing.filter((entry) => entry.userId !== user.id);
    owner.updatedAt = new Date().toISOString();
    await repository.updateUser(owner);
    return json(200, { managers: [], left: true });
  }
  if (!can(owner, user.id, 'admin')) {
    return error(403, 'forbidden', 'Only a store admin can change who manages it.');
  }

  const identifier = typeof body.identifier === 'string' ? body.identifier.trim() : '';
  if (!identifier) return error(400, 'invalid_manager', 'Name the person by @username, email or phone.');

  // An @username names a person by their own handle; a shop's handle is not
  // somebody who can be handed rights.
  if (!body.remove) {
    const slow = await tooFast(user.id, 'staff_add');
    if (slow) return slow;
  }
  let member: Awaited<ReturnType<typeof repository.getUserById>>;
  if (identifier.startsWith('@')) {
    const found = await repository.getByHandle(identifier.slice(1).toLowerCase());
    if (found?.isStore) return error(400, 'invalid_manager', `@${identifier.slice(1)} is a shop. Add the person behind it by their own username.`);
    member = found?.user ?? null;
    if (!member) return error(404, 'not_found', `Nobody here is ${identifier}.`);
  } else {
    member = await repository.getUserByIdentifier(identifier) ?? await repository.getUserById(identifier);
    if (!member) return error(404, 'not_found', 'Nobody here with that email or phone.');
  }
  if (member.id === owner.id) {
    return error(400, 'invalid_manager', 'The owner already administers this store.');
  }

  const already = existing.find((entry) => entry.userId === member.id);
  if (body.remove) {
    owner.sellerProfile.managers = existing.filter((entry) => entry.userId !== member.id);
  } else {
    const permissions = (body.permissions ?? []).filter((value) => STORE_PERMISSIONS.includes(value));
    if (permissions.length === 0) {
      return error(400, 'invalid_manager', 'Give them at least one thing they may do.');
    }
    if (!already && await messagesBlocked(owner.id, member.id, repository)) {
      return error(403, 'blocked', 'They are not taking messages from your shop, so you cannot add them.');
    }
    owner.sellerProfile.managers = [
      ...existing.filter((entry) => entry.userId !== member.id),
      // Changing what they may do is not joining again: they keep the day they joined.
      { ...managerEntry(member.id, member.displayName, permissions, user.id), ...(already ? { addedAt: already.addedAt, addedBy: already.addedBy } : {}) },
    ];
  }

  owner.updatedAt = new Date().toISOString();
  const saved = await repository.updateUser(owner);
  if (!body.remove && !already) {
    await notify(repository, [member.id], {
      kind: 'service_store',
      title: `You were added to ${owner.sellerProfile.storefrontName}`,
      body: 'You can help run this shop from the Sell tab. Not you? Open it and tap Leave this shop.',
      link: `/services/manage/${encodeURIComponent(owner.id)}`,
    }, { except: user.id });
  }
  return json(200, { managers: saved.sellerProfile?.managers ?? [] });
}

/**
 * POST /api/me/storefront/orders - open, pause (1-3 days) or stop the shop.
 *
 * Body: { storeId?, state: 'open' | 'paused' | 'stopped', days? }. An admin's
 * decision, as the payment details are: it decides whether money comes in.
 */
async function setOrderStatus(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);

  let body: { storeId?: string; state?: ShopOrderState; days?: number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (!body.state || !SHOP_ORDER_STATES.includes(body.state)) {
    return error(400, 'invalid_state', 'Choose open, paused or stopped.');
  }

  const repository = await getRepository();
  const owner = await repository.getUserById(body.storeId ?? user.id);
  if (!owner?.sellerProfile) return error(404, 'not_found', 'No such store.');
  if (!can(owner, user.id, 'admin')) {
    return error(403, 'forbidden', 'Only a store admin can open or close the shop.');
  }

  owner.sellerProfile.orderStatus = nextShopStatus(body.state, body.days);
  owner.updatedAt = new Date().toISOString();
  const saved = await repository.updateUser(owner);
  return json(200, { orderStatus: shopStatusOf(saved.sellerProfile?.orderStatus) });
}

/**
 * GET /api/shops/{id}/pulse - what a shop page keeps current while it is open:
 * the follower count and whether the shop is taking orders. Small on purpose,
 * because an open page asks for it every few seconds.
 */
async function shopPulse(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_id', 'A shop id is required.');
  const repository = await getRepository();
  const [card] = await repository.listSellerCardsByIds([id]);
  if (!card?.sellerProfile) return error(404, 'not_found', 'No such shop.');
  const owner = await repository.getUserById(id);
  const followerCount = owner
    ? await realFollowerCount(repository, owner, true).catch(() => card.sellerProfile!.followerCount ?? 0)
    : card.sellerProfile.followerCount ?? 0;
  return json(200, {
    followerCount,
    orderStatus: shopStatusOf(card.sellerProfile.orderStatus),
  });
}

export const orderStatusRoute = handler(setOrderStatus);
export const shopPulseRoute = handler(shopPulse);
export const myStoresRoute = handler(myStores);
export const updateManagersRoute = handler(updateManagers);
export const storefrontRoute = handler(getStorefront);
export const updateStorefrontRoute = handler(updateStorefront);
export const storefrontPhotoRoute = handler(uploadStorefrontPhoto);
export const regionGuessRoute = handler(regionGuess);
export const salesRoute = handler(sales);
export const sellDashboardRoute = handler(sellDashboard);

const anon = { authLevel: 'anonymous' } as const;

app.http('me-storefront', { ...anon, methods: ['GET'], route: 'me/storefront', handler: storefrontRoute });
app.http('me-storefront-save', { ...anon, methods: ['POST'], route: 'me/storefront/save', handler: updateStorefrontRoute });
app.http('me-region-guess', { ...anon, methods: ['GET'], route: 'me/region-guess', handler: regionGuessRoute });
app.http('me-storefront-photo', { ...anon, methods: ['POST'], route: 'me/storefront/photo', handler: storefrontPhotoRoute });
/**
 * GET /api/me/payouts?store=&days= - the shop's money: held, released, direct.
 *
 * Owner or a manager with `admin`, the same right that answers payments.
 */
async function payouts(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const storeId = request.query.get('store') ?? user.id;
  if (storeId !== user.id) {
    const owner = await repository.getUserById(storeId);
    if (!owner || !can(owner, user.id, 'admin')) {
      return error(403, 'forbidden', 'You do not have rights to see this shop\'s money.');
    }
  }
  const days = Math.min(365, Math.max(1, Math.round(Number(request.query.get('days') ?? 30)) || 30));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const orders = await repository.listOrdersForSeller(storeId);
  const summary = payoutsOf(orders, since);
  const people = await repository.listUsersByIds([...new Set([...summary.held, ...summary.disputed, ...summary.released].map((row) => row.buyerId))]);
  const names = Object.fromEntries(people.map((person) => [person.id, person.displayName]));
  return json(200, { days, ...summary, buyers: names });
}
export const payoutsRoute = handler(payouts);

app.http('me-sales', { ...anon, methods: ['GET'], route: 'me/sales', handler: salesRoute });
app.http('me-payouts', { ...anon, methods: ['GET'], route: 'me/payouts', handler: payoutsRoute });
app.http('me-sell-dashboard', { ...anon, methods: ['GET'], route: 'me/sell/dashboard', handler: sellDashboardRoute });
app.http('me-storefront-orders', { ...anon, methods: ['POST'], route: 'me/storefront/orders', handler: orderStatusRoute });
app.http('shop-pulse', { ...anon, methods: ['GET'], route: 'shops/{id}/pulse', handler: shopPulseRoute });
app.http('me-stores', { ...anon, methods: ['GET'], route: 'me/stores', handler: myStoresRoute });
app.http('me-store-managers', { ...anon, methods: ['POST'], route: 'me/storefront/managers', handler: updateManagersRoute });
