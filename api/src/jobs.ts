/**
 * Work that outlives the request that asked for it.
 *
 * Telling two thousand followers about an announcement, or an email the mail
 * service refused for a minute, does not belong in somebody's button press:
 * either they wait for it, or it is lost when the instance is put away. So it
 * is written down first (`runLater`), one row in siteContent, and the row is
 * what makes it happen. The instance that wrote it starts on it straight
 * away, behind the answer; if that does not finish, the clock app does - woken
 * by the wake queue where one is set up (push-queue.ts), and every five
 * minutes regardless.
 *
 * What each kind of job does is in job-kinds.ts.
 */
import { randomUUID } from 'node:crypto';
import type { SiteContent } from '../../shared/models.js';
import type { Repository } from './data/repository.js';
import { logError, logWarn } from './log.js';
import { wakeAt } from './push-queue.js';

/**
 * Does one job, or one part of it: answers with what is left to do, or null
 * when that was all. A long job goes in parts so that one cut short carries on
 * from where it was rather than telling everybody again.
 */
export type JobWork<T> = (repository: Repository, data: T) => Promise<T | null>;

interface Job {
  kind: string;
  data: unknown;
  /** Goes at it that failed, and when the next may start. */
  tries: number;
  dueAt: number;
  /** Until when whoever has it is trusted to be working on it. */
  heldUntil: number;
}

/** Past the longest a part takes; renewed with each part. */
const HOLD_MS = 2 * 60_000;
/** Minutes to wait after each failure. After the last, the job is given up. */
const WAITS_MIN = [5, 15, 60, 240, 720];
const KEEP_SECONDS = 3 * 86_400;
const PREFIX = 'job-';
/** The character after the prefix's last: every job sorts between the two. */
const PREFIX_END = 'job.';

class NotMine extends Error {}

const row = (id: string, job: Job, before?: SiteContent): SiteContent => {
  const now = new Date().toISOString();
  return { ...before, id, data: job, updatedBy: null, createdAt: before?.createdAt ?? now, updatedAt: now, ttl: KEEP_SECONDS } as SiteContent;
};

const kinds = async (): Promise<Record<string, JobWork<never>>> => (await import('./job-kinds.js')).JOBS;

/** Write a job down and start on it without waiting. Resolves once it cannot be lost. */
export async function runLater(repository: Repository, kind: string, data: unknown): Promise<void> {
  const id = `${PREFIX}${randomUUID()}`;
  await repository.saveSiteContent(row(id, { kind, data, tries: 0, dueAt: Date.now(), heldUntil: 0 }));
  void wakeAt(new Date(Date.now() + 5_000).toISOString());
  void runJob(repository, id).catch((err: unknown) => logWarn('A job did not start; the clock will', err, { job: kind }));
}

/** Every job that is due and nobody has. Returns how many were finished. */
export async function runDueJobs(repository: Repository, now = Date.now()): Promise<number> {
  const waiting = (await repository.listSiteContentRange(PREFIX, PREFIX_END))
    .filter(({ data }) => (data as Job).dueAt <= now && (data as Job).heldUntil <= now)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let done = 0;
  for (const { id } of waiting) if (await runJob(repository, id, now)) done += 1;
  return done;
}

/** True when this finished it. */
async function runJob(repository: Repository, id: string, startedAt = Date.now()): Promise<boolean> {
  const change = (next: (job: Job) => Job) => repository.mutateSiteContent(id, (current) => {
    if (!current) throw new NotMine();
    return row(id, next(current.data as Job), current);
  });
  let hold = 0;
  let job: Job;
  try {
    job = (await change((now) => {
      if (now.dueAt > startedAt || now.heldUntil > startedAt) throw new NotMine();
      hold = Math.max(Date.now(), startedAt) + HOLD_MS;
      return { ...now, heldUntil: hold };
    })).data as Job;
  } catch (err) {
    if (err instanceof NotMine) return false;
    throw err;
  }

  /** Only while it is still ours: one that took too long may be somebody else's by now. */
  const mine = (next: (job: Job) => Job) => change((now) => {
    if (now.heldUntil !== hold) throw new NotMine();
    return next(now);
  });
  try {
    const work = (await kinds())[job.kind] as JobWork<unknown> | undefined;
    if (!work) throw new Error(`No such job: ${job.kind}`);
    for (let left = await work(repository, job.data); left !== null; left = await work(repository, left)) {
      const rest = left;
      const until = Date.now() + HOLD_MS;
      await mine((now) => ({ ...now, data: rest, heldUntil: until }));
      hold = until;
    }
    await repository.deleteSiteContent(id);
    return true;
  } catch (err) {
    if (err instanceof NotMine) return false;
    const wait = WAITS_MIN[job.tries];
    if (wait === undefined) {
      logError('A job was given up', err, { job: job.kind, tries: job.tries + 1 });
      await repository.deleteSiteContent(id);
      return false;
    }
    logWarn('A job failed and will be tried again', err, { job: job.kind, tries: job.tries + 1, minutes: wait });
    await mine((now) => ({ ...now, tries: now.tries + 1, dueAt: startedAt + wait * 60_000, heldUntil: 0 }))
      .catch((again: unknown) => { if (!(again instanceof NotMine)) throw again; });
    return false;
  }
}
