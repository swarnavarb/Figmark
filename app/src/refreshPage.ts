/**
 * Reloading the page from a tap: PullToRefresh listens, shows its spinner and
 * reloads, so a tap and a pull look and do the same.
 */
const REFRESH = 'figmark:refresh';

/** Something written on the page and not sent yet, which a reload would lose. */
function halfWritten(): boolean {
  return document.querySelector('[data-draft]') !== null
    || [...document.querySelectorAll('textarea')].some((box) => box.value.trim() !== '' && box.value !== box.defaultValue);
}

/** Reload the page, unless that would lose what is being written or there is no connection to load it over. */
export function refreshPage(): void {
  if (navigator.onLine === false || halfWritten()) return;
  window.dispatchEvent(new Event(REFRESH));
}

/** Calls `refresh` whenever something asks for a reload. Returns the way to stop. */
export function onRefreshPage(refresh: () => void): () => void {
  window.addEventListener(REFRESH, refresh);
  return () => window.removeEventListener(REFRESH, refresh);
}
