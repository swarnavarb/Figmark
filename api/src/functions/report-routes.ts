import { clip } from '../../../shared/clip.js';
import { randomUUID } from 'node:crypto';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import {
  DECISIONS_FOR, DECISION_LABELS, REASON_MAX, REASON_MIN, REPORT_TARGETS, REPORT_TARGET_LABELS, claimRecords,
  type ContentReport, type ReportDecision, type ReportTarget,
} from '../../../shared/moderation.js';
import { reviewRevealed } from '../../../shared/orders.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { changeReports, loadReports } from '../moderation.js';
import { FIND_SLACK, storedPixels } from '../pieces.js';
import { tooFast } from '../rate-limit.js';
import { knownFor, learnFromOperator, learningSummary } from '../photo-check.js';
import { fixOpen, type ListingFix } from '../../../shared/listing-fix.js';
import type { Listing } from '../../../shared/models.js';
import { noteHabit } from '../habits.js';
import { notify } from './notify.js';
import { error, handler, json } from './http.js';
import { takeDownReview } from '../review-standing.js';
import { audited } from '../audit.js';

/**
 * Disputing a review or comment, or asking for your own to be validated.
 *
 * See shared/moderation.ts for the rules. The routes here are the button (one
 * for everybody) and the operator's queue.
 */

type Repo = Awaited<ReturnType<typeof getRepository>>;

interface Target {
  authorId: string;
  body: string;
  /** Whether a stranger can read it yet - a blind trade review may not be. */
  visible: boolean;
}

/** The content a report is about, read fresh, or null when it is not there. */
export async function findTarget(repository: Repo, type: ReportTarget, id: string, parentId: string): Promise<Target | null> {
  if (type === 'listing') {
    const listing = await repository.getListing(id);
    return listing ? { authorId: listing.sellerId, body: listing.title, visible: true } : null;
  }
  if (type === 'post' || type === 'forum_post') {
    const post = await repository.getPost(parentId, id);
    if (!post || (type === 'forum_post') !== (post.channel === 'forum')) return null;
    return { authorId: post.authorId, body: post.body, visible: true };
  }
  if (type === 'review') {
    const review = (await repository.listReviewsAbout(parentId)).find((entry) => entry.id === id);
    return review
      ? { authorId: review.authorId, body: review.body, visible: reviewRevealed(review, false) }
      : null;
  }
  if (type === 'store_review') {
    const review = (await repository.listStoreReviews(parentId)).find((entry) => entry.id === id);
    return review ? { authorId: review.authorId, body: review.body, visible: true } : null;
  }
  if (type === 'post_comment') {
    const [channelId, postId] = parentId.split(':');
    if (!channelId || !postId) return null;
    const post = await repository.getPost(channelId, postId);
    const comment = post?.comments?.find((entry) => entry.id === id);
    return comment ? { authorId: comment.authorId, body: comment.body, visible: true } : null;
  }
  const comment = (await repository.listComments(parentId)).find((entry) => entry.id === id);
  return comment
    ? { authorId: comment.authorId, body: comment.body, visible: true }
    : null;
}

async function body<T>(request: HttpRequest): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

/**
 * POST /api/reports - the button on every review and comment.
 *
 * Whether it is a dispute or a validation request is decided by who presses
 * it, not by what they send: the author can only ask for validation, and
 * everybody else can only dispute. One open report per person per item.
 */
