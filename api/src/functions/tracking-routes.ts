import { repriceBasket } from '../offers.js';
import { receiveFirst, lotReachedShop, namesReceiving, readyToSend, receivedNotice, saveShippingDue, syncShippingDue } from '../shipping-due.js';
import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { AWAITING_LOT_ID, DIRECT_LOT_ID, LOT_CLOSED_MESSAGE, asBuyerSees, inLot, isDirect, lotIsDone, lotPhase } from '../../../shared/fulfilment.js';
import type { Listing, Lot, Order, StageEvent, User } from '../../../shared/models.js';
import { acceptedPlace, preOrderBlock, repriceCheckout, unavailableReason } from './placement.js';
import {
  BUILT_IN_ROUTE, coarseStage, currentStepOf, learnedStepDays, lotNo, lotNumberFrom, lotRefOf, lotTag, itemStepOn, lotEndIndex, lotOffset, normaliseSteps, renderStepText, routeJoinsLot, routeOf, sameSteps, stepForStage, stepId, type LotRoute, type StageIcon, type StepAssignee, type StepSide, type StepTrigger, type TrackingRoute, ticksOf
} from '../../../shared/routes.js';
import { actionsFor, canJoinLot, filedStatus, isCancelledLike, isStopped, shippingOwedMinor, shippingToComeMinor, travellingStatus } from '../../../shared/orders.js';
import { creditIsLive, isMultiple, methodOf, orderMoney } from '../../../shared/payments.js';
import { lineCount, orderLines } from '../../../shared/pieces.js';
import { AuthError, getAuthService } from '../auth/index.js';
import { forwarderWorks } from '../service-access.js';
import { listingsAt } from '../data/batch.js';
import { getRepository } from '../data/index.js';
import { StaleWriteError } from '../data/concurrency.js';
import { followsItsLot, mapLimit, tellLot } from '../data/lot-view.js';
import {
  afterDelivered, deliver, dropFromCollection, isDeliveryLocked, lockedReason, settleAll, syncLotDelivery, undeliver,
} from '../delivery.js';
import { autoReleaseDays } from '../settings.js';
import { capital, notifyBuyers } from './notify.js';
import { error, handler, json } from './http.js';
import { lotsStoreFor, ownedLot } from './fulfilment-routes.js';
import { can } from '../../../shared/stores.js';
import { UNDO_EXPIRED, canUndo, undoTag, withdrawNotices, withoutUndo } from './undo.js';
import { checkButtons, holdsLotBack, withButtons } from '../../../shared/buttons.js';
import { commonSteps, readButtonLibrary, routeSamples } from '../route-library.js';
import { shopDays } from '../step-days.js';

/**
 * Routes, the items that ride them, and moving a lot one step.
 *
 * The lot is the tracking engine and an item inherits its progress. That is
 * the whole design: one click moves thirty-four items, because moving them one
 * at a time is the work nobody did, which is why buyers used to ask instead.
 *
 * Kept out of `fulfilment-routes` because that module is the physical
 * checkpoint board - what each individual piece has done - and this is the
 * consignment's own ladder. They meet in exactly one place: the coarse stage,
 * which this module writes and that one reads.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/* Longest words a person can store on a route or a lot's timeline. Every
   lot carries a copy of its route and its whole history in one document,
   and each note goes out as a push notice, so none of it is left unbounded. */
const ROUTE_NAME_MAX = 80;
const ROUTE_STEPS_MAX = 40;
const STEP_NAME_MAX = 120;
const STEP_TEXT_MAX = 500;
const NOTE_MAX = 1000;
const TRACKING_ID_MAX = 80;
const SHIPPER_MAX = 80;

/** Trimmed and cut to `max` characters; blank comes back as undefined. */
function clip(value: unknown, max: number): string | undefined {
  return typeof value === 'string' ? value.trim().slice(0, max) || undefined : undefined;
}

/* ── Route templates ───────────────────────────────────────────────────── */

/**
 * GET /api/routes - the ladders this shop has written, and the two it starts with.
 *
 * The built-in one is handed over rather than assumed, so the picker can offer
 * it by name and the builder can open with something to edit instead of an
 * empty list nobody knows how to fill.
 */
async function listRoutes(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();
  // A team member opening a lot picks from the shop's routes, not their own.
  const sellerId = await lotsStoreFor(request, user, request.query.get('store') ?? undefined);
  if (!sellerId) return error(403, 'forbidden', 'You cannot work the lots in that store.');
  const [routes, lots, samples, common, buttonLibrary] = await Promise.all([
    repository.listRoutes(sellerId), repository.listLots({ sellerId }), routeSamples(repository),
    commonSteps(repository), readButtonLibrary(repository),
  ]);

  /* How many unfinished lots ride each route, and how many of those carry an
     older copy of it - so a list can say "on 3 lots" and offer the update. */
  const usage: Record<string, { lots: number; behind: number }> = {};
  for (const route of routes) {
    const on = lots.filter((lot) => !lotIsDone(lot) && lot.route?.routeId === route.id);
    usage[route.id] = {
      lots: on.length,
      behind: on.filter((lot) => !sameSteps(routeOf(lot).steps, withButtons(route.steps))).length,
    };
  }

  return json(200, {
    routes,
    usage,
    /* What each step has really taken on this shop's own lots, so "usually
       N days" can start from the shop's history instead of a guess. */
    learnedDays: learnedStepDays(lots),
    builtIn: BUILT_IN_ROUTE,
    /*
     * The shapes a shop can start from.
     *
     * Sent rather than bundled into the app so the set can grow without a
     * deploy of the frontend, and so both ends agree about what a preset is.
     * They are not saved routes: picking one fills the editor in, and it only
     * becomes a route of the shop's own when they save it.
     */
    /* Every sample is one list now, kept by the operators; the two kinds it
       used to be split into arrive together as routeTemplates. */
    presets: [],
    /** What "Start from common steps" opens with, as the operators keep it. */
    suggested: common,
    /** The buttons "+ Step" offers, as the operators keep them. */
    buttonLibrary,
    /**
     * The logistics-scenario cards: where an order enters the lot's journey.
     * Same shape as `presets`, sent the same way for the same reason.
     */
    routeTemplates: samples,
  });
}

interface RouteBody {
  id?: string;
  name?: string;
  steps?: {
    id?: string; name?: string; description?: string; side?: StepSide; trigger?: StepTrigger;
    stageId?: string; stageName?: string; stageIcon?: string; locked?: boolean; forward?: boolean;
    waitMessage?: string; lastMile?: boolean; button?: string; custom?: boolean; assignee?: StepAssignee; typicalDays?: number;
  }[];
}

