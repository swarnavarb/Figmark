/**
 * Received is part of every route with a lot: each item is received on its
 * own once the lot is unpacked, and nothing after that can be pressed first.
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';
import { verifiedSignup } from './verified-signup.mjs';

process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();

const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const { loginRoute, signupRoute } = await import(new URL('auth-routes.js', fns));
const O = await import(new URL('order-routes.js', fns));
const C = await import(new URL('catalog-routes.js', fns));
const F = await import(new URL('fulfilment-routes.js', fns));
const T = await import(new URL('tracking-routes.js', fns));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { assignButtons, checkButtons, lockedStep, withButtons } = await import(new URL('shared/buttons.js', dist));
const { ROUTE_PRESETS, ROUTE_TEMPLATES, SUGGESTED_STEPS } = await import(new URL('shared/routes.js', dist));
const repository = await getRepository();

let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };
const route = (...names) => names.map((name, index) => {
  const zone = name[0];
  return { id: `s${index}`, name: name.slice(1), description: '', position: index, side: zone === '<' ? 'pre' : 'post', lastMile: zone === '>' || undefined };
});
const names = (steps) => steps.map((step) => step.name);
const receivedAt = (steps) => steps.findIndex((step) => step.trigger === 'india_received');

console.log('routes');

await check('a route with a lot and no step for receiving gets one, right after the lot', () => {
  const { steps, added } = assignButtons(route('<Order placed', '<At {origin} warehouse', '=In transit', '=Customs', '>Packed', '>Dispatched', '>Delivered'));
  assert.deepEqual(names(steps), ['Order placed', 'At {origin} warehouse', 'In transit', 'Customs', 'Received at {dest} warehouse', 'Packed', 'Dispatched', 'Delivered']);
  assert.equal(receivedAt(steps), 4);
  assert.equal(steps[4].lastMile, true);
  assert.deepEqual(added.map((step) => step.trigger), ['india_received']);
  assert.equal(steps[5].trigger, 'packed', 'the other buttons stay');
  assert.deepEqual(assignButtons(steps).steps, steps, 'and only one is added');
  assert.equal(checkButtons(steps).filter((problem) => problem.level === 'error').length, 0);
});

await check('a step that already says it is used, and one bound to it keeps it whatever it is called', () => {
  const said = assignButtons(route('<Order placed', '=In transit', '>Landed in {dest}', '>Dispatched', '>Delivered'));
  assert.deepEqual([said.added.length, receivedAt(said.steps)], [0, 2]);
  const renamed = said.steps.map((step, index) => (index === 2 ? { ...step, name: 'At our shop' } : step));
  const kept = assignButtons(renamed);
  assert.deepEqual([kept.added.length, receivedAt(kept.steps)], [0, 2]);
});

await check('one drawn after packing still is the received step', () => {
  const { steps, added } = assignButtons(route('<Order placed', '=In transit', '>Packed', '>Received at the shop', '>Dispatched', '>Delivered'));
  assert.deepEqual([added.length, receivedAt(steps)], [0, 3]);
});

await check('taken out, it comes back; a lot drawn to the very end has it too', () => {
  const full = withButtons(route('<Order placed', '=In transit', '>Received at {dest}', '>Dispatched', '>Delivered'));
  assert.ok(receivedAt(withButtons(full.filter((step) => step.trigger !== 'india_received'))) > 0);
  const toTheEnd = withButtons(route('<Order placed', '=In transit', '=Customs', '=Dispatched', '=Delivered'));
  assert.deepEqual(names(toTheEnd), ['Order placed', 'In transit', 'Customs', 'Received at {dest} warehouse', 'Dispatched', 'Delivered']);
});

await check('a route that never joins a lot is left alone', () => {
  assert.equal(receivedAt(withButtons(route('<Order placed', '<Supplier shipped', '<Customs', '<Out for delivery', '<Delivered'))), -1);
});

await check('every sample with a lot has it', () => {
  for (const sample of [...ROUTE_TEMPLATES, ...ROUTE_PRESETS, { id: 'common', steps: SUGGESTED_STEPS }]) {
    const steps = withButtons(sample.steps);
    const lot = steps.some((step) => step.side === 'post');
    assert.equal(receivedAt(steps) > 0, lot, sample.id);
  }
});

await check('every route opens on Order placed', () => {
  const missing = assignButtons(route('<Supplier shipped', '=In transit', '>Received', '>Dispatched', '>Delivered'));
  assert.deepEqual([missing.steps[0].name, missing.steps[1].name, missing.steps[0].locked], ['Order placed', 'Supplier shipped', true]);
  assert.deepEqual(assignButtons(missing.steps).steps, missing.steps, 'and only one is added');
  const later = withButtons(route('<Supplier shipped', '<Order placed', '=In transit', '>Received', '>Dispatched', '>Delivered'));
  assert.deepEqual(names(later).slice(0, 3), ['Order placed', 'Supplier shipped', 'In transit'], 'one written further down is moved up');
  assert.equal(withButtons(route('<Ordering', '=In transit', '>Delivered'))[0].name, 'Order placed');
  for (const sample of [...ROUTE_TEMPLATES, ...ROUTE_PRESETS, { id: 'common', steps: SUGGESTED_STEPS }]) {
    assert.match(sample.steps[0].name, /^order placed$/i, sample.id);
    assert.equal(withButtons(sample.steps).filter((step) => /order placed/i.test(step.name)).length, 1, sample.id);
  }
});

await check('the four that stay are locked, and nothing else is', () => {
  const locked = (steps) => names(steps.filter((_, index) => lockedStep(steps, index)));
  assert.deepEqual(locked(withButtons(route('<Order placed', '<At warehouse', '=In transit', '>Received', '>Packed', '>Dispatched', '>Delivered'))),
    ['Order placed', 'Received', 'Dispatched', 'Delivered']);
  assert.deepEqual(locked(withButtons(route('<Order placed', '<Supplier shipped', '<Out for delivery', '<Delivered'))), ['Order placed', 'Out for delivery', 'Delivered'], 'no lot, nothing to receive from one');
});

console.log('pressing it');

const ctx = { error: (...a) => console.error(...a), log: () => {}, warn: () => {}, info: () => {} };
const req = ({ headers = {}, body, params = {} } = {}) => ({
  method: 'POST', url: 'http://localhost/api/t', headers: new Headers(headers), query: new URLSearchParams(), params, json: async () => body ?? {},
});
const call = (handler, who, id, body) => handler(req({ headers: who.headers, params: id ? { id } : {}, body }), ctx);
const good = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
const signedIn = await loginRoute(req({ body: { identifier: 'demo@figmark.in', password: 'figmark123' } }), ctx);
const seller = { id: signedIn.jsonBody.user.id, headers: { authorization: `Bearer ${signedIn.jsonBody.token}` } };
const joined = await verifiedSignup(signupRoute)(req({ body: {
  acceptTerms: true, displayName: 'Receiver', email: 'receiver@figmark.example', phone: '+919000091001', password: 'longenough1',
} }), ctx);
const buyer = { id: joined.jsonBody.user.id, headers: { authorization: `Bearer ${joined.jsonBody.token}` } };
const press = (id, checkpoint, body = {}) => call(F.setCheckpointRoute, seller, id, { checkpoint, on: true, ...body });
const SENT = { courier: 'DTDC', awb: 'AWB1' };

/** Two paid items in a lot that has travelled as far as a lot goes. */
const { listing } = await good(call(C.createListingRoute, seller, null, {
  title: 'Received item', priceMinor: 100_000, quantityAvailable: 20, sourcing: 'import', category: 'Figures', shippingMinor: 8_000,
  deliveryEta: { minDays: 20, maxDays: 25 },
}));
const unpacked = async () => {
  const ids = [];
  for (let n = 0; n < 2; n += 1) {
    const { order } = await good(call(C.createOrderRoute, buyer, null, { listingId: listing.id, quantity: 1 }));
    await good(call(O.claimPaymentRoute, buyer, order.id, { reference: 'UTR1', screenshot: 'data:image/png;base64,iVBORw0KGgo=' }));
    await good(call(O.settleClaimRoute, seller, order.id, { accept: true }));
    ids.push(order.id);
  }
  const { lot } = await good(call(F.createLotRoute, seller, null, {
    name: `Rcv ${ids[0].slice(-4)}`, originCountry: 'China', destinationCountry: 'India', routeName: 'Mine',
    routeSteps: route('<Order placed', '<At {origin} warehouse', '=In transit', '=Customs', '>Quality checked', '>Packed', '>Dispatched', '>Delivered'),
  }));
  await good(call(T.addItemsRoute, seller, lot.id, { orderIds: ids }));
  for (const id of ids) await good(press(id, 'china_received'));
  await good(call(T.closeLotRoute, seller, lot.id, { closed: true }));
  while ((await call(T.stepLotRoute, seller, lot.id, {})).status === 200);
  return { ids, lot: await repository.getLot(seller.id, lot.id) };
};
const [first, box, moved] = [await unpacked(), await unpacked(), await unpacked()];

