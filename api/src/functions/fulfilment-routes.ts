import { randomUUID } from 'node:crypto';
import { orderCostMinor } from '../profit-book.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { ORDER_CHECKPOINTS, type OrderCheckpoint } from '../../../shared/enums.js';
import { byCustomer, tally } from '../../../shared/board.js';
import { hasAnyCapability } from '../../../shared/capabilities.js';
import { can } from '../../../shared/stores.js';
import { TAGGED_ROLES, crewMayPress, crewSlots, hasArrived, photosFor, readyGated, supplierIdOf, withPhotoLines, type CrewRole } from '../../../shared/services.js';
import { preLotRouteOf } from '../../../shared/templates.js';
import {
  LOT_NAME_MAX, atSellerYet, coarseStage, currentStepOf, lotEndIndex, lotNo, lotNumberFrom, normaliseSteps,
  itemStepOn, joinIndexOf, lotOffset, renderStepText, routeJoinsLot, routeOf, stepTickKey, triggeredStep,
  type LotRoute, type RouteStep, type StageIcon, type StepSide, type StepTrigger, ticksOf
} from '../../../shared/routes.js';
import { tagOldWarehouse } from '../../../shared/route-words.js';
import { COUNTRIES } from '../../../shared/countries.js';
import { cleanLotCosts } from '../../../shared/lot-costs.js';
import { UNDO_EXPIRED, canUndo, undoTag, withoutUndo, type UndoTag } from './undo.js';
import { sameDoor } from '../../../shared/shipping.js';
import { cleanAudience, removePhotos, showToBuyer, storeOrderPhoto, type AfterSave } from './step-photos.js';
import { withdrawNotices } from './undo.js';
import { RECEIVED_AS_MAX, ladderBeforeLot, withButtons, withReceivedAs } from '../../../shared/buttons.js';
import { buyerSettled, canJoinLot, daysFrom, isCancelledLike, isStopped, itemsIn, statusBeforeSent } from '../../../shared/orders.js';
import {
  AWAITING_LOT_ID, LOT_CLOSED_MESSAGE, asBuyerSees, awaitingLot, furthestStage, inLot, isPendingUndo, lotIsDone, lotPhase, settledHistory, stagesFor,
} from '../../../shared/fulfilment.js';
import type { Listing, Lot, LotCrewSettings, LotSupplier, Order, OrderPhoto, StageEvent, User } from '../../../shared/models.js';
import { releaseWindow } from '../../../shared/preorder.js';
import { dueBy } from '../../../shared/delivery-eta.js';
import { slipRefundOpen } from './preorder.js';
import { AuthError } from '../auth/errors.js';
import { getAuthService } from '../auth/index.js';
import { bookingFor, forwarderWorks } from '../service-access.js';
import { tellCrew, tellForwarders } from '../forwarder-news.js';
import { getRepository } from '../data/index.js';
import { mapLimit } from '../data/lot-view.js';
import {
  afterDelivered, deliver, dropFromCollection, isDeliveryLocked, lockedReason, syncLotDelivery, undeliver,
} from '../delivery.js';
import { autoReleaseDays } from '../settings.js';
import { offersAffiliate } from '../affiliate.js';
import { linkDiscountMinor } from '../../../shared/affiliate.js';
import { storeTag } from '../../../shared/storefront.js';
import { notify, notifyBuyers, orderNames } from './notify.js';
import { gistOf } from '../../../shared/notifications.js';
import { messageFromShop } from './message-routes.js';
import { threadIdFor } from '../../../shared/handles.js';
import { personVoice, shopVoice } from '../voices.js';
import { orderMoney, rupees } from '../../../shared/payments.js';
import { receiveFirst, readyToSend, receivedNotice, shippingDueWords, syncShippingDue } from '../shipping-due.js';
import { error, handler, json } from './http.js';

/** What to write on the timeline when a checkpoint is ticked. */
const CHECKPOINT_EVENT_TEXT: Record<OrderCheckpoint, string> = {
  china_received: 'Received at the international warehouse.',
  china_packed: 'Packed at the international warehouse.',
  india_received: 'Received at the India warehouse.',
  ready_to_dispatch: 'Ready to dispatch.',
  packed: 'Packed.',
  dispatched: 'Dispatched to the buyer.',
  delivered: 'Delivered.',
};

/**
 * Which rung a checkpoint's note belongs under.
 *
 * A lot's own route reliably tags its steps with the checkpoint that reaches
 * them (`trigger`), so that lookup works there. The built-in pre-lot route
 * does not - it is two fixed steps with no triggers at all, and the second
 * one simply *is* "received at the warehouse" by construction, the same way
 * `beforeReached` below already assumes. A custom pre-lot route from a
 * template can go either way, so the trigger is tried first regardless.
 */
function stepForCheckpoint(
  steps: RouteStep[], checkpoint: OrderCheckpoint, order: Pick<Order, 'lotId'>,
): RouteStep | undefined {
  return steps.find((step) => step.trigger === checkpoint)
    ?? (!inLot(order) && checkpoint === 'china_received' ? steps.at(-1) : undefined);
}

/**
 * The route steps an order is worked along: its lot's, or - before it has a
 * lot - the before-lot half of the route its listing chose.
 */
export async function routeStepsOf(
  repository: Awaited<ReturnType<typeof getRepository>>,
  order: Order,
  lot: Lot | null,
): Promise<RouteStep[]> {
  if (lot) return routeOf(lot).steps;
  const listing = await repository.getListing(order.listingId);
  const template = listing?.lotRouteId ? await repository.getRoute(order.sellerId, listing.lotRouteId) : null;
  return ladderBeforeLot(order, template).steps;
}

/**
 * Seller-side shipment lots.
 *
 * A lot groups the items a seller is moving in one consignment. Buyers never
 * see one: advancing a lot's stage appends an event to every order inside it,
 * and the buyer reads that from their own order.
 */

/** GET /api/me/lots - the seller's own lots, with what's in each. */
/**
 * Everything about a lot that is a description of it rather than a movement.
 *
 * Shared by create and edit so the two cannot drift: a field you can set when
 * opening a lot is a field you can correct afterwards, which is the whole
 * point of keeping them together.
 */
interface LotDetailsBody {
  name?: string;
  description?: string;
  origin?: string;
  originCountry?: string;
  destinationCountry?: string;
  estimatedDispatchAt?: string | null;
  supplierName?: string;
  /** Their account here, by handle. Empty clears the tag and keeps the name. */
  supplierHandle?: string;
  supplierContact?: string;
  supplierReference?: string;
  /** The run's shared costs (freight, duty, fee, packing, last mile) and how to split them. */
  costs?: unknown;
}

const BAD_DISPATCH_DATE = 'Pick the date it should leave from the calendar.';

/** When a lot should leave, as a real date; null for none, undefined for something that is not one. */
function dispatchDate(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const at = typeof value === 'string' && value.length <= 40 ? Date.parse(value) : NaN;
  const year = new Date(at).getUTCFullYear();
  return year >= 2000 && year <= 2100 ? new Date(at).toISOString() : undefined;
}

/** Null unless a supplier was actually named; a contact alone is not one. */
function supplierFrom(body: LotDetailsBody, supplierUserId?: string | null): LotSupplier | null {
  const name = body.supplierName?.trim();
  if (!name && !supplierUserId) return null;
  return {
    name: name || '',
    contact: body.supplierContact?.trim() || null,
    reference: body.supplierReference?.trim() || null,
    supplierUserId: supplierUserId ?? null,
  };
}

/**
 * The account behind a handle somebody typed, or a refusal.
 *
 * `null` for an empty field, which means "no account behind this name" rather
 * than an error: naming a supplier who is not here is the common case.
 */
async function userForHandle(
  handle: string | undefined,
  repository: Awaited<ReturnType<typeof getRepository>>,
): Promise<{ id: string | null; missing: string | null; shop?: boolean }> {
  const wanted = handle?.trim().replace(/^@/, '');
  if (!wanted) return { id: null, missing: null };
  const found = await repository.getByHandle(wanted);
  if (!found) return { id: null, missing: wanted };
  // A shop is not a person who can pack a crate or open a parcel: the crew is
  // tagged by their own handle, which is what their My services hangs off.
  if (found.isStore) return { id: null, missing: wanted, shop: true };
  return { id: found.user.id, missing: null };
}

/** The refusal for a handle that could not be tagged. */
function untaggable(tagged: { missing: string | null; shop?: boolean }) {
  return tagged.shop
    ? error(400, 'not_a_person', `@${tagged.missing} is a shop. Tag the person by their own handle.`)
    : error(404, 'not_found', `Nobody here goes by @${tagged.missing}.`);
}

/**
 * PATCH-ish update of a lot's details.
 *
 * Only the keys present in the body are touched, so editing the origin cannot
 * silently blank the supplier. The name is the one field that cannot be cleared:
 * it is how the seller finds the lot again.
 */
