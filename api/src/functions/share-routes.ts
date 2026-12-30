import { clip } from '../../../shared/clip.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { ShareEvent, User } from '../../../shared/models.js';
import { accessFor } from '../../../shared/stores.js';
import { claimAllGrowth, claimGrowth, emptyGrowth, growthView, tidyGrowth } from '../../../shared/store-growth.js';
import { buyerTag, storeLevel, storeTag } from '../../../shared/storefront.js';
import { shopQuestFacts } from '../store-facts.js';
import { driveTag, parseDriveTag, referralPhase } from '../../../shared/referral.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import {
  INVITE_COOKIE, inviteCodeFor, inviteCookie, invitedSellerCount, isShareKind, isShareVia, logSend, readCookie,
  recordOpen, resolveInvite,
} from '../share.js';
import { error, handler, json } from './http.js';

/**
 * Sharing outside the app: logging a send, invites, and a shop's growth
 * quests with the bump points they pay. The link previews WhatsApp and the
 * rest show live in `og-routes.ts`; the counting rules in `../share.ts`.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

async function signedIn(request: HttpRequest) {
  const auth = await getAuthService();
  const principal = await auth.requireAuth(request);
  const repository = await getRepository();
  const user = await repository.getUserById(principal.id);
  return { repository, user };
}

/* ── Sends ──────────────────────────────────────────────────────────────── */

/**
 * POST /api/share/log - the person sent something out of the app.
 *
 * `{ kind, via, target?, storeId? }`. With a `storeId` the person helps run,
 * the shop's growth quests count it too.
 */
