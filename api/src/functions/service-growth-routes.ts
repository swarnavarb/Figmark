import { refundToSend } from '../../../shared/studio-refund.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { User } from '../../../shared/models.js';
import { STORE_KINDS, STORE_KIND_LABELS, rightsIn, storeOf, type StoreKind } from '../../../shared/service-stores.js';
import { claimServiceQuests } from '../../../shared/service-growth.js';
import {
  emptyQueue, mayOpenCoach, serviceCoachTips, serviceHealth,
  type BusinessRef, type ServiceQueue,
} from '../../../shared/service-coach.js';
import { isClosed, subjectPartition } from '../../../shared/disputes.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { questsOf, serviceRecord, type ServiceRecord } from '../service-record.js';
import { forgetPageStats } from './store-routes.js';
import { error, handler, json } from './http.js';

/**
 * A forwarder's or studio's quests and coach, and the list of businesses an
 * account runs - the shop and service-store side by side - with who may open
 * each one's coach.
 *
 * The rules are in shared/service-growth.ts and shared/service-coach.ts; this
 * only reads the rows and checks who is asking.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;
const isKind = (value: unknown): value is StoreKind => typeof value === 'string' && (STORE_KINDS as readonly string[]).includes(value);

/** The store asked about, and the person asking - or the refusal. */
async function storeAt(request: HttpRequest) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const kind = request.params.kind;
  const ownerId = request.params.ownerId;
  if (!isKind(kind) || !ownerId) return { refusal: error(404, 'not_found', 'No such store.') } as const;
  const repository = await getRepository();
  const owner = await repository.getUserById(ownerId);
  const store = owner ? storeOf(owner, kind) : null;
  if (!owner || !store) return { refusal: error(404, 'not_found', 'No such store.') } as const;
  const rights = rightsIn(owner, kind, user.id);
  if (rights.length === 0) return { refusal: error(403, 'forbidden', 'You do not work in this store.') } as const;
  return { refusal: null, user, repository, owner, store, kind, rights, isOwner: owner.id === user.id } as const;
}

function questBody(found: { owner: User; kind: StoreKind }, record: ServiceRecord) {
  const store = storeOf(found.owner, found.kind)!;
  return {
    name: store.companyName,
    kind: found.kind,
    handle: store.handle ?? null,
    slug: store.directorySlug,
    view: questsOf(record, found.owner, found.kind),
    level: record.level,
    honours: record.honours,
    record: record.record,
  };
}

/** GET /api/service-stores/{kind}/{ownerId}/quests - the store's quest board. Anybody on the team. */
async function quests(request: HttpRequest, _context: InvocationContext) {
  const found = await storeAt(request);
  if (found.refusal) return found.refusal;
  const record = await serviceRecord(found.repository, found.owner, found.kind);
  return json(200, questBody(found, record));
}

/** POST /api/service-stores/{kind}/{ownerId}/quests/claim - `{ id }` or `{ id: 'all' }`. Anybody on the team. */
async function claim(request: HttpRequest, _context: InvocationContext) {
  const found = await storeAt(request);
  if (found.refusal) return found.refusal;
  let input: { id?: unknown };
  try { input = (await request.json()) as typeof input; } catch { return error(400, 'invalid_body', 'Request body must be JSON.'); }
  const which = typeof input.id === 'string' && input.id ? input.id : null;
  if (!which) return error(400, 'invalid_body', 'Say which quest to collect.');

  const record = await serviceRecord(found.repository, found.owner, found.kind);
  const view = questsOf(record, found.owner, found.kind);
  const result = claimServiceQuests(view, found.store.growth, which);
  if (!result) return error(409, 'not_ready', which === 'all' ? 'Nothing is ready to collect.' : 'That quest is not finished yet, or was already collected.');

  // Read fresh before writing, so a save from the console a moment ago is kept.
  const fresh = await found.repository.getUserById(found.owner.id);
  const store = fresh ? storeOf(fresh, found.kind) : null;
  if (!fresh || !store) return error(404, 'not_found', 'No such store.');
  store.growth = { claimed: { ...(store.growth?.claimed ?? {}), ...result.state.claimed }, banked: result.state.banked };
  // Keys the claim tidied away are gone from the new state too.
  for (const key of Object.keys(store.growth.claimed)) if (!(key in result.state.claimed)) delete store.growth.claimed[key];
  fresh.updatedAt = new Date().toISOString();
  await found.repository.updateUser(fresh);
  forgetPageStats(found.kind, fresh.id);

  const after = await serviceRecord(found.repository, fresh, found.kind);
  return json(200, { ...questBody({ owner: fresh, kind: found.kind }, after), gained: result.gained });
}

