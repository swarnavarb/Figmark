/**
 * Home's shelves in one request: each answer is the one its own request would
 * have got, and the filling lots are asked about together rather than one lot
 * after another.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fixtureRepository } from './fixtures.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
const require = createRequire(new URL('../api/package.json', import.meta.url));
const { HttpRequest } = require('@azure/functions');
const { useRepository } = await import(new URL('../api/dist/api/src/data/index.js', import.meta.url));
const fns = new URL('../api/dist/api/src/functions/', import.meta.url);
const { homeRoute } = await import(new URL('home-routes.js', fns));
const { dropsRoute, fillingLotsRoute } = await import(new URL('showcase-routes.js', fns));
const { shopsForYouRoute } = await import(new URL('shop-tag-routes.js', fns));
const { serviceSearchRoute } = await import(new URL('store-routes.js', fns));

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };
// The runtime's own request, whose getters a stand-in would not catch being called on the wrong object.
const req = (path, params = {}) => new HttpRequest({ method: 'GET', url: `https://figmark.example/api${path}`, params });

const store = await fixtureRepository();
let open = 0;
let most = 0;
const slow = (name) => {
  const real = store[name].bind(store);
  store[name] = async (...given) => {
    open += 1;
    most = Math.max(most, open);
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    try { return await real(...given); } finally { open -= 1; }
  };
};
slow('listListingsInLot');
slow('listOrdersForLot');
useRepository(store);

await check('each shelf is answered as its own request would be', async () => {
  const home = await homeRoute(req('/home'), ctx);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get('cache-control'), 'no-store');
  const alone = {
    '/showcase/drops': await dropsRoute(req('/showcase/drops'), ctx),
    '/showcase/lots': await fillingLotsRoute(req('/showcase/lots'), ctx),
    '/shops/for-you': await shopsForYouRoute(req('/shops/for-you'), ctx),
    '/service-search/forwarder?': await serviceSearchRoute(req('/service-search/forwarder', { kind: 'forwarder' }), ctx),
    '/service-search/artist': await serviceSearchRoute(req('/service-search/artist', { kind: 'artist' }), ctx),
  };
  assert.deepEqual(Object.keys(home.jsonBody.answers).sort(), Object.keys(alone).sort());
  for (const [path, response] of Object.entries(alone)) {
    assert.equal(response.status, 200, path);
    assert.deepEqual(home.jsonBody.answers[path], { status: 200, body: response.jsonBody }, path);
  }
  const { answers } = home.jsonBody;
  assert.ok(answers['/showcase/lots'].body.lots.length > 0, 'there are lots to compare');
  assert.ok(answers['/service-search/forwarder?'].body.routes.length > 0, 'and routes');
});

await check('a shelf that fails is that shelf\'s failure, not the page\'s', async () => {
  const real = store.listLots;
  store.listLots = async () => { throw new Error('no lots today'); };
  try {
    const { answers } = (await homeRoute(req('/home'), ctx)).jsonBody;
    assert.equal(answers['/showcase/lots'].status, 500);
    assert.equal(answers['/showcase/drops'].status, 200);
    assert.equal(answers['/service-search/artist'].status, 200);
  } finally {
    store.listLots = real;
  }
});

await check('the lots are asked about together', async () => {
  const lots = (await store.listLots()).length;
  assert.ok(lots > 1);
  most = 0;
  await fillingLotsRoute(req('/showcase/lots'), ctx);
  assert.ok(most > 2, `${most} at once`);
  assert.ok(most <= 24, `never more than twelve lots, two questions each: ${most}`);
});

console.log(`\n${passed} home checks passed`);
