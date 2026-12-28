/**
 * Smoke test for the thirteenth scan's fixes: what a shop's helper may read
 * and send, hidden collection photos, blocks on items, timed sales edited or
 * taken down during the members' window, shops with many lots, sales figures,
 * lot insights, the coach, reminders, suppliers told, taken-back messages and
 * content staff removed.
 * Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import {
  C, fns, dist, repository, ctx, req, check, seller, newBuyer, order, changeUser, listing, cart, claim, paidOrder, now,
} from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const [F, M, PR, CU, IN, CO, CL, Q, PS, PW] = await Promise.all([
  'fulfilment-routes.js', 'message-routes.js', 'pro-routes.js', 'customer-routes.js', 'insight-routes.js', 'coach-routes.js',
  'collection-routes.js', 'quest-routes.js', 'power-sale-routes.js', 'power-sale.js',
].map(at));
const { changeReports } = await import(new URL('api/src/moderation.js', dist));
const { BUILT_IN_ROUTE } = await import(new URL('shared/routes.js', dist));

const to = (route, who, params, body, query = {}) => route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const ok = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
const refused = async (answer, code) => {
  const { status, jsonBody } = await answer;
  assert.equal(jsonBody?.error, code, `${status} ${JSON.stringify(jsonBody)}`);
};
const bell = async (who, words) => (await repository.listNotifications(who.id, 300)).filter((row) => !words || words.test(`${row.title} ${row.body}`));
const user = (id) => repository.getUserById(id);
const item = (id) => repository.getListing(id);
const handleOf = async (who, start) => {
  if (!(await user(who.id)).username) await changeUser(who.id, { username: `${start}${who.id.slice(-6).toLowerCase()}` });
  return (await user(who.id)).username;
};
const block = async (who, target) => changeUser(who.id, { messageBlocks: [...((await user(who.id)).messageBlocks ?? []), target.id] });

await changeUser(seller.id, { pro: { until: new Date(Date.now() + 9e9).toISOString(), grants: [], history: [] } });
const helper = async (permissions) => {
  const person = await newBuyer();
  await changeUser(person.id, { capabilities: ['buy', 'sell'] });
  const shop = (await user(seller.id)).sellerProfile;
  await changeUser(seller.id, { sellerProfile: { ...shop, managers: [...(shop.managers ?? []), { userId: person.id, displayName: 'Helper', permissions, addedAt: now() }] } });
  return person;
};
const store = { store: seller.id };

/* ── What a helper may read and send ─────────────────────────────────────── */

