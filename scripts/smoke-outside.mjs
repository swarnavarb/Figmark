/**
 * The circuit breaker on outside services: a service that keeps failing is
 * left alone for a while, one request then tries it, and a refusal is not a
 * failure. And the database client is given a limit on each trip.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

const api = new URL('../api/dist/api/src/', import.meta.url);
const { ServiceRestingError, askOutside, forgetCircuits, isResting } = await import(new URL('outside.js', api));
const { CosmosRepository } = await import(new URL('data/cosmos-repository.js', api));

let passed = 0;
const check = async (name, fn) => {
  forgetCircuits();
  asked = 0;
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};
console.warn = () => {};

let asked = 0;
let reply = (response) => response.end('{}');
const server = createServer((_request, response) => { asked += 1; reply(response); });
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
const url = `http://127.0.0.1:${server.address().port}/`;
const ask = (service = 'a') => askOutside(service, url, {}, 100);
const status = (code) => (response) => { response.statusCode = code; response.end(); };
const realNow = Date.now;
const later = async (ms, fn) => { Date.now = () => realNow() + ms; try { await fn(); } finally { Date.now = realNow; } };

try {
  await check('three failures in a row and a service is not asked, and the caller is told at once', async () => {
    reply = status(503);
    for (let n = 0; n < 3; n += 1) assert.equal((await ask()).status, 503);
    await assert.rejects(ask(), ServiceRestingError);
    assert.equal(asked, 3);
    assert.equal(isResting('a'), true);
    assert.equal((await ask('b')).status, 503, 'another service is asked as before');
  });

  await check('no answer in time is a failure too', async () => {
    reply = () => {};
    for (let n = 0; n < 3; n += 1) await assert.rejects(ask(), { name: 'TimeoutError' });
    await assert.rejects(ask(), ServiceRestingError);
  });

  await check('a refusal is a service that is working', async () => {
    reply = status(429);
    for (let n = 0; n < 6; n += 1) assert.equal((await ask()).status, 429);
    assert.equal(asked, 6);
  });

  await check('failures with an answer between them do not add up', async () => {
    for (const code of [500, 500, 200, 500, 500]) { reply = status(code); await ask(); }
    assert.equal(isResting('a'), false);
  });

  await check('after its rest one request tries it: still down, it rests again; back, everybody asks', async () => {
    reply = status(500);
    for (let n = 0; n < 3; n += 1) await ask();
    await later(31_000, async () => {
      const both = await Promise.allSettled([ask(), ask()]);
      assert.deepEqual(both.map((one) => one.status), ['fulfilled', 'rejected']);
      assert.equal(asked, 4);
      await assert.rejects(ask(), ServiceRestingError);
    });
    await later(62_000, async () => {
      reply = status(200);
      assert.equal((await ask()).status, 200);
      await Promise.all([ask(), ask()]);
      assert.equal(asked, 7);
    });
  });

  await check('one trip to the database is given up on well inside what a request is allowed', () => {
    const { client } = new CosmosRepository({ endpoint: 'https://localhost:8081', key: 'a2V5', database: 'test' });
    assert.equal(client.clientContext.connectionPolicy.requestTimeout, 15_000);
    assert.ok(client.clientContext.connectionPolicy.retryOptions, 'the rest of the policy is the SDK\'s own');
  });
} finally {
  server.closeAllConnections();
  server.close();
}

console.log(`\n${passed} outside service checks passed`);
