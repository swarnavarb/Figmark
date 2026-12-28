/**
 * Smoke test for one photo of many things: sold separately (pieces, each with
 * its own price, ticked together at one checkout and crossed out once sold)
 * or all together (a lot, whose fee is per item on the larger of the
 * seller's count and Figmark's own).
 *
 * Calls the compiled route handlers directly, like smoke-api.mjs. Run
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
const { createListingRoute: createListing, createOrderRoute: openCheckout, listingDetailRoute: listingDetail } = await import(new URL('catalog-routes.js', fns));
const { holdStock, placeOrder } = await import(new URL('placement.js', fns));
const { claimPaymentRoute: claimPayment, discardCheckoutRoute: discardCheckout } = await import(new URL('order-routes.js', fns));
const { restockAlertRoute: restockAlert, sweepLapsedHolds, tellRestocked } = await import(new URL('stock-alert-routes.js', fns));
const { costsRoute, saveOrderCostsBatchRoute } = await import(new URL('pro-routes.js', fns));
const { orderFeeLine } = await import(new URL('api/src/billing.js', dist));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const P = await import(new URL('shared/pieces.js', dist));
const B = await import(new URL('shared/billing.js', dist));
const S = await import(new URL('shared/photo-scan.js', dist));
const O = await import(new URL('shared/orders.js', dist));

// A lot counts what goes in the box: picked pieces and bundled items each count.
assert.equal(O.itemsIn({ quantity: 5 }), 5);
assert.equal(O.itemsIn({ quantity: 1, pieces: [{}, {}] }), 2, 'two pieces from one photo are two items');
assert.equal(O.itemsIn({ quantity: 2, feeUnits: 3 }), 6, 'two lots of three are six items');
assert.equal(O.itemsIn({ quantity: 1, feeUnits: null }), 1);

// A lot card reads the furthest step its items reached, not origin packing alone.
const Bd = await import(new URL('shared/board.js', dist));
const shipped = [{ buyerId: 'a', checkpoints: { packed: 't', dispatched: 't' } }, { buyerId: 'a', checkpoints: { packed: 't', dispatched: 't' } }];
assert.deepEqual(Bd.furthestStep(Bd.tally(shipped)), { checkpoint: 'dispatched', done: 2, total: 2 }, 'both dispatched reads as all dispatched');
assert.equal(Bd.furthestStep(Bd.tally([{ buyerId: 'a', checkpoints: {} }])), null);
const { DEMO_EMAIL, DEMO_PASSWORD } = fixtures;

const ctx = { error: () => {}, log: () => {}, warn: () => {}, info: () => {} };
const req = ({ headers = {}, body, query = {}, params = {} } = {}) => ({
  headers: new Headers(headers), query: new URLSearchParams(query), params,
  json: async () => { if (body === undefined) throw new Error('no body'); return body; },
});
let passed = 0;
const check = async (name, fn) => { await fn(); passed += 1; console.log(`  ok  ${name}`); };

const terms = { kind: 'shop', feeBands: [{ upToMinor: 50_000, mode: 'flat', value: 1_000 }, { upToMinor: null, mode: 'percent', value: 300 }], discountBp: 0, gst: null, at: '' };

console.log('reading a sale post');
await check('a pasted sale post becomes names and prices, headings left out', () => {
  const post = [
    'Marvel legends lot starting from 1750', 'SALE POST',
    'MARVEL LEGENDS WOLVERINE CLASSIC YELLOW 1750',
    'Marvel legends wasp', '1850',
    'Marvel legends thing first appearance', '3000',
    'Marvel legends toybiz classic green goblin', '₹3,500/-',
    '1/6 Hot Toys Joker - 12k',
  ].join('\n');
  const lines = P.parsePriceList(post);
  assert.deepEqual(lines.map((line) => line.title), [
    'Marvel Legends Wolverine Classic Yellow', 'Marvel legends wasp', 'Marvel legends thing first appearance',
    'Marvel legends toybiz classic green goblin', '1/6 Hot Toys Joker',
  ]);
  assert.deepEqual(lines.map((line) => line.priceMinor), [175_000, 185_000, 300_000, 350_000, 12_00_000]);
});

console.log('the fee follows the number of things');
await check('pieces pay as if each sold alone', () => {
  // ₹300 + ₹400 under the flat band: ₹10 each, not ₹10 once on ₹700... and ₹1,000 at 3%.
  const fee = B.saleFee(terms, { amountMinor: 1_70_000, pieces: [{ priceMinor: 30_000 }, { priceMinor: 40_000 }, { priceMinor: 1_00_000 }] });
  assert.equal(fee.totalMinor, 1_000 + 1_000 + 3_000);
});
await check('a lot pays per item in it, the price shared out', () => {
  // ₹4,000 for 10: ₹400 each, ₹10 flat each = ₹100; as one sale it would be 3% = ₹120... and 1 item = 3%.
  assert.equal(B.saleFee(terms, { amountMinor: 4_00_000, units: 10 }).totalMinor, 10_000);
  assert.equal(B.saleFee(terms, { amountMinor: 4_00_000, units: 1 }).totalMinor, 12_000);
  // Shares in whole paise (333, 334, 334) add back up, and each is rounded on its own.
  assert.equal(B.saleFee({ ...terms, feeBands: [{ upToMinor: null, mode: 'percent', value: 1_000 }] }, { amountMinor: 1_001, units: 3 }).totalMinor, 33 * 3);
});
await check('pieces need a title, a price and a place; ids are made when missing', () => {
  const box = [0.1, 0.1, 0.2, 0.3];
  assert.ok('error' in P.cleanPieces([{ title: 'One', priceMinor: 10_000, boxes: [box] }]), 'one piece is not a group');
  assert.ok('error' in P.cleanPieces([{ title: 'A', priceMinor: 10_000, boxes: [box] }, { title: 'Bee', priceMinor: 10_000, boxes: [box] }]));
  assert.ok('error' in P.cleanPieces([{ title: 'Ant', priceMinor: 10_000, boxes: [] }, { title: 'Bee', priceMinor: 10_000, boxes: [box] }]));
  const ok = P.cleanPieces([{ title: 'Ant', priceMinor: 10_000, boxes: [box, [0.5, 0.5, 0.2, 0.2]] }, { title: 'Bee', priceMinor: 20_000, boxes: [box] }]);
  assert.equal(ok.pieces.length, 2);
  assert.equal(ok.pieces[0].boxes.length, 2, 'the same thing shown twice is one piece');
  assert.match(ok.pieces[0].id, /^pz_/);
});

const session = await login(req({ body: { identifier: DEMO_EMAIL, password: DEMO_PASSWORD } }), ctx);
const shop = { authorization: `Bearer ${session.jsonBody.token}` };
const made = await signup(req({ body: { acceptTerms: true, displayName: 'Piece Buyer', email: 'pieces1@figmark.example', phone: '+919000071001', password: 'longenough1' } }), ctx);
const buyer = { id: made.jsonBody.user.id, headers: { authorization: `Bearer ${made.jsonBody.token}` } };
const made2 = await signup(req({ body: { acceptTerms: true, displayName: 'Second Buyer', email: 'pieces2@figmark.example', phone: '+919000071002', password: 'longenough1' } }), ctx);
const other = { id: made2.jsonBody.user.id, headers: { authorization: `Bearer ${made2.jsonBody.token}` } };
const repository = await getRepository();

console.log('sold separately');
// Photos come from the shop's uploads; this listing is written straight to the store with pieces.
const base = (await createListing(req({ headers: shop, body: { title: 'Shelf base', priceMinor: 10_000, deliveryEta: { minDays: 3, maxDays: 5 }, advancePercent: 20 } }), ctx)).jsonBody.listing;
assert.ok(base, 'a plain listing is made');
const pieces = P.cleanPieces([
  { title: 'Wasp', priceMinor: 1_85_000, boxes: [[0.1, 0.1, 0.2, 0.3]] },
  { title: 'Thing', priceMinor: 3_00_000, boxes: [[0.4, 0.1, 0.2, 0.3]] },
  { title: 'Morbius', priceMinor: 2_50_000, boxes: [[0.7, 0.1, 0.2, 0.3], [0.7, 0.6, 0.2, 0.3]] },
]).pieces;
const lot = await repository.updateListing({ ...base, title: 'Marvel Legends shelf', pieces, priceMinor: 1_85_000, quantityAvailable: 3 });

await check('a listing with no photo cannot be sold separately', async () => {
  const refused = await createListing(req({ headers: shop, body: { title: 'No photo', priceMinor: 10_000, deliveryEta: { minDays: 3, maxDays: 5 }, pieces } }), ctx);
  assert.equal(refused.status, 400);
});

await check('Buy needs the pieces picked', async () => {
  const none = await openCheckout(req({ headers: buyer.headers, body: { listingId: lot.id } }), ctx);
  assert.equal(none.status, 400);
});

let first;
await check('two pieces checked out together: one order, priced as their sum', async () => {
  const opened = await openCheckout(req({ headers: buyer.headers, body: { listingId: lot.id, pieceIds: [pieces[0].id, pieces[2].id] } }), ctx);
  assert.equal(opened.status, 201, JSON.stringify(opened.jsonBody));
  first = opened.jsonBody.order;
  assert.equal(first.quantity, 1);
  assert.equal(first.unitPriceMinor, 1_85_000 + 2_50_000);
  assert.equal(first.pieces.length, 2);
  assert.equal(first.itemName, 'Wasp, Morbius');
  assert.equal(first.advancePercent, 20, 'the advance follows the listing, on the whole total');
});

await check('placing it crosses those pieces out, and the price moves to what is left', async () => {
  assert.equal(await placeOrder(repository, first, 'paid', buyer.id, { tellSeller: false }), null);
  const after = await repository.getListing(lot.id);
  assert.equal(after.quantityAvailable, 1);
  assert.equal(after.priceMinor, 3_00_000, 'from the cheapest piece still for sale');
  assert.ok(after.pieces.find((piece) => piece.id === pieces[0].id).soldAt);
  assert.equal(after.status, 'active');
});

await check('the profit book lists each piece of the order on its own line, costed apart', async () => {
  const book = async () => (await costsRoute(req({ headers: shop }), ctx)).jsonBody.rows.filter((row) => row.orderId === first.id);
  const lines = await book();
  assert.deepEqual(lines.map((row) => row.itemName), ['Wasp', 'Morbius']);
  assert.deepEqual(lines.map((row) => row.unitPriceMinor), [1_85_000, 2_50_000]);
  assert.equal(lines[0].rowId, `${first.id}~${pieces[0].id}`);
  assert.equal(lines.reduce((sum, row) => sum + row.paidMinor + row.pendingMinor, 0), lines.reduce((sum, row) => sum + row.totalMinor, 0));
  const steps = [{ id: 'item', label: 'Item price', amountMinor: 90_000 }];
  // Saving costs is part of Pro, in bulk as one by one.
  const owner = await repository.getUserById(lot.sellerId);
  await repository.updateUser({ ...owner, pro: { plan: 'monthly', startedAt: new Date().toISOString(), until: new Date(Date.now() + 9e8).toISOString(), expiresAt: new Date(Date.now() + 9e8).toISOString() } });
  const saved = await saveOrderCostsBatchRoute(req({ headers: shop, body: { changes: [{ orderId: first.id, pieceId: pieces[2].id, steps }] } }), ctx);
  assert.equal(saved.status, 200, JSON.stringify(saved.jsonBody));
  const after = await book();
  assert.equal(after[1].own, true);
  assert.equal(after[1].steps[0].amountMinor, 90_000);
  assert.deepEqual(after[0].steps, [], 'the other piece keeps none');
  const whole = await saveOrderCostsBatchRoute(req({ headers: shop, body: { changes: [{ orderId: first.id, steps }] } }), ctx);
  assert.equal(whole.status, 404, 'an order of several pieces is saved a piece at a time');
});

await check('nobody else sees which order holds a piece', async () => {
  const seen = (await listingDetail(req({ headers: other.headers, params: { id: lot.id } }), ctx)).jsonBody.listing;
  const wasp = seen.pieces.find((piece) => piece.id === pieces[0].id);
  assert.ok(wasp.soldAt);
  assert.equal(wasp.soldOrderId, undefined);
});

await check('a sold piece cannot be bought again', async () => {
  const again = await openCheckout(req({ headers: other.headers, body: { listingId: lot.id, pieceIds: [pieces[0].id] } }), ctx);
  assert.equal(again.status, 409);
});

await check('told your piece is being bought, you can ask to be told, though other pieces are free', async () => {
  const shelf = await repository.createListing({ ...lot, id: 'held-piece-shelf', _etag: undefined, status: 'active', quantityAvailable: 3, pieces: pieces.map((piece) => ({ ...piece, soldAt: null, soldOrderId: null })), stockHolds: [], restockWatch: [] });
  const open = async (who, piece) => (await openCheckout(req({ headers: who.headers, body: { listingId: shelf.id, pieceIds: [piece.id] } }), ctx)).jsonBody.order;
  const ask = (who) => restockAlert(req({ headers: who.headers, params: { id: shelf.id }, body: { on: true } }), ctx);
  const holding = await open(other, pieces[0]);
  await open(buyer, pieces[0]);
  assert.equal((await ask(buyer)).status, 409, 'nothing is held yet');
  assert.ok((await holdStock(repository, holding)).until, 'somebody else is paying for it');
  const asked = await ask(buyer);
  assert.equal(asked.status, 200, JSON.stringify(asked.jsonBody));
  assert.equal(asked.jsonBody.on, true);
  assert.equal((await ask(other)).status, 409, 'not for the buyer holding it');
});

/** A fresh shelf, one buyer paying for a piece, and people waiting on pieces they cannot have. */
const heldShelf = async (id, fields = {}) => {
  const shelf = await repository.createListing({ ...lot, id, title: id, _etag: undefined, status: 'active', quantityAvailable: 3, pieces: pieces.map((piece) => ({ ...piece, soldAt: null, soldOrderId: null })), stockHolds: [], restockWatch: [], ...fields });
  const open = async (who, body) => (await openCheckout(req({ headers: who.headers, body: { listingId: shelf.id, ...body } }), ctx)).jsonBody.order;
  const hold = async (who, body) => { const order = await open(who, body); assert.ok((await holdStock(repository, order)).until); return order; };
  const wait = async (who, body) => {
    const order = await open(who, body);
    const asked = await restockAlert(req({ headers: who.headers, params: { id } , body: { on: true } }), ctx);
    assert.equal(asked.status, 200, JSON.stringify(asked.jsonBody));
    return order;
  };
  const told = async (who) => (await repository.listNotifications(who.id, 200)).filter((n) => n.kind === 'back_in_stock' && n.title.includes(id)).length;
  let lapses = 0;
  const lapse = async (order) => {
    // Never the same moment twice, however quick the test.
    lapses += 1;
    const until = new Date(Date.now() - 1000 * lapses).toISOString();
    await repository.changeListing(id, shelf.sellerId, (current) => ({ ...current, stockHolds: current.stockHolds.map((held) => (held.orderId === order.id ? { ...held, until } : held)) }));
    await repository.updateOrder({ ...(await repository.getOrder(order.id)), stockHold: { until } });
  };
  return { open, hold, wait, told, lapse, now: () => repository.getListing(id) };
};
const person = async (name, n) => {
  const made = await signup(req({ body: { acceptTerms: true, displayName: name, email: `pieces${n}@figmark.example`, phone: `+91900007100${n}`, password: 'longenough1' } }), ctx);
  return { id: made.jsonBody.user.id, headers: { authorization: `Bearer ${made.jsonBody.token}` } };
};
const third = await person('Third Buyer', 3);
const fourth = await person('Fourth Buyer', 4);

