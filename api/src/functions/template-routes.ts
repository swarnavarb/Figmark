import { clip } from '../../../shared/clip.js';
import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { CONDITION_TAGS, type ConditionTag } from '../../../shared/enums.js';
import { cleanEta } from '../../../shared/delivery-eta.js';
import { LOT_CLOSED_MESSAGE, inLot, isDirect, lotIsDone } from '../../../shared/fulfilment.js';
import { canJoinLot, filedStatus, isPlaced } from '../../../shared/orders.js';
import type { Order, StageEvent } from '../../../shared/models.js';
import { QUICK_FILLS_MAX, QUICK_FILL_NAME_MAX, listingTextProblem } from '../../../shared/listing-text.js';
import { coarseStage, currentStepOf, itemStepOn, laneFlags, lotRefOf, lotTag, readPreLot, routeOf, ticksOf } from '../../../shared/routes.js';
import type { PostTemplate, TemplateTerms } from '../../../shared/templates.js';
import { shippingBandsProblem } from '../../../shared/shipping-bands.js';
import { cleanOffers } from '../../../shared/offers.js';
import { cleanTags } from '../../../shared/shop-tags.js';
import { canonicalCategory, conditionTagFor, pruneAttributes } from '../../../shared/catalog.js';
import { getAuthService } from '../auth/index.js';
import { AuthError } from '../auth/errors.js';
import { hasAnyCapability } from '../../../shared/capabilities.js';
import { verifiedChecks } from '../../../shared/verification.js';
import { getRepository } from '../data/index.js';
import { getPhotoStore } from '../storage/index.js';
import { compressPhotoAsync, PHOTO_MAX_BYTES, type CompressedPhoto } from '../storage/compress.js';
import { rememberFingerprint } from '../image-hash.js';
import { sanitizeImage } from '../storage/sanitize.js';
import { tooFast } from '../rate-limit.js';
import { discardUpload } from '../storage/release.js';
import { buildLot, lotsStoreFor, type NewLotBody } from './fulfilment-routes.js';
import { notify, orderNames } from './notify.js';
import { gistOf } from '../../../shared/notifications.js';
import { error, handler, json } from './http.js';
import { can } from '../../../shared/stores.js';

/**
 * Quick Fill templates, photo uploads, and putting one order in a lot.
 *
 * Three things that look unrelated and are the same thing: the work a shop does
 * over and over that nothing was helping with. Forty listings a month with the
 * same category and the same two lines; a photo that had nowhere to go because
 * upload was the one part of the storage seam nobody had written; and an order
 * that had to be filed into a lot from the lot's screen rather than from
 * the order in front of you.
 */

/* ── Quick Fill templates ──────────────────────────────────────────────── */

/**
 * The shop a request is about: `?store=` when the caller holds the listings
 * right there, their own otherwise. A quick fill and a draft belong to the
 * shop, so a manager listing into one reads and writes that shop's - not
 * their own, which is what they used to be shown.
 */
export async function listingShop(
  request: HttpRequest, userId: string, repository: Awaited<ReturnType<typeof getRepository>>,
): Promise<{ shopId: string } | { refusal: ReturnType<typeof error> }> {
  const storeId = request.query.get('store');
  if (!storeId || storeId === userId) return { shopId: userId };
  const owner = await repository.getUserById(storeId);
  if (!owner?.sellerProfile) return { refusal: error(404, 'not_found', 'No such store.') };
  if (!can(owner, userId, 'listings')) {
    return { refusal: error(403, 'forbidden', 'You cannot list items in that store.') };
  }
  return { shopId: owner.id };
}

/** GET /api/templates?store= - the stationery this shop lists from. */
async function listTemplates(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const repository = await getRepository();
  const shop = await listingShop(request, user.id, repository);
  if ('refusal' in shop) return shop.refusal;
  return json(200, { templates: await repository.listTemplates(shop.shopId) });
}

