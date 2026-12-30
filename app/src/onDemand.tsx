import { lazy, useEffect, useReducer, useState, type ComponentProps, type ComponentType, type FunctionComponent } from 'react';
import { Modal } from './components/ui';
import { isMissingCode, reportError } from './errors';
import { newerIsLive, siteAnswers } from './freshness';

/**
 * A piece of the app whose code is fetched the first time it is wanted.
 *
 * React.lazy alone throws when that fetch fails, and remembers the failure for
 * as long as the page is open: one tap with no signal took the whole app down,
 * and it stayed down after the signal came back. This says what happened where
 * the piece would have been, and fetches it again - by itself once the phone
 * is back online, or when asked.
 *
 * Many browsers never fetch a file again once it has failed: from then on
 * asking fails on the spot, and only loading the page afresh helps. A screen
 * does that by itself, having nothing typed on it to lose. A box or a part has
 * a page around it that may, so with no signal its code is not even asked for.
 *
 * What stands in for it depends on what it is: a whole `screen`, a `part` of
 * one, a `box` over it (which has to be closable), or something nobody asked
 * for by name, which stays away `quiet`ly.
 */
type Kind = 'screen' | 'part' | 'box' | 'quiet';

export function onDemand<C extends ComponentType<any>>(load: () => PromiseLike<C>, as: Kind): FunctionComponent<ComponentProps<C>> {
  const shown = new Set<() => void>();
  let failures = 0;
  let missing = false;

  const fetched = () => lazy(() => {
    missing = as !== 'screen' && !navigator.onLine;
    if (missing) return Promise.resolve({ default: Missing as ComponentType<any> });
    const code = load();
    // Handed on as it comes: a screen already here answers on the spot (screenCode).
    return {
      then: (done: (module: { default: ComponentType<any> }) => unknown) => code.then(
        (found) => { failures = 0; done({ default: found }); },
        (error: unknown) => {
          failures += 1;
          missing = true;
          if (!isMissingCode(error)) reportError('load', error);
          done({ default: Missing });
        },
      ),
    } as unknown as Promise<{ default: ComponentType<any> }>;
  });

  let Now = fetched();
  const again = () => {
    restyle();
    Now = fetched();
    for (const redraw of shown) redraw();
  };

  function Missing({ onClose }: { onClose?: () => void }) {
    const [closed, close] = useReducer(() => true, false);
    const online = useOnline();
    // Failed twice: remembered by the browser, or taken away by a new version.
    // Both need the page loaded afresh.
    const stuck = online && failures > 1;

    useEffect(() => {
      window.addEventListener('online', again);
      return () => window.removeEventListener('online', again);
    }, []);

    // React keeps this one up through a try that fails too, so each failure is looked at anew.
    const tries = failures;
    useEffect(() => {
      if (as !== 'screen' || !online) return undefined;
      let timer = 0;
      let here = true;
      // "Online" is only that there is a network: the site itself has to answer first.
      const look = async () => {
        const answers = await siteAnswers();
        const reload = answers && (tries > 1 || await newerIsLive());
        if (!here) return;
        if (reload) reloadOnce();
        else if (answers) again();
        else timer = window.setTimeout(() => void look(), LOOK_AGAIN_MS);
      };
      void look();
      return () => { here = false; window.clearTimeout(timer); };
    }, [online, tries]);

    if (as === 'quiet' || closed) return null;
    const said = !online ? 'It opens by itself as soon as your signal is back.'
      : stuck ? 'It could not be fetched. Reload the page to get it.'
        : 'It could not be fetched. Check your signal, then try again.';
    const retry = (
      <button type="button" className="btn" style={{ justifySelf: 'start' }} onClick={() => (stuck ? void reloadFresh() : again())}>
        {stuck ? 'Reload' : 'Try again'}
      </button>
    );
    if (as === 'box') {
      return (
        <Modal title={online ? 'This did not open' : 'You are offline'} onClose={onClose ?? close}>
          <div className="stack" role="alert">
            <p className="muted" style={{ margin: 0 }}>{said}</p>
            {retry}
          </div>
        </Modal>
      );
    }
    if (as === 'part') {
      return (
        <div className="notice stack" role="alert">
          <p style={{ margin: 0 }}><b>{online ? 'This part did not load.' : 'You are offline.'}</b> {said}</p>
          {retry}
        </div>
      );
    }
    return (
      <main className="page stack" role="alert">
        <h1>{online ? 'This screen did not load' : 'You are offline'}</h1>
        <p className="muted">{said}</p>
        {retry}
      </main>
    );
  }

  return function OnDemand(props) {
    const [, redraw] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      shown.add(redraw);
      return () => {
        shown.delete(redraw);
        // Left while it was missing: the next visit asks afresh.
        if (missing && shown.size === 0) {
          restyle();
          Now = fetched();
        }
      };
    }, []);
    return <Now {...(props as any)} />;
  };
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const look = () => setOnline(navigator.onLine);
    window.addEventListener('online', look);
    window.addEventListener('offline', look);
    return () => {
      window.removeEventListener('online', look);
      window.removeEventListener('offline', look);
    };
  }, []);
  return online;
}

/**
 * A stylesheet that failed is not asked for a second time with its code, which
 * would then draw unstyled. Each one that never arrived is asked for again.
 */
function restyle(): void {
  for (const link of document.querySelectorAll<HTMLLinkElement>('head link[rel="stylesheet"][href*="/assets/"]')) {
    if (link.sheet) continue;
    const fresh = link.cloneNode() as HTMLLinkElement;
    link.replaceWith(fresh);
  }
}

/** How often a screen that is missing asks whether the site answers yet. */
const LOOK_AGAIN_MS = 5_000;

const RELOADED = 'figmark.reloaded';
const RELOAD_GAP_MS = 60_000;

/** Load the page afresh, unless that was just done and did not help. */
function reloadOnce(): void {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED) ?? 0) < RELOAD_GAP_MS) return;
    sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch {
    return; // Nowhere to remember it, so nothing would stop it going round.
  }
  void reloadFresh();
}

/** Scripts that were asked for ahead and never came. */
const failed = new Set<string>();
// The build draws the first screens itself, with no page to listen on.
if (typeof document !== 'undefined') document.addEventListener('error', ({ target }) => {
  if (target instanceof HTMLLinkElement && target.rel === 'modulepreload') failed.add(target.href);
}, true);

/**
 * Reloads with the missing scripts fetched first. Safari keeps a failed one
 * through a reload, however often it is reloaded; fetched outright, it is let go.
 */
async function reloadFresh(): Promise<void> {
  const all = () => [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')].map((link) => link.href);
  const missed = failed.size > 0 ? [...failed] : all();
  await Promise.all(missed.map((address) => fetch(address, { cache: 'reload' }).catch(() => undefined)));
  location.reload();
}
