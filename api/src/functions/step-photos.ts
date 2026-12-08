import { randomUUID } from 'node:crypto';
import { isPendingUndo } from '../../../shared/fulfilment.js';
import { PHOTO_AUDIENCES, type Order, type OrderPhoto, type PhotoAudience, type StageEvent } from '../../../shared/models.js';
import type { getRepository } from '../data/index.js';
import { getPhotoStore } from '../storage/index.js';
import { tooFast } from '../rate-limit.js';
import { readPhoto } from './template-routes.js';
import { notifyBuyers } from './notify.js';
import { undoTag, withdrawNotices } from './undo.js';
import { error } from './http.js';

/**
 * Photos of an order, and what the buyer's timeline says about them.
 *
 * Every photo - of the order in general, or of one step, taken from that
 * step's button or dialog - is one `OrderPhoto`, listed under "Photos of this
 * order", and the shop decides photo by photo who sees it: the buyer, the
 * supplier, the handler. The crew's own photo starts out theirs alone.
 *
 * The buyer's timeline hears about a photo only when it is shown to them: a
 * dated "Photo added" line, filed wherever the tracking has got to by then
 * (a photo of the warehouse step taken after the lot sailed is news from the
 * sea, not from the warehouse). Taking down a photo they had been shown is a
 * "Photo removed" line. Each line, like every step, is held for the three
 * minutes it can be undone - off the timeline, its notice waiting - so a
 * photo shared and unshared in a breath leaves no trace.
 *
 * Compressed twice, like every photo: by the app before it is sent, and again
 * here (`readPhoto`), so a client that skips the first still stores a small one.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;
/** Work for once the order is saved: notices to send or withdraw, files to delete. */
export type AfterSave = (repository: Repo) => Promise<void>;

/** A piece is photographed a handful of times, not catalogued. */
export const MAX_ORDER_PHOTOS = 12;

/** Who may see a photo, as sent by the app: known audiences only, each once. */
export function cleanAudience(raw: unknown): PhotoAudience[] | null {
  if (!Array.isArray(raw) || raw.some((who) => !PHOTO_AUDIENCES.includes(who as PhotoAudience))) return null;
  return [...new Set(raw as PhotoAudience[])];
}

/**
 * Read, compress and store one photo of `order`, ready to add to its photos.
 * Stored before anything about the order is saved, so a refused photo
 * refuses whatever it came with.
 */
export async function storeOrderPhoto(
  dataUrl: string, userId: string, order: Order, now: string,
  meta: { addedAs: OrderPhoto['addedAs']; showTo: PhotoAudience[]; step?: string; stepName?: string },
): Promise<{ photo: OrderPhoto } | { refusal: ReturnType<typeof error> }> {
  const slow = await tooFast(userId, 'upload');
  if (slow) return { refusal: slow };
  if ((order.photos ?? []).length >= MAX_ORDER_PHOTOS) {
    return { refusal: error(409, 'too_many_photos', `An order holds ${MAX_ORDER_PHOTOS} photos. Remove one first.`) };
  }
  const read = await readPhoto(dataUrl);
  if ('refusal' in read) return read;
  const store = await getPhotoStore();
  const stored = await store.upload(read.photo.bytes, read.photo.contentType, userId, read.photo.thumb);
  // Owned by the order, so no other screen's clean-up can take it.
  await store.claimPublic(stored.blobName, `order:${order.id}`).catch(() => false);
  return {
    photo: {
      id: `oph_${randomUUID().slice(0, 12)}`,
      url: stored.url,
      ...(stored.thumbUrl ? { thumbUrl: stored.thumbUrl } : {}),
      blobName: stored.blobName,
      addedAt: now,
      addedBy: userId,
      addedAs: meta.addedAs,
      showTo: meta.showTo,
      ...(meta.step ? { step: meta.step, stepName: meta.stepName } : {}),
    },
  };
}

const what = (photo: OrderPhoto) => (photo.stepName ? ` · ${photo.stepName}` : '');

/**
 * The photo is now shown to the buyer: a dated line on their timeline, and a
 * notice once the three minutes it can be taken back in have passed.
 */
