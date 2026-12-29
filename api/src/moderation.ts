import { moderationIndex, type ContentReport } from '../../shared/moderation.js';
import type { Post } from '../../shared/models.js';
import type { getRepository } from './data/index.js';
import { DNA_PREFIX } from '../../shared/dna.js';
import { logWarn } from './log.js';
import { DOC_BUDGET_BYTES, sizeOf } from './site-log.js';

/**
 * Where content reports are kept: one site-content document, like the Learn
 * guide and the settings.
 *
 * The database is at its container ceiling, and the queue is small and read
 * whole - by the console, and by the three screens that draw reviews and
 * comments - so one document is the right size for it. Decided reports are
 * trimmed oldest-first once there are too many to keep; a removal or a
 * validation stays in force because the most recent decision per item is
 * always among those kept.
 */
type Repo = Awaited<ReturnType<typeof getRepository>>;

export const REPORTS_ID = 'content-reports';
const KEEP = 2_000;

export async function loadReports(repository: Repo): Promise<ContentReport[]> {
  const saved = await repository.getSiteContent(REPORTS_ID);
  const data = saved?.data as { reports?: ContentReport[] } | undefined;
  return Array.isArray(data?.reports) ? data!.reports : [];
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
  let products = new Set<string>();
  await repository.mutateSiteContent(REPORTS_ID, (current) => {
    const data = current?.data as { reports?: ContentReport[] } | undefined;
    const reports = Array.isArray(data?.reports) ? data.reports : [];
    const now = new Date().toISOString();
    const next = trimmed(change(reports));
    products = productsMoved(reports, next);
    return {
      id: REPORTS_ID,
      data: { reports: next },
      updatedBy: by,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
  });
  indexCache.delete(repository);
  if (products.size === 0) return;
  const { rescoreDna } = await import('./functions/dna-reviews.js');
  for (const id of products) {
    await rescoreDna(repository, id).catch((err: unknown) => logWarn('A product\'s stars were not counted again', err, { dna: id }));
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
  // The count alone does not bound the document: long report notes could
  // still push it toward Cosmos's 2 MB item limit. The same disposable ones go
  // first, oldest first, until it fits.
  if (sizeOf(kept) > DOC_BUDGET_BYTES) {
    const disposable = kept
      .filter((report) => report.status === 'kept' || report.status === 'declined')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const drop = new Set<string>();
    let size = sizeOf(kept);
    for (const report of disposable) {
      if (size <= DOC_BUDGET_BYTES) break;
      drop.add(report.id);
      size -= sizeOf(report) + 1;
    }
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
