/**
 * What every JSON body has to look like before a route reads it.
 *
 * Routes say what they expect with a type, which nothing holds a caller to: a
 * title sent as an object, or a body that is just `null`, used to reach the
 * first `.trim()` and answer 500 - or worse, be stored and break the page of
 * whoever opened it next. A field that is words on one route is words on all
 * of them, so the names are checked once, here, for every route there is and
 * the next one added. Each route still says what is too long or missing.
 */

/** Always words, wherever they are sent. */
const WORDS = new Set([
  'accountName', 'anythingElse', 'awb', 'badge', 'bio', 'body', 'brand', 'caption', 'carrier', 'category', 'choice', 'code', 'condition',
  'courier', 'coverUrl', 'currency', 'decision', 'description', 'destinationCountry', 'details', 'dispatchRegion', 'displayName', 'dob',
  'email', 'forwarderContact', 'forwarderName', 'handle', 'handlerCity', 'handlerContact', 'handlerHandle', 'handlerName', 'id',
  'identifier', 'itemName', 'label', 'location', 'message', 'method', 'name', 'note', 'notes', 'origin', 'originCountry', 'otp', 'own',
  'password', 'phone', 'photoUrl', 'pincode', 'preLotName', 'qrCodeUrl', 'reason', 'reasoning', 'reference', 'routeName', 'rules', 'series',
  'slug', 'storefrontName', 'supplierContact', 'supplierName', 'supplierReference', 'tagline', 'text', 'title', 'tracking',
  'trackingNumber', 'trackingReference', 'upiId', 'url', 'username', 'why',
]);

/** Always lists. */
const LISTS = new Set(['ids', 'lines', 'photos']);
/** Always lists of words. */
const WORD_LISTS = new Set(['listingIds', 'orderIds', 'photoUrls', 'tags']);

/**
 * Longer than anything a person writes here (the longest field allows a few
 * thousand characters), and far short of what would push a document past the
 * 2 MB one can be. A net under each route's own limit, not a replacement.
 */
export const WORDS_MAX = 20_000;

/** Thrown while the body is read, where a route already answers "not JSON". */
export class BodyShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BodyShapeError';
  }
}

export function checkBody<T>(body: T): T {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new BodyShapeError('Send a JSON object.');
  for (const [key, value] of Object.entries(body)) {
    if (value === null || value === undefined) continue;
    if (WORDS.has(key)) {
      if (typeof value !== 'string') throw new BodyShapeError(`"${key}" should be text.`);
      if (value.length > WORDS_MAX) throw new BodyShapeError(`"${key}" is too long.`);
    }
    if (WORD_LISTS.has(key) && !(Array.isArray(value) && value.every((entry) => typeof entry === 'string' && entry.length <= WORDS_MAX))) {
      throw new BodyShapeError(`"${key}" should be a list of text.`);
    }
    if (LISTS.has(key) && !Array.isArray(value)) throw new BodyShapeError(`"${key}" should be a list.`);
  }
  return body;
}

/** The request, with its body checked as it is read. */
export function withCheckedBody<T>(request: T): T {
  if (typeof (request as { json?: unknown } | undefined)?.json !== 'function') return request;
  return new Proxy(request as object, {
    get(target, key) {
      const value = Reflect.get(target, key, target) as unknown;
      if (key === 'json') return async () => checkBody(await (value as () => Promise<unknown>).call(target));
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as T;
}