async function updateLotDetails(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const lotId = request.params.id;
  if (!lotId) return error(400, 'invalid_lot', 'A lot id is required.');

  let body: LotDetailsBody;
  try {
    body = (await request.json()) as LotDetailsBody;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  // Their own, or one of a shop whose lots they work: never another seller's.
  const lot = await workableLot(repository, user.id, lotId);
  if (!lot) return error(404, 'not_found', 'No such lot.');
  const before = structuredClone(lot);

  if (body.name !== undefined) {
    const name = (body.name ?? '').trim();
    if (!name) return error(400, 'invalid_lot', 'A lot needs a name you will recognise.');
    // Older, longer names stand until they are changed.
    if (name !== lot.name && name.length > LOT_NAME_MAX) return error(400, 'invalid_lot', `Keep the lot's name to ${LOT_NAME_MAX} characters.`);
    lot.name = name;
  }
  if (body.description !== undefined) lot.description = (body.description ?? '').trim();
  if (body.origin !== undefined) lot.origin = (body.origin ?? '').trim();
  if (body.originCountry !== undefined) {
    const value = (body.originCountry ?? '').trim();
    if (value && !COUNTRIES.includes(value)) return error(400, 'invalid_lot', 'Pick a country from the list.');
    lot.originCountry = value || undefined;
  }
  if (body.destinationCountry !== undefined) {
    const value = (body.destinationCountry ?? '').trim();
    if (value && !COUNTRIES.includes(value)) return error(400, 'invalid_lot', 'Pick a country from the list.');
    lot.destinationCountry = value || undefined;
  }
  if (body.estimatedDispatchAt !== undefined) {
    const when = dispatchDate(body.estimatedDispatchAt);
    if (when === undefined) return error(400, 'invalid_lot', BAD_DISPATCH_DATE);
    lot.estimatedDispatchAt = when;
  }
  // The supplier moves as a unit: naming one sets it, clearing the name drops it.
  if (body.supplierName !== undefined || body.supplierHandle !== undefined) {
    const tagged = await userForHandle(body.supplierHandle, repository);
    if (tagged.missing) return untaggable(tagged);
    lot.supplier = supplierFrom(
      { ...body, supplierName: body.supplierName ?? lot.supplier?.name },
      tagged.id ?? (body.supplierHandle === undefined ? lot.supplier?.supplierUserId ?? null : null),
    );
  }

  if (body.costs !== undefined) {
    const costs = cleanLotCosts(body.costs, new Date().toISOString());
    if (!costs) return error(400, 'invalid_lot', 'Costs must be amounts of zero or more.');
    lot.costModel = { ...lot.costModel, ...costs };
  }

  lot.updatedAt = new Date().toISOString();
  const saved = await repository.updateLot(lot);
  await tellCrew(repository, before, saved, user.id);
  return json(200, { lot: saved });
}

/** Cancelled, turned down, or cancelled and refunded: listed, never counted. */
const countsAsOrder = (order: Pick<Order, 'status'>) =>
  order.status !== 'cancelled' && order.status !== 'rejected' && order.status !== 'cancelled_reversed';

async function myLots(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();

  // A manager works the shop's consignments, not their own, where the shop has
  // granted them that.
  const sellerId = await lotsStoreFor(request, user, request.query.get('store') ?? undefined);
  if (!sellerId) return error(403, 'forbidden', 'You cannot work the lots in that store.');

  /* Three reads for the whole shop rather than two per lot: every lot, every
     order and every listing, grouped here. A shop with thirty lots used to cost
     sixty-one queries to draw this screen. */
  const [lots, allOrders, allListings] = await Promise.all([
    repository.listLots({ sellerId }),
    repository.listOrdersForSeller(sellerId),
    repository.listListings({ sellerId, includeHidden: true, limit: 10_000 }),
  ]);
  const ordersByLot = groupBy(allOrders, (order) => order.lotId);
  const listingsByLot = groupBy(allListings, (listing) => listing.lotId);

  const withContents = lots.map((lot) => {
    const listings = listingsByLot.get(lot.id) ?? [];
    /* A cancelled or turned-down order is still listed in the lot, but it is
       not an order anybody is sending: it is not counted. */
    const orders = (ordersByLot.get(lot.id) ?? []).filter(countsAsOrder);
    return {
      lot,
      listingCount: listings.length,
      orderCount: orders.length,
      unitCount: orders.reduce((sum, order) => sum + itemsIn(order), 0),
      weightGrams: orders.reduce((sum, o) => sum + o.quantity * o.unitWeightGrams, 0),
      valueMinor: orders.reduce((sum, o) => sum + o.quantity * o.unitPriceMinor, 0),
      // The packing tally, off the orders already in hand. Managing a lot
      // and tracking one were two screens asking for the same rows twice;
      // this is the same answer at no extra cost.
      tally: tally(orders),
      /* Delivered, but the buyer has not said so yet and the window to say it
         is still open: a lot with any of these is not a completed lot. */
      ...(() => {
        const waiting = orders.filter((order) =>
          (order.status === 'delivered' || order.status === 'shipped' || Boolean(order.checkpoints?.delivered))
          && !buyerSettled(order));
        /* People, not orders: one buyer with two orders is one buyer to hear from. */
        return { awaitingBuyers: new Set(waiting.map((order) => order.buyerId)).size, awaitingOrders: waiting.length };
      })(),
    };
  });

  // Most recently touched first: the lot that just moved is the lot being
  // worked. Creation order would put a quiet old one above it.
  withContents.sort((a, b) => (a.lot.updatedAt < b.lot.updatedAt ? 1 : -1));

  // Listings on sale and not yet in any lot: the seller's to-do list.
  /* Only imports: an item shipping from the shelf never needs a lot, and
     listing it here made a seller think something was wrong with it. */
  const unassigned = allListings.filter((l) =>
    l.status === 'active' && !l.unlisted && l.lotId === null && l.sourcing === 'import');
  /* Sold, bound for a lot, and in none - the orders actually waiting on the
     seller, which is what the Lots screen asks them to act on. */
  const awaitingOrders = allOrders.filter((order) =>
    order.lotId === AWAITING_LOT_ID && canJoinLot(order)).length;
  return json(200, { lots: withContents, unassigned, awaitingOrders });
}

/** Rows grouped by a key, in the order they came. */
function groupBy<T, K>(rows: readonly T[], keyOf: (row: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** POST /api/lots - open a new shipment lot. */
/**
 * What opening a lot needs to know.
 *
 * Shared by `POST /api/lots` and by the Orders screen, which opens a lot and
 * puts one order in it in a single move - so the rules about what a lot is
 * when it is created live in one place rather than in two that drift.
 */
export interface NewLotBody {
  name?: string;
  description?: string;
  origin?: string;
  /** Required: the two countries this lot travels between, e.g. "China" -> "India". */
  originCountry?: string;
  destinationCountry?: string;
  estimatedDispatchAt?: string | null;
  supplierName?: string;
  /** Their account here, by handle. Empty clears the tag and keeps the name. */
  supplierHandle?: string;
  supplierContact?: string;
  supplierReference?: string;
  forwarderUserId?: string;
  forwarderName?: string;
  forwarderContact?: string;
  /** A saved template to travel, or steps written here and now. */
  routeId?: string;
  routeName?: string;
  routeSteps?: {
    id?: string; name?: string; description?: string; side?: StepSide; trigger?: StepTrigger;
    stageId?: string; stageName?: string; stageIcon?: string; locked?: boolean; forward?: boolean;
  }[];
  /** Who gets it out when it lands. The supplier is named above. */
  handlerUserId?: string;
  /** The handler's handle here, tagged as the supplier's is. */
  handlerHandle?: string;
  handlerName?: string;
}

/** Either the new lot, or the refusal to return to the caller. */
export type LotOrRefusal =
  | { lot: Lot; refusal: null }
  | { lot: null; refusal: { status: number; code: string; message: string } };

export async function buildLot(
  userId: string,
  body: NewLotBody,
  repository: Awaited<ReturnType<typeof getRepository>>,
  /** Who is opening it, when that is somebody on the shop's team. */
  openedBy: string = userId,
): Promise<LotOrRefusal> {
  const refuse = (status: number, code: string, message: string): LotOrRefusal =>
    ({ lot: null, refusal: { status, code, message } });

  // Required: the name is how a shop tells its lots apart at a glance; the
  // number beside it is only the tiebreak.
  const name = body.name?.trim();
  if (!name) return refuse(400, 'invalid_lot', 'Give this lot a name.');
  if (name.length > LOT_NAME_MAX) return refuse(400, 'invalid_lot', `Keep the lot's name to ${LOT_NAME_MAX} characters.`);

  const originCountry = body.originCountry?.trim();
  const destinationCountry = body.destinationCountry?.trim();
  if (!originCountry || !destinationCountry) {
    return refuse(400, 'invalid_lot', 'Pick where this lot is coming from and going to.');
  }
  if (!COUNTRIES.includes(originCountry) || !COUNTRIES.includes(destinationCountry)) {
    return refuse(400, 'invalid_lot', 'Pick a country from the list.');
  }

  /* The ladder this lot travels, settled before anything is written: a lot
     created against a template that turns out not to exist should not exist
     either, tracking whatever the fallback happened to be. */
  // Required: a lot's route is its buyers' tracking, so none opens without one.
  if (!body.routeId && !(body.routeSteps && body.routeSteps.length > 0)) {
    return refuse(400, 'route_required', 'Pick a route for this lot: one of yours, a new one, or a sample.');
  }
  let route: LotRoute;
  if (body.routeId) {
    const template = await repository.getRoute(userId, body.routeId);
    if (!template) return refuse(404, 'not_found', 'No such route.');
    if (!routeJoinsLot(template)) {
      return refuse(400, 'invalid_route', 'That route never joins a lot - it is for items shipped one by one. Pick a route with steps in the lot.');
    }
    // A copy, so editing the template later cannot rewrite this lot's
    // timeline under a buyer who has been reading it for three weeks.
    // Given its buttons on the way in, so a template saved before they were
    // handed out still travels with them in order.
    route = { routeId: template.id, name: template.name, steps: withButtons(template.steps) };
  } else {
    // The same ceiling a saved route has: the lot carries every step in one document.
    if (!Array.isArray(body.routeSteps) || body.routeSteps.length > 40) {
      return refuse(400, 'invalid_route', 'A route can have at most 40 steps.');
    }
    const steps = normaliseSteps(
      body.routeSteps!.map((step) => ({ ...step, stageIcon: step.stageIcon as StageIcon | undefined })),
    );
    if (steps.length < 2) return refuse(400, 'invalid_route', 'A route needs at least two steps.');
    route = { routeId: null, name: body.routeName?.trim().slice(0, 80) || 'Route', steps: withButtons(steps) };
  }

  const now = new Date().toISOString();
  /* A lot number is four characters of the id, so two of one shop's lots
     could share one - about even odds by its three-hundredth lot. Drawn
     again until it is the only one in the shop, since it is what the seller,
     the forwarder and every buyer say out loud. */
  const taken = new Set((await repository.listLots({ sellerId: userId, limit: 10_000 }))
    .map((existing) => lotNo(existing.lotNumber) ?? lotNumberFrom(existing.id, existing.createdAt)));
  let id = `lot_${randomUUID().slice(0, 12)}`;
  for (let tries = 0; tries < 50 && taken.has(lotNumberFrom(id, now)); tries += 1) {
    id = `lot_${randomUUID().slice(0, 12)}`;
  }
  const lotNumber = lotNumberFrom(id, now);
  /*
   * A new lot has not taken any of its own steps yet.
   *
   * It used to open at step zero, which on any route with a pre-lot half is a
   * step that happens to one item - so a crate nobody had touched claimed the
   * first parcel's order had been placed. It opens one short of its own first
   * step instead: open, filling, nothing dispatched.
   */
  const opensAt = Math.max(0, lotOffset(route) - 1);
  /* Its coarse stage is the beginning, not whatever the step it sits above
     happens to mean. `currentStep` says where on the ladder it is; `stage` is
     the one-word summary older screens read, and the summary of a lot nobody
     has dispatched is that it is being ordered. */
  const opensAs = coarseStage(route, 0);

  /* The two people who work it, named up front rather than found later on a
     different screen: naming them is part of opening a lot, and a form that
     asks afterwards is a form most sellers never come back to. */
  const tagRefusal = (tagged: { missing: string | null; shop?: boolean }) => tagged.shop
    ? refuse(400, 'not_a_person', `@${tagged.missing} is a shop. Tag the person by their own handle.`)
    : refuse(404, 'not_found', `Nobody here goes by @${tagged.missing}.`);
  const supplierTagged = await userForHandle(body.supplierHandle, repository);
  if (supplierTagged.missing) return tagRefusal(supplierTagged);
  const supplierTag: string | null = supplierTagged.id;
  let handlerNamed: Lot['handler'] = null;
  if (body.handlerUserId || body.handlerHandle?.trim() || body.handlerName?.trim()) {
    let handlerId = body.handlerUserId ?? null;
    if (body.handlerHandle?.trim()) {
      const tagged = await userForHandle(body.handlerHandle, repository);
      if (tagged.missing) return tagRefusal(tagged);
      handlerId = tagged.id;
    }
    const named = handlerId ? await repository.getUserById(handlerId) : null;
    if (handlerId && !named) {
      return refuse(404, 'not_found', 'No such account to handle this lot.');
    }
    const handlerName = body.handlerName?.trim()
      || named?.handlerProfile?.companyName || named?.displayName || '';
    if (handlerName) {
      handlerNamed = {
        handlerUserId: await handlerSeat(repository, userId, named),
        name: handlerName,
        contact: named?.handlerProfile?.contactPhone || named?.handlerProfile?.contactEmail || null,
        city: named?.handlerProfile?.cities[0] ?? null,
      };
    }
  }

  const leaves = dispatchDate(body.estimatedDispatchAt);
  if (leaves === undefined) return refuse(400, 'invalid_lot', BAD_DISPATCH_DATE);

  const lot: Lot = {
    id,
    sellerId: userId,
    name,
    lotNumber,
    route,
    currentStep: opensAt,
    handler: handlerNamed,
    description: body.description?.trim() ?? '',
    origin: body.origin?.trim() ?? '',
    originCountry,
    destinationCountry,
    supplier: supplierFrom(body, supplierTag),
    status: 'open',
    stage: opensAs,
    stageHistory: [
      {
        stage: opensAs,
        // No step: opening a lot is not one of the lot's steps, it is the
        // thing that has to happen before the first of them can.
        enteredAt: now,
        kind: 'note',
        note: 'Lot opened.',
        recordedBy: openedBy,
      },
    ],
    estimatedDispatchAt: leaves,
    // Either picked from the directory or typed in; both are the same shape.
    // A store named here is booked the way the store says; see `bookingFor`.
    forwarder: body.forwarderName
      ? {
          ...(await bookingFor(await getRepository(), body.forwarderUserId)),
          name: body.forwarderName,
          contact: body.forwarderContact ?? null,
          trackingReference: null,
        }
      : null,
    costModel: {
      currency: 'INR', goodsCostMinor: 0, freightMinor: 0, customsDutyMinor: 0,
      packagingMinor: 0, localShippingMinor: 0, totalWeightGrams: 0,
    },
    createdAt: now,
    updatedAt: now,
  };

  const opened = await repository.createLot(lot);
  await tellForwarders(repository, null, opened, openedBy);
  await tellCrew(repository, null, opened, openedBy);
  return { lot: opened, refusal: null };
}

async function createLot(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);

  let body: NewLotBody;
  try {
    body = (await request.json()) as NewLotBody;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  // A team member opens it in the shop they work for, not on their own account.
  const sellerId = await lotsStoreFor(request, user, request.query.get('store') ?? undefined);
  if (!sellerId) return error(403, 'forbidden', 'You cannot work the lots in that store.');
  const made = await buildLot(sellerId, body, repository, user.id);
  if (made.refusal) return error(made.refusal.status, made.refusal.code, made.refusal.message);
  return json(201, { lot: made.lot });
}

/**
 * Whether naming this person as a lot's handler gives them a seat on it.
 *
 * A seat shows them the lot's orders and buyers' names, so it goes only to
 * someone who signed up to handle parcels (a handler profile), the shop's
 * own staff, or the seller themself. Anyone else tagged keeps their name on
 * the lot as plain text - as an unbookable forwarder does - so a shop cannot
 * put strangers' work, or its buyers' names, in front of somebody who never
 * agreed to it.
 */
async function handlerSeat(
  repository: Awaited<ReturnType<typeof getRepository>>, sellerId: string, person: User | null,
): Promise<string | null> {
  if (!person) return null;
  if (person.id === sellerId || person.handlerProfile) return person.id;
  const seller = await repository.getUserById(sellerId);
  return seller && can(seller, person.id, 'lots') ? person.id : null;
}

/**
 * A lot this person may work: one of their own shop's, or one of a shop whose
 * team they are on with the right to open and move its lots. Null otherwise.
 */
export async function workableLot(repository: Awaited<ReturnType<typeof getRepository>>, userId: string, lotId: string): Promise<Lot | null> {
  const own = await repository.getLot(userId, lotId);
  if (own) return own;
  for (const owner of await repository.listStoresManagedBy(userId)) {
    if (owner.id === userId || !can(owner, userId, 'lots')) continue;
    const lot = await repository.getLot(owner.id, lotId);
    if (lot) return lot;
  }
  return null;
}

/** Loads a lot and refuses anyone who does not work it. The shop it belongs to is `lot.sellerId`; `userId` is who asked. */
export async function ownedLot(request: HttpRequest, lotId: string): Promise<{ lot: Lot; userId: string }> {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();
  const lot = await workableLot(repository, user.id, lotId);
  // Capability says "may sell"; ownership is the separate question.
  if (!lot) throw AuthError.forbidden('That lot is not yours.');
  return { lot, userId: user.id };
}

/** GET /api/lots/{id}/contents - the manifest: what is in this lot. */
async function lotContents(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot } = await ownedLot(request, id);
  const repository = await getRepository();

  const [listings, orders] = await Promise.all([
    repository.listListingsInLot(id),
    repository.listOrdersForLot(id),
  ]);

  // Who bought each item, because a manifest of anonymous rows is not something
  // a person can work from - and because the handler downstream gets the same
  // names, so the two screens agree about whose parcel is whose.
  const buyers = await repository.listUsersByIds([...new Set(orders.map((o) => o.buyerId))]);
  const byId = new Map(buyers.map((buyer) => [buyer.id, buyer]));
  // An order can travel in a lot its item was never put in: those items are read for their costs too.
  const inLotToo = new Set(listings.map((listing) => listing.id));
  const elsewhere = [...new Set(orders.map((order) => order.listingId))].filter((listingId) => !inLotToo.has(listingId));
  const costed = new Map([...listings, ...(elsewhere.length ? await repository.listListingsByIds(elsewhere) : [])]
    .map((listing) => [listing.id, listing]));
  const route = routeOf(lot);
  const step = currentStepOf(lot);

  return json(200, {
    lot,
    listings,
    orders,
    /** The ladder and where along it, resolved once for every screen that reads it. */
    route: {
      name: route.name,
      routeId: route.routeId,
      steps: route.steps,
      currentStep: step,
      /**
       * Where the lot's own half of the route starts.
       *
       * The lot's screen draws from here on: a lot never gets "received at the
       * warehouse", its items do. The items' own ladders still draw the whole
       * route, because an item travels both halves.
       */
      offset: lotOffset(route),
      /** Once the lot is with the seller, items are finished one at a time. */
      atSeller: atSellerYet(lot),
      lotNumber: lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt),
    },
    /** The lot's own history: every step it took and every note written on it. */
    history: lot.stageHistory,
    items: orders.map((order) => ({
      id: order.id,
      itemName: order.itemName,
      condition: order.condition,
      quantity: order.quantity,
      /** What everything on it cost the shop, as the profit book counts it; null while that is not known. */
      costMinor: orderCostMinor(order, costed.get(order.listingId)),
      status: order.status,
      buyerId: order.buyerId,
      buyerName: byId.get(order.buyerId)?.displayName ?? 'Unknown',
      buyerHandle: byId.get(order.buyerId)?.username ?? null,
      checkpoints: order.checkpoints ?? {},
      /** Every press, custom buttons included, keyed as the route's buttons are. */
      ticks: ticksOf(order),
      /** Its own word for where it was received, which renames that button. */
      receivedAs: order.receivedAs ?? null,
      /** The box it was packed in with the customer's other orders: they move on together. */
      parcelId: order.parcelId ?? null,
      /** Where this item is on the lot's route: the lot's, its own, or what it has done. */
      currentStep: itemStepOn(
        route, step, order.currentStep, ticksOf(order),
      ),
      /**
       * True only when the seller really did move this one away from the rest.
       *
       * Against where the item would be anyway - its buttons, and the lot when
       * the lot is carrying anything - rather than against the lot's raw
       * position, which while filling sits in the half of the route that
       * happens to one item at a time and made every new item look diverted.
       */
      ownStep: typeof order.currentStep === 'number'
        && order.currentStep !== itemStepOn(route, step, undefined, ticksOf(order)),
      /** Done travelling alone, and the lot has not moved: a real place to be. */
      waitingForLot:
        itemStepOn(route, step, order.currentStep, ticksOf(order)) === lotOffset(route) - 1
        && step < lotOffset(route)
        && lotOffset(route) < route.steps.length,
      history: order.stageHistory,
    })),
    /* Called-off orders stay on the manifest above but are not counted. */
    totals: {
      lines: orders.filter(countsAsOrder).length,
      units: orders.filter(countsAsOrder).reduce((sum, o) => sum + itemsIn(o), 0),
      weightGrams: orders.filter(countsAsOrder).reduce((sum, o) => sum + o.quantity * o.unitWeightGrams, 0),
      valueMinor: orders.filter(countsAsOrder).reduce((sum, o) => sum + o.quantity * o.unitPriceMinor, 0),
    },
  });
}

/** POST /api/lots/{id}/assign - tag listings into (or out of) this lot. */
async function assignToLot(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot } = await ownedLot(request, id);

  let body: { listingIds?: string[]; remove?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (!Array.isArray(body.listingIds) || body.listingIds.length === 0) {
    return error(400, 'invalid_request', 'Pick at least one listing.');
  }

  // Nothing new goes into a closed lot: it is reopened first, and its buyers told.
  if (!body.remove && lotIsDone(lot)) return error(409, 'lot_done', 'That lot is finished. Pick an open lot, or start a new one.');
  if (!body.remove && lot.status === 'filled') return error(409, 'lot_closed', LOT_CLOSED_MESSAGE);
  const repository = await getRepository();
  const changed = await repository.assignListingsToLot(
    lot.sellerId,
    body.listingIds,
    body.remove ? null : lot.id,
  );
  return json(200, { changed });
}

/**
 * POST /api/lots/{id}/delete - delete a lot the shop no longer wants.
 *
 * Only an empty one. Every item still in it is somebody's parcel with a
 * timeline, so it is moved to another lot first - the screen offers that -
 * and a lot something was delivered from stays as that item's record. Orders
 * called off while in it keep nothing worth a lot, and listings feeding it
 * stop feeding anything.
 */
async function deleteLot(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot, userId } = await ownedLot(request, id);
  const repository = await getRepository();
  const refused = await lotKeptBy(repository, lot);
  if (refused) return refused;
  await removeLot(repository, lot, userId);
  return json(200, { deleted: id });
}