async function create(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const input = await body<{ targetType?: string; targetId?: string; parentId?: string; reason?: string }>(request);
  if (!input) return error(400, 'invalid_body', 'Request body must be JSON.');

  const targetType = input.targetType as ReportTarget;
  // Listing checks are raised by the photo scan, never by a person.
  if (!REPORT_TARGETS.includes(targetType) || targetType === 'listing' || !input.targetId || !input.parentId) {
    return error(400, 'invalid_target', 'Say which review, comment or post this is about.');
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < REASON_MIN) {
    return error(400, 'invalid_reason', `Explain in a sentence or two (at least ${REASON_MIN} characters).`);
  }
  const slow = await tooFast(user.id, 'report');
  if (slow) return slow;

  const repository = await getRepository();
  const target = await findTarget(repository, targetType, input.targetId, input.parentId);
  const mine = target?.authorId === user.id;
  // A blind review nobody may read yet is not there to dispute - except for
  // the person who wrote it.
  if (!target || (!target.visible && !mine)) return error(404, 'not_found', 'That review or comment is not there any more.');

  const kind = mine ? 'validate' : 'dispute';
  const reports = await loadReports(repository);
  const already = reports.find((report) => report.status === 'open' && report.reporterId === user.id
    && report.targetType === targetType && report.targetId === input.targetId);
  if (already) {
    return error(409, 'already_reported', kind === 'validate'
      ? 'You have already asked for this to be validated.'
      : 'You have already reported this. An operator will look at it.');
  }
  if (kind === 'validate' && reports.some((report) => report.status === 'validated'
    && report.targetType === targetType && report.targetId === input.targetId)) {
    return error(409, 'already_validated', 'This has already been validated.');
  }

  const report: ContentReport = {
    id: `rpt_${randomUUID().slice(0, 12)}`,
    kind,
    targetType,
    targetId: input.targetId,
    parentId: input.parentId,
    authorId: target.authorId,
    excerpt: clip(target.body, 600),
    reporterId: user.id,
    reporterName: user.displayName ?? 'Member',
    reason: clip(reason, REASON_MAX),
    status: 'open',
    createdAt: new Date().toISOString(),
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
  };
  let twice = false;
  await changeReports(repository, user.id, (current) => {
    // The same button pressed twice at once: the first one counts.
    twice = current.some((entry) => entry.status === 'open' && entry.reporterId === user.id
      && entry.targetType === targetType && entry.targetId === report.targetId);
    return twice ? current : [...current, report];
  });
  if (twice) return error(409, 'already_reported', 'You have already sent this. An operator will look at it.');
  return json(201, { report });
}

async function operator(request: HttpRequest) {
  const auth = await getAuthService();
  return auth.requireCapability(request, ['admin']);
}

/** GET /api/ops/photo-learning - what the photo check has learned from listings (photo-check.ts). */
async function photoLearning(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const [summary, reports] = await Promise.all([learningSummary(repository), loadReports(repository)]);
  const records = claimRecords(reports);
  // Each case with where it stands now: the listing's fee, its fix, its Photo check, what Figmark knows of the picture.
  const listings = new Map((await Promise.all([...new Set(summary.recent.map((entry) => entry.listingId))]
    .map((id) => repository.getListing(id).catch(() => null)))).filter((listing): listing is Listing => Boolean(listing)).map((listing) => [listing.id, listing]));
  const sellerIds = [...new Set([...summary.recent.map((entry) => entry.sellerId), ...records.keys()])];
  const nameOf = new Map((await repository.listUsersByIds(sellerIds)).map((person) => [person.id, person.displayName]));
  const latestCheck = new Map<string, ContentReport>();
  for (const report of reports) if (report.targetType === 'listing') latestCheck.set(report.targetId, report);
  const cases = await Promise.all(summary.recent.map(async (entry) => {
    const listing = listings.get(entry.listingId) ?? null;
    const check = latestCheck.get(entry.listingId) ?? null;
    return {
      ...entry,
      sellerName: nameOf.get(entry.sellerId) ?? 'Unknown',
      photos: photosOf(listing),
      review: listing?.photoReview ?? null,
      gone: !listing,
      chargedNow: listing?.bundleCount?.charged ?? (listing?.pieces?.length ? listing.pieces.length : 1),
      fix: listing?.fixRequest ?? null,
      paused: Boolean(listing && fixOpen(listing) && listing.fixRequest?.pausedFrom),
      check: check ? { id: check.id, status: check.status } : null,
      known: await knownFor(repository, entry.blob, null, entry.hash ?? null).catch(() => null),
      hash: undefined,
      sellerFlagged: records.get(entry.sellerId)?.flagged ?? false,
    };
  }));
  // Sellers whose "it's 1 item" was overruled most, flagged ones first.
  const sellers = [...records].filter(([, record]) => record.wrong > 0)
    .sort((a, b) => Number(b[1].flagged) - Number(a[1].flagged) || b[1].wrong - a[1].wrong).slice(0, 50)
    .map(([id, record]) => ({ id, name: nameOf.get(id) ?? 'Unknown', ...record }));
  return json(200, { ...summary, recent: cases, sellers });
}

