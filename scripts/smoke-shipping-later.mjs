/**
 * Shipping is charged when the shop can send the item, not when it is bought.
 *
 * Checkout asks for the goods alone and says what shipping will be. The moment
 * the shop has the item - its lot lands, it is ticked received, or one already
 * in hand is packed - the buyer is told, and shipping falls due.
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
const S = await import(new URL('seller-routes.js', fns));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { actionsFor } = await import(new URL('shared/orders.js', dist));
const { BUILT_IN_ROUTE, ROUTE_PRESETS } = await import(new URL('shared/routes.js', dist));
const { orderMoney } = await import(new URL('shared/payments.js', dist));
const repository = await getRepository();

const ctx = { error: (...a) => console.error(...a), log: () => {}, warn: () => {}, info: () => {} };
const req = ({ headers = {}, body, params = {} } = {}) => ({
  method: body === undefined ? 'GET' : 'POST', url: 'http://localhost/api/t', headers: new Headers(headers),
  query: new URLSearchParams(), params, json: async () => { if (body === undefined) throw new Error('no body'); return body; },
});
const call = (route, who, id, body) => route(req({ headers: who.headers, params: id ? { id } : {}, body }), ctx);
const good = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };

const SHOT = 'data:image/png;base64,iVBORw0KGgo=';
const signedIn = await loginRoute(req({ body: { identifier: 'demo@figmark.in', password: 'figmark123' } }), ctx);
const seller = { id: signedIn.jsonBody.user.id, headers: { authorization: `Bearer ${signedIn.jsonBody.token}` } };
let people = 0;
const newBuyer = async () => {
  people += 1;
  const { jsonBody } = await verifiedSignup(signupRoute)(req({ body: {
    acceptTerms: true, displayName: `Later ${people}`, email: `later${people}@figmark.example`,
    phone: `+91900008${1000 + people}`, password: 'longenough1',
  } }), ctx);
  return { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
};
const LOT_DEAL = [{ kind: 'free_shipping', scope: 'lot', minItems: 2 }];
const SHOP_DEAL = [{ kind: 'free_shipping', scope: 'shop', minItems: 2 }];
const listing = async (extra = {}) => (await good(call(C.createListingRoute, seller, null, {
  title: 'Later item', priceMinor: 100_000, quantityAvailable: 20, sourcing: 'import', category: 'Figures', shippingMinor: 8_000,
  deliveryEta: { minDays: 20, maxDays: 25 }, ...extra,
}))).listing;
const cart = async (buyer, item) => (await good(call(C.createOrderRoute, buyer, null, { listingId: item.id, quantity: 1 }))).order;
const settle = (id, accept = true) => call(O.settleClaimRoute, seller, id, accept ? { accept } : { accept, reason: 'It never came' });
const buy = async (buyer, item, body = {}) => {
  const { id } = await cart(buyer, item);
  await good(call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT, ...body }));
  await good(settle(id));
  return id;
};
const order = (id) => repository.getOrder(id);
const bell = async (who) => (await repository.listNotifications(who.id, 60));
const told = async (who, words) => (await bell(who)).filter((row) => words.test(row.title));
const tick = async (id, checkpoint, body = {}) => good(call(F.setCheckpointRoute, seller, id, { checkpoint, on: true, ...body }));
const payMore = async (buyer, ids, amountMinor) =>
  good(call(O.payMoreRoute, buyer, null, { orderIds: ids, amountMinor, reference: 'UTR2', screenshot: SHOT }));
/** A closed lot holding these orders, each received at the origin. */
const lotOf = async (ids, steps = BUILT_IN_ROUTE.steps) => {
  const { lot } = await good(call(F.createLotRoute, seller, null, { name: `Lot ${++people}`, originCountry: 'China', destinationCountry: 'India', routeName: BUILT_IN_ROUTE.name, routeSteps: steps }));
  await good(call(T.addItemsRoute, seller, lot.id, { orderIds: ids }));
  for (const id of ids) { await tick(id, 'china_received'); await tick(id, 'china_packed'); }
  await good(call(T.closeLotRoute, seller, lot.id, { closed: true }));
  return lot.id;
};
/** Moves the lot as far as a lot goes; the answer of the last move. */
const travel = async (lotId) => {
  for (let last = null; ;) {
    const { status, jsonBody } = await call(T.stepLotRoute, seller, lotId, {});
    if (status === 409 && last) return last;
    assert.equal(status, 200, JSON.stringify(jsonBody));
    last = jsonBody;
  }
};
/** Lands the lot: moved to the end, then every item in it ticked received at once. */
const land = async (lotId) => {
  await travel(lotId);
  const orders = await repository.listOrdersForLot(lotId);
  for (const order of orders) assert.equal((await told({ id: order.buyerId }, /has received/)).length, 0, 'nobody is told before it is received');
  const { failed } = await good(call(F.setCheckpointsRoute, seller, null, { orderIds: orders.map((order) => order.id), checkpoint: 'india_received', on: true }));
  assert.equal(failed, 0);
};
const untick = async (id) => {
  const event = [...(await order(id)).stageHistory].reverse().find((entry) => entry.tick === 'india_received');
  await good(call(F.setCheckpointRoute, seller, id, { checkpoint: 'india_received', on: false, undoOf: event.undoId }));
};

