/**
 * Smoke test for shipping details and the platform-fee reminders: the address
 * book (five at most, exactly one default, the registered phone offered), an
 * order sent elsewhere until it ships, where orders come from for a shop and
 * for the operators, and the reminder schedule for fees owed.
 *
 * Calls the compiled route handlers directly, like smoke-billing.mjs. Run
 * `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import { fixtures, useFixtures } from './fixtures.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();

const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const { loginRoute: login, signupRoute: rawSignup } = await import(new URL('auth-routes.js', fns));
const { verifiedSignup } = await import('./verified-signup.mjs');
const signup = verifiedSignup(rawSignup);
const ship = await import(new URL('shipping-routes.js', fns));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { feeReminderStage } = await import(new URL('api/src/billing.js', dist));
const S = await import(new URL('shared/shipping.js', dist));
const { DEMO_EMAIL, DEMO_PASSWORD } = fixtures;

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };
const req = ({ method = 'GET', headers = {}, body, query = {}, params = {} } = {}) => ({
  method,
  headers: new Headers(headers),
  query: new URLSearchParams(query),
  params,
  json: async () => {
    if (body === undefined) throw new Error('no body');
    return body;
  },
});
let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

const made = await signup(req({
  body: { acceptTerms: true, displayName: 'Asha Rao', email: 'asha.ship@figmark.example', phone: '+919000071234', password: 'longenough1' },
}), ctx);
assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
const buyer = { id: made.jsonBody.user.id, headers: { authorization: `Bearer ${made.jsonBody.token}` } };
const session = await login(req({ body: { identifier: DEMO_EMAIL, password: DEMO_PASSWORD } }), ctx);
const shop = { id: session.jsonBody.user.id, headers: { authorization: `Bearer ${session.jsonBody.token}` } };
const repository = await getRepository();
const home = (over = {}) => ({
  label: 'Home', name: 'Asha Rao', phone: '+919000071234', line1: '12 Lake Road', locality: 'Indiranagar',
  city: 'Bengaluru', state: 'Karnataka', pincode: '560038', ...over,
});

console.log('address book');

await check('an empty book offers the registered name and phone', async () => {
  const res = await ship.addressesRoute(req({ headers: buyer.headers }), ctx);
  assert.equal(res.status, 200);
  assert.deepEqual(res.jsonBody.addresses, []);
  assert.equal(res.jsonBody.max, 5);
  assert.equal(res.jsonBody.registered.phone, '+919000071234');
});

await check('a bad PIN, a short phone or a missing locality is refused in words', async () => {
  for (const [over, word] of [[{ pincode: '12345' }, /PIN/], [{ phone: '123' }, /phone/], [{ locality: '' }, /locality/]]) {
    const res = await ship.addressesRoute(req({ method: 'POST', headers: buyer.headers, body: home(over) }), ctx);
    assert.equal(res.status, 400);
    assert.match(res.jsonBody.message, word);
  }
});

let ids = [];
await check('the first address is the default; a later one can take over; never two defaults', async () => {
  const first = await ship.addressesRoute(req({ method: 'POST', headers: buyer.headers, body: home() }), ctx);
  assert.equal(first.status, 201);
  assert.equal(first.jsonBody.addresses[0].isDefault, true);
  const second = await ship.addressesRoute(req({
    method: 'POST', headers: buyer.headers,
    body: home({ label: 'Office', line1: '4th floor, Tech Park', locality: 'Whitefield', pincode: '560066', altPhone: '+919811122233', isDefault: true }),
  }), ctx);
  ids = second.jsonBody.addresses.map((entry) => entry.id);
  assert.deepEqual(second.jsonBody.addresses.map((entry) => entry.isDefault), [false, true]);
  assert.equal(second.jsonBody.addresses[1].altPhone, '+919811122233');
  const back = await ship.defaultAddressRoute(req({ method: 'POST', headers: buyer.headers, params: { addressId: ids[0] } }), ctx);
  assert.deepEqual(back.jsonBody.addresses.map((entry) => entry.isDefault), [true, false]);
});

await check('five at most; removing the default hands it to another', async () => {
  for (let n = 0; n < 3; n += 1) {
    const res = await ship.addressesRoute(req({ method: 'POST', headers: buyer.headers, body: home({ label: 'Other', line1: `Flat ${n}` }) }), ctx);
    assert.equal(res.status, 201);
  }
  const sixth = await ship.addressesRoute(req({ method: 'POST', headers: buyer.headers, body: home() }), ctx);
  assert.equal(sixth.status, 409);
  const gone = await ship.oneAddressRoute(req({ method: 'DELETE', headers: buyer.headers, params: { addressId: ids[0] } }), ctx);
  assert.equal(gone.jsonBody.addresses.length, 4);
  assert.equal(gone.jsonBody.addresses.filter((entry) => entry.isDefault).length, 1);
});

await check('editing keeps the id and changes the phone for deliveries only', async () => {
  const res = await ship.oneAddressRoute(req({ method: 'PUT', headers: buyer.headers, params: { addressId: ids[1] }, body: home({ label: 'Office', phone: '9876543210', line1: '4th floor, Tech Park', locality: 'Whitefield', pincode: '560066' }) }), ctx);
  assert.equal(res.status, 200);
  const edited = res.jsonBody.addresses.find((entry) => entry.id === ids[1]);
  assert.equal(edited.phone, '9876543210');
  assert.equal((await repository.getUserById(buyer.id)).phone, '+919000071234', 'the account phone is untouched');
});

console.log('the address on an order');

const base = (await repository.getOrder('ord_1005'));
const order = await repository.createOrder({
  ...structuredClone(base), id: 'ord_ship_1', buyerId: buyer.id, sellerId: shop.id, lotId: base.lotId,
  status: 'accepted', placedAt: new Date().toISOString(), unitPriceMinor: 50_000, shipTo: null,
});

await check('the buyer sends one order to another saved address; the seller cannot', async () => {
  const res = await ship.orderShipToRoute(req({ method: 'POST', headers: buyer.headers, params: { id: order.id }, body: { addressId: ids[1] } }), ctx);
  assert.equal(res.status, 200, JSON.stringify(res.jsonBody));
  assert.equal(res.jsonBody.shipTo.locality, 'Whitefield');
  assert.equal(res.jsonBody.shipTo.phone, '9876543210');
  const seller = await ship.orderShipToRoute(req({ method: 'POST', headers: shop.headers, params: { id: order.id }, body: { addressId: ids[1] } }), ctx);
  assert.equal(seller.status, 403);
});

await check('the shop asks the buyer to confirm; only the buyer confirms; the shop is told', async () => {
  const buyerAsk = await ship.addressCheckRoute(req({ method: 'POST', headers: buyer.headers, params: { id: order.id }, body: { action: 'ask' } }), ctx);
  assert.equal(buyerAsk.status, 403);
  const early = await ship.addressCheckRoute(req({ method: 'POST', headers: buyer.headers, params: { id: order.id }, body: { action: 'confirm' } }), ctx);
  assert.equal(early.status, 409, 'nothing to confirm before the shop asks');
  const asked = await ship.addressCheckRoute(req({ method: 'POST', headers: shop.headers, params: { id: order.id }, body: { action: 'ask' } }), ctx);
  assert.equal(asked.status, 200);
  assert.equal(asked.jsonBody.addressCheck.confirmedAt, null);
  const shopConfirm = await ship.addressCheckRoute(req({ method: 'POST', headers: shop.headers, params: { id: order.id }, body: { action: 'confirm' } }), ctx);
  assert.equal(shopConfirm.status, 403);
  const before = (await repository.listNotifications?.(shop.id))?.length ?? null;
  const yes = await ship.addressCheckRoute(req({ method: 'POST', headers: buyer.headers, params: { id: order.id }, body: { action: 'confirm' } }), ctx);
  assert.equal(yes.status, 200);
  assert.ok(yes.jsonBody.addressCheck.confirmedAt);
  if (before !== null) assert.ok((await repository.listNotifications(shop.id)).length > before, 'the shop hears it was confirmed');
});

await check('changing the address after the shop asked counts as the answer', async () => {
  await ship.addressCheckRoute(req({ method: 'POST', headers: shop.headers, params: { id: order.id }, body: { action: 'ask' } }), ctx);
  const moved = await ship.orderShipToRoute(req({ method: 'POST', headers: buyer.headers, params: { id: order.id }, body: { addressId: ids[1] } }), ctx);
  assert.equal(moved.status, 200);
  assert.ok(moved.jsonBody.addressCheck.confirmedAt);
});

await check('once dispatched, the address is fixed', async () => {
  const now = await repository.getOrder(order.id);
  await repository.updateOrder({ ...now, checkpoints: { ...(now.checkpoints ?? {}), dispatched: new Date().toISOString() } });
  const res = await ship.orderShipToRoute(req({ method: 'POST', headers: buyer.headers, params: { id: order.id }, body: { addressId: ids[1] } }), ctx);
  assert.equal(res.status, 409);
});

await check('an open order with no address takes the first address saved, and answers the shop that asked', async () => {
  const fresh = await signup(req({
    body: { acceptTerms: true, displayName: 'Ravi Nair', email: 'ravi.ship@figmark.example', phone: '+919000071299', password: 'longenough1' },
  }), ctx);
  assert.equal(fresh.status, 201, JSON.stringify(fresh.jsonBody));
  const ravi = { id: fresh.jsonBody.user.id, headers: { authorization: `Bearer ${fresh.jsonBody.token}` } };
  const bare = await repository.createOrder({
    ...structuredClone(base), id: 'ord_ship_2', buyerId: ravi.id, sellerId: shop.id, lotId: base.lotId,
    status: 'accepted', placedAt: new Date().toISOString(), unitPriceMinor: 30_000, shipTo: null,
    checkpoints: {}, shipment: null, completedAt: null, addressCheck: null,
  });
  const asked = await ship.addressCheckRoute(req({ method: 'POST', headers: shop.headers, params: { id: bare.id }, body: { action: 'ask' } }), ctx);
  assert.equal(asked.status, 200, JSON.stringify(asked.jsonBody));
  const added = await ship.addressesRoute(req({ method: 'POST', headers: ravi.headers, body: home({ name: 'Ravi Nair', phone: '+919000071299', locality: 'Koramangala', pincode: '560034' }) }), ctx);
  assert.equal(added.status, 201);
  assert.equal(added.jsonBody.filled, 1);
  const after = await repository.getOrder(bare.id);
  assert.equal(after.shipTo.locality, 'Koramangala');
  assert.ok(after.addressCheck.confirmedAt, 'the shop\'s question is answered');
});

console.log('where orders come from');

await check('the shop sees its orders by state, city, locality and PIN', async () => {
  const res = await ship.shopPlacesRoute(req({ headers: shop.headers, query: { days: '30' } }), ctx);
  assert.equal(res.status, 200);
  assert.ok(res.jsonBody.withAddress >= 1);
  assert.equal(res.jsonBody.states[0].name, 'Karnataka');
  assert.ok(res.jsonBody.localities.some((row) => row.name === 'Whitefield, Bengaluru'));
  assert.ok(res.jsonBody.pincodes.some((row) => row.name === '560066'));
});

await check('operators see every shop; a buyer cannot', async () => {
  const res = await ship.opsPlacesRoute(req({ headers: shop.headers }), ctx);
  assert.equal(res.status, 200);
  assert.ok(res.jsonBody.shops >= 1);
  await assert.rejects(async () => {
    const no = await ship.opsPlacesRoute(req({ headers: buyer.headers }), ctx);
    if (no.status >= 400) throw new Error(String(no.status));
  });
});

await check('orderPlaces ranks busiest first and tidies case', () => {
  const at = (state, city) => ({ quantity: 1, unitPriceMinor: 100, shipTo: { state, city, locality: 'A', pincode: '400001' } });
  const places = S.orderPlaces([at('maharashtra', 'mumbai'), at('Maharashtra', 'Mumbai'), at('Goa', 'Panaji'), { quantity: 1, unitPriceMinor: 1 }]);
  assert.equal(places.total, 4);
  assert.equal(places.withAddress, 3);
  assert.deepEqual(places.states.map((row) => [row.name, row.orders]), [['Maharashtra', 2], ['Goa', 1]]);
});

console.log('platform fee reminders');

await check('reminders go a week, three days, a day before and on the day; then every other day while overdue', () => {
  const DAY = 86_400_000;
  const now = Date.parse('2026-12-01T06:00:00Z');
  const due = (days) => ({ owedMinor: 5_000, overdueMinor: 0, locked: false, nextDueAt: new Date(now + days * DAY).toISOString() });
  assert.equal(feeReminderStage(due(10), null, now), null, 'nothing ten days out');
  const keys = [7, 5, 3, 2, 1, 0.2].map((days) => feeReminderStage(due(days), null, now)?.key.split(':').pop());
  assert.deepEqual(keys, ['7', '7', '3', '3', '1', '1']);
  const since = new Date(now).toISOString();
  const late = (days) => feeReminderStage({ owedMinor: 5_000, overdueMinor: 5_000, locked: true, nextDueAt: null }, since, now + days * DAY);
  assert.equal(late(0.5), null, 'the lock day has its own notice');
  assert.equal(late(1).overdue, true);
  assert.equal(late(1).key, late(2).key, 'days 1 and 2 share one reminder');
  assert.notEqual(late(2).key, late(3).key, 'a new reminder two days on');
  assert.notEqual(late(3).key, late(5).key);
  assert.equal(feeReminderStage({ owedMinor: 0, overdueMinor: 0, locked: false, nextDueAt: null }, null, now), null);
});

console.log(`\n${passed} shipping checks passed`);
