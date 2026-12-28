/**
 * Pressing twice does a thing once: requests that carry an Idempotency-Key.
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();
const api = new URL('../api/dist/api/src/', import.meta.url);
const { getRepository } = await import(new URL('data/index.js', api));
const { error, handler, json } = await import(new URL('functions/http.js', api));
const repository = await getRepository();

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };
const KEY = 'a1b2c3d4-0000-4000-8000-00000000000';
let nth = 0;
const freshKey = () => `${KEY}${nth++}`;
const settled = () => new Promise((resolve) => { setTimeout(resolve, 10); });

const req = (headers, key, path = '/api/orders', method = 'POST') => ({
  method, url: `https://figmark.example${path}`, headers: new Headers({ ...headers, ...(key ? { 'idempotency-key': key } : {}) }),
  query: new URLSearchParams(), params: {}, json: async () => ({}),
});
const ctx = { log() {}, warn() {}, error() {} };
const { loginRoute } = await import(new URL('functions/auth-routes.js', api));
const signIn = async (identifier) => {
  const session = await loginRoute({ ...req({}, null, '/api/auth/login'), json: async () => ({ identifier, password: 'figmark123' }) }, ctx);
  assert.equal(session.status, 200);
  return { authorization: `Bearer ${session.jsonBody.token}` };
};
const ada = await signIn('demo@figmark.in');
const kaiju = await signIn('meera@figmark.in');

/** A route that makes one thing each time it is asked. */
let made = 0;
let answers = () => json(201, { id: made });
let takes = 0;
const make = handler(async () => {
  if (takes) await new Promise((resolve) => { setTimeout(resolve, takes); });
  made += 1;
  return answers();
});

await check('the same key again is given the first answer, and nothing more is made', async () => {
  const key = freshKey();
  const first = await make(req(ada, key), ctx);
  await settled();
  const second = await make(req(ada, key), ctx);
  assert.equal(made, 1);
  assert.equal(second.status, 201);
  assert.deepEqual(second.jsonBody, first.jsonBody);
  assert.equal(second.headers.get('idempotent-replayed'), 'true');
});

await check('a new key, no key and too short a key each make another', async () => {
  const before = made;
  for (const key of [freshKey(), null, null, 'short', 'short']) await make(req(ada, key), ctx);
  assert.equal(made, before + 5);
});

await check('two at once: one does the work and the other is told to wait', async () => {
  const [key, before] = [freshKey(), made];
  takes = 30;
  const both = await Promise.all([make(req(ada, key), ctx), make(req(ada, key), ctx)]);
  takes = 0;
  assert.deepEqual(both.map((one) => one.status).sort(), [201, 409]);
  assert.equal(both.find((one) => one.status === 409).jsonBody.error, 'still_working');
  assert.equal(made, before + 1);
  await settled();
  assert.equal((await make(req(ada, key), ctx)).status, 201);
  assert.equal(made, before + 1);
});

await check('a key is one person\'s and one address\'s: nobody is handed another\'s answer', async () => {
  const [key, before] = [freshKey(), made];
  await make(req(ada, key), ctx);
  await settled();
  for (const other of [req(kaiju, key), req(ada, key, '/api/listings'), req(ada, key, '/api/orders?store=x')]) {
    assert.equal((await make(other, ctx)).headers.get('idempotent-replayed'), null);
  }
  assert.equal(made, before + 4);
});

await check('a refusal and a failure are not kept: the next try is a real one', async () => {
  const key = freshKey();
  const before = made;
  answers = () => error(400, 'no', 'No.');
  assert.equal((await make(req(ada, key), ctx)).status, 400);
  await settled();
  answers = () => { throw new Error('store away'); };
  const quiet = console.error;
  console.error = () => {};
  try { assert.equal((await make(req(ada, key), ctx)).status, 500); } finally { console.error = quiet; }
  await settled();
  answers = () => json(201, { id: made });
  assert.equal((await make(req(ada, key), ctx)).status, 201);
  assert.equal(made, before + 3);
});

await check('one whose worker died is taken over after a minute, by one request only', async () => {
  const [key, before, now] = [freshKey(), made, Date.now];
  answers = () => new Promise(() => {});
  void make(req(ada, key), ctx);
  await settled();
  answers = () => json(201, { id: made });
  assert.equal((await make(req(ada, key), ctx)).status, 409);
  Date.now = () => now() + 61_000;
  try {
    const both = await Promise.all([make(req(ada, key), ctx), make(req(ada, key), ctx)]);
    assert.deepEqual(both.map((one) => one.status).sort(), [201, 409]);
  } finally { Date.now = now; }
  assert.equal(made, before + 2);
});

await check('an answer too big to keep still is not done twice', async () => {
  const [key, before] = [freshKey(), made];
  answers = () => json(201, { text: 'x'.repeat(300_000) });
  await make(req(ada, key), ctx);
  await settled();
  const again = await make(req(ada, key), ctx);
  assert.equal(again.jsonBody.error, 'already_done');
  assert.equal(made, before + 1);
  answers = () => json(201, { id: made });
});

await check('reads and signing in take no notice of a key, and what is kept expires', async () => {
  const [key, before] = [freshKey(), made];
  for (const path of [['/api/orders', 'GET'], ['/api/auth/login', 'POST']]) {
    await make(req(ada, key, ...path), ctx);
    await settled();
    await make(req(ada, key, ...path), ctx);
  }
  assert.equal(made, before + 4);
  const kept = await repository.listSiteContentRange('once-', 'once.');
  assert.ok(kept.length > 3 && kept.every((row) => row.ttl === 3600));
});

console.log(`\n${passed} do-it-once checks passed`);