/** POST /api/routes - write a ladder, or correct one. */
async function saveRoute(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);

  let body: RouteBody;
  try {
    body = (await request.json()) as RouteBody;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const name = clip(body.name, ROUTE_NAME_MAX);
  if (!name) return error(400, 'invalid_route', 'Give the route a name.');
  if (!Array.isArray(body.steps ?? [])) return error(400, 'invalid_route', 'Steps must be a list.');
  if ((body.steps ?? []).length > ROUTE_STEPS_MAX) {
    return error(400, 'invalid_route', `A route can have at most ${ROUTE_STEPS_MAX} steps.`);
  }

  // stageIcon arrives as an arbitrary string from the request body;
  // normaliseSteps is what actually validates it against the known set.
  const written = normaliseSteps(
    (body.steps ?? []).map((step) => ({
      ...step,
      name: typeof step?.name === 'string' ? step.name.slice(0, STEP_NAME_MAX) : '',
      description: typeof step?.description === 'string' ? step.description.slice(0, STEP_TEXT_MAX) : '',
      waitMessage: typeof step?.waitMessage === 'string' ? step.waitMessage.slice(0, STEP_TEXT_MAX) : undefined,
      stageName: typeof step?.stageName === 'string' ? step.stageName.slice(0, STEP_NAME_MAX) : undefined,
      stageIcon: step?.stageIcon as StageIcon | undefined,
    })),
    { keepButtons: true },
  );
  // Two, because one step is a state and not a journey - and because a buyer
  // reading a single-step timeline learns nothing a status word would not say.
  if (written.length < 2) {
    return error(400, 'invalid_route', 'A route needs at least two steps.');
  }
  /* The buttons are handed out here, whatever the request said: in order,
     Dispatched and Delivered last, none on a step the lot moves. What is
     left to get wrong is the words, and a button whose words say something
     it does not do is refused rather than stored. */
  const steps = withButtons(written);
  const wrong = checkButtons(steps).find((problem) => problem.level === 'error');
  if (wrong) return error(400, 'invalid_route', wrong.text);

  const repository = await getRepository();
  const now = new Date().toISOString();

  if (body.id) {
    const existing = await repository.getRoute(user.id, body.id);
    if (!existing) return error(404, 'not_found', 'No such route.');
    const route = await repository.saveRoute({ ...existing, name, steps, updatedAt: now });
    /* Saving only ever stores the route. The lots already on it keep their
       own copy until the seller says otherwise - the Studio asks straight
       after this, with the count returned here - so a save never fails, or
       rewrites twenty buyers' timelines, because of a lot it did not mean to
       touch. A route that no longer joins a lot cannot be given to one. */
    let lotsBehind = 0;
    try {
      lotsBehind = routeJoinsLot(route) ? (await lotsBehindOf(repository, user.id, route)).length : 0;
    } catch {
      lotsBehind = 0;
    }
    return json(200, { route, lotsBehind });
  }

  return json(201, {
    route: await repository.saveRoute({
      id: `rt_${randomUUID().slice(0, 12)}`,
      sellerId: user.id,
      name,
      steps,
      createdAt: now,
      updatedAt: now,
    }),
  });
}

/**
 * POST /api/routes/{id}/delete - drop a template.
 *
 * The lots already travelling it are unaffected: each carries its own copy,
 * which is the reason they carry one.
 */
async function deleteRoute(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A route id is required.');

  const repository = await getRepository();
  const gone = await repository.deleteRoute(user.id, id);
  if (!gone) return error(404, 'not_found', 'No such route.');
  return json(200, { deleted: id });
}

/* ── Filling a lot ───────────────────────────────────────────────────── */

/** An item as the "what can go in this lot" list shows it. */
function itemCard(order: Order, buyers: Map<string, User>) {
  const buyer = buyers.get(order.buyerId);
  return {
    id: order.id,
    listingId: order.listingId,
    itemName: order.itemName,
    condition: order.condition,
    quantity: order.quantity,
    buyerId: order.buyerId,
    buyerName: buyer?.displayName ?? 'Unknown',
    buyerHandle: buyer?.username ?? null,
    unitWeightGrams: order.unitWeightGrams,
    createdAt: order.createdAt,
  };
}

async function namesFor(repository: Repo, orders: readonly Order[]): Promise<Map<string, User>> {
  const people = await repository.listUsersByIds([...new Set(orders.map((o) => o.buyerId))]);
  return new Map(people.map((person) => [person.id, person]));
}

/**
 * GET /api/lots/{id}/candidates - what could go in this lot.
 *
 * Everything this shop has sold that is bound for a lot and is not in one.
 * Not "every order ever": a domestic sale is never going in a crate, and an
 * item already in another lot would have to be taken out of it first.
 */
async function lotCandidates(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot } = await ownedLot(request, id);

  const repository = await getRepository();
  const waiting = (await repository.listOrdersAwaitingLot(lot.sellerId)).filter(canJoinLot);

  const query = request.query.get('q')?.trim().toLowerCase();
  const buyers = await namesFor(repository, waiting);
  const items = waiting
    .map((order) => itemCard(order, buyers))
    .filter((item) =>
      !query || `${item.itemName} ${item.buyerName}`.toLowerCase().includes(query));

  return json(200, { items });
}

/**
 * POST /api/lots/{id}/items - put items in the lot.
 *
 * Moving an item is a partition move in the store, so it goes through the
 * repository's own method rather than a plain update. The item keeps its own
 * history and gains an entry saying where it went, so a buyer sees "added to
 * lot" rather than their timeline silently growing five new steps.
 */
async function addItems(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot, userId } = await ownedLot(request, id);

  let body: { orderIds?: string[] };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const wanted = [...new Set(body.orderIds ?? [])].filter(Boolean);
  if (wanted.length === 0) return error(400, 'invalid_request', 'Pick at least one item.');
  if (lotIsDone(lot)) return error(409, 'lot_done', 'That lot is finished. Add these to an open lot instead.');
  if (lot.status === 'filled') return error(409, 'lot_closed', LOT_CLOSED);

  const repository = await getRepository();
  const route = routeOf(lot);
  const index = currentStepOf(lot);
  const now = new Date().toISOString();

  /* Everything this shop has waiting for a lot is one single-partition read,
     where looking each order up by id was a query across every partition,
     one after another. Somebody else's item, a domestic sale, or one already
     riding in a lot is simply not in it: all three are refusals, and none is
     worth failing the whole request over when the other nine are fine. */
  const want = new Set(wanted);
  const waiting = (await repository.listOrdersAwaitingLot(lot.sellerId)).filter((order) => want.has(order.id) && canJoinLot(order));
  const moves = await mapLimit(waiting, 6, (order) => {
    /* Filed where the item is, not where the lot is. A parcel already counted
       into the warehouse joined its lot there, and recording the lot's own
       step put "travelling with lot" above an arrival that happened first. */
    const at = itemStepOn(route, index, undefined, ticksOf(order));

    const event: StageEvent = {
      stage: coarseStage(route, at),
      step: route.steps[at]?.name,
      enteredAt: now,
      kind: 'joined',
      lot: lotRefOf(lot),
      note: null,
      recordedBy: userId,
    };
    return repository.moveOrderToLot(
      {
        ...order,
        lotId: lot.id,
        stage: coarseStage(route, at),
        currentStep: at,
        stageHistory: [...order.stageHistory, event],
        status: filedStatus(order.status),
        updatedAt: now,
      },
      AWAITING_LOT_ID,
    ).catch((err: unknown) => {
      // Moved elsewhere at the same moment: that one is simply not added.
      if (err instanceof StaleWriteError) return null;
      throw err;
    });
  });
  const added = moves.filter((order): order is Order => order !== null);

  if (added.length > 0) {
    await notifyBuyers(repository, added, ({ items, shop }) => ({
      kind: 'lot_moved',
      title: `${shop} put ${items} in ${lotTag(lot.name)}`,
      body: `It travels with the lot now: ${route.name}.`,
    }), { except: lot.sellerId, track: lot.id });
    // Offers that count items in the same lot may have just been earned.
    for (const buyerId of new Set(added.map((order) => order.buyerId))) {
      await repriceBasket(repository, lot.sellerId, buyerId, 'lot');
    }
  }

  return json(200, { added: added.length, orderIds: added.map((order) => order.id) });
}

/* ── Moving the lot ──────────────────────────────────────────────────── */

/**
 * POST /api/lots/{id}/step - move the lot along its route.
 *
 * One click, every item. The alternative - the seller ticking thirty-four
 * items through nine steps each - is 306 actions for one consignment, which is
 * why nobody did it and why buyers asked instead.
 *
 * Backwards is allowed, because the commonest correction on any board is a
 * button pressed once too often, and a seller who cannot undo it will tell
 * twenty buyers their crate has cleared customs when it has not.
 */
