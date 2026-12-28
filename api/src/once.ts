/**
 * Doing a thing once, however many times it is asked for.
 *
 * An order placed on a train: the answer is lost on the way back, the app
 * says it could not connect, and pressing again places a second order. So the
 * app sends every such request with an `Idempotency-Key` it keeps until it has
 * had an answer (`app/src/once.ts`), and here the first request with a key does
 * the work and leaves its answer behind for any other that brings the same key.
 *
 * A key belongs to one person and one address, so nobody can be handed
 * somebody else's answer by guessing theirs. Only an answer that went through
 * is kept: a refusal changed nothing, and is worked out afresh. A route that
 * settles repeats inside its own write (paying an order) does so as well.
 */
import { createHash } from 'node:crypto';
import type { HttpRequest, HttpResponseInit } from '@azure/functions';
import type { SiteContent } from '../../shared/models.js';
import { getAuthService } from './auth/index.js';
import { getRepository } from './data/index.js';
import { logWarn } from './log.js';

/** Longer than anybody goes on pressing the same button. */
const KEEP_SECONDS = 3600;
/** Past what Static Web Apps lets a request take: whoever had it is not coming back. */
const ABANDONED_MS = 60_000;
const MOST_KEPT_BYTES = 200 * 1024;

type Kept = { state: 'working'; at: number } | { state: 'done'; at: number; status: number; body: string | null };

const refuse = (code: string, message: string): HttpResponseInit => ({
  status: 409,
  headers: new Headers({ 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' }),
  jsonBody: { error: code, message },
});

const documentOf = (id: string, data: Kept): SiteContent => {
  const now = new Date().toISOString();
  return { id, data, updatedBy: null, createdAt: now, updatedAt: now, ttl: KEEP_SECONDS } as SiteContent;
};

class Taken extends Error {}

function keyOf(request: HttpRequest): string | null {
  const method = String(request?.method ?? 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return null;
  const key = request.headers?.get?.('idempotency-key')?.trim();
  if (!key || key.length < 16 || key.length > 128) return null;
  const { pathname, search } = new URL(request.url, 'https://figmark.example');
  // Signing in answers with a cookie, and must be asked afresh each time.
  if (pathname.startsWith('/api/auth/')) return null;
  return `${method} ${pathname}${search} ${key}`;
}

/** `work`, unless this person already asked for it with the same key: then its answer. */
export async function once(request: HttpRequest, work: () => Promise<HttpResponseInit>): Promise<HttpResponseInit> {
  const key = keyOf(request);
  if (!key) return work();
  const user = await (await getAuthService()).getCurrentUser(request);
  if (!user) return work();
  const repository = await getRepository();
  const id = `once-${createHash('sha256').update(`${user.id} ${key}`).digest('hex')}`;
  const mine = documentOf(id, { state: 'working', at: Date.now() });

  const there = await repository.claimSiteContent(mine);
  if (there) {
    const kept = there.data as Kept;
    if (kept.state === 'done') {
      if (kept.body === null) return refuse('already_done', 'That already went through. Refresh to see it.');
      return {
        status: kept.status,
        headers: new Headers({ 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff', 'Idempotent-Replayed': 'true' }),
        jsonBody: JSON.parse(kept.body) as unknown,
      };
    }
    const abandoned = (current: SiteContent | null) =>
      !current || ((current.data as Kept).state === 'working' && Date.now() - (current.data as Kept).at > ABANDONED_MS);
    const stillWorking = refuse('still_working', 'That is still going through. Give it a moment.');
    if (!abandoned(there)) return stillWorking;
    try {
      await repository.mutateSiteContent(id, (current) => {
        if (!abandoned(current)) throw new Taken();
        return { ...mine, createdAt: current?.createdAt ?? mine.createdAt };
      });
    } catch (err) {
      if (err instanceof Taken) return stillWorking;
      throw err;
    }
  }

  let response: HttpResponseInit | null = null;
  try {
    response = await work();
    return response;
  } finally {
    // Behind the answer. Another request with the key meanwhile is told to wait.
    const status = response?.status ?? 200;
    const after = response && status < 400
      ? repository.saveSiteContent(documentOf(id, { state: 'done', at: Date.now(), status, body: bodyOf(response) }))
      : repository.deleteSiteContent(id);
    void after.catch((err: unknown) => logWarn('An answer was not kept for a repeat of its request', err));
  }
}

function bodyOf(response: HttpResponseInit): string | null {
  const text = JSON.stringify(response.jsonBody ?? null);
  return Buffer.byteLength(text) <= MOST_KEPT_BYTES ? text : null;
}
