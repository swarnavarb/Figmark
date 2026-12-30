import { clip } from '../../../shared/clip.js';
import { fullNameOf } from '../../../shared/names.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import type { ManagerRights, TradeRight, User } from '../../../shared/models.js';
import { deriveCapabilities } from '../../../shared/capabilities.js';
import { sellerTierOf, verifiedChecks } from '../../../shared/verification.js';
import { emailUsage } from '../verification/email-providers.js';
import {
  NEEDS_WORDS, SANCTION_LABELS, currentRound, decisionOverdue, isClosed, releaseOverdue, repeatedTargets, roundsOf, standingDecision,
} from '../../../shared/disputes.js';
import { isCancelledLike, isPlaced, reviewRevealed } from '../../../shared/orders.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import {
  applySanction, bringReleaseUpToDate, bringUpToDate, commit, excludedFrom, isManager, loadActions, loadLedger, mutateActions, pickManager,
  pickManagerFor, reassignRelease, reassignRound, sideName, worksWithParty,
} from '../community.js';
import { notify } from './notify.js';
import { setSuspended } from '../suspension.js';
import { forgetIndex } from '../shop-identity.js';
import { habitRows } from '../habits.js';
import { behaviourFor, decideBehaviour, loadReviewIndex } from '../behaviour-watch.js';
import { BEHAVIOUR_DECISIONS, needsReview, type BehaviourDecision } from '../../../shared/behaviour.js';
import { error, handler, json } from './http.js';
import { lotKeptBy, removeLot } from './fulfilment-routes.js';
import { takeDownReview } from '../review-standing.js';
import { getPhotoStore } from '../storage/index.js';
import { releaseListingPhotos, releasePostPhotos } from '../storage/release.js';
import { deleteUnused, graceFrom, scanUnused } from '../storage/unused.js';
import { audited, loadAudit } from '../audit.js';
import { deletionBlockers, eraseAccount } from '../account-deletion.js';

/**
 * Operating the marketplace.
 *
 * Everything here is destructive or financial: deleting accounts, deleting what
 * people made, appointing the community managers who decide disputes, and
 * approving what their decisions ask for. So three rules run through the whole module.
 *
 * Only a configured operator gets in. `isAdmin` is read from ADMIN_EMAILS at
 * request time rather than from a row, so the right cannot be acquired by
 * signing up, by a bug in a write path, or by restoring a database from
 * somewhere else.
 *
 * Nothing is deleted while money is in play. An account with a held payment or
 * an open dispute is refused with the reason, because deleting one end of a
 * live transaction leaves the other end holding nothing and no way to say so.
 *
 * Suspending is the reversible answer and deletion is not, so both exist. Most
 * of what an operator wants is the first one.
 */


/** Everyone who runs the marketplace passes through here, and nobody else. */
async function operator(request: HttpRequest) {
  const auth = await getAuthService();
  return auth.requireCapability(request, ['admin']);
}

/** A one-line summary of an account, as the operator list reads it. */
function row(user: User) {
  const capabilities = deriveCapabilities(user);
  return {
    id: user.id,
    displayName: fullNameOf(user),
    username: user.username ?? null,
    email: user.email,
    phone: user.phone,
    suspended: user.suspended,
    createdAt: user.createdAt,
    store: user.sellerProfile
      ? {
          name: user.sellerProfile.storefrontName,
          username: user.sellerProfile.username ?? null,
          tier: sellerTierOf(user),
          followerCount: user.sellerProfile.followerCount,
          managers: user.sellerProfile.managers?.length ?? 0,
        }
      : null,
    managerRights: user.managerRights ?? null,
    // Warning signs standing at their last check: see behaviour.ts.
    warnings: user.behaviour?.warnings ?? [],
    // A warning no operator has decided on yet, and the last decision.
    needsReview: needsReview(user.behaviour),
    behaviourReview: user.behaviour?.review ?? null,
    // Their own case, when they asked the team to look again.
    behaviourAppeal: user.behaviour?.appeal ?? null,
    buyerTrust: user.buyerTrust,
    sellerTrust: user.sellerTrust,
    // Whether they can be signed into at all. A catalog fixture is not an
    // account somebody lost access to, and the list should not read as if it is.
    signInAccount: user.passwordHash !== null || Boolean(user.googleSub),
    // What they have proved, what that lets them do, and any operator say over it.
    verified: verifiedChecks(user),
    aadhaar: user.verification.proofs?.aadhaar
      ? { name: user.verification.proofs.aadhaar.name, last4: user.verification.proofs.aadhaar.last4, at: user.verification.proofs.aadhaar.at }
      : null,
    canBuy: capabilities.canBuy,
    canSell: capabilities.canSell,
    tradeOverride: user.tradeOverride ?? null,
    // Asked for a manual review of their verification, and still waiting.
    reviewRequest: user.reviewRequest ?? null,
    // A business registration they sent, and where it stands: the green tick.
    business: user.verification.business
      ? { ...user.verification.business, status: user.verification.businessRegistration }
      : null,
  };
}