async function stepLot(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  /* The shop moves its own lots. A forwarder moves somebody else's, named
     by `?store=`, and only onto the steps the shop's route handed them. */
  const store = request.query.get('store');
  const { lot, userId, asForwarder } = store ? await forwardedLot(request, store, id) : { ...(await ownedLot(request, id)), asForwarder: false };

  let body: { to?: number; note?: string; trackingId?: string; shipper?: string; undoOf?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const route = routeOf(lot);
  const from = currentStepOf(lot);
  const target = typeof body.to === 'number' ? Math.trunc(body.to) : from + 1;
  if (asForwarder && !body.undoOf && route.steps[target]?.assignee !== 'forwarder') {
    return error(403, 'forbidden', 'The shop’s route has not handed that move to the forwarder.');
  }

  /* Taking back a move made in the last three minutes: back to where it was,
     with the move gone from every timeline and its notices withdrawn - as
     if it never happened, because as far as any buyer knows it did not. */
  if (body.undoOf) {
    if (!canUndo(lot.stageHistory, body.undoOf) || typeof body.to !== 'number') {
      return error(409, 'undo_expired', UNDO_EXPIRED);
    }
    // A forwarder takes back only their own moves.
    if (asForwarder && !lot.stageHistory.some((event) => event.undoId === body.undoOf && event.recordedBy === userId)) {
      return error(403, 'forbidden', 'Only the shop can take back a move it made.');
    }
    const undoId = body.undoOf;
    /* Only the latest move can be taken back, and only to where it started.
       The position comes from the move itself, not the request: trusting
       `to` let an undo jump the lot anywhere - past items still being held
       back, past where it is unpacked, or, for a forwarder, onto steps the
       shop never handed them. */
    const moves = lot.stageHistory.filter((event) => event.movedLot);
    const undone = moves[moves.length - 1];
    if (!undone || undone.undoId !== undoId) {
      return error(409, 'undo_expired', 'Only the latest move can be taken back. Move the lot as a normal step instead.');
    }
    const back = Math.max(0, Math.min(route.steps.length - 1,
      typeof undone.undoFrom === 'number' ? undone.undoFrom : Math.max(lotFloor(route), Math.min(target, lotEndIndex(route)))));
    const repository = await getRepository();
    const now = new Date().toISOString();
    const stage = coarseStage(route, back);
    /* The lot alone: every item still following it reads the position it
       is back at, and the move it no longer has. `movedSeq` stays the
       undone move's, so an item placed on its own since keeps its place. */
    const touched = (await repository.listOrdersForLot(lot.id))
      .filter((order) => order.stageHistory.some((event) => event.undoId === undoId));
    const restored = await repository.updateLot({
      ...lot,
      currentStep: back,
      stage,
      stageHistory: withoutUndo(lot.stageHistory, undoId),
      updatedAt: now,
    });
    // It had not reached the shop after all: shipping is not due yet either.
    if (lotReachedShop(lot) && !lotReachedShop(restored)) {
      await saveShippingDue(repository, restored, await repository.listOrdersForLot(lot.id), now);
    }
    await withdrawNotices(repository, touched.map((order) => order.buyerId), undoId);
    return json(200, { lot: restored, ordersUpdated: touched.length, undone: true });
  }

  /* A lot may not be stepped into the half of the route that happens to one
     item at a time. The floor is one short of its own first step, which is
     where a lot sits while it is still filling. */
  if (target < lotFloor(route)) {
    return error(409, 'no_such_step', 'That lot is already at the start of its own steps; the ones before it happen to each item.');
  }
  if (target >= route.steps.length) {
    return error(409, 'no_such_step', 'That lot is at the end of its route.');
  }
  /* A finished lot stays finished. Moving it back re-opened it with every
     item already delivered, and nothing would ever close it again. */
  if (lotIsDone(lot)) {
    return error(409, 'lot_done', 'Every item in this lot has been delivered, so the lot no longer moves. Move a single item from its order instead.');
  }
  if (target === from) return json(200, { lot, ordersUpdated: 0 });
  /* A lot sets off only once it is shut: until then orders can still join,
     and a box that is on its way cannot take another piece. Closing it is
     its own press (POST /lots/{id}/close), so the seller decides when the
     box is full rather than finding out it was shut by a move. */
  if (target > from && from < lotOffset(route) && lot.status !== 'filled') {
    return error(409, 'lot_open', LOT_OPEN);
  }
  /* The crate stops where it is unpacked. From there each item goes to its own
     buyer - dispatched and delivered one at a time - and the lot closes
     itself once the last of them has arrived. */
  if (target > lotEndIndex(route)) {
    return error(
      409,
      'deliver_individually',
      'This lot has been unpacked. Dispatch and mark each item delivered on its own; the lot closes when the last one arrives.',
    );
  }

  /* The lot carries every order in it, so it waits for the slowest: an
     order that has not had its own buttons pressed up to this step is
     progressed or cancelled first, or its buyer would read a step their
     parcel never reached. Going back is always allowed. */
  const repository = await getRepository();
  if (target > from) {
    const vars = { origin: lot.originCountry, destination: lot.destinationCountry };
    const held = (await repository.listOrdersForLot(lot.id))
      .filter((order) => !isStopped(order.status) && order.status !== 'delivered')
      .map((order) => ({ order, needs: holdsLotBack(route.steps, target, ticksOf(order), vars) }))
      .filter((entry) => entry.needs !== null);
    if (held.length > 0) {
      const first = held[0]!;
      const buyers = await namesFor(repository, held.map((entry) => entry.order));
      /* Every item in the way, not just the first: a seller told about one
         fixes it, presses Move, and is told about the next. */
      const list = held.map(({ order, needs }) => ({
        orderId: order.id,
        itemName: order.itemName,
        quantity: order.quantity,
        buyerName: buyers.get(order.buyerId)?.displayName ?? 'Buyer',
        key: needs!.key,
        label: needs!.label,
        step: needs!.step,
      }));
      return json(409, {
        error: 'orders_not_ready',
        held: list,
        message:
        held.length === 1
          ? `${first.order.itemName} still needs “${first.needs!.label}”. Press it, or cancel that order, to move the lot.`
          : `${held.length} orders still need their earlier buttons pressed - ${first.order.itemName} needs “${first.needs!.label}”. Press them, or cancel those orders, to move the lot.`,
      });
    }
  }

  const step = route.steps[target]!;
  /* A hand-over's courier and tracking ID are optional: a seller often has
     them only later. Whatever is left blank is simply not stored, so the
     buyer never reads an empty "Courier:" line - they read what was given,
     or nothing. */
  const stage = coarseStage(route, target);
  const now = new Date().toISOString();
  const event: StageEvent = {
    stage,
    step: step.name,
    enteredAt: now,
    note: clip(body.note, NOTE_MAX) ?? null,
    recordedBy: userId,
    // Only kept where the step this move lands on is actually a hand-over -
    // a stray trackingId sent against a step nobody flagged `forward` would
    // read as tracking for a leg that never had a carrier.
    trackingId: step.forward ? clip(body.trackingId, TRACKING_ID_MAX) : undefined,
    shipper: step.forward ? clip(body.shipper, SHIPPER_MAX) : undefined,
    ...undoTag(now),
    undoFrom: from,
  };

  /* One write, however many items are in the crate. Every item still in it
     reads its position and this event off the lot (data/lot-view.ts) - and
     an item the seller had moved on its own is brought back in line by this
     move. Called-off and refunded orders stay where they stopped, an item
     already delivered on its own has left the crate, and one already on its
     way keeps `shipped`; one not yet paid for keeps its Pay. */
  const updated = await repository.updateLot({
    ...lot,
    currentStep: target,
    stage,
    ...tellLot(lot, event, { moved: true }),
    status: lot.status === 'closed' ? 'open' : lot.status,
    updatedAt: now,
  });

  const orders = await repository.listOrdersForLot(lot.id);
  let live = orders.filter((order) => !isStopped(order.status) && order.status !== 'delivered');
  /* The move that brings the crate to the shop, or takes it back out: what it
     carried can now be sent, so its shipping falls due - or no longer is.
     These are the one kind of move that writes the items too. */
  const reached = lotReachedShop(updated);
  const arriving = reached && !lotReachedShop(lot);
  /* Not the ones the shop already had on their own: their buyers were told then. */
  const received = new Set(arriving
    ? live.filter((order) => !order.shippingDueAt && !order.checkpoints?.india_received && order.status !== 'shipped').map((order) => order.id)
    : []);
  if (reached !== lotReachedShop(lot)) live = await saveShippingDue(repository, updated, live, now);

  // The notification the whole product is really for: twenty people paid for
  // one shipment weeks ago and have no way of knowing it cleared customs
  // unless somebody tells them.
  /* Back a step is a step taken back, and says so: told as "Lot: <earlier
     step>" it read like news of progress, and the buyer never learnt that
     what they were told before had been undone. */
  const vars = { origin: lot.originCountry, destination: lot.destinationCountry };
  const backFrom = target < from ? route.steps[from]?.name : undefined;
  if (received.size > 0) {
    await notifyBuyers(repository, live.filter((order) => received.has(order.id)), (what) => {
      const notice = receivedNotice(what.orders, what, namesReceiving(lot) ? null : renderStepText(step.name, vars));
      return { ...notice, body: `${notice.body} ${what.orders.length === 1 ? 'It' : 'They'} travelled with ${lotTag(lot.name)}.` };
    }, {
      except: lot.sellerId, notBefore: event.undoUntil, undoId: event.undoId,
    });
  }
  await notifyBuyers(repository, live.filter((order) => !received.has(order.id)), ({ items, shop }) => (backFrom ? {
    kind: 'lot_moved',
    title: `${shop} took back a step on ${items}`,
    body: `${renderStepText(backFrom, vars)} - taken back. It is at ${renderStepText(step.name, vars)} again.`,
  } : {
    kind: 'lot_moved',
    title: `${capital(items)} from ${shop}: ${renderStepText(step.name, vars)}`,
    body: `Travelling with ${lotTag(lot.name)}. Tap to see where it is.`,
  }), {
    except: lot.sellerId, notBefore: event.undoUntil, undoId: event.undoId,
    /* Progress folds into one row per lot, the latest step on top; a step
       taken back is a row of its own, so it never hides the news before it. */
    ...(backFrom ? {} : { track: lot.id }),
  });

  return json(200, {
    lot: updated,
    ordersUpdated: live.length,
    undo: { id: event.undoId, until: event.undoUntil, to: from },
  });
}

/** The lowest step a lot sits on: one short of its own first step, where it waits while filling. */
function lotFloor(route: LotRoute): number {
  return Math.max(0, lotOffset(route) - 1);
}

/** A lot this person moves as the forwarder booked on it. */
async function forwardedLot(request: HttpRequest, sellerId: string, lotId: string): Promise<{ lot: Lot; userId: string; asForwarder: true }> {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const lot = await repository.getLot(sellerId, lotId);
  if (!lot || !(await forwarderWorks(repository, lot, user.id))) throw AuthError.forbidden('That lot is not yours to move.');
  return { lot, userId: user.id, asForwarder: true };
}

/**
 * POST /api/lots/{id}/route - put this lot on a different ladder.
 *
 * A shop picks a route when it opens a lot, which is before it knows whether
 * the forwarder will clear customs or the shop will. Getting it wrong used to
 * mean the lot travelled the wrong words to the end, because a route is copied
 * onto the lot and nothing could copy another one over it.
 *
 * The position moves with it. Where the lot had got to is a fact about the
 * shipment, not about the list it was being described with, so it is carried
 * across through the coarse stage the two ladders share rather than reset to
 * the beginning or left pointing at a rung that no longer exists.
 */
async function setLotRoute(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot, userId } = await ownedLot(request, id);

  let body: { routeId?: string | null; note?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  if (lotIsDone(lot)) {
    return error(409, 'lot_done', 'This lot is finished, so its route can no longer change.');
  }

  /* A copy, like every route a lot carries: editing the template later must
     not rewrite a timeline somebody has been reading for three weeks. */
  let next: LotRoute = BUILT_IN_ROUTE;
  if (body.routeId) {
    const template = await repository.getRoute(lot.sellerId, body.routeId);
    if (!template) return error(404, 'not_found', 'No such route.');
    if (!routeJoinsLot(template)) return error(400, 'invalid_route', NEVER_JOINS);
    next = { routeId: template.id, name: template.name, steps: withButtons(template.steps) };
  }

  /* The same route is only refused when nothing in it changed: a route edited
     since this lot was given it is exactly what a seller re-picks it for. */
  const before = routeOf(lot);
  if (before.routeId === next.routeId && before.name === next.name && sameSteps(before.steps, next.steps)) {
    return error(409, 'same_route', 'That lot already travels this route, and the route has not changed since.');
  }

  const result = await rerouteLot(repository, lot, next, userId, body.note);
  return json(200, result);
}

/** Said wherever a lot is refused a route with no lot steps. */
const NEVER_JOINS = 'That route never joins a lot - it is for items shipped one by one. Pick a route with steps in the lot.';

/**
 * Put one lot on a new copy of a route, carrying its position across.
 *
 * Shared by changing a lot's route and by pushing an edited route out to
 * every lot on it, so the two cannot disagree about where a lot ends up.
 */
async function rerouteLot(repository: Repo, lot: Lot, next: LotRoute, userId: string, note?: string) {
  const before = routeOf(lot);
  const at = reroutedStep(lot, next);
  const stage = coarseStage(next, at);
  const now = new Date().toISOString();
  const updatedRoute = before.routeId !== null && before.routeId === next.routeId;
  const said = note?.trim()
    || (updatedRoute ? `The steps of ${next.name} were updated.` : `Now tracked as ${next.name}.`);
  const event: StageEvent = {
    stage,
    step: next.steps[at]?.name,
    enteredAt: now,
    kind: 'note',
    note: said,
    recordedBy: userId,
  };

  /* The same route with its steps edited is a correction, not news: the
     lot's history and the buyers' inboxes stay quiet unless the seller said
     something. A different route is a change the buyer should hear about. */
  const quiet = updatedRoute && !note?.trim();
  /* Read before the lot changes, while it still says which items hold a
     place of their own rather than following the lot. */
  const orders = (await repository.listOrdersForLot(lot.id))
    .filter((order) => !isStopped(order.status) && order.status !== 'delivered');
  const updated = await repository.updateLot({
    ...lot,
    route: next,
    currentStep: at,
    stage,
    ...tellLot(lot, quiet ? null : event, { moved: true }),
    updatedAt: now,
  });

  /* An item following its lot reads the new ladder off the lot. Only one the
     seller placed on its own needs writing, because its position indexes into
     the old ladder: it keeps that step when the step survived the edit, and
     otherwise joins the lot - or, on a lot still filling, its own buttons. A
     delivered one keeps where it ended. */
  await mapLimit(
    orders.filter((order) => !followsItsLot(order) && typeof order.currentStep === 'number'),
    8,
    (order) => {
      const placed = order.currentStep!;
      const kept = updatedRoute ? next.steps.findIndex((step) => step.id === before.steps[placed]?.id) : -1;
      const itemAt = kept >= 0 ? kept : at >= lotOffset(next) ? at : undefined;
      return repository.updateOrder({
        ...order,
        stage: itemAt === undefined || itemAt === at ? stage : coarseStage(next, itemAt),
        currentStep: itemAt,
        // Placed against the new ladder now, so the lot's move here does not
        // take it back off that place.
        positionSeq: updated.seq,
        updatedAt: now,
      });
    },
  );

  if (!quiet) await notifyBuyers(repository, orders, ({ items, shop }) => ({
    kind: 'lot_moved',
    title: `${capital(items)} from ${shop}: tracking updated`,
    body: said,
  }), { except: lot.sellerId, track: lot.id });

  return { lot: updated, ordersUpdated: orders.length };
}

/**
 * Where a lot lands on a new copy of a route.
 *
 * Carried across by the step itself when it survived the edit, then by the
 * stage the two ladders share, so a lot halfway to India stays halfway to
 * India rather than starting again - except a lot still filling, which has
 * taken none of its own steps and stays filling on the new ladder.
 */
function reroutedStep(lot: Lot, next: LotRoute): number {
  const before = routeOf(lot);
  const was = currentStepOf(lot);
  const sameStep = before.routeId !== null && before.routeId === next.routeId
    ? next.steps.findIndex((step) => step.id === before.steps[was]?.id)
    : -1;
  return was < lotOffset(before)
    ? Math.max(0, lotOffset(next) - 1)
    // Never onto a step that happens to one item, nor past where the lot is unpacked.
    : Math.max(lotOffset(next) - 1, Math.min(
      sameStep >= 0 ? sameStep : stepForStage(next, coarseStage(before, was)), lotEndIndex(next)));
}

/** The shop's unfinished lots on this route whose copy is older than the route now is. */
async function lotsBehindOf(repository: Repo, sellerId: string, route: TrackingRoute): Promise<Lot[]> {
  const lots = await repository.listLots({ sellerId });
  return lots.filter((lot) => !lotIsDone(lot) && lot.route?.routeId === route.id
    && !sameSteps(routeOf(lot).steps, withButtons(route.steps)));
}

/**
 * POST /api/routes/{id}/apply - give every unfinished lot on this route its
 * latest steps.
 *
 * A lot keeps its own copy so an edit never rewrites a timeline behind a
 * buyer's back; this is the seller deciding, after the edit, that it should.
 */
async function applyRoute(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A route id is required.');

  const repository = await getRepository();
  const route = await repository.getRoute(user.id, id);
  if (!route) return error(404, 'not_found', 'No such route.');
  if (!routeJoinsLot(route)) return error(400, 'invalid_route', NEVER_JOINS);

  const next: LotRoute = { routeId: route.id, name: route.name, steps: withButtons(route.steps) };
  const behind = await lotsBehindOf(repository, user.id, route);

  /* `?preview=1` says what would happen and writes nothing: each lot, the
     step it reads now and the one it would read after, so the seller sees
     what twenty buyers are about to be shown before agreeing to it. */
  if (request.query.get('preview') === '1') {
    const lots = await mapLimit(behind, 6, async (lot) => {
      const before = routeOf(lot);
      const now = currentStepOf(lot);
      const after = reroutedStep(lot, next);
      const people = new Set((await repository.listOrdersForLot(lot.id))
        .filter((order) => !isStopped(order.status) && order.status !== 'delivered')
        .map((order) => order.buyerId)).size;
      return {
        lotId: lot.id,
        name: lot.name,
        number: lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt),
        from: now < lotOffset(before) ? 'Filling' : before.steps[now]?.name ?? '',
        to: after < lotOffset(next) ? 'Filling' : next.steps[after]?.name ?? '',
        buyers: people,
      };
    });
    return json(200, { lots });
  }
  /* One lot at a time, and one that fails does not stop the rest: the reply
     says how many made it, so the seller can try the stragglers again. */
  let ordersUpdated = 0;
  let lotsUpdated = 0;
  let lotsFailed = 0;
  for (const lot of behind) {
    try {
      ordersUpdated += (await rerouteLot(repository, lot, next, user.id)).ordersUpdated;
      lotsUpdated += 1;
    } catch {
      lotsFailed += 1;
    }
  }
  return json(200, { lotsUpdated, lotsFailed, ordersUpdated });
}

