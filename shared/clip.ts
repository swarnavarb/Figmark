/**
 * The first `max` characters of a line, never half an emoji.
 *
 * An emoji is two or more of what `slice` counts: cut through the middle, its
 * first half is stored and drawn as "�". A cut that lands there leaves it out,
 * with the joiner that was to tie it to the next one.
 */
export function clip<T extends string | null | undefined>(text: T, max: number): string | Exclude<T, string> {
  if (typeof text !== 'string') return text as Exclude<T, string>;
  return text.length <= max ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '').replace(/\u200D$/, '');
}
