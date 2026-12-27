import type { Listing } from '../../shared/models.js';
import type { getRepository } from './data/index.js';
import { storedPrints } from './image-hash.js';
import { getPhotoStore, ownPhotoName } from './storage/index.js';
import { thumbNameOf } from './storage/types.js';

/**
 * The photos a listing may carry: at most six, exactly one primary, and every
 * one of them this shop's.
 *
 * A photo already on the item (or on the item a private deal is made from) is
 * kept as stored. Anything new must be an upload here - never another server's
 * picture, which would see every viewer load it - and one the shop can call
 * its own: uploaded by the seller or the manager saving, or already on another
 * of the shop's items. Another seller's photo is refused. Null when any photo
 * fails, so the caller refuses the whole request.
 */
export async function sellerPhotos(
  value: unknown,
  { sellerId, actorId, kept, repository, listingId, unread = false }: {
    sellerId: string; actorId: string; kept: Listing['photos'];
    repository: Awaited<ReturnType<typeof getRepository>>; listingId?: string;
    /** Leave the fingerprints for later: a sale of thirty items has too many to work out while it saves. */
    unread?: boolean;
  },
): Promise<Listing['photos'] | null> {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const store = await getPhotoStore();
  const rows: Listing['photos'] = [];
  for (const entry of value.slice(0, 6) as { blobName?: unknown; url?: unknown; isPrimary?: unknown }[]) {
    const url = typeof entry?.url === 'string' ? entry.url.trim() : '';
    const blobName = typeof entry?.blobName === 'string' ? entry.blobName : '';
    const isPrimary = entry?.isPrimary === true;
    const already = kept.find((photo) => (url && photo.url === url) || (blobName && photo.blobName === blobName));
    if (already) {
      rows.push({ ...already, isPrimary });
      continue;
    }
    if (!url || url.length > 500) return null;
    const name = await ownPhotoName(url);
    if (!name || (blobName && blobName !== name)) return null;
    const info = await store.publicInfo(name);
    if (!info) return null;
    const uploader = info.uploadedBy;
    let ours = uploader === null ? !info.attachedTo : uploader === actorId || uploader === sellerId;
    if (!ours && info.attachedTo?.startsWith('listing:')) {
      const other = info.attachedTo.slice('listing:'.length);
      ours = other === listingId || (await repository.getListing(other))?.sellerId === sellerId;
    }
    if (!ours) return null;
    // Fingerprinted now - the whole photo and each item in it - so photo
    // search and "seen for sale" never have to read it again.
    const prints = unread ? null : await storedPrints(name);
    rows.push({
      blobName: name, url, imageHash: prints?.hash ?? null, regions: prints?.regions ?? [], isPrimary,
      ...(info.hasThumb ? { thumbUrl: store.urlFor(thumbNameOf(name)) ?? undefined } : {}),
    });
  }
  const lead = Math.max(0, rows.findIndex((photo) => photo.isPrimary));
  return rows.map((photo, index) => ({ ...photo, isPrimary: index === lead }));
}
