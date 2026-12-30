import { clip } from '../../../shared/clip.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { asBuyerSees, settledHistory } from '../../../shared/fulfilment.js';
import type { Order } from '../../../shared/models.js';
import { isPlaced, reviewRevealed } from '../../../shared/orders.js';
import { STORE_KINDS, storeOf } from '../../../shared/service-stores.js';
import { storeKey, type CustomQuote, type ServiceRequest } from '../../../shared/service-work.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { clientIp, tooFast } from '../rate-limit.js';
import { involves, voicesOf } from '../voices.js';
import { error, handler, json } from './http.js';

/*
 * The account's own data, as the Privacy Policy promises: everything it holds,
 * downloadable in one file. And the browser's own errors, reported back so a
 * page that breaks on somebody's phone shows up in the logs.
 */

/**
 * GET /api/me/export - every record this account made or is party to, as JSON.
 *
 * What only the server keeps for itself - password hash, two-factor key,
 * pending codes - is left out by the response itself (see STORE_FIELDS). An
 * order somebody bought is given as its buyer sees it.
 */
const boughtCopy = (stored: Order) => {
  const {
    lotView: _view, lotSeenSeq: _seen, positionSeq: _at, feeTerms: _fees, releaseFee: _taken, feeUnits: _units, buyClicks: _clicks,
    trustCountedAt: _trust, soldCounted: _sold, payKey: _key, ...order
  } = asBuyerSees(stored);
  return { ...order, stageHistory: settledHistory(order.stageHistory).map(({ undoBefore: _undo, undoUntil: _until, ...event }) => event) };
};

async function exportMine(request: HttpRequest, _context: InvocationContext) {
  const auth = await getAuthService();
  const user = await auth.requireAuth(request);
  const slow = await tooFast(user.id, 'export');
  if (slow) return slow;
  const repository = await getRepository();
  const account = await repository.getUserById(user.id);
  if (!account) return error(404, 'not_found', 'Your account could not be found.');

  const voices = voicesOf(account).filter((voice) => !voice.service);
  const kinds = STORE_KINDS.filter((kind) => storeOf(account, kind));
  const [
    listings, lots, purchases, sales, posts, reviewsAboutYou, disputes, wants, likes, follows, messages,
    reviewsYouWrote, pageReviewsYouWrote, serviceRequests, serviceQuotes, commissioned, storeRequests, storeQuotes,
  ] = await Promise.all([
    repository.listListings({ sellerId: user.id, includeHidden: true }),
    repository.listLots({ sellerId: user.id }),
    repository.listOrdersForBuyer(user.id).then((rows) => rows.map(boughtCopy)),
    // Somebody's basket is not the shop's order yet.
    repository.listOrdersForSeller(user.id).then((rows) => rows.filter(isPlaced)),
    repository.listPostsByAuthor(user.id),
    // A review a dispute holds back is held back here too, until it is sorted.
    repository.listReviewsAbout(user.id).then((rows) => rows.filter((row) => reviewRevealed(row))),
    repository.listDisputesForParty(user.id),
    repository.listWantsBy(user.id),
    repository.listLikesBy(user.id),
    repository.listFollowsBy(user.id),
    // Only this account's own: a name can have had an earlier owner.
    repository.listMessagesForHandles(voices.map((voice) => voice.handle), 5000).then((rows) => rows.filter((row) => involves(row, voices))),
    repository.listReviewsByAuthor(user.id),
    repository.listStoreReviewsByAuthor(user.id),
    repository.listServiceRequestsBy(user.id),
    repository.listServiceQuotesFor(user.id),
    // The job is the artist's; the rest of that order is between its buyer and the shop.
    repository.listOrdersCommissionedFrom(user.id).then((rows) => rows.map((order) => ({ orderId: order.id, itemName: order.itemName, job: order.artistJob }))),
    Promise.all(kinds.map((kind) => repository.listServiceWork<ServiceRequest>(storeKey(kind, user.id), 'request'))).then((rows) => rows.flat()),
    Promise.all(kinds.map((kind) => repository.listServiceWork<CustomQuote>(storeKey(kind, user.id), 'quote'))).then((rows) => rows.flat()),
  ]);

  const body = {
    exportedAt: new Date().toISOString(),
    note: 'What this account holds, made and took part in. Passwords, two-factor keys and pending codes are never included. '
      + 'Comments left on other people\'s posts are kept with those posts and are not in this file.',
    account, listings, lots, purchases, sales, posts, reviewsAboutYou, disputes, wants, likes, follows, messages,
    reviewsYouWrote, pageReviewsYouWrote, serviceRequests, serviceQuotes, commissioned, storeRequests, storeQuotes,
  };
  const response = json(200, body);
  const day = new Date().toISOString().slice(0, 10);
  (response.headers as Headers).set('Content-Disposition', `attachment; filename="figmark-${account.username ?? account.id}-${day}.json"`);
  (response.headers as Headers).set('Cache-Control', 'no-store');
  return response;
}

/**
 * POST /api/client-errors - { message, stack?, url?, kind? }: a browser's error.
 *
 * Logged, never stored or echoed: Application Insights picks it up from the
 * log like any server error, and alerts can be set on it there. Signed in or
 * not; cut short and rate limited per address.
 */
async function clientError(request: HttpRequest, context: InvocationContext) {
  const slow = await tooFast(clientIp(request), 'clienterror');
  if (slow) return slow;
  let body: { message?: unknown; stack?: unknown; url?: unknown; kind?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return error(400, 'invalid_body', 'Request body must be JSON.');
  }
  const text = (value: unknown, max: number) => (typeof value === 'string' ? clip(value, max) : '');
  const report = {
    kind: text(body.kind, 40) || 'error',
    message: text(body.message, 500),
    stack: text(body.stack, 2000),
    url: text(body.url, 300).replace(/[?#].*$/, ''),
    agent: clip(request.headers.get('user-agent') ?? '', 200),
  };
  if (!report.message) return error(400, 'invalid_report', 'Say what went wrong.');
  context.warn(`Client error: ${JSON.stringify(report)}`);
  return json(202, { logged: true });
}

export const exportMineRoute = handler(exportMine);
export const clientErrorRoute = handler(clientError);

const anon = { authLevel: 'anonymous' as const };
app.http('me-export', { ...anon, methods: ['GET'], route: 'me/export', handler: exportMineRoute });
app.http('client-errors', { ...anon, methods: ['POST'], route: 'client-errors', handler: clientErrorRoute });
