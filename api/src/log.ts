/**
 * What the API writes to its log: one JSON object a line, so it can be
 * searched by field, each carrying the id of the request it happened in.
 *
 * The id is Azure's own for the run, which Application Insights files its
 * records under too. It goes back to the browser on every answer
 * (X-Request-Id) and the first of it is in the message of an unexpected
 * failure, so what somebody was shown can be found here.
 *
 * Never logged: a query string, a body, or who asked.
 */
import { clip } from '../../shared/clip.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

type Level = 'info' | 'warn' | 'error';
type Fields = Record<string, string | number | boolean | null | undefined>;

const current = new AsyncLocalStorage<string>();

/** This run's id, from the runtime; made up where there is no runtime. */
export function newRequestId(context: unknown): string {
  const id = (context as { invocationId?: unknown } | undefined)?.invocationId;
  return typeof id === 'string' && id ? id : randomUUID();
}

export const withRequestId = <T>(id: string, work: () => T): T => current.run(id, work);

/** The id of the request being answered, or null outside one. */
export const requestId = (): string | null => current.getStore() ?? null;

/** Short enough to read out over the phone. */
export const shortId = (id: string): string => id.replace(/-/g, '').slice(0, 8);

function causeOf(err: unknown): Fields {
  if (err === undefined) return {};
  if (!(err instanceof Error)) {
    // The database's errors are sometimes plain objects with a code and a message.
    const plain = err as { code?: unknown; message?: unknown } | null;
    if (typeof plain === 'object' && plain) return { cause: clip(String(plain.message ?? 'unknown'), 500), code: String(plain.code ?? '') || undefined };
    return { cause: clip(String(err), 500) };
  }
  const code = (err as { code?: unknown }).code;
  return {
    cause: clip(`${err.name}: ${err.message}`, 500),
    ...(code !== undefined ? { code: String(code) } : {}),
    stack: err.stack?.split('\n').slice(1, 9).map((line) => line.trim()).join(' | '),
  };
}

function line(level: Level, message: string, fields: Fields, err?: unknown): string {
  return JSON.stringify({ level, message, requestId: requestId() ?? undefined, ...fields, ...causeOf(err) });
}

/** Something went wrong that somebody should look at. */
export function logError(message: string, err?: unknown, fields: Fields = {}): void {
  console.error(line('error', message, fields, err));
}

/** Something was refused or given up on, and the request carried on. */
export function logWarn(message: string, err?: unknown, fields: Fields = {}): void {
  console.warn(line('warn', message, fields, err));
}

/**
 * One of a list a clock works through, on its own: when it fails it is logged
 * and left for the next run, and everything after it still gets its turn.
 */
export async function alone<T>(what: string, fields: Fields, work: () => Promise<T>, otherwise: T): Promise<T> {
  try {
    return await work();
  } catch (err) {
    logError(`${what}; the next run tries again`, err, fields);
    return otherwise;
  }
}

export function logInfo(message: string, fields: Fields = {}): void {
  console.log(line('info', message, fields));
}