console.log('buying');

await check('checkout asks for the goods, and says what shipping will be later', async () => {
  const buyer = await newBuyer();
  const { id } = await cart(buyer, await listing());
  const quote = await good(call(O.checkoutRoute, buyer, id));
  assert.equal(quote.itemMinor, 100_000);
  assert.equal(quote.shippingMinor, 8_000);
  assert.equal(quote.shippingLater, true);
  await good(call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT }));
  await good(settle(id));
  assert.equal((await order(id)).payments[0].amountMinor, 100_000);
  assert.equal((await order(id)).paymentStatus, 'paid');
  assert.deepEqual([orderMoney(await order(id)).outstandingMinor, actionsFor(await order(id), buyer.id).includes('pay_more')], [0, false]);
});

await check('an order bought when shipping was paid up front keeps its total', async () => {
  const buyer = await newBuyer();
  const id = await buy(buyer, await listing());
  const old = await order(id);
  delete old.shippingLater;
  old.payments[0].amountMinor = 108_000;
  await repository.updateOrder(old);
  await tick(id, 'india_received');
  assert.deepEqual([orderMoney(await order(id)).totalMinor, (await order(id)).paymentStatus], [108_000, 'paid']);
  assert.match((await told(buyer, /has received/))[0].body, /goes out to you next/);
});

console.log('when the shop has it');

await check('the lot lands: each buyer is told once, with their own shipping, and it falls due', async () => {
  const item = await listing();
  const [one, two] = [await newBuyer(), await newBuyer()];
  const a = await buy(one, item);
  const b = [await buy(two, item), await buy(two, item)];
  const lotId = await lotOf([a, ...b]);
  await land(lotId);

  const [notice, ...more] = await told(one, /has received/);
  assert.equal(more.length, 0);
  assert.equal(notice.kind, 'payment_reminder');
  assert.match(notice.body, /₹80 shipping is now due/);
  assert.match((await told(two, /has received your 2 items/))[0].body, /₹160 shipping is now due/);
  assert.equal((await order(a)).paymentStatus, 'partially_paid');
  assert.ok(actionsFor(await order(a), one.id).includes('pay_more'));

  await payMore(one, [a], 8_000);
  await good(settle(a));
  assert.equal((await order(a)).paymentStatus, 'paid');
  assert.equal(orderMoney(await order(a)).outstandingMinor, 0);

  // One of two is taken back: the notice is about the other alone.
  await untick(b[0]);
  assert.match((await told(two, /has received Later item/))[0].body, /₹80 shipping is now due/);
  await untick(b[1]);
  // All are: unpaid shipping is not due yet, and what was paid stays paid.
  await untick(a);
  assert.deepEqual([(await order(b[0])).paymentStatus, (await order(b[0])).shippingDueAt], ['paid', null]);
  assert.deepEqual([(await order(a)).paymentStatus, Boolean((await order(a)).shippingDueAt)], ['paid', true]);
  assert.equal((await told(two, /has received/)).length, 0, 'and the notice goes with it');

  // Received again one at a time: still one notice, for both.
  for (const id of b) await tick(id, 'india_received');
  assert.deepEqual((await told(two, /has received/)).map((row) => /your 2 items/.test(row.title)), [true]);
  assert.equal((await order(b[0])).paymentStatus, 'partially_paid');
});

