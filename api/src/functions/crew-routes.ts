import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { foldText } from '../../../shared/fold.js';
import { hasAnyCapability, type UserCapabilities } from '../../../shared/capabilities.js';
import { inLot } from '../../../shared/fulfilment.js';
import type { Order, PhotoAudience } from '../../../shared/models.js';
import { crewMayPress, photosFor } from '../../../shared/services.js';
import { renderStepText, stepTickKey } from '../../../shared/routes.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { crewRolesOn, lotsStoreFor, routeStepsOf } from './fulfilment-routes.js';
import { cleanAudience, hideFromBuyer, isPressed, removePhotos, showToBuyer, storeOrderPhoto, type AfterSave } from './step-photos.js';
import { error, handler, json } from './http.js';

/**
 * The people a shop tags on a lot, and the photos taken of its orders.
 *
 * Tagging is by a person's own handle: a shop cannot unpack a crate, and its
 * handle would put the lot on nobody's My services. The suggestions here are
 * people only, for the same reason.
 *
 * The photos are of one piece on its way - in a hand at the supplier's, out of
 * the crate at the handler's. They never reach the listing; the seller always
 * sees them, and decides who else does: the buyer on their timeline, the
 * supplier, the handler.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** GET /api/people/suggest?q= - people to tag on a lot, by name or handle. Never shops. */
async function suggestPeople(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const typed = (request.query.get('q') ?? '').trim().replace(/^@/, '');
  const needle = foldText(typed);
  if (!needle) return json(200, { people: [] });

  const repository = await getRepository();
  const hit = (field: string | null | undefined) => foldText(field ?? '').includes(needle);
  const starts = (field: string | null | undefined) => foldText(field ?? '').startsWith(needle);
  const people = (await repository.searchUsers(typed, 60))
    // Their own handle, matched on their own name or handle: a shop owner turns
    // up as themselves, never because their shop's name matched.
    .filter((person) => person.id !== user.id && !person.suspended && person.username
      && (hit(person.displayName) || hit(person.username)))
    .map((person) => ({ id: person.id, name: person.displayName, handle: person.username! }))
    .sort((a, b) => Number(!(starts(a.handle) || starts(a.name))) - Number(!(starts(b.handle) || starts(b.name)))
      || a.name.localeCompare(b.name))
    .slice(0, 8);
  return json(200, { people });
}

/** Who this person is on this order: its shop, one of its crew, or nobody. */
async function seatOn(request: HttpRequest, repository: Repo, userId: string, capabilities: UserCapabilities, order: Order) {
  const sellerId = await lotsStoreFor(request, { id: userId }, order.sellerId);
  if (sellerId === order.sellerId && hasAnyCapability(capabilities, ['sell'])) {
    return { as: 'seller' as const, lot: null };
  }
  const lot = inLot(order) ? await repository.getLot(order.sellerId, order.lotId) : null;
  const role = (await crewRolesOn(repository, userId, order, lot)).find((each) => each !== 'forwarder');
  return role ? { as: role, lot } : null;
}

/**
 * POST /api/orders/{id}/photos - a photo of this piece, from its shop or its crew.
 *
 * `{ dataUrl }` for a photo of the order; with `step` (a button's tick key)
 * it is a photo of that step, which must have been pressed, by whoever may
 * press it. The shop says who sees it with `showTo` - a step photo goes to
 * the buyer unless it says otherwise, a general one to nobody yet - and the
 * crew's own photo starts out theirs alone. Shown to the buyer, it is a
 * dated line on their timeline and a notice once the undo time has passed.
 */
