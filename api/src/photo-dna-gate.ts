import { clip } from '../../shared/clip.js';
import type { Post } from '../../shared/models.js';
import { isShareCaption } from '../../shared/share-captions.js';
import type { getRepository } from './data/index.js';
import { forgetPhoto } from './photo-sales.js';
import { getPhotoStore, ownPhotoName } from './storage/index.js';

/**
 * Which photos carry no Product DNA, and which staff should look at.
 *
 * Product DNA is for photos of things one can buy. A share card - "I finished
 * 1st on the leaderboard" - a screenshot or a designed graphic has nothing in
 * it to follow to a product, and numbering the medal and the letters on it as
 * "9 things" only makes the button look broken. So each photo can carry one
 * record, by its blob name:
 *
 * - `card`: posted from a share sheet, a picture Figmark drew. Never scanned.
 * - `none`: the scanner read it as holding nothing to buy.
 * - `doubt`: the scanner could not tell. DNA still shows; staff are asked.
 * - `removed`: staff deleted its Product DNA. Gone for good, everywhere.
 * - `kept`: staff turned it on, or said a doubted photo does show products.
 * - `added`: whoever posted the photo turned it on. Staff can still delete it.
 *
 * `card`, `none` and `removed` all mean the same to a reader: no button, no
 * page, nothing looked up. A photo the scan found nothing in is hidden too,
 * without a record; `kept` and `added` show it whatever the scan finds.
 * Only staff and the photo's poster turn Product DNA on, and staff overrule
 * the poster: a photo staff deleted stays deleted until staff say otherwise.
 */
export type PhotoDnaState = 'card' | 'none' | 'doubt' | 'removed' | 'kept' | 'added';

export interface PhotoDnaRecord {
  blobName: string;
  /** The photo's address, for the console to show it. */
  url: string;
  state: PhotoDnaState;
  /** Why, in a few words: the scanner's reason or the operator's. */
  why: string;
  /** The words shown with the photo and who posted it, when known. */
  about: string;
  by: string | null;
  at: string;
  /** The operator who settled it. */
  decidedBy: string | null;
}

export const PHOTO_DNA_PREFIX = 'pdna:';
/** Just past the prefix's last id, for a range read. */
export const PHOTO_DNA_END = 'pdna;';

type Repository = Awaited<ReturnType<typeof getRepository>>;

/** A photo with this state shows no Product DNA. */
export const blocksDna = (state: PhotoDnaState | undefined | null): boolean =>
  state === 'card' || state === 'none' || state === 'removed';

/**
 * Records are read on every feed screen, so they are kept a minute in
 * memory. A change made here is seen at once; one made on another instance
 * within a minute.
 */
const cache = new Map<string, { at: number; record: PhotoDnaRecord | null }>();
const CACHE_MS = 60_000;
const CACHE_MAX = 5_000;

function remember(blobName: string, record: PhotoDnaRecord | null) {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(blobName, { at: Date.now(), record });
}

export async function photoDnaRecord(repository: Repository, blobName: string): Promise<PhotoDnaRecord | null> {
  const kept = cache.get(blobName);
  if (kept && Date.now() - kept.at < CACHE_MS) return kept.record;
  const row = await repository.getSiteContent(PHOTO_DNA_PREFIX + blobName).catch(() => null);
  const record = (row?.data as PhotoDnaRecord | undefined) ?? null;
  remember(blobName, record);
  return record;
}

export async function savePhotoDna(
  repository: Repository, record: Omit<PhotoDnaRecord, 'at'> & { at?: string },
): Promise<PhotoDnaRecord> {
  const now = new Date().toISOString();
  const saved: PhotoDnaRecord = { ...record, at: record.at ?? now };
  await repository.mutateSiteContent(PHOTO_DNA_PREFIX + record.blobName, (current) => ({
    id: PHOTO_DNA_PREFIX + record.blobName,
    data: saved,
    updatedBy: record.decidedBy ?? 'photo-scan',
    createdAt: current?.createdAt ?? now,
    updatedAt: now,
  }));
  remember(record.blobName, saved);
  // Whatever was read in it is let go of, so the next look starts from this.
  if (blocksDna(saved.state)) forgetPhoto(record.blobName);
  return saved;
}

/**
 * What the scanner found, written down when it matters: a photo holding
 * nothing to buy, or one it could not tell about. A decision staff already
 * made, or a share card, is never overwritten by the scanner.
 */
export async function noteScan(
  repository: Repository, blobName: string, url: string, verdict: 'yes' | 'no' | 'doubt', why: string,
  about: string, by: string | null,
): Promise<PhotoDnaRecord | null> {
  if (verdict === 'yes') return null;
  const current = await photoDnaRecord(repository, blobName);
  if (current && current.state !== 'doubt') return current;
  const state: PhotoDnaState = verdict === 'no' ? 'none' : 'doubt';
  if (current?.state === state) return current;
  return savePhotoDna(repository, { blobName, url, state, why, about: clip(about, 300), by, decidedBy: null });
}

export async function listPhotoDna(repository: Repository): Promise<PhotoDnaRecord[]> {
  const rows = await repository.listSiteContentRange(PHOTO_DNA_PREFIX, PHOTO_DNA_END);
  return rows.map((row) => row.data as PhotoDnaRecord | null).filter((row): row is PhotoDnaRecord => Boolean(row?.blobName));
}

/** Whether this person uploaded a photo and posted it under words Figmark wrote for a share card. */
export async function postedAsCard(repository: Repository, blobName: string, by: string | null): Promise<boolean> {
  if (!by || !(await uploadedBy(blobName, by))) return false;
  for (const post of await repository.listPostsByAuthor(by)) {
    if (!isShareCaption(post.body)) continue;
    for (const url of [post.photoUrl, ...(post.photoUrls ?? [])]) if (url && (await ownPhotoName(url)) === blobName) return true;
  }
  return false;
}

/** Whether a photo is this person's own upload: putting somebody else's in a post says nothing about it. */
export async function uploadedBy(blobName: string, userId: string): Promise<boolean> {
  return (await (await getPhotoStore()).publicInfo(blobName))?.uploadedBy === userId;
}

/**
 * Whether a post is one of Figmark's own share cards - a medal, a level, an
 * invite: posted from the share sheet, or under words Figmark wrote for one.
 * Such a post is about no product. Nothing is tagged on it by itself, and only
 * staff can tag one; a photo staff turned Product DNA on for is theirs to say.
 */
export async function isCardPost(repository: Repository, post: Pick<Post, 'body' | 'photoUrl' | 'photoUrls'>): Promise<boolean> {
  const urls = [...new Set([post.photoUrl, ...(post.photoUrls ?? [])].filter((url): url is string => Boolean(url)))].slice(0, 4);
  const states = await Promise.all(urls.map(async (url) => {
    const name = await ownPhotoName(url).catch(() => null);
    return name ? (await photoDnaRecord(repository, name))?.state ?? null : null;
  }));
  if (states.includes('kept')) return false;
  return states.includes('card') || isShareCaption(post.body);
}
