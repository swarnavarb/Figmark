import { createHash } from 'node:crypto';

/**
 * An id worked out from what a document is about, for things there may only be
 * one of: one review per order and writer, one rating per page and person.
 * Two requests at once then write the same document, where a random id would
 * have left two.
 */
export function stableId(prefix: string, ...about: readonly string[]): string {
  return `${prefix}_${createHash('sha256').update(JSON.stringify(about)).digest('hex').slice(0, 20)}`;
}