/** Said when a lot still taking orders is asked to move. */
export const LOT_OPEN = 'Close this lot before moving it. Once it is closed no more orders can join, and it can set off.';

/** Said wherever a lot shut to new orders is offered one. */
export const LOT_CLOSED = LOT_CLOSED_MESSAGE;

/**
 * POST /api/lots/{id}/close - shut a lot to new orders, or open it again.
 *
 * The moment between "still filling" and "on its way": the seller has stopped
 * taking orders for this box and is getting it ready to go. Its buyers are
 * told, because "closed - prepping for dispatch" is the news they were waiting
 * for. Reopening is allowed until the lot has taken a step of its own.
 */
async function closeLot(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot, userId } = await ownedLot(request, id);

  let body: { closed?: boolean; undoOf?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }
  const closed = body.closed !== false;
  if (lotIsDone(lot)) return error(409, 'lot_done', 'This lot is finished.');
  const route = routeOf(lot);
  if (!closed && currentStepOf(lot) >= lotOffset(route)) {
    return error(409, 'lot_moving', 'This lot has already set off, so it cannot take new orders again.');
  }

  const repository = await getRepository();
  /* Taking back a close made in the last three minutes: open again, with the
     close gone from the history and its notices withdrawn - its buyers were
     never told, so as far as they know it never shut. */
  /* Reopened while the close can still be taken back: its buyers never heard
     it closed, so telling them it reopened would be news of nothing. The
     close is simply taken back. */
  const pendingClose = !closed && !body.undoOf && lot.status === 'filled'
    ? [...lot.stageHistory].reverse().find((event) => event.closedLot)
    : undefined;
  if (pendingClose?.undoId && canUndo(lot.stageHistory, pendingClose.undoId)) body.undoOf = pendingClose.undoId;
  /* Taking back a reopen made in the last three minutes: shut again, with the
     reopen gone from the history and its notices withdrawn before anyone read
     them. */
  if (body.undoOf && closed) {
    const undoId = body.undoOf;
    if (lot.status === 'filled' || !canUndo(lot.stageHistory, undoId)
      || !lot.stageHistory.some((event) => event.undoId === undoId && event.reopenedLot)) {
      return error(409, 'undo_expired', UNDO_EXPIRED);
    }
    const orders = await repository.listOrdersForLot(lot.id);
    const restored = await repository.updateLot({
      ...lot,
      status: 'filled',
      stageHistory: withoutUndo(lot.stageHistory, undoId),
      updatedAt: new Date().toISOString(),
    });
    await withdrawNotices(repository, orders.map((order) => order.buyerId), undoId);
    return json(200, { lot: restored, undone: true });
  }
  if (body.undoOf) {
    const undoId = body.undoOf;
    if ( lot.status !== 'filled' || !canUndo(lot.stageHistory, undoId)
      || !lot.stageHistory.some((event) => event.undoId === undoId && event.closedLot)) {
      return error(409, 'undo_expired', UNDO_EXPIRED);
    }
    const orders = await repository.listOrdersForLot(lot.id);
    const restored = await repository.updateLot({
      ...lot,
      status: 'open',
      stageHistory: withoutUndo(lot.stageHistory, undoId),
      updatedAt: new Date().toISOString(),
    });
    await withdrawNotices(repository, orders.map((order) => order.buyerId), undoId);
    return json(200, { lot: restored, undone: true });
  }
  if ((lot.status === 'filled') === closed) return json(200, { lot });

  const now = new Date().toISOString();
  const said = closed ? 'Lot closed – prepping for dispatch.' : 'Lot reopened for orders.';
  const event: StageEvent = {
    stage: lot.stage,
    step: route.steps[currentStepOf(lot)]?.name,
    enteredAt: now,
    kind: 'note',
    note: said,
    recordedBy: userId,
    // Either is news its buyers are told, so either can be taken back like a move.
    ...undoTag(now),
    ...(closed ? { closedLot: true } : { reopenedLot: true }),
  };
  /* Lot news either way: every buyer in it reads the close, or the reopen,
     on their own order's tracking - a box that shut and opened again is
     something they were waiting on. */
  const updated = await repository.updateLot({
    ...lot,
    status: closed ? 'filled' : 'open',
    ...tellLot(lot, event),
    updatedAt: now,
  });
  const orders = (await repository.listOrdersForLot(lot.id))
    .filter((order) => !isStopped(order.status) && order.status !== 'delivered');
  if (closed) {
    await notifyBuyers(repository, orders, ({ items, shop }) => ({
      kind: 'lot_moved',
      title: `${capital(items)} from ${shop}: ${said.replace(/\.$/, '')}`,
      body: `Travelling with ${lotTag(lot.name)}.`,
    }), { except: lot.sellerId, track: lot.id, notBefore: event.undoUntil, undoId: event.undoId });
  } else {
    await notifyBuyers(repository, orders, ({ items, shop }) => ({
      kind: 'lot_moved',
      title: `${capital(items)} from ${shop}: lot reopened`,
      body: `${lotTag(lot.name)} is taking a few more orders before it closes again. Nothing has left yet.`,
    }), { except: lot.sellerId, track: lot.id, notBefore: event.undoUntil, undoId: event.undoId });
  }
  return json(200, {
    lot: updated,
    ...(event.undoId ? { undo: { id: event.undoId, until: event.undoUntil } } : {}),
  });
}

