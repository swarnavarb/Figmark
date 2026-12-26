/**
 * How long this copy of the API took to start, told on its first answers.
 *
 * Azure starts a copy when it needs one and somebody's request waits for it.
 * Nothing logs that, so the answers a copy gives in its first half minute carry
 * a Server-Timing header: `load` is reading the code, `store` is opening the
 * database, `age` is how long ago the code began to load. Durations only.
 */
const began = performance.now();
const spans: Record<'load' | 'store', number | null> = { load: null, store: null };
const TOLD_FOR_MS = 30_000;

/** The code is all in: called on the entry point's last line. */
export function codeLoaded(): void {
  spans.load ??= performance.now() - began;
}

/** Time the first opening of the store. */
export async function timedStore<T>(open: () => Promise<T>): Promise<T> {
  const from = performance.now();
  try {
    return await open();
  } finally {
    spans.store ??= performance.now() - from;
  }
}

/** The header's value while this copy is new, else null. Only where the whole API was loaded, so not in the tests. */
export function startTiming(): string | null {
  const age = performance.now() - began;
  if (spans.load === null || age > TOLD_FOR_MS) return null;
  return [...Object.entries(spans).filter(([, ms]) => ms !== null), ['age', age] as const]
    .map(([name, ms]) => `${name};dur=${Math.round(ms as number)}`).join(', ');
}