/**
 * POST /api/ops/photo-cases/{listingId}/correct - an operator corrects what
 * Figmark made of a photo: `items` is how many things it really shows.
 *
 * Learned at once, over anything Figmark learned on its own. A listing sold
 * as 1 item is charged for what it really is from now on, and the correction
 * counts on the seller's record as a Photo check decided.
 */
async function correctCase(request: HttpRequest, _context: InvocationContext) {
  const user = await operator(request);
  const input = await body<{ items?: unknown; note?: unknown }>(request);
  const items = Math.round(Number(input?.items));
  if (!Number.isFinite(items) || items < 1 || items > 500) return error(400, 'invalid_items', 'Say how many items the photo shows.');
  const note = typeof input?.note === 'string' && input.note.trim() ? clip(input.note.trim(), 500) : null;
  return settle(request.params.listingId ?? '', items, 'corrected', user, note);
}

/**
 * POST /api/ops/photo-cases/{listingId}/fine - the listing is fine as it is:
 * what the seller listed is what the photo shows. Learned as an operator's
 * decision, its Photo check (if any) closed as 1 item, and any fix request
 * waiting on it withdrawn - a paused listing goes back on sale.
 */
async function markFine(request: HttpRequest, _context: InvocationContext) {
  const user = await operator(request);
  const repository = await getRepository();
  const listing = await repository.getListing(request.params.listingId ?? '');
  if (!listing) return error(404, 'not_found', 'That listing is not there any more.');
  const items = listing.pieces?.length || listing.setItems?.length || (listing.bundle ? listing.bundleCount?.declared ?? 1 : 1);
  return settle(listing.id, items, 'fine', user, 'Marked fine in Photo learning.');
}

/** An operator settles what a listing's photo shows: learned, the fee follows, the seller's record counts it. */
async function settle(listingId: string, items: number, verdict: 'fine' | 'corrected', user: { displayName?: string | null; email: string; id: string }, note: string | null) {
  const repository = await getRepository();
  const listing = await repository.getListing(listingId);
  if (!listing) return error(404, 'not_found', 'That listing is not there any more.');
  const lead = (listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0])?.blobName;
  if (!lead) return error(400, 'no_photo', 'That listing has no photo.');
  await learnFromOperator(repository, lead, await storedPixels(lead).catch(() => null), items, listing.category);
  const now = new Date().toISOString();
  const by = user.displayName ?? user.email;

  // Sold as 1 item: the fee follows what the operator settled, and so does the seller's record.
  const single = !listing.pieces?.length && !listing.bundle;
  await repository.changeListing(listing.id, listing.sellerId, (current) => {
    const next: Listing = { ...current, photoReview: { verdict, items, at: now, by }, updatedAt: now };
    if (single) {
      next.bundleCount = items === 1
        ? (current.bundleCount?.sellerSaysOne ? { ...current.bundleCount, charged: 1 } : null)
        : { declared: 1, detected: Math.max(items, current.bundleCount?.detected ?? 0), charged: Math.max(1, Math.ceil(items * (1 - FIND_SLACK))) };
    }
    // Fine as it is: nothing left for the seller to fix, and a paused listing goes back on sale.
    if (verdict === 'fine' && fixOpen(current)) {
      next.fixRequest = { ...current.fixRequest!, cancelledAt: now };
      if (current.fixRequest!.pausedFrom && current.status === 'draft') next.status = current.fixRequest!.pausedFrom;
    }
    return next;
  });
  if (single) {
    const reports = await loadReports(repository);
    const decision: ReportDecision = items === 1 ? 'kept' : 'removed';
    const existing = [...reports].reverse().find((report) => report.targetType === 'listing' && report.targetId === listing.id);
    const resolved = { status: decision, resolvedAt: now, resolvedBy: by, resolutionNote: note ?? (verdict === 'fine' ? 'Marked fine.' : 'Corrected in Photo learning.') };
    const filedId = `rpt_${randomUUID().slice(0, 12)}`;
    if (existing || items > 1) {
      await changeReports(repository, user.id, (current) => (existing
        ? current.map((report) => (report.id === existing.id ? { ...report, ...resolved } : report))
        // Accepted on its own, so never a Photo check: one is written, decided, so the seller's record counts it.
        : [...current, {
          id: filedId, kind: 'dispute' as const, targetType: 'listing' as const, targetId: listing.id,
          parentId: listing.sellerId, authorId: listing.sellerId, excerpt: clip(listing.title, 600),
          reporterId: 'figmark', reporterName: 'Photo scan', createdAt: now,
          reason: `Corrected by an operator: the photo shows ${items} items, not 1.`, ...resolved,
        }]));
    }
    if (items > 1 && (!existing || existing.status !== 'removed')) {
      await notify(repository, [listing.sellerId], {
        kind: 'listing_fix',
        title: 'Fee counted on the items in your photo',
        body: `Figmark looked at "${listing.title}": the photo shows ${items} items, so the fee counts them.`,
        link: `/listing/${listing.id}`,
      });
    }
  }
  return json(200, { ok: true, items, verdict });
}

