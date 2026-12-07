/**
 * Smoke test for the hardening behind the S5-S12 review findings.
 *
 * - Checked writes: orders, listings and users are written only if nobody else
 *   wrote them in between; disjoint changes merge, overlapping ones are refused.
 * - Sign-in throttling keyed by account *and* address, so nobody can lock
 *   somebody else out; a per-address limit on the routes.
 * - Passwords: common, personal and too-long ones refused.
 * - Sessions: "sign out everywhere", and renewal while in use.
 * - The SWA provider trusts its header only where the deployment says why.
 * - Operator actions leave an audit trail.
 *
 * Runs against the compiled API (`npm run build:api` first).
 */
import assert from 'node:assert/strict';
import { fixtures, useFixtures } from './fixtures.mjs';

const base = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', base);
const { CosmosRepository } = await import(new URL('api/src/data/cosmos-repository.js', base));
const { StaleWriteError, mergeChanges } = await import(new URL('api/src/data/concurrency.js', base));
const { toErrorResponse, json: jsonResponse } = await import(new URL('http.js', fns));
const { MemoryRepository } = await import(new URL('api/src/data/memory-repository.js', base));
const { MockAuthProvider } = await import(new URL('api/src/auth/mock-provider.js', base));
const { StaticWebAppsAuthProvider } = await import(new URL('api/src/auth/swa-provider.js', base));
const { createSessionToken, SESSION_COOKIE_NAME } = await import(new URL('api/src/auth/tokens.js', base));
const { resetRateLimits, clientIp } = await import(new URL('api/src/rate-limit.js', base));
const { codeAt, stepAt } = await import(new URL('api/src/auth/totp.js', base));
const { DEMO_EMAIL, DEMO_PASSWORD } = fixtures;
const { loginRoute, meRoute } = await import(new URL('auth-routes.js', fns));
const { adminSuspendRoute, adminAuditRoute } = await import(new URL('admin-routes.js', fns));
const { opsSettingsSaveRoute } = await import(new URL('settings-routes.js', fns));
await useFixtures();

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

/* ── Checked writes ────────────────────────────────────────────────────── */
console.log('checked writes');

/**
 * A container with etags, answering what the repository asks: point reads,
 * conditional replaces, increments, and the by-id query.
 */
function etagContainer(store) {
  let version = 0;
  const stamp = (doc) => ({ ...structuredClone(doc), _etag: `"${(version += 1)}"` });
  return {
    items: {
      query(spec) {
        return {
          async fetchAll() {
            const id = spec.parameters?.find((parameter) => parameter.name === '@id')?.value;
            const userId = spec.parameters?.find((parameter) => parameter.name === '@userId')?.value;
            const docs = [...store.values()]
              .filter((doc) => id === undefined || doc.id === id)
              .filter((doc) => userId === undefined || doc.userId === userId);
            return { resources: docs.map((doc) => structuredClone(doc)) };
          },
        };
      },
      async upsert(doc) {
        const saved = stamp(doc);
        store.set(doc.id, saved);
        return { resource: structuredClone(saved) };
      },
      async create(doc) {
        if (store.has(doc.id)) throw { code: 409 };
        const saved = stamp(doc);
        store.set(doc.id, saved);
        return { resource: structuredClone(saved) };
      },
    },
    item(id) {
      return {
        async read() {
          const doc = store.get(id);
          if (!doc) throw { code: 404 };
          return { resource: structuredClone(doc), etag: doc._etag };
        },
        async replace(doc, options = {}) {
          const current = store.get(id);
          if (!current) throw { code: 404 };
          const condition = options.accessCondition;
          if (condition?.type === 'IfMatch' && condition.condition !== current._etag) throw { code: 412 };
          const saved = stamp(doc);
          store.set(id, saved);
          return { resource: structuredClone(saved) };
        },
        async patch(operations) {
          const current = store.get(id);
          if (!current) throw { code: 404 };
          const next = structuredClone(current);
          for (const operation of operations) {
            const key = operation.path.slice(1);
            next[key] = (next[key] ?? 0) + operation.value;
          }
          const saved = stamp(next);
          store.set(id, saved);
          return { resource: structuredClone(saved) };
        },
      };
    },
  };
}

function cosmosOn(containers) {
  const repository = new CosmosRepository({ endpoint: 'https://example.invalid', key: 'stub-key', database: 'figmark' });
  repository.client.dispose?.();
  const fakes = new Map([...containers].map(([name, store]) => [name, etagContainer(store)]));
  repository.container = (name) => fakes.get(name);
  return repository;
}

const orders = new Map();
const listings = new Map();
const users = new Map();
const userParts = new Map();
const cosmos = cosmosOn(new Map([
  ['orders', orders], ['listings', listings], ['users', users], ['userParts', userParts], ['siteContent', new Map()],
]));
await cosmos.container('orders').items.create({
  id: 'ord_1', lotId: 'lot_1', listingId: 'lst_1', quantity: 1, status: 'pending', note: '', payments: [], updatedAt: '',
});
await cosmos.container('listings').items.create({
  id: 'lst_1', sellerId: 'usr_s', title: 'Old', quantityAvailable: 5, quantityMode: 'fixed', status: 'active',
  viewCount: 0, soldCount: 0, preOrder: null, updatedAt: '',
});