export function showToBuyer(
  order: Order, photo: OrderPhoto, by: string, now: string,
  /** Told as part of something else - the step it came with - rather than on its own. */
  quiet = false,
): AfterSave {
  /* Taken off the buyer's view and put back inside the three minutes: the
     removal is withdrawn and the photo stays where it was, rather than three
     lines - added, removed, added - for a change of mind nobody saw. */
  const unremoved = order.stageHistory.filter((event) => event.photoId === photo.id && event.photoAction === 'removed'
    && isPendingUndo(event));
  if (unremoved.length > 0) {
    order.stageHistory = order.stageHistory.filter((event) => !unremoved.includes(event));
    const ids = unremoved.map((event) => event.undoId).filter((id): id is string => Boolean(id));
    return (repository) => Promise.all(ids.map((id) => withdrawNotices(repository, [order.buyerId], id))).then(() => {});
  }
  const tag = undoTag(now);
  order.stageHistory = [
    ...order.stageHistory,
    {
      // No step of its own: the timeline files it where the tracking has got to.
      stage: order.stage, enteredAt: now, note: `📷 Photo added${what(photo)}.`, recordedBy: by,
      photoId: photo.id, photoAction: 'added', ...tag,
    },
  ];
  if (quiet) return async () => {};
  return (repository) => notifyBuyers(repository, [order], ({ items, shop }) => ({
    kind: 'lot_moved',
    title: `${shop} added a photo of ${items}`,
    body: photo.stepName ? `${photo.stepName}. Tap to see it on your tracking.` : 'Tap to see it on your tracking.',
  }), { except: order.sellerId, notBefore: tag.undoUntil, undoId: tag.undoId, track: order.lotId ?? order.id });
}

/**
 * The buyer no longer sees the photo: unshared, or deleted.
 *
 * A line still inside its three minutes goes without a trace, its notice with
 * it. A photo the buyer may already have seen gets a "Photo removed" line,
 * told to them the same way as every other change - whether it was deleted or
 * only taken off their view, it is gone from where they saw it. Its "Photo
 * added" line stays, without the picture: the two read together, and an added
 * line is never left on its own with nothing to show.
 */
export function hideFromBuyer(order: Order, photo: OrderPhoto, by: string, now: string): AfterSave {
  const lines = order.stageHistory.filter((event) => event.photoId === photo.id);
  const pending = lines.filter((event) => event.photoAction === 'added' && isPendingUndo(event));
  // Seen: its latest settled "added" line has no removal after it yet.
  const lastShown = [...lines].reverse().find((event) => event.photoAction === 'added' && !isPendingUndo(event));
  const seen = lastShown !== undefined
    && !lines.slice(lines.indexOf(lastShown) + 1).some((event) => event.photoAction === 'removed');
  const withdraw = pending.map((event) => event.undoId).filter((id): id is string => Boolean(id));
  order.stageHistory = order.stageHistory.filter((event) => !pending.includes(event));

  let told: AfterSave | null = null;
  if (seen) {
    const tag = undoTag(now);
    const line: StageEvent = {
      stage: order.stage, enteredAt: now, note: `📷 Photo removed${what(photo)}.`, recordedBy: by,
      photoId: photo.id, photoAction: 'removed', ...tag,
    };
    order.stageHistory = [...order.stageHistory, line];
    told = (repository) => notifyBuyers(repository, [order], ({ items, shop }) => ({
      kind: 'lot_moved',
      title: `${shop} removed a photo of ${items}`,
      body: photo.stepName ? `${photo.stepName}.` : 'It is no longer on your tracking.',
    }), { except: order.sellerId, notBefore: tag.undoUntil, undoId: tag.undoId, track: order.lotId ?? order.id });
  }
  return async (repository) => {
    await Promise.all(withdraw.map((id) => withdrawNotices(repository, [order.buyerId], id)));
    if (told) await told(repository);
  };
}

/**
 * Take photos off the order for good: off its photos, off the buyer's
 * timeline as `hideFromBuyer` says, and - once saved - out of the store.
 */
export function removePhotos(order: Order, photos: readonly OrderPhoto[], by: string, now: string): AfterSave {
  if (photos.length === 0) return async () => {};
  const gone = new Set(photos.map((photo) => photo.id));
  const afters = photos.map((photo) => (photo.showTo.includes('buyer') || order.stageHistory.some((event) => event.photoId === photo.id)
    ? hideFromBuyer(order, photo, by, now)
    : null));
  order.photos = (order.photos ?? []).filter((photo) => !gone.has(photo.id));
  return async (repository) => {
    for (const after of afters) if (after) await after(repository);
    // Deleted means deleted: the file goes too. One that cannot be removed now
    // is still caught by the operator's unused-photo sweep.
    const store = await getPhotoStore();
    await Promise.all(photos.map((photo) => store.remove('public', photo.blobName).catch(() => false)));
  };
}

/** Whether `key` is pressed on this order: a step a photo can be of. */
export function isPressed(order: Pick<Order, 'checkpoints' | 'customTicks' | 'status'>, key: string): boolean {
  if (key.startsWith('custom:')) return Boolean(order.customTicks?.[key.slice('custom:'.length)]);
  if (key === 'delivered' && order.status === 'delivered') return true;
  return Boolean(order.checkpoints?.[key as keyof NonNullable<Order['checkpoints']>]);
}