/** A listing's photos, the lead first, for operators to look at. */
function photosOf(listing: Listing | null): string[] {
  if (!listing) return [];
  return [...listing.photos].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary))).map((photo) => photo.url).filter((url): url is string => Boolean(url));
}

/**
 * POST /api/ops/listings/{id}/fix - send a listing back to its shop to fix,
 * or (`cancel`) withdraw the request. `pause` takes it off sale until fixed.
 * The shop is notified, and the fix waits under Needs attention in its coach.
 */
async function requestFix(request: HttpRequest, _context: InvocationContext) {
  const user = await operator(request);
  const input = await body<{ kind?: unknown; note?: unknown; pause?: unknown; cancel?: unknown }>(request);
  if (!input) return error(400, 'invalid_body', 'Send the fix as JSON.');
  const repository = await getRepository();
  const listing = await repository.getListing(request.params.id ?? '');
  if (!listing) return error(404, 'not_found', 'That listing is not there any more.');
  const now = new Date().toISOString();

  if (input.cancel === true) {
    if (!fixOpen(listing)) return error(409, 'no_fix', 'Nothing is waiting on this listing.');
    const updated = await repository.changeListing(listing.id, listing.sellerId, (current) => ({
      ...current,
      status: current.fixRequest?.pausedFrom && current.status === 'draft' ? current.fixRequest.pausedFrom : current.status,
      fixRequest: current.fixRequest ? { ...current.fixRequest, cancelledAt: now } : null,
      updatedAt: now,
    }));
    return json(200, { listing: updated });
  }

  const kind = input.kind === 'details' ? 'details' : 'items';
  const note = typeof input.note === 'string' ? clip(input.note.trim(), 600) : '';
  if (note.length < 5) return error(400, 'invalid_note', 'Tell the seller what to fix, in a sentence.');
  if (fixOpen(listing)) return error(409, 'already_open', 'This listing is already waiting on a fix.');
  const pause = input.pause === true && (listing.status === 'active' || listing.status === 'sold_out');
  const fix: ListingFix = {
    id: `fix_${randomUUID().slice(0, 12)}`, kind, note, requestedAt: now, requestedBy: user.displayName ?? user.email,
    pausedFrom: pause ? listing.status : null, fixedAt: null, cancelledAt: null,
  };
  const updated = await repository.changeListing(listing.id, listing.sellerId, (current) => ({
    ...current, fixRequest: fix, ...(pause ? { status: 'draft' as const } : {}), updatedAt: now,
  }));
  await notify(repository, [listing.sellerId], {
    kind: 'listing_fix',
    title: pause ? `Fix needed - "${listing.title}" is paused` : `Fix needed - "${listing.title}"`,
    body: note,
    link: '/shop?attention=1',
  });
  return json(200, { listing: updated });
}