await check('a piece freed tells whoever wants that piece, and leaves the others waiting', async () => {
  const shelf = await heldShelf('Alert shelf');
  const wasp = await shelf.hold(other, { pieceIds: [pieces[0].id] });
  const thing = await shelf.hold(fourth, { pieceIds: [pieces[1].id] });
  await shelf.wait(buyer, { pieceIds: [pieces[0].id] });
  await shelf.wait(third, { pieceIds: [pieces[1].id] });
  await shelf.lapse(wasp);
  assert.ok(await sweepLapsedHolds(repository) >= 1);
  assert.equal(await shelf.told(buyer), 1, 'theirs is free');
  assert.equal(await shelf.told(third), 0, 'theirs is still being paid for');
  assert.deepEqual((await shelf.now()).restockWatch, [third.id], 'and they keep their place');
  // Taken out of the cart, long before the time is up.
  assert.equal((await discardCheckout(req({ headers: fourth.headers, params: { id: thing.id }, body: {} }), ctx)).status, 200);
  assert.equal(await shelf.told(third), 1, 'told as soon as the buyer gives it up');
  assert.deepEqual((await shelf.now()).restockWatch, []);
});

await check('a sold piece handed back tells whoever wanted it, though others were on sale all along', async () => {
  const shelf = await heldShelf('Return shelf');
  const order = await shelf.hold(other, { pieceIds: [pieces[0].id] });
  await shelf.wait(buyer, { pieceIds: [pieces[0].id] });
  assert.equal(await placeOrder(repository, order, 'paid', other.id, { tellSeller: false }), null);
  const before = structuredClone(await shelf.now());
  assert.equal(before.status, 'active');
  const after = await repository.changeListing(before.id, before.sellerId, (current) => P.releasePieces(current, order.id));
  assert.equal(await tellRestocked(repository, before, after), 1);
  assert.equal(await shelf.told(buyer), 1);
});

