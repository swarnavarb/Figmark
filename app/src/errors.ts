/**
 * Errors in the browser, reported to the server's log so a page that breaks
 * on somebody's phone is seen by whoever runs the site. Best effort, a few a
 * minute at most, and never anything typed into a form: the message, the
 * stack and the page's path.
 */
let sent = 0;
const MAX_PER_PAGE_LOAD = 10;

/** Whether this is a piece of the app that could not be fetched, in each browser's words, rather than a fault in it. */
export function isMissingCode(error: unknown): boolean {
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i
    .test(error instanceof Error ? error.message : String(error));
}

export function reportError(kind: string, error: unknown): void {
  if (sent >= MAX_PER_PAGE_LOAD) return;
  const err = error instanceof Error ? error : new Error(String(error));
  // No signal, or a file a deploy replaced: said and tried again where it was wanted (onDemand.tsx).
  if (isMissingCode(err)) return;
  // A box that changed another's size: the browser tells it a frame later, and nothing went wrong.
  if (/^ResizeObserver loop/.test(err.message)) return;
  sent += 1;
  void fetch('/api/client-errors', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    keepalive: true,
    body: JSON.stringify({ kind, message: err.message, stack: err.stack ?? '', url: location.pathname }),
  }).catch(() => undefined);
}

export function listenForErrors(): void {
  window.addEventListener('error', (event) => reportError('error', event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => reportError('rejection', event.reason));
}
