import type { Order } from '../../../shared/models.js';
import { compressPhotoAsync } from './compress.js';
import { getPhotoStore, ownPhotoName } from './index.js';

/**
 * Payment screenshots, kept where only the two sides of the payment can look.
 *
 * A transfer screenshot shows a name, a bank and a UPI ID, so it never lives
 * at an address anybody could open. It goes to the private photo store, pinned
 * to the order or the service request it belongs to, and is served by
 * `GET /api/proofs/{name}`, which asks who is looking (see proof-routes.ts).
 * The record carries that address rather than the picture, so a list of
 * orders does not haul every screenshot along with it.
 */
export type ProofOwner = `order:${string}` | `job:${string}` | `request:${string}|${string}`;
const PREFIX = 'proof:';

export const orderProof = (order: Pick<Order, 'id'>): ProofOwner => `order:${order.id}`;
/** Proof between a buyer and the artist working on their order: the shop has no part in it. */
export const jobProof = (order: Pick<Order, 'id'>): ProofOwner => `job:${order.id}`;
export const requestProof = (request: { storeId: string; id: string }): ProofOwner => `request:${request.storeId}|${request.id}`;

/** What a private photo is proof of, or null when it is a chat photo. */
export function proofOwnerOf(threadKey: string | null): ProofOwner | null {
  return threadKey?.startsWith(PREFIX) ? threadKey.slice(PREFIX.length) as ProofOwner : null;
}

async function keep(bytes: Uint8Array, contentType: string, owner: ProofOwner, by: string): Promise<string> {
  const store = await getPhotoStore();
  const { blobName } = await store.uploadPrivate(bytes, contentType, by);
  await store.attachPrivate(blobName, `${PREFIX}${owner}`);
  return `/api/proofs/${blobName}`;
}

/** A screenshot sent inline, as a data URL already checked and compressed. */
export async function keepInlineProof(dataUrl: string, owner: ProofOwner, by: string): Promise<string | null> {
  const match = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(dataUrl);
  return match ? keep(new Uint8Array(Buffer.from(match[2]!, 'base64')), match[1]!, owner, by) : null;
}

/**
 * A private copy of a screenshot uploaded like any photo. Null when it is not
 * a photo uploaded here. Once the payment is saved, `dropPublicCopy` takes the
 * public one away - not before, or a refused payment could not be sent again.
 */
export async function keepUploadedProof(url: unknown, owner: ProofOwner, by: string): Promise<string | null> {
  if (typeof url !== 'string' || url.length > 500) return null;
  const name = await ownPhotoName(url.trim());
  if (!name) return null;
  const store = await getPhotoStore();
  const photo = await store.read(name);
  if (!photo) return null;
  const small = await compressPhotoAsync(photo.bytes, photo.contentType);
  return keep(small.bytes, small.contentType, owner, by);
}

/**
 * Take down the public copy, now that a private one is on the record. Only
 * when this person uploaded it and nothing else uses it, so naming somebody
 * else's picture cannot remove theirs. Never a reason to fail a payment.
 */
export async function dropPublicCopy(url: unknown, by: string): Promise<void> {
  try {
    const name = typeof url === 'string' ? await ownPhotoName(url.trim()) : null;
    if (!name) return;
    const store = await getPhotoStore();
    const info = await store.publicInfo(name);
    if (info?.uploadedBy === by && !info.attachedTo) await store.remove('public', name);
  } catch { /* the nightly photo sweep takes it */ }
}

/** A payment claim as a list shows it: an older one's picture by address, not inline. */
export function claimForList(order: Pick<Order, 'id' | 'paymentClaim'>): Order['paymentClaim'] | null {
  const claim = order.paymentClaim ?? null;
  return claim?.screenshot?.startsWith('data:') ? { ...claim, screenshot: `/api/proofs/${order.id}.inline` } : claim;
}
