import { clip } from '../../../shared/clip.js';
import { createHash, randomUUID } from 'node:crypto';
import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { DRAFT_KEEP_DAYS, MAX_DRAFT_BYTES, MAX_IMPORTED_DRAFTS, MAX_LISTING_DRAFTS, draftDeletesAt, type ListingDraft } from '../../../shared/templates.js';
import type { Repository } from '../data/repository.js';
import { releaseDraftPhotos } from '../storage/release.js';
import { checkBody } from '../body-check.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { deleteListingRoute, editListingRoute } from './catalog-routes.js';
import { settleClaimRoute } from './order-routes.js';
import { listingShop } from './template-routes.js';
import { error, handler, json } from './http.js';

/**
 * The seller's desk: work a shop does to many things at once, and work it
 * leaves half done.
 *
 * Accepting thirty orders after a weekend drop, or repricing a shelf, used to
 * be thirty requests fired from the browser one after another - thirty round
 * trips on a phone, and a closed tab halfway left half of them done with
 * nothing to say which. Here the list arrives once and each one is answered
 * for by name.
 *
 * Nothing is decided here. Every item goes through the same handler a single
 * press uses, as the same person, so a rule added to one is a rule for both
 * and a batch can never do what a single press would refuse.
 */

/** How many one request may carry. The app sends a longer list in parts; more than this at once is refused, never cut short. */
const MAX_BATCH = 100;
const TOO_MANY = 'At most a hundred at a time.';

interface BatchResult { id: string; ok: boolean; message?: string }

/** The caller's request, as if it had been made about one item with this body. */
function single(request: HttpRequest, id: string, body: unknown): HttpRequest {
  return {
    method: 'POST',
    url: request.url,
    headers: request.headers,
    query: request.query,
    params: { id },
    json: async () => checkBody(body),
  } as unknown as HttpRequest;
}

type Route = (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>;

/** One item through its own route; a refusal is that item's, not the batch's. */
async function runOne(route: Route, request: HttpRequest, context: InvocationContext, id: string, body: unknown): Promise<BatchResult> {
  try {
    const response = await route(single(request, id, body), context);
    const status = response.status ?? 200;
    if (status >= 200 && status < 300) return { id, ok: true };
    const message = (response.jsonBody as { message?: string } | undefined)?.message;
    return { id, ok: false, message: message ?? 'That was refused.' };
  } catch {
    return { id, ok: false, message: 'That did not save.' };
  }
}

function summary(results: BatchResult[]): HttpResponseInit {
  return json(200, { results, done: results.filter((entry) => entry.ok).length, failed: results.filter((entry) => !entry.ok).length });
}

function cleanIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length < 80))];
}

/**
 * POST /api/me/orders/answer - say that several claimed payments arrived.
 *
 * `received` confirms a payment the buyer says they sent. Denying a payment is
 * not here: it needs a reason, and a reason is written about one order.
 */
async function answerOrders(request: HttpRequest, context: InvocationContext) {
  const auth = await getAuthService();
  await auth.requireAuth(request);
  const body = await request.json().catch(() => null) as { ids?: unknown; action?: unknown } | null;
  const ids = cleanIds(body?.ids);
  if (ids.length === 0) return error(400, 'invalid_request', 'Name the orders to answer.');
  if (ids.length > MAX_BATCH) return error(400, 'too_many', TOO_MANY);
  if (body?.action !== 'received') {
    return error(400, 'invalid_request', 'Say which payments to confirm.');
  }
  const results: BatchResult[] = [];
  // One at a time: two of a shop's orders can draw on the same stock.
  for (const id of ids) {
    results.push(await runOne(settleClaimRoute as Route, request, context, id, { accept: true }));
  }
  return summary(results);
}

/**
 * POST /api/me/listings/batch - the same change to several listings.
 *
 * Each entry is one listing and what to do to it: `edit` carries the fields
 * the single edit takes (a new price, stock, an expiry to bring it back),
 * `expire` takes it off sale, `remove` takes it out of the shop.
 */