/** Why this lot cannot be deleted, whoever asks - or null when nothing in it needs it. */
export async function lotKeptBy(repository: Awaited<ReturnType<typeof getRepository>>, lot: Pick<Lot, 'id'>) {
  const id = lot.id;
  // One called off goes nowhere, so it does not keep the lot.
  const orders = (await repository.listOrdersForLot(id)).filter((order) => !isStopped(order.status));
  const delivered = orders.filter((order) => order.status === 'delivered').length;
  if (delivered > 0) {
    return error(409, 'lot_delivered', delivered === 1
      ? 'An item in this lot has already been delivered, so the lot stays as its record.'
      : `${delivered} items in this lot have already been delivered, so the lot stays as their record.`);
  }
  if (orders.length > 0) {
    return json(409, {
      error: 'lot_not_empty',
      count: orders.length,
      message: orders.length === 1
        ? 'Move the item in this lot to another lot first, then delete it.'
        : `Move the ${orders.length} items in this lot to another lot first, then delete it.`,
    });
  }
  return null;
}

/** Deletes an empty lot: its listings stop feeding it, and everybody booked on it is told. */
export async function removeLot(repository: Awaited<ReturnType<typeof getRepository>>, lot: Lot, byUserId: string): Promise<void> {
  const feeding = await repository.listListingsInLot(lot.id);
  if (feeding.length > 0) await repository.assignListingsToLot(lot.sellerId, feeding.map((listing) => listing.id), null);
  await repository.deleteLot(lot.sellerId, lot.id);
  // A finished lot asks nothing more of them: only one still to be worked is news.
  if (lotIsDone(lot)) return;
  const gone: Lot = { ...lot, forwarder: null, handler: null, supplier: null };
  await tellForwarders(repository, lot.forwarder ?? null, gone, byUserId);
  await tellCrew(repository, lot, gone, byUserId);
}

/** POST /api/lots/{id}/tracking - record the forwarder's tracking reference. */
async function setTracking(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot, userId } = await ownedLot(request, id);

  let body: { trackingReference?: string; forwarderName?: string; forwarderContact?: string; forwarderUserId?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const name = body.forwarderName?.trim() || lot.forwarder?.name;
  if (!name) return error(400, 'invalid_request', 'Name the forwarder before adding tracking.');

  const repository = await getRepository();
  // Naming a different store here would skip its say in taking the lot, so a
  // change of store goes through the booking; this keeps whatever is booked.
  const switching = body.forwarderUserId && body.forwarderUserId !== lot.forwarder?.forwarderUserId;
  if (switching && lotIsDone(lot)) return error(409, 'lot_finished', 'This lot is finished, so its forwarder cannot be changed.');
  const updated = await repository.updateLot({
    ...lot,
    forwarder: {
      ...(lot.forwarder ?? {}),
      ...(switching ? await bookingFor(repository, body.forwarderUserId) : { forwarderUserId: lot.forwarder?.forwarderUserId ?? null }),
      name,
      contact: body.forwarderContact?.trim() ?? lot.forwarder?.contact ?? null,
      trackingReference: body.trackingReference?.trim() || null,
    },
    updatedAt: new Date().toISOString(),
  });
  await tellForwarders(repository, lot.forwarder ?? null, updated, userId);
  return json(200, { lot: updated });
}

/**
 * POST /api/lots/{id}/crew - who takes the lot when it lands.
 *
 * The forwarder is set with the tracking, because a tracking number without one
 * is meaningless, and the supplier is set with the supplier's own details. The
 * handler is neither: they are named when the lot is about to land, so they get
 * their own door rather than riding along with a field nobody fills in at the
 * same time.
 *
 * Naming somebody is not making them staff. It grants exactly one thing - the
 * screen for their half of the job on this lot and no other - which is why a
 * shop can hand one run to a friend with a warehouse without giving them the
 * shop.
 */
async function setCrew(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot, userId } = await ownedLot(request, id);

  let body: {
    handlerUserId?: string | null;
    /** Their handle here, tagged the way a supplier is: what gives them a screen. */
    handlerHandle?: string | null;
    handlerName?: string;
    handlerContact?: string;
    handlerCity?: string;
    /** Tick keys, or null to go back to the role's stock buttons. */
    supplierButtons?: string[] | null;
    handlerButtons?: string[] | null;
    handlerSeesPayment?: boolean;
    readyGate?: boolean;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  const next: Lot = { ...lot, updatedAt: new Date().toISOString() };

  // The handler moves as a unit, the way the supplier does: a name clears it,
  // and naming one from the directory carries their id so the lot turns up on
  // their own screen rather than only in the shop's notes.
  if (body.handlerName !== undefined || body.handlerUserId !== undefined || body.handlerHandle !== undefined) {
    // Tagged by handle, as the supplier is; an id still works for older callers.
    const tagged = await userForHandle(body.handlerHandle ?? undefined, repository);
    if (tagged.missing) return untaggable(tagged);
    // A blank handle keeps whoever is already tagged; only a name change or a
    // new handle moves the seat.
    const keep = body.handlerHandle === undefined || body.handlerHandle === null || body.handlerHandle.trim() === ''
      ? (body.handlerUserId === undefined ? lot.handler?.handlerUserId ?? null : body.handlerUserId)
      : null;
    const wantedId = tagged.id ?? keep;
    const named = wantedId ? await repository.getUserById(wantedId) : null;
    if (wantedId && !named) {
      return error(404, 'not_found', 'No such account to handle this lot.');
    }

    const name =
      body.handlerName?.trim()
      || named?.handlerProfile?.companyName
      || named?.displayName
      || '';

    const seat = await handlerSeat(repository, lot.sellerId, named);
    next.handler = name
      ? {
          handlerUserId: seat,
          name,
          contact:
            body.handlerContact?.trim()
            || named?.handlerProfile?.contactPhone
            || named?.handlerProfile?.contactEmail
            || null,
          city: body.handlerCity?.trim() || named?.handlerProfile?.cities[0] || null,
        }
      : null;
  }

  /* What the two of them may press and see. "Ready to dispatch" is never on
     the handler's side - the seller clears every customer - so a readyGate
     sent by an older screen changes nothing. */
  const crew: LotCrewSettings = { ...(lot.crew ?? {}) };
  delete crew.readyGate;
  if (typeof body.handlerSeesPayment === 'boolean') crew.handlerSeesPayment = body.handlerSeesPayment;
  for (const role of TAGGED_ROLES) {
    const field = role === 'supplier' ? 'supplierButtons' : 'handlerButtons';
    const wanted = body[field];
    if (wanted === undefined) continue;
    if (wanted === null) {
      delete crew[field];
      continue;
    }
    if (!Array.isArray(wanted) || wanted.some((key) => typeof key !== 'string')) {
      return error(400, 'invalid_buttons', 'Send the buttons as a list.');
    }
    const slots = new Set(crewSlots({ ...next, crew }, role).map((slot) => slot.key));
    const stray = wanted.find((key) => !slots.has(key));
    if (stray) {
      return error(400, 'invalid_buttons', role === 'supplier'
        ? 'A supplier can only be handed buttons from before the item joins the lot.'
        : 'A handler can only be handed buttons from after the item leaves the lot, and never Delivered.');
    }
    crew[field] = [...new Set(wanted)];
  }
  // The ready press is the seller's: never kept on a handler's list.
  if (crew.handlerButtons) crew.handlerButtons = crew.handlerButtons.filter((key) => key !== 'ready_to_dispatch');
  next.crew = crew;

  const saved = await repository.updateLot(next);
  await tellCrew(repository, lot, saved, userId);
  return json(200, { lot: saved });
}

