import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { hasAnyCapability, type UserCapabilities } from '../../../shared/capabilities.js';
import { inLot } from '../../../shared/fulfilment.js';
import { PHOTO_AUDIENCES, type Order, type OrderPhoto, type PhotoAudience } from '../../../shared/models.js';
import { crewMayPress, photosFor } from '../../../shared/services.js';
import { stepTickKey } from '../../../shared/routes.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { getPhotoStore } from '../storage/index.js';
import { tooFast } from '../rate-limit.js';
import { crewRolesOn, lotsStoreFor, routeStepsOf } from './fulfilment-routes.js';
import { readPhoto } from './template-routes.js';
import { deleteStepPhotos, latestPressOf, stepPhotosOf, storeStepPhoto } from './step-photos.js';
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

/** A piece is photographed a handful of times, not catalogued. */
const MAX_ORDER_PHOTOS = 12;

/** GET /api/people/suggest?q= - people to tag on a lot, by name or handle. Never shops. */
async function suggestPeople(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const needle = (request.query.get('q') ?? '').trim().toLowerCase().replace(/^@/, '');
  if (!needle) return json(200, { people: [] });

  const repository = await getRepository();
  const hit = (field: string | null | undefined) => (field ?? '').toLowerCase().includes(needle);
  const starts = (field: string | null | undefined) => (field ?? '').toLowerCase().startsWith(needle);
  const people = (await repository.searchUsers(needle, 60))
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

/** POST /api/orders/{id}/photos - a photo of this piece, from its shop or its crew. */
async function addOrderPhoto(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const slow = await tooFast(user.id, 'upload');
  if (slow) return slow;
  const id = request.params.id;
  if (!id) return error(400, 'invalid_order', 'An order id is required.');

  let body: { dataUrl?: string };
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
  if ((order.photos ?? []).length >= MAX_ORDER_PHOTOS) {
    return error(409, 'too_many_photos', `An order holds ${MAX_ORDER_PHOTOS} photos. Remove one first.`);
  }

  const read = await readPhoto(body.dataUrl);
  if ('refusal' in read) return read.refusal;
  const stored = await (await getPhotoStore()).upload(read.photo.bytes, read.photo.contentType, user.id, read.photo.thumb);

  const photo: OrderPhoto = {
    id: `oph_${randomUUID().slice(0, 12)}`,
    url: stored.url,
    blobName: stored.blobName,
    addedAt: new Date().toISOString(),
    addedBy: user.id,
    addedAs: seat.as,
    // The crew's own photo shows on their own screen; anyone else is the seller's call.
    showTo: seat.as === 'seller' ? [] : [seat.as],
  };
  order.photos = [...(order.photos ?? []), photo];
  order.updatedAt = photo.addedAt;
  const saved = await repository.updateOrder(order);
  // Owned by the order, so no other screen's clean-up can take it.
  await (await getPhotoStore()).claimPublic(stored.blobName, `order:${order.id}`).catch(() => false);
  return json(201, { photo, photos: photosFor(saved, seat.as, user.id) });
}

/**
 * POST /api/orders/{id}/photos/{photoId} - who sees it, or take it down.
 *
 * Who sees it is the seller's alone. Taking it down is the seller's, or the
 * person who took it.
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

  if (body.remove) {
    if (seat.as !== 'seller' && photo.addedBy !== user.id) {
      return error(403, 'forbidden', 'Only the shop or whoever took it can remove a photo.');
    }
    order.photos = (order.photos ?? []).filter((each) => each.id !== photoId);
  } else if (body.showTo !== undefined) {
    if (seat.as !== 'seller') return error(403, 'forbidden', 'The shop decides who sees a photo.');
    if (!Array.isArray(body.showTo) || body.showTo.some((who) => !PHOTO_AUDIENCES.includes(who as PhotoAudience))) {
      return error(400, 'invalid_audience', 'Show a photo to the buyer, the supplier or the handler.');
    }
    photo.showTo = [...new Set(body.showTo as PhotoAudience[])];
  } else {
    return error(400, 'invalid_body', 'Say who sees the photo, or remove it.');
  }

  order.updatedAt = new Date().toISOString();
  const saved = await repository.updateOrder(order);
  if (body.remove) {
    // Deleted means deleted: the file goes too, not just the line naming it.
    // A file that cannot be removed now is still caught by the operator's unused-photo scan.
    await (await getPhotoStore()).remove('public', photo.blobName).catch(() => false);
  }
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
  return roles.some((role) => crewMayPress(lot, role, key, button?.assignee ?? null));
}

/**
 * POST /api/orders/{id}/step-photo - a photo on a step already pressed.
 *
 * `{ checkpoint, dataUrl }` puts one on that button's latest press, in place
 * of any it had; `{ checkpoint, remove: true }` takes it off. Either way a
 * replaced or removed photo is deleted from the store. The shop's, and the
 * crew's on exactly the buttons they may press - the same rule as pressing
 * them, since whoever was there with the parcel is who has the photo.
 */
async function setStepPhoto(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_order', 'An order id is required.');

  let body: { checkpoint?: string; dataUrl?: string; remove?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const key = typeof body.checkpoint === 'string' ? body.checkpoint : '';
  if (!key) return error(400, 'invalid_checkpoint', 'Name the step the photo is for.');
  if (!body.remove && !body.dataUrl) return error(400, 'invalid_body', 'Send a photo, or remove the one there.');

  const repository = await getRepository();
  const order = await repository.getOrder(id);
  if (!order) return error(404, 'not_found', 'No such order.');
  if (!await mayPhotoStep(request, repository, user, order, key)) {
    return error(403, 'forbidden', 'Only the shop, or whoever it handed that button to, adds a photo to it.');
  }

  const at = latestPressOf(order, key);
  if (at < 0) return error(409, 'not_pressed', 'Press that step first - a photo goes on a step that has happened.');
  const event = order.stageHistory[at]!;
  const old = event.photo ?? null;

  const now = new Date().toISOString();
  if (body.remove) {
    if (!old) return json(200, { photo: null, stepPhotos: stepPhotosOf(order.stageHistory) });
    const { photo: _gone, ...rest } = event;
    order.stageHistory = order.stageHistory.map((each, index) => (index === at ? rest : each));
  } else {
    const shot = await storeStepPhoto(body.dataUrl!, user.id, order.id, now);
    if ('refusal' in shot) return shot.refusal;
    order.stageHistory = order.stageHistory.map((each, index) => (index === at ? { ...each, photo: shot.photo } : each));
  }
  order.updatedAt = now;
  const saved = await repository.updateOrder(order);
  // Replaced or removed means deleted: the file goes too.
  await deleteStepPhotos([old]);
  return json(200, { photo: saved.stageHistory[at]?.photo ?? null, stepPhotos: stepPhotosOf(saved.stageHistory) });
}

export const suggestPeopleRoute = handler(suggestPeople);
export const addOrderPhotoRoute = handler(addOrderPhoto);
export const updateOrderPhotoRoute = handler(updateOrderPhoto);
export const setStepPhotoRoute = handler(setStepPhoto);

const anon = { authLevel: 'anonymous' as const };
app.http('people-suggest', { ...anon, methods: ['GET'], route: 'people/suggest', handler: suggestPeopleRoute });
app.http('order-photos', { ...anon, methods: ['POST'], route: 'orders/{id}/photos', handler: addOrderPhotoRoute });
app.http('order-photo', { ...anon, methods: ['POST'], route: 'orders/{id}/photos/{photoId}', handler: updateOrderPhotoRoute });
app.http('order-step-photo', { ...anon, methods: ['POST'], route: 'orders/{id}/step-photo', handler: setStepPhotoRoute });