await check('merging takes my fields over theirs and refuses a field both changed', () => {
  const base = { id: 'x', a: 1, b: 1, c: [1] };
  assert.deepEqual(mergeChanges(base, { ...base, a: 2 }, { ...base, b: 3 }), { id: 'x', a: 2, b: 3, c: [1] });
  // Both set the same value: still a conflict - two "pay"s both marking paid is the double payment.
  assert.equal(mergeChanges(base, { ...base, c: [1, 2] }, { ...base, c: [1, 2] }), null);
});

await check('two writes to different fields of one order both land', async () => {
  const first = await cosmos.getOrder('ord_1');
  const second = await cosmos.getOrder('ord_1');
  first.status = 'confirmed';
  await cosmos.updateOrder(first);
  second.note = 'gift wrap';
  const saved = await cosmos.updateOrder(second);
  assert.equal(saved.status, 'confirmed');
  assert.equal(saved.note, 'gift wrap');
  // The caller's own object now says what was stored, etag included.
  assert.equal(second.status, 'confirmed');
  assert.equal(second._etag, orders.get('ord_1')._etag);
});

await check('two payments recorded on one order at once: the second is refused, not added', async () => {
  const first = await cosmos.getOrder('ord_1');
  const second = await cosmos.getOrder('ord_1');
  first.payments = [{ id: 'pay_a' }];
  await cosmos.updateOrder(first);
  second.payments = [{ id: 'pay_b' }];
  await assert.rejects(cosmos.updateOrder(second), StaleWriteError);
  assert.deepEqual(orders.get('ord_1').payments, [{ id: 'pay_a' }]);
  const response = toErrorResponse(new StaleWriteError(), ctx);
  assert.equal(response.status, 409);
  assert.equal(response.jsonBody.error, 'changed_meanwhile');
});

await check('a caller can write the same order twice in one request', async () => {
  const order = await cosmos.getOrder('ord_1');
  order.note = 'one';
  await cosmos.updateOrder(order);
  order.note = 'two';
  await cosmos.updateOrder(order);
  assert.equal(orders.get('ord_1').note, 'two');
});

await check('a seller\'s edit survives views counted in between', async () => {
  const listing = await cosmos.getListing('lst_1');
  await cosmos.countView(listing);
  await cosmos.countView(listing);
  listing.title = 'New';
  await cosmos.updateListing(listing);
  assert.equal(listings.get('lst_1').title, 'New');
  assert.equal(listings.get('lst_1').viewCount, 2, 'the views were kept');
});

await check('a seller\'s stale stock count does not overwrite what a buyer just took', async () => {
  const listing = await cosmos.getListing('lst_1');
  assert.equal(await cosmos.takeStock({ listingId: 'lst_1', quantity: 1 }), true);
  listing.quantityAvailable = 10;
  await assert.rejects(cosmos.updateListing(listing), StaleWriteError);
  assert.equal(listings.get('lst_1').quantityAvailable, 4);
});

await check('a stale write this instance cannot reconstruct is refused, never applied blind', async () => {
  const stale = { ...orders.get('ord_1'), _etag: '"no-such-version"', note: 'blind' };
  await assert.rejects(cosmos.updateOrder(stale), StaleWriteError);
  assert.notEqual(orders.get('ord_1').note, 'blind');
});

await check('a shared counter counts across calls, reads without creating, and takes back', async () => {
  assert.equal(await cosmos.bumpCounter('rl:test', 0, 60), 0);
  assert.equal(await cosmos.bumpCounter('rl:test', 1, 60), 1);
  assert.equal(await cosmos.bumpCounter('rl:test', 1, 60), 2);
  assert.equal(await cosmos.bumpCounter('rl:test', -1, 60), 1);
  assert.equal(await cosmos.bumpCounter('rl:test', 0, 60), 1);
});

/* ── Sign-in throttling ────────────────────────────────────────────────── */
await check('a sign-out is kept in siteContent, and one from before the move still counts', async () => {
  const siteContent = new Map();
  const legacy = new Map();
  const repository = cosmosOn(new Map([['siteContent', siteContent]]));
  // The retired `sessions` container, reached by name rather than through the schema.
  let legacyExists = true;
  let legacyThrottled = false;
  const legacyFake = etagContainer(legacy);
  repository.database = {
    container: () => ({
      ...legacyFake,
      async read() { if (!legacyExists) throw { code: 404 }; return { resource: { id: 'sessions' } }; },
      item: (id) => ({
        async read() {
          if (legacyThrottled) throw { code: 429 };
          return legacyFake.item(id).read();
        },
      }),
    }),
  };

  await repository.revokeSession('token-new', new Date(Date.now() + 60_000));
  assert.ok([...siteContent.keys()].every((id) => id.startsWith('revoked:')), 'recorded under the revoked: prefix');
  assert.equal(await repository.isSessionRevoked('token-new'), true);
  assert.equal(await repository.isSessionRevoked('token-live'), false);

  // Signed out before the move: only the old container knows.
  const { createHash } = await import('node:crypto');
  const digest = createHash('sha256').update('token-old').digest('hex');
  legacy.set(digest, { id: digest, revokedAt: new Date().toISOString() });
  assert.equal(await repository.isSessionRevoked('token-old'), true, 'a sign-out from before the move holds');

  // A throttle on the old container must not wave a signed-out token through.
  legacyThrottled = true;
  await assert.rejects(repository.isSessionRevoked('token-old'));
  legacyThrottled = false;

  // Once provisioning deletes it, the old container is asked about no more.
  legacyExists = false;
  repository.legacySessions = null;
  assert.equal(await repository.isSessionRevoked('token-old'), false);
  assert.equal(await repository.isSessionRevoked('token-new'), true);
});