/**
 * GET /api/orders/{id} - the buyer's view of one order.
 *
 * Deliberately says nothing about the lot: no lot name, no other buyers, no
 * unit counts. Just this order's own timeline, plus the tracking reference and
 * dispatch estimate, which are the only two lot facts a buyer needs.
 */
/** The earliest undo window still open on these events, or null. */
function nextSettle(events: readonly Pick<StageEvent, 'undoUntil'>[], now = Date.now()): string | null {
  let soonest: string | null = null;
  for (const event of events) {
    if (event.undoUntil && isPendingUndo(event, now) && (soonest === null || event.undoUntil < soonest)) soonest = event.undoUntil;
  }
  return soonest;
}

async function orderTracking(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'An order id is required.');

  const repository = await getRepository();
  const stored = await repository.getOrder(id);
  if (!stored) return error(404, 'not_found', 'No such order.');
  if (stored.buyerId !== user.id && stored.sellerId !== user.id) {
    throw AuthError.forbidden('That order is not yours.');
  }
  // Until the buyer pays or books, it is their checkout, not the seller's order (as `ownOrder` says).
  if (stored.placedAt === null && stored.sellerId === user.id) return error(404, 'not_found', 'No such order.');
  // A dispatch the seller can still take back has not happened yet for the buyer.
  const order = stored.sellerId === user.id ? stored : asBuyerSees(stored);

  // Independent reads, side by side rather than one round trip after another.
  const [lot, sellers, listing] = await Promise.all([
    inLot(order) ? repository.getLot(order.sellerId, order.lotId) : Promise.resolve(null),
    repository.listUsersByIds([order.sellerId]),
    repository.getListing(order.listingId),
  ]);
  const leadPhoto = listing?.photos.find((photo) => photo.isPrimary) ?? listing?.photos[0] ?? null;

  /* The timeline the buyer reads is the lot's route, in the seller's own
     words. Without a lot there is no route to read, and the honest answer is
     what has happened plus the fact that it is waiting for one - not five
     hollow circles implying a journey nobody has booked yet. */
  const route = lot ? routeOf(lot) : null;

  /* The short ladder an item travels before it has a lot. Shown on its own,
     ending at a wall rather than at five hollow circles. Once there IS a
     lot this is not drawn at all: the lot's route already opens with the
     same two events, and drawing both put "at the China warehouse" on the
     screen twice, ticked in one ladder and hollow in the other. */
  const template = !lot && listing?.lotRouteId ? await repository.getRoute(order.sellerId, listing.lotRouteId) : null;
  const ladder = ladderBeforeLot(order, template);
  const before = { ...ladder, steps: withReceivedAs(ladder.steps, order.receivedAs) };

  /*
   * Older orders ticked a checkpoint before every tick wrote a dated note of
   * its own - the flag on the order is real, but nothing on the timeline
   * ever said when. Filled in here, at read time, rather than by rewriting
   * stored history: synthesised only for a checkpoint with no matching note
   * already on the order, so a tick recorded properly is never duplicated.
   */
  const stepsForNotes = route ? route.steps : before.steps;
  const notedTexts = new Set(order.stageHistory.map((event) => event.note));
  const healedHistory: StageEvent[] = [
    ...order.stageHistory,
    ...ORDER_CHECKPOINTS.filter((checkpoint) => order.checkpoints?.[checkpoint] && !notedTexts.has(CHECKPOINT_EVENT_TEXT[checkpoint])
      // Received in the seller's own words is a recorded tick too.
      && !(checkpoint === 'china_received' && order.receivedAs && notedTexts.has(`${order.receivedAs}.`)))
      .map((checkpoint) => ({
        stage: order.stage,
        step: stepForCheckpoint(stepsForNotes, checkpoint, order)?.name,
        enteredAt: order.checkpoints![checkpoint]!,
        note: CHECKPOINT_EVENT_TEXT[checkpoint],
        recordedBy: order.sellerId,
      })),
  ];
  // A step that can still be undone is in effect but on no timeline yet.
  const orderForClient = {
    ...order,
    // Photo lines show the photo, and only while the buyer is shown it.
    stageHistory: withPhotoLines(settledHistory(healedHistory), order).map((event) => {
      /* A line written with the old built-in step's name ("Photo added ·
         Received at China / international warehouse") reads as the step now does. */
      const said = event.note ? tagOldWarehouse(event.note) : event.note;
      return said === event.note ? event : { ...event, note: renderStepText(said!, { origin: lot?.originCountry, destination: lot?.destinationCountry }) };
    }),
    // The buyer sees the photos the shop shared with them, and no others.
    photos: order.sellerId === user.id ? order.photos ?? [] : photosFor(order, 'buyer'),
  };

  /*
   * A checkpoint that has been ticked has happened.
   *
   * It used to be handed over as the current step, so an item counted into the
   * warehouse showed that arrival as in progress - a fact drawn as a promise.
   * The arrival is done; what is actually in progress is the wait for a lot,
   * and that is what the screen says.
   */
  const beforeDone = Boolean(order.checkpoints?.china_received);
  // The furthest of its own buttons pressed - the warehouse tick, or the
  // packing one after it where the route has one.
  const beforeReached = Math.max(0, triggeredStep(before, ticksOf(order)));

  /*
   * Where the item is on its lot's ladder: the lot's position, its own when it
   * has been moved alone, and the floor set by what it has physically done -
   * furthest wins. A piece pulled for inspection while the crate cleared is
   * genuinely somewhere else, and telling its buyer otherwise is the one lie
   * this screen must never tell.
   */
  const position = route
    ? itemStepOn(
        route, currentStepOf(lot!), order.currentStep,
        ticksOf(order),
      )
    : 0;

  /*
   * The gap between the two ladders, which is a real place to be.
   *
   * An item can be done with everything that happens to it alone - counted
   * into the warehouse, waiting - while the lot it rides has not moved. Drawing
   * the next rung as current says the crate has dispatched; drawing nothing
   * says the item is stuck. It is neither: it is waiting for the lot, and that
   * is what the timeline says now.
   */
  const join = route ? joinIndexOf(route) : 0;
  const waiting = Boolean(
    route && position === join - 1 && currentStepOf(lot!) < join && join < route.steps.length,
  );

  // The shop's very first sale is the order whose money reached it first,
  // pre-orders included - worked out here, so "Your first sale!" is never
  // shown on a second sale just because this phone had not shown it yet.
  const firstPaidAt = (entry: { payments?: readonly { at: string; kind: string; amountMinor: number }[] | null }) =>
    (entry.payments ?? []).filter((payment) => payment.kind !== 'refund' && payment.amountMinor > 0)
      .reduce<string | null>((first, payment) => (first === null || payment.at < first ? payment.at : first), null);
  let firstSale = false;
  // The moment is only shown fresh: an order first paid weeks ago is not
  // worth reading the shop's whole order book on every open.
  const paidAt = firstPaidAt(order);
  if (stored.buyerId !== user.id && paidAt !== null && Date.now() - Date.parse(paidAt) < 14 * 86_400_000) {
    const sold = (await repository.listOrderFiguresForSeller(order.sellerId))
      .map((entry) => ({ id: entry.id, at: firstPaidAt(entry) }))
      .filter((entry): entry is { id: string; at: string } => entry.at !== null)
      .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
    firstSale = sold[0]?.id === order.id;
  }

  /* Packed in one box with the same customer's other orders: which ones. */
  const boxMates = order.parcelId
    ? (await repository.listOrdersForBuyer(order.buyerId))
      .filter((other) => other.parcelId === order.parcelId && other.sellerId === order.sellerId)
      .map((other) => ({ id: other.id, itemName: other.itemName, quantity: other.quantity }))
    : [];

  return json(200, {
    order: orderForClient,
    /** The box this order shares with the customer's other orders, or null. */
    box: order.parcelId ? { id: order.parcelId, orders: boxMates } : null,
    /** For the shop: this is the first order it was ever paid for. */
    firstSale,
    /**
     * The address can no longer change. Said on its own because the buyer is not
     * told of a dispatch while it can still be undone, yet the parcel is
     * already addressed - so the screen must not offer a change that is refused.
     */
    addressLocked: Boolean(stored.checkpoints?.dispatched || stored.checkpoints?.delivered || stored.completedAt || stored.shipment?.awb),
    stages: stagesFor(order),
    currentStage: furthestStage(order),
    preLot: {
      name: before.name,
      steps: before.steps,
      currentStep: beforeReached,
      /** Everything it does alone is done; the wait for a lot is what is left. */
      waitingForLot: beforeDone && !route,
    },
    route: route
      ? {
          name: route.name,
          // Its own words for where it was received, carried into the lot.
          steps: withReceivedAs(route.steps, order.receivedAs),
          currentStep: position,
          /** True while the item is done travelling alone and the lot has not moved. */
          waitingForLot: waiting,
          lotId: lot!.id,
          lotName: lot!.name,
          lotNumber: lot!.lotNumber ?? lotNumberFrom(lot!.id, lot!.createdAt),
          originCountry: lot!.originCountry ?? null,
          destinationCountry: lot!.destinationCountry ?? null,
          /** The lot as a whole, in a few words: filling, closed, in transit, received. */
          lotPhase: lotPhase(lot!, { asBuyer: stored.sellerId !== user.id }),
        }
      : null,
    /** True while it is sold, bound for a lot, and not in one. */
    awaitingLot: awaitingLot(order),
    sellerName: sellers[0]?.sellerProfile?.storefrontName ?? sellers[0]?.displayName ?? 'Seller',
    /** The shop as a shared picture signs it: its picture and level. */
    sellerBadge: sellers[0] ? {
      photoUrl: sellers[0].sellerProfile?.photoUrl ?? null,
      ...storeTag(sellers[0].sellerProfile?.levelCache ?? 1),
    } : null,
    // The only two things the lot contributes to the buyer's view.
    trackingReference: lot?.forwarder?.trackingReference ?? (order.shipment?.awb || null),
    estimatedDispatchAt: lot?.estimatedDispatchAt ?? null,
    /**
     * When the next step still inside its three minutes lands on this
     * timeline, or null. Nothing is written then - the step was saved long
     * before - so an open page reads again at this time rather than waiting
     * for somebody to reload it.
     */
    settlesAt: nextSettle([...stored.stageHistory, ...(lot?.stageHistory ?? [])]),
    // For the Details tab's product card - the listing as it is now, not the
    // order's own frozen snapshot, so a photo added after the sale still shows.
    listing: listing ? {
      id: listing.id, title: listing.title, photoUrl: leadPhoto?.url ?? null,
      // What a shared picture of this order says: how full the group buy is,
      // and whether a link to it pays whoever shares it.
      preOrder: listing.preOrder ? preOrderFacts(listing.preOrder, order) : null,
      affiliate: offersAffiliate(listing),
      /** What a friend saves through the sharer's link, in paise; 0 when the shop offers none. */
      buyerOffMinor: offersAffiliate(listing) ? linkDiscountMinor(listing.affiliate) : 0,
    } : null,
  });
}

/**
 * The store a caller may work the lots of.
 *
 * Their own by default; a store they hold `lots` in when they name it. Returns
 * null when they hold nothing there, which every caller turns into a 403.
 */
/**
 * Everyone this lot names who this person is. One person can be more than
 * one - a forwarder who also packs - and may do what any of their roles may.
 */
export async function crewRolesOn(
  repository: Awaited<ReturnType<typeof getRepository>>,
  userId: string,
  order: Pick<Order, 'sellerId'>,
  lot: Lot | null,
): Promise<CrewRole[]> {
  const owner = await repository.getUserById(order.sellerId);
  const roles: CrewRole[] = [];
  if ((owner && can(owner, userId, 'export')) || (lot && supplierIdOf(lot) === userId)) roles.push('supplier');
  if (lot && lot.handler?.handlerUserId === userId) roles.push('handler');
  if (lot && (await forwarderWorks(repository, lot, userId))) roles.push('forwarder');
  return roles;
}

export async function lotsStoreFor(
  request: HttpRequest,
  user: { id: string },
  storeId: string | undefined,
): Promise<string | null> {
  if (!storeId || storeId === user.id) return user.id;
  const repository = await getRepository();
  const owner = await repository.getUserById(storeId);
  if (!owner?.sellerProfile) return null;
  return can(owner, user.id, 'lots') ? owner.id : null;
}

/**
 * GET /api/lots/{id}/board - one lot, grouped by customer.
 *
 * A parcel goes to a person, not to a line item, so the unit of work here is a
 * customer with all of their orders under them - which is how they get packed
 * and how they get dispatched.
 */