/** GET /api/ops/reports - the queue, open first, newest first within each. */
async function queue(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const reports = [...await loadReports(repository)].sort((a, b) =>
    Number(b.status === 'open') - Number(a.status === 'open') || b.createdAt.localeCompare(a.createdAt));
  const people = await repository.listUsersByIds([...new Set(reports.map((report) => report.authorId))]);
  const nameOf = new Map(people.map((person) => [person.id, person.displayName]));
  // A seller's "it's 1 item" claims, overruled again and again, is a seller doing it on purpose: shown with each check.
  const records = claimRecords(reports);
  // Each Photo check's listing photos, to look at before deciding.
  const listings = new Map((await Promise.all([...new Set(reports.filter((report) => report.targetType === 'listing').map((report) => report.targetId))]
    .map((id) => repository.getListing(id).catch(() => null)))).filter((listing): listing is Listing => Boolean(listing)).map((listing) => [listing.id, listing]));
  return json(200, {
    reports: reports.map((report) => ({
      ...report,
      authorName: nameOf.get(report.authorId) ?? 'Unknown',
      ...(report.targetType === 'listing' ? { claimRecord: records.get(report.authorId) ?? null, photos: photosOf(listings.get(report.targetId) ?? null) } : {}),
    })),
  });
}

/**
 * POST /api/ops/reports/{id}/resolve - decide one.
 *
 * Removing a trade review deletes it, so it stops counting toward the
 * person's rating at once. A page review or comment is hidden from every
 * reader instead (there is no delete for those yet). Every open report on the
 * same item is closed by the same decision, so three people disputing one
 * comment get one answer.
 */