console.log('\nan account and its parts');

const card = (orderId) => ({ orderId, listingId: 'lst_1', name: 'Card', itemName: 'Card', photos: [], groupId: null, deliveredAt: '', addedAt: '' });
const endpoint = (url) => ({ endpoint: url, keys: { p256dh: 'k', auth: 'a' }, createdAt: '' });

await check('a row written before the split reads as it did, and moves its lists out on the next save', async () => {
  await cosmos.container('users').items.create({
    id: 'usr_old', displayName: 'Old', updatedAt: '', collection: [card('ord_a')], pushEndpoints: [endpoint('https://push/1')],
  });
  const read = await cosmos.getUserById('usr_old');
  assert.deepEqual(read.collection.map((entry) => entry.orderId), ['ord_a']);
  read.displayName = 'Renamed';
  await cosmos.updateUser(read);
  assert.equal('collection' in users.get('usr_old'), false, 'the row no longer carries the collection');
  assert.equal('pushEndpoints' in users.get('usr_old'), false);
  assert.deepEqual(userParts.get('usr_old__collection').collection.map((entry) => entry.orderId), ['ord_a']);
  const again = await cosmos.getUserById('usr_old');
  assert.equal(again.displayName, 'Renamed');
  assert.equal(again.pushEndpoints[0].endpoint, 'https://push/1');
});

await check('two screens saving different parts of one account both land', async () => {
  const shelf = await cosmos.getUserById('usr_old');
  const bell = await cosmos.getUserById('usr_old');
  shelf.collection = [...shelf.collection, card('ord_b')];
  await cosmos.updateUser(shelf);
  bell.pushEndpoints = [...bell.pushEndpoints, endpoint('https://push/2')];
  await cosmos.updateUser(bell);
  const stored = await cosmos.getUserById('usr_old');
  assert.deepEqual(stored.collection.map((entry) => entry.orderId), ['ord_a', 'ord_b']);
  assert.deepEqual(stored.pushEndpoints.map((entry) => entry.endpoint), ['https://push/1', 'https://push/2']);
});

await check('two screens changing the same part: the second is refused, never dropped silently', async () => {
  const one = await cosmos.getUserById('usr_old');
  const two = await cosmos.getUserById('usr_old');
  one.collection = [...one.collection, card('ord_c')];
  await cosmos.updateUser(one);
  two.collection = [...two.collection, card('ord_d')];
  await assert.rejects(cosmos.updateUser(two), StaleWriteError);
  assert.deepEqual((await cosmos.getUserById('usr_old')).collection.map((entry) => entry.orderId), ['ord_a', 'ord_b', 'ord_c']);
});

await check('a user read from a list saves its row and leaves the parts it never carried alone', async () => {
  const listed = structuredClone(users.get('usr_old'));
  listed.displayName = 'From a list';
  await cosmos.updateUser(listed);
  const stored = await cosmos.getUserById('usr_old');
  assert.equal(stored.displayName, 'From a list');
  assert.equal(stored.collection.length, 3);
  assert.equal(stored.pushEndpoints.length, 2);
});

await check('the bookkeeping of the join never reaches a response', () => {
  const body = jsonResponse(200, { user: { id: 'u', _parts: { push: { etag: '"1"', was: '{}' } } } }).jsonBody;
  assert.deepEqual(body, { user: { id: 'u' } });
});

console.log('\nsign-in throttling');

const repository = new MemoryRepository(fixtures.fixtureSet());
await repository.init();
const auth = new MockAuthProvider(repository, 'test-secret', 3600);

await check('wrong passwords lock out that address for that account, and nobody else', async () => {
  resetRateLimits();
  const target = 'victim@figmark.example';
  await auth.signup({ acceptTerms: true, displayName: 'Vic Tim', email: target, phone: '+919777001001', password: 'correct horse battery' });
  let locked = false;
  for (let attempt = 0; attempt < 12 && !locked; attempt += 1) {
    await auth.login({ identifier: target, password: 'wrong' }, { ip: '203.0.113.9' }).catch((err) => {
      if (err.code === 'too_many_attempts') locked = true;
    });
  }
  assert.ok(locked, 'the guessing address is locked out');
  await assert.rejects(auth.login({ identifier: target, password: 'correct horse battery' }, { ip: '203.0.113.9' }), { code: 'too_many_attempts' });
  // The owner, somewhere else, is not.
  const owner = await auth.login({ identifier: target, password: 'correct horse battery' }, { ip: '198.51.100.4' });
  assert.equal(owner.user.email, target);
});