await check('a plain item given up early tells the line, not the buyer who gave it up', async () => {
  const single = await heldShelf('Single item', { pieces: undefined, quantityAvailable: 1 });
  const order = await single.hold(other, { quantity: 1 });
  await single.wait(buyer, { quantity: 1 });
  await repository.changeListing('Single item', lot.sellerId, (current) => ({ ...current, restockWatch: [other.id, ...current.restockWatch] }));
  await discardCheckout(req({ headers: other.headers, params: { id: order.id }, body: {} }), ctx);
  assert.equal(await single.told(buyer), 1);
  assert.equal(await single.told(other), 0);
  assert.deepEqual((await single.now()).firstDibs.voterIds, [buyer.id], 'first in line gets first pick');
});

await check('setting an item aside again after the time ran out still counts as left unpaid, once', async () => {
  const shelf = await heldShelf('Again shelf');
  const order = await shelf.hold(third, { pieceIds: [pieces[0].id] });
  const count = async () => (await repository.getUserById(third.id)).unpaidHolds?.length ?? 0;
  assert.equal(await count(), 0);
  await shelf.lapse(order);
  // Before the clock has seen it.
  assert.ok((await holdStock(repository, await repository.getOrder(order.id))).until);
  assert.equal(await count(), 1, 'counted by asking again');
  const warned = (await repository.listNotifications(third.id, 200)).find((n) => n.title.startsWith('Warning: orders left unpaid (1 of 3)'));
  assert.match(warned.body, /Buy the same item and this warning is removed/);
  await sweepLapsedHolds(repository);
  assert.equal(await count(), 1, 'the clock does not count it twice');
  // Dropped from the cart after running out: that counts too.
  await shelf.lapse(order);
  await discardCheckout(req({ headers: third.headers, params: { id: order.id }, body: {} }), ctx);
  assert.equal(await count(), 2);
  // And buying the same item removes both.
  const bought = await shelf.open(third, { pieceIds: [pieces[0].id] });
  assert.equal(await placeOrder(repository, bought, 'paid', third.id, { tellSeller: false }), null);
  assert.equal((await repository.getUserById(third.id)).behaviour.counts.unpaid_orders, 0);
});