async function resolve(request: HttpRequest, _context: InvocationContext) {
  const user = await operator(request);
  const id = request.params.id;
  const input = await body<{ decision?: string; note?: string }>(request);
  if (!id || !input) return error(400, 'invalid_request', 'Say which report and what was decided.');

  const repository = await getRepository();
  const reports = await loadReports(repository);
  const report = reports.find((entry) => entry.id === id);
  if (!report) return error(404, 'not_found', 'No such report.');
  if (report.status !== 'open') return error(409, 'already_decided', 'That report has already been decided.');
  const decision = input.decision as ReportDecision;
  if (!DECISIONS_FOR[report.kind].includes(decision)) {
    return error(400, 'invalid_decision', `A ${report.kind} is decided as ${DECISIONS_FOR[report.kind].join(' or ')}.`);
  }

  const now = new Date().toISOString();
  const note = clip(input.note?.trim(), 500) || null;
  const settle = (current: ContentReport[]) => current.map((entry) => {
    const same = entry.status === 'open' && entry.targetType === report.targetType && entry.targetId === report.targetId;
    // A removal answers every open report on the item; any other decision
    // only answers reports of the same kind.
    if (!same || (entry.kind !== report.kind && decision !== 'removed')) return entry;
    const outcome: ReportDecision = entry.kind === report.kind ? decision : 'removed';
    return { ...entry, status: outcome, resolvedAt: now, resolvedBy: user.displayName ?? user.email, resolutionNote: note };
  });
  if (decision === 'removed' && report.targetType === 'review') {
    await takeDownReview(repository, report.parentId, report.targetId);
  }
  if (decision === 'removed' && (report.targetType === 'post' || report.targetType === 'forum_post')) {
    await repository.deletePost(report.parentId, report.targetId);
  }
  // A listing the seller called one item: kept stands as one; otherwise each
  // order from now on is charged for what the photo showed. Nothing comes down.
  if (report.targetType === 'listing') {
    const listing = await repository.getListing(report.targetId);
    // What the operator decided is what Figmark knows of this photo from now on (photo-check.ts).
    const lead = listing ? (listing.photos.find((photo) => photo.isPrimary) ?? listing.photos[0])?.blobName : null;
    if (listing && lead) {
      await learnFromOperator(repository, lead, await storedPixels(lead).catch(() => null), decision === 'removed' ? listing.bundleCount?.detected ?? 2 : 1, listing.category)
        .catch(() => undefined);
    }
    if (decision === 'removed' && listing?.bundleCount?.sellerSaysOne) {
      const { detected } = listing.bundleCount;
      await repository.updateListing({
        ...listing,
        bundleCount: { declared: 1, detected, charged: Math.max(1, Math.ceil(detected * (1 - FIND_SLACK))) },
        updatedAt: now,
      });
    }
  }
  // On the reports as they are now: one filed on the same item meanwhile is
  // answered with it, and one filed elsewhere is not lost.
  let settled: ContentReport[] = [];
  let decided = false;
  await changeReports(repository, user.id, (current) => {
    decided = current.find((entry) => entry.id === id)?.status !== 'open';
    settled = decided ? current : settle(current);
    return settled;
  });
  if (decided) return error(409, 'already_decided', 'That report has already been decided.');


  if (report.targetType === 'listing') {
    await notify(repository, [report.authorId], {
      kind: 'content_report_settled',
      title: decision === 'removed' ? 'Fee counted on the items in your photo' : 'Checked: listed as one item',
      body: note ?? (decision === 'removed'
        ? `Figmark looked at "${report.excerpt}" and found several items in the photo, so the fee counts them.`
        : `Figmark looked at "${report.excerpt}": one item, as you said.`),
      link: `/listing/${report.targetId}`,
    });
    return json(200, { report: settled.find((entry) => entry.id === id) });
  }

  const answered = settled.filter((entry) => entry.resolvedAt === now);
  const what = REPORT_TARGET_LABELS[report.targetType].toLowerCase();
  await notify(repository, [...new Set(answered.map((entry) => entry.reporterId))], {
    kind: 'content_report_settled',
    title: `${report.kind === 'validate' ? 'Validation' : 'Dispute'} decided: ${DECISION_LABELS[decision]}`,
    body: note ?? `Figmark looked at the ${what} you reported.`,
    link: '/me',
  });
  if (decision === 'removed' && !answered.some((entry) => entry.reporterId === report.authorId)) {
    await notify(repository, [report.authorId], {
      kind: 'content_report_settled',
      title: `Your ${what} was removed`,
      body: note ?? 'It was disputed and Figmark found it broke the rules.',
      link: '/me',
    });
  }

  // One removal is one thing taken down, however many reported it; each turned-down report is its reporter's.
  if (decision === 'removed' && report.kind === 'dispute') await noteHabit(repository, report.authorId, { kind: 'removed_content', ref: report.targetId });
  if (decision === 'kept') {
    for (const entry of answered) await noteHabit(repository, entry.reporterId, { kind: 'rejected_reports', ref: entry.id });
  }

  return json(200, { report: settled.find((entry) => entry.id === id) });
}

export const reportCreateRoute = handler(create);
export const opsReportsRoute = handler(queue);
export const opsPhotoLearningRoute = handler(photoLearning);
export const opsPhotoCorrectRoute = audited('photo.correct', handler(correctCase));
export const opsPhotoFineRoute = audited('photo.fine', handler(markFine));
export const opsListingFixRoute = audited('listing.fix', handler(requestFix));
export const opsReportResolveRoute = audited('report.resolve', handler(resolve));

const anon = { authLevel: 'anonymous' } as const;
app.http('reports-create', { ...anon, methods: ['POST'], route: 'reports', handler: reportCreateRoute });
app.http('ops-reports', { ...anon, methods: ['GET'], route: 'ops/reports', handler: opsReportsRoute });
app.http('ops-photo-learning', { ...anon, methods: ['GET'], route: 'ops/photo-learning', handler: opsPhotoLearningRoute });
app.http('ops-photo-correct', { ...anon, methods: ['POST'], route: 'ops/photo-cases/{listingId}/correct', handler: opsPhotoCorrectRoute });
app.http('ops-photo-fine', { ...anon, methods: ['POST'], route: 'ops/photo-cases/{listingId}/fine', handler: opsPhotoFineRoute });
app.http('ops-listing-fix', { ...anon, methods: ['POST'], route: 'ops/listings/{id}/fix', handler: opsListingFixRoute });
app.http('ops-report-resolve', { ...anon, methods: ['POST'], route: 'ops/reports/{id}/resolve', handler: opsReportResolveRoute });