interface TemplateBody {
  id?: string;
  name?: string;
  category?: string;
  attributes?: Record<string, unknown> | null;
  tags?: string[];
  condition?: string | null;
  sourcing?: string;
  description?: string;
  defaultLotId?: string | null;
  preLotSteps?: { id?: string; name?: string; description?: string }[];
  preLotName?: string;
  lotRouteId?: string | null;
  kind?: string;
  terms?: Partial<TemplateTerms> | null;
}

/** A quick fill's terms, bounded; null when none came. */
function readTerms(raw: Partial<TemplateTerms> | null | undefined): TemplateTerms | null {
  if (!raw || typeof raw !== 'object') return null;
  const whole = (value: unknown, min: number, max: number) =>
    Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Math.round(Number(value)))) : null;
  const bands = Array.isArray(raw.shippingBands) && raw.shippingBands.length > 0 && !shippingBandsProblem(raw.shippingBands)
    ? raw.shippingBands : null;
  return {
    quantityMode: raw.quantityMode === 'multiple' ? 'multiple' : 'fixed',
    quantity: whole(raw.quantity, 1, 9999) ?? 1,
    advancePercent: raw.advancePercent == null ? null : whole(raw.advancePercent, 1, 99),
    advanceFlatMinor: raw.advanceFlatMinor == null ? null : whole(raw.advanceFlatMinor, 100, 100_000_000),
    limitedDays: raw.limitedDays == null ? null : whole(raw.limitedDays, 1, 365),
    allowMultiple: Boolean(raw.allowMultiple),
    deliveryEta: cleanEta(raw.deliveryEta),
    // Offers are checked as they are on a listing, without a price to compare
    // against; the price is checked when an item is made from the template.
    shippingMinor: bands ? bands[0]! : raw.shippingMinor == null ? null : whole(raw.shippingMinor, 0, 10_000_000),
    shippingBands: bands,
    offers: cleanOffers(raw.offers).offers,
    affiliateMinor: raw.affiliateMinor == null ? null : whole(raw.affiliateMinor, 100, 100_000_000),
    affiliateOffMinor: raw.affiliateOffMinor == null ? null : whole(raw.affiliateOffMinor, 100, 100_000_000),
  };
}

/** A template's category answers: plain strings, only options the category still offers. */
function readAttributes(category: string, raw: Record<string, unknown> | null): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const strings: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim()) strings[key.slice(0, 40)] = clip(value.trim(), 80);
  }
  return pruneAttributes(category, strings);
}

