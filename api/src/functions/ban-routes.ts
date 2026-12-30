import { GONE } from '../../../shared/parties.js';
import { clip } from '../../../shared/clip.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { BAN_SCOPES, SHOP_BANS_MAX, type BanScope, type ShopBan } from '../../../shared/shop-bans.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { error, handler, json } from './http.js';

/**
 * A shop keeping people out: of buying, of messaging, of commenting, or of
 * all three. Kept on the shop owner's account; see shared/shop-bans.ts.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

/** What the shop's list shows for one person. */
async function rowsFor(repository: Repo, bans: readonly ShopBan[]) {
  const people = new Map((await repository.listUsersByIds(bans.map((ban) => ban.userId))).map((person) => [person.id, person]));
  return bans.map((ban) => {
    const person = people.get(ban.userId);
    return {
      userId: ban.userId,
      name: person?.displayName ?? GONE,
      handle: person?.username ?? null,
      scopes: ban.scopes,
      reason: ban.reason ?? null,
      at: ban.at,
    };
  });
}

/** GET /api/me/shop-bans - everybody the shop keeps out, and of what. */
async function listBans(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  const me = await repository.getUserById(user.id);
  if (!me) return error(404, 'not_found', 'No such account.');
  return json(200, { bans: await rowsFor(repository, me.shopBans ?? []) });
}

/**
 * POST /api/me/shop-bans - `{ userId | handle, scopes, reason? }`. Sets what
 * this person is kept out of: every scope is a full ban, some is a partial
 * one, none lifts it.
 */
async function setBan(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const repository = await getRepository();
  let body: { userId?: unknown; handle?: unknown; scopes?: unknown; reason?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (!Array.isArray(body.scopes) || body.scopes.some((scope) => !BAN_SCOPES.includes(scope as BanScope))) {
    return error(400, 'invalid_scopes', `Pick from: ${BAN_SCOPES.join(', ')}.`);
  }
  const scopes = BAN_SCOPES.filter((scope) => (body.scopes as unknown[]).includes(scope));
  let targetId = typeof body.userId === 'string' ? body.userId : null;
  if (!targetId && typeof body.handle === 'string' && body.handle.trim()) {
    targetId = (await repository.getByHandle(body.handle.trim().replace(/^@/, '')))?.user.id ?? null;
  }
  const target = targetId ? await repository.getUserById(targetId) : null;
  if (!target) return error(404, 'not_found', 'No such person.');
  if (target.id === user.id) return error(400, 'invalid_target', 'You cannot restrict yourself.');
  const me = await repository.getUserById(user.id);
  if (!me) return error(404, 'not_found', 'No such account.');
  if (!me.sellerProfile) return error(409, 'no_shop', 'Only a shop can restrict buyers.');
  const reason = typeof body.reason === 'string' ? clip(body.reason.trim(), 200) || null : null;

  const others = (me.shopBans ?? []).filter((ban) => ban.userId !== target.id);
  if (scopes.length > 0 && others.length >= SHOP_BANS_MAX) {
    return error(409, 'too_many', `A shop can restrict at most ${SHOP_BANS_MAX} people. Lift some first.`);
  }
  const now = new Date().toISOString();
  const was = (me.shopBans ?? []).find((ban) => ban.userId === target.id);
  const shopBans = scopes.length === 0 ? others
    : [...others, { userId: target.id, scopes, reason: reason ?? was?.reason ?? null, at: was?.at ?? now }];
  await repository.updateUser({ ...me, shopBans, updatedAt: now });

  // Their place in any waiting line at this shop is skipped when the item comes back: see tellLine.
  return json(200, { userId: target.id, scopes });
}

async function bans(request: HttpRequest, context: InvocationContext) {
  return request.method === 'GET' ? listBans(request, context) : setBan(request, context);
}

export const listShopBansRoute = handler(listBans);
export const setShopBanRoute = handler(setBan);
export const shopBansRoute = handler(bans);

app.http('shop-bans', { authLevel: 'anonymous', methods: ['GET', 'POST'], route: 'me/shop-bans', handler: shopBansRoute });
