import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { subjectPartition } from '../../../shared/disputes.js';
import { sideOf } from '../../../shared/orders.js';
import type { ServiceRequest } from '../../../shared/service-work.js';
import { rightsIn } from '../../../shared/service-stores.js';
import { can } from '../../../shared/stores.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { getPhotoStore } from '../storage/index.js';
import { proofOwnerOf, type ProofOwner } from '../storage/proofs.js';
import { handler } from './http.js';

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** Whether this person is on either side of what the screenshot proves, or settling a dispute about it. */
async function maySee(owner: ProofOwner, userId: string, repository: Repo): Promise<boolean> {
  const judging = async (subject: string) =>
    (await repository.listDisputesForOrder(subject)).some((dispute) => dispute.managerIds?.includes(userId));
  if (owner.startsWith('order:')) {
    const order = await repository.getOrder(owner.slice('order:'.length));
    if (!order) return false;
    if (sideOf(order, userId)) return true;
    const seller = await repository.getUserById(order.sellerId);
    return Boolean(seller && can(seller, userId, 'admin')) || judging(order.id);
  }
  if (owner.startsWith('job:')) {
    const order = await repository.getOrder(owner.slice('job:'.length));
    if (!order?.artistJob) return false;
    if (order.buyerId === userId) return true;
    const artist = await repository.getUserById(order.artistJob.artistId);
    return Boolean(artist && rightsIn(artist, 'artist', userId).includes('work')) || judging(order.id);
  }
  const [storeId = '', id = ''] = owner.slice('request:'.length).split('|');
  const doc = await repository.getServiceWork<ServiceRequest>(storeId, id);
  if (!doc || doc.type !== 'request') return false;
  if (doc.customerId === userId) return true;
  const store = await repository.getUserById(doc.ownerId);
  return Boolean(store && rightsIn(store, doc.kind, userId).includes('work')) || judging(subjectPartition('parcel', doc.id));
}

const picture = (type: string, body: Buffer) => ({
  status: 200,
  headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
  body,
});

/**
 * GET /api/proofs/{name} - a payment screenshot, for the two sides of that
 * payment, whoever is judging a dispute about it, and Figmark's own staff.
 * Everybody else gets the 404 a name that does not exist gets.
 */
async function proof(request: HttpRequest, _context: InvocationContext) {
  const user = await (await getAuthService()).requireAuth(request);
  const missing = { status: 404, body: 'Not found' };
  const name = request.params.name ?? '';
  // Older orders hold the picture itself; their lists point here instead of carrying it (see claimForList).
  const older = /^(\w+)\.inline$/.exec(name)?.[1];
  if (older) {
    const repository = await getRepository();
    if (!user.capabilities.isAdmin && !(await maySee(`order:${older}`, user.id, repository))) return missing;
    const held = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/s.exec((await repository.getOrder(older))?.paymentClaim?.screenshot ?? '');
    return held ? picture(held[1]!, Buffer.from(held[2]!, 'base64')) : missing;
  }
  if (!/^[\w-]+\.(?:jpg|png|webp|gif)$/.test(name)) return missing;
  const store = await getPhotoStore();
  const owner = proofOwnerOf((await store.privateInfo(name))?.threadKey ?? null);
  if (!owner) return missing;
  if (!user.capabilities.isAdmin && !(await maySee(owner, user.id, await getRepository()))) return missing;
  const found = await store.readPrivate(name);
  if (!found) return missing;
  return picture(found.contentType, Buffer.from(found.bytes));
}

export const proofRoute = handler(proof);
app.http('proof', { authLevel: 'anonymous', methods: ['GET'], route: 'proofs/{name}', handler: proofRoute });
