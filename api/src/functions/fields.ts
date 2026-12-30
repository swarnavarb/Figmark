import { clip } from '../../../shared/clip.js';
import type { HttpRequest } from '@azure/functions';

/* What a request sent, read safely: one place, so every route trims, caps and rounds the same way. */

/** Words, trimmed and no longer than `max`; anything else is an empty string. */
export const text = (value: unknown, max: number): string => (typeof value === 'string' ? clip(value.trim(), max) : '');

/** An amount in paise: a whole number from nothing up to `max`. */
export const money = (value: unknown, max = 1_000_000_000): number => {
  const amount = Math.round(Number(value));
  return Number.isFinite(amount) && amount > 0 ? Math.min(amount, max) : 0;
};

/** The body as JSON, or undefined when it is missing or not JSON. */
export async function jsonBody(request: HttpRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** The body as an object of fields; empty when it is anything else. */
export async function bodyFields(request: HttpRequest): Promise<Record<string, unknown>> {
  const body = await jsonBody(request);
  return body && typeof body === 'object' ? body as Record<string, unknown> : {};
}