/** POST /api/templates/new - write one, or correct one. */
async function saveTemplate(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);

  let body: TemplateBody;
  try {
    body = (await request.json()) as TemplateBody;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const name = body.name?.trim();
  if (!name) return error(400, 'invalid_template', 'Give the template a name.');
  if (body.terms && typeof body.terms === 'object' && body.terms.offers !== undefined) {
    const problem = cleanOffers(body.terms.offers).error;
    if (problem) return error(400, 'invalid_offer', problem);
  }

  const bandsProblem = shippingBandsProblem(body.terms?.shippingBands);
  if (bandsProblem) return error(400, 'invalid_shipping', bandsProblem);

  const repository = await getRepository();
  const shop = await listingShop(request, user.id, repository);
  if ('refusal' in shop) return shop.refusal;
  const shopId = shop.shopId;
  const existing = body.id ? await repository.getTemplate(shopId, body.id) : null;
  if (body.id && !existing) return error(404, 'not_found', 'No such template.');
  if (name.length > QUICK_FILL_NAME_MAX && name !== existing?.name) {
    return error(400, 'invalid_template', `Keep the name to ${QUICK_FILL_NAME_MAX} characters or fewer.`);
  }
  const tooLong = listingTextProblem({ description: body.description }, existing);
  if (tooLong) return error(400, 'invalid_template', tooLong);
  if (!existing && (await repository.listTemplates(shopId)).length >= QUICK_FILLS_MAX) {
    return error(409, 'too_many', `A shop can keep ${QUICK_FILLS_MAX} quick fills. Delete one you no longer use to add another.`);
  }

  // The after-lot route is a pointer, not a copy: nothing is travelling it yet,
  // and the name is carried so the picker can say which one without a lookup.
  let lotRouteId: string | null = null;
  let lotRouteName: string | null = null;
  if (body.lotRouteId) {
    const route = await repository.getRoute(shopId, body.lotRouteId);
    if (!route) return error(404, 'not_found', 'No such route.');
    lotRouteId = route.id;
    lotRouteName = route.name;
  }

  const now = new Date().toISOString();
  const category = canonicalCategory(body.category?.trim() || existing?.category) ?? '';
  /* The category's own answers, kept only where they are still options -
     nothing is required on a template: a question it leaves open is asked on
     each listing instead. */
  const attributes = body.attributes !== undefined
    ? readAttributes(category, body.attributes)
    : existing?.attributes ?? {};
  const legacy = CONDITION_TAGS.includes(body.condition as ConditionTag)
    ? (body.condition as ConditionTag)
    : null;
  const condition = conditionTagFor(category, attributes) ?? legacy;

  const template: PostTemplate = {
    id: existing?.id ?? `tpl_${randomUUID().slice(0, 12)}`,
    sellerId: shopId,
    name,
    category,
    attributes,
    tags: cleanTags(body.tags ?? existing?.tags) ?? [],
    condition,
    sourcing: body.sourcing === 'import' ? 'import' : 'in_hand',
    description: body.description?.trim() ?? existing?.description ?? '',
    defaultLotId: typeof body.defaultLotId === 'string' && body.defaultLotId ? body.defaultLotId.slice(0, 80) : existing?.defaultLotId ?? null,
    preLotRoute: readPreLot(body.preLotSteps, body.preLotName),
    lotRouteId,
    lotRouteName,
    kind: body.kind === 'power' ? 'power' : existing?.kind ?? 'post',
    terms: body.terms !== undefined ? readTerms(body.terms) : existing?.terms ?? null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  return json(existing ? 200 : 201, { template: await repository.saveTemplate(template) });
}

/** POST /api/templates/{id}/delete - drop one. Listings already made keep theirs. */
async function deleteTemplate(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A template id is required.');

  const repository = await getRepository();
  const shop = await listingShop(request, user.id, repository);
  if ('refusal' in shop) return shop.refusal;
  const gone = await repository.deleteTemplate(shop.shopId, id);
  if (!gone) return error(404, 'not_found', 'No such template.');
  return json(200, { deleted: id });
}

/* ── Photos ────────────────────────────────────────────────────────────── */

/** The most a single photo may be, after the browser has shrunk it. */
export const MAX_PHOTO_BYTES = 900_000;
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/**
 * POST /api/uploads - a picture in, a URL out.
 *
 * A data URL rather than multipart, because the browser has already had to read
 * the file to shrink it and re-encoding it as a form is work for nothing. The
 * cap is enforced here rather than trusted from the client: a phone camera
 * produces four megabytes and a listing with six of those in it is a document
 * no store will accept.
 */
async function upload(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  // Photos go in listings, but also in posts, debates and competition entries,
  // which a verified buyer may make: their email and WhatsApp are enough.
  if (!hasAnyCapability(user.capabilities, ['buy', 'sell'])) {
    throw AuthError.verificationRequired(['buy'], verifiedChecks(user), 'post photos');
  }
  // Every photo is stored and paid for until somebody deletes it.
  const slow = await tooFast(user.id, 'upload');
  if (slow) return slow;

  const read = await readPhotoRequest(request);
  if ('refusal' in read) return read.refusal;
  const photo = read.photo;

  const store = await getPhotoStore();
  const stored = await store.upload(photo.bytes, photo.contentType, user.id, photo.thumb);
  // Worked out now, from pixels already decoded, so the first "seen for sale"
  // look at this photo needs neither a read from the store nor a decode.
  rememberFingerprint(stored.blobName, photo.pixels);
  return json(201, { ...stored, size: photo.bytes.byteLength, originalSize: photo.originalBytes });
}

/**
 * A photo sent as a data URL, checked and made ready to store.
 *
 * The bytes decide what it is, not the declared type: it must be the picture
 * it claims to be, it is rebuilt from its own parts so nothing rides along
 * after it (see sanitize.ts), and then it is compressed to 70-90 KB - the
 * smaller of what was sent and the recompressed picture is the one kept.
 */
export async function readPhoto(dataUrl: string | undefined): Promise<PhotoRead> {
  const match = /^data:([a-z/+-]+);base64,(.+)$/i.exec(dataUrl ?? '');
  if (!match) return { refusal: error(400, 'invalid_photo', 'Send the photo as a base64 data URL.') };

  return readPhotoBytes(Buffer.from(match[2]!, 'base64'), match[1]!.toLowerCase());
}

type PhotoRead = { photo: CompressedPhoto } | { refusal: ReturnType<typeof error> };

/**
 * A photo from an upload request, sent either way the app has ever sent one:
 * as the image's own bytes with its type as Content-Type - a third smaller on
 * the wire, and no base64 to undo - or as JSON carrying a data URL.
 */
export async function readPhotoRequest(request: HttpRequest): Promise<PhotoRead> {
  const type = (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (type.startsWith('image/')) {
    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_PHOTO_BYTES) {
      return { refusal: error(413, 'photo_too_large', 'That photo is too large. Try a smaller one.') };
    }
    let bytes: Buffer;
    try {
      bytes = Buffer.from(await request.arrayBuffer());
    } catch {
      return { refusal: error(400, 'invalid_photo', 'That photo did not arrive whole. Try again.') };
    }
    return readPhotoBytes(bytes, type);
  }
  let body: { dataUrl?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return { refusal: error(400, 'invalid_body', 'Request body must be JSON.') };
  }
  return readPhoto(body.dataUrl);
}

async function readPhotoBytes(bytes: Buffer, contentType: string): Promise<PhotoRead> {
  if (!ALLOWED_TYPES.includes(contentType)) {
    return { refusal: error(400, 'invalid_photo', 'Photos must be JPEG, PNG, WebP or GIF.') };
  }
  if (bytes.byteLength === 0) return { refusal: error(400, 'invalid_photo', 'That photo is empty.') };
  if (bytes.byteLength > MAX_PHOTO_BYTES) {
    return { refusal: error(413, 'photo_too_large', 'That photo is too large. Try a smaller one.') };
  }

  const clean = sanitizeImage(new Uint8Array(bytes), contentType);
  if (!clean.ok) return { refusal: error(400, 'invalid_photo', clean.problem) };

  const photo = await compressPhotoAsync(clean.bytes, clean.contentType);
  if (photo.tooManyPixels) {
    return { refusal: error(413, 'photo_too_large', 'That photo has more pixels than Figmark takes. Make it smaller, or send a screenshot of it.') };
  }
  if (photo.undecodable) {
    return { refusal: error(400, 'invalid_photo', 'That picture looks damaged. Try saving it again, or use a different one.') };
  }
  if (photo.bytes.byteLength > PHOTO_MAX_BYTES) {
    return { refusal: error(413, 'photo_too_large', 'That photo could not be made small enough. Try a different one.') };
  }
  // What the person sent, not what was left once metadata was stripped.
  return { photo: { ...photo, originalBytes: bytes.byteLength } };
}

/**
 * POST /api/uploads/discard - take back a photo picked and then removed before saving.
 *
 * Only for a draft: the uploader's own, not yet part of any listing, post or
 * hunt, and not old. Anything else is refused and left to the operator's
 * unused-photo scan.
 */
async function discardRoute(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  let body: { url?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (typeof body.url !== 'string' || !body.url) return error(400, 'invalid_request', 'Say which photo.');
  const result = await discardUpload(user.id, body.url);
  if (result === 'discarded') return json(200, { discarded: true });
  // One answer for a photo that is not there and one that is not theirs.
  return json(200, { discarded: false, reason: result === 'not_yours' ? 'not_found' : result });
}

/**
 * GET /api/photos/{name} - serve a photo the store has no public URL for.
 *
 * Only the in-memory backend needs this; a storage account serves its own
 * container directly and the URL never points here.
 */
async function photo(request: HttpRequest, _context: InvocationContext) {
  const name = request.params.name;
  if (!name) return error(400, 'invalid_request', 'A photo name is required.');

  const store = await getPhotoStore();
  const found = await store.read(name);
  if (!found) return { status: 404, body: 'Not found' };

  return {
    status: 200,
    headers: {
      'Content-Type': found.contentType,
      // Immutable: the name is a uuid, so the bytes behind it never change.
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
    body: Buffer.from(found.bytes),
  };
}

/* ── One order into a lot ────────────────────────────────────────────── */

/**
 * POST /api/orders/{id}/lot - file this one order.
 *
 * The lot screen can take several at once; this is the other direction, from
 * the order in front of you. It is the same move either way - an item joins a
 * lot and inherits its route - and it is here because the seller's answer to
 * "where does this go" happens while they are looking at the order, not while
 * they are looking at the lot.
 *
 * The lot may not exist yet. Creating it goes through the same builder the
 * lots screen uses, so a lot opened from here is a lot like any other.
 */
async function assignOrderToLot(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireCapability(request, ['sell']);
  const orderId = request.params.id;
  if (!orderId) return error(400, 'invalid_request', 'An order id is required.');

  let body: { lotId?: string; newLot?: NewLotBody; note?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const repository = await getRepository();
  const order = await repository.getOrder(orderId);
  if (!order) return error(404, 'not_found', 'No such order.');
  // The shop's own, or somebody on its team who works its lots.
  if (await lotsStoreFor(request, user, order.sellerId) !== order.sellerId) return error(403, 'forbidden', 'That order is not yours.');
  // A checkout the buyer has not gone ahead with is not the shop's order yet.
  if (!isPlaced(order)) return error(404, 'not_found', 'No such order.');
  if (!canJoinLot(order)) {
    return order.status === 'delivered'
      ? error(409, 'order_delivered', 'That order has been delivered, so it stays in the lot it came with.')
      : error(409, 'order_stopped', 'That order was called off, so it cannot go in a lot.');
  }
  if (isDirect(order)) {
    return error(409, 'already_filed', 'That is a domestic sale. It is not travelling in a lot.');
  }

  /*
   * An item already in a lot may be moved to another one, which is a thing
   * shops do: a piece misses the cut-off and rides the next run instead. It
   * used to be refused, and the only way to do it was to tell the buyer
   * nothing and hope they did not look.
   */
  const previous = inLot(order) ? await repository.getLot(order.sellerId, order.lotId) : null;
  const was = previous ? lotRefOf(previous) : null;

  let lot = body.lotId ? await repository.getLot(order.sellerId, body.lotId) : null;
  if (body.lotId && !lot) return error(404, 'not_found', 'No such lot.');
  if (lot && lot.id === order.lotId) {
    return error(409, 'already_filed', 'That item is already in that lot.');
  }
  if (lot && lotIsDone(lot)) {
    return error(409, 'lot_done', 'That lot is finished. Pick an open lot, or start a new one.');
  }
  if (lot && lot.status === 'filled') {
    return error(409, 'lot_closed', LOT_CLOSED_MESSAGE);
  }

  if (!lot) {
    if (!body.newLot) return error(400, 'invalid_request', 'Pick a lot, or describe a new one.');
    const made = await buildLot(order.sellerId, body.newLot, repository, user.id);
    if (made.refusal) return error(made.refusal.status, made.refusal.code, made.refusal.message);
    lot = made.lot;
  }

  const route = routeOf(lot);
  /* Filed where the item is, not where the lot is. A parcel already counted
     into the warehouse joined its lot there, and recording the lot's own step
     put "travelling with lot" above an arrival that happened first. A move
     between lots starts fresh on the new lot's ladder, so only the checkpoint
     floors it. */
  const index = itemStepOn(route, currentStepOf(lot), undefined, ticksOf(order));
  const now = new Date().toISOString();
  const event: StageEvent = {
    stage: coarseStage(route, index),
    step: route.steps[index]?.name,
    enteredAt: now,
    kind: was ? 'moved' : 'joined',
    lot: lotRefOf(lot),
    from: was,
    /* Why, in the seller's own words, on the same event rather than as a
       second one beside it: "moved to the next run" and "the airline bumped
       us" are one thing that happened, and a buyer reading two rows would
       wonder what the other one was. */
    note: (typeof body.note === 'string' ? clip(body.note.trim(), 1000) : '') || null,
    recordedBy: user.id,
  };

  const moved: Order = await repository.moveOrderToLot(
    {
      ...order,
      lotId: lot.id,
      stage: coarseStage(route, index),
      // Its own position goes with it: the item now rides this lot's ladder,
      // and a place on the last one means nothing here.
      currentStep: index,
      stageHistory: [...order.stageHistory, event],
      status: filedStatus(order.status),
      updatedAt: now,
    },
    order.lotId,
  );

  const named = await orderNames(repository, moved);
  const item = gistOf(moved.itemName, 'Your item', 30);
  /* "Lot - PO 🇨🇳 → 🇮🇳": the lot as the buyer's order card names it, and
     where it goes. Never the route's name - that is the shop's own label
     for a lane ("Regular Route"), and means nothing to a buyer. */
  const flags = laneFlags(lot);
  const lotLabel = `${lotTag(lot.name, lot.lotNumber)}${flags ? ` ${flags}` : ''}`;
  await notify(
    repository,
    [moved.buyerId],
    {
      kind: 'lot_moved',
      title: was ? `${named.shop} moved ${item} to ${lotLabel}` : `${named.shop} put ${item} in ${lotLabel}`,
      body: body.note?.trim()
        || (was
          ? `It travels with ${lotTag(lot.name, lot.lotNumber)} now instead of ${lotTag(was.name, was.number)}.`
          : 'It now travels with the lot. Tap to see where it is.'),
      link: '/me?tab=purchases',
    },
    { except: user.id },
  );

  return json(200, { order: moved, lot });
}

export const listTemplatesRoute = handler(listTemplates);
export const saveTemplateRoute = handler(saveTemplate);
export const deleteTemplateRoute = handler(deleteTemplate);
export const uploadRoute = handler(upload);
export const discardUploadRoute = handler(discardRoute);
export const photoRoute = handler(photo);
export const assignOrderToLotRoute = handler(assignOrderToLot);

const anon = { authLevel: 'anonymous' } as const;

app.http('templates-list', { ...anon, methods: ['GET'], route: 'templates', handler: listTemplatesRoute });
app.http('templates-save', {
  ...anon, methods: ['POST'], route: 'templates/new', handler: saveTemplateRoute,
});
app.http('templates-delete', {
  ...anon, methods: ['POST'], route: 'templates/{id}/delete', handler: deleteTemplateRoute,
});
app.http('uploads', { ...anon, methods: ['POST'], route: 'uploads', handler: uploadRoute });
app.http('uploads-discard', { ...anon, methods: ['POST'], route: 'uploads/discard', handler: discardUploadRoute });
app.http('photo', { ...anon, methods: ['GET'], route: 'photos/{name}', handler: photoRoute });
app.http('order-lot', {
  ...anon, methods: ['POST'], route: 'orders/{id}/lot', handler: assignOrderToLotRoute,
});
