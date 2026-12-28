/**
 * Ask again when an answer is late, and take whichever comes first.
 *
 * Azure starts a new copy of the API when several requests land together, and
 * whoever's request is given to the new copy waits up to 12 seconds for it to
 * start, while its neighbours are answered in half a second. Asked a second
 * time, the same read almost always lands on a copy already running.
 *
 * Only for reads that a visit opens with and that are safe to send twice: not
 * an item's page, which counts a view, nor the live drops, the trending products
 * or the shops for you, which write as they are read.
 */
const OPENING_READS = new RegExp('^/api/('
  + 'bootstrap$|health$|route-words$|feed\\?|social/discover\\?(stream|lists|finds)=1'
  + '|showcase/lots$|service-search/(artist|forwarder)\\??$)');
/**
 * Longer than a busy copy takes, so a server that is only slow is not sent twice
 * the requests; far quicker than a request stuck behind a new copy is answered.
 * Running copies answer these in under a second, and in a rush within two and a
 * half; one stuck behind a new copy takes three to eight.
 */
const LATE_MS = 3000;

export function fetchOpening(url: string, init: RequestInit = {}): Promise<Response> {
  if (!OPENING_READS.test(url)) return fetch(url, init);
  return new Promise<Response>((resolve, reject) => {
    const tries: AbortController[] = [];
    let waiting = 0;
    let done = false;
    const end = (settle: () => void, winner?: AbortController) => {
      if (done) return;
      done = true;
      clearTimeout(late);
      init.signal?.removeEventListener('abort', stop);
      for (const attempt of tries) if (attempt !== winner) attempt.abort();
      settle();
    };
    const ask = (extra: RequestInit) => {
      const attempt = new AbortController();
      tries.push(attempt);
      waiting += 1;
      fetch(url, { ...init, ...extra, signal: attempt.signal }).then((response) => {
        waiting -= 1;
        // A server fault is only the answer when nothing better is on its way.
        if (response.status < 500 || !waiting) end(() => resolve(response), attempt);
      }, (error: unknown) => {
        waiting -= 1;
        if (!waiting) end(() => reject(error));
      });
    };
    // Past the browser's cache: a browser holds a second request for an address until the first is answered.
    const late = setTimeout(() => ask({ cache: 'no-store' }), LATE_MS);
    const stop = () => end(() => reject(new DOMException('Aborted', 'AbortError')));
    if (init.signal?.aborted) return stop();
    init.signal?.addEventListener('abort', stop);
    ask({});
  });
}
