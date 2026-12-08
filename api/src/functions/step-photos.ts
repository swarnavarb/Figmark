import type { Order, StageEvent, StepPhoto } from '../../../shared/models.js';
import { getPhotoStore } from '../storage/index.js';
import { tooFast } from '../rate-limit.js';
import { readPhoto } from './template-routes.js';
import type { error } from './http.js';

/**
 * A photo on one press of a step.
 *
 * Optional, one per press: the parcel on the warehouse shelf, the box handed
 * to the courier. It rides on the press's own timeline event, so it shows
 * exactly where that line does, to whoever reads the timeline - the seller and
 * the buyer - and it is hidden with the press for the three minutes it can be
 * undone. Undoing the press deletes it from the store, not just from the
 * timeline: a photo of something that did not happen is not kept.
 *
 * Compressed twice, like every photo: by the app before it is sent, and again
 * here (`readPhoto`), so a client that skips the first still stores a small one.
 */

/**
 * Read, compress and store one step photo.
 *
 * Done before anything about the press is saved, so a photo that is refused
 * refuses the press with it rather than leaving a tick with a missing photo.
 */
export async function storeStepPhoto(
  dataUrl: string, userId: string, orderId: string, now: string,
): Promise<{ photo: StepPhoto } | { refusal: ReturnType<typeof error> }> {
  const slow = await tooFast(userId, 'upload');
  if (slow) return { refusal: slow };
  const read = await readPhoto(dataUrl);
  if ('refusal' in read) return read;
  const store = await getPhotoStore();
  const stored = await store.upload(read.photo.bytes, read.photo.contentType, userId, read.photo.thumb);
  // Claimed by the order, so the unused-photo sweep never takes it while the press stands.
  await store.claimPublic(stored.blobName, `order:${orderId}`).catch(() => false);
  return {
    photo: {
      url: stored.url,
      ...(stored.thumbUrl ? { thumbUrl: stored.thumbUrl } : {}),
      blobName: stored.blobName,
      addedAt: now,
      addedBy: userId,
    },
  };
}

/** Delete stored step photos. One that cannot be removed now is still caught by the unused-photo sweep. */
export async function deleteStepPhotos(photos: readonly (StepPhoto | null | undefined)[]): Promise<void> {
  const names = photos.filter((photo): photo is StepPhoto => Boolean(photo?.blobName)).map((photo) => photo.blobName);
  if (names.length === 0) return;
  const store = await getPhotoStore();
  await Promise.all(names.map((name) => store.remove('public', name).catch(() => false)));
}

/**
 * The photos on presses of `key`, and the history without them.
 *
 * Called when that button is undone - inside the three minutes, where the
 * press itself is also taken off, or after, where it stays as history - so
 * the photo goes either way.
 */
export function takeStepPhotos(history: readonly StageEvent[], key: string): { history: StageEvent[]; photos: StepPhoto[] } {
  const photos: StepPhoto[] = [];
  const next = history.map((event) => {
    if (event.tick !== key || !event.photo) return event;
    photos.push(event.photo);
    const { photo: _gone, ...rest } = event;
    return rest;
  });
  return { history: next, photos };
}

/**
 * The press of `key` a photo belongs on: its latest event that ticked it on.
 * Presses undone since are not candidates - their undo already took the photo.
 */
export function latestPressOf(order: Pick<Order, 'stageHistory' | 'checkpoints' | 'customTicks'>, key: string): number {
  const on = key.startsWith('custom:')
    ? Boolean(order.customTicks?.[key.slice('custom:'.length)])
    : Boolean(order.checkpoints?.[key as keyof NonNullable<Order['checkpoints']>]);
  if (!on) return -1;
  for (let at = order.stageHistory.length - 1; at >= 0; at -= 1) {
    const event = order.stageHistory[at]!;
    if (event.tick === key && !event.note?.endsWith('— undone.')) return at;
  }
  return -1;
}

/** The newest photo on each button's presses, for the seller's own buttons. */
export function stepPhotosOf(history: readonly StageEvent[]): Record<string, StepPhoto> {
  const out: Record<string, StepPhoto> = {};
  for (const event of history) if (event.tick && event.photo) out[event.tick] = event.photo;
  return out;
}
