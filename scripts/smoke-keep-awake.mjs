/**
 * The clock's request that keeps the site's API from falling asleep: which
 * site it asks, and that a site in trouble never holds up the clocks.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../api/package.json', import.meta.url));
const { keepAwake, siteAddress } = require('./dist/api/src/keep-awake.js');

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

const asked = [];
let reply = (response) => response.end('{}');
const server = createServer((request, response) => { asked.push(request.url); reply(response); });
await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
const site = `http://127.0.0.1:${server.address().port}`;
const folder = mkdtempSync(join(tmpdir(), 'figmark-awake-'));
const named = (value) => {
  const file = join(folder, 'package.json');
  writeFileSync(file, JSON.stringify(value));
  return siteAddress(file);
};

try {
  await check('the site asked is the one the deploy wrote in', () => {
    assert.equal(named({ figmarkSite: 'https://site.example/' }), 'https://site.example');
  });

  await check('with none written in, or something else, nothing is asked', async () => {
    assert.equal(named({}), null);
    assert.equal(named({ figmarkSite: '' }), null);
    assert.equal(siteAddress(join(folder, 'missing.json')), null);
    // The checked-in package.json names none: only a clock app's deploy does.
    assert.equal(siteAddress(), null);
    await keepAwake(null);
    assert.deepEqual(asked, []);
  });

  await check('it asks the API, not a page Azure serves without waking it', async () => {
    await keepAwake(site);
    assert.deepEqual(asked, ['/api/health']);
  });

  await check('a site that fails is an error, for the clock to log', async () => {
    reply = (response) => { response.statusCode = 503; response.end(); };
    await assert.rejects(keepAwake(site), /503/);
  });

  await check('a site that never answers is given up on', async () => {
    reply = () => {};
    await assert.rejects(keepAwake(site, 200), { name: 'TimeoutError' });
  });

  await check('the clock asks, and its other work is done though the site fails', async () => {
    const { app } = require('@azure/functions');
    let clock = null;
    app.timer = (name, options) => { if (name === 'clock') clock = options.handler; };
    app.http = () => undefined;
    const { MemoryRepository } = require('./dist/api/src/data/memory-repository.js');
    const { getRepository, useRepository } = require('./dist/api/src/data/index.js');
    // Any use of the store counts: which clocks are due depends on the time.
    const used = new Set();
    useRepository(new Proxy(new MemoryRepository(), {
      get(store, name) {
        const value = Reflect.get(store, name, store);
        return typeof value === 'function' ? (...given) => { used.add(name); return value.apply(store, given); } : value;
      },
    }));
    await getRepository();
    used.clear();
    require('./dist/api/src/keep-awake.js').siteAddress = () => site;
    require('./dist/api/src/clocks.js');

    asked.length = 0;
    reply = (response) => { response.statusCode = 503; response.end(); };
    const errors = [];
    await clock({}, { log() {}, error: (...words) => errors.push(words.join(' ')) });
    assert.deepEqual(asked, ['/api/health']);
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.match(errors[0], /^keep-awake failed .*503/);
    assert.ok(used.size > 3, `the other clocks ran: ${[...used]}`);
  });
} finally {
  server.closeAllConnections();
  server.close();
  rmSync(folder, { recursive: true });
}

console.log(`\n${passed} keep-awake checks passed`);