await check('one address is limited across every account it tries', async () => {
  resetRateLimits();
  const from = { 'x-azure-clientip': '192.0.2.77', 'content-type': 'application/json' };
  const statuses = [];
  for (let attempt = 0; attempt < 31; attempt += 1) {
    const response = await loginRoute({
      headers: new Headers(from),
      json: async () => ({ identifier: `nobody${attempt}@figmark.example`, password: 'whatever1' }),
    }, ctx);
    statuses.push(response.status);
  }
  assert.ok(statuses.slice(0, 30).every((status) => status !== 429), statuses.join(','));
  assert.equal(statuses[30], 429);
  resetRateLimits();
});

await check('guessing spread over many addresses is capped, and the owner\'s own device still gets in', async () => {
  resetRateLimits();
  const target = 'spread@figmark.example';
  const password = 'correct horse battery';
  await auth.signup({ acceptTerms: true, displayName: 'Spread Out', email: target, phone: '+919777001003', password });
  // The owner signed in on this browser before, so it carries the device cookie.
  const first = await auth.login({ identifier: target, password }, { ip: '198.51.100.50' });
  const device = auth.deviceCookies(first.user.id, { headers: new Headers() })[0].split(';')[0].split('=').slice(1).join('=');

  // Somebody guesses from a new address each time, so no one address is ever locked.
  let capped = false;
  for (let attempt = 0; attempt < 30 && !capped; attempt += 1) {
    await auth.login({ identifier: target, password: 'wrong' }, { ip: `203.0.113.${attempt + 1}` }).catch((err) => {
      if (err.code === 'too_many_attempts') capped = true;
    });
  }
  assert.ok(capped, 'the account stops taking guesses from devices it does not know');
  // Even the right password from an unknown device waits.
  await assert.rejects(auth.login({ identifier: target, password }, { ip: '203.0.113.200' }), { code: 'too_many_attempts' });
  // The owner, on their own browser, is not held back.
  const owner = await auth.login({ identifier: target, password }, { ip: '198.51.100.51', device });
  assert.equal(owner.user.email, target);
  // A forged or foreign device cookie earns nothing.
  await assert.rejects(auth.login({ identifier: target, password }, { ip: '203.0.113.201', device: device.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) }), { code: 'too_many_attempts' });
  resetRateLimits();
});

await check('the client address is read from the platform\'s headers, without a port', () => {
  assert.equal(clientIp({ headers: new Headers({ 'x-azure-clientip': '203.0.113.1' }) }), '203.0.113.1');
  assert.equal(clientIp({ headers: new Headers({ 'x-forwarded-for': '203.0.113.2:5050, 10.0.0.1' }) }), '203.0.113.2');
  assert.equal(clientIp({ headers: new Headers({ 'x-forwarded-for': '[2001:db8::1]:443' }) }), '2001:db8::1');
  assert.equal(clientIp({ headers: new Headers() }), 'unknown');
});

await check('on Azure the address comes from the platform, never from what the caller sent', () => {
  process.env.WEBSITE_INSTANCE_ID = 'test-instance';
  try {
    // A caller rotating x-client-ip or the first forwarded hop stays one address.
    assert.equal(clientIp({ headers: new Headers({ 'x-client-ip': '10.0.0.9', 'x-forwarded-for': '10.0.0.9, 203.0.113.7' }) }), '203.0.113.7');
    assert.equal(clientIp({ headers: new Headers({ 'x-forwarded-for': '10.1.1.1, 10.2.2.2, 203.0.113.8:5050' }) }), '203.0.113.8');
    assert.equal(clientIp({ headers: new Headers({ 'x-azure-clientip': '203.0.113.9', 'x-forwarded-for': '10.0.0.1' }) }), '203.0.113.9');
    assert.equal(clientIp({ headers: new Headers({ 'x-client-ip': '10.0.0.9' }) }), 'unknown');
  } finally {
    delete process.env.WEBSITE_INSTANCE_ID;
  }
});

/* ── Passwords ─────────────────────────────────────────────────────────── */
console.log('\npasswords');

const signupWith = (password, extra = {}) => auth.signup({
  acceptTerms: true, displayName: 'Priya Raman', email: `p${Math.random().toString(36).slice(2, 8)}@figmark.example`,
  phone: `+9197770${Math.floor(10000 + Math.random() * 89999)}`, password, ...extra,
});

await check('common, repeated and keyboard-run passwords are refused', async () => {
  for (const password of ['password1', '12345678', 'aaaaaaaaaa', 'qwertyuiop', 'abcdefghij']) {
    await assert.rejects(signupWith(password), { code: 'invalid_signup' }, password);
  }
});

await check('a password with the person\'s own name in it is refused', async () => {
  await assert.rejects(signupWith('priya2024!'), /name, username or email/);
});

await check('a very long password is refused at sign-up and at sign-in', async () => {
  await assert.rejects(signupWith('x'.repeat(129) + 'Q1'), /at most 128/);
  await assert.rejects(auth.login({ identifier: DEMO_EMAIL, password: 'x'.repeat(200) }), { code: 'invalid_credentials' });
});

/* ── Sessions ──────────────────────────────────────────────────────────── */
console.log('\nsessions');

const cookieFor = (token) => ({ headers: new Headers({ cookie: `${SESSION_COOKIE_NAME}=${token}` }) });