/* ── Notes, and one item that travels differently ──────────────────────── */

/**
 * POST /api/lots/{id}/note - say something without moving the lot.
 *
 * The thing sellers actually do between steps. A crate sits at the forwarder
 * for nine days and the honest thing to tell twenty buyers is "still waiting
 * on the airline, booked for Thursday" - which is not a step, has no place on
 * a ladder, and until now could only be said by inventing one.
 *
 * It is the same `StageEvent` a step writes, recorded at the position the lot
 * is already at. Nothing new: one history, read by one timeline, so a note
 * lands between the steps it was written between.
 */
async function noteOnLot(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A lot id is required.');
  const { lot, userId } = await ownedLot(request, id);

  let body: { note?: string; at?: number };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const note = clip(body.note, NOTE_MAX);
  if (!note) return error(400, 'invalid_request', 'Write the note first.');

  const route = routeOf(lot);
  /* Filed at the step it was written against, not at wherever the lot happens
     to be. "Booked for Thursday" written against the flight belongs on the
     flight, and a seller who writes ahead is telling people what is coming. */
  const at = typeof body.at === 'number'
    ? Math.max(0, Math.min(route.steps.length - 1, Math.trunc(body.at)))
    : currentStepOf(lot);
  const now = new Date().toISOString();
  const event: StageEvent = {
    stage: coarseStage(route, at),
    step: route.steps[at]?.name,
    enteredAt: now,
    note,
    recordedBy: userId,
  };

  const repository = await getRepository();
  // Lot news, so every item's timeline reads it off the lot: the item's
  // history is what the buyer reads, and a note only the seller can see is
  // not a note. One write, however many items.
  const updated = await repository.updateLot({
    ...lot,
    ...tellLot(lot, event),
    updatedAt: now,
  });

  const orders = (await repository.listOrdersForLot(lot.id))
    .filter((order) => !isStopped(order.status));

  await notifyBuyers(repository, orders, ({ items, shop }) => ({
    kind: 'lot_moved',
    title: `${shop} posted an update on ${items}`,
    body: note,
  }), { except: lot.sellerId, track: lot.id });

  return json(200, { lot: updated, ordersUpdated: orders.length });
}