await check('two items in one lot with free shipping on 2: nothing to pay, nothing to refund', async () => {
  const buyer = await newBuyer();
  const item = await listing({ offers: LOT_DEAL });
  const ids = [await buy(buyer, item), await buy(buyer, item)];
  const lotId = await lotOf(ids);
  assert.ok((await told(buyer, /shipping on .* will be free/)).length > 0);
  await land(lotId);
  for (const id of ids) {
    const now = await order(id);
    assert.deepEqual([now.paymentStatus, now.shippingMinor, (now.credits ?? []).length], ['paid', 0, 0]);
  }
  assert.match((await told(buyer, /has received/))[0].body, /^Shipping is free\./);
});

await check('put in different lots, each item owes its own shipping and nothing was promised', async () => {
  const buyer = await newBuyer();
  const item = await listing({ offers: LOT_DEAL });
  const [a, b] = [await buy(buyer, item), await buy(buyer, item)];
  await land(await lotOf([a]));
  await lotOf([b]);
  assert.deepEqual([orderMoney(await order(a)).outstandingMinor, orderMoney(await order(b)).outstandingMinor], [8_000, 0]);
});

await check('received before its lot arrives: told once, and the lot does not say it again', async () => {
  const buyer = await newBuyer();
  const item = await listing();
  const [a, b] = [await buy(buyer, item), await buy(await newBuyer(), item)];
  const lotId = await lotOf([a, b]);
  await tick(a, 'india_received');
  assert.equal(orderMoney(await order(a)).outstandingMinor, 8_000);
  await travel(lotId);
  assert.equal(orderMoney(await order(b)).outstandingMinor, 0, 'the other is not received yet');
  assert.equal((await told(buyer, /has received/)).length, 1);
});

await check('an advance: the balance and the shipping are asked for together', async () => {
  const buyer = await newBuyer();
  const id = await buy(buyer, await listing({ advancePercent: 30 }), { plan: 'advance' });
  assert.deepEqual([(await order(id)).payments[0].amountMinor, orderMoney(await order(id)).outstandingMinor], [30_000, 70_000]);
  await tick(id, 'india_received');
  assert.equal(orderMoney(await order(id)).outstandingMinor, 78_000);
  assert.match((await told(buyer, /has received/))[0].body, /₹780 is now due, including ₹80 shipping/);
});

await check('received while a payment waits on the shop: only what was sent is counted as paid', async () => {
  const buyer = await newBuyer();
  const { id } = await cart(buyer, await listing());
  await good(call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT }));
  await tick(id, 'india_received');
  assert.equal((await order(id)).paymentStatus, 'claimed');
  await good(settle(id));
  assert.deepEqual([(await order(id)).paymentStatus, orderMoney(await order(id)).outstandingMinor], ['partially_paid', 8_000]);
});

await check('an older lot whose route has no step for receiving asks at its last move, in that step\'s own words', async () => {
  const buyer = await newBuyer();
  const id = await buy(buyer, await listing());
  const lotId = await lotOf([id], ROUTE_PRESETS.find((preset) => preset.id === 'procurement').steps);
  // Made before every route had one: its copy lacks the step.
  const old = await repository.getLot(seller.id, lotId);
  await repository.updateLot({ ...old, route: { ...old.route, steps: old.route.steps.filter((step) => step.trigger !== 'india_received').map((step, position) => ({ ...step, position })) } });
  const { undo } = await travel(lotId);
  assert.equal((await told(buyer, /has received/)).length, 0);
  assert.match((await told(buyer, /Customs in/))[0].body, /₹80 shipping is now due/);
  await good(call(T.stepLotRoute, seller, lotId, { undoOf: undo.id, to: undo.to }));
  assert.deepEqual([(await order(id)).paymentStatus, (await order(id)).shippingDueAt, (await told(buyer, /Customs in/)).length], ['paid', null, 0]);
});