await check('"sign out everywhere" ends every session, and a new sign-in works', async () => {
  resetRateLimits();
  const phone = await auth.login({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD });
  const laptop = await auth.login({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD });
  assert.ok(await auth.getCurrentUser(cookieFor(laptop.token)));
  await auth.logoutEverywhere(cookieFor(phone.token));
  assert.equal(await auth.getCurrentUser(cookieFor(phone.token)), null);
  assert.equal(await auth.getCurrentUser(cookieFor(laptop.token)), null, 'the other device is signed out too');
  await assert.rejects(auth.requireAuth(cookieFor(laptop.token)), { code: 'session_ended' });
  // Token times are whole seconds; the next one is clear of the cut-off.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const again = await auth.login({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD });
  assert.ok(await auth.getCurrentUser(cookieFor(again.token)));
});

await check('a session in use is renewed, but never past its absolute limit', async () => {
  // Not the demo account: the check above signed it out everywhere, and a
  // session from two hours ago is rightly over for it.
  const email = 'renewed@figmark.example';
  await auth.signup({ acceptTerms: true, displayName: 'Renee Wal', email, phone: '+919777001002', password: 'correct horse battery' });
  // The real session length, so a two-hour-old session is still alive to renew.
  const twelveHours = new MockAuthProvider(repository, 'test-secret', 12 * 3600);
  const realNow = Date.now;
  try {
    // Signed in two hours ago.
    Date.now = () => realNow() - 2 * 3_600_000;
    const old = await twelveHours.login({ identifier: email, password: 'correct horse battery' });
    Date.now = realNow;
    const cookies = await twelveHours.refreshCookies(cookieFor(old.token));
    assert.equal(cookies.length, 1);
    const fresh = cookies[0].split(';')[0].split('=').slice(1).join('=');
    assert.ok(await twelveHours.getCurrentUser(cookieFor(fresh)));
    const payload = JSON.parse(Buffer.from(fresh.split('.')[0], 'base64url').toString());
    assert.equal(payload.aut, JSON.parse(Buffer.from(old.token.split('.')[0], 'base64url').toString()).aut, 'the sign-in time carries over');

    // A brand-new session is left alone.
    const recent = await twelveHours.login({ identifier: email, password: 'correct horse battery' });
    assert.deepEqual(await twelveHours.refreshCookies(cookieFor(recent.token)), []);

    // A sign-in from fifteen days ago cannot be stretched any further.
    const ancient = createSessionToken('usr_demo', 'test-secret', 3600, undefined, Math.floor(realNow() / 1000) - 15 * 86_400);
    assert.ok(ancient.expiresAt.getTime() <= realNow(), 'past the absolute limit, the token is already over');
  } finally {
    Date.now = realNow;
  }
});