/**
 * The order a caller may work, and the lot it rides in.
 *
 * Seller-side only. An order's timeline is the seller's to write; the buyer
 * reads it through `orderTracking` and never through here.
 */
async function ownedOrder(request: HttpRequest, orderId: string) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();
  const order = await repository.getOrder(orderId);
  const owner = order && order.sellerId !== user.id ? await repository.getUserById(order.sellerId) : null;
  // The shop's own, or somebody on its team who works its lots.
  if (!order || (order.sellerId !== user.id && !(owner?.sellerProfile && can(owner, user.id, 'lots')))) {
    throw AuthError.forbidden('That order is not yours.');
  }
  const lot = inLot(order) ? await repository.getLot(order.sellerId, order.lotId) : null;
  return { order, lot, userId: user.id, repository };
}

/**
 * POST /api/orders/{id}/step - move one item, or note something about it.
 *
 * The exception that makes the rule usable. Thirty-three pieces cleared and
 * one was pulled for inspection; the lot has not moved, and neither has the
 * truth for thirty-three people. So the item gets its own position and its own
 * note, on the lot's own ladder, and the next move of the lot brings it back
 * in line.
 *
 * `to` moves it. `to` omitted is a note at wherever it already is - which is
 * the between-the-steps case, and by far the commoner one.
 */
async function stepItem(request: HttpRequest, _context: InvocationContext) {
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'An order id is required.');
  const { order, lot, userId, repository } = await ownedOrder(request, id);

  let body: { to?: number; note?: string; at?: number; trackingId?: string; shipper?: string; undoOf?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  // Taking back a move made in the last three minutes: a move the other way
  // that removes the first one instead of writing a second.
  const undoing = body.undoOf ?? null;
  if (undoing && (!canUndo(order.stageHistory, undoing) || typeof body.to !== 'number')) {
    return error(409, 'undo_expired', UNDO_EXPIRED);
  }
  /* Taken back to where the move started, as recorded on the move - and only
     the latest one, so an older move's undo cannot rewind past a newer one. */
  if (undoing) {
    const moves = order.stageHistory.filter((event) => typeof event.undoFrom === 'number');
    const undone = order.stageHistory.find((event) => event.undoId === undoing);
    if (undone && typeof undone.undoFrom === 'number') {
      if (moves[moves.length - 1] !== undone) {
        return error(409, 'undo_expired', 'Only the latest move can be taken back. Move it as a normal step instead.');
      }
      body.to = undone.undoFrom;
    }
  }

  const note = undoing ? null : clip(body.note, NOTE_MAX) ?? null;
  const moving = typeof body.to === 'number';
  if (!moving && !note) {
    return error(400, 'invalid_request', 'Write a note, or pick a step to move it to.');
  }
  if (moving && !lot) {
    return error(409, 'no_lot', 'That item is not in a lot yet, so it has no route to move along.');
  }

  const route = lot ? routeOf(lot) : null;
  const here = route
    ? Math.max(0, Math.min(route.steps.length - 1, order.currentStep ?? currentStepOf(lot!)))
    : 0;
  // A note goes where it was written; only `to` moves the item.
  const at = !moving && typeof body.at === 'number' && route
    ? Math.max(0, Math.min(route.steps.length - 1, Math.trunc(body.at)))
    : here;
  const target = moving ? Math.trunc(body.to!) : at;

  if (route && (target < 0 || target >= route.steps.length)) {
    return error(409, 'no_such_step', 'That route has no such step.');
  }

  // Same rule as moving the whole lot: courier and tracking ID are optional,
  // and blank ones are not stored.
  const targetStep = route?.steps[target];

  const now = new Date().toISOString();
  const stage = route ? coarseStage(route, target) : order.stage;
  const event: StageEvent = {
    stage,
    step: targetStep?.name,
    enteredAt: now,
    note,
    recordedBy: userId,
    trackingId: moving && targetStep?.forward ? clip(body.trackingId, TRACKING_ID_MAX) : undefined,
    shipper: moving && targetStep?.forward ? clip(body.shipper, SHIPPER_MAX) : undefined,
    // A move can be taken back for a while; a note is just said.
    ...(moving ? { ...undoTag(now), undoFrom: here } : {}),
  };

  const last = Boolean(route) && target === route!.steps.length - 1;
  if (moving && isStopped(order.status)) {
    return error(409, 'order_stopped', 'That order was called off or refunded, so it no longer moves along the route.');
  }
  if (moving && !last && order.status === 'delivered' && isDeliveryLocked(order)) {
    return error(409, 'delivery_final', lockedReason(order));
  }

  const unreceived = moving && !undoing ? receiveFirst(order, lot, target) : null;
  if (unreceived) return error(409, 'not_received', unreceived);

  const next: Order = {
    ...order,
    stageHistory: undoing ? withoutUndo(order.stageHistory, undoing) : [...order.stageHistory, event],
    updatedAt: now,
  };
  let delivered = false;
  if (moving) {
    next.currentStep = target;
    next.stage = stage;
    if (last) {
      // The last step is this item reaching its buyer: the same delivery a
      // delivered tick makes, with the same consequences.
      delivered = next.status !== 'delivered'
        && deliver(next, { by: userId, now, releaseDays: await autoReleaseDays(repository) });
    } else if (undeliver(next, { now }) === 'ok') {
      next.stage = stage;
      await dropFromCollection(repository, order.buyerId, order.id);
    } else {
      next.status = travellingStatus(next.status);
    }
  }
  const hadIt = readyToSend(order, lot);
  syncShippingDue(next, lot, now);
  const received = moving && !undoing && !hadIt && readyToSend(next, lot);
  const wasDelivered = order.status === 'delivered';
  let updated = await repository.updateOrder(next);
  if (delivered) updated = await afterDelivered(updated, repository, userId, event.undoId && event.undoUntil ? { notBefore: event.undoUntil, undoId: event.undoId } : undefined);
  // Only arriving, or being taken back, can finish or reopen the lot.
  if (moving && (updated.status === 'delivered') !== wasDelivered) await syncLotDelivery(updated, repository);

  if (undoing) {
    await withdrawNotices(repository, [order.buyerId], undoing);
    return json(200, { order: updated, undone: true });
  }

  // A delivery already sent its own notice, with what to do next.
  // Back a step is a step taken back, and says so - see stepLot.
  const vars = lot ? { origin: lot.originCountry, destination: lot.destinationCountry } : {};
  const backFrom = moving && route && target < here ? route.steps[here]?.name : undefined;
  if (received && !delivered) {
    await notifyBuyers(repository, [updated], (what) => {
      const notice = receivedNotice(what.orders, what, lot && namesReceiving(lot) ? null : renderStepText(targetStep?.name ?? '', vars));
      return note ? { ...notice, body: `${note} ${notice.body}` } : notice;
    }, { except: order.sellerId, notBefore: event.undoUntil, undoId: event.undoId });
  } else if (!delivered) await notifyBuyers(repository, [order], ({ items, shop }) => (backFrom ? {
    kind: 'lot_moved',
    title: `${shop} took back a step on ${items}`,
    body: note ?? `${renderStepText(backFrom, vars)} - taken back. It is at ${renderStepText(route!.steps[target]!.name, vars)} again.`,
  } : {
    kind: 'lot_moved',
    title: moving && route ? `${capital(items)} from ${shop}: ${renderStepText(route.steps[target]!.name, vars)}` : `${shop} posted an update on ${items}`,
    body: note ?? 'It moved on. Tap to see where it is.',
  }), {
    except: order.sellerId, notBefore: event.undoUntil, undoId: event.undoId,
    // A take-back is a row of its own: folded in, it hid the progress before it.
    ...(backFrom ? {} : { track: order.lotId ?? order.id }),
  });

  return json(200, {
    order: updated,
    ...(moving && event.undoId ? { undo: { id: event.undoId, until: event.undoUntil, to: here } } : {}),
  });
}

