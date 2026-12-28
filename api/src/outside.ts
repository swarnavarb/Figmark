/**
 * Asking somebody else's service, with a circuit breaker.
 *
 * A service that is down is usually down for a while, and every request that
 * asked it waited out the whole timeout to find that out again: twenty-odd
 * seconds of a sign-up, for three email services. So after a few failures in a
 * row a service is not asked for half a minute; the caller is told at once and
 * does what it does for any failure. Then one request tries it, and the rest
 * follow only if that one gets an answer.
 *
 * A failure is no answer, or a 5xx. A refusal (a bad key, a used-up quota) is
 * a service that is working. Each copy of the API keeps its own count.
 */
import { logWarn } from './log.js';

const FAILURES = 3;
const REST_MS = 30_000;

interface Circuit { failures: number; until: number; trying: boolean }
const circuits = new Map<string, Circuit>();

export class ServiceRestingError extends Error {
  constructor(service: string) {
    super(`${service} is not answering, so it was not asked`);
    this.name = 'ServiceRestingError';
  }
}

/** Whether `service` would be refused right now, for a caller with work to skip before asking. */
export function isResting(service: string, now = Date.now()): boolean {
  const circuit = circuits.get(service);
  return Boolean(circuit && circuit.failures >= FAILURES && (circuit.trying || now < circuit.until));
}

/** fetch, given up on after `timeoutMs`. Throws ServiceRestingError without asking while the service rests. */
export async function askOutside(service: string, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  if (isResting(service)) throw new ServiceRestingError(service);
  const circuit = circuits.get(service) ?? { failures: 0, until: 0, trying: false };
  circuits.set(service, circuit);
  const trial = circuit.failures >= FAILURES;
  if (trial) circuit.trying = true;
  const failed = (why: string) => {
    circuit.failures += 1;
    if (circuit.failures < FAILURES) return;
    circuit.until = Date.now() + REST_MS;
    if (circuit.failures === FAILURES) logWarn('An outside service is not answering and is left alone for a while', undefined, { service, why });
  };
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (response.status >= 500) failed(String(response.status));
    else circuit.failures = 0;
    return response;
  } catch (err) {
    failed(err instanceof Error ? err.name : 'unknown');
    throw err;
  } finally {
    if (trial) circuit.trying = false;
  }
}

/** Every service is asked again, for tests. */
export function forgetCircuits(): void {
  circuits.clear();
}