await check('saying the payment was sent, after the time ran out, removes the warning', async () => {
  const shelf = await heldShelf('Claim shelf');
  const order = await shelf.hold(fourth, { pieceIds: [pieces[2].id] });
  const count = async () => (await repository.getUserById(fourth.id)).behaviour?.counts?.unpaid_orders ?? 0;
  await shelf.lapse(order);
  await sweepLapsedHolds(repository);
  assert.equal(await count(), 1);
  const screenshot = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000100ffff03000006000557bfabd40000000049454e44ae426082', 'hex').toString('base64')}`;
  const claimed = await claimPayment(req({ headers: fourth.headers, params: { id: order.id }, body: { reference: 'UTR-LATE', screenshot } }), ctx);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.jsonBody));
  assert.equal(await count(), 0);
  assert.ok((await repository.listNotifications(fourth.id, 200)).some((n) => n.title.startsWith('Warning cleared: orders left unpaid')));
});

await check('two buyers at the same last piece: one gets it', async () => {
  const a = (await openCheckout(req({ headers: other.headers, body: { listingId: lot.id, pieceIds: [pieces[1].id] } }), ctx)).jsonBody.order;
  const b = (await openCheckout(req({ headers: buyer.headers, body: { listingId: lot.id, pieceIds: [pieces[1].id] } }), ctx)).jsonBody.order;
  assert.equal(await placeOrder(repository, a, 'paid', other.id, { tellSeller: false }), null);
  const refusal = await placeOrder(repository, b, 'paid', buyer.id, { tellSeller: false });
  assert.equal(refusal?.code, 'unavailable');
  const after = await repository.getListing(lot.id);
  assert.equal(after.status, 'sold_out');
  assert.equal(after.quantityAvailable, 0);
});

await check('the fee on the order is per piece', async () => {
  const placed = await repository.getOrder(first.id);
  placed.payments = [{ id: 'p1', kind: 'payment', amountMinor: placed.unitPriceMinor, method: 'upi', at: new Date().toISOString(), confirmedAt: new Date().toISOString() }];
  placed.paymentStatus = 'paid';
  const line = orderFeeLine(placed);
  const expected = B.saleFee(placed.feeTerms, { amountMinor: 0, pieces: placed.pieces }).totalMinor;
  assert.ok(line, 'a paid order owes a fee');
  assert.equal(line.totalMinor, expected);
  assert.match(line.label, /2 pieces/);
});

console.log('sold all together');
const { readFileSync } = await import('node:fs');
const { getPhotoStore } = await import(new URL('api/src/storage/index.js', dist));
const store = await getPhotoStore();
const shelf = await store.upload(new Uint8Array(readFileSync(new URL('../test-fixtures/photos/shelf.jpg', import.meta.url))), 'image/jpeg', session.jsonBody.user.id);
const shelfPhoto = { blobName: shelf.blobName, url: shelf.url, isPrimary: true };
const found = JSON.parse(readFileSync(new URL('../test-fixtures/photos/shelf-things.json', import.meta.url), 'utf8')).map((thing) => thing.boxes[0]);
const setBody = (extra) => ({ title: 'Marvel Legends shelf', priceMinor: 25_00_000, deliveryEta: { minDays: 3, maxDays: 5 }, bundle: true, photos: [shelfPhoto], ...extra });

await check('a client that sends no items still lists a set, charged at least what it says', async () => {
  const older = await createListing(req({ headers: shop, body: { title: 'Blind box lot', priceMinor: 4_00_000, deliveryEta: { minDays: 3, maxDays: 5 }, bundle: true, bundleItems: 6 } }), ctx);
  assert.equal(older.status, 201, JSON.stringify(older.jsonBody));
  assert.equal(older.jsonBody.listing.bundleCount.charged, 6);
});

