import { moderationIndex, type ContentReport } from '../../shared/moderation.js';
import type { Post, SiteContent } from '../../shared/models.js';
import { StaleWriteError } from './data/concurrency.js';
import type { getRepository } from './data/index.js';
import { DNA_PREFIX } from '../../shared/dna.js';
import { logWarn } from './log.js';
import { CHUNK_BYTES, sizeOf } from './site-log.js';

/**
 * Where content reports are kept: site-content documents, like the Learn guide
 * and the settings.
 *
 * The database is at its container ceiling, and the queue is small and read
 * whole - by the console, and by the three screens that draw reviews and
 * comments - so it is one document until that is full (Cosmos refuses any item
 * over 2 MB). It then carries on in `content-reports.2`, `.3` and so on: a full
 * one is closed, and new reports only ever go in the last. Nobody can fill it
 * and so stop everybody else from reporting.
 *
 * Decided reports are trimmed oldest-first once there are too many to keep; an
 * open one, a removal and a validation never are.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

export const REPORTS_ID = 'content-reports';
const KEEP = 2_000;

const reportsId = (n: number) => (n === 1 ? REPORTS_ID : `${REPORTS_ID}.${n}`);
const reportsIn = (row: SiteContent | null): ContentReport[] => {
  const data = row?.data as { reports?: ContentReport[] } | undefined;
  return Array.isArray(data?.reports) ? data.reports : [];
};
const isClosed = (row: SiteContent | null) => (row?.data as { closed?: boolean } | undefined)?.closed === true;

/** The full documents, and which one is open. The open one is always there to be asked for, written yet or not. */
async function reportDocs(repository: Repo): Promise<{ closed: { id: string; reports: ContentReport[] }[]; open: { id: string; reports: ContentReport[] } }> {
  const closed: { id: string; reports: ContentReport[] }[] = [];
  for (let n = 1; ; n += 1) {
    const doc = await repository.getSiteContent(reportsId(n));
    const found = { id: reportsId(n), reports: reportsIn(doc) };
    if (!isClosed(doc)) return { closed, open: found };
    closed.push(found);
  }
}

export async function loadReports(repository: Repo): Promise<ContentReport[]> {
  const { closed, open } = await reportDocs(repository);
  return [...closed.flatMap((doc) => doc.reports), ...open.reports];
}

/**
 * Changes the reports: `change` is given them as they are now and hands back
 * how they should be, or the same list when there is nothing to do. It runs
 * again if somebody else's report or decision got in first, so a report filed
 * at the same moment is never dropped, nor a decision undone.
 *
 * A product review taken down or put back moves the stars on its product's cards.
 */
export async function changeReports(
  repository: Repo, by: string, change: (reports: ContentReport[]) => ContentReport[],
): Promise<void> {
  const products = await writeReports(repository, by, change);
  indexCache.delete(repository);
  if (products.size === 0) return;
  const { rescoreDna } = await import('./functions/dna-reviews.js');
  for (const id of products) {
    await rescoreDna(repository, id).catch((err: unknown) => logWarn('A product\'s stars were not counted again', err, { dna: id }));
  }
}

const written = (id: string, current: SiteContent | null, data: { reports: ContentReport[]; closed?: true }, by: string): SiteContent => {
  const now = new Date().toISOString();
  return { id, data, updatedBy: by, createdAt: current?.createdAt ?? now, updatedAt: now };
};

/**
 * One change over all the documents. It is worked out inside the write of the
 * open one, which is where every new report goes, so two people reporting the
 * same thing at once are still told apart. What it changes in a full one is
 * written there after, and refused if somebody else decided that report first.
 */
async function writeReports(repository: Repo, by: string, change: (reports: ContentReport[]) => ContentReport[]): Promise<Set<string>> {
  for (;;) {
    const { closed, open } = await reportDocs(repository);
    const older = closed.flatMap((doc) => doc.reports);
    // Set again on every attempt: only the one that was written counts.
    let before: ContentReport[] = [];
    let after: ContentReport[] = [];
    let full = false;
    await repository.mutateSiteContent(open.id, (current) => {
      const here = reportsIn(current);
      before = [...older, ...here];
      after = before;
      full = true;
      // Closed since it was read: start again, with the one after it.
      if (isClosed(current)) return current!;
      after = trimmed(change(before));
      const elsewhere = new Set(older.map((report) => report.id));
      const next = after.filter((report) => !elsewhere.has(report.id));
      full = next.length > here.length && here.length > 0 && sizeOf(next) > CHUNK_BYTES;
      return written(open.id, current, full ? { reports: here, closed: true } : { reports: next }, by);
    });
    if (full) continue;

    const left = new Map(after.map((report) => [report.id, report]));
    for (const doc of closed) {
      const moved = new Map(doc.reports.filter((report) => left.get(report.id) !== report).map((report) => [report.id, JSON.stringify(report)]));
      if (moved.size === 0) continue;
      await repository.mutateSiteContent(doc.id, (current) => {
        const reports = reportsIn(current).flatMap((report) => {
          if (!moved.has(report.id)) return [report];
          if (JSON.stringify(report) !== moved.get(report.id)) throw new StaleWriteError('Somebody else just decided that report. Reload to see it.');
          return left.get(report.id) ?? [];
        });
        return written(doc.id, current, { reports, closed: true }, by);
      });
    }
    return productsMoved(before, after);
  }
}