/**
 * GET /api/ops/reviews - people who cannot finish verifying and asked an
 * operator to look, oldest first. Deciding is the rights panel: saving it on
 * the account answers the request.
 */
async function reviews(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const waiting = await (await getRepository()).listReviewRequests();
  return json(200, { users: waiting.map(row) });
}

/** GET /api/ops/business-requests - registrations waiting to be checked, oldest first. */
async function businessRequests(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const waiting = await (await getRepository()).listBusinessRequests();
  return json(200, { users: waiting.map(row) });
}

/**
 * POST /api/ops/users/{id}/business - { approve, note, askedAt }: whether the
 * registration they sent checks out. Approving gives the shop its green tick;
 * turning it down needs a note, which they are sent, and also takes back a
 * tick given before. `askedAt` names the details that were read, so a change
 * made meanwhile is never approved unseen.
 */
async function decideBusiness(request: HttpRequest, _context: InvocationContext) {
  const admin = await operator(request);
  const repository = await getRepository();
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');
  let body: { approve?: unknown; note?: unknown; askedAt?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (typeof body.approve !== 'boolean') return error(400, 'invalid_decision', 'Approve it or turn it down.');
  const note = typeof body.note === 'string' ? clip(body.note.trim(), 300) : '';
  if (!body.approve && !note) return error(400, 'note_required', 'Say why: it is sent to them.');

  const user = await repository.getUserById(id);
  if (!user) return error(404, 'not_found', 'No such account.');
  const { business, businessRegistration } = user.verification;
  if (!business || (businessRegistration !== 'pending' && (body.approve || businessRegistration !== 'verified'))) {
    return error(409, 'nothing_waiting', 'There is no business registration waiting on this account.');
  }
  if (body.askedAt !== business.askedAt) {
    return error(409, 'details_changed', 'They changed the details since you opened this. Read them again first.');
  }

  const at = new Date().toISOString();
  user.verification = {
    ...user.verification,
    businessRegistration: body.approve ? 'verified' : 'rejected',
    business: { ...business, decidedAt: at, decidedBy: admin.id, note: body.approve ? null : note },
  };
  user.updatedAt = at;
  const saved = await repository.updateUser(user);
  forgetIndex();
  await notify(repository, [user.id], {
    kind: 'verification_review',
    title: body.approve ? 'Your business is verified' : 'Your business registration was not approved',
    body: body.approve ? 'Your shop now shows a green tick.' : `${note} You can correct the details and send them again.`,
    link: '/verify',
  });
  return json(200, { user: row(saved) });
}

/**
 * GET /api/ops/behaviour-reviews - people over a warning-sign limit that no
 * operator has decided on yet, longest waiting first.
 */
async function behaviourReviews(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const index = await loadReviewIndex(repository);
  const ids = Object.entries(index).sort(([, a], [, b]) => a.at.localeCompare(b.at)).map(([id]) => id);
  const users = (await Promise.all(ids.map((id) => repository.getUserById(id))))
    .filter((user): user is NonNullable<typeof user> => Boolean(user) && needsReview(user!.behaviour));
  return json(200, { users: users.map((user) => ({ ...row(user), waitingSince: index[user.id]?.at ?? null })) });
}

/**
 * POST /api/ops/users/{id}/behaviour-review - { decision, note }: what follows
 * someone's warning signs. No action, a final warning, or a pause on buying,
 * selling or both. Anything but no action needs a note: the person is sent it.
 */
async function behaviourReview(request: HttpRequest, _context: InvocationContext) {
  const admin = await operator(request);
  const repository = await getRepository();
  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');
  let body: { decision?: unknown; note?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const decision = body.decision as BehaviourDecision;
  if (!BEHAVIOUR_DECISIONS.includes(decision)) return error(400, 'invalid_decision', 'Choose what happens next.');
  const note = typeof body.note === 'string' ? clip(body.note.trim(), 500) : '';
  if (decision !== 'none' && !note) return error(400, 'note_required', 'Write the note: it is sent to them.');
  const saved = await decideBehaviour(repository, id, admin, decision, note);
  if (!saved) return error(404, 'not_found', 'No such account.');
  return json(200, { user: row(saved) });
}

/** GET /api/ops/email-usage - how much of each free email tier today has used. */
async function emailUsageToday(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  return json(200, { providers: await emailUsage(await getRepository()) });
}

const TRADE_RIGHTS: readonly TradeRight[] = ['auto', 'grant', 'block'];

/**
 * POST /api/ops/users/{id}/rights - { buy, sell, reason }: who may trade.
 *
 * `grant` opens buying or selling to an account that has not finished
 * verifying (somebody with no WhatsApp, an Aadhaar without a linked mobile);
 * `block` closes it to one that has; `auto` hands it back to verification.
 * Anything but auto needs a reason, and every change records who and when.
 */
async function rights(request: HttpRequest, _context: InvocationContext) {
  const admin = await operator(request);
  const repository = await getRepository();

  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');

  let body: { buy?: unknown; sell?: unknown; reason?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const buy = body.buy as TradeRight;
  const sell = body.sell as TradeRight;
  if (!TRADE_RIGHTS.includes(buy) || !TRADE_RIGHTS.includes(sell)) {
    return error(400, 'invalid_rights', 'Buy and sell are each auto, grant or block.');
  }
  const reason = typeof body.reason === 'string' ? clip(body.reason.trim(), 300) : '';
  if ((buy !== 'auto' || sell !== 'auto') && !reason) {
    return error(400, 'reason_required', 'Say why: it is kept with the decision.');
  }

  const user = await repository.getUserById(id);
  if (!user) return error(404, 'not_found', 'No such account.');

  user.tradeOverride = buy === 'auto' && sell === 'auto'
    ? null
    : { buy, sell, reason, by: admin.id, at: new Date().toISOString() };
  // A saved decision is the answer to a manual-review request, whichever way it went.
  const answering = Boolean(user.reviewRequest);
  user.reviewRequest = null;
  user.updatedAt = new Date().toISOString();
  const saved = await repository.updateUser(user);
  if (answering) {
    const opened = [buy === 'grant' && 'buy', sell === 'grant' && 'sell'].filter(Boolean).join(' and ');
    await notify(repository, [user.id], {
      kind: 'verification_review',
      title: opened ? `You can ${opened} on Figmark now` : 'Your manual review was not approved',
      // The reason is only passed on when it is a refusal: a grant's reason is
      // the operator's note of how they checked, not something said to the person.
      body: opened
        ? 'An operator reviewed your account and approved it. Your verification ticks stay as they are until you finish the checks.'
        : `An operator looked at your request.${reason ? ` ${reason}` : ''} You can finish the checks, or ask again with more detail.`,
      link: '/verify',
    });
  }
  return json(200, { user: row(saved) });
}

/**
 * GET /api/ops/users - everyone, with the store they run, a page at a time.
 *
 * `?q=` filters in the store, `?limit=` (at most 500) sizes the page and
 * `?cursor=` continues from the `next` of the page before.
 */
async function users(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();

  const limit = Math.min(500, Math.max(1, Math.round(Number(request.query.get('limit')) || 200)));
  const page = await repository.pageUsers({
    search: request.query.get('q') ?? '',
    limit,
    cursor: request.query.get('cursor'),
  });
  return json(200, { users: page.users.map(row), total: page.total, next: page.next });
}

/**
 * GET /api/ops/users/{id} - everything one account has made.
 *
 * One call rather than six, because the operator opening this is deciding
 * whether to delete somebody and needs to see the whole of what would go.
 */
async function userDetail(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();

  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');
  const user = await repository.getUserById(id);
  if (!user) return error(404, 'not_found', 'No such account.');

  const [listings, lots, posts, purchases, sales, reviewsAbout] = await Promise.all([
    repository.listListings({ sellerId: id, includeHidden: true }),
    repository.listLots({ sellerId: id }),
    repository.listPostsByAuthor(id),
    repository.listOrdersForBuyer(id),
    repository.listOrdersForSeller(id),
    repository.listReviewsAbout(id),
  ]);

  return json(200, {
    user: row(user),
    listings: listings.map((listing) => ({
      id: listing.id, title: listing.title, status: listing.status,
      priceMinor: listing.priceMinor, currency: listing.currency,
      lotId: listing.lotId, createdAt: listing.createdAt,
    })),
    lots: lots.map((lot) => ({ id: lot.id, name: lot.name, stage: lot.stage, status: lot.status })),
    posts: posts.map((post) => ({
      id: post.id, channelId: post.channelId, kind: post.kind,
      body: clip(post.body, 200), createdAt: post.createdAt,
    })),
    orders: { purchases: purchases.length, sales: sales.length },
    reviews: reviewsAbout.map((review) => ({
      id: review.id, subjectId: review.subjectId, rating: review.rating,
      body: clip(review.body, 200), revealed: reviewRevealed(review), createdAt: review.createdAt,
    })),
    // What stands between this account and deletion, if anything.
    blockers: await everythingOpen(id, repository),
    // Warning signs counted now, against the operators' limits.
    behaviour: [...(await behaviourFor(repository, id)).rows, ...await habitRows(repository, id)],
  });
}

/**
 * POST /api/ops/users/{id}/suspend - stop an account without erasing it.
 *
 * The answer to almost everything deletion is reached for. It is reversible,
 * it keeps the history a dispute might need, and it does not take a
 * counterparty's records down with it. Their shop, its items and their posts
 * go out of sight until it is lifted.
 */
async function suspend(request: HttpRequest, _context: InvocationContext) {
  const admin = await operator(request);
  const repository = await getRepository();

  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');

  let body: { suspended?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const user = await repository.getUserById(id);
  if (!user) return error(404, 'not_found', 'No such account.');
  if (user.id === admin.id) return error(400, 'invalid_target', 'You cannot suspend yourself.');

  // The shop goes with its owner: nobody may order from somebody who cannot answer.
  const saved = await setSuspended(repository, id, body.suspended !== false, admin.id);
  if (!saved) return error(404, 'not_found', 'No such account.');
  // The shop search answers from memory: read afresh, so the change shows at once.
  forgetIndex();
  return json(200, { user: row(saved) });
}

/** An operator may not give up what somebody is owed on their behalf: that is the owner's own choice, from their profile. */
async function everythingOpen(id: string, repository: Awaited<ReturnType<typeof getRepository>>): Promise<string[]> {
  const { blockers, givesUp } = await deletionBlockers(id, repository);
  return [...blockers, ...givesUp];
}

/** POST /api/ops/users/{id}/delete - permanently, and only when nothing is owed. */
async function deleteAccount(request: HttpRequest, _context: InvocationContext) {
  const admin = await operator(request);
  const repository = await getRepository();

  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');

  const user = await repository.getUserById(id);
  if (!user) return error(404, 'not_found', 'No such account.');
  if (user.id === admin.id) return error(400, 'invalid_target', 'You cannot delete yourself.');

  const blockers = await everythingOpen(id, repository);
  if (blockers.length > 0) return error(409, 'has_live_money', blockers.join(' '));

  return json(200, { deleted: await eraseAccount(id, repository) });
}

/** POST /api/ops/resources/delete - remove one thing somebody made. */
async function deleteResource(request: HttpRequest, _context: InvocationContext) {
  const who = await operator(request);
  const repository = await getRepository();

  let body: { kind?: string; id?: string; ownerId?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const { kind, id, ownerId } = body;
  if (!id || !ownerId) return error(400, 'invalid_request', 'Name what to delete and whose it is.');

  switch (kind) {
    case 'listing': {
      // Something somebody bought stays: their order, tracking and collection
      // card all point at it. It can be expired instead, which takes it out of
      // the catalogue without taking it out of anybody's history.
      // The listing's own seller is the partition it lives in, so use that
      // rather than trusting the caller's ownerId: a mismatch would make the
      // delete a silent no-op.
      const listing = await repository.getListing(id);
      if (!listing) return error(404, 'not_found', 'That item no longer exists.');
      const live = (await repository.listOrdersForListing(id))
        .filter((order) => isPlaced(order) && !isCancelledLike(order.status));
      if (live.length > 0) {
        const found = new Map((await repository.listUsersByIds([...new Set(live.map((order) => order.buyerId))]))
          .map((buyer) => [buyer.id, buyer.displayName]));
        const buyers = new Set(live.map((order) => found.get(order.buyerId) ?? order.buyerId));
        return error(
          409,
          'listing_purchased',
          `Heads up: "${listing.title}" has been bought (${live.length} order${live.length === 1 ? '' : 's'}, buyer${buyers.size === 1 ? '' : 's'}: ${[...buyers].join(', ')}). `
          + 'It was not deleted, because the buyer\'s order and tracking point at it. Expire it instead, or settle the order first.',
        );
      }
      await repository.deleteListing(listing.sellerId, id);
      if (await repository.getListing(id)) {
        return error(500, 'delete_failed', 'The item could not be deleted. Try again.');
      }
      const photosRemoved = await releaseListingPhotos([listing], repository);
      return json(200, { deleted: { kind, id }, photosRemoved });
    }
    case 'lot': {
      // The same rule the shop has: a lot with somebody's parcel in it stays.
      const lot = await repository.getLot(ownerId, id);
      if (!lot) return error(404, 'not_found', 'That lot no longer exists.');
      const kept = await lotKeptBy(repository, lot);
      if (kept) return kept;
      await removeLot(repository, lot, who.id);
      break;
    }
    case 'post': {
      const gone = await repository.getPost(ownerId, id);
      await repository.deletePost(ownerId, id);
      if (gone) await releasePostPhotos([gone], repository);
      break;
    }
    case 'review':
      await takeDownReview(repository, ownerId, id);
      break;
    default:
      return error(400, 'invalid_request', 'That is not something that can be deleted.');
  }

  return json(200, { deleted: { kind, id } });
}

/**
 * POST /api/ops/photos/scan - which stored photos does nothing use?
 *
 * Read-only. Slow on a big database because it reads every record, so it runs
 * when an operator asks and never by itself.
 */
async function scanPhotos(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const body = (await request.json().catch(() => ({}))) as { graceHours?: unknown };
  const store = await getPhotoStore();
  const scan = await scanUnused(store, await getRepository(), graceFrom(body.graceHours));
  return json(200, { ...scan, storage: store.status() });
}

/**
 * POST /api/ops/photos/cleanup - delete the photos nothing uses.
 *
 * Looks again before deleting, so it never acts on a stale list. With `only` it
 * deletes just those photos, if they are still unused.
 */
async function cleanupPhotos(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  let body: { graceHours?: unknown; only?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  let only: { scope: 'public' | 'private'; name: string }[] | undefined;
  if (body.only !== undefined) {
    if (!Array.isArray(body.only) || !body.only.every((entry) =>
      entry && (entry.scope === 'public' || entry.scope === 'private') && typeof entry.name === 'string')) {
      return error(400, 'invalid_request', 'Name photos as { scope, name }.');
    }
    only = body.only as typeof only;
  }
  const result = await deleteUnused(await getPhotoStore(), await getRepository(), graceFrom(body.graceHours), only);
  return json(200, result);
}

/**
 * POST /api/ops/users/{id}/manager - appoint or remove a community manager.
 *
 * A community manager hears disputes. They never hold money: every payment
 * bought with buyer protection is held by Figmark. Operators appoint them;
 * fees are not theirs to set - every fee is set centrally in the settings, and
 * managers are paid a share of the dispute fees.
 */
async function appointManager(request: HttpRequest, _context: InvocationContext) {
  const admin = await operator(request);
  const repository = await getRepository();

  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A user id is required.');

  let body: { enabled?: boolean };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }

  const user = await repository.getUserById(id);
  if (!user) return error(404, 'not_found', 'No such account.');

  if (body.enabled === false) {
    // Removing them stops new disputes reaching them.
    user.managerRights = null;
  } else {
    const rights: ManagerRights = {
      // Re-appointing keeps the original date: the grant is a standing decision.
      grantedAt: user.managerRights?.grantedAt ?? new Date().toISOString(),
      grantedBy: admin.id,
      available: user.managerRights?.available ?? true,
    };
    user.managerRights = rights;
  }

  user.updatedAt = new Date().toISOString();
  return json(200, { user: row(await repository.updateUser(user)) });
}

/**
 * GET /api/ops/disputes - every dispute, for oversight.
 *
 * Community managers decide disputes; Figmark does not. What an operator
 * does here is watch the clock: a manager past their deadline is flagged
 * first, to be reassigned - and if nobody does within a day, the system
 * reassigns it.
 */
async function disputes(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();

  const all = await Promise.all(
    (await repository.listDisputes(request.query.get('status') ?? undefined)).map(async (entry) => bringReleaseUpToDate(repository, await bringUpToDate(repository, entry))),
  );
  const rows = await Promise.all(
    all.map(async (dispute) => {
      const order = dispute.subjectRef ? null : await repository.getOrder(dispute.orderId);
      const [raiser, respondent, buyer, seller] = await Promise.all([
        repository.getUserById(dispute.raisedBy),
        repository.getUserById(dispute.againstUserId),
        order ? repository.getUserById(order.buyerId) : null,
        order ? repository.getUserById(order.sellerId) : null,
      ]);
      const round = currentRound(dispute);
      return {
        dispute,
        itemName: order?.itemName ?? dispute.subjectRef?.excerpt ?? 'Unknown',
        heldMinor: order?.hold.amountMinor ?? 0,
        currency: order?.currency ?? 'INR',
        protectionFeeMinor: order?.protection?.feeMinor ?? 0,
        raiser: raiser ? { id: raiser.id, name: sideName(dispute, raiser) } : null,
        respondent: respondent ? { id: respondent.id, name: sideName(dispute, respondent) } : null,
        buyer: buyer ? { id: buyer.id, name: buyer.displayName, trust: buyer.buyerTrust } : null,
        seller: seller
          ? {
              id: seller.id,
              name: seller.sellerProfile?.storefrontName ?? seller.displayName,
              trust: seller.sellerTrust,
            }
          : null,
        round: round ? { n: round.n, managerId: round.managerId, managerName: round.managerName, decideBy: round.decideBy, decided: Boolean(round.decision) } : null,
        rounds: roundsOf(dispute).length,
        overdue: !isClosed(dispute) ? decisionOverdue(round) : !dispute.release && releaseOverdue(dispute.releaseDuty),
        /** Agreed, and waiting on a manager to release the held payment. */
        releasePending: dispute.status === 'resolved' && !dispute.release ? dispute.releaseDuty ?? null : null,
        standing: standingDecision(dispute),
      };
    }),
  );

  const weight = (row: (typeof rows)[number]) => (row.overdue ? 0 : isClosed(row.dispute) ? 2 : 1);
  rows.sort((a, b) => weight(a) - weight(b));
  return json(200, { disputes: rows });
}

/**
 * POST /api/ops/disputes/{id}/reassign - hand the current round to another manager.
 *
 * Named, or - with no `managerId` - whoever the system would pick by
 * availability. Never a party, and never a manager who already held a round.
 * On a resolved dispute whose held payment is still waiting to be released,
 * it is the release that moves.
 */
async function reassign(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();

  const id = request.params.id;
  if (!id) return error(400, 'invalid_request', 'A dispute id is required.');
  const dispute = await repository.getDisputeById(id);
  if (!dispute) return error(404, 'not_found', 'No such dispute.');
  const pendingRelease = dispute.status === 'resolved' && !dispute.release && dispute.releaseDuty;
  if (pendingRelease) {
    let releaseBody: { managerId?: string };
    try {
      releaseBody = (await request.json()) as typeof releaseBody;
    } catch {
      releaseBody = {};
    }
    const sides = [dispute.raisedBy, dispute.againstUserId];
    const parties = [...sides, pendingRelease.managerId];
    const to = releaseBody.managerId
      ? await repository.getUserById(releaseBody.managerId)
      : await pickManager(repository, parties, { parties: sides });
    if (!to) return error(409, 'no_manager', 'No other community manager is available.');
    if (!isManager(to)) return error(400, 'invalid_manager', 'That person is not a community manager.');
    if (parties.includes(to.id)) return error(400, 'invalid_manager', 'A party, or the manager it is with now, cannot take it.');
    if (await worksWithParty(repository, to, sides)) return error(400, 'invalid_manager', 'They work with one of the two sides, so they cannot take it.');
    return json(200, { dispute: await reassignRelease(repository, dispute, to) });
  }
  if (isClosed(dispute)) return error(409, 'already_resolved', 'That dispute is closed.');
  const round = currentRound(dispute);
  if (!round || round.decision) return error(409, 'nothing_to_reassign', 'The current round has already been decided.');

  let body: { managerId?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const excluded = excludedFrom(dispute);
  let manager: User | null;
  if (body.managerId) {
    manager = await repository.getUserById(body.managerId);
    if (!isManager(manager)) return error(400, 'invalid_manager', 'That person is not a community manager.');
    if (excluded.includes(manager.id)) return error(400, 'invalid_manager', 'A party, or a manager who already held a round, cannot take it.');
    if (await worksWithParty(repository, manager, [dispute.raisedBy, dispute.againstUserId])) {
      return error(400, 'invalid_manager', 'They work with one of the two sides, so they cannot take it.');
    }
  } else {
    manager = await pickManagerFor(repository, dispute);
    if (!manager) return error(409, 'no_manager', 'No other community manager is available.');
  }

  const tell = await reassignRound(repository, dispute, manager, 'admin');
  const saved = await commit(repository, dispute);
  await tell();
  return json(200, { dispute: saved });
}

/** GET /api/ops/actions - every action community managers asked for, waiting for an admin to decide. */
async function actions(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const all = await loadActions(await getRepository());
  return json(200, {
    // Accounts more than one dispute asked about: shown first, as a pattern.
    repeated: repeatedTargets(all),
    actions: [...all].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.createdAt.localeCompare(a.createdAt)),
  });
}

/**
 * POST /api/ops/actions/{id}/decide - approve or reject one.
 *
 * Every action a community manager asks for lands here: the manager only
 * taps, the admin decides. An operator may word it and adjust it on the way
 * through - a shorter banner, a lighter deduction, fewer rating points - but
 * not change what it is or who it is against.
 */
async function decideAction(request: HttpRequest, _context: InvocationContext) {
  const admin = await operator(request);
  const repository = await getRepository();
  const id = request.params.id;

  let body: { approve?: boolean; days?: number; severity?: string; points?: number; message?: string; forumId?: string | null; note?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  if (typeof body.approve !== 'boolean') return error(400, 'invalid_request', 'Approve it or reject it.');

  const found = (await loadActions(repository)).find((entry) => entry.id === id);
  if (!found) return error(404, 'not_found', 'No such action.');
  if (found.status !== 'pending') return error(409, 'already_decided', 'That action has already been decided.');

  const sanction = { ...found.sanction };
  if (body.days !== undefined) {
    const days = Number(body.days);
    if (!Number.isInteger(days) || days < 1 || days > 60) return error(400, 'invalid_request', 'Between 1 and 60 days.');
    sanction.days = days;
  }
  if (body.severity !== undefined) {
    if (body.severity !== 'light' && body.severity !== 'severe') return error(400, 'invalid_request', 'Light or severe.');
    sanction.severity = body.severity;
  }
  if (body.points !== undefined) {
    const points = Number(body.points);
    if (!Number.isInteger(points) || points < 1 || points > 50) return error(400, 'invalid_request', 'Between 1 and 50 rating points.');
    sanction.points = points;
  }
  if (body.message !== undefined) sanction.message = clip(String(body.message).trim(), 300);
  if (body.forumId !== undefined && sanction.kind === 'warning_post') {
    if (body.forumId) {
      const forum = await repository.getForum(String(body.forumId));
      if (!forum) return error(400, 'invalid_request', 'No such forum.');
      sanction.forumId = forum.id;
    } else sanction.forumId = null;
  }
  // The manager only asked; whatever everybody will read, the admin words.
  if (body.approve && NEEDS_WORDS.includes(sanction.kind) && sanction.message.length < 4) {
    return error(400, 'invalid_request', 'Write what the warning or alert should say before approving it.');
  }

  const now = new Date().toISOString();
  let action = found;
  // Decided against what is stored at that moment: two operators pressing at
  // once get one decision, and the sanction is carried out once.
  let raced = false;
  await mutateActions(repository, admin.id, (all) => all.map((entry) => {
    if (entry.id !== id) return entry;
    if (entry.status !== 'pending') {
      raced = true;
      return entry;
    }
    action = {
      ...entry,
      sanction,
      status: body.approve ? 'approved' : 'rejected',
      decidedAt: now,
      decidedBy: admin.displayName ?? admin.email,
      note: clip(body.note?.trim(), 500) || null,
    };
    return action;
  }));
  if (raced) return error(409, 'already_decided', 'That action has already been decided.');

  if (body.approve) {
    const dispute = await repository.getDisputeById(action.disputeId);
    if (dispute) await applySanction(repository, dispute, sanction, action.managerName, action.managerId);
  }
  await notify(repository, [action.managerId], {
    kind: 'dispute_action',
    title: `Figmark ${body.approve ? 'approved' : 'turned down'} your request: ${SANCTION_LABELS[sanction.kind].toLowerCase()}`,
    body: `Against ${action.targetName}. ${action.note ?? ''}`.trim(),
    link: `/dispute/${action.disputeId}`,
  });
  return json(200, { action });
}

/**
 * GET /api/ops/audit?days=7 - what operators did, newest first.
 *
 * Every write in the console is recorded once it succeeds (see audit.ts): who,
 * what, to which account or case, and what they sent.
 */
async function auditTrail(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const days = Math.min(90, Math.max(1, Math.floor(Number(request.query.get('days') ?? 7)) || 7));
  return json(200, { days, entries: await loadAudit(days) });
}

/** GET /api/ops/ledger - every fee paid through the gateway, and Figmark's commission on it. */
async function ledger(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const entries = await loadLedger(await getRepository());
  const sum = (pick: (entry: (typeof entries)[number]) => number) => entries.reduce((total, entry) => total + pick(entry), 0);
  return json(200, {
    entries: [...entries].reverse().slice(0, 500),
    totals: {
      collectedMinor: sum((entry) => entry.amountMinor),
      commissionMinor: sum((entry) => entry.commissionMinor),
      managerShareMinor: sum((entry) => entry.managerShareMinor),
    },
  });
}

export const adminUsersRoute = handler(users);
export const adminUserDetailRoute = handler(userDetail);
export const adminSuspendRoute = audited('user.suspend', handler(suspend));
export const adminDeleteUserRoute = audited('user.delete', handler(deleteAccount));
export const adminDeleteResourceRoute = audited('resource.delete', handler(deleteResource));
export const adminPhotoScanRoute = handler(scanPhotos);
export const adminPhotoCleanupRoute = audited('photos.cleanup', handler(cleanupPhotos));
export const adminManagerRoute = audited('user.manager', handler(appointManager));
export const adminRightsRoute = audited('user.rights', handler(rights));
export const adminEmailUsageRoute = handler(emailUsageToday);
export const adminDisputesRoute = handler(disputes);
export const adminReassignRoute = audited('dispute.reassign', handler(reassign));
export const adminActionsRoute = handler(actions);
export const adminDecideActionRoute = audited('dispute.action.decide', handler(decideAction));
export const adminAuditRoute = handler(auditTrail);
export const adminLedgerRoute = handler(ledger);
export const adminReviewsRoute = handler(reviews);
export const adminBusinessRequestsRoute = handler(businessRequests);
export const adminBusinessRoute = audited('user.business', handler(decideBusiness));
export const adminBehaviourReviewsRoute = handler(behaviourReviews);
export const adminBehaviourReviewRoute = audited('user.behaviour', handler(behaviourReview));

const anon = { authLevel: 'anonymous' } as const;

app.http('admin-users', { ...anon, methods: ['GET'], route: 'ops/users', handler: adminUsersRoute });
app.http('admin-reviews', { ...anon, methods: ['GET'], route: 'ops/reviews', handler: adminReviewsRoute });
app.http('admin-business-requests', { ...anon, methods: ['GET'], route: 'ops/business-requests', handler: adminBusinessRequestsRoute });
app.http('admin-business', { ...anon, methods: ['POST'], route: 'ops/users/{id}/business', handler: adminBusinessRoute });
app.http('admin-behaviour-reviews', { ...anon, methods: ['GET'], route: 'ops/behaviour-reviews', handler: adminBehaviourReviewsRoute });
app.http('admin-behaviour-review', { ...anon, methods: ['POST'], route: 'ops/users/{id}/behaviour-review', handler: adminBehaviourReviewRoute });
app.http('admin-user', { ...anon, methods: ['GET'], route: 'ops/users/{id}', handler: adminUserDetailRoute });
app.http('admin-suspend', { ...anon, methods: ['POST'], route: 'ops/users/{id}/suspend', handler: adminSuspendRoute });
app.http('admin-delete-user', { ...anon, methods: ['POST'], route: 'ops/users/{id}/delete', handler: adminDeleteUserRoute });
app.http('admin-email-usage', { ...anon, methods: ['GET'], route: 'ops/email-usage', handler: adminEmailUsageRoute });
app.http('admin-rights', { ...anon, methods: ['POST'], route: 'ops/users/{id}/rights', handler: adminRightsRoute });
app.http('admin-manager', { ...anon, methods: ['POST'], route: 'ops/users/{id}/manager', handler: adminManagerRoute });
app.http('admin-delete-resource', { ...anon, methods: ['POST'], route: 'ops/resources/delete', handler: adminDeleteResourceRoute });
app.http('admin-photo-scan', { ...anon, methods: ['POST'], route: 'ops/photos/scan', handler: adminPhotoScanRoute });
app.http('admin-photo-cleanup', { ...anon, methods: ['POST'], route: 'ops/photos/cleanup', handler: adminPhotoCleanupRoute });
app.http('admin-disputes', { ...anon, methods: ['GET'], route: 'ops/disputes', handler: adminDisputesRoute });
app.http('admin-reassign', { ...anon, methods: ['POST'], route: 'ops/disputes/{id}/reassign', handler: adminReassignRoute });
app.http('admin-actions', { ...anon, methods: ['GET'], route: 'ops/actions', handler: adminActionsRoute });
app.http('admin-action-decide', { ...anon, methods: ['POST'], route: 'ops/actions/{id}/decide', handler: adminDecideActionRoute });
app.http('admin-ledger', { ...anon, methods: ['GET'], route: 'ops/ledger', handler: adminLedgerRoute });
app.http('admin-audit', { ...anon, methods: ['GET'], route: 'ops/audit', handler: adminAuditRoute });