async function batchListings(request: HttpRequest, context: InvocationContext) {
  const auth = await getAuthService();
  await auth.requireCapability(request, ['sell']);
  const body = await request.json().catch(() => null) as { items?: unknown } | null;
  const items = (Array.isArray(body?.items) ? body.items : [])
    .filter((entry): entry is { id: string; edit?: Record<string, unknown>; expire?: boolean; remove?: boolean } =>
      Boolean(entry) && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string');
  if (items.length === 0) return error(400, 'invalid_request', 'Name the listings to change.');
  if (items.length > MAX_BATCH) return error(400, 'too_many', TOO_MANY);

  const results: BatchResult[] = [];
  for (const item of items) {
    if (item.remove || item.expire) {
      results.push(await runOne(deleteListingRoute as Route, request, context, item.id, { remove: item.remove === true }));
    } else if (item.edit && typeof item.edit === 'object') {
      // Photos are an item's own; a batch never carries them. A price for one
      // sold piece by piece moves all its pieces: there is no form to do it in.
      const { photos: _photos, ...edit } = item.edit;
      results.push(await runOne(editListingRoute as Route, request, context, item.id,
        edit.priceMinor === undefined ? edit : { ...edit, repriceAll: true }));
    } else {
      results.push({ id: item.id, ok: false, message: 'Nothing to change.' });
    }
  }
  return summary(results);
}

/* ── Drafts ────────────────────────────────────────────────────────────── */

const DAY_MS = 86_400_000;

/** The moment before which a draft is past keeping. */
const keepCutoff = (now = Date.now()) => new Date(now - DRAFT_KEEP_DAYS * DAY_MS).toISOString();

/** A shop's drafts with any past keeping deleted first - record, form and photos. */
async function liveDrafts(repository: Repository, shopId: string): Promise<ListingDraft[]> {
  const all = await repository.listListingDrafts(shopId);
  const cutoff = keepCutoff();
  const old = all.filter((draft) => draft.createdAt < cutoff);
  if (old.length === 0) return all;
  for (const draft of old) await repository.deleteListingDraft(shopId, draft.id);
  return all.filter((draft) => draft.createdAt >= cutoff);
}

/**
 * The clock's daily sweep: every shop's drafts past keeping are deleted for
 * good, with their photos. Returns how many drafts went.
 */
export async function sweepOldDrafts(repository: Repository, now = Date.now()): Promise<number> {
  const old = await repository.listListingDraftsCreatedBefore(keepCutoff(now), 500);
  if (old.length === 0) return 0;
  for (const draft of old) await repository.deleteListingDraft(draft.sellerId, draft.id);
  await releaseDraftPhotos(old, repository);
  return old.length;
}

/** What a shelf card carries: everything but the form, and the day it is deleted. */
const cardOf = ({ form: _form, ...card }: ListingDraft) => ({ ...card, deletesAt: draftDeletesAt(card.createdAt) });

/** GET /api/me/drafts?store= - listings started and not yet published. */
async function listDrafts(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const shop = await listingShop(request, user.id, repository);
  if ('refusal' in shop) return shop.refusal;
  const drafts = await liveDrafts(repository, shop.shopId);
  // The shelf draws a card from the summary; the form comes with one draft, when it is opened.
  const id = request.query.get('id');
  if (id) {
    const draft = drafts.find((entry) => entry.id === id);
    return draft ? json(200, { draft: { ...draft, deletesAt: draftDeletesAt(draft.createdAt) } }) : error(404, 'not_found', 'No such draft.');
  }
  return json(200, { drafts: drafts.map(cardOf), max: MAX_LISTING_DRAFTS, maxImported: MAX_IMPORTED_DRAFTS, keepDays: DRAFT_KEEP_DAYS });
}

/**
 * POST /api/me/drafts/save?store= - keep the sell form as it stands.
 *
 * Allowed before the shop is verified: keeping a half-written listing is the
 * one thing an unverified seller should be able to do while they wait.
 */
async function saveDraft(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const shop = await listingShop(request, user.id, repository);
  if ('refusal' in shop) return shop.refusal;
  const owner = await repository.getUserById(shop.shopId);
  if (!owner?.sellerProfile) return error(409, 'no_storefront', 'Open a storefront first — every item is listed from one.');

  const body = await request.json().catch(() => null) as { id?: unknown; form?: unknown; imported?: unknown; key?: unknown } | null;
  const form = body?.form;
  if (!form || typeof form !== 'object' || Array.isArray(form)) return error(400, 'invalid_draft', 'There is nothing to keep.');
  if (JSON.stringify(form).length > MAX_DRAFT_BYTES) return error(413, 'draft_too_big', 'This draft is too long to keep.');

  const fields = form as { title?: unknown; price?: unknown; category?: unknown; photos?: unknown };
  const title = typeof fields.title === 'string' ? clip(fields.title.trim(), 200) : '';
  const price = Math.round(Number(fields.price) * 100);
  const photos = Array.isArray(fields.photos) ? fields.photos as { url?: unknown; isPrimary?: unknown }[] : [];
  const lead = photos.find((photo) => photo?.isPrimary) ?? photos[0];

  // A spreadsheet row sent again after its answer was lost is the same draft, not a second one.
  const keyed = body?.imported === true && typeof body.key === 'string' && body.key
    ? `ldr_${createHash('sha256').update(`${shop.shopId}|${body.key}`).digest('hex').slice(0, 16)}` : null;
  const wanted = typeof body?.id === 'string' ? body.id : keyed;
  const existing = wanted ? await repository.getListingDraft(shop.shopId, wanted) : null;
  // A spreadsheet row has its own allowance; the 5 are for listings started by hand.
  const imported = existing ? existing.imported === true : body?.imported === true;
  if (!existing) {
    const kept = (await liveDrafts(repository, shop.shopId)).filter((draft) => (draft.imported === true) === imported).length;
    if (imported && kept >= MAX_IMPORTED_DRAFTS) {
      return error(409, 'too_many_drafts', `You can keep up to ${MAX_IMPORTED_DRAFTS} imported drafts. Publish or delete some to import more.`);
    }
    if (!imported && kept >= MAX_LISTING_DRAFTS) {
      return error(409, 'too_many_drafts', `You can keep up to ${MAX_LISTING_DRAFTS} drafts. Publish or delete one to save this one.`);
    }
  }
  const now = new Date().toISOString();
  const draft: ListingDraft = {
    id: existing?.id ?? keyed ?? `ldr_${randomUUID().slice(0, 16)}`,
    sellerId: shop.shopId,
    docType: 'listingDraft',
    title,
    priceMinor: Number.isFinite(price) && price > 0 ? price : null,
    category: typeof fields.category === 'string' ? clip(fields.category, 80) : null,
    photoUrl: lead && typeof lead.url === 'string' ? clip(lead.url, 600) : null,
    form: form as Record<string, unknown>,
    savedBy: user.id,
    ...(imported ? { imported: true } : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await repository.saveListingDraft(draft);
  return json(200, { draft: cardOf(draft) });
}

/** POST /api/me/drafts/{id}/delete?store= - published, or given up on. */
async function deleteDraft(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A draft id is required.');
  const repository = await getRepository();
  const shop = await listingShop(request, user.id, repository);
  if ('refusal' in shop) return shop.refusal;
  // Gone already is the answer that was wanted.
  await repository.deleteListingDraft(shop.shopId, id);
  // Its photos go with the nightly photo sweep, which reads the database once for all of them.
  return json(200, { deleted: id });
}

export const answerOrdersRoute = handler(answerOrders);
export const batchListingsRoute = handler(batchListings);
export const listDraftsRoute = handler(listDrafts);
export const saveDraftRoute = handler(saveDraft);
export const deleteDraftRoute = handler(deleteDraft);

const anon = { authLevel: 'anonymous' } as const;

app.http('me-orders-answer', { ...anon, methods: ['POST'], route: 'me/orders/answer', handler: answerOrdersRoute });
app.http('me-listings-batch', { ...anon, methods: ['POST'], route: 'me/listings/batch', handler: batchListingsRoute });
app.http('me-drafts', { ...anon, methods: ['GET'], route: 'me/drafts', handler: listDraftsRoute });
app.http('me-drafts-save', { ...anon, methods: ['POST'], route: 'me/drafts/save', handler: saveDraftRoute });
app.http('me-drafts-delete', { ...anon, methods: ['POST'], route: 'me/drafts/{id}/delete', handler: deleteDraftRoute });
