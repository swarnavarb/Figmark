/**
 * How long the API takes to answer, counted on the live site.
 *
 * Every answer is counted into a handful of bands by how long it took, in this
 * copy's memory. Every few minutes a copy adds its counts to the day's
 * document, which every copy shares: counts add up across copies where
 * averages and percentiles do not. The console's health report reads the P95
 * from it - the time 95 answers in 100 beat.
 */
import type { SiteContent } from '../../shared/models.js';
import type { Repository } from './data/repository.js';
import { logInfo, logWarn } from './log.js';

/** The upper edge of each band, in milliseconds; the last band is everything slower. */
export const BANDS_MS = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 8000, 12000] as const;
/** Reads past this, and every failure and write, get a line of their own in the log. */
const SLOW_MS = 2000;
const FLUSH_EVERY_MS = 5 * 60_000;
const KEEP_DAYS = 14;
/** Too few answers to say anything about. */
const ENOUGH = 50;

export interface RouteTimes { bands: number[]; failed: number }
export type DayTimes = Record<string, RouteTimes>;

const PREFIX = 'latency-';
export const latencyDay = (now = new Date()): string => `${PREFIX}${now.toISOString().slice(0, 10)}`;

let counted: DayTimes = {};
let flushedAt = Date.now();

const empty = (): RouteTimes => ({ bands: new Array<number>(BANDS_MS.length + 1).fill(0), failed: 0 });

function add(into: DayTimes, route: string, times: RouteTimes): void {
  const row = into[route] ??= empty();
  times.bands.forEach((count, band) => { row.bands[band] = (row.bands[band] ?? 0) + count; });
  row.failed += times.failed;
}

/** One answer, once it is ready to send. */
export function answered(route: string, method: string, status: number, ms: number): void {
  const one = empty();
  const band = BANDS_MS.findIndex((edge) => ms <= edge);
  one.bands[band === -1 ? BANDS_MS.length : band] = 1;
  if (status >= 500) one.failed = 1;
  add(counted, route, one);
  if (status >= 500 || ms >= SLOW_MS || method !== 'GET') {
    const fields = { route, method, status, ms: Math.round(ms) };
    if (status >= 500) logWarn('request', undefined, fields);
    else logInfo('request', fields);
  }
}

/** Add this copy's counts to the day's, when it is time to. Behind the answer; a failure keeps them for next time. */
export async function flushTimes(repository: Repository, now = Date.now()): Promise<boolean> {
  if (now - flushedAt < FLUSH_EVERY_MS || Object.keys(counted).length === 0) return false;
  flushedAt = now;
  const mine = counted;
  counted = {};
  try {
    const at = new Date(now).toISOString();
    await repository.mutateSiteContent(latencyDay(new Date(now)), (current) => {
      const day = structuredClone((current?.data ?? {}) as DayTimes);
      for (const [route, times] of Object.entries(mine)) add(day, route, times);
      return {
        id: latencyDay(new Date(now)), data: day, createdAt: current?.createdAt ?? at, updatedAt: at, updatedBy: null, ttl: KEEP_DAYS * 86_400,
      } as SiteContent;
    });
    return true;
  } catch (err) {
    for (const [route, times] of Object.entries(mine)) add(counted, route, times);
    logWarn('Answer times were not saved', err);
    return false;
  }
}

/** The time `share` of the answers beat, to its band's upper edge; null for none. Infinity past the last band. */
export function percentile(bands: readonly number[], share = 0.95): number | null {
  const total = bands.reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  let seen = 0;
  for (let band = 0; band < bands.length; band += 1) {
    seen += bands[band]!;
    if (seen >= total * share) return BANDS_MS[band] ?? Infinity;
  }
  return Infinity;
}

export interface SpeedReport {
  answers: number;
  failed: number;
  p95: number;
  /** The routes with the slowest P95, slowest first. */
  slowest: { route: string; answers: number; p95: number }[];
}

/** Today's and yesterday's answers together, or null when there are too few to tell. */
export async function speedReport(repository: Repository, now = new Date()): Promise<SpeedReport | null> {
  const days = await Promise.all([now, new Date(now.getTime() - 86_400_000)].map((day) => repository.getSiteContent(latencyDay(day))));
  const all: DayTimes = {};
  for (const day of days) for (const [route, times] of Object.entries((day?.data ?? {}) as DayTimes)) add(all, route, times);
  const total = empty();
  const rows = Object.entries(all).map(([route, times]) => {
    times.bands.forEach((count, band) => { total.bands[band]! += count; });
    total.failed += times.failed;
    return { route, answers: times.bands.reduce((sum, count) => sum + count, 0), p95: percentile(times.bands)! };
  });
  const answers = total.bands.reduce((sum, count) => sum + count, 0);
  if (answers < ENOUGH) return null;
  return {
    answers,
    failed: total.failed,
    p95: percentile(total.bands)!,
    slowest: rows.filter((row) => row.answers >= ENOUGH / 5).sort((a, b) => b.p95 - a.p95 || b.answers - a.answers).slice(0, 3),
  };
}

/** Forget what this copy counted, for tests. */
export function forgetTimes(at = Date.now()): void {
  counted = {};
  flushedAt = at;
}