await check('one item moved on by itself lands on its own', async () => {
  const buyer = await newBuyer();
  const [a, b] = [await buy(buyer, await listing()), await buy(await newBuyer(), await listing())];
  await lotOf([a, b]);
  const at = BUILT_IN_ROUTE.steps.findIndex((step) => step.trigger === 'india_received');
  const { undo } = await good(call(T.stepItemRoute, seller, a, { to: at }));
  assert.match((await told(buyer, /has received/))[0].body, /₹80 shipping is now due/);
  assert.deepEqual([orderMoney(await order(a)).outstandingMinor, orderMoney(await order(b)).outstandingMinor], [8_000, 0]);
  await good(call(T.stepItemRoute, seller, a, { to: undo.to, undoOf: undo.id }));
  assert.deepEqual([orderMoney(await order(a)).outstandingMinor, (await told(buyer, /has received/)).length], [0, 0]);
});

console.log('already in hand');

await check('one the shop already has: packing it asks for the shipping, and undoing that stops asking', async () => {
  const buyer = await newBuyer();
  const id = await buy(buyer, await listing({ sourcing: 'in_hand' }));
  const row = async () => (await good(call(S.salesRoute, seller))).orders.find((entry) => entry.id === id);
  assert.deepEqual([(await row()).outstandingMinor, (await row()).shippingToComeMinor], [0, 8_000]);
  const packed = await tick(id, 'packed');
  assert.deepEqual([(await row()).outstandingMinor, (await row()).shippingOwedMinor, (await row()).shippingToComeMinor], [8_000, 8_000, 0]);
  assert.equal((await bell(buyer)).filter((entry) => /₹80 shipping is now due/.test(entry.body)).length, 1);
  await good(call(F.setCheckpointRoute, seller, id, { checkpoint: 'packed', on: false, undoOf: packed.undo.id }));
  assert.deepEqual([(await order(id)).paymentStatus, orderMoney(await order(id)).outstandingMinor], ['paid', 0]);
  assert.equal((await bell(buyer)).filter((entry) => /₹80 shipping is now due/.test(entry.body)).length, 0);
});

await check('a box of two is asked for in one notice', async () => {
  const buyer = await newBuyer();
  const item = await listing({ sourcing: 'in_hand' });
  const ids = [await buy(buyer, item), await buy(buyer, item)];
  await good(call(F.setCheckpointsRoute, seller, null, { orderIds: ids, checkpoint: 'packed', on: true, pack: true, together: true }));
  const asked = (await bell(buyer)).filter((entry) => /shipping is now due/.test(entry.body));
  assert.equal(asked.length, 1);
  assert.match(asked[0].body, /₹160/);
});

await check('shipping already paid is not sent back when more is ordered later', async () => {
  const buyer = await newBuyer();
  const item = await listing({ sourcing: 'in_hand', offers: SHOP_DEAL });
  const a = await buy(buyer, item);
  await tick(a, 'packed');
  await payMore(buyer, [a], 8_000);
  await good(settle(a));
  const b = await buy(buyer, item);
  assert.deepEqual([(await order(a)).shippingMinor, ((await order(a)).credits ?? []).length], [8_000, 0]);
  assert.equal((await order(b)).shippingMinor, 0, 'the second one still goes free');
});

await check('sent without its shipping being paid: the order stays open for it', async () => {
  const buyer = await newBuyer();
  const id = await buy(buyer, await listing({ sourcing: 'in_hand' }));
  await tick(id, 'dispatched', { courier: 'DTDC', awb: 'AWB1' });
  assert.deepEqual([(await order(id)).status, orderMoney(await order(id)).outstandingMinor], ['shipped', 8_000]);
  const { order: seen } = await good(call(O.orderStateRoute, buyer, id));
  assert.ok(actionsFor(seen, buyer.id).includes('pay_more'));
});

console.log(`\n${passed} checks passed.`);
