/**
 * What the API says about its own requests: an id on every answer and in the
 * message of an unexpected failure, one JSON line for the ones worth a look,
 * and how long answers take, added up across copies into a P95.
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();
const api = new URL('../api/dist/api/src/', import.meta.url);
const { getRepository } = await import(new URL('data/index.js', api));
const { handler, json } = await import(new URL('functions/http.js', api));
const { bootstrapRoute } = await import(new URL('functions/bootstrap-routes.js', api));
const { logError, shortId } = await import(new URL('log.js', api));
const { BANDS_MS, answered, flushTimes, forgetTimes, latencyDay, percentile, speedReport } = await import(new URL('latency.js', api));
const repository = await getRepository();

let passed = 0;
const lines = [];
const real = { log: console.log, warn: console.warn, error: console.error };
const check = async (name, fn) => {
  lines.length = 0;
  for (const level of Object.keys(real)) console[level] = (...words) => lines.push([level, ...words]);
  try { await fn(); } finally { Object.assign(console, real); }
  passed += 1;
  console.log(`  ok  ${name}`);
};
const parsed = () => lines.map(([, line]) => JSON.parse(line));

const req = (method = 'GET', headers = {}) => ({ method, url: 'https://figmark.example/api/x?token=secret', headers: new Headers(headers), query: new URLSearchParams('token=secret'), params: {}, json: async () => ({ note: 'private words' }) });
const run = (invocationId, functionName = 'test-route') => ({ invocationId, functionName, log() {}, warn() {}, error() {} });
const ID = '0a1b2c3d-4e5f-4000-8000-123456789abc';

await check('every answer names its request, and a quiet read is not logged', async () => {
  const response = await handler(async () => json(200, { fine: true }))(req(), run(ID));
  assert.equal(response.headers.get('x-request-id'), ID);
  assert.deepEqual(lines, []);
});

await check('a failure is logged under the id its message gives, and nothing private is', async () => {
  const response = await handler(async () => { throw new TypeError('no such thing'); })(req(), run(ID));
  assert.equal(response.status, 500);
  assert.equal(response.headers.get('x-request-id'), ID);
  assert.match(response.jsonBody.message, /\(Ref 0a1b2c3d\)$/);
  assert.equal(shortId(ID), '0a1b2c3d');
  const [failure, request] = parsed();
  assert.equal(failure.requestId, ID);
  assert.equal(failure.level, 'error');
  assert.equal(failure.cause, 'TypeError: no such thing');
  assert.match(failure.stack, /smoke-request-log/);
  assert.deepEqual({ ...request, ms: 0 }, { level: 'warn', message: 'request', requestId: ID, route: 'test-route', method: 'GET', status: 500, ms: 0 });
  assert.ok(!JSON.stringify(lines).includes('secret') && !JSON.stringify(lines).includes('private words'));
});

await check('a write is one line; two requests at once keep their own ids', async () => {
  const route = handler(async (_request, context) => {
    await new Promise((resolve) => { setTimeout(resolve, context.invocationId === 'one' ? 20 : 5); });
    logError('noted', undefined, { by: context.invocationId });
    return json(200, {});
  });
  await Promise.all([route(req('POST'), run('one')), route(req('POST'), run('two'))]);
  const all = parsed();
  assert.equal(all.length, 4);
  for (const line of all.filter((entry) => entry.message === 'noted')) assert.equal(line.requestId, line.by);
});

await check('a route another calls is part of the one request', async () => {
  forgetTimes(0);
  const response = await bootstrapRoute(req(), run(ID, 'bootstrap'));
  assert.equal(response.status, 200);
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  const day = await repository.getSiteContent(latencyDay());
  assert.deepEqual(Object.keys(day.data), ['bootstrap']);
  assert.equal(day.data.bootstrap.bands.reduce((a, b) => a + b, 0), 1);
  await repository.deleteSiteContent(latencyDay());
});

await check('the P95 is the time ninety-five in a hundred beat', () => {
  const bands = new Array(BANDS_MS.length + 1).fill(0);
  assert.equal(percentile(bands), null);
  bands[1] = 95; bands[8] = 5;
  assert.equal(percentile(bands), 100);
  bands[8] = 6;
  assert.equal(percentile(bands), 2000);
  bands[8] = 0; bands[BANDS_MS.length] = 50;
  assert.equal(percentile(bands), Infinity);
});

await check('copies add to one day, every few minutes, and a failed save is kept for the next', async () => {
  const start = Date.now();
  forgetTimes(start);
  for (let n = 0; n < 60; n += 1) answered('feed', 'GET', 200, 400);
  assert.equal(await flushTimes(repository, start + 1000), false, 'not yet');
  const broken = { mutateSiteContent: async () => { throw new Error('store away'); } };
  assert.equal(await flushTimes(broken, start + 301_000), false);
  assert.equal(await flushTimes(repository, start + 602_000), true);
  // Another copy, slower.
  for (let n = 0; n < 40; n += 1) answered('home', 'GET', n < 2 ? 500 : 200, 2900);
  assert.equal(await flushTimes(repository, start + 903_000), true);
  const report = await speedReport(repository, new Date(start + 903_000));
  assert.equal(report.answers, 100);
  assert.equal(report.failed, 2);
  assert.equal(report.p95, 3000);
  assert.deepEqual(report.slowest.map((row) => [row.route, row.p95]), [['home', 3000], ['feed', 500]]);
});

await check('too few answers say nothing', async () => {
  assert.equal(await speedReport(repository, new Date('2020-01-01T00:00:00Z')), null);
});

console.log(`\n${passed} request log checks passed`);
