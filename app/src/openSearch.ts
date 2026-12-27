/** Opens the header's search sheet from anywhere: the shell listens for it. */
const OPEN_SEARCH = 'figmark:open-search';

/** The search sheet, whose first screen offers "Search with a photo". */
export function openPhotoSearch(): void {
  window.dispatchEvent(new Event(OPEN_SEARCH));
}

/** Calls `open` whenever something asks for the search sheet. Returns the way to stop. */
export function onOpenSearch(open: () => void): () => void {
  window.addEventListener(OPEN_SEARCH, open);
  return () => window.removeEventListener(OPEN_SEARCH, open);
}
