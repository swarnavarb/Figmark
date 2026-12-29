import type { SiteContent } from '../../shared/models.js';
import type { getRepository } from './data/index.js';
import { CHUNK_BYTES, sizeOf } from './site-log.js';

/**
 * A list that only ever grows, kept as site-content documents: every platform
 * fee a shop has been charged, every loyalty reward it has given.
 *
 * Cosmos refuses any item over 2 MB, so the list carries on in `<id>.2`,
 * `<id>.3` and so on. A document with no room for the next entry is closed for
 * good before anything goes in the one after it, so of two writers adding the
 * same entry at once the second always finds the first's: they are looking in
 * the same open document. Entries already in a closed one can still change.
 *
 * Unlike the logs in `site-log.ts`, the documents are read one after another
 * by id: nearly every shop has only the first, which is one cheap read.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

export interface ChunkedList<T> {
  /** The entries as the first document has always held them, and back. */
  read: (data: Record<string, unknown> | undefined) => T[];
  write: (entries: T[]) => Record<string, unknown>;
  same: (a: T, b: T) => boolean;
}

const chunkId = (base: string, n: number) => (n === 1 ? base : `${base}.${n}`);
const dataOf = (row: SiteContent | null) => row?.data as Record<string, unknown> | undefined;
const isClosed = (row: SiteContent | null) => dataOf(row)?.closed === true;

async function chunksOf(repository: Repo, base: string): Promise<{ id: string; row: SiteContent | null }[]> {
  const out: { id: string; row: SiteContent | null }[] = [];
  for (let n = 1; ; n += 1) {
    const id = chunkId(base, n);
    const row = await repository.getSiteContent(id);
    out.push({ id, row });
    if (!isClosed(row)) return out;
  }
}

/** Every entry, oldest document first. */
export async function readChunked<T>(repository: Repo, base: string, list: ChunkedList<T>): Promise<T[]> {
  return (await chunksOf(repository, base)).flatMap(({ row }) => list.read(dataOf(row)));
}

function rewritten(id: string, current: SiteContent | null, data: Record<string, unknown>, by: string): SiteContent {
  const at = new Date().toISOString();
  return { id, data, updatedBy: by, createdAt: current?.createdAt ?? at, updatedAt: at };
}

/** Adds the entries not there yet. Says which were: of two adding the same one, only one is told it did. */
export async function addChunked<T>(repository: Repo, base: string, list: ChunkedList<T>, entries: readonly T[], by = 'system'): Promise<T[]> {
  let pending = [...entries];
  const added: T[] = [];
  for (let n = 1; pending.length > 0; n += 1) {
    const id = chunkId(base, n);
    const without = (have: readonly T[]) => pending.filter((entry) => !have.some((had) => list.same(had, entry)));
    const seen = await repository.getSiteContent(id);
    if (isClosed(seen)) {
      pending = without(list.read(dataOf(seen)));
      continue;
    }
    // Set again on every attempt: only the one that was written counts.
    let taken: T[] = [];
    let left: T[] = [];
    await repository.mutateSiteContent(id, (current) => {
      const have = list.read(dataOf(current));
      const fresh = without(have);
      taken = [];
      if (!isClosed(current)) {
        let size = sizeOf(dataOf(current) ?? {});
        for (const entry of fresh) {
          size += sizeOf(entry) + 1;
          // An empty document takes one entry however large it is, so nothing is ever left over for good.
          if (size > CHUNK_BYTES && have.length + taken.length > 0) break;
          taken.push(entry);
        }
      }
      left = fresh.slice(taken.length);
      const closed = isClosed(current) || left.length > 0;
      return rewritten(id, current, { ...list.write([...have, ...taken]), ...(closed ? { closed: true } : {}) }, by);
    });
    added.push(...taken);
    pending = left;
  }
  return added;
}

/**
 * Changes, or takes out (null), entries already there. Written only where
 * something in the document moves. Answers with the entries this call changed,
 * as they are now: of two making the same change, only one is told it did.
 */
export async function changeChunked<T>(
  repository: Repo, base: string, list: ChunkedList<T>, change: (entry: T) => T | null, by = 'system',
): Promise<T[]> {
  const changed: T[] = [];
  const apply = (entries: readonly T[]) => {
    const next = entries.map(change);
    const kept = (entry: T | null): entry is T => entry !== null;
    return { next: next.filter(kept), moved: next.some((entry, at) => entry !== entries[at]), news: next.filter((entry, at) => entry !== entries[at]).filter(kept) };
  };
  for (const { id, row } of await chunksOf(repository, base)) {
    if (!row || !apply(list.read(dataOf(row))).moved) continue;
    // Set again on every attempt: only the one that was written counts.
    let news: T[] = [];
    await repository.mutateSiteContent(id, (current) => {
      const done = apply(list.read(dataOf(current)));
      news = done.news;
      return rewritten(id, current, { ...list.write(done.next), ...(isClosed(current) ? { closed: true } : {}) }, by);
    });
    changed.push(...news);
  }
  return changed;
}
