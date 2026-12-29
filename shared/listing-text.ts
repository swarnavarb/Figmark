/** How long a listing's words may be: the same on the form and on the server. */
export const LISTING_TITLE_MAX = 160;
export const LISTING_DESCRIPTION_MAX = 5_000;
/** A shop's quick fills: how many it keeps, and how long each one's name may be. */
export const QUICK_FILLS_MAX = 100;
export const QUICK_FILL_NAME_MAX = 80;

interface Words { title?: string | null; description?: string | null }

/**
 * What is too long, in words for the seller; null when it fits. Words a
 * listing already had before there was a limit (`was`) may stay as they are.
 */
export function listingTextProblem(next: Words, was: Words | null = null): string | null {
  const over = (field: keyof Words, max: number) => {
    const words = next[field]?.trim() ?? '';
    return words.length > max && words !== was?.[field];
  };
  if (over('title', LISTING_TITLE_MAX)) return `Keep the title to ${LISTING_TITLE_MAX} characters or fewer.`;
  if (over('description', LISTING_DESCRIPTION_MAX)) return `Keep the description to ${LISTING_DESCRIPTION_MAX.toLocaleString('en-IN')} characters or fewer.`;
  return null;
}
