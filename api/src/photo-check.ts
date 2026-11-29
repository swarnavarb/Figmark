import { AiUnavailable, countItems, freeAiStatus } from './free-ai.js';
import { fingerprintPixels, likeness } from './image-hash.js';
import { appendToLog, readLog, withinBudget } from './site-log.js';
import type { getRepository } from './data/index.js';
import type { Raw } from './storage/compress.js';

/**
 * Checking a seller's "it's 1 item", and learning from what operators decide.
 *
 * Figmark's own scan (shared/photo-scan.ts) reads shapes; it cannot always
 * tell a boxed figure's printed art, a sneaker's box or a console's
 * controllers from more things for sale. When it sees several things and the
 * seller says the photo is one item, the claim is checked; a seller who
 * agrees there are several is not second-guessed, only logged.
 *
 * 1. The memory: has an operator already decided this picture? Sellers reuse
 *    the same product photos, so a match (by fingerprint, image-hash.ts - the
 *    same shot, resized or recompressed) is answered at once, with no AI.
 * 2. Otherwise the free AI (free-ai.ts countItems), told the seller's title
 *    and category, for any kind of item.
 *
 * It learns on its own where the seller and Figmark agree: a photo sold as
 * several, as the scan saw, or a "1 item" the check agrees with. Where they
 * disagree, the claim goes to an operator (a "Photo check" in Reports),
 * shown next to how often this seller's claims were wrong before. Every case
 * is logged and shown to operators (Photo learning), who can correct any of
 * them or send the listing back to the seller to fix; an operator's word
 * always wins over what was learned on its own. The log is also the dataset
 * for a detector of Figmark's own one day.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

export interface ItemCount {
  /** Separate items for sale. */
  items: number;
  /** Two or more copies of one product; null when it could not say. */
  same: boolean | null;
  /** Where the answer came from. */
  source: 'memory' | 'ai';
}

/** What the seller did with a photo the scan saw several things in. */
export type SellerChoice = 'one_override' | 'pieces' | 'set' | 'copies';

/**
 * What Figmark made of it, on its own:
 * - `agreed`: the seller sold it as several, as the scan saw - learned;
 * - `accepted`: the seller said 1 item and the check agreed - one fee, learned;
 * - `review`: the seller said 1 item and the check did not agree, or could not
 *   say - one fee until an operator decides (a Photo check in Reports).
 */
export type CaseOutcome = 'agreed' | 'accepted' | 'review';

export interface PhotoCase {
  id: string;
  at: string;
  listingId: string;
  sellerId: string;
  blob: string;
  category: string;
  title: string;
  /** What Figmark's scan counted, when it was sure of several; 0 when not. */
  scanFound: number;
  opinion: ItemCount | null;
  seller: SellerChoice;
  /** How many items the seller listed: 1 for "1 item", the rows or the stock otherwise. */
  sellerCount: number;
  /** The photo's fingerprint, so what Figmark knows of it can be looked up later. */
  hash?: string | null;
  outcome: CaseOutcome;
}

interface Remembered {
  hash: string;
  items: number;
  same: boolean | null;
  /** Learned on its own (the seller and Figmark agreed), or decided by an operator - which wins. */
  by: 'auto' | 'operator';
  category: string;
  at: string;
}

const MEMORY_ID = 'photo-memory';
const OPINION_PREFIX = 'photo-opinion:';
const CASES_PREFIX = 'photo-cases-';
/** Kept long enough to learn from and to train on. */
const CASES_TTL = 365 * 86_400;
/** An opinion is wanted between scanning a photo and publishing it. */
const OPINION_TTL = 14 * 86_400;
/** The memory holds this many photos at most, newest kept. */
const MEMORY_MAX = 4_000;
/** Above this many items an answer is a shelf; it is kept as said. */
const MAX_ITEMS = 500;
/** How long the sell form waits for the AI before the scan's own reading stands. */
export const WAIT_MS = 12_000;

/* ── Test seam ─────────────────────────────────────────────────────────── */

type Asker = (image: { mimeType: string; base64: string }, hint: Hint) => Promise<string | null>;
interface Hint { title?: string; category?: string }

const freeAsker: Asker = async (image, hint) => {
  if (!freeAiStatus().scan) return null;
  try {
    return (await countItems(image, hint)).text;
  } catch (error) {
    if (error instanceof AiUnavailable) return null;
    throw error;
  }
};
let asker: Asker = freeAsker;

/** Tests: answer for the AI. `null` puts the free AI back. */
export function setItemAsker(next: Asker | null): void {
  asker = next ?? freeAsker;
  remembered = null;
}

/* ── The memory ───────────────────────────────────────────────────────── */