await check('a helper who only sees the numbers gets no address, and writes to nobody', 1, async () => {
  const [numbers, packer, poster] = [await helper(['analytics']), await helper(['analytics', 'lots']), await helper(['analytics', 'posts'])];
  const buyer = await newBuyer();
  const one = await listing();
  const id = await paidOrder(buyer, one);
  const address = { addressId: 'a', label: 'Home', name: 'B', phone: '9876543210', line1: '7 Secret Road', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
  await repository.updateOrder({ ...(await order(id)), shipTo: address });
  const read = async (who, query) => (await ok(to(CU.customerRoute, who, { buyerId: buyer.id }, undefined, query))).history.find((row) => row.orderId === id).shipTo;
  assert.equal(await read(numbers, store), null);
  assert.equal(await read(poster, store), null);
  assert.equal((await read(packer, store)).line1, '7 Secret Road', 'whoever sends the parcels still sees where to');
  assert.equal((await read(seller, {})).line1, '7 Secret Road');

  const words = { buyerIds: [buyer.id], text: 'New drop tonight' };
  await refused(to(CU.messageGroupRoute, numbers, {}, words, store), 'forbidden');
  await ok(to(CU.messageGroupRoute, poster, {}, words, store));
  await ok(to(C.toggleLikeRoute, buyer, { id: one.id }, {}));
  const saved = { kind: 'saved', listingId: one.id, buyerId: buyer.id };
  await repository.updateListing({ ...(await item(one.id)), quantityAvailable: 3, status: 'active' });
  await refused(to(PR.nudgeRoute, numbers, {}, saved, store), 'forbidden');
  await ok(to(PR.nudgeRoute, poster, {}, saved, store));
});

await check('a collection photo its owner hid is nowhere in what a visitor is sent', 1, async () => {
  const buyer = await newBuyer();
  await changeUser(buyer.id, { collection: [{
    orderId: 'o1', listingId: 'l', name: 'x', itemName: 'x', photos: ['/a.jpg', '/secret.jpg'], hiddenPhotos: ['/secret.jpg'], ownPhoto: '/secret.jpg',
    groupId: null, deliveredAt: now(), addedAt: now(),
  }] });
  const seen = await ok(to(CL.publicCollectionRoute, null, { id: buyer.id }));
  assert.equal(seen.items[0].photos.length, 1);
  assert.ok(!JSON.stringify(seen).includes('secret'));
  assert.equal((await ok(to(CL.myCollectionRoute, buyer))).items[0].ownPhoto, '/secret.jpg', 'the owner still has it');
});

/* ── Blocks ──────────────────────────────────────────────────────────────── */

await check('a block keeps two people apart on items, and undoing is always allowed', 1, async () => {
  const [buyer, other] = [await newBuyer(), await newBuyer()];
  const one = await listing();
  const two = await listing();
  const mine = (await ok(to(C.addCommentRoute, seller, { id: one.id }, { body: 'Ask away' }))).comment.id;
  const theirs = (await ok(to(C.addCommentRoute, other, { id: one.id }, { body: 'Is it boxed?' }))).comment.id;
  // Before the block: a follow and a save, to be taken back after it.
  await ok(to(C.toggleFollowRoute, buyer, { id: seller.id }, {}));
  await ok(to(C.toggleLikeRoute, buyer, { id: one.id }, {}));
  const was = (await user(seller.id)).messageBlocks ?? [];
  await block(seller, buyer);
  const heard = (await bell(seller)).length;
  assert.equal((await ok(to(C.toggleFollowRoute, buyer, { id: seller.id }, {}))).following, false);
  assert.equal((await ok(to(C.toggleLikeRoute, buyer, { id: one.id }, {}))).liked, false);
  await refused(to(C.toggleFollowRoute, buyer, { id: seller.id }, {}), 'blocked');
  await refused(to(C.toggleLikeRoute, buyer, { id: two.id }, {}), 'blocked');
  await refused(to(C.addCommentRoute, buyer, { id: one.id }, { body: 'Hello' }), 'blocked');
  await refused(to(C.reactToCommentRoute, buyer, { id: one.id, commentId: mine }, { kind: 'love' }), 'blocked');
  assert.equal((await bell(seller)).length, heard, 'the shop heard nothing of it');
  await changeUser(seller.id, { messageBlocks: was });
  // Two buyers apart: neither answers the other, both may still talk to the shop.
  await block(other, buyer);
  await refused(to(C.addCommentRoute, buyer, { id: one.id }, { body: 'No', replyToId: theirs }), 'blocked');
  await refused(to(C.reactToCommentRoute, buyer, { id: one.id, commentId: theirs }, { kind: 'love' }), 'blocked');
  await ok(to(C.addCommentRoute, buyer, { id: one.id }, { body: 'And the price?' }));
  await ok(to(C.toggleFollowRoute, buyer, { id: seller.id }, {}));
});

/* ── Timed sales ─────────────────────────────────────────────────────────── */

const minutesFromNow = (n) => new Date(Date.now() + n * 60_000);
const drop = async (more = {}) => {
  const { sale } = await ok(to(PS.powerSaleCreateRoute, seller, {}, {
    openingBody: 'Go', windowMinutes: 15, everyMinutes: 5, leadMinutes: 30,
    items: [{ title: 'Sale thing', priceMinor: 50_000, listPriceMinor: 80_000, quantity: 5, category: 'Figures', deliveryEta: { minDays: 5, maxDays: 9 }, ...more }],
  }));
  const read = () => repository.getPowerSale(seller.id, sale.id);
  await repository.savePowerSale({ ...(await read()), openingAt: minutesFromNow(-31).toISOString() });
  for (let pass = 0; pass < 3 && !(await read()).items[0].listingId; pass += 1) await PW.advancePowerSale(repository, await read());
  const id = (await read()).items[0].listingId;
  assert.ok(id, 'it dropped');
  return {
    id,
    card: () => repository.getPost(seller.id, id.replace('lst_', 'pst_')),
    opened: () => repository.getPost(seller.id, `${id.replace('lst_', 'pst_')}_public`),
    end: async () => PW.advancePowerSale(repository, await read(), { now: minutesFromNow(30) }),
    stop: () => ok(to(PS.powerSaleStopRoute, seller, { id: sale.id }, {})),
  };
};

await check('a price the shop changes during the window is the price after it', 1, async () => {
  for (const over of ['end', 'stop']) {
    const sale = await drop();
    await ok(to(C.editListingRoute, seller, { id: sale.id }, { priceMinor: 95_000 }));
    const card = await sale.card();
    assert.equal(card.drop.publicPriceMinor, 95_000, 'the card promises no other price');
    assert.ok(!card.body.includes('goes up'));
    await sale[over]();
    const after = await item(sale.id);
    assert.deepEqual([after.priceMinor, after.unlisted, after.memberWindow], [95_000, false, null]);
  }
  const untouched = await drop({ limitedDays: 5 });
  await ok(to(C.editListingRoute, seller, { id: untouched.id }, { title: 'Sale thing, boxed' }));
  await untouched.end();
  const after = await item(untouched.id);
  assert.equal(after.priceMinor, 80_000, 'left alone, it goes to the price it was scheduled with');
  assert.ok(Date.parse(after.expiresAt) > Date.now() + 4 * 86_400_000, 'and its limited days still count');
});

await check('a price changed after the window but before the clock passes is kept too', 1, async () => {
  const sale = await drop();
  const open = await item(sale.id);
  await repository.updateListing({ ...open, memberWindow: { ...open.memberWindow, endsAt: minutesFromNow(-1).toISOString() } });
  assert.equal((await item(sale.id)).priceMinor, 80_000);
  await ok(to(C.editListingRoute, seller, { id: sale.id }, { priceMinor: 70_000 }));
  assert.equal((await item(sale.id)).priceMinor, 70_000);
  await sale.end();
  assert.equal((await item(sale.id)).priceMinor, 70_000);
});

await check('an item taken down during the window stays down, and nobody is told it opened', 1, async () => {
  for (const over of ['end', 'stop']) {
    const sale = await drop({ limitedDays: 5 });
    await ok(to(C.deleteListingRoute, seller, { id: sale.id }, {}));
    await sale[over]();
    assert.ok(Date.parse((await item(sale.id)).expiresAt) <= Date.now(), 'still off sale');
    assert.equal(await sale.opened(), null);
  }
  const kept = await drop({ limitedDays: 5 });
  await kept.end();
  assert.ok(Date.parse((await item(kept.id)).expiresAt) > Date.now());
});

await check('a shop nobody can pay cannot schedule a sale', 1, async () => {
  const shop = (await user(seller.id)).sellerProfile;
  await changeUser(seller.id, { sellerProfile: { ...shop, payment: {} } });
  try {
    await refused(to(PS.powerSaleCreateRoute, seller, {}, { openingBody: 'Go', items: [] }), 'no_payment_details');
  } finally {
    await changeUser(seller.id, { sellerProfile: { ...(await user(seller.id)).sellerProfile, payment: shop.payment } });
  }
});

/* ── Figures ─────────────────────────────────────────────────────────────── */

const newLot = async (name, more = {}) => (await ok(to(F.createLotRoute, seller, {}, {
  name, originCountry: 'China', destinationCountry: 'India', routeName: BUILT_IN_ROUTE.name, routeSteps: BUILT_IN_ROUTE.steps, ...more,
}))).lot;

await check('sales are the ones the shop confirmed, in every report', 1, async () => {
  const [sure, unsure] = [await newBuyer(), await newBuyer()];
  const report = async () => (await ok(to(PR.salesReportRoute, seller))).totals;
  const before = await report();
  await paidOrder(sure, await listing());
  const said = await cart(unsure, await listing());
  await ok(claim(unsure, said));
  const after = await report();
  assert.deepEqual([after.orders - before.orders, after.customers - before.customers], [1, 1]);
  const row = (await ok(to(CU.customersRoute, seller))).customers.find((entry) => entry.id === unsure.id);
  assert.deepEqual([row.orders, row.spentMinor], [0, 0], 'listed as a customer, with nothing bought yet');
  const book = (await ok(to(PR.salesReportRoute, seller))).rows.find((entry) => entry.orderId === said);
  assert.equal(book.payment, 'claimed', 'and still in the spreadsheet, marked');
});

await check('insights: newest lot first, and a buyer is new in their first lot', 1, async () => {
  const buyer = await newBuyer();
  const lots = [];
  for (const [index, name] of ['First', 'Second'].entries()) {
    const lot = await newLot(name);
    await repository.updateLot({ ...(await repository.getLot(seller.id, lot.id)), createdAt: minutesFromNow(index * 10 - 60).toISOString() });
    await paidOrder(buyer, await listing({ sourcing: 'import', lotId: lot.id }));
    lots.push(lot);
  }
  const { perLot, cohorts } = await ok(to(IN.insightsRoute, seller));
  const names = perLot.map((lot) => lot.lotName).filter((name) => ['First', 'Second'].includes(name));
  assert.deepEqual(names, ['Second', 'First']);
  const cohort = (name) => cohorts.find((entry) => entry.lotName === name);
  assert.deepEqual([cohort('First').newCount, cohort('First').returningCount], [1, 0]);
  assert.deepEqual([cohort('Second').newCount, cohort('Second').returningCount], [0, 1]);
});

await check('a photo sold piece by piece is set against all its pieces', 1, async () => {
  const made = await listing({ quantityAvailable: 3 });
  const pieces = [30_000, 40_000, 50_000].map((priceMinor, index) => ({ id: `p${index}`, title: `Piece ${index}`, priceMinor, boxes: [], soldOrderId: null }));
  const sheet = (amountMinor) => ({ steps: [{ id: 'item', label: 'Item price', stage: 'buying', amountMinor }], updatedAt: now() });
  const margin = async (amountMinor) => {
    await repository.updateListing({ ...(await item(made.id)), pieces, priceMinor: 30_000, costSheet: sheet(amountMinor) });
    return (await CO.buildFor(repository, await user(seller.id), seller.id, true, true, true)).signals.margins?.find((entry) => entry.item.id === made.id);
  };
  assert.equal(await margin(60_000), undefined, '₹600 for what sells at ₹1,200 is no loss');
  const loss = await margin(130_000);
  assert.deepEqual([loss.sellsMinor, loss.profitMinor], [120_000, -10_000]);
});

/* ── Notices ─────────────────────────────────────────────────────────────── */

await check('nobody is reminded of what they cannot buy', 1, async () => {
  const buyer = await newBuyer();
  const one = await listing({ quantityAvailable: 1 });
  await ok(to(C.toggleLikeRoute, buyer, { id: one.id }, {}));
  const waiting = await cart(buyer, one);
  await paidOrder(await newBuyer(), one);
  await refused(to(PR.nudgeRoute, seller, {}, { kind: 'checkout', orderId: waiting }), 'not_on_sale');
  await refused(to(PR.nudgeRoute, seller, {}, { kind: 'saved', listingId: one.id, buyerId: buyer.id }), 'not_on_sale');
  assert.equal((await bell(buyer, /still there|on sale at/)).length, 0);
  const two = await listing({ quantityAvailable: 2 });
  await ok(to(PR.nudgeRoute, seller, {}, { kind: 'checkout', orderId: await cart(buyer, two) }));
});

await check('a supplier named or taken off by editing the lot is told, and only once', 1, async () => {
  const supplier = await newBuyer();
  const lot = await newLot('Edited');
  await ok(to(F.updateLotDetailsRoute, seller, { id: lot.id }, { supplierName: 'Sup', supplierHandle: await handleOf(supplier, 'sup') }));
  assert.equal((await bell(supplier, /made you the supplier/)).length, 1);
  await ok(to(F.updateLotDetailsRoute, seller, { id: lot.id }, { description: 'Two boxes' }));
  assert.equal((await bell(supplier)).filter((row) => row.kind === 'service_store').length, 1);
  await ok(to(F.updateLotDetailsRoute, seller, { id: lot.id }, { supplierName: '', supplierHandle: '' }));
  assert.equal((await bell(supplier, /took you off/)).length, 1);
});

await check('an older message taken back is counted off the notice', 1, async () => {
  const [ann, bob] = [await newBuyer(), await newBuyer()];
  await handleOf(ann, 'ann');
  const handle = await handleOf(bob, 'bob');
  const sent = [];
  for (const body of ['one', 'two', 'three']) {
    sent.push((await ok(to(M.sendMessageRoute, ann, { handle }, { body }))).message.id);
    await new Promise((resolve) => { setTimeout(resolve, 15); });
  }
  const notice = async () => (await bell(bob)).find((row) => row.kind === 'message');
  assert.match((await notice()).title, /3 messages/);
  await ok(to(M.deleteMessageRoute, ann, { handle }, { messageId: sent[0] }));
  assert.deepEqual([(await notice()).count, (await notice()).body], [2, 'three']);
  assert.match((await notice()).title, /2 messages/);
  await ok(to(M.deleteMessageRoute, ann, { handle }, { messageId: sent[1] }));
  assert.match((await notice()).title, /messaged you/);
  await ok(to(M.deleteMessageRoute, ann, { handle }, { messageId: sent[2] }));
  assert.equal(await notice(), undefined);
});

/* ── What staff removed ──────────────────────────────────────────────────── */

const takeDown = (targetType, targetId) => changeReports(repository, 'op', (rows) => [...rows, { id: `rep_${targetId}`, targetType, targetId, status: 'removed' }]);

await check('a page review staff removed is out of the collector page rating', 1, async () => {
  const [buyer, writer] = [await newBuyer(), await newBuyer()];
  const review = { id: `srv_${buyer.id}`, subjectId: buyer.id, authorId: writer.id, authorName: 'x', authorHandle: null, rating: 1, body: 'bad', side: 'person', createdAt: now(), updatedAt: now() };
  await repository.saveStoreReview(review);
  const count = async () => (await ok(to(Q.collectorRoute, null, { id: buyer.id }))).ratings.page.count;
  assert.equal(await count(), 1);
  await takeDown('store_review', review.id);
  assert.equal(await count(), 0);
});

await check('the coach does not ask for an answer to a question staff removed', 1, async () => {
  const one = await listing();
  const { comment } = await ok(to(C.addCommentRoute, await newBuyer(), { id: one.id }, { body: 'Is it boxed?' }));
  const asked = async () => (await CO.buildFor(repository, await user(seller.id), seller.id, true, true, true)).signals.questions.open.some((row) => row.listingId === one.id);
  assert.equal(await asked(), true);
  await takeDown('comment', comment.id);
  assert.equal(await asked(), false);
});

/* Last: it leaves the shop with a great many lots. */
await check('a shop with more than a hundred lots sees every one, and its orders under them', 1, async () => {
  const oldest = await newLot('Oldest');
  const id = await paidOrder(await newBuyer(), await listing({ sourcing: 'import', lotId: oldest.id }));
  const base = await repository.getLot(seller.id, oldest.id);
  for (let index = 0; index < 101; index += 1) {
    await repository.createLot({ ...base, id: `lot_many_${index}`, name: `N${index}`, createdAt: new Date(Date.now() + index + 1000).toISOString() });
  }
  assert.ok((await ok(to(F.myLotsRoute, seller))).lots.some((row) => row.lot.id === oldest.id));
  const book = await ok(to(PR.costsRoute, seller));
  assert.ok(book.lots.some((lot) => lot.id === oldest.id));
  assert.equal(book.rows.find((row) => row.orderId === id).lotId, oldest.id);
  // The real database: one shop's lots are asked for whole, the whole platform's are not.
  const { CosmosRepository } = await import(new URL('api/src/data/cosmos-repository.js', dist));
  const asked = [];
  const fake = Object.assign(Object.create(CosmosRepository.prototype), {
    snapshots: { rememberAll: (_name, rows) => rows },
    container: () => ({ items: { query: (spec) => { asked.push(spec.parameters.find((entry) => entry.name === '@limit').value); return { fetchAll: async () => ({ resources: [] }) }; } } }),
  });
  await fake.listLots({ sellerId: 'x' });
  await fake.listLots();
  assert.deepEqual(asked, [10_000, 100]);
});

console.log('scan 13 checks passed');
process.exit(0);
