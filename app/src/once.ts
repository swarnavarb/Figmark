/**
 * One key per thing pressed, for the requests that must not happen twice:
 * placing an order, paying, listing, posting, sending.
 *
 * The key stays with the request until the server has said yes or no. So
 * pressing again after "Could not connect", "still going through" or a server
 * error sends the same key, and if the first one did get through, the server
 * hands back its answer rather than doing it again (`api/src/once.ts`). Once
 * answered, the same thing pressed again is a new thing.
 */
const ONCE = new RegExp(`^/(${[
  'orders(/[^/]+/(claim-payment|commission|credit-apply|credit-hold|dispute|insurance|offer-credit|photos|refund-credit|refund-new|review|slip-refund|unboxing))?',
  'listings(/[^/]+/comments)?',
  'me/(addresses|customers/message|fees/pay|gifts/give|listings/batch|pro/(buy|redeem)|purchases/pay)',
  'disputes(/[^/]+/(offer|reply))?',
  'lots', 'messages/[^/]+/send', 'power-sales/new', 'reports', 'routes/new', 'templates/new', 'wants/new',
  'social/(posts(/[^/]+/[^/]+/(comments|spread))?|forums/new)',
  'service-store/[^/]+/[^/]+/(requests|quotes|quotes/send|reviews|pieces/[^/]+/buy)',
  'service-stores/forwarder/[^/]+/parcel-lots',
].join('|')})(\\?|$)`);
/** The same words sent twice are two messages, even while the first is on its way. */
const MAY_REPEAT = /^\/(messages|listings\/[^/]+\/comments|social\/posts\/[^/]+\/[^/]+\/comments)/;

interface Pressed { key: string; flying: number }
const pressed = new Map<string, Pressed>();

export interface Once {
  key: string;
  /** The server did it, or refused it. */
  answered(): void;
  /** Nothing came back, or nothing that settles it: nobody knows whether it was done. */
  lost(): void;
}

/** The key to send this request with, or null when sending it twice does no harm. */
export function onceFor(method: string, path: string, body: unknown): Once | null {
  if (method !== 'POST' || typeof body !== 'string' && body !== undefined || !ONCE.test(path)) return null;
  const what = `${path}\n${body ?? ''}`;
  const held = pressed.get(what);
  const own = held && !(held.flying > 0 && MAY_REPEAT.test(path)) ? held : { key: newKey(), flying: 0 };
  if (own !== held) pressed.set(what, own);
  own.flying += 1;
  return {
    key: own.key,
    answered() { own.flying -= 1; if (pressed.get(what) === own) pressed.delete(what); },
    lost() { own.flying -= 1; },
  };
}

async function stillWorking(response: Response): Promise<boolean> {
  if (response.status !== 409) return false;
  const said = await response.clone().json().catch(() => null) as { error?: string } | null;
  return said?.error === 'still_working';
}

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/**
 * Sends it, and once more when the connection drops: with a key that is safe,
 * and it is mostly a phone changing masts. A first one still being worked on
 * is waited for, since its answer is this one's too.
 */
export async function askOnce(ask: () => Promise<Response>, once: Once): Promise<Response> {
  try {
    let response = await ask().catch(async (error: unknown) => {
      if (navigator.onLine === false || (error instanceof DOMException && error.name === 'AbortError')) throw error;
      await pause(1500);
      return ask();
    });
    for (let tries = 0; tries < 6 && await stillWorking(response); tries += 1) {
      await pause(2000);
      response = await ask();
    }
    // A gateway gives up on a slow request the server goes on with, so an error of its own is not a no.
    if (response.status >= 500 || await stillWorking(response)) once.lost();
    else once.answered();
    return response;
  } catch (error) {
    once.lost();
    throw error;
  }
}

/** `randomUUID` is missing on a page served without https. */
function newKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
