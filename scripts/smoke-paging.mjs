/**
 * Long lists arrive in parts, and the rows behind a screen are read together:
 * the Shop's "Show more", a buyer's old purchases, and how many reads a long
 * account costs.
 */
import assert from 'node:assert/strict';
import { fixtureRepository } from './fixtures.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
const api = new URL('../api/dist/api/src/', import.meta.url);
const { getRepository, useRepository } = await import(new URL('data/index.js', api));
const { listingsAt } = await import(new URL('data/batch.js', api));
const { feedRoute, mySavedRoute } = await import(new URL('functions/catalog-routes.js', api));
const { myItemsRoute } = await import(new URL('functions/tracking-routes.js', api));
const { factsFor } = await import(new URL('functions/quest-routes.js', api));
const { loginRoute } = await import(new URL('functions/auth-routes.js', api));

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };
const ctx = { log() {}, warn() {}, error() {}, info() {} };
const req = (query = {}, headers = {}, body = null) => ({
  method: body ? 'POST' : 'GET', url: 'https://figmark.example/api/x', headers: new Headers(headers),
  query: new URLSearchParams(query), params: {}, json: async () => body,
});

const base = await fixtureRepository();
// Counted under the API's own views of the store, which hold on to these as they are now.
const reads = {};
for (const name of ['getListing', 'getOrder', 'listListingsByIds', 'listOrdersByIds', 'listReviewsForOrder', 'listReviewsByAuthor']) {
  const real = base[name].bind(base);
  base[name] = (...given) => { reads[name] = (reads[name] ?? 0) + 1; return real(...given); };
}
useRepository(base);
const store = await getRepository();
const [template] = (await store.listListings({})).filter((row) => row.status === 'active' && !row.preOrder && !row.powerSaleId);
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const made = [];
for (let n = 0; n < 250; n += 1) {
  const id = `paged-${String(n).padStart(3, '0')}`;
  made.push(id);
  await store.createListing({ ...structuredClone(template), id, title: `Paged piece ${n}`, createdAt: ago(1 + n / 100), updatedAt: ago(1 + n / 100), bumpedAt: null });
}
const feed = async (query) => (await feedRoute(req(query), ctx)).jsonBody;
const idsOf = (answer) => answer.listings.map((row) => row.id);

await check('"Show more" sends only what follows, and the parts make the whole list', async () => {
  const first = await feed({});
  assert.equal(first.listings.length, 100);
  assert.ok(first.next && !first.more);
  const second = await feed({ limit: '200', after: first.next });
  assert.equal(second.more, true);
  const third = await feed({ limit: '300', after: second.next });
  const whole = idsOf(await feed({ limit: '300' }));
  const parts = [...idsOf(first), ...idsOf(second), ...idsOf(third)];
  assert.equal(new Set(parts).size, parts.length, 'nothing twice');
  assert.deepEqual(parts, whole, 'nothing missed');
  assert.ok(second.listings.length <= 100);
});

await check('a last item that has gone brings the whole list instead', async () => {
  const answer = await feed({ limit: '200', after: 'no-such-item' });
  assert.ok(!answer.more);
  assert.equal(answer.listings.length, 200);
});

const session = await loginRoute(req({}, {}, { identifier: 'demo@figmark.in', password: 'figmark123' }), ctx);
const auth = { authorization: `Bearer ${session.jsonBody.token}` };
const me = session.jsonBody.user.id;
const sample = [...base.orders.values()].find((order) => order.placedAt && !order.pieces?.length);
assert.ok(sample, 'an order to copy');
const bought = async (id, changes) => store.createOrder({
  ...structuredClone(sample), id, buyerId: me, lotId: 'direct', listingId: made[0], pieces: undefined, credits: [], status: 'delivered',
  paymentStatus: 'paid', hold: { ...sample.hold, state: 'released' }, checkpoints: { delivered: ago(200) }, receivedAt: ago(200),
  createdAt: ago(210), updatedAt: ago(200), completedAt: ago(200), ...changes,
});
const items = async (query = {}) => {
  const body = (await myItemsRoute(req(query, auth), ctx)).jsonBody;
  return { ids: body.groups.flatMap((group) => group.items.map((item) => item.id)), olderCount: body.olderCount };
};
const before = await items();
for (let n = 0; n < 40; n += 1) await bought(`old-${n}`, { listingId: made[n] });
await bought('recent', { updatedAt: ago(5) });
await bought('old-held', { hold: { ...sample.hold, state: 'disputed' } });

await check('purchases that arrived long ago are counted, and sent when asked for', async () => {
  const now = await items();
  assert.equal(now.olderCount, before.olderCount + 40);
  assert.ok(now.ids.includes('recent') && now.ids.includes('old-held'), 'recent and disputed ones stay');
  assert.ok(!now.ids.some((id) => /^old-\d/.test(id)));
  const all = await items({ history: 'all' });
  assert.equal(all.olderCount, 0);
  assert.equal(all.ids.length, now.ids.length + now.olderCount);
});

/** How often each read is made while `work` runs. */
async function readsIn(work) {
  for (const name of Object.keys(reads)) delete reads[name];
  await work();
  return { ...reads };
}

await check('orders and listings read together are the ones read by themselves', async () => {
  // A lot that has moved since its orders were placed: they read its position.
  for (const lot of base.lots.values()) Object.assign(lot, { seq: 9, movedSeq: 9 });
  const orderIds = [...base.orders.keys()];
  const together = new Map((await store.listOrdersByIds(orderIds)).map((order) => [order.id, order]));
  let riding = 0;
  for (const id of orderIds) {
    const alone = await store.getOrder(id);
    assert.deepEqual(together.get(id), alone, id);
    if (alone.lotView?.follows) riding += 1;
  }
  assert.ok(riding > 0, 'some of them read their lot\'s position');
  const listingIds = [...base.listings.keys(), 'no-such-item'];
  const rows = await listingsAt(store, listingIds);
  for (const [at, id] of listingIds.entries()) assert.deepEqual(rows[at], await store.getListing(id), id);
});

await check('a long account costs one read of its listings, not one for each', async () => {
  const quest = await readsIn(async () => factsFor(store, await store.getUserById(me)));
  assert.deepEqual(quest, { listListingsByIds: 1, listReviewsByAuthor: 1 });
  for (const id of made.slice(0, 40)) await store.toggleLike(me, id);
  const saved = await readsIn(async () => assert.equal((await mySavedRoute(req({}, auth), ctx)).status, 200));
  assert.deepEqual(saved, { listListingsByIds: 1 });
  const purchases = await readsIn(() => items({ history: 'all' }));
  assert.equal(purchases.listListingsByIds, 1);
  assert.ok((purchases.getListing ?? 0) < 10, `${purchases.getListing} listings read by themselves`);
});

console.log(`\n${passed} paging checks passed.`);