/** What is waiting on the store, from its open requests, quotes and disputes. */
async function queueOf(repository: Repo, record: ServiceRecord, ownerId: string): Promise<ServiceQueue> {
  const queue = emptyQueue();
  const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
  for (const row of record.requests) {
    const open = !['delivered', 'declined', 'cancelled'].includes(row.status);
    if (row.payment && !row.payment.confirmedAt && open) queue.paymentsToConfirm += 1;
    if (refundToSend(row.refund)) queue.refundsToSend += 1;
    if (row.status === 'submitted') queue.newRequests += 1;
    if (row.kind === 'forwarder' && row.status === 'received' && !row.lotId) queue.toStart += 1;
    if (row.kind === 'artist' && row.status === 'paid' && row.work !== 'piece') queue.toStart += 1;
    const readyToShip = (row.kind === 'artist' && row.status === 'in_progress' && Boolean(row.work)) || (row.status === 'paid' && (row.billing === 'arrival' || row.work === 'piece'));
    if (!row.tracking && open && readyToShip) queue.toShip += 1;
    if (row.status === 'delivered' && row.customerId && !row.customerReview) queue.toRateBack += 1;
    if (row.status === 'delivered' && !row.review) queue.awaitingReview += 1;
    if (open && row.customerId && !row.assigneeId && row.status !== 'submitted') queue.unassigned += 1;
    if (row.review && row.review.stars <= 2 && row.review.at >= monthAgo) queue.lowRatings += 1;
  }
  queue.quotesWaiting = record.quotes.filter((quote) => quote.status === 'asked').length;
  const parcels = record.requests.filter((row) => row.status !== 'cancelled').slice(0, 200);
  const disputes = await Promise.all(parcels.map((row) => repository.listDisputesForOrder(subjectPartition('parcel', row.id)).catch(() => [])));
  // Every open dispute on one of the store's parcels involves the store, whoever on the team raised it.
  queue.disputesOpen = disputes.flat().filter((entry) => !isClosed(entry)).length;
  void ownerId;
  return queue;
}

/** Every business this account runs or works in, with whether it may open each one's coach. */
async function businessesOf(repository: Repo, userId: string): Promise<BusinessRef[]> {
  const [mine, managed, serviceOwners] = await Promise.all([
    repository.getUserById(userId),
    repository.listStoresManagedBy(userId).catch(() => [] as User[]),
    repository.listServiceStoreOwners().catch(() => [] as User[]),
  ]);
  const out: BusinessRef[] = [];
  const shops = [...(mine?.sellerProfile ? [mine] : []), ...managed.filter((owner) => owner.id !== userId && owner.sellerProfile)];
  for (const owner of shops) {
    const isOwner = owner.id === userId;
    const coachCrew = owner.sellerProfile?.coachCrew === true;
    out.push({
      kind: 'shop', ownerId: owner.id, name: owner.sellerProfile!.storefrontName || owner.displayName, isOwner, coachCrew,
      coach: mayOpenCoach({ isOwner, onCrew: !isOwner, coachCrew }), link: '/shop',
    });
  }
  const owners = new Map(serviceOwners.map((owner) => [owner.id, owner]));
  if (mine) owners.set(mine.id, mine);
  for (const owner of owners.values()) {
    for (const kind of STORE_KINDS) {
      const store = storeOf(owner, kind);
      if (!store || rightsIn(owner, kind, userId).length === 0) continue;
      const isOwner = owner.id === userId;
      out.push({
        kind, ownerId: owner.id, name: store.companyName, isOwner, coachCrew: store.coachCrew === true,
        coach: mayOpenCoach({ isOwner, onCrew: !isOwner, coachCrew: store.coachCrew }),
        link: `/services/store/${kind}/${owner.id}?tab=coach`,
      });
    }
  }
  return out;
}

/** GET /api/me/businesses - the shop and stores this account runs or works in. */
async function businesses(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  return json(200, { businesses: await businessesOf(repository, user.id) });
}