async function addOrderPhoto(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_order', 'An order id is required.');

  let body: { dataUrl?: string; step?: string; showTo?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  const order = await repository.getOrder(id);
  if (!order) return error(404, 'not_found', 'No such order.');
  const seat = await seatOn(request, repository, user.id, user.capabilities, order);
  if (!seat) return error(403, 'forbidden', 'That order is not yours to photograph.');

  const key = typeof body.step === 'string' && body.step ? body.step : null;
  let stepName: string | undefined;
  if (key) {
    const lot = seat.lot ?? (inLot(order) ? await repository.getLot(order.sellerId, order.lotId) : null);
    const steps = await routeStepsOf(repository, order, lot);
    const step = steps.find((each) => stepTickKey(each) === key);
    if (!step) return error(404, 'no_such_step', 'That route has no such step.');
    if (!await mayPhotoStep(request, repository, user, order, key)) {
      return error(403, 'forbidden', 'Only the shop, or whoever it handed that button to, adds a photo to it.');
    }
    if (!isPressed(order, key)) return error(409, 'not_pressed', 'Press that step first - a photo goes on a step that has happened.');
    // In words a person reads: the lot's country, or "international" before there is a lot.
    stepName = key === 'china_received' && order.receivedAs
      ? order.receivedAs
      : renderStepText(step.name, { origin: lot?.originCountry, destination: lot?.destinationCountry });
  }
  let showTo: PhotoAudience[];
  if (seat.as === 'seller') {
    const chosen = body.showTo === undefined ? (key ? ['buyer' as const] : []) : cleanAudience(body.showTo);
    if (!chosen) return error(400, 'invalid_audience', 'Show a photo to the buyer, the supplier or the handler.');
    showTo = chosen;
  } else {
    // The crew's own photo shows on their own screen; anyone else is the seller's call.
    showTo = [seat.as];
  }

  const now = new Date().toISOString();
  const shot = await storeOrderPhoto(body.dataUrl ?? '', user.id, order, now, { addedAs: seat.as, showTo, ...(key ? { step: key, stepName } : {}) });
  if ('refusal' in shot) return shot.refusal;
  const { photo } = shot;
  order.photos = [...(order.photos ?? []), photo];
  const after = photo.showTo.includes('buyer') ? showToBuyer(order, photo, user.id, now) : null;
  order.updatedAt = now;
  const saved = await repository.updateOrder(order);
  if (after) await after(repository);
  return json(201, { photo, photos: photosFor(saved, seat.as, user.id) });
}

/**
 * POST /api/orders/{id}/photos/{photoId} - who sees it, or take it down.
 *
 * Who sees it is the seller's alone. Taking it down is the seller's, or the
 * person who took it. Shown to the buyer for the first time, it goes on their
 * timeline and they are told; taken down after they saw it, that is on their
 * timeline too.
 */
async function updateOrderPhoto(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const { id, photoId } = request.params;
  if (!id || !photoId) return error(400, 'invalid_photo', 'An order and a photo are required.');

  let body: { showTo?: string[]; remove?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  const order = await repository.getOrder(id);
  if (!order) return error(404, 'not_found', 'No such order.');
  const seat = await seatOn(request, repository, user.id, user.capabilities, order);
  if (!seat) return error(403, 'forbidden', 'That order is not yours.');
  const photo = (order.photos ?? []).find((each) => each.id === photoId);
  if (!photo) return error(404, 'not_found', 'No such photo.');

  const now = new Date().toISOString();
  let after: AfterSave | null = null;
  if (body.remove) {
    if (seat.as !== 'seller' && photo.addedBy !== user.id) {
      return error(403, 'forbidden', 'Only the shop or whoever took it can remove a photo.');
    }
    after = removePhotos(order, [photo], user.id, now);
  } else if (body.showTo !== undefined) {
    if (seat.as !== 'seller') return error(403, 'forbidden', 'The shop decides who sees a photo.');
    const showTo = cleanAudience(body.showTo);
    if (!showTo) return error(400, 'invalid_audience', 'Show a photo to the buyer, the supplier or the handler.');
    const was = photo.showTo.includes('buyer');
    photo.showTo = showTo;
    const shown = showTo.includes('buyer');
    if (!was && shown) after = showToBuyer(order, photo, user.id, now);
    if (was && !shown) after = hideFromBuyer(order, photo, user.id, now);
  } else {
    return error(400, 'invalid_body', 'Say who sees the photo, or remove it.');
  }

  order.updatedAt = now;
  const saved = await repository.updateOrder(order);
  if (after) await after(repository);
  return json(200, { photos: photosFor(saved, seat.as, user.id) });
}

/** The shop, or crew handed this button on this order's route. */
async function mayPhotoStep(
  request: HttpRequest, repository: Repo, user: { id: string; capabilities: UserCapabilities }, order: Order, key: string,
): Promise<boolean> {
  if (await lotsStoreFor(request, user, order.sellerId) === order.sellerId) {
    return hasAnyCapability(user.capabilities, ['sell']);
  }
  const lot = inLot(order) ? await repository.getLot(order.sellerId, order.lotId) : null;
  const button = (await routeStepsOf(repository, order, lot)).find((step) => stepTickKey(step) === key) ?? null;
  const roles = await crewRolesOn(repository, user.id, order, lot);
  return roles.some((role) => role !== 'forwarder' && crewMayPress(lot, role, key, button?.assignee ?? null));
}

export const suggestPeopleRoute = handler(suggestPeople);
export const addOrderPhotoRoute = handler(addOrderPhoto);
export const updateOrderPhotoRoute = handler(updateOrderPhoto);

const anon = { authLevel: 'anonymous' as const };
app.http('people-suggest', { ...anon, methods: ['GET'], route: 'people/suggest', handler: suggestPeopleRoute });
app.http('order-photos', { ...anon, methods: ['POST'], route: 'orders/{id}/photos', handler: addOrderPhotoRoute });
app.http('order-photo', { ...anon, methods: ['POST'], route: 'orders/{id}/photos/{photoId}', handler: updateOrderPhotoRoute });