let remembered: { at: number; entries: Remembered[] } | null = null;
const MEMORY_TTL_MS = 60_000;

async function memory(repository: Repo): Promise<Remembered[]> {
  if (remembered && Date.now() - remembered.at < MEMORY_TTL_MS) return remembered.entries;
  const saved = await repository.getSiteContent(MEMORY_ID).catch(() => null);
  const entries = ((saved?.data as { entries?: Remembered[] } | undefined)?.entries ?? []).filter((entry) => entry && typeof entry.hash === 'string');
  remembered = { at: Date.now(), entries };
  return entries;
}

/** The known photo this one is, if any: an operator's decision before one learned on its own, then the closest. */
function recall(entries: readonly Remembered[], hash: string): Remembered | null {
  let best: { entry: Remembered; score: number } | null = null;
  for (const entry of entries) {
    if (!matches(entry.hash, hash)) continue;
    const alike = likeness(entry.hash, hash)!;
    const score = alike.score + (entry.by === 'operator' ? 1 : 0);
    if (!best || score > best.score) best = { entry, score };
  }
  return best?.entry ?? null;
}

/**
 * The same picture - resized, recompressed, screenshotted - or one so close
 * it is the same shot. Not merely the same product: three of a box in another
 * photo must not be answered with what one of it was.
 */
const CLOSE_SHOT = 0.9;
function matches(a: string, b: string): boolean {
  const alike = likeness(a, b);
  return Boolean(alike && (alike.samePhoto || (alike.sameItem && alike.score >= CLOSE_SHOT)));
}

async function remember(repository: Repo, entry: Remembered): Promise<void> {
  await repository.mutateSiteContent(MEMORY_ID, (current) => {
    const now = new Date().toISOString();
    const list = (current?.data as { entries?: Remembered[] } | undefined)?.entries ?? [];
    // An operator's decision stands against anything learned on its own; otherwise the newest word on a picture replaces the old.
    const overruled = entry.by === 'auto' && list.some((known) => known.by === 'operator' && matches(known.hash, entry.hash));
    const entries = overruled ? list : withinBudget([...list.filter((known) => !matches(known.hash, entry.hash)), entry].slice(-MEMORY_MAX));
    return { id: MEMORY_ID, data: { entries }, updatedBy: 'photo-check', createdAt: current?.createdAt ?? now, updatedAt: now };
  });
  remembered = null;
}

/* ── One photo's opinion ──────────────────────────────────────────────── */

interface StoredOpinion { opinion: ItemCount | null; hash: string | null }

async function stored(repository: Repo, blob: string): Promise<StoredOpinion | null> {
  const saved = await repository.getSiteContent(OPINION_PREFIX + blob).catch(() => null);
  return (saved?.data as StoredOpinion | undefined) ?? null;
}

async function store(repository: Repo, blob: string, value: StoredOpinion): Promise<void> {
  const now = new Date().toISOString();
  await repository.saveSiteContent({ id: OPINION_PREFIX + blob, data: value, updatedBy: 'photo-check', createdAt: now, updatedAt: now, ttl: OPINION_TTL })
    .catch(() => undefined);
}

/** Read an AI's answer: {"items": n, "same": bool}. Anything else is no answer. */
export function readCount(text: string | null): Omit<ItemCount, 'source'> | null {
  if (!text) return null;
  const json = /\{[\s\S]*\}/.exec(text)?.[0];
  if (!json) return null;
  try {
    const value = JSON.parse(json) as { items?: unknown; same?: unknown };
    const items = Math.round(Number(value.items));
    if (!Number.isFinite(items) || items < 1 || items > MAX_ITEMS) return null;
    return { items, same: items >= 2 && typeof value.same === 'boolean' ? value.same : null };
  } catch {
    return null;
  }
}

const working = new Map<string, Promise<StoredOpinion>>();

/**
 * How many items the photo offers, by the memory or the AI; null when neither
 * can say (no free AI, its budget spent, an unreadable answer). Asked once
 * per photo: the answer is kept for the publish that follows.
 */
export async function secondOpinion(
  repository: Repo, blob: string, photo: { bytes: Uint8Array; contentType: string; raw: Raw | null }, hint: Hint,
): Promise<ItemCount | null> {
  const known = await stored(repository, blob);
  if (known) return known.opinion;
  const running = working.get(blob);
  if (running) return (await running).opinion;
  const work = (async (): Promise<StoredOpinion> => {
    const hash = photo.raw ? fingerprintPixels(photo.raw) : null;
    const match = hash ? recall(await memory(repository), hash) : null;
    if (match) {
      const value = { opinion: { items: match.items, same: match.same, source: 'memory' as const }, hash };
      await store(repository, blob, value);
      return value;
    }
    const type = /^image\/(jpeg|png|webp)$/.test(photo.contentType) ? photo.contentType : null;
    const read = type ? readCount(await asker({ mimeType: type, base64: Buffer.from(photo.bytes).toString('base64') }, hint)) : null;
    const value = { opinion: read ? { ...read, source: 'ai' as const } : null, hash };
    // No answer is not kept: tomorrow's budget may give one.
    if (read) await store(repository, blob, value);
    return value;
  })();
  working.set(blob, work);
  try {
    return (await work).opinion;
  } finally {
    working.delete(blob);
  }
}