await check('a lot made on a route without it has it, and the lot stops before it', async () => {
  const { steps } = first.lot.route;
  assert.equal(steps[receivedAt(steps)].name, 'Received at {dest} warehouse');
  assert.equal(first.lot.currentStep, receivedAt(steps) - 1);
});

await check('nothing after it can be pressed until the item is received', async () => {
  const [a, b] = first.ids;
  for (const key of ['ready_to_dispatch', 'packed', 'dispatched', 'delivered']) {
    const { status, jsonBody } = await press(a, key, SENT);
    assert.deepEqual([key, status, jsonBody.error], [key, 409, 'not_received']);
    assert.match(jsonBody.message, /has not been received yet/);
  }
  const order = await repository.getOrder(a);
  assert.deepEqual([order.shippingDueAt ?? null, order.status === 'shipped'], [null, false], 'a refusal changes nothing');
  await good(press(a, 'india_received'));
  for (const key of ['ready_to_dispatch', 'packed', 'dispatched']) await good(press(a, key, SENT));
  assert.equal((await press(b, 'packed')).jsonBody.error, 'not_received', 'each item is received by itself');
});

await check('a box waits for every item in it', async () => {
  await good(press(box.ids[0], 'india_received'));
  const pack = () => call(F.setCheckpointsRoute, seller, null, { orderIds: box.ids, checkpoint: 'packed', on: true, together: true, pack: true });
  const refused = await pack();
  assert.equal(refused.status, 409);
  assert.match(refused.jsonBody.message, /has not been received yet/);
  assert.ok(!(await repository.getOrder(box.ids[0])).checkpoints.packed, 'the other is not packed either');
  await good(press(box.ids[1], 'india_received'));
  await good(pack());
});

await check('moving one item on its own cannot jump over it', async () => {
  const at = receivedAt(moved.lot.route.steps);
  assert.equal((await call(T.stepItemRoute, seller, moved.ids[0], { to: at + 1 })).jsonBody.error, 'not_received');
  await good(call(T.stepItemRoute, seller, moved.ids[0], { to: at }));
  await good(call(T.stepItemRoute, seller, moved.ids[0], { to: at + 1 }));
});

await check('a saved route is stored with it', async () => {
  const { route: saved } = await good(call(T.saveRouteRoute, seller, null, { name: 'No receiving', steps: route('<Order placed', '=In transit', '=Customs', '>Dispatched', '>Delivered') }));
  assert.equal(receivedAt(saved.steps), 3);
});

console.log(`\n${passed} checks passed.`);