async function logShare(request: HttpRequest, _context: InvocationContext) {
  const { repository, user } = await signedIn(request);
  if (!user) return error(404, 'not_found', 'This account no longer exists.');
  let body: { kind?: unknown; via?: unknown; target?: unknown; storeId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (!isShareKind(body.kind) || !isShareVia(body.via)) return error(400, 'invalid_share', 'Say what was shared and how.');
  const event: ShareEvent = {
    at: new Date().toISOString(),
    kind: body.kind,
    via: body.via,
    target: typeof body.target === 'string' ? clip(body.target, 80) : null,
  };
  await logSend(repository, user, event);

  if (typeof body.storeId === 'string' && body.storeId) {
    const owner = body.storeId === user.id ? user : await repository.getUserById(body.storeId);
    if (owner?.sellerProfile && accessFor(owner, user.id)) {
      const growth = owner.sellerProfile.growth ?? emptyGrowth();
      owner.sellerProfile.growth = tidyGrowth({ ...growth, shares: [...(growth.shares ?? []), { at: event.at, kind: event.kind, by: user.id }] });
      await repository.updateUser(owner);
    }
  }
  return json(200, { ok: true });
}

/* ── Invites ────────────────────────────────────────────────────────────── */

/** GET /api/invite/me - your invite links and who came through them. */
async function myInvite(request: HttpRequest, _context: InvocationContext) {
  const { repository, user } = await signedIn(request);
  if (!user) return error(404, 'not_found', 'This account no longer exists.');
  const code = await inviteCodeFor(repository, user);
  const recent = (user.invitees ?? []).slice(-8).reverse();
  const people = await repository.listUsersByIds(recent.map((entry) => entry.userId));
  const byId = new Map(people.map((person) => [person.id, person]));
  return json(200, {
    code,
    path: `/i/${code}`,
    sellerPath: `/i/${code}?as=seller`,
    joined: (user.invitees ?? []).length,
    sellers: await invitedSellerCount(repository, user),
    opens: (user.shareOpens ?? []).length,
    recent: recent.flatMap((entry) => {
      const person = byId.get(entry.userId);
      return person ? [{
        name: person.sellerProfile?.storefrontName ?? person.displayName,
        handle: person.sellerProfile?.username ?? person.username ?? null,
        seller: Boolean(person.sellerProfile),
        at: entry.at,
      }] : [];
    }),
  });
}

/**
 * GET /api/i/{code} - somebody opened an invite, or a page shared with one.
 *
 * Says whose invite it is, counts the open for them, and keeps the invite in
 * a cookie until sign-up. `?t=item|shop|profile&id=` names the page the link
 * led to when it was a shared page rather than the invite itself.
 */
async function openInvite(request: HttpRequest, _context: InvocationContext) {
  const repository = await getRepository();
  const inviter = await resolveInvite(repository, request.params.code ?? '');
  if (!inviter) return error(404, 'not_found', 'That invite does not lead anywhere.');
  const viewer = await (await getAuthService()).getCurrentUser(request);
  const asSeller = request.query.get('as') === 'seller';
  const target = await openTarget(repository, request, inviter);
  const counted = await recordOpen(repository, request, inviter.id, target, viewer?.id ?? null);
  // Signed-out visitors carry the invite to sign-up. Keep an earlier invite
  // rather than letting every shared page overwrite whose friend this is.
  // A Spread the word link is a campaign somebody is running right now, so
  // it does take over an earlier invite: the newest drive link wins.
  const drivePost = await openDrive(repository, request.query.get('d'));
  const drive = viewer || !drivePost ? null : driveTag(drivePost.channelId, drivePost.id);
  const keep = viewer || (readCookie(request, INVITE_COOKIE) && !drive);
  // One cookie per response (see `json`), and the invite is the one that
  // matters. The visitor cookie normally came earlier, from /api/auth/me.
  const cookies = keep ? counted : [inviteCookie(request.params.code ?? '', asSeller, drive)];
  return json(200, {
    inviter: {
      name: inviter.displayName,
      handle: inviter.username ?? null,
      shop: inviter.sellerProfile ? { name: inviter.sellerProfile.storefrontName, handle: inviter.sellerProfile.username ?? null } : null,
      levelTag: inviter.sellerProfile ? storeTag(inviter.sellerProfile.levelCache) : buyerTag(inviter.quest?.levelCache),
    },
    asSeller,
    self: viewer?.id === inviter.id,
    // What a friend arriving on a Spread the word link is joining, for the welcome they see.
    drive: drivePost?.referral ? {
      storeName: drivePost.referral.storeName,
      welcomeMinor: drivePost.referral.welcomeMinor ?? 0,
      endsAt: drivePost.referral.endsAt,
      link: `/social/p/${encodeURIComponent(drivePost.channelId)}/${encodeURIComponent(drivePost.id)}`,
    } : null,
  }, cookies);
}

/** The drive a link's tag names, when it is still to run or running. */
async function openDrive(repository: Repo, raw: string | null) {
  const tag = parseDriveTag(raw);
  if (!tag) return null;
  const post = await repository.getPost(tag.channelId, tag.postId);
  return post?.referral && referralPhase(post.referral) !== 'ended' ? post : null;
}

/** What an invite-carrying link pointed at, and the shop it leads into. */
async function openTarget(repository: Repo, request: HttpRequest, inviter: User) {
  const kind = request.query.get('t');
  const id = (request.query.get('id') ?? '').slice(0, 80);
  if (kind === 'item' && id) {
    const listing = await repository.getListing(id);
    if (listing) return { kind: 'item' as const, target: listing.id, storeOwnerId: listing.sellerId };
  }
  if ((kind === 'shop' || kind === 'profile') && id) {
    const found = await repository.getByHandle(id);
    if (found && !found.service) return { kind: found.isStore ? 'shop' as const : 'profile' as const, target: id.toLowerCase(), storeOwnerId: found.isStore ? found.user.id : null };
  }
  return { kind: 'invite' as const, target: inviter.inviteCode ?? '', storeOwnerId: null };
}

/* ── A shop's growth quests ─────────────────────────────────────────────── */

/** The shop, when the signed-in person helps run it. */
async function shopFor(request: HttpRequest, ownerId: string | undefined) {
  const { repository, user } = await signedIn(request);
  if (!user) return { ok: false, refusal: error(404, 'not_found', 'This account no longer exists.') } as const;
  const owner = ownerId === user.id ? user : ownerId ? await repository.getUserById(ownerId) : null;
  const access = owner?.sellerProfile ? accessFor(owner, user.id) : null;
  if (!owner?.sellerProfile || !access) return { ok: false, refusal: error(403, 'forbidden', 'You do not help run this shop.') } as const;
  return { ok: true, repository, user, owner, access } as const;
}

/** What the shop's page header and level need, from the record just counted. */
function shopSummary(owner: User, totals: Parameters<typeof storeLevel>[0]) {
  const shop = owner.sellerProfile!;
  const level = storeLevel(totals, shop.growth);
  return {
    level,
    handle: shop.username ?? null,
    name: shop.storefrontName,
    photoUrl: shop.photoUrl ?? null,
    levelTag: storeTag(level.level),
    followers: shop.followerCount ?? 0,
  };
}

/** GET /api/growth/{ownerId} - the shop's quests, its level and its bump points. */
async function growth(request: HttpRequest, _context: InvocationContext) {
  const found = await shopFor(request, request.params.ownerId);
  if (!found.ok) return found.refusal;
  const { repository, owner } = found;
  const { facts, totals } = await shopQuestFacts(repository, owner);
  return json(200, { view: growthView(facts, owner.sellerProfile!.growth), ...shopSummary(owner, totals) });
}

/**
 * POST /api/growth/{ownerId}/claim - `{ taskId }` collects one finished quest,
 * `{ all: true }` every one that is ready.
 */
async function claim(request: HttpRequest, _context: InvocationContext) {
  const found = await shopFor(request, request.params.ownerId);
  if (!found.ok) return found.refusal;
  const { repository, owner } = found;
  let body: { taskId?: unknown; all?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (body.all !== true && typeof body.taskId !== 'string') return error(400, 'invalid_task', 'Say which quest.');
  const { facts, totals } = await shopQuestFacts(repository, owner);
  const shop = owner.sellerProfile!;
  let gained: { bumps: number; xp: number; quests: number };
  if (body.all === true) {
    const result = claimAllGrowth(facts, shop.growth);
    if (result.tasks.length === 0) return error(409, 'not_claimable', 'Nothing is ready to collect.');
    shop.growth = tidyGrowth(result.state);
    gained = {
      bumps: result.tasks.reduce((sum, task) => sum + task.bumps, 0),
      xp: result.tasks.reduce((sum, task) => sum + task.xp, 0),
      quests: result.tasks.length,
    };
  } else {
    const result = claimGrowth(facts, shop.growth, body.taskId as string);
    if ('refusal' in result) return error(409, 'not_claimable', result.refusal);
    shop.growth = tidyGrowth(result.state);
    gained = { bumps: result.task.bumps, xp: result.task.xp, quests: 1 };
  }
  const summary = shopSummary(owner, totals);
  // Kept on the account so every name elsewhere wears the new level at once.
  shop.levelCache = summary.level.level;
  await repository.updateUser(owner);
  return json(200, { view: growthView(facts, shop.growth), ...summary, gained });
}

export const logShareRoute = handler(logShare);
export const myInviteRoute = handler(myInvite);
export const openInviteRoute = handler(openInvite);
export const growthRoute = handler(growth);
export const growthClaimRoute = handler(claim);

const anon = { authLevel: 'anonymous' } as const;
app.http('share-log', { ...anon, methods: ['POST'], route: 'share/log', handler: logShareRoute });
app.http('invite-me', { ...anon, methods: ['GET'], route: 'invite/me', handler: myInviteRoute });
app.http('invite-open', { ...anon, methods: ['GET'], route: 'i/{code}', handler: openInviteRoute });
app.http('growth', { ...anon, methods: ['GET'], route: 'growth/{ownerId}', handler: growthRoute });
app.http('growth-claim', { ...anon, methods: ['POST'], route: 'growth/{ownerId}/claim', handler: growthClaimRoute });