/** GET /api/service-stores/{kind}/{ownerId}/coach - the store's coach. The owner, or the crew when the owner shares it. */
async function coach(request: HttpRequest, _context: InvocationContext) {
  const found = await storeAt(request);
  if (found.refusal) return found.refusal;
  if (!mayOpenCoach({ isOwner: found.isOwner, onCrew: true, coachCrew: found.store.coachCrew })) {
    return error(403, 'coach_owner_only', `The coach for ${found.store.companyName} is the owner's. Ask them to share it with the team.`);
  }
  const record = await serviceRecord(found.repository, found.owner, found.kind);
  const [queue, all] = await Promise.all([queueOf(found.repository, record, found.owner.id), businessesOf(found.repository, found.user.id)]);
  const business = { kind: found.kind, ownerId: found.owner.id, name: found.store.companyName };
  const view = questsOf(record, found.owner, found.kind);
  return json(200, {
    business: { ...business, label: STORE_KIND_LABELS[found.kind].store },
    isOwner: found.isOwner,
    coachCrew: found.store.coachCrew === true,
    tips: serviceCoachTips(business, record.facts, queue, view),
    health: serviceHealth(record.facts, queue),
    queue,
    record: record.record,
    level: record.level,
    // The other businesses this person runs, so the coach can say which tips are for which.
    others: all.filter((entry) => !(entry.kind === found.kind && entry.ownerId === found.owner.id)),
  });
}

/** POST /api/service-stores/{kind}/{ownerId}/coach/tip - a tip's button was pressed. */
async function tipPressed(request: HttpRequest, _context: InvocationContext) {
  const found = await storeAt(request);
  if (found.refusal) return found.refusal;
  if (!mayOpenCoach({ isOwner: found.isOwner, onCrew: true, coachCrew: found.store.coachCrew })) return error(403, 'coach_owner_only', 'The coach is the owner\'s.');
  const fresh = await found.repository.getUserById(found.owner.id);
  const store = fresh ? storeOf(fresh, found.kind) : null;
  if (!fresh || !store) return error(404, 'not_found', 'No such store.');
  store.coachTips = Math.min(10_000, (store.coachTips ?? 0) + 1);
  fresh.updatedAt = new Date().toISOString();
  await found.repository.updateUser(fresh);
  return json(200, { coachTips: store.coachTips });
}

/**
 * POST /api/me/coach/crew - `{ kind: 'shop' | 'forwarder' | 'artist', on }`.
 * The owner decides whether the crew may open the business's coach.
 */
async function crewCoach(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  let input: { kind?: unknown; on?: unknown };
  try { input = (await request.json()) as typeof input; } catch { return error(400, 'invalid_body', 'Request body must be JSON.'); }
  if (typeof input.on !== 'boolean') return error(400, 'invalid_body', 'Say on or off.');
  const repository = await getRepository();
  const mine = await repository.getUserById(user.id);
  if (!mine) return error(404, 'not_found', 'No such account.');
  if (input.kind === 'shop') {
    if (!mine.sellerProfile) return error(404, 'not_found', 'You do not have a shop.');
    mine.sellerProfile.coachCrew = input.on;
  } else if (isKind(input.kind)) {
    const store = storeOf(mine, input.kind);
    if (!store) return error(404, 'not_found', 'You do not run that kind of store.');
    store.coachCrew = input.on;
  } else {
    return error(400, 'invalid_body', 'Say which business: shop, forwarder or artist.');
  }
  mine.updatedAt = new Date().toISOString();
  await repository.updateUser(mine);
  return json(200, { kind: input.kind, coachCrew: input.on });
}

export const serviceQuestsRoute = handler(quests);
export const serviceClaimRoute = handler(claim);
export const serviceCoachRoute = handler(coach);
export const serviceTipRoute = handler(tipPressed);
export const businessesRoute = handler(businesses);
export const crewCoachRoute = handler(crewCoach);

const anon = { authLevel: 'anonymous' as const };
app.http('svc-quests', { ...anon, methods: ['GET'], route: 'service-stores/{kind}/{ownerId}/quests', handler: serviceQuestsRoute });
app.http('svc-quests-claim', { ...anon, methods: ['POST'], route: 'service-stores/{kind}/{ownerId}/quests/claim', handler: serviceClaimRoute });
app.http('svc-coach', { ...anon, methods: ['GET'], route: 'service-stores/{kind}/{ownerId}/coach', handler: serviceCoachRoute });
app.http('svc-coach-tip', { ...anon, methods: ['POST'], route: 'service-stores/{kind}/{ownerId}/coach/tip', handler: serviceTipRoute });
app.http('me-businesses', { ...anon, methods: ['GET'], route: 'me/businesses', handler: businessesRoute });
app.http('me-coach-crew', { ...anon, methods: ['POST'], route: 'me/coach/crew', handler: crewCoachRoute });