/* ── What the buyer sees ───────────────────────────────────────────────── */

/** How many days an arrived purchase stays on the page before "Show older". */
const ARRIVED_DAYS = 90;

/** Arrived a while ago, with nothing left for the buyer to pay, answer or wait for. */
function longDone(order: Order, buyerId: string, since: string): boolean {
  if (order.status !== 'delivered' || order.updatedAt >= since) return false;
  if (order.hold.state === 'held' || order.hold.state === 'disputed') return false;
  if (orderMoney(order).outstandingMinor > 0) return false;
  // Money of theirs the shop still holds, or says it sent back.
  if (order.credits?.some((credit) => creditIsLive(credit) || credit.status === 'refund_pending')) return false;
  const actions = actionsFor(order, buyerId);
  return !(['pay', 'pay_more', 'confirm'] as const).some((action) => actions.includes(action));
}

/**
 * The buyer's own items, grouped by the lot they travel in.
 *
 * What arrived long ago and needs nothing is counted in `olderCount` rather
 * than sent, unless asked for with `?history=all`: every page reads this for
 * the cart's count, and a two-year buyer's whole past rode along each time. A
 * lot with anything still open in it is kept whole.
 */
async function myItems(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();

  // Settled first, so an item whose protection window ran out reads as
  // delivered here too, and not only on its own page.
  // A dispatch the seller can still take back has not happened yet here.
  const everything = (await settleAll(await repository.listOrdersForBuyer(user.id), repository))
    .map((order) => asBuyerSees(order))
    .filter((order) => !isCancelledLike(order.status));
  const since = new Date(Date.now() - ARRIVED_DAYS * 86_400_000).toISOString();
  const older = new Set(request.query.get('history') === 'all' ? []
    : everything.filter((order) => longDone(order, user.id, since)).map((order) => order.id));
  const openLots = new Set(everything.filter((order) => inLot(order) && !older.has(order.id)).map((order) => order.lotId));
  const orders = everything.filter((order) => !older.has(order.id) || (inLot(order) && openLots.has(order.lotId)));
  // One read per lot rather than one per item: three items in one lot are
  // one journey, and asking three times would be three chances to disagree.
  // Lots, their head-counts and the listings are read side by side, a few at
  // a time, rather than one after another.
  const lotOrders = new Map<string, Order>();
  for (const order of orders) if (inLot(order) && !lotOrders.has(order.lotId)) lotOrders.set(order.lotId, order);
  const listingIds = [...new Set(orders.map((order) => order.listingId))];
  const [owner, lotRows, listingRows] = await Promise.all([
    repository.getUserById(user.id),
    mapLimit([...lotOrders.values()], 6, async (order) => {
      const [lot, people] = await Promise.all([
        repository.getLot(order.sellerId, order.lotId),
        /** How many people are in each lot, this buyer included: a box is shared. */
        repository.listOrdersForLot(order.lotId)
          .then((everyone) => new Set(everyone.filter((row) => !isStopped(row.status)).map((row) => row.buyerId)).size)
          .catch(() => 1),
      ]);
      return { lotId: order.lotId, lot, people };
    }),
    listingsAt(repository, listingIds),
  ]);
  const collected = new Set((owner?.collection ?? []).map((item) => item.orderId));
  const lots = new Map<string, Lot | null>(lotRows.map((row) => [row.lotId, row.lot]));
  const peopleIn = new Map<string, number>(lotRows.map((row) => [row.lotId, row.people]));

  // Photos for the purchase cards, one read per item bought.
  const photoOf = new Map<string, string | null>();
  const listingOf = new Map<string, Listing | null>();
  listingIds.forEach((listingId, index) => {
    const listing = listingRows[index] ?? null;
    listingOf.set(listingId, listing);
    const lead = listing?.photos.find((photo) => photo.isPrimary) ?? listing?.photos[0];
    photoOf.set(listingId, lead?.url || null);
  });

  // The cart reads at today's price and says what can no longer be had: a
  // seller may have repriced, sold out or withdrawn an item since Buy.
  const unavailableOf = new Map<string, string | null>();
  for (const order of orders) {
    if (order.placedAt !== null) continue;
    const listing = listingOf.get(order.listingId) ?? null;
    const accepted = Boolean(await acceptedPlace(repository, listing, order.buyerId));
    unavailableOf.set(order.id, unavailableReason(listing, order, { accepted }) ?? (listing ? await preOrderBlock(repository, listing, order) : null));
    if (listing) await repriceCheckout(repository, order, listing).catch(() => false);
  }

  // Store, then lot: two shops' direct sales are two groups, not one.
  const groups = new Map<string, Order[]>();
  for (const order of orders) {
    const lotKey = inLot(order) ? order.lotId : order.lotId === DIRECT_LOT_ID ? DIRECT_LOT_ID : AWAITING_LOT_ID;
    const key = `${order.sellerId}:${lotKey}`;
    const existing = groups.get(key);
    if (existing) existing.push(order);
    else groups.set(key, [order]);
  }

  const sellers = await repository.listUsersByIds([...new Set(orders.map((o) => o.sellerId))]);
  const byId = new Map(sellers.map((seller) => [seller.id, seller]));

  const rows = [...groups].map(([key, items]) => {
    const lotKey = key.slice(key.indexOf(':') + 1);
    const lot = lots.get(lotKey) ?? null;
    const route = lot ? routeOf(lot) : null;
    /* One ladder for the group, at the furthest of the items sharing it: a
       buyer whose parcel is already counted into the warehouse should not read
       a summary that has forgotten it. */
    const index = lot && route
      ? Math.max(...items.map((order) => itemStepOn(
          route, currentStepOf(lot), order.currentStep,
          ticksOf(order),
        )))
      : 0;
    const seller = byId.get(items[0]!.sellerId);
    return {
      key,
      kind: lot ? 'lot' : lotKey === DIRECT_LOT_ID ? 'direct' : 'awaiting',
      lot: lot
        ? {
            id: lot.id,
            name: lot.name,
            number: lotNo(lot.lotNumber) ?? lotNumberFrom(lot.id, lot.createdAt),
            routeName: route!.name,
            steps: route!.steps,
            currentStep: index,
            estimatedDispatchAt: lot.estimatedDispatchAt,
            trackingReference: lot.forwarder?.trackingReference ?? null,
            /** Filling, closed, in transit or received: the lot as its buyers see it. */
            phase: lotPhase(lot, { asBuyer: true }),
            /** Where the lot itself is - not the furthest of the buyer's items. */
            lotStep: currentStepOf(lot),
            originCountry: lot.originCountry ?? null,
            destinationCountry: lot.destinationCountry ?? null,
            people: peopleIn.get(lot.id) ?? 1,
          }
        : null,
      sellerName: seller?.sellerProfile?.storefrontName ?? seller?.displayName ?? 'Seller',
      sellerHandle: seller?.sellerProfile?.username ?? null,
      sellerId: items[0]!.sellerId,
      items: items.map((order) => ({
        id: order.id,
        listingId: order.listingId,
        itemName: order.itemName,
        quantity: order.quantity,
        /** The things this order carries: pieces, a set's contents, times quantity. */
        pieceCount: lineCount(orderLines(order, listingOf.get(order.listingId))),
        status: order.status,
        paymentStatus: order.paymentStatus,
        currency: order.currency,
        photo: photoOf.get(order.listingId) ?? null,
        method: methodOf(order),
        canPayMore: actionsFor(order, user.id).includes('pay_more'),
        /** False while the buyer has pressed Buy but not yet paid or booked. */
        placed: order.placedAt !== null,
        /** A cart item that can no longer be bought as it stands, and why. */
        unavailable: unavailableOf.get(order.id) ?? null,
        /**
         * The most this cart item may be changed to, or null when its number
         * cannot change: placed, picked pieces, or no longer listed.
         */
        maxQuantity: (() => {
          const listing = listingOf.get(order.listingId);
          if (order.placedAt !== null || order.pieces?.length || !listing) return null;
          return isMultiple(listing) ? 100 : Math.max(order.quantity, listing.quantityAvailable);
        })(),
        /** A cart item whose price moved since Buy: the total then and now. */
        priceChange: order.placedAt === null && order.priceChange
          ? { fromMinor: order.priceChange.fromMinor * order.quantity, toMinor: order.priceChange.toMinor * order.quantity }
          : null,
        ...orderMoney(order),
        /** Shipping still to be asked for, once the shop can send it. */
        shippingToComeMinor: shippingToComeMinor(order),
        /** What is due, when only shipping is left to pay. */
        shippingOwedMinor: shippingOwedMinor(order),
        /** Ticked once the seller has this one in hand and is finishing it. */
        checkpoints: order.checkpoints ?? {},
        /** When it reached the buyer, or null while it is still on its way. */
        deliveredAt: order.status === 'delivered'
          ? order.checkpoints?.delivered ?? order.completedAt ?? order.updatedAt
          : null,
        /** Delivered and already on a collection shelf. */
        inCollection: collected.has(order.id),
        /** Payment is still held under protection; the buyer can confirm or dispute. */
        paymentHeld: order.hold.state === 'held',
        /** The buyer already confirmed it reached them. */
        receivedAt: order.receivedAt ?? null,
        /** Whether this buyer can tap "I received it" / "It arrived" now. */
        canConfirm: actionsFor(order, user.id).includes('confirm'),
        /** The status line on the card: accepted, paid, and so on. */
        accepted: order.accepted ?? false,
        canPay: actionsFor(order, user.id).includes('pay'),
        claimDenied: order.paymentClaim?.decision === 'denied' && order.paymentStatus !== 'paid',
        /** Ships from the seller's shelf, never in a lot. */
        inHand: isDirect(order),
        shipment: order.shipment ?? null,
        disputed: order.hold.state === 'disputed',
        /** Closed by the seller while still owed money, and why. */
        closure: order.closure ? { reason: order.closure.reason, owedMinor: order.closure.owedMinor } : null,
        /** Closed by the community manager on its dispute. */
        managerClosure: order.managerClosure ? { round: order.managerClosure.round, byName: order.managerClosure.byName } : null,
        createdAt: order.createdAt,
        /** Where this one item is on its lot's route - its own, where it differs. */
        stepAt: lot && route
          ? itemStepOn(route, currentStepOf(lot), order.currentStep, ticksOf(order))
          : null,
      })),
    };
  });

  // Waiting first: it is the only group with anything a buyer might act on.
  const rank = (kind: string) => (kind === 'awaiting' ? 0 : kind === 'lot' ? 1 : 2);
  rows.sort((a, b) => rank(a.kind) - rank(b.kind));

  /** Arrived purchases left out above, for "Show older". */
  return json(200, { groups: rows, olderCount: everything.length - orders.length });
}