/** The opinion already given for a photo, without asking again. */
export async function opinionOf(repository: Repo, blob: string): Promise<ItemCount | null> {
  return (await stored(repository, blob))?.opinion ?? null;
}

/** `secondOpinion`, or null once `ms` have passed (it carries on, and is kept for publishing). */
export async function opinionWithin(ms: number, ask: Promise<ItemCount | null>): Promise<ItemCount | null> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    return await Promise.race([ask.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

/* ── Learning ─────────────────────────────────────────────────────────── */

const day = (at: Date) => at.toISOString().slice(0, 10);

/** The fingerprint of a photo: the one kept with its check, or read from its pixels. */
async function hashOf(repository: Repo, blob: string, raw: Raw | null): Promise<string | null> {
  return (await stored(repository, blob))?.hash ?? (raw ? fingerprintPixels(raw) : null);
}

/**
 * A listing made from a photo the scan saw several things in, whatever the
 * seller made of it: logged for the operations console, and learned when
 * the seller and Figmark agree (`agreed`, `accepted`). A `review` is learned
 * only once an operator decides it.
 */
export async function logCase(repository: Repo, lesson: Omit<PhotoCase, 'id' | 'at' | 'hash'>, raw: Raw | null): Promise<void> {
  const at = new Date();
  const hash = await hashOf(repository, lesson.blob, raw);
  const entry: PhotoCase = { id: lesson.listingId, at: at.toISOString(), ...lesson, title: lesson.title.slice(0, 160), hash };
  await appendToLog(repository, CASES_PREFIX + day(at), 'cases', [entry], 'photo-check', CASES_TTL);
  if (lesson.outcome === 'review') return;
  // Already known from memory: nothing new.
  if (lesson.opinion?.source === 'memory') return;
  if (!hash) return;
  const items = lesson.outcome === 'accepted' ? 1 : Math.max(2, lesson.sellerCount, lesson.scanFound);
  await remember(repository, { hash, items, same: lesson.seller === 'copies' ? true : null, by: 'auto', category: lesson.category, at: at.toISOString() });
}

/** An operator's decision on a photo: what the memory holds for it from now on, over anything learned on its own. */
export async function learnFromOperator(repository: Repo, blob: string, raw: Raw | null, items: number, category: string): Promise<void> {
  const hash = await hashOf(repository, blob, raw);
  if (!hash) return;
  await remember(repository, { hash, items: Math.max(1, items), same: null, by: 'operator', category, at: new Date().toISOString() });
}

/** What the memory holds for a photo now, if anything: by its fingerprint when known, else read from it. */
export async function knownFor(repository: Repo, blob: string, raw: Raw | null, known: string | null = null): Promise<{ items: number; by: 'auto' | 'operator' } | null> {
  const hash = known ?? await hashOf(repository, blob, raw);
  const match = hash ? recall(await memory(repository), hash) : null;
  return match ? { items: match.items, by: match.by } : null;
}

/** For the operations console: every case of the last `days`, newest first, and what has been learned. */
export async function learningSummary(repository: Repo, days = 30, now = new Date()): Promise<{
  remembered: number; byOperator: number; byCategory: Record<string, number>;
  cases: number; agreed: number; accepted: number; review: number; recent: PhotoCase[];
}> {
  const entries = await memory(repository);
  const from = CASES_PREFIX + day(new Date(now.getTime() - days * 86_400_000));
  const cases = await readLog<PhotoCase>(repository, from, CASES_PREFIX + '~', 'cases');
  const byCategory: Record<string, number> = {};
  for (const entry of entries) byCategory[entry.category || 'Other'] = (byCategory[entry.category || 'Other'] ?? 0) + 1;
  const count = (outcome: CaseOutcome) => cases.filter((entry) => entry.outcome === outcome).length;
  return {
    remembered: entries.length,
    byOperator: entries.filter((entry) => entry.by === 'operator').length,
    byCategory,
    cases: cases.length,
    agreed: count('agreed'),
    accepted: count('accepted'),
    review: count('review'),
    recent: cases.slice(-100).reverse(),
  };
}
