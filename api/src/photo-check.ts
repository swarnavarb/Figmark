import { AiUnavailable, countItems, freeAiStatus } from './free-ai.js';
import { fingerprintPixels, likeness } from './image-hash.js';
import { appendToLog, readLog, withinBudget } from './site-log.js';
import type { getRepository } from './data/index.js';
import type { Raw } from './storage/compress.js';

/**
 * A second opinion on how many items a sale photo offers, and a memory that
 * learns from every listing.
 *
 * Figmark's own scan (shared/photo-scan.ts) reads shapes; it cannot tell a
 * boxed figure's printed art, a sneaker's box or a console's controllers from
 * more things for sale. So when it sees several, this asks twice:
 *
 * 1. The memory: has this photo - this product, this packaging - been
 *    confirmed before? Sellers list the same products over and over, so a
 *    photo matching a confirmed one (by fingerprint, image-hash.ts) is
 *    answered at once, free, with no AI.
 * 2. The free AI (free-ai.ts countItems), told the seller's title and
 *    category, for any kind of item.
 *
 * Every listing is a lesson. Its case is logged - what the scan saw, what the
 * AI said, what the seller chose - and when the AI and the seller agree, or an
 * operator decides, the photo goes into the memory. The seller's word alone
 * never does: a seller calling a shelf one item to pay one fee teaches
 * nothing. The log is also the dataset for training a detector of Figmark's
 * own one day (docs: scan learning in the operations console).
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

/** What the seller finally did with a photo the scan saw several things in. */
export type SellerChoice = 'one' | 'one_override' | 'copies' | 'set' | 'pieces';

export interface PhotoCase {
  id: string;
  at: string;
  listingId: string;
  blob: string;
  category: string;
  title: string;
  /** What Figmark's scan counted, when it was sure of several; 0 when not. */
  scanFound: number;
  opinion: ItemCount | null;
  seller: SellerChoice;
}

interface Remembered {
  hash: string;
  items: number;
  same: boolean | null;
  /** Agreed by the AI and the seller, or decided by an operator (which wins). */
  by: 'agreed' | 'operator';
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

/** The confirmed photo this one is, if any: an operator's decision before an agreement, then the closest. */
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
    const same = (known: Remembered) => matches(known.hash, entry.hash);
    // An operator's decision stands against any later agreement; otherwise the newest word on a photo replaces the old.
    const overruled = entry.by === 'agreed' && list.some((known) => known.by === 'operator' && same(known));
    const entries = overruled ? list : withinBudget([...list.filter((known) => !same(known)), entry].slice(-MEMORY_MAX));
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

/**
 * A listing made from a photo the scan saw several things in: its case is
 * logged, and where the AI and the seller agree, the photo is remembered.
 */
export async function learnFromListing(repository: Repo, lesson: {
  listingId: string; blob: string; category: string; title: string; scanFound: number; seller: SellerChoice;
}): Promise<void> {
  const known = await stored(repository, lesson.blob);
  const opinion = known?.opinion ?? null;
  const at = new Date();
  const entry: PhotoCase = { id: lesson.listingId, at: at.toISOString(), ...lesson, title: lesson.title.slice(0, 160), opinion };
  await appendToLog(repository, CASES_PREFIX + day(at), 'cases', [entry], 'photo-check', CASES_TTL);
  // Only a fresh AI answer is news; one the memory gave is already known.
  if (!opinion || opinion.source !== 'ai' || !known?.hash) return;
  const sellerSaysOne = lesson.seller === 'one' || lesson.seller === 'one_override';
  const agreed = sellerSaysOne ? opinion.items === 1 : opinion.items >= 2;
  if (agreed) {
    await remember(repository, { hash: known.hash, items: opinion.items, same: opinion.same, by: 'agreed', category: lesson.category, at: at.toISOString() });
  }
}

/** An operator's decision on a photo: what the memory holds for it from now on. */
export async function learnFromOperator(repository: Repo, blob: string, raw: Raw | null, items: number, category: string): Promise<void> {
  const hash = (await stored(repository, blob))?.hash ?? (raw ? fingerprintPixels(raw) : null);
  if (!hash) return;
  await remember(repository, { hash, items: Math.max(1, items), same: null, by: 'operator', category, at: new Date().toISOString() });
}

/** For the operations console: what has been learned, and how the AI and sellers compare. */
export async function learningSummary(repository: Repo, days = 30, now = new Date()): Promise<{
  remembered: number; byOperator: number; byCategory: Record<string, number>;
  cases: number; checked: number; aiSaidOne: number; sellersAgreed: number; recent: PhotoCase[];
}> {
  const entries = await memory(repository);
  const from = CASES_PREFIX + day(new Date(now.getTime() - days * 86_400_000));
  const cases = await readLog<PhotoCase>(repository, from, CASES_PREFIX + '~', 'cases');
  const checked = cases.filter((entry) => entry.opinion);
  const byCategory: Record<string, number> = {};
  for (const entry of entries) byCategory[entry.category || 'Other'] = (byCategory[entry.category || 'Other'] ?? 0) + 1;
  return {
    remembered: entries.length,
    byOperator: entries.filter((entry) => entry.by === 'operator').length,
    byCategory,
    cases: cases.length,
    checked: checked.length,
    aiSaidOne: checked.filter((entry) => entry.opinion!.items === 1).length,
    sellersAgreed: checked.filter((entry) => (entry.seller === 'one' || entry.seller === 'one_override') === (entry.opinion!.items === 1)).length,
    recent: cases.slice(-50).reverse(),
  };
}
