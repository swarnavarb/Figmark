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
 * seller says the photo is one item, the claim is checked - never otherwise:
 * a seller who agrees there are several is not second-guessed.
 *
 * 1. The memory: has an operator already decided this picture? Sellers reuse
 *    the same product photos, so a match (by fingerprint, image-hash.ts - the
 *    same shot, resized or recompressed) is answered at once, with no AI.
 * 2. Otherwise the free AI (free-ai.ts countItems), told the seller's title
 *    and category, for any kind of item.
 *
 * The answer is shown to the operator with the claim (a "Photo check" in the
 * reports queue), next to how often this seller's claims were wrong before.
 * Only the operator's decision is learned: the AI's guess and the seller's
 * word never are. Every claim is logged - the dataset for a detector of
 * Figmark's own one day.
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

/** What the seller did with a photo the scan saw several things in: only "1 item" is checked and logged. */
export type SellerChoice = 'one_override';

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
}

interface Remembered {
  hash: string;
  items: number;
  same: boolean | null;
  /** Decided by an operator: the only way a photo is learned. */
  by: 'operator';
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

/** The decided photo this one is, if any: the closest. */
function recall(entries: readonly Remembered[], hash: string): Remembered | null {
  let best: { entry: Remembered; score: number } | null = null;
  for (const entry of entries) {
    if (!matches(entry.hash, hash)) continue;
    const alike = likeness(entry.hash, hash)!;
    const score = alike.score;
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
    // The newest decision on a picture replaces the old.
    const entries = withinBudget([...list.filter((known) => !matches(known.hash, entry.hash)), entry].slice(-MEMORY_MAX));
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
 * A seller called a photo one item although the scan saw several: the claim
 * is logged with what the memory or the AI said of it. Nothing is learned
 * here - only an operator's decision teaches (learnFromOperator).
 */
export async function logClaim(repository: Repo, claim: {
  listingId: string; sellerId: string; blob: string; category: string; title: string; scanFound: number; opinion: ItemCount | null;
}): Promise<void> {
  const at = new Date();
  const entry: PhotoCase = { id: claim.listingId, at: at.toISOString(), ...claim, title: claim.title.slice(0, 160), seller: 'one_override' };
  await appendToLog(repository, CASES_PREFIX + day(at), 'cases', [entry], 'photo-check', CASES_TTL);
}

/** An operator's decision on a photo: what the memory holds for it from now on. */
export async function learnFromOperator(repository: Repo, blob: string, raw: Raw | null, items: number, category: string): Promise<void> {
  const hash = (await stored(repository, blob))?.hash ?? (raw ? fingerprintPixels(raw) : null);
  if (!hash) return;
  await remember(repository, { hash, items: Math.max(1, items), same: null, by: 'operator', category, at: new Date().toISOString() });
}

/** For the operations console: what has been learned, and how the AI compares with what operators decided. */
export async function learningSummary(repository: Repo, days = 30, now = new Date()): Promise<{
  remembered: number; byCategory: Record<string, number>;
  claims: number; checked: number; aiSaidOne: number; fromMemory: number; recent: PhotoCase[];
}> {
  const entries = await memory(repository);
  const from = CASES_PREFIX + day(new Date(now.getTime() - days * 86_400_000));
  const cases = await readLog<PhotoCase>(repository, from, CASES_PREFIX + '~', 'cases');
  const checked = cases.filter((entry) => entry.opinion);
  const byCategory: Record<string, number> = {};
  for (const entry of entries) byCategory[entry.category || 'Other'] = (byCategory[entry.category || 'Other'] ?? 0) + 1;
  return {
    remembered: entries.length,
    byCategory,
    claims: cases.length,
    checked: checked.length,
    aiSaidOne: checked.filter((entry) => entry.opinion!.source === 'ai' && entry.opinion!.items === 1).length,
    fromMemory: checked.filter((entry) => entry.opinion!.source === 'memory').length,
    recent: cases.slice(-50).reverse(),
  };
}