await check('a set lists every item, shares its price among them, and is charged per item', async () => {
  const items = found.map((box, index) => ({ title: index === 0 ? 'Green Goblin' : '', boxes: [box] }));
  const made = await createListing(req({ headers: shop, body: setBody({ setItems: items, seen: found }) }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const listing = made.jsonBody.listing;
  assert.equal(listing.setItems.length, found.length);
  assert.equal(listing.setItems[1].title, 'Item 2', 'an unnamed item gets a name');
  assert.equal(listing.setItems.reduce((sum, item) => sum + item.priceMinor, 0), 25_00_000, 'the shares add back up');
  // Figures alike enough that they may be one are counted once - a fee in doubt is not charged - so a few fewer than found.
  assert.ok(listing.bundleCount.charged >= Math.ceil(found.length * 0.8), `different figures are counted apart (${listing.bundleCount.charged} of ${found.length})`);
  assert.equal(listing.pieces, undefined, 'buyers buy the set as one');
});

await check('calling twenty-five different figures one item does not make the fee one', async () => {
  // One row holding every figure's place, and the phone's finds sent as they were.
  const made = await createListing(req({ headers: shop, body: setBody({ setItems: [{ title: 'Everything', boxes: found.slice(0, 4) }, { title: 'And this', boxes: [found[4]] }], seen: found }) }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const { charged, detected } = made.jsonBody.listing.bundleCount;
  // Figures overlapping on the shelf, or alike enough to be one, count once: in doubt, no charge.
  assert.ok(detected >= Math.ceil(found.length * 0.6), `the photo's figures are found (${detected} of ${found.length})`);
  assert.ok(charged >= Math.ceil(detected * 0.85), `charged on ${charged}, found ${detected}`);
});

await check('the same thing shown twice is one item; two different things in one row are two', async () => {
  const one = found[5];
  const again = [one[0] + 0.004, one[1] + 0.004, one[2], one[3]];
  const made = await createListing(req({ headers: shop, body: {
    title: 'Two figures', deliveryEta: { minDays: 3, maxDays: 5 }, photos: [shelfPhoto],
    pieces: [
      { title: 'Wolverine, front and back', priceMinor: 1_75_000, boxes: [one, again] },
      { title: 'Two figures in one row', priceMinor: 3_00_000, boxes: [found[12], found[30]] },
    ],
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const [same, two] = made.jsonBody.listing.pieces;
  assert.equal(same.units ?? 1, 1);
  assert.equal(two.units, 2);
});

await check('a published piece listing is edited: sold pieces stay, others change, new ones join', async () => {
  const { editListingRoute: editListing } = await import(new URL('catalog-routes.js', fns));
  const before = await repository.getListing(lot.id);
  const sold = before.pieces.filter((piece) => piece.soldAt);
  const edited = await editListing(req({ headers: shop, params: { id: lot.id }, body: {
    pieces: [
      ...before.pieces.map((piece) => ({ id: piece.id, title: piece.soldAt ? 'Renamed after selling' : `${piece.title} (boxed)`, priceMinor: 9_99_900, boxes: piece.boxes })),
      { title: 'Doctor Strange', priceMinor: 2_00_000, boxes: [[0.69, 0.41, 0.065, 0.165]] },
    ],
  } }), ctx);
  assert.equal(edited.status, 200, JSON.stringify(edited.jsonBody));
  const after = edited.jsonBody.listing;
  for (const piece of sold) {
    const kept = after.pieces.find((entry) => entry.id === piece.id);
    assert.equal(kept.title, piece.title, 'a sold piece keeps its title');
    assert.equal(kept.priceMinor, piece.priceMinor, 'and its price');
  }
  assert.equal(after.pieces.length, before.pieces.length + 1);
  assert.equal(after.status, 'active', 'a new piece puts a sold-out listing back on sale');
  assert.equal(after.quantityAvailable, 1);
});

await check('taking found items off an individual listing does not lower the fee count', () => {
  assert.deepEqual(P.spreadUnits([1, 1, 1], 5), [2, 2, 1], 'the floor is spread over the rows');
  assert.deepEqual(P.spreadUnits([2, 1], 2), [2, 1], 'already over the floor: unchanged');
  const units = P.spreadUnits(Array(42).fill(1), 46);
  assert.equal(units.reduce((a, b) => a + b, 0), 46, '42 listed of 54 found is charged for 46');
});

await check('called one item, a photo of many different figures is still charged for them', async () => {
  const made = await createListing(req({ headers: shop, body: {
    title: 'Marvel Legends shelf', priceMinor: 25_00_000, deliveryEta: { minDays: 3, maxDays: 5 }, bundle: false, photos: [shelfPhoto], seen: found,
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const counted = made.jsonBody.listing.bundleCount;
  assert.ok(counted && counted.charged >= Math.ceil(found.length * 0.6), `charged on ${counted?.charged}, found ${found.length}`);
  assert.equal(counted.declared, 1);
});

await check('the seller says a photo read as several is one item: one fee, and an operator checks it', async () => {
  const made = await createListing(req({ headers: shop, body: {
    title: 'Boxed figure, busy box art', priceMinor: 25_00_000, deliveryEta: { minDays: 3, maxDays: 5 }, bundle: false, photos: [shelfPhoto], seen: found, oneItem: true,
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const counted = made.jsonBody.listing.bundleCount;
  assert.equal(counted.charged, 1, 'charged as the one item the seller says it is');
  assert.equal(counted.sellerSaysOne, true);
  assert.ok(counted.detected > 1, 'what the photo read as is kept for the check');
  const { loadReports } = await import(new URL('api/src/moderation.js', dist));
  const reports = await loadReports(await getRepository());
  const check = reports.find((report) => report.targetType === 'listing' && report.targetId === made.jsonBody.listing.id);
  assert.ok(check && check.status === 'open', 'put in the operators\' queue');
});

await check('views of one item side by side - a product collage - are one item, and one fee', async () => {
  const views = [[0.04, 0.29, 0.21, 0.7], [0.32, 0.19, 0.15, 0.63], [0.52, 0.28, 0.2, 0.69], [0.77, 0.23, 0.22, 0.58], [0.66, 0.64, 0.34, 0.36]];
  const T = await import(new URL('shared/photo-scan.js', dist));
  assert.equal(T.viewsLineup(views), true);
  assert.equal(T.viewsLineup(found), false, 'a shelf of figures is not views of one');
  const made = await createListing(req({ headers: shop, body: {
    title: 'Terminator 1/6', priceMinor: 25_00_000, deliveryEta: { minDays: 3, maxDays: 5 }, bundle: false, photos: [shelfPhoto], seen: views,
  } }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  assert.equal(made.jsonBody.listing.bundleCount, undefined, 'charged as the one item it is');
});

await check('the title hints how many things, and whether alike; scales are not counts', () => {
  assert.deepEqual(S.titleHint('Funko Pop Groot x3'), { count: 3, several: true, same: true });
  assert.deepEqual(S.titleHint('Hot Toys Terminator 1/6 scale'), { count: null, several: false, same: null });
  assert.equal(S.titleHint('Marvel Legends lot of 12').count, 12);
  assert.equal(S.titleHint('Marvel Legends lot of 12').same, false);
  assert.equal(S.titleHint('Batman and Joker').several, true);
  assert.equal(S.titleHint('5 pcs Hot Wheels Twin Mill').same, true);
});

await check('one item, copies of one, or different items: the photo decides, the title tips it', () => {
  const none = S.titleHint('');
  assert.deepEqual(S.photoVerdict({ found: 1, kinds: 1, largest: 1, lineup: false }, none), { kind: 'one' });
  assert.deepEqual(S.photoVerdict({ found: 5, kinds: 1, largest: 5, lineup: true }, none), { kind: 'one' }, 'a collage of views');
  assert.deepEqual(S.photoVerdict({ found: 4, kinds: 1, largest: 4, lineup: false }, none), { kind: 'copies', count: 4 });
  assert.deepEqual(S.photoVerdict({ found: 12, kinds: 10, largest: 2, lineup: false }, none), { kind: 'different', count: 10 });
  assert.deepEqual(S.photoVerdict({ found: 3, kinds: 2, largest: 2, lineup: false }, S.titleHint('Groot x3')), { kind: 'copies', count: 3 }, 'where the photo is unsure, the title says copies');
});

await check('the sell form is told what the found things make up', async () => {
  const { detectPiecesRoute } = await import(new URL('catalog-routes.js', fns));
  const made = await detectPiecesRoute(req({ headers: shop, body: { blobName: shelf.blobName, boxes: found } }), ctx);
  assert.equal(made.status, 200, JSON.stringify(made.jsonBody));
  const { analysis } = made.jsonBody;
  // Separate subjects: figures overlapping one another on the shelf count as one.
  assert.equal(analysis.several, true);
  assert.ok(analysis.found >= Math.ceil(found.length * 0.6) && analysis.kinds >= Math.ceil(analysis.found * 0.7) && analysis.lineup === false, JSON.stringify(analysis));
});

await check('one figure the detector saw in pieces is one item; two figures side by side are two', async () => {
  const T = await import(new URL('shared/photo-scan.js', dist));
  // A figure held up to the camera: head, jacket, legs, a glove - pieces of one thing.
  const pieces = [[0.45, 0.29, 0.1, 0.03], [0.29, 0.34, 0.14, 0.08], [0.54, 0.35, 0.1, 0.07], [0.45, 0.39, 0.13, 0.12],
    [0.31, 0.39, 0.14, 0.24], [0.45, 0.45, 0.15, 0.19], [0.54, 0.38, 0.06, 0.22], [0.68, 0.53, 0.07, 0.04]];
  assert.equal(T.oneSubject(pieces), true);
  assert.equal(T.oneSubject([[0.1, 0.2, 0.35, 0.6], [0.5, 0.2, 0.35, 0.6]]), false, 'two whole figures');
  assert.equal(T.oneSubject(found), false, 'a shelf');
  // What the camera did not focus on is the background.
  assert.deepEqual(T.inFocus([[0, 0, 0.1, 0.1], [0.5, 0.5, 0.1, 0.1]], [40, 5]), [[0, 0, 0.1, 0.1]]);
});

await check('trusted as one item unless the photo clearly shows several separate things', async () => {
  const T = await import(new URL('shared/photo-scan.js', dist));
  assert.equal(T.clearlySeveral([[0.1, 0.2, 0.35, 0.6], [0.5, 0.2, 0.35, 0.6]]), false, 'two figures: the seller is trusted');
  assert.equal(T.clearlySeveral([[0.40, 0.40, 0.08, 0.1], [0.5, 0.42, 0.08, 0.1], [0.45, 0.55, 0.08, 0.1]]), false, 'three bunched in the middle');
  assert.equal(T.clearlySeveral([[0.05, 0.3, 0.15, 0.4], [0.4, 0.3, 0.15, 0.4], [0.75, 0.3, 0.15, 0.4]]), true, 'three spread across');
  const two = await createListing(req({ headers: shop, body: {
    title: 'Two figures', priceMinor: 3_00_000, deliveryEta: { minDays: 3, maxDays: 5 }, bundle: false, photos: [shelfPhoto],
    seen: [[0.1, 0.2, 0.35, 0.6], [0.5, 0.2, 0.35, 0.6]],
  } }), ctx);
  assert.equal(two.status, 201, JSON.stringify(two.jsonBody));
  assert.equal(two.jsonBody.listing.bundleCount, undefined, 'one fee');
});

console.log('mixed condition and original-or-copy');
await check('"Mixed" is for several items: each says its own, and a lone item may not say it', async () => {
  const attributes = { type: 'Action figure', condition: 'Mixed', authenticity: 'Mixed' };
  const items = found.slice(0, 3).map((box, index) => ({
    title: `Figure ${index + 1}`, boxes: [box],
    condition: ['MISB', 'LOOSE', 'Nonsense'][index], authenticity: ['Official', 'Bootleg', undefined][index],
  }));
  const made = await createListing(req({ headers: shop, body: setBody({ category: 'Figures', attributes, setItems: items, seen: found }) }), ctx);
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  const listing = made.jsonBody.listing;
  assert.equal(listing.attributes.condition, 'Mixed');
  assert.deepEqual(listing.setItems.map((item) => [item.condition, item.authenticity]),
    [['MISB', 'Official'], ['LOOSE', 'Bootleg'], [undefined, undefined]], 'only real options are kept');
  const lone = await createListing(req({ headers: shop, body: {
    title: 'One figure', priceMinor: 3_00_000, deliveryEta: { minDays: 3, maxDays: 5 }, category: 'Figures', attributes,
  } }), ctx);
  assert.equal(lone.status, 400, 'one item is never "Mixed"');
});

console.log('photos the scan reads as several: logged, learned, corrected, sent back to fix');
const PC = await import(new URL('api/src/photo-check.js', dist));
const { opsReportsRoute, opsReportResolveRoute, opsPhotoLearningRoute, opsPhotoCorrectRoute, opsPhotoFineRoute, opsListingFixRoute } = await import(new URL('report-routes.js', fns));
const { detectPiecesRoute: detectPieces, attentionRoute, editListingRoute } = await import(new URL('catalog-routes.js', fns));
const { WRONG_CLAIMS_FLAG } = await import(new URL('shared/moderation.js', dist));
const scanCases = JSON.parse(readFileSync(new URL('../test-fixtures/scan/cases.json', import.meta.url), 'utf8'));
const boxesOf = (photo) => scanCases.find((entry) => entry.photo === photo).boxes;
const upload = async (file) => {
  const made = await store.upload(new Uint8Array(readFileSync(new URL(`../test-fixtures/${file}`, import.meta.url))), 'image/jpeg', session.jsonBody.user.id);
  return { blobName: made.blobName, url: made.url, isPrimary: true };
};
const listOne = (photo, seen, extra = {}) => createListing(req({ headers: shop, body: {
  title: 'Boxed figure with accessories', category: 'Figures', priceMinor: 25_00_000, deliveryEta: { minDays: 3, maxDays: 5 }, bundle: false,
  photos: [photo], seen, ...extra,
} }), ctx);
const checkOf = async (listingId) => (await opsReportsRoute(req({ headers: shop }), ctx)).jsonBody.reports
  .find((report) => report.targetType === 'listing' && report.targetId === listingId);
const decide = (report, decision) => opsReportResolveRoute(req({ headers: shop, params: { id: report.id }, body: { decision } }), ctx);
const learning = async () => (await opsPhotoLearningRoute(req({ headers: shop }), ctx)).jsonBody;
const caseOf = async (listingId) => (await learning()).recent.find((entry) => entry.listingId === listingId);
// Two different pictures read as several are in the fixtures; what Figmark knows is cleared between stories.
const forget = async () => {
  const now = new Date().toISOString();
  await repository.saveSiteContent({ id: 'photo-memory', data: { entries: [] }, updatedBy: null, createdAt: now, updatedAt: now });
  PC.setItemAsker(null);
};
let asked = 0;
const answer = (text) => PC.setItemAsker(async () => { asked += 1; return text; });

await check('the AI\'s answer is read strictly', () => {
  assert.deepEqual(PC.readCount('{"items": 1, "same": false, "why": "one boxed figure"}'), { items: 1, same: null });
  assert.deepEqual(PC.readCount('```json\n{"items": 4, "same": true}\n```'), { items: 4, same: true });
  for (const bad of [null, '', 'four', '{"items": 0}', '{"items": "x"}', '{"items": 9999}']) assert.equal(PC.readCount(bad), null, String(bad));
});
await check('the scan sees several and the seller agrees: no AI, logged for operators, learned', async () => {
  await forget(); answer('{"items": 1}'); asked = 0;
  const boxes = boxesOf('boxed-figures.jpg');
  // Sold as a set of the figures the scan found.
  const made = await listOne(await upload('scan/boxed-figures.jpg'), boxes, {
    bundle: true, setItems: boxes.slice(0, 5).map((box, index) => ({ title: `Boxed figure ${index + 1}`, boxes: [box] })),
  });
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  assert.equal(asked, 0, 'no AI');
  assert.equal(await checkOf(made.jsonBody.listing.id), undefined, 'nothing waiting on an operator');
  const logged = await caseOf(made.jsonBody.listing.id);
  assert.ok(logged, 'the decision is in the log');
  assert.equal(logged.outcome, 'agreed');
  assert.ok(logged.known && logged.known.items > 1 && logged.known.by === 'auto', 'learned on its own');
});
let accepted;
await check('the seller says 1 item and the AI agrees: accepted on its own, one fee, learned, shown to operators', async () => {
  await forget(); answer('{"items": 1, "same": false}'); asked = 0;
  const photo = await upload('photos/shelf.jpg');
  // Tapping "It's 1 item" checks the photo while the form is filled in.
  const tapped = await detectPieces(req({ headers: shop, body: { url: photo.url, check: true, title: 'Boxed figure with accessories', category: 'Figures' } }), ctx);
  assert.equal(tapped.status, 200, JSON.stringify(tapped.jsonBody));
  const made = await listOne(photo, found, { oneItem: true });
  assert.equal(made.status, 201, JSON.stringify(made.jsonBody));
  assert.equal(asked, 1, 'asked once');
  assert.equal(made.jsonBody.listing.bundleCount, undefined, 'one fee');
  assert.equal(await checkOf(made.jsonBody.listing.id), undefined, 'no operator needed');
  const logged = await caseOf(made.jsonBody.listing.id);
  assert.equal(logged.outcome, 'accepted'); assert.equal(logged.seller, 'one_override');
  assert.deepEqual(logged.known, { items: 1, by: 'auto' });
  accepted = made.jsonBody.listing;
});
await check('the same picture again - resized - is known: accepted with no AI', async () => {
  answer('{"items": 9}'); asked = 0;
  const again = await listOne(await upload('scan/marvel-shelf.jpg'), boxesOf('marvel-shelf.jpg'), { oneItem: true });
  assert.equal(asked, 0);
  assert.equal(again.jsonBody.listing.bundleCount, undefined);
  assert.equal((await caseOf(again.jsonBody.listing.id)).opinion.source, 'memory');
});
await check('an operator corrects an accepted "1 item": charged for it, learned over what Figmark learned, and on the seller\'s record', async () => {
  const fixed = await opsPhotoCorrectRoute(req({ headers: shop, params: { listingId: accepted.id }, body: { items: 6 } }), ctx);
  assert.equal(fixed.status, 200, JSON.stringify(fixed.jsonBody));
  const listing = await repository.getListing(accepted.id);
  assert.ok(listing.bundleCount.charged >= 5, `charged for the items (${listing.bundleCount.charged})`);
  const logged = await caseOf(accepted.id);
  assert.deepEqual(logged.known, { items: 6, by: 'operator' });
  assert.equal(logged.check.status, 'removed', 'counted as a wrong claim');
});
let review;
await check('the seller says 1 item and the AI does not agree: one fee until an operator decides', async () => {
  await forget(); answer('{"items": 5, "same": false}');
  const made = await listOne(await upload('scan/boxed-figures.jpg'), boxesOf('boxed-figures.jpg'), { oneItem: true });
  assert.equal(made.jsonBody.listing.bundleCount.sellerSaysOne, true);
  review = await checkOf(made.jsonBody.listing.id);
  assert.ok(review && review.status === 'open', 'a Photo check waits');
  assert.deepEqual(review.photoCheck.opinion, { items: 5, source: 'ai' });
  assert.equal((await caseOf(made.jsonBody.listing.id)).outcome, 'review');
  assert.equal((await caseOf(made.jsonBody.listing.id)).known, null, 'not learned before a decision');
});
await check('the operator sends it back to fix, paused: off sale, the seller is told, and it waits under Needs attention', async () => {
  const sent = await opsListingFixRoute(req({ headers: shop, params: { id: review.targetId }, body: { kind: 'items', note: 'Please mark each figure in the photo.', pause: true } }), ctx);
  assert.equal(sent.status, 200, JSON.stringify(sent.jsonBody));
  const listing = await repository.getListing(review.targetId);
  assert.equal(listing.status, 'draft', 'paused off sale');
  assert.equal(listing.fixRequest.pausedFrom, 'active');
  const waiting = (await attentionRoute(req({ headers: shop }), ctx)).jsonBody.fixes;
  assert.ok(waiting.some((entry) => entry.id === review.targetId), 'under Needs attention');
  const notices = await repository.listNotifications(session.jsonBody.user.id).catch(() => null);
  if (notices) assert.ok(notices.some((entry) => entry.kind === 'listing_fix'), 'the seller is notified');
  const twice = await opsListingFixRoute(req({ headers: shop, params: { id: review.targetId }, body: { kind: 'items', note: 'Again please.', pause: false } }), ctx);
  assert.equal(twice.status, 409, 'one fix at a time');
});
await check('the seller marks the items: sold individually, back on sale, fix settled, Photo check closed, learned', async () => {
  const listing = await repository.getListing(review.targetId);
  const boxes = listing.foundBoxes.slice(0, 3);
  const edited = await editListingRoute(req({ headers: shop, params: { id: listing.id }, body: {
    pieces: boxes.map((box, index) => ({ title: `Figure ${index + 1}`, priceMinor: 1_50_000, boxes: [box] })),
  } }), ctx);
  assert.equal(edited.status, 200, JSON.stringify(edited.jsonBody));
  const now = await repository.getListing(listing.id);
  assert.equal(now.pieces.length, 3, 'now sold piece by piece');
  assert.equal(now.status, 'active', 'back on sale');
  assert.ok(now.fixRequest.fixedAt, 'fix settled');
  assert.equal((await attentionRoute(req({ headers: shop }), ctx)).jsonBody.fixes.some((entry) => entry.id === listing.id), false);
  assert.equal((await checkOf(listing.id)).status, 'removed', 'its Photo check closed: it was not 1 item');
  assert.deepEqual((await caseOf(listing.id)).known, { items: 3, by: 'operator' });
});
await check('a fix can be withdrawn, putting a paused listing back on sale; and only a listing sent back can change shape', async () => {
  await forget(); answer('{"items": 1}');
  const made = await listOne(await upload('photos/shelf.jpg'), found, { oneItem: true });
  const plain = await editListingRoute(req({ headers: shop, params: { id: made.jsonBody.listing.id }, body: {
    pieces: [{ title: 'A', priceMinor: 1_00_000, boxes: [found[0]] }, { title: 'B', priceMinor: 1_00_000, boxes: [found[1]] }],
  } }), ctx);
  assert.equal(plain.status, 400, 'not without a fix request');
  await opsListingFixRoute(req({ headers: shop, params: { id: made.jsonBody.listing.id }, body: { kind: 'details', note: 'Say what is in the box.', pause: true } }), ctx);
  assert.equal((await repository.getListing(made.jsonBody.listing.id)).status, 'draft');
  await opsListingFixRoute(req({ headers: shop, params: { id: made.jsonBody.listing.id }, body: { cancel: true } }), ctx);
  const back = await repository.getListing(made.jsonBody.listing.id);
  assert.equal(back.status, 'active'); assert.ok(back.fixRequest.cancelledAt);
});
await check('"Fine": the listing stands as listed - learned, its Photo check closed as 1 item, a paused fix withdrawn; photos shown', async () => {
  await forget(); answer('{"items": 5}');
  const made = await listOne(await upload('scan/boxed-figures.jpg'), boxesOf('boxed-figures.jpg'), { oneItem: true });
  const id = made.jsonBody.listing.id;
  await opsListingFixRoute(req({ headers: shop, params: { id }, body: { kind: 'items', note: 'Please mark each figure.', pause: true } }), ctx);
  const row = await caseOf(id);
  assert.equal(row.photos.length, 1, 'the listing\'s photos for the operator');
  assert.ok((await checkOf(id)).photos.length === 1, 'and on its Photo check');
  const fine = await opsPhotoFineRoute(req({ headers: shop, params: { listingId: id } }), ctx);
  assert.equal(fine.status, 200, JSON.stringify(fine.jsonBody));
  const now = await repository.getListing(id);
  assert.equal(now.status, 'active', 'back on sale');
  assert.ok(now.fixRequest.cancelledAt, 'nothing left to fix');
  assert.equal(now.photoReview.verdict, 'fine');
  assert.equal(now.bundleCount.charged, 1, 'one fee');
  assert.equal((await checkOf(id)).status, 'kept');
  assert.deepEqual((await caseOf(id)).known, { items: 1, by: 'operator' });
});
await check(`a seller whose "1 item" is found wrong ${WRONG_CLAIMS_FLAG} times is flagged as doing it on purpose`, async () => {
  answer('{"items": 5}');
  // One wrong already (the corrected one above) and one closed by the seller's own fix; one more decided by an operator.
  for (let n = 0; n < WRONG_CLAIMS_FLAG; n += 1) {
    await forget(); answer('{"items": 5}');
    const made = await listOne(await upload('scan/boxed-figures.jpg'), boxesOf('boxed-figures.jpg'), { oneItem: true });
    const open = await checkOf(made.jsonBody.listing.id);
    assert.equal((await decide(open, 'removed')).status, 200);
  }
  const record = (await learning()).sellers.find((seller) => seller.id === session.jsonBody.user.id);
  assert.ok(record.wrong >= WRONG_CLAIMS_FLAG); assert.equal(record.flagged, true);
  PC.setItemAsker(null);
});

console.log(`\n${passed} checks passed`);