/** The products with a review that is down in one of these and up in the other. */
function productsMoved(before: ContentReport[], after: ContentReport[]): Set<string> {
  const reviews = (reports: ContentReport[]) => reports.filter((report) => report.targetType === 'store_review' && report.parentId?.startsWith(DNA_PREFIX));
  const had = reviews(before);
  const has = reviews(after);
  if (had.length + has.length === 0) return new Set();
  const [was, is] = [moderationIndex(had), moderationIndex(has)];
  return new Set([...had, ...has]
    .filter((report) => was.isRemoved('store_review', report.targetId) !== is.isRemoved('store_review', report.targetId))
    .map((report) => report.parentId.slice(DNA_PREFIX.length)));
}

/** The reports with the oldest that came to nothing dropped, once there are too many to keep. */
function trimmed(reports: ContentReport[]): ContentReport[] {
  let kept = reports;
  if (kept.length > KEEP) {
    // Open reports and standing decisions (removed / validated) are never the
    // ones dropped; the oldest settled-without-effect ones go first.
    const disposable = kept
      .filter((report) => report.status === 'kept' || report.status === 'declined')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const drop = new Set(disposable.slice(0, kept.length - KEEP).map((report) => report.id));
    kept = kept.filter((report) => !drop.has(report.id));
  }
  return kept;
}

/**
 * How long one instance reuses the index before reading the reports again.
 *
 * Every feed load, reaction and comment needs it, and it is one document read
 * whole. A decision made on this instance clears it at once (see
 * `changeReports`); one made on another shows here within this long.
 */
const INDEX_TTL_MS = 10_000;
type Index = ReturnType<typeof moderationIndex> & {
  /** The account is suspended, so its shop and what it posted are out of sight. */
  isSuspended: (userId: string) => boolean;
  /** Nobody may be shown this post: it was taken down, or whoever it speaks for is suspended. */
  hides: (post: Pick<Post, 'id' | 'channel' | 'channelId' | 'authorId'>) => boolean;
};
const indexCache = new WeakMap<object, { at: number; index: Promise<Index> }>();

const SUSPENDED_ID = 'suspended-accounts';

/** Every suspended account, so a feed can leave them out without reading each author. */
export async function loadSuspendedIds(repository: Repo): Promise<string[]> {
  const data = (await repository.getSiteContent(SUSPENDED_ID))?.data as { ids?: string[] } | undefined;
  return Array.isArray(data?.ids) ? data.ids : [];
}

export async function saveSuspended(repository: Repo, by: string, change: (ids: string[]) => string[]): Promise<void> {
  await repository.mutateSiteContent(SUSPENDED_ID, (current) => {
    const ids = (current?.data as { ids?: string[] } | undefined)?.ids ?? [];
    const now = new Date().toISOString();
    return { id: SUSPENDED_ID, data: { ids: [...new Set(change(ids))] }, updatedBy: by, createdAt: current?.createdAt ?? now, updatedAt: now };
  });
  indexCache.delete(repository);
}

async function readIndex(repository: Repo): Promise<Index> {
  const [reports, ids] = await Promise.all([loadReports(repository), loadSuspendedIds(repository)]);
  const index = moderationIndex(reports);
  const suspended = new Set(ids);
  return {
    ...index,
    isSuspended: (userId) => suspended.has(userId),
    hides: (post) => suspended.has(post.channelId) || suspended.has(post.authorId)
      || index.isRemoved(post.channel === 'forum' ? 'forum_post' : 'post', post.id),
  };
}

/** The index the review and comment readers use to hide and mark content. */
export async function moderation(repository: Repo) {
  const cached = indexCache.get(repository);
  if (cached && Date.now() - cached.at < INDEX_TTL_MS) return cached.index;
  const index = readIndex(repository);
  indexCache.set(repository, { at: Date.now(), index });
  // A failed read is not kept: the next caller tries again.
  index.catch(() => indexCache.delete(repository));
  return index;
}