async function lotBoard(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const lotId = request.params.id;
  if (!lotId) return error(400, 'invalid_lot', 'A lot id is required.');

  const sellerId = await lotsStoreFor(request, user, request.query.get('store') ?? undefined);
  if (!sellerId) return error(403, 'forbidden', 'You cannot work the lots in that store.');

  const repository = await getRepository();
  const lot = await repository.getLot(sellerId, lotId);
  if (!lot) return error(404, 'not_found', 'No such lot.');

  // Only what is still going out: one called off or refunded takes no tick, so it is no work.
  const orders = (await repository.listOrdersForLot(lot.id)).filter((order) => !isStopped(order.status));
  const grouped = byCustomer(orders);
  const buyers = await repository.listUsersByIds([...grouped.keys()]);
  const byId = new Map(buyers.map((buyer) => [buyer.id, buyer]));

  const customers = [...grouped.entries()].map(([buyerId, theirs]) => {
    const buyer = byId.get(buyerId);
    return {
      buyerId,
      name: buyer?.displayName ?? 'Unknown',
      phone: buyer?.phone ?? null,
      orders: theirs.map((order) => ({
        id: order.id,
        itemName: order.itemName,
        condition: order.condition,
        quantity: order.quantity,
        unitWeightGrams: order.unitWeightGrams,
        checkpoints: order.checkpoints ?? {},
        photos: order.photos ?? [],
        /** At the destination, so Ready to dispatch can be pressed. */
        arrived: hasArrived(order, lot),
      })),
      trackingReference: lot.forwarder?.trackingReference ?? null,
    };
  });

  // Alphabetical: a packing list is worked through, not ranked.
  customers.sort((a, b) => a.name.localeCompare(b.name));

  return json(200, {
    lot: {
      id: lot.id,
      name: lot.name,
      /* The sayable identifier, as three sibling endpoints already send it.
         Without it this screen was the only place a lot appeared under its
         name alone, so a row elsewhere reading "LOT 26-832C" looked like a
         link to a different lot entirely. */
      lotNumber: lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt),
      stage: lot.stage,
      status: lot.status,
      origin: lot.origin ?? '',
      estimatedDispatchAt: lot.estimatedDispatchAt,
    },
    // What the board offers beyond the ticks: the ready gate, and whose photos go where.
    crew: {
      readyGate: readyGated(lot),
      supplier: Boolean(supplierIdOf(lot)),
      handler: Boolean(lot.handler?.handlerUserId),
      handlerName: lot.handler?.name || null,
    },
    tally: tally(orders),
    customers,
  });
}

/**
 * POST /api/orders/{id}/checkpoint - tick one item past one checkpoint.
 *
 * Ticking is not the same as advancing a stage: a stage is the consignment's
 * story for the buyer, and this is the seller counting boxes. Untickable too,
 * because the commonest correction on a packing floor is undoing a tick made on
 * the wrong row.
 */
/** Ticks made as part of a batch, which reads the board once rather than per order. */
const IN_BATCH = new WeakSet<HttpRequest>();

/**
 * What a batch hands each of its ticks: one undo tag for the whole press, so
 * one Undo takes back every order in it; the box the orders were packed in;
 * and `quiet`, where the batch tells the buyer once itself rather than once
 * per order.
 */
interface BatchTick {
  tag?: UndoTag | null; parcelId?: string | null; unpack?: boolean; quiet?: boolean;
  /** Collects the items this batch says the shop received, for telling each buyer once at its end. */
  received?: Order[];
}
const BATCH_TICKS = new WeakMap<HttpRequest, BatchTick>();

/** Said when Dispatched is pressed without the tracking number. */
const AWB_REQUIRED = 'Add the AWB / tracking number to dispatch it - the customer tracks their parcel by it.';
const COURIER_REQUIRED = 'Add the courier name to dispatch it - the customer needs it to track their parcel by its AWB.';

