import { clip } from '../../../shared/clip.js';
import { app, type HttpRequest, type InvocationContext } from '@azure/functions';
import { APPEAL_MAX, APPEAL_MIN } from '../../../shared/behaviour.js';
import { appealAttachments, appealBehaviour, appealQuote } from '../behaviour-watch.js';
import { getAuthService } from '../auth/index.js';
import { getRepository } from '../data/index.js';
import { audited } from '../audit.js';
import { loadPricing } from '../billing.js';
import { cancelReport, decideFlag } from '../cancel-watch.js';
import { tooFast } from '../rate-limit.js';
import { error, handler, json } from './http.js';

/**
 * Sellers who cancel too often:
 *
 * - `GET /api/me/cancels` - the seller's own rate, the limit, and any flag.
 * - `POST /api/me/cancels/appeal` - asking the operators to lift the pause.
 * - `GET /api/ops/cancels`, `POST /api/ops/cancels/{id}/decide` - the console.
 */

const anon = { authLevel: 'anonymous' } as const;

async function readBody<T>(request: HttpRequest): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

async function appeal(request: HttpRequest, _context: InvocationContext) {
  const user = await (await getAuthService()).requireAuth(request);
  const repository = await getRepository();
  const slow = await tooFast(user.id, 'billing');
  if (slow) return slow;
  const input = await readBody<{ text?: unknown }>(request);
  const text = typeof input?.text === 'string' ? clip(input.text.trim(), 1_000) : '';
  if (text.length < 10) return error(400, 'too_short', 'Say what happened, in a sentence or two.');
  const account = await repository.getUserById(user.id);
  const flag = account?.cancelFlag;
  if (!account || !flag || flag.status === 'cleared') return error(409, 'not_flagged', 'There is nothing to appeal.');
  if (flag.status === 'appealed') return error(409, 'already_appealed', 'Your appeal is with the Figmark team already.');
  const at = new Date().toISOString();
  const next = { ...flag, status: 'appealed' as const, appeal: { text, at } };
  await repository.updateUser({ ...account, cancelFlag: next });
  // Lands at the top of the console's Cancellations list, appeals first.
  return json(200, { flag: next });
}

/**
 * `/api/me/behaviour/appeal` - a person warned for a pattern (false payment
 * claims, payments denied to many buyers, ...) or paused for it raises an
 * appeal. GET says whether theirs is the free first one or what it costs;
 * POST `{ text, attachments }` raises it. The first is reviewed by Figmark;
 * later ones are paid and decided by a community manager the system assigns.
 */
async function behaviourAppeal(request: HttpRequest, _context: InvocationContext) {
  const user = await (await getAuthService()).requireAuth(request);
  const repository = await getRepository();
  if (request.method === 'GET') return json(200, await appealQuote(repository, user.id));
  const slow = await tooFast(user.id, 'billing');
  if (slow) return slow;
  const input = await readBody<{ text?: unknown; attachments?: unknown }>(request);
  const text = typeof input?.text === 'string' ? clip(input.text.trim(), APPEAL_MAX) : '';
  if (text.length < APPEAL_MIN) return error(400, 'too_short', 'Say what happened, with anything that shows it - a UTR, a date, a screenshot.');
  const attachments = appealAttachments(input?.attachments);
  if (!attachments) return error(400, 'invalid_attachments', 'Attachments must be screenshots uploaded here, or http(s) links.');
  const outcome = await appealBehaviour(repository, user.id, text, attachments);
  if ('refused' in outcome) return error(409, outcome.code ?? 'cannot_appeal', outcome.refused);
  return json(200, { appealed: true, free: outcome.free, reviewer: outcome.managerName ?? 'Figmark', feeMinor: outcome.feeMinor });
}

async function operator(request: HttpRequest) {
  return (await getAuthService()).requireCapability(request, ['admin']);
}

async function opsList(request: HttpRequest, _context: InvocationContext) {
  await operator(request);
  const repository = await getRepository();
  const [rows, pricing] = await Promise.all([cancelReport(repository), loadPricing(repository)]);
  return json(200, { rows, limit: pricing.cancels });
}

async function opsDecide(request: HttpRequest, _context: InvocationContext) {
  const user = await operator(request);
  const repository = await getRepository();
  const seller = await repository.getUserById(request.params.id ?? '');
  if (!seller) return error(404, 'not_found', 'No such seller.');
  const input = await readBody<{ decision?: unknown; note?: unknown }>(request);
  const decision = input?.decision;
  if (decision !== 'clear' && decision !== 'keep' && decision !== 'pause') return error(400, 'invalid_request', 'Clear, keep or pause.');
  const note = typeof input?.note === 'string' && input.note.trim() ? clip(input.note.trim(), 300) : null;
  const flag = await decideFlag(repository, seller, decision, user.displayName ?? user.email, note);
  return json(200, { flag });
}

export const cancelAppealRoute = handler(appeal);
export const behaviourAppealRoute = handler(behaviourAppeal);
export const opsCancelsRoute = handler(opsList);
export const opsCancelDecideRoute = audited('cancels.decide', handler(opsDecide));

app.http('my-cancels-appeal', { ...anon, methods: ['POST'], route: 'me/cancels/appeal', handler: cancelAppealRoute });
app.http('my-behaviour-appeal', { ...anon, methods: ['GET', 'POST'], route: 'me/behaviour/appeal', handler: behaviourAppealRoute });
app.http('ops-cancels', { ...anon, methods: ['GET'], route: 'ops/cancels', handler: opsCancelsRoute });
app.http('ops-cancels-decide', { ...anon, methods: ['POST'], route: 'ops/cancels/{id}/decide', handler: opsCancelDecideRoute });