/* ── Registration ──────────────────────────────────────────────────────── */

export const listRoutesRoute = handler(listRoutes);
export const saveRouteRoute = handler(saveRoute);
export const deleteRouteRoute = handler(deleteRoute);
export const lotCandidatesRoute = handler(lotCandidates);
export const addItemsRoute = handler(addItems);
export const stepLotRoute = handler(stepLot);
export const noteOnLotRoute = handler(noteOnLot);
export const setLotRouteRoute = handler(setLotRoute);
export const applyRouteRoute = handler(applyRoute);
export const closeLotRoute = handler(closeLot);
export const stepItemRoute = handler(stepItem);
export const myItemsRoute = handler(myItems);

export { stepId, type TrackingRoute };

/**
 * GET /api/step-days?seller=<id> - how long each of a shop's steps usually
 * takes, and a whole delivery, as ranges the system worked out: the shop's
 * own history, or the market's where it has none. Only totals, never whose
 * lot or order they came from, so anyone reading a tracking screen may ask.
 */
async function stepDays(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  let sellerId = request.query.get('seller')?.trim() || null;
  if (!sellerId) {
    const user = await (await getAuthService()).requireAuth(request);
    sellerId = user.id;
  }
  return json(200, await shopDays(repository, sellerId));
}
export const stepDaysRoute = handler(stepDays);

const anon = { authLevel: 'anonymous' } as const;
app.http('step-days', { ...anon, methods: ['GET'], route: 'step-days', handler: stepDaysRoute });

app.http('routes-list', { ...anon, methods: ['GET'], route: 'routes', handler: listRoutesRoute });
app.http('routes-save', { ...anon, methods: ['POST'], route: 'routes/new', handler: saveRouteRoute });
app.http('routes-apply', { ...anon, methods: ['POST'], route: 'routes/{id}/apply', handler: applyRouteRoute });
app.http('routes-delete', {
  ...anon, methods: ['POST'], route: 'routes/{id}/delete', handler: deleteRouteRoute,
});
app.http('lot-candidates', {
  ...anon, methods: ['GET'], route: 'lots/{id}/candidates', handler: lotCandidatesRoute,
});
app.http('lot-items', { ...anon, methods: ['POST'], route: 'lots/{id}/items', handler: addItemsRoute });
app.http('lot-step', { ...anon, methods: ['POST'], route: 'lots/{id}/step', handler: stepLotRoute });
app.http('lot-note', { ...anon, methods: ['POST'], route: 'lots/{id}/note', handler: noteOnLotRoute });
app.http('lot-route', { ...anon, methods: ['POST'], route: 'lots/{id}/route', handler: setLotRouteRoute });
app.http('lot-close', { ...anon, methods: ['POST'], route: 'lots/{id}/close', handler: closeLotRoute });
app.http('order-step', { ...anon, methods: ['POST'], route: 'orders/{id}/step', handler: stepItemRoute });
app.http('me-items', { ...anon, methods: ['GET'], route: 'me/items', handler: myItemsRoute });