async function setCheckpoint(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  // Only authenticated here. Who may tick what depends on which side of the
  // water they are on, and a packer abroad is not selling anything - gating
  // this on the seller capability would lock them out of their own job.
  const user = await auth.requireAuth(request);
  const orderId = request.params.id;
  if (!orderId) return error(400, 'invalid_order', 'An order id is required.');

  let body: {
    checkpoint?: string; on?: boolean; orderIds?: string[]; courier?: string; awb?: string; label?: string; undoOf?: string;
    /** An optional photo of this press, as a data URL; see step-photos.ts. */
    photo?: string;
    /** Who sees that photo, the shop's choice: the buyer, the supplier, the handler. The crew's starts as theirs. */
    photoShowTo?: string[];
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  /* One of the seven checkpoints, or `custom:<step id>` - a button of the
     seller's own on this order's route. */
  const key = typeof body.checkpoint === 'string' ? body.checkpoint : '';
  const customId = key.startsWith('custom:') ? key.slice('custom:'.length) : null;
  if (!key || (!customId && !ORDER_CHECKPOINTS.includes(key as OrderCheckpoint))) {
    return error(400, 'invalid_checkpoint', 'Name a checkpoint to tick.');
  }
  const checkpoint = key as OrderCheckpoint;

  const repository = await getRepository();
  const order = await repository.getOrder(orderId);
  if (!order) return error(404, 'not_found', 'No such order.');
  const lot = inLot(order) ? await repository.getLot(order.sellerId, order.lotId) : null;

  /* The step this button reaches on the order's own route - for who it is
     assigned to, and for a custom button, for whether it exists at all. */
  const button = (await routeStepsOf(repository, order, lot)).find((step) => stepTickKey(step) === key) ?? null;
  if (customId && !button) return error(404, 'no_such_button', 'That route has no such button.');

  const sellerId = await lotsStoreFor(request, user, order.sellerId);
  /** Who is pressing, as a photo of it is labelled; null for a forwarder, who keeps no order photos. */
  let pressedAs: 'seller' | 'supplier' | 'handler' | null = 'seller';
  if (sellerId === order.sellerId) {
    // Working it as the store, which is a selling action like any other.
    if (!hasAnyCapability(user.capabilities, ['sell'])) {
      return error(403, 'forbidden', 'This action requires one of: sell.');
    }
  } else {
    // Not theirs to work as a seller. Two other people have business with this
    // order: whoever packs it in China, and whoever gets it out in India. Each
    // may tick their own half of the journey and nothing else - the ticks are
    // the record of work done, so the person who did it is the one who makes
    // them.
    const roles = await crewRolesOn(repository, user.id, order, lot);
    /* Their own half of the journey: the buttons the seller handed them on
       this lot, or the role's stock ones where the seller has not chosen. */
    const mayPress = (each: CrewRole) => crewMayPress(lot, each, key, button?.assignee ?? null);
    const role: CrewRole | null = roles.find(mayPress) ?? roles[0] ?? null;

    if (!role) return error(403, 'forbidden', 'That order is not yours to work.');
    if (!mayPress(role)) {
      return error(
        403,
        'forbidden',
        role === 'forwarder'
          ? 'The shop’s route has not handed that button to the forwarder.'
          : role === 'handler' && key === 'ready_to_dispatch' && readyGated(lot)
            ? 'The shop marks each customer Ready to dispatch on this lot.'
            : 'The shop has not handed you that button on this lot.',
      );
    }
    pressedAs = role === 'forwarder' ? null : role;
    /* The ready gate: the seller says a customer's parcel can go - paid up,
       nothing still to add - and until then the handler holds it. */
    if (role === 'handler' && readyGated(lot) && checkpoint === 'dispatched' && body.on !== false
      && !order.checkpoints?.ready_to_dispatch) {
      return error(409, 'not_cleared', 'The shop has not marked this customer ready to dispatch yet.');
    }
  }

  const on = body.on !== false;
  const now = new Date().toISOString();

  /* Ready to dispatch tells the handler to send it: not before it is there
     to send. Holding one back again is always allowed. */
  const travelling = lot !== null && inLot(order) && currentStepOf(lot) < lotEndIndex(routeOf(lot));
  if (on && checkpoint === 'ready_to_dispatch' && travelling && !hasArrived(order, lot)) {
    return error(409, 'not_arrived', 'It has not reached the destination yet - mark it ready once it arrives.');
  }

  /* In a lot, every item is received on its own before anything after that. */
  const unreceived = on && !body.undoOf ? receiveFirst(order, lot, key) : null;
  if (unreceived) return error(409, 'not_received', unreceived);

  /* Undoing a press made in the last three minutes: the opposite press, with
     the first one taken off the timeline instead of a second "undone" line
     written under it. Outside the window it is an ordinary press. */
  const undoing = body.undoOf ?? null;
  if (undoing && !canUndo(order.stageHistory, undoing)) return error(409, 'undo_expired', UNDO_EXPIRED);
  const batch = BATCH_TICKS.get(request) ?? null;
  const tag = undoing ? null : batch?.tag ?? undoTag(now);
  /* Packed into a box with their other orders, or taken out of it again. */
  const boxIt = () => {
    if (on && !undoing && batch?.parcelId) order.parcelId = batch.parcelId;
    else if (!on && (batch?.unpack || checkpoint === 'packed')) order.parcelId = null;
  };
  const undoReply = (key: string) => (tag ? { undo: { id: tag.undoId, until: tag.undoUntil, checkpoint: key, on: !on } } : {});

  /* The step as the buyer reads it, for a photo's caption and the notice. */
  const stepLabel = () => {
    // The name the tick is filed under on the timeline, so the photo's caption matches it.
    const said = typeof body.label === 'string' ? body.label.trim().slice(0, RECEIVED_AS_MAX) : '';
    if (checkpoint === 'china_received' && (said || order.receivedAs)) return said || order.receivedAs!;
    const filed = customId ? null : stepForCheckpoint(lot ? routeOf(lot).steps : preLotRouteOf(order).steps, checkpoint, order);
    // In words a person reads: the lot's country, or "international" before there is a lot.
    const vars = { origin: lot?.originCountry, destination: lot?.destinationCountry };
    return renderStepText(filed?.name || button?.name || (customId ? key : CHECKPOINT_EVENT_TEXT[checkpoint].replace(/\.$/, '')), vars);
  };

  /* The press's photo, if one came with it: one of the order's photos, of
     this step, shown to whoever the shop chose (the crew's to themselves).
     Stored only once nothing else can refuse the press, so a refusal never
     leaves a photo behind. */
  const wantsPhoto = on && !undoing && pressedAs !== null && typeof body.photo === 'string' && body.photo.length > 0;
  const audience = body.photoShowTo === undefined ? ['buyer' as const] : cleanAudience(body.photoShowTo);
  if (wantsPhoto && pressedAs === 'seller' && !audience) return error(400, 'invalid_audience', 'Show a photo to the buyer, the supplier or the handler.');
  /** What to do once the order is saved: notices, deleted files. */
  const afters: AfterSave[] = [];
  const takePhoto = async () => {
    if (!wantsPhoto) return { photo: null };
    return storeOrderPhoto(body.photo!, user.id, order, now, {
      addedAs: pressedAs!, showTo: pressedAs === 'seller' ? audience! : [pressedAs!], step: key, stepName: stepLabel(),
    });
  };
  /** A photo that came with the press and is shown to the buyer: told with the step, one notice not two. */
  let withPhoto = false;
  const addPhoto = (photo: OrderPhoto | null) => {
    if (!photo) return;
    order.photos = [...(order.photos ?? []), photo];
    withPhoto = photo.showTo.includes('buyer');
    if (withPhoto) afters.push(showToBuyer(order, photo, user.id, now, true));
  };
  /* Taking a press back takes its photos with it: off the order and the
     timeline here, out of the store once the order is saved. */
  const dropPhotos = () => {
    if (on) return;
    afters.push(removePhotos(order, (order.photos ?? []).filter((photo) => photo.step === key), user.id, now));
  };
  /* The buyer hears of every press once the three minutes it can be undone
     in have passed - and never, if it is undone in them. */
  const tellBuyer = async (saved: Order) => {
    /* Ready to dispatch is the shop's word to its handler, not news for the
       buyer: told to them it read as progress, and taking it back sent "took
       back a step", which buried the real news of the lot in their bell. */
    if (checkpoint === 'ready_to_dispatch' && !customId) {
      if (undoing) {
        const handlerId = lot?.handler?.handlerUserId;
        if (handlerId) await withdrawNotices(repository, [handlerId], undoing);
        return;
      }
      // A batch tells the handler once for the whole parcel (setCheckpoints).
      if (lot && tag && !IN_BATCH.has(request)) {
        await tellHandlerReady(repository, [saved], lot, on, { except: user.id, notBefore: tag.undoUntil, undoId: tag.undoId });
      }
      return;
    }
    if (undoing) {
      await withdrawNotices(repository, [order.buyerId], undoing);
      // Theirs not taken back are still received, and still told of.
      if (checkpoint === 'india_received') await tellReceived(repository, saved, []);
      return;
    }
    if (!tag) return;
    // A box's press - or its take-back - is told once, for the whole box, by the batch.
    if (batch?.quiet) return;
    const name = stepLabel();
    /* The shop has it: news of its own, with the shipping to pay now it can be sent. */
    if (on && checkpoint === 'india_received' && !hadIt) {
      if (batch?.received) batch.received.push(saved);
      else await tellReceived(repository, saved, [saved]);
      return;
    }
    const dueNow = on && shippingDue ? shippingDueWords([saved]) : null;
    if (dueNow) {
      await notifyBuyers(repository, [saved], ({ items, shop }) => ({
        kind: 'payment_reminder', title: `${items.charAt(0).toUpperCase()}${items.slice(1)} from ${shop}: ${name}`, body: withPhoto ? `${dueNow} It came with a photo - tap to see it.` : dueNow,
      }), { except: order.sellerId, notBefore: tag.undoUntil, undoId: tag.undoId });
      return;
    }
    await notifyBuyers(repository, [saved], ({ items, shop }) => ({
      kind: 'lot_moved',
      title: on ? `${items.charAt(0).toUpperCase()}${items.slice(1)} from ${shop}: ${name}` : `${shop} took back a step on ${items}`,
      body: on ? (withPhoto ? 'It moved on - with a photo. Tap to see it.' : 'It moved on. Tap to see where it is.') : `${name} - taken back.`,
    }), {
      except: order.sellerId, notBefore: tag.undoUntil, undoId: tag.undoId,
      /* Progress shares one row per lot, the latest step on top. A step taken
         back gets a row of its own, so it never hides the news before it. */
      ...(on ? { track: order.lotId ?? order.id } : {}),
    });
  };
  /** Whether the shop already had it before this press, for telling the buyer when it first does. */
  const hadIt = readyToSend(order, lot);
  /** Its shipping fell due with this press. */
  let shippingDue = false;
  const chargeShipping = () => { shippingDue = syncShippingDue(order, lot, now) && Boolean(order.shippingDueAt); };
  const finish = async () => {
    for (const after of afters) await after(repository);
  };

  /* A step the route says changes hands with a courier (`forward`) takes the
     courier name and AWB with its button, whichever button that is. Kept on
     the step's own event, where the buyer's timeline already reads a lot's
     hand-over from; blank ones are not stored. Dispatched keeps its own
     shipment record below. */
  const handOver = on && !undoing && Boolean(button?.forward) && checkpoint !== 'dispatched'
    ? {
        shipper: typeof body.courier === 'string' ? body.courier.trim().slice(0, 80) || undefined : undefined,
        trackingId: typeof body.awb === 'string' ? body.awb.trim().slice(0, 80) || undefined : undefined,
      }
    : {};

  /* A custom button records that it happened, and nothing else: none of the
     seven's consequences (status, protection window, delivery) hang off it. */
  if (customId && button) {
    if (isStopped(order.status)) {
      return error(409, 'order_stopped', 'That order was called off or refunded, so it no longer moves along the route.');
    }
    const shot = await takePhoto();
    if ('refusal' in shot) return shot.refusal;
    dropPhotos();
    order.customTicks = { ...(order.customTicks ?? {}), [customId]: on ? now : null };
    order.updatedAt = now;
    boxIt();
    order.stageHistory = undoing
      ? withoutUndo(order.stageHistory, undoing)
      : [
          ...order.stageHistory,
          {
            stage: order.stage, step: button.name, enteredAt: now, note: on ? `${button.name}.` : `${button.name} — undone.`,
            recordedBy: user.id, ...(on ? { tick: key } : {}), ...handOver, ...tag,
          },
        ];
    addPhoto(shot.photo);
    chargeShipping();
    const saved = await repository.updateOrder(order);
    await finish();
    await tellBuyer(saved);
    return json(200, {
      order: { id: saved.id, checkpoints: saved.checkpoints ?? {}, customTicks: saved.customTicks ?? {}, status: saved.status },
      ...undoReply(key),
    });
  }

  /*
   * The courier and AWB a parcel went out with. Given with the dispatched
   * tick, or on their own for a parcel already dispatched - a seller often
   * has the AWB only once the courier has picked it up. Either way they are
   * written on the timeline too, so the buyer reads them where they read
   * everything else.
   */
  const courier = typeof body.courier === 'string' ? body.courier.trim().slice(0, 80) : '';
  const awb = typeof body.awb === 'string' ? body.awb.trim().slice(0, 80) : '';
  const withShipment = checkpoint === 'dispatched' && on && Boolean(courier || awb);
  // A payment the buyer says they sent is answered before anything ships:
  // dispatching over an unanswered claim let the buyer confirm receipt of an
  // item the seller then said was never paid for. (An accepted booking may
  // still go out on trust - its buyer can pay at any point after.)
  if (on && (checkpoint === 'dispatched' || checkpoint === 'delivered') && order.paymentStatus === 'claimed') {
    return error(409, 'awaiting_payment', 'The buyer says they paid. Check whether it arrived and answer that first, then dispatch it.');
  }
  /* The customer tracks their parcel by its AWB, so it goes out with one:
     Dispatched is never pressed without it. Taking it back needs none. */
  if (checkpoint === 'dispatched' && on && !undoing && !order.checkpoints?.dispatched) {
    if (!awb) return error(400, 'awb_required', AWB_REQUIRED);
    if (!courier) return error(400, 'courier_required', COURIER_REQUIRED);
  }
  /* Correcting a sent parcel's details keeps both: neither is cleared on its own. */
  if (checkpoint === 'dispatched' && on && order.checkpoints?.dispatched && (courier || awb)) {
    if (!awb) return error(400, 'awb_required', AWB_REQUIRED);
    if (!courier) return error(400, 'courier_required', COURIER_REQUIRED);
  }
  if (withShipment && isStopped(order.status)) {
    return error(409, 'order_stopped', 'That order was called off or refunded, so it is not being shipped.');
  }
  // Nor along any other step: the buyer would read "received at the warehouse" on something they cancelled.
  if (on && isStopped(order.status) && checkpoint !== 'delivered') {
    return error(409, 'order_stopped', 'That order was called off or refunded, so it no longer moves along the route.');
  }
  // Only what was given: a blank courier is left out, never shown as a dash.
  const shipmentNote = withShipment
    ? [courier && `Courier: ${courier}`, awb && `AWB ${awb}`].filter(Boolean).join(' · ')
    : null;
  if (withShipment && order.checkpoints?.dispatched) {
    // Already on its way: only the details change, and the tick keeps its date.
    order.shipment = { courier, awb, at: now };
    order.updatedAt = now;
    order.stageHistory = [
      ...order.stageHistory,
      { stage: order.stage, enteredAt: now, note: `${shipmentNote} (updated)`, recordedBy: user.id },
    ];
    const saved = await repository.updateOrder(order);
    const siblings = !inLot(order)
      ? await repository.listSellerOrdersIn(order.lotId, order.sellerId)
      : await repository.listOrdersForLot(order.lotId);
    /* One box, one AWB: correcting it on one order corrects the box. */
    const boxed = order.parcelId
      ? siblings.filter((other) => other.id !== order.id && other.parcelId === order.parcelId && other.checkpoints?.dispatched)
      : [];
    for (const other of boxed) {
      other.shipment = { courier, awb, at: now };
      other.updatedAt = now;
      other.stageHistory = [...other.stageHistory, { stage: other.stage, enteredAt: now, note: `${shipmentNote} (updated)`, recordedBy: user.id }];
      await repository.updateOrder(other);
    }
    await notifyBuyers(repository, [order, ...boxed], ({ items, shop }) => ({
      kind: 'lot_moved',
      title: `${shop} added tracking for ${items}`,
      body: shipmentNote!,
    }), { except: order.sellerId, link: `/order/${encodeURIComponent(order.id)}` });
    return json(200, {
      order: { id: saved.id, checkpoints: saved.checkpoints ?? {}, status: saved.status },
      tally: tally(siblings),
    });
  }
  // What the buyer saw before this dispatch, shown to them until it can no
  // longer be taken back.
  const undoBefore = tag && checkpoint === 'dispatched' && on
    ? { status: order.status, dispatchedAt: order.checkpoints?.dispatched ?? null, shipment: order.shipment ?? null }
    : null;
  if (withShipment) order.shipment = { courier, awb, at: now };
  if (checkpoint === 'dispatched' && !on) order.shipment = null;

  // Delivered is the one tick with consequences beyond the board: it is what
  // puts the purchase in the buyer's collection and unlocks their review. An
  // order that has left the road cannot be delivered, and one whose money has
  // already been released cannot be taken back.
  if (checkpoint === 'delivered') {
    if (on && isStopped(order.status)) {
      return error(409, 'order_stopped', 'That order was called off or refunded, so it cannot be marked delivered.');
    }
    if (!on && order.status === 'delivered' && isDeliveryLocked(order)) {
      return error(409, 'delivery_final', lockedReason(order));
    }
  }

  const shot = await takePhoto();
  if ('refusal' in shot) return shot.refusal;
  dropPhotos();

  order.checkpoints = { ...(order.checkpoints ?? {}), [checkpoint]: on ? now : null };
  order.updatedAt = now;
  boxIt();

  /* Where it was received, in the seller's words, for an item with no lot
     yet: the same tick, only labelled. Undoing the tick drops the label. */
  let receivedNote: string | null = null;
  if (checkpoint === 'china_received') {
    const label = typeof body.label === 'string' ? body.label.trim().slice(0, RECEIVED_AS_MAX) : '';
    if (!on) order.receivedAs = null;
    else if (label) order.receivedAs = label;
    if (order.receivedAs) receivedNote = `${order.receivedAs}.`;
  }

  // Every tick is a real, dated thing that happened, and belongs on the
  // ladder's own timeline. Filed under the rung it actually is - not the
  // order's coarse stage, which does not move when a checkpoint is ticked
  // and would otherwise leave the note stranded under whatever rung the
  // order happened to be at, however much later the tick came.
  const stepsForTick = lot ? routeOf(lot).steps : preLotRouteOf(order).steps;
  const found = stepForCheckpoint(stepsForTick, checkpoint, order);
  // Filed under the step as this order reads it - in its own words when it has some.
  const tickedStep = found && checkpoint === 'china_received' && order.receivedAs ? { ...found, name: order.receivedAs } : found;
  order.stageHistory = undoing ? withoutUndo(order.stageHistory, undoing) : [
    ...order.stageHistory,
    {
      stage: order.stage,
      step: tickedStep?.name,
      enteredAt: now,
      note: on ? receivedNote ?? `${CHECKPOINT_EVENT_TEXT[checkpoint]}` : `${CHECKPOINT_EVENT_TEXT[checkpoint]} — undone.`,
      recordedBy: user.id,
      ...(on ? { tick: key } : {}),
      ...handOver,
      ...tag,
      ...(undoBefore ? { undoBefore } : {}),
    },
    // Its own line rather than folded into the tick's, which reading an order
    // matches word for word to tell a recorded tick from an unrecorded one.
    ...(shipmentNote
      ? [{ stage: order.stage, step: tickedStep?.name, enteredAt: now, note: shipmentNote, recordedBy: user.id, ...tag }]
      : []),
  ];

  // Dispatching is already recorded here, so the order takes its shipped state
  // from this tick rather than from a second screen saying the same thing.
  // Once a lot is unpacked every item goes out on its own, so this is also the
  // moment the item's own auto-release clock starts for a protected payment.
  // Unprotected orders ship too - with no money held there is simply no clock -
  // so their buyer can say it arrived.
  const releaseDays = checkpoint === 'dispatched' || checkpoint === 'delivered'
    ? await autoReleaseDays(repository)
    : 0;
  if (checkpoint === 'dispatched' && !isStopped(order.status) && order.status !== 'delivered') {
    if (on) {
      order.status = 'shipped';
    } else if (order.status === 'shipped') {
      order.status = statusBeforeSent(order, inLot(order));
    }
    if (order.hold.state === 'held') {
      order.hold = { ...order.hold, autoReleaseAt: on ? daysFrom(releaseDays) : null };
    }
  }

  let delivered = false;
  if (checkpoint === 'delivered') {
    if (on) {
      // Ticking an item that is already delivered changes nothing and tells nobody twice.
      delivered = order.status !== 'delivered' && deliver(order, { by: user.id, now, releaseDays });
    } else if (undeliver(order, { now }) === 'ok') {
      await dropFromCollection(repository, order.buyerId, order.id);
    }
  }

  addPhoto(shot.photo);
  chargeShipping();
  let saved = await repository.updateOrder(order);
  await finish();
  // A delivery sends its own notice, with what to do next - held the same way.
  if (delivered) saved = await afterDelivered(saved, repository, user.id, tag ? { notBefore: tag.undoUntil, undoId: tag.undoId } : undefined, { quiet: batch?.quiet === true });
  if (!delivered || undoing) await tellBuyer(saved);

  // A lot is done once every live item in it has reached its buyer; a direct
  // sale has no lot, and its board is this shop's own direct orders only.
  // Only a delivery change can finish or reopen a lot; any other tick just
  // needs the board's counts.
  // A batch reads the board once at the end, not once per order.
  const withTally = !IN_BATCH.has(request);
  const siblings = !inLot(order)
    ? withTally ? await repository.listSellerOrdersIn(order.lotId, order.sellerId) : null
    : checkpoint === 'delivered'
      ? await syncLotDelivery(saved, repository)
      : withTally ? await repository.listOrdersForLot(order.lotId) : null;

  return json(200, {
    order: { id: saved.id, checkpoints: saved.checkpoints ?? {}, status: saved.status },
    tally: siblings ? tally(siblings) : null,
    ...undoReply(key),
  });
}

/**
 * POST /api/orders/checkpoints - the same tick on several orders at once.
 *
 * `{ orderIds, checkpoint, on }`: a customer's whole parcel marked ready, or
 * every item the warehouse never ticked in. It used to be one request per
 * order from the phone, one after another. Each order goes through exactly
 * the checks a single tick does, and one refused does not stop the rest:
 * the answer says which landed and which did not, and why.
 */
async function setCheckpoints(request: HttpRequest, context: InvocationContext) {
  const auth = await getAuthService();
  await auth.requireAuth(request);
  let body: {
    orderIds?: unknown; checkpoint?: string; on?: boolean; label?: string;
    /** The courier and AWB, with Dispatched: one box, one tracking number. */
    courier?: string; awb?: string;
    /**
     * One customer's orders as one box: all of them or none, one undo for the
     * lot, one word to the buyer. With `pack`, this press puts them in the box.
     */
    together?: boolean; pack?: boolean; undoOf?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const ids = Array.isArray(body.orderIds)
    ? [...new Set(body.orderIds.filter((id): id is string => typeof id === 'string' && id.length > 0))]
    : [];
  if (ids.length === 0) return error(400, 'invalid_request', 'Pick at least one order.');
  if (ids.length > 100) return error(400, 'too_many', 'At most a hundred at a time.');
  const on = body.on !== false;
  const courier = typeof body.courier === 'string' ? body.courier.trim().slice(0, 80) : '';
  const awb = typeof body.awb === 'string' ? body.awb.trim().slice(0, 80) : '';
  if (body.together === true) return setBox(request, context, ids, { ...body, on, courier, awb });

  const one = { checkpoint: body.checkpoint, on: body.on, label: body.label, ...(courier ? { courier } : {}), ...(awb ? { awb } : {}) };
  const received: Order[] = [];
  /* A delivery can finish its lot, so deliveries go one at a time: two
     closing the same lot at once would race on the lot itself. */
  const results = await mapLimit(ids, body.checkpoint === 'delivered' ? 1 : 8, (id) => batchTick(request, context, id, one, { received }));
  if (received.length > 0) {
    const repository = await getRepository();
    const byBuyer = new Map<string, Order[]>();
    for (const order of received) byBuyer.set(`${order.buyerId} ${order.lotId}`, [...(byBuyer.get(`${order.buyerId} ${order.lotId}`) ?? []), order]);
    await mapLimit([...byBuyer.values()], 8, (theirs) => tellReceived(repository, theirs[0]!, theirs));
  }
  const failed = results.filter((result) => !result.ok).length;
  /* A customer's parcel cleared (or held) in one go is one word to the
     handler, not one per order. */
  const landed = results.filter((result) => result.ok).map((result) => result.id);
  if (body.checkpoint === 'ready_to_dispatch' && landed.length > 0) {
    try {
      const repository = await getRepository();
      const user = await auth.requireAuth(request);
      const orders = (await Promise.all(landed.map((id) => repository.getOrder(id)))).filter((order): order is Order => Boolean(order));
      const byLot = new Map<string, Order[]>();
      for (const order of orders) if (inLot(order)) byLot.set(order.lotId, [...(byLot.get(order.lotId) ?? []), order]);
      for (const [lotId, theirs] of byLot) {
        const lot = await repository.getLot(theirs[0]!.sellerId, lotId);
        if (lot) await tellHandlerReady(repository, theirs, lot, body.on !== false, { except: user.id });
      }
    } catch {
      // The ticks are saved; the handler still sees them on their board.
    }
  }
  return json(200, { results, done: results.length - failed, failed });
}

/** One order's tick inside a batch, answered as a line of the batch's results. */
async function batchTick(
  request: HttpRequest, context: InvocationContext, id: string,
  one: Record<string, unknown>, extra?: BatchTick,
): Promise<{ id: string; ok: true; order: { id: string; checkpoints: Record<string, string | null>; status: string } | undefined }
  | { id: string; ok: false; error: string; message: string }> {
  const tick = {
    headers: request.headers,
    query: new URLSearchParams(),
    params: { id },
    json: async () => one,
  } as unknown as HttpRequest;
  IN_BATCH.add(tick);
  if (extra) BATCH_TICKS.set(tick, extra);
  const answer = await setCheckpointRoute(tick, context);
  const reply = answer.jsonBody as { order?: { id: string; checkpoints: Record<string, string | null>; status: string }; message?: string; error?: string };
  return answer.status && answer.status >= 300
    ? { id, ok: false as const, error: reply.error ?? 'refused', message: reply.message ?? 'That did not save.' }
    : { id, ok: true as const, order: reply.order };
}

/**
 * One customer's orders pressed as one box: "Pack all" puts them in it, and
 * "Dispatch box" sends it on one AWB. All or none - an order that refuses
 * puts the others back - with one undo for the whole box and one notice to
 * the customer, not one per order.
 */
async function setBox(
  request: HttpRequest, context: InvocationContext, ids: string[],
  body: { checkpoint?: string; on: boolean; label?: string; courier: string; awb: string; pack?: boolean; undoOf?: string },
) {
  const key = typeof body.checkpoint === 'string' ? body.checkpoint : '';
  if (!key) return error(400, 'invalid_checkpoint', 'Name a checkpoint to tick.');
  const { on } = body;
  const undoing = typeof body.undoOf === 'string' && body.undoOf ? body.undoOf : null;
  const repository = await getRepository();
  const orders = (await Promise.all(ids.map((id) => repository.getOrder(id)))).filter((order): order is Order => Boolean(order));
  if (orders.length !== ids.length) return error(404, 'not_found', 'No such order.');
  const first = orders[0]!;
  if (orders.some((order) => order.sellerId !== first.sellerId || order.buyerId !== first.buyerId)) {
    return error(400, 'one_customer', 'A box goes to one customer: pick one customer\'s orders.');
  }
  if (on && !undoing) {
    if (orders.some((order) => !sameDoor(order.shipTo, first.shipTo))) {
      return error(409, 'different_address', 'These orders go to different addresses, so they cannot share a box. Pack them one by one.');
    }
    if (key === 'dispatched' && !body.awb) return error(400, 'awb_required', AWB_REQUIRED);
    if (key === 'dispatched' && !body.courier) return error(400, 'courier_required', COURIER_REQUIRED);
    const stopped = orders.find((order) => isStopped(order.status));
    if (stopped) return error(409, 'order_stopped', `${stopped.itemName} was called off or refunded, so it is not in the box.`);
  }

  const now = new Date().toISOString();
  const tag = undoing ? null : undoTag(now);
  const parcelId = on && !undoing && body.pack ? `pcl_${randomUUID().slice(0, 12)}` : null;
  const one = {
    checkpoint: key, on, label: body.label,
    ...(body.courier ? { courier: body.courier } : {}), ...(body.awb ? { awb: body.awb } : {}),
    ...(undoing ? { undoOf: undoing } : {}),
  };
  const extra: BatchTick = { tag, parcelId, unpack: !on && body.pack === true, quiet: true };
  /** Those whose shipping was already due before this press. */
  const charged = new Set(orders.filter((order) => order.shippingDueAt).map((order) => order.id));
  const results = await mapLimit(ids, 8, (id) => batchTick(request, context, id, one, extra));
  const refused = results.filter((result) => !result.ok);

  if (refused.length > 0) {
    /* All or none: what did go through is taken back, as if never pressed. */
    if (tag) {
      const back = { checkpoint: key, on: !on, undoOf: tag.undoId };
      await mapLimit(results.filter((result) => result.ok), 8, async (result) => {
        const undone = await batchTick(request, context, result.id, back, { unpack: on && body.pack === true, quiet: true });
        // Past its window already: the plain press the other way instead.
        if (!undone.ok) await batchTick(request, context, result.id, { checkpoint: key, on: !on }, { unpack: on && body.pack === true, quiet: true });
      });
    }
    const why = refused[0] as { id: string; message: string };
    const name = orders.find((order) => order.id === why.id)?.itemName ?? 'One order';
    return json(409, { error: 'box_refused', message: `${name}: ${why.message}`, results, done: 0, failed: refused.length });
  }

  if (undoing) {
    await withdrawNotices(repository, [first.buyerId], undoing).catch(() => undefined);
  } else if (!on && tag) {
    /* Taken back for the whole box at once: one word for it, not one per order. */
    const lot = inLot(first) ? await repository.getLot(first.sellerId, first.lotId) : null;
    const filed = stepForCheckpoint(lot ? routeOf(lot).steps : preLotRouteOf(first).steps, key as OrderCheckpoint, first);
    const name = renderStepText(filed?.name || (ORDER_CHECKPOINTS.includes(key as OrderCheckpoint) ? CHECKPOINT_EVENT_TEXT[key as OrderCheckpoint].replace(/\.$/, '') : key),
      { origin: lot?.originCountry, destination: lot?.destinationCountry });
    const count = orders.length;
    await notifyBuyers(repository, orders, ({ shop }) => ({
      kind: 'lot_moved',
      title: `${shop} took back a step on your ${count} orders`,
      body: `${name} - taken back.`,
    }), {
      except: first.sellerId, notBefore: tag.undoUntil, undoId: tag.undoId,
      link: `/order/${encodeURIComponent(first.id)}`,
    }).catch(() => undefined);
  } else if (on && tag && key === 'delivered') {
    /* Delivered: one notice for the whole box, written once every order in it
       is delivered - naming each one, so none is missed. It used to be one
       per order, written from parallel ticks, and a buyer could end up told
       about only one of them. */
    const fresh = (await Promise.all(ids.map((id) => repository.getOrder(id)))).filter((order): order is Order => Boolean(order));
    const held = fresh.some((order) => order.hold.state === 'held');
    const named = await orderNames(repository, first);
    const count = fresh.length;
    const names = fresh.map((order) => order.itemName).join(', ');
    await notify(repository, [first.buyerId], {
      kind: 'order_delivered',
      title: count === 1 ? `Your order from ${named.shop} was delivered` : `Your ${count} orders from ${named.shop} were delivered`,
      body: `${gistOf(names, `${count} orders`, 140)}. Tap "${held ? 'Yes, it arrived' : 'I received it'}" on each once it is in your hands`
        + ` - each counts as a completed order on your record - then rate the shop.`,
      link: count === 1 ? `/order/${encodeURIComponent(first.id)}` : '/purchases',
    }, { except: first.sellerId, notBefore: tag.undoUntil, undoId: tag.undoId }).catch(() => undefined);
  } else if (on && tag) {
    /* Anything else: one word for the box: what happened to it, and its tracking number. */
    const lot = inLot(first) ? await repository.getLot(first.sellerId, first.lotId) : null;
    const filed = stepForCheckpoint(lot ? routeOf(lot).steps : preLotRouteOf(first).steps, key as OrderCheckpoint, first);
    const name = renderStepText(filed?.name || (ORDER_CHECKPOINTS.includes(key as OrderCheckpoint) ? CHECKPOINT_EVENT_TEXT[key as OrderCheckpoint].replace(/\.$/, '') : key),
      { origin: lot?.originCountry, destination: lot?.destinationCountry });
    const count = orders.length;
    /* Shipping this very press made due is asked for in the same notice, as one sum for the box. */
    const fresh = (await Promise.all(ids.map((id) => repository.getOrder(id)))).filter((order): order is Order => Boolean(order));
    const dueNow = fresh.some((order) => order.shippingDueAt && !charged.has(order.id)) ? shippingDueWords(fresh) : null;
    await notifyBuyers(repository, orders, ({ shop }) => ({
      kind: dueNow ? 'payment_reminder' : 'lot_moved',
      title: key === 'dispatched'
        ? `${shop} dispatched your ${count} orders in one box`
        : body.pack ? `${shop} packed your ${count} orders in one box` : `Your ${count} orders from ${shop}: ${name}`,
      body: key === 'dispatched'
        ? `Courier: ${body.courier} · AWB ${body.awb}. ${dueNow ?? 'Tap to track it.'}`
        : dueNow ?? 'Tap to see it.',
    }), {
      except: first.sellerId, notBefore: tag.undoUntil, undoId: tag.undoId,
      ...(dueNow ? {} : { track: first.lotId ?? first.id }), link: `/order/${encodeURIComponent(first.id)}`,
    }).catch(() => undefined);
  }

  const parcels = parcelId ?? (orders.find((order) => order.parcelId)?.parcelId ?? null);
  return json(200, {
    results, done: results.length, failed: 0, parcelId: parcels,
    ...(tag ? { undo: { id: tag.undoId, until: tag.undoUntil, checkpoint: key, on: !on } } : {}),
  });
}

/**
 * Tells a buyer the shop has their items, with the shipping that is now due.
 *
 * One notice for everything of theirs in the lot that came in together: ticked
 * one by one or all at once, whatever is still inside its undo window is said
 * in one row, with one sum. It is written again as each is ticked or taken
 * back, and goes once nothing is left to say. `now` are the ones just ticked.
 */
async function tellReceived(repository: Awaited<ReturnType<typeof getRepository>>, about: Order, now: readonly Order[]): Promise<void> {
  try {
    const waiting = (order: Order) => order.stageHistory.find((event) => event.tick === 'india_received' && isPendingUndo(event));
    const just = new Set(now.map((order) => order.id));
    const theirs = (await repository.listOrdersForBuyer(about.buyerId)).filter((order) => order.sellerId === about.sellerId
      && order.lotId === about.lotId && !isStopped(order.status) && order.checkpoints?.india_received && (just.has(order.id) || waiting(order)));
    const group = `ntf_received_${about.sellerId}_${about.lotId}_`;
    const held = (await repository.listNotifications(about.buyerId, 50))
      .filter((row) => row.id.startsWith(group) && row.notBefore && Date.parse(row.notBefore) > Date.now());
    await Promise.all(held.map((row) => repository.deleteNotification(about.buyerId, row.id)));
    if (theirs.length === 0) return;
    const until = theirs.map((order) => waiting(order)?.undoUntil).filter((at): at is string => Boolean(at)).sort().at(-1);
    const withPhoto = theirs.some((order) => order.photos?.some((photo) => photo.step === 'india_received' && photo.showTo.includes('buyer')));
    await notifyBuyers(repository, theirs, (what) => {
      const notice = receivedNotice(what.orders, what);
      return withPhoto ? { ...notice, body: `${notice.body} It came with a photo - tap to see it.` } : notice;
    }, {
      except: about.sellerId, notBefore: until, key: `received_${about.sellerId}_${about.lotId}_${randomUUID().slice(0, 8)}`,
    });
  } catch {
    // The item is received and its shipping due either way; the order says both.
  }
}

/**
 * Tell the lot's domestic handler that a customer's parcel is cleared to
 * dispatch - or, taken back, to hold it. One row per customer in their bell,
 * the latest word on top, opening their board for the lot.
 */
async function tellHandlerReady(
  repository: Awaited<ReturnType<typeof getRepository>>,
  orders: readonly Order[],
  lot: Lot,
  on: boolean,
  options: { except?: string; notBefore?: string; undoId?: string },
): Promise<void> {
  const handlerId = lot.handler?.handlerUserId;
  if (!handlerId || orders.length === 0) return;
  const byBuyer = new Map<string, Order[]>();
  for (const order of orders) byBuyer.set(order.buyerId, [...(byBuyer.get(order.buyerId) ?? []), order]);
  for (const [buyerId, theirs] of byBuyer) {
    const names = await orderNames(repository, theirs[0]!);
    const items = theirs.length === 1 ? gistOf(theirs[0]!.itemName, '1 order', 40) : `${theirs.length} orders`;
    await notify(repository, [handlerId], {
      kind: 'ready_to_dispatch',
      title: on ? `Ready to dispatch: ${names.buyer}'s parcel` : `Hold ${names.buyer}'s parcel`,
      body: on
        ? `${names.shop} cleared ${items} to go out. Dispatch it and add the courier and AWB.`
        : `${names.shop} took back Ready to dispatch on ${items}. Do not send it yet.`,
      link: `/services/crew/${encodeURIComponent(lot.sellerId)}/${encodeURIComponent(lot.id)}`,
      group: { key: `ready:${lot.id}:${buyerId}`, actor: names.shop, title: () => (on ? `Ready to dispatch: ${names.buyer}'s parcel` : `Hold ${names.buyer}'s parcel`) },
    }, options);
  }
}

/**
 * POST /api/orders/payment-reminder - tell a customer their parcel waits on payment.
 *
 * Pressed from the Ready to dispatch panel on the lot screen, for one order or
 * every order of one customer: `{ orderIds }`. It goes as a message from the
 * shop, in the thread the two of them already have, so the customer can answer
 * it; a customer with no handle yet gets it on their bell instead. Once a day
 * for the same customer: a reminder on every tap is how a shop gets muted.
 *
 * `{ draft: true }` sends nothing: it answers with the words the shop would
 * send, the button under them, and whether it can go now, for the seller to
 * read and edit first. `{ text }` sends the seller's own words in place of
 * ours; the pay button goes under them either way.
 */
/** The longest payment reminder a seller can write. */
const REMINDER_TEXT_MAX = 1000;

async function paymentReminder(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);

  let body: { orderIds?: unknown; text?: unknown; draft?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const ids = Array.isArray(body.orderIds) ? [...new Set(body.orderIds.filter((id): id is string => typeof id === 'string'))] : [];
  if (ids.length === 0 || ids.length > 50) return error(400, 'invalid_orders', 'Name the orders to remind them about.');
  const draft = body.draft === true;
  const own = typeof body.text === 'string' ? body.text.trim() : null;
  if (body.text !== undefined && (own === null || own.length === 0)) return error(400, 'invalid_text', 'Write something to send.');
  if (own && own.length > REMINDER_TEXT_MAX) return error(400, 'invalid_text', `Keep it under ${REMINDER_TEXT_MAX} characters.`);

  const repository = await getRepository();
  const found = await Promise.all(ids.map((id) => repository.getOrder(id)));
  const orders = found.filter((order): order is Order => Boolean(order));
  if (orders.length !== ids.length) return error(404, 'not_found', 'No such order.');
  const [first] = orders;
  if (orders.some((order) => order.sellerId !== first!.sellerId || order.buyerId !== first!.buyerId)) {
    return error(400, 'invalid_orders', 'Remind one customer at a time.');
  }
  if (await lotsStoreFor(request, user, first!.sellerId) !== first!.sellerId) {
    return error(403, 'forbidden', 'Those orders are not yours to chase.');
  }

  // Only what is still owed: a checkout never placed, or an order called off, asks for nothing.
  const due = orders.filter((order) => order.placedAt !== null && !isStopped(order.status) && orderMoney(order).outstandingMinor > 0);
  if (due.length === 0) {
    return orders.some((order) => order.placedAt !== null && !isStopped(order.status))
      ? error(409, 'nothing_due', 'They have paid in full - mark it Ready to dispatch.')
      : error(409, 'nothing_due', 'Nothing is owed: that order was called off, or never placed.');
  }
  const owedMinor = due.reduce((sum, order) => sum + orderMoney(order).outstandingMinor, 0);

  const [shop, buyer] = await Promise.all([repository.getUserById(first!.sellerId), repository.getUserById(first!.buyerId)]);
  const shopName = shop?.sellerProfile?.storefrontName || shop?.displayName || 'The shop';
  const hello = buyer?.displayName ? `Hi ${buyer.displayName.split(/\s+/)[0]}, ` : 'Hi, ';
  const what = due.length === 1
    ? `your ${due[0]!.itemName} is ready to go out`
    : `your ${due.length} orders (${due.map((order) => order.itemName).join(', ')}) are ready to go out`;
  const ours = `${hello}${what}. ${rupees(owedMinor)} is still due - please pay it so we can dispatch `
    + `${due.length === 1 ? 'it' : 'them'} to you. Thank you! - ${shopName}`;
  const text = own ?? ours;
  const link = `/order/${due[0]!.id}`;
  const button = due.length === 1 ? { href: link, label: 'View order & pay' } : { href: '/purchases', label: `View your ${due.length} orders & pay` };
  const title = `A reminder from ${shopName}`;

  /* Once a day for this customer, whatever the words: the seller can edit
     them, so the same reminder again need not be the same text. */
  const DAY = 86_400_000;
  const recent = await repository.listNotifications(first!.buyerId, 50);
  const sentBell = recent.some((row) => (row.kind === 'seller_nudge' || row.kind === 'payment_reminder') && row.title === title && Date.now() - Date.parse(row.createdAt) < DAY);
  const ends = [shop && shopVoice(shop), buyer && personVoice(buyer)];
  const thread = ends[0] && ends[1] ? threadIdFor(ends[0].handle, ends[1].handle) : null;
  const sentMessage = thread
    ? (await repository.listMessages(thread, 30)).some((message) => message.from.userId === first!.sellerId
      && Boolean(message.link?.label.endsWith('& pay')) && Date.now() - Date.parse(message.createdAt) < DAY)
    : false;
  const tooSoon = sentBell || sentMessage;
  if (draft) {
    return json(200, {
      draft: true, text: ours, button: { label: button.label }, owedMinor, currency: due[0]!.currency,
      via: thread ? 'message' : 'bell', tooSoon,
      /* For "Send + WhatsApp": the number the seller's WhatsApp opens a chat
         with (already on the lot board for them), and the page the pay
         button opens, to put under the words there too. */
      whatsapp: { phone: buyer?.phone ?? null, payPath: button.href },
    });
  }
  if (tooSoon) return error(429, 'too_soon', 'They were reminded about this in the last 24 hrs.');

  const message = await messageFromShop(repository, first!.sellerId, first!.buyerId, text, user.id, button);
  if (message) {
    // Where the seller can read the conversation it went into.
    return json(200, { sent: true, via: 'message', thread: `/messages/${encodeURIComponent(message.to.handle)}?as=${encodeURIComponent(message.from.handle)}` });
  }
  await notify(repository, [first!.buyerId], { kind: 'payment_reminder', title, body: text, link }, { except: user.id });
  return json(200, { sent: true, via: 'bell', thread: null });
}

export const lotBoardRoute = handler(lotBoard);
export const deleteLotRoute = handler(deleteLot);
export const setCheckpointRoute = handler(setCheckpoint);
export const setCheckpointsRoute = handler(setCheckpoints);
export const paymentReminderRoute = handler(paymentReminder);
export const myLotsRoute = handler(myLots);
export const createLotRoute = handler(createLot);
export const lotContentsRoute = handler(lotContents);
export const assignToLotRoute = handler(assignToLot);
export const setTrackingRoute = handler(setTracking);
export const setCrewRoute = handler(setCrew);
export const updateLotDetailsRoute = handler(updateLotDetails);
export const orderTrackingRoute = handler(orderTracking);

const anon = { authLevel: 'anonymous' } as const;
app.http('lot-crew', { ...anon, methods: ['POST'], route: 'lots/{id}/crew', handler: setCrewRoute });
app.http('me-lots', { ...anon, methods: ['GET'], route: 'me/lots', handler: myLotsRoute });
app.http('lot-create', { ...anon, methods: ['POST'], route: 'lots', handler: createLotRoute });
app.http('lot-contents', { ...anon, methods: ['GET'], route: 'lots/{id}/contents', handler: lotContentsRoute });
app.http('lot-assign', { ...anon, methods: ['POST'], route: 'lots/{id}/assign', handler: assignToLotRoute });
app.http('lot-tracking', { ...anon, methods: ['POST'], route: 'lots/{id}/tracking', handler: setTrackingRoute });
app.http('lot-details', { ...anon, methods: ['POST'], route: 'lots/{id}/details', handler: updateLotDetailsRoute });
app.http('lot-delete', { ...anon, methods: ['POST'], route: 'lots/{id}/delete', handler: deleteLotRoute });
app.http('lot-board', { ...anon, methods: ['GET'], route: 'lots/{id}/board', handler: lotBoardRoute });
app.http('order-checkpoint', { ...anon, methods: ['POST'], route: 'orders/{id}/checkpoint', handler: setCheckpointRoute });
app.http('order-checkpoints', { ...anon, methods: ['POST'], route: 'orders/checkpoints', handler: setCheckpointsRoute });
app.http('order-payment-reminder', { ...anon, methods: ['POST'], route: 'orders/payment-reminder', handler: paymentReminderRoute });
app.http('order-tracking', { ...anon, methods: ['GET'], route: 'orders/{id}', handler: orderTrackingRoute });

/**
 * What the order page says about the pre-order this order is in: where it has
 * got to, when it is expected, and - after a release slip - the new date and
 * whether the buyer may swap the order for a refund.
 */
function preOrderFacts(pre: NonNullable<Listing['preOrder']>, order: Order) {
  const inThisRun = !pre.roundFrom || (order.placedAt ?? order.createdAt) >= pre.roundFrom;
  const stage = !inThisRun ? 'going'
    : pre.closedAt ? 'closed'
      : pre.decisionDueAt ? 'deciding'
        : pre.filledAt || pre.proceededShortAt ? 'going' : 'filling';
  const slipped = Boolean(pre.releaseSlippedAt && pre.releaseWasAt && order.placedAt && order.placedAt < pre.releaseSlippedAt);
  return {
    joined: pre.filledCount,
    threshold: pre.fillThreshold,
    cutoffAt: pre.cutoffAt,
    stage,
    released: pre.released === true,
    release: pre.released ? null : releaseWindow(pre.releaseAt)?.label ?? null,
    slip: slipped ? {
      at: pre.releaseSlippedAt!,
      was: releaseWindow(pre.releaseWasAt)?.label ?? null,
      now: releaseWindow(pre.releaseAt)?.label ?? null,
      dueBy: dueBy(order),
    } : null,
    slipRefundable: slipped && pre.slipRefund === true && slipRefundOpen(order),
  };
}