await check('/api/auth/me renews the cookie of a session in use', async () => {
  resetRateLimits();
  const realNow = Date.now;
  let token;
  try {
    Date.now = () => realNow() - 2 * 3_600_000;
    const response = await loginRoute({
      headers: new Headers({ 'x-azure-clientip': '198.51.100.20' }),
      json: async () => ({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD }),
    }, ctx);
    token = response.jsonBody.token;
  } finally {
    Date.now = realNow;
  }
  const me = await meRoute(cookieFor(token), ctx);
  assert.ok(me.jsonBody.user);
  assert.ok(me.headers.getSetCookie().some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`) && !cookie.includes('Max-Age=0')));
});

await check('sign-in sends the session as its only cookie; /api/auth/me then hands out the device cookie', async () => {
  // On Azure only the last of several Set-Cookie headers reaches the browser.
  // Sign-in once sent the device cookie after the session, so the session was
  // dropped and the next request was anonymous.
  resetRateLimits();
  const response = await loginRoute({
    headers: new Headers({ 'x-azure-clientip': '198.51.100.21' }),
    json: async () => ({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD }),
  }, ctx);
  const sent = response.headers.getSetCookie();
  assert.equal(sent.length, 1, 'one Set-Cookie per response');
  assert.ok(sent[0].startsWith(`${SESSION_COOKIE_NAME}=`), 'and it is the session');

  const me = await meRoute(cookieFor(response.jsonBody.token), ctx);
  assert.ok(me.jsonBody.user);
  const device = me.headers.getSetCookie();
  assert.equal(device.length, 1);
  assert.ok(device[0].startsWith('figmark_device='), 'the device cookie follows on /api/auth/me');

  // Carrying it, the browser is not handed it again.
  const both = new Headers({ cookie: `${SESSION_COOKIE_NAME}=${response.jsonBody.token}; ${device[0].split(';')[0]}` });
  assert.deepEqual((await meRoute({ headers: both }, ctx)).headers.getSetCookie(), []);
});

await check('signing out on one device leaves another signed in, even when both signed in the same second', async () => {
  const one = createSessionToken('usr_demo', 'test-secret', 3600);
  const two = createSessionToken('usr_demo', 'test-secret', 3600);
  assert.notEqual(one.token, two.token);
});

await check('signing in again right after signing out everywhere stays signed in', async () => {
  resetRateLimits();
  const at = { ip: '198.51.100.61' };
  const first = await auth.login({ identifier: 'packer@baiyunhobby.example', password: DEMO_PASSWORD }, at);
  await auth.logoutEverywhere(cookieFor(first.token));
  // The same second, more often than not: the new session must hold.
  const again = await auth.login({ identifier: 'packer@baiyunhobby.example', password: DEMO_PASSWORD }, at);
  assert.equal((await auth.getCurrentUser(cookieFor(again.token)))?.id, 'usr_packer');
  assert.equal(await auth.getCurrentUser(cookieFor(first.token)), null, 'the one from before is still over');
});

await check('a body larger than any route accepts is refused before it is read', async () => {
  let read = false;
  const response = await loginRoute({
    method: 'POST',
    headers: new Headers({ 'content-length': String(50 * 1024 * 1024), 'content-type': 'application/json' }),
    json: async () => { read = true; return {}; },
  }, ctx);
  assert.equal(response.status, 413);
  assert.equal(read, false);
});

await check('a write posted as a form or plain text is refused, so no other page can forge one', async () => {
  for (const type of ['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'text/plain;charset=UTF-8']) {
    const response = await loginRoute({
      method: 'POST',
      headers: new Headers({ 'content-type': type }),
      json: async () => ({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD }),
    }, ctx);
    assert.equal(response.status, 415, type);
  }
});

await check('a write the browser marks as from another site is refused, whatever its content type', async () => {
  for (const site of ['cross-site', 'same-site']) {
    let read = false;
    const response = await loginRoute({
      method: 'POST',
      headers: new Headers({ 'content-type': 'application/json', 'sec-fetch-site': site }),
      json: async () => { read = true; return { identifier: DEMO_EMAIL, password: DEMO_PASSWORD }; },
    }, ctx);
    assert.equal(response.status, 403, site);
    assert.equal(response.jsonBody.error, 'cross_site_request');
    assert.equal(read, false, 'refused before the body is read');
  }
  // The app's own requests, and servers that send no such header, go through.
  for (const headers of [{ 'sec-fetch-site': 'same-origin' }, {}]) {
    const response = await loginRoute({
      method: 'POST',
      headers: new Headers({ 'content-type': 'application/json', 'x-client-ip': '198.51.100.90', ...headers }),
      json: async () => ({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD }),
    }, ctx);
    assert.equal(response.status, 200, JSON.stringify(headers));
  }
});

await check('a flood of writes hits the backstop; reads and other sessions are not held back', async () => {
  const { writeBackstop } = await import(new URL('api/src/rate-limit.js', base));
  const was = process.env.FIGMARK_WRITE_BACKSTOP;
  process.env.FIGMARK_WRITE_BACKSTOP = 'on';
  try {
    resetRateLimits();
    const now = Date.now();
    const write = (session, ip = '198.51.100.91', method = 'POST') => writeBackstop({
      method,
      headers: new Headers({ 'x-client-ip': ip, ...(session ? { cookie: `${SESSION_COOKIE_NAME}=payload.${session}` } : {}) }),
    }, now);
    const one = 'a'.repeat(43);
    for (let i = 0; i < 120; i += 1) assert.equal(write(one), null, `write ${i + 1} of the session's 120`);
    assert.equal(write(one)?.status, 429, 'the 121st write in a minute from one session');
    assert.equal(write(one, undefined, 'GET'), null, 'reads are never counted');
    assert.equal(write('b'.repeat(43)), null, 'another session on the same address carries on');
    // A new cookie per request escapes the session bucket but not the address one.
    let refused = 0;
    for (let i = 0; i < 601; i += 1) if (write(`forged${String(i).padStart(20, '0')}`, '198.51.100.92')) refused += 1;
    assert.equal(refused, 1, 'only the 601st from the address is refused');
    assert.equal(writeBackstop({
      method: 'POST', headers: new Headers({ 'x-client-ip': '198.51.100.91' }),
    }, now + 61_000), null, 'a minute later the window is fresh');
  } finally {
    if (was === undefined) delete process.env.FIGMARK_WRITE_BACKSTOP;
    else process.env.FIGMARK_WRITE_BACKSTOP = was;
    resetRateLimits();
  }
});

await check('a flood of reads hits the read backstop; declared scrapers are refused, link previews are not', async () => {
  const { readBackstop } = await import(new URL('api/src/rate-limit.js', base));
  const was = process.env.FIGMARK_WRITE_BACKSTOP;
  process.env.FIGMARK_WRITE_BACKSTOP = 'on';
  try {
    resetRateLimits();
    const now = Date.now();
    const read = ({ session, ip = '198.51.100.93', agent = 'Mozilla/5.0 (iPhone)', method = 'GET' } = {}) => readBackstop({
      method,
      headers: new Headers({
        'x-client-ip': ip, 'user-agent': agent,
        ...(session ? { cookie: `${SESSION_COOKIE_NAME}=payload.${session}` } : {}),
      }),
    }, now);
    const one = 'c'.repeat(43);
    for (let i = 0; i < 600; i += 1) assert.equal(read({ session: one }), null, `read ${i + 1} of the session's 600`);
    assert.equal(read({ session: one })?.status, 429, 'the 601st read in a minute from one session');
    assert.equal(read({ session: one, method: 'POST' }), null, 'writes are the write backstop\'s');
    assert.equal(read({ session: 'd'.repeat(43) }), null, 'another session on the address carries on');
    let refused = 0;
    for (let i = 0; i < 3001; i += 1) if (read({ ip: '198.51.100.94' })) refused += 1;
    assert.equal(refused, 1, 'only the 3001st from one address is refused');
    for (const agent of ['Mozilla/5.0 (compatible; GPTBot/1.2)', 'CCBot/2.0', 'Bytespider', 'python-requests/2.31', 'Scrapy/2.11']) {
      assert.equal(read({ ip: '198.51.100.95', agent })?.status, 403, agent);
    }
    for (const agent of ['WhatsApp/2.23.20.0', 'facebookexternalhit/1.1', 'TelegramBot (like TwitterBot)', 'Googlebot/2.1']) {
      assert.equal(read({ ip: '198.51.100.96', agent }), null, `${agent} still reads, so shared links unfurl`);
    }
  } finally {
    if (was === undefined) delete process.env.FIGMARK_WRITE_BACKSTOP;
    else process.env.FIGMARK_WRITE_BACKSTOP = was;
    resetRateLimits();
  }
});

