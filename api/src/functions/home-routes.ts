import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions';
import { handler, json } from './http.js';
import { shopsForYouRoute } from './shop-tag-routes.js';
import { dropsRoute, fillingLotsRoute } from './showcase-routes.js';
import { serviceSearchRoute } from './store-routes.js';

/**
 * GET /api/home - the shelves Home draws around its items, in one request.
 *
 * Each used to be its own, five leaving at the same moment. Azure starts
 * another copy of the API when requests land together, and whichever of them it
 * hands to the new copy waits seconds for it to start. As with /api/bootstrap,
 * the answers are the very same handlers' answers, keyed by the path the app
 * would have asked, with their status: one that fails is that shelf's failure.
 */
type Route = (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>;

/** The request as `route` would have had it: the same caller, with the part of the path that names the service. */
const forKind = (kind: string, route: Route): Route => (request, context) => route(new Proxy(request, {
  get(target, name) {
    if (name === 'params') return { kind };
    const value: unknown = Reflect.get(target, name, target);
    return typeof value === 'function' ? value.bind(target) : value;
  },
}), context);

/** Spelled as the app asks for them (HOME_PATHS in app/src/api.ts). */
const SHELVES: [string, Route][] = [
  ['/showcase/drops', dropsRoute],
  ['/showcase/lots', fillingLotsRoute],
  ['/shops/for-you', shopsForYouRoute],
  ['/service-search/forwarder?', forKind('forwarder', serviceSearchRoute)],
  ['/service-search/artist', forKind('artist', serviceSearchRoute)],
];

async function home(request: HttpRequest, context: InvocationContext) {
  const answers: Record<string, { status: number; body: unknown }> = {};
  await Promise.all(SHELVES.map(async ([path, route]) => {
    const response = await route(request, context);
    answers[path] = { status: response.status ?? 200, body: response.jsonBody ?? null };
  }));
  const response = json(200, { answers });
  // The shops are picked for whoever is asking: never shared, never kept.
  (response.headers as Headers).set('Cache-Control', 'no-store');
  return response;
}

export const homeRoute = handler(home);

app.http('home', { authLevel: 'anonymous', methods: ['GET'], route: 'home', handler: homeRoute });
