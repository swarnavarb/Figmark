import { clip } from '../../../shared/clip.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { User } from '../../../shared/models.js';
import {
  SAVED_STORES_MAX, SAVED_STORE_KINDS, pushCapped, savedStoreKey, type SavedStoreKind, type SavedStoreRef,
} from '../../../shared/feed.js';
import { isLive, storeOf } from '../../../shared/service-stores.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { tooFast } from '../rate-limit.js';
import { error, handler, json } from './http.js';

/**
 * Favourite shops, forwarders and artists: the Shops half of the Saves page.
 *
 * Kept on the account beside saved posts (`FeedPrefs.savedStores`), so it
 * needs no container of its own and is read in the same part as the rest of
 * what a person keeps. Items are saved with the heart on a listing, as before.
 */

/** One saved store as the Saves page draws it. */
export interface SavedStoreCard {
  key: string;
  kind: SavedStoreKind;
  ownerId: string;
  name: string;
  handle: string | null;
  photoUrl: string | null;
  /** One line under the name: a tagline, a bio or where it ships from. */
  line: string;
  /** Where it lives, as a city or region, when it says. */
  place: string | null;
  link: string;
  /** Closed, withdrawn or no longer trading: still listed so it can be let go. */
  gone: boolean;
  savedAt: string;
}

const isKind = (value: unknown): value is SavedStoreKind =>
  typeof value === 'string' && (SAVED_STORE_KINDS as readonly string[]).includes(value);

/** The card for a store on an account, or null when the account has no store of that kind. */
function cardOf(owner: User, ref: SavedStoreRef): SavedStoreCard | null {
  if (ref.kind === 'shop') {
    const shop = owner.sellerProfile;
    if (!shop) return null;
    const handle = shop.username ?? owner.username ?? null;
    return {
      key: savedStoreKey(ref.kind, owner.id), kind: ref.kind, ownerId: owner.id,
      name: shop.storefrontName, handle,
      photoUrl: shop.photoUrl ?? null,
      line: clip((shop.bio ?? '').split('\n')[0], 140) ?? '',
      place: shop.dispatchRegion || null,
      link: handle ? `/${handle}` : '/',
      gone: Boolean(owner.feeLock) || owner.suspended,
      savedAt: ref.savedAt,
    };
  }
  const store = storeOf(owner, ref.kind);
  if (!store) return null;
  return {
    key: savedStoreKey(ref.kind, owner.id), kind: ref.kind, ownerId: owner.id,
    name: store.companyName, handle: store.handle ?? null,
    photoUrl: store.logoUrl ?? null,
    line: clip((store.tagline || store.description || '').split('\n')[0], 140) ?? '',
    place: [store.city, store.country].filter(Boolean).join(', ') || null,
    link: `/services/${ref.kind}/${store.directorySlug}`,
    gone: !isLive(store) || owner.suspended || store.listedInDirectory === false,
    savedAt: ref.savedAt,
  };
}

/**
 * POST /api/me/saved-stores/{kind}/{ownerId} - {save?: boolean}
 *
 * Saves a shop, forwarder or studio, or lets it go. With no `save` it toggles,
 * like the heart on a listing.
 */
async function saveStore(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const viewer = await auth.requireAuth(request);
  const slow = await tooFast(viewer.id, 'feedpref');
  if (slow) return slow;
  const kind = request.params.kind;
  const ownerId = request.params.ownerId ?? '';
  if (!isKind(kind) || !ownerId) return error(404, 'not_found', 'There is nothing to save there.');
  const repository = await getRepository();
  const user = await repository.getUserById(viewer.id);
  if (!user) return error(401, 'unauthorized', 'Sign in first.');
  const list = user.feedPrefs?.savedStores ?? [];
  const already = list.some((ref) => ref.kind === kind && ref.ownerId === ownerId);
  const input = await request.json().catch(() => null) as { save?: unknown } | null;
  const save = typeof input?.save === 'boolean' ? input.save : !already;
  if (save && !already) {
    if (ownerId === user.id) return error(400, 'own_store', 'That one is yours.');
    const owner = await repository.getUserById(ownerId);
    if (!owner || !cardOf(owner, { kind, ownerId, savedAt: '' })) return error(404, 'not_found', 'No such store.');
  }
  if (save !== already) {
    const savedStores = save
      ? pushCapped(list, { kind, ownerId, savedAt: new Date().toISOString() }, SAVED_STORES_MAX,
          (a, b) => a.kind === b.kind && a.ownerId === b.ownerId)
      : list.filter((ref) => !(ref.kind === kind && ref.ownerId === ownerId));
    await repository.updateUser({
      ...user, feedPrefs: { ...(user.feedPrefs ?? {}), savedStores }, updatedAt: new Date().toISOString(),
    });
  }
  return json(200, { saved: save, key: savedStoreKey(kind, ownerId) });
}

/** GET /api/me/saved-stores - every saved shop, forwarder and studio, newest save first. */
async function savedStores(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const viewer = await auth.requireAuth(request);
  const repository = await getRepository();
  const user = await repository.getUserById(viewer.id);
  if (!user) return error(401, 'unauthorized', 'Sign in first.');
  const refs = user.feedPrefs?.savedStores ?? [];
  const owners = await repository.listUsersByIds([...new Set(refs.map((ref) => ref.ownerId))]);
  const byId = new Map(owners.map((owner) => [owner.id, owner]));
  const stores = refs.flatMap((ref) => {
    const owner = byId.get(ref.ownerId);
    const card = owner ? cardOf(owner, ref) : null;
    return card ? [card] : [];
  });
  return json(200, { stores });
}

export const toggleSavedStoreRoute = handler(saveStore);
export const savedStoresRoute = handler(savedStores);

const anon = { authLevel: 'anonymous' as const };
app.http('me-saved-stores', { ...anon, methods: ['GET'], route: 'me/saved-stores', handler: savedStoresRoute });
app.http('me-save-store', { ...anon, methods: ['POST'], route: 'me/saved-stores/{kind}/{ownerId}', handler: toggleSavedStoreRoute });