await check('an email address is masked before it reaches the log', async () => {
  const { maskEmail } = await import(new URL('api/src/verification/email-providers.js', base));
  assert.equal(maskEmail('priya.sharma@example.com'), 'p***@example.com');
  assert.equal(maskEmail('not-an-address'), '***');
});

await check('a forgotten password is reset with an emailed code, and every old session ends', async () => {
  resetRateLimits();
  const who = 'meera@figmark.in';
  const at = { ip: '198.51.100.71' };
  const before = await auth.login({ identifier: who, password: DEMO_PASSWORD }, at);

  // Nobody learns from the form whether an account exists.
  assert.deepEqual(await auth.requestPasswordReset('nobody-here@figmark.example'), {});
  const { devCode } = await auth.requestPasswordReset(who);
  assert.match(devCode, /^\d{6}$/);

  const wrong = devCode === '000000' ? '111111' : '000000';
  await assert.rejects(auth.resetPassword({ identifier: who, code: wrong, password: 'a-new-passphrase-42' }, at), { code: 'wrong_code' });
  // A weak password is refused before the code is spent.
  await assert.rejects(auth.resetPassword({ identifier: who, code: devCode, password: 'short' }, at), { code: 'invalid_password' });

  const after = await auth.resetPassword({ identifier: who, code: devCode, password: 'a-new-passphrase-42' }, at);
  assert.equal((await auth.getCurrentUser(cookieFor(after.token)))?.email, who);
  assert.equal(await auth.getCurrentUser(cookieFor(before.token)), null, 'the session from before the reset is over');
  await assert.rejects(auth.login({ identifier: who, password: DEMO_PASSWORD }, at), { code: 'invalid_credentials' });
  await auth.login({ identifier: who, password: 'a-new-passphrase-42' }, at);
  // A reset lifts a hold somebody else's guessing put on the account.
  for (let i = 0; i < 25; i += 1) {
    await auth.login({ identifier: who, password: `guess-${i}` }, { ip: `203.0.113.${100 + i}` }).catch(() => undefined);
  }
  await assert.rejects(auth.login({ identifier: who, password: 'a-new-passphrase-42' }, { ip: '198.51.100.72' }), { code: 'too_many_attempts' });
  const { devCode: unlock } = await auth.requestPasswordReset(who);
  await auth.resetPassword({ identifier: who, code: unlock, password: 'a-newer-passphrase-43' }, { ip: '198.51.100.72' });
  await auth.login({ identifier: who, password: 'a-newer-passphrase-43' }, { ip: '198.51.100.73' });
  // The code was spent.
  await assert.rejects(auth.resetPassword({ identifier: who, code: unlock, password: 'another-passphrase-7' }, at), { code: 'code_expired' });
});

await check('no reset code goes to an email nobody has confirmed', async () => {
  resetRateLimits();
  const fresh = await auth.signup({ acceptTerms: true,
    displayName: 'Unconfirmed Person', email: `u${Date.now()}@figmark.example`, phone: `+9198${String(Date.now()).slice(-8)}`, password: 'a-fine-passphrase-9',
  });
  assert.deepEqual(await auth.requestPasswordReset(fresh.user.email), {});
});

await check('two-factor: set up with a code, then sign-in asks for one, once each, with recovery codes as a way back', async () => {
  resetRateLimits();
  const who = 'ops@lotusfreight.example';
  const at = { ip: '198.51.100.81' };
  const first = await auth.login({ identifier: who, password: DEMO_PASSWORD }, at);
  const me = await auth.getCurrentUser(cookieFor(first.token));
  await assert.rejects(auth.startMfaSetup(me.id, 'wrong'), { code: 'wrong_password' });
  const { secret, uri } = await auth.startMfaSetup(me.id, DEMO_PASSWORD);
  assert.match(uri, /^otpauth:\/\/totp\/Figmark/);
  await assert.rejects(auth.enableMfa(me.id, '000000'), { code: 'wrong_code' });
  const { recoveryCodes } = await auth.enableMfa(me.id, codeAt(secret, stepAt(Date.now())));
  assert.equal(recoveryCodes.length, 10);

  await assert.rejects(auth.login({ identifier: who, password: DEMO_PASSWORD }, at), { code: 'mfa_required' });
  await assert.rejects(auth.login({ identifier: who, password: DEMO_PASSWORD, otp: '123456' }, at), { code: 'mfa_invalid' });
  // The code that turned it on was spent; the next step's is good, once.
  const next = codeAt(secret, stepAt(Date.now()) + 1);
  const signedIn = await auth.login({ identifier: who, password: DEMO_PASSWORD, otp: next }, at);
  assert.equal((await auth.getCurrentUser(cookieFor(signedIn.token))).mfaEnabled, true);
  await assert.rejects(auth.login({ identifier: who, password: DEMO_PASSWORD, otp: next }, at), { code: 'mfa_invalid' });
  // A recovery code works once.
  await auth.login({ identifier: who, password: DEMO_PASSWORD, otp: recoveryCodes[0] }, at);
  await assert.rejects(auth.login({ identifier: who, password: DEMO_PASSWORD, otp: recoveryCodes[0] }, at), { code: 'mfa_invalid' });
  // A password reset by email alone does not get past it.
  const { devCode } = await auth.requestPasswordReset(who);
  await assert.rejects(auth.resetPassword({ identifier: who, code: devCode, password: 'a-new-passphrase-55' }, at), { code: 'mfa_required' });
  // Off again, with the password and a code.
  await auth.disableMfa(me.id, DEMO_PASSWORD, recoveryCodes[1]);
  await auth.login({ identifier: who, password: DEMO_PASSWORD }, at);
});

/* ── Static Web Apps principal ─────────────────────────────────────────── */
console.log('\nstatic web apps');

const principalHeader = (userId) => ({
  headers: new Headers({
    'x-ms-client-principal': Buffer.from(JSON.stringify({ userId, userRoles: ['authenticated', 'admin'] })).toString('base64'),
  }),
});

await check('with no declared protection, the header signs nobody in', async () => {
  const provider = new StaticWebAppsAuthProvider(repository, null);
  assert.equal(await provider.getCurrentUser(principalHeader('usr_demo')), null);
  await assert.rejects(provider.requireAuth(principalHeader('usr_demo')), { code: 'sign_in_unavailable' });
});

await check('with protection declared, it does', async () => {
  const provider = new StaticWebAppsAuthProvider(repository, 'managed');
  const user = await provider.getCurrentUser(principalHeader('usr_demo'));
  assert.equal(user.id, 'usr_demo');
});

/* ── Audit trail ───────────────────────────────────────────────────────── */
console.log('\naudit trail');

await check('an operator action is recorded with who, what and to whom', async () => {
  resetRateLimits();
  const signedIn = await loginRoute({
    headers: new Headers({ 'x-azure-clientip': '198.51.100.30' }),
    json: async () => ({ identifier: DEMO_EMAIL, password: DEMO_PASSWORD }),
  }, ctx);
  const headers = { cookie: `${SESSION_COOKIE_NAME}=${signedIn.jsonBody.token}` };
  const body = { suspended: true, password: 'should-not-be-kept' };
  const request = (params) => ({
    headers: new Headers(headers), params, query: new URLSearchParams(),
    json: async () => body,
  });
  const readTrail = async () =>
    (await adminAuditRoute({ headers: new Headers(headers), params: {}, query: new URLSearchParams() }, ctx)).jsonBody.entries;
  const setRecording = async (on) => {
    const saved = await opsSettingsSaveRoute({ headers: new Headers(headers), params: {}, query: new URLSearchParams(), json: async () => ({ auditTrail: on }) }, ctx);
    assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
    assert.equal(saved.jsonBody.auditTrail, on);
  };

  // Off until an operator turns it on: an action taken now leaves no trace.
  const quiet = await adminSuspendRoute(request({ id: 'usr_packer' }), ctx);
  assert.equal(quiet.status, 200, JSON.stringify(quiet.jsonBody));
  assert.deepEqual(await readTrail(), [], 'nothing is recorded while the trail is off');

  // Turning it on is the first thing it records.
  await setRecording(true);
  assert.ok((await readTrail()).some((entry) => entry.action === 'settings.save' && entry.detail.auditTrail === true));

  const suspended = await adminSuspendRoute(request({ id: 'usr_packer' }), ctx);
  assert.equal(suspended.status, 200, JSON.stringify(suspended.jsonBody));

  const trail = await adminAuditRoute({ headers: new Headers(headers), params: {}, query: new URLSearchParams() }, ctx);
  assert.equal(trail.status, 200);
  const entry = trail.jsonBody.entries.find((candidate) => candidate.action === 'user.suspend');
  assert.ok(entry, 'the suspension is in the trail');
  assert.equal(entry.actorEmail, DEMO_EMAIL);
  assert.deepEqual(entry.target, { id: 'usr_packer' });
  assert.equal(entry.detail.suspended, true);
  assert.equal(entry.detail.password, '[redacted]');

  // A refused action is not recorded as done.
  const before = trail.jsonBody.entries.length;
  const refused = await adminSuspendRoute(request({ id: 'usr_nobody' }), ctx);
  assert.equal(refused.status, 404);
  const after = (await adminAuditRoute({ headers: new Headers(headers), params: {}, query: new URLSearchParams() }, ctx)).jsonBody.entries.length;
  assert.equal(after, before);

  // Turning it off is not recorded, and neither is anything after it.
  await setRecording(false);
  await adminSuspendRoute(request({ id: 'usr_packer' }), ctx);
  assert.equal((await readTrail()).length, before, 'turning it off, and what follows, leave no trace');
});

console.log(`\n${passed} security checks passed`);
