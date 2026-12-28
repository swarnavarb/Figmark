/**
 * Smoke test for the fourteenth scan's fixes: PIN codes near a state border,
 * quick fills and timed sales keeping their shipping, refunded orders off the
 * crew's screens and out of the shop's figures, a lot's costs agreeing with
 * the profit book, and Pro tools shut on the server too.
 * Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import {
  C, O, SHOT, fns, dist, repository, ctx, req, check, seller, newBuyer, order, changeUser, listing, cart, claim, paidOrder,
} from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const [F, ST, SV, T, TG, PF, PR, TP, SC, PS, PW] = await Promise.all([
  'fulfilment-routes.js', 'store-routes.js', 'service-routes.js', 'tracking-routes.js', 'shop-tag-routes.js', 'profit-routes.js',
  'pro-routes.js', 'template-routes.js', 'showcase-routes.js', 'power-sale-routes.js', 'power-sale.js',
].map(at));
const shared = (file) => import(new URL(`shared/${file}`, dist));
const [{ addressProblems, INDIAN_STATES, stateForPin, statesForPin }, { repeatCustomerRate }, { splitLotCosts }, { BUILT_IN_ROUTE }] = await Promise.all(
  ['shipping.js', 'delivery-eta.js', 'lot-costs.js', 'routes.js'].map(shared));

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
const user = (id) => repository.getUserById(id);
const item = (id) => repository.getListing(id);
const bell = async (who, words) => (await repository.listNotifications(who.id, 300)).filter((row) => words.test(`${row.title} ${row.body}`));
const steps = (amountMinor) => [{ id: 'a', label: 'Item price', stage: 'buying', amountMinor }];
const callOff = async (id) => {
  await ok(to(O.cancelOrderRoute, seller, { id }, { reason: 'Out of stock', restock: true }));
  await ok(to(O.submitReversalRoute, seller, { id }, { screenshot: SHOT }));
  assert.equal((await order(id)).status, 'cancelled_reversed');
};
const newLot = async (name) => (await ok(to(F.createLotRoute, seller, {}, {
  name, originCountry: 'China', destinationCountry: 'India', routeName: BUILT_IN_ROUTE.name, routeSteps: BUILT_IN_ROUTE.steps,
}))).lot;
/** Without Pro until a check needs it. */
const pro = () => changeUser(seller.id, { pro: { until: new Date(Date.now() + 9e9).toISOString(), grants: [], history: [] } });

/* ── Addresses ───────────────────────────────────────────────────────────── */

await check('a PIN code near a border is taken for every state it can be in', 1, () => {
  const address = { name: 'A', phone: '9876543210', line1: '1 Road', locality: 'Area', city: 'Town' };
  const said = (pincode, state) => addressProblems({ ...address, pincode, state }).pincode;
  for (const [pincode, state] of [
    ['823001', 'Bihar'], ['821115', 'Bihar'], ['813203', 'Bihar'], ['396445', 'Gujarat'], ['396191', 'Gujarat'], ['396001', 'Gujarat'],
    ['396230', 'Dadra and Nagar Haveli and Daman and Diu'], ['362520', 'Dadra and Nagar Haveli and Daman and Diu'],
    ['247001', 'Uttar Pradesh'], ['246701', 'Uttar Pradesh'], ['262701', 'Uttar Pradesh'], ['262001', 'Uttar Pradesh'],
    ['244713', 'Uttarakhand'], ['249401', 'Uttarakhand'], ['160055', 'Punjab'], ['160017', 'Chandigarh'],
    ['609001', 'Tamil Nadu'], ['605602', 'Tamil Nadu'], ['605001', 'Puducherry'], ['533464', 'Puducherry'], ['673310', 'Puducherry'],
    ['403001', 'Goa'], ['737101', 'Sikkim'], ['744101', 'Andaman and Nicobar Islands'], ['682555', 'Lakshadweep'], ['194101', 'Ladakh'],
  ]) assert.equal(said(pincode, state), undefined, `${pincode} ${state}`);
  assert.match(said('560001', 'Kerala'), /Karnataka/);
  assert.match(said('247001', 'Bihar'), /Uttar Pradesh or Uttarakhand/);
  assert.match(said('800001', 'Kerala'), /Bihar/);
});

await check('the state a PIN code fills in is always one it can be in, and every state has some', 1, () => {
  const reached = new Set();
  for (let start = 100; start < 1000; start += 1) for (let next = 0; next < 10; next += 1) {
    const pin = `${start}${next}01`;
    const guess = stateForPin(pin);
    const states = statesForPin(pin);
    states.forEach((state) => reached.add(state));
    assert.equal(guess === null, states.length === 0, pin);
    if (guess) assert.ok(states.includes(guess), `${pin} ${guess}`);
  }
  assert.deepEqual(INDIAN_STATES.filter((state) => !reached.has(state)), []);
});

/* ── Quick fills and timed sales ─────────────────────────────────────────── */

await check('a quick fill keeps one charge, and prices by quantity', 1, async () => {
  const save = (terms) => to(TP.saveTemplateRoute, seller, {}, { name: 'Ship', category: 'Figures', terms: { quantity: 1, ...terms } });
  const kept = async (terms) => (await ok(save(terms))).template.terms;
  const flat = await kept({ shippingMinor: 15_000, shippingBands: [15_000] });
  assert.deepEqual([flat.shippingMinor, flat.shippingBands], [15_000, [15_000]]);
  const byQuantity = await kept({ shippingMinor: 1, shippingBands: [8_000, 12_000, 15_000] });
  assert.deepEqual([byQuantity.shippingMinor, byQuantity.shippingBands], [8_000, [8_000, 12_000, 15_000]]);
  const each = await kept({ shippingMinor: 5_000 });
  assert.deepEqual([each.shippingMinor, each.shippingBands], [5_000, null]);
  await refused(save({ shippingBands: [-1] }), 'invalid_shipping');
});

await check('an item in a timed sale keeps its shipping too', 1, async () => {
  await pro();
  const sale = (extra) => to(PS.powerSaleCreateRoute, seller, {}, {
    openingBody: 'Go', windowMinutes: 15, everyMinutes: 5, leadMinutes: 30,
    items: [{ title: 'Flat rate', priceMinor: 50_000, listPriceMinor: 80_000, quantity: 5, category: 'Figures', deliveryEta: { minDays: 5, maxDays: 9 }, ...extra }],
  });
  assert.equal((await sale({ shippingBands: ['free'] })).status, 400);
  const { sale: made } = await ok(sale({ shippingMinor: 15_000, shippingBands: [15_000] }));
  const read = () => repository.getPowerSale(seller.id, made.id);
  await repository.savePowerSale({ ...(await read()), openingAt: new Date(Date.now() - 31 * 60_000).toISOString() });
  for (let pass = 0; pass < 3 && !(await read()).items[0].listingId; pass += 1) await PW.advancePowerSale(repository, await read());
  const listed = await item((await read()).items[0].listingId);
  assert.deepEqual([listed.shippingMinor, listed.shippingBands], [15_000, [15_000]]);
});

/* ── Refunded orders ─────────────────────────────────────────────────────── */

await check('a cancelled and refunded order leaves the lot for everybody working it', 1, async () => {
  const [gone, stays, hand, carrier] = [await newBuyer(), await newBuyer(), await newBuyer(), await newBuyer()];
  const lot = await newLot('Crew');
  const one = await listing({ sourcing: 'import', lotId: lot.id, quantityAvailable: 9 });
  const id = await paidOrder(gone, one);
  const kept = await paidOrder(stays, one);
  for (const each of [id, kept]) await repository.updateOrder({ ...(await order(each)), unitWeightGrams: 500 });
  await repository.updateLot({
    ...(await repository.getLot(seller.id, lot.id)), handler: { handlerUserId: hand.id, handlerName: 'H', city: 'Pune' },
    forwarder: { forwarderUserId: carrier.id, companyName: 'Carrier', acceptance: 'accepted' },
  });
  const crew = async () => (await ok(to(ST.crewLotRoute, hand, { sellerId: seller.id, lotId: lot.id }))).items.map((row) => row.id).sort();
  const load = async () => {
    const row = (await ok(to(SV.consignmentsRoute, carrier))).consignments.find((entry) => entry.lot.id === lot.id);
    return [row.pieces, row.weightGrams];
  };
  const parcels = async () => (await ok(to(SV.distributionRoute, hand))).lots.find((entry) => entry.lot.id === lot.id).parcels;
  const board = async () => (await ok(to(F.lotBoardRoute, seller, { id: lot.id }))).customers.map((row) => row.buyerId);
  const people = async () => (await ok(to(SC.fillingLotsRoute, null))).lots.find((entry) => entry.id === lot.id)?.people;
  assert.deepEqual(await crew(), [id, kept].sort());
  assert.deepEqual([await load(), await parcels()], [[2, 1000], 2]);
  const before = await people();
  await callOff(id);
  assert.deepEqual(await crew(), [kept]);
  assert.deepEqual([await load(), await parcels()], [[1, 500], 1]);
  assert.deepEqual(await board(), [stays.id]);
  if (before !== undefined) assert.deepEqual([before, await people()], [2, 1]);
  await ok(to(T.noteOnLotRoute, seller, { id: lot.id }, { note: 'Customs is slow this week' }));
  assert.equal((await bell(gone, /Customs is slow/)).length, 0, 'their money is back: the lot is not their news');
  assert.equal((await bell(stays, /Customs is slow/)).length, 1);
});

await check('returning customers are those whose orders stayed sales', 1, () => {
  const placed = (buyer, status, paymentStatus = 'paid') => ({ buyerId: `b${buyer}`, status, paymentStatus, placedAt: new Date().toISOString() });
  const each = (status, paymentStatus) => Array.from({ length: 10 }, (_, buyer) => placed(buyer, status, paymentStatus));
  const once = each('delivered');
  assert.equal(repeatCustomerRate(once), 0);
  assert.equal(repeatCustomerRate([...once, ...each('cancelled_reversed', 'refunded')]), 0);
  assert.equal(repeatCustomerRate([...once, ...each('pending_payment', 'claimed')]), 0);
  assert.equal(repeatCustomerRate([...once, ...each('confirmed')]), 1);
});

await check('a tag counts what sold, not what was given back or never confirmed', 1, async () => {
  const shop = (await user(seller.id)).sellerProfile;
  await changeUser(seller.id, { sellerProfile: { ...shop, identity: [{ k: 'mumbai', l: 'Mumbai' }] } });
  const one = await listing({ tags: ['mumbai'], quantityAvailable: 9 });
  const sold = async () => (await ok(to(TG.tagInsightsRoute, seller))).tags.find((tag) => tag.key === 'mumbai').sold;
  const was = await sold();
  const [first, second] = [await newBuyer(), await newBuyer()];
  await claim(first, await cart(first, one));
  assert.equal(await sold(), was, 'nobody has checked that money yet');
  const id = await paidOrder(second, one);
  assert.equal(await sold(), was + 1);
  await callOff(id);
  assert.equal(await sold(), was);
});

/* ── Costs ───────────────────────────────────────────────────────────────── */

await check('a lot counts an order’s costs exactly as the profit book does', 1, async () => {
  await pro();
  const lot = await newLot('Costs');
  const plain = await listing({ sourcing: 'import', lotId: lot.id, quantityAvailable: 9, priceMinor: 50_000 });
  // Never put in the lot itself: only its order travels in it.
  const other = await listing({ sourcing: 'import', quantityAvailable: 9, priceMinor: 50_000 });
  const photo = await listing({ sourcing: 'import', lotId: lot.id, quantityAvailable: 3 });
  for (const one of [plain, other, photo]) await repository.updateListing({ ...(await item(one.id)), costSheet: { steps: steps(20_000), updatedAt: new Date().toISOString() } });
  const orders = {};
  for (const [name, one] of Object.entries({ plain, own: plain, other, single: photo, pair: photo })) orders[name] = await paidOrder(await newBuyer(), one);
  const piece = (id, priceMinor) => ({ id, title: id, priceMinor, box: null });
  for (const [name, pieces] of [['single', [piece('p1', 10_000)]], ['pair', [piece('p2', 10_000), piece('p3', 20_000)]]]) {
    await repository.updateOrder({ ...(await order(orders[name])), pieces });
  }
  await repository.updateOrder({ ...(await order(orders.other)), lotId: lot.id });
  const costs = async () => {
    const contents = await ok(to(F.lotContentsRoute, seller, { id: lot.id }));
    const book = (await ok(to(PR.costsRoute, seller))).rows;
    for (const row of contents.items) {
      const lines = book.filter((line) => line.orderId === row.id);
      const known = lines.every((line) => line.steps.length > 0);
      const total = lines.reduce((sum, line) => sum + line.quantity * line.steps.reduce((all, step) => all + step.amountMinor, 0), 0);
      assert.equal(row.costMinor, known ? total : null, 'the same as the book');
    }
    return Object.fromEntries(Object.entries(orders).map(([name, id]) => [name, contents.items.find((row) => row.id === id).costMinor]));
  };
  assert.deepEqual(await costs(), { plain: 20_000, own: 20_000, other: 20_000, single: null, pair: null }, 'a piece is not charged the whole photo');
  const save = (change) => ok(to(PR.saveOrderCostsBatchRoute, seller, {}, { changes: [change] }));
  await save({ orderId: orders.own, steps: steps(35_000) });
  await save({ orderId: orders.single, pieceId: 'p1', steps: steps(6_000) });
  await save({ orderId: orders.pair, pieceId: 'p2', steps: steps(4_000) });
  assert.deepEqual(await costs(), { plain: 20_000, own: 35_000, other: 20_000, single: 6_000, pair: null });
  await save({ orderId: orders.pair, pieceId: 'p3', steps: steps(9_000) });
  assert.equal((await costs()).pair, 13_000);
  const line = { orderId: 'a', itemName: 'a', buyerName: 'b', quantity: 3, revenueMinor: 50_000, unitWeightGrams: 0 };
  const split = splitLotCosts({ freightMinor: 1_000 }, [{ ...line, costMinor: 13_000 }]);
  assert.deepEqual([split.rows[0].landedMinor, split.rows[0].marginMinor], [14_000, 36_000]);
});

/* ── Pro ─────────────────────────────────────────────────────────────────── */

await check('without Pro no calculator is kept, and an item is listed without its costs', 1, async () => {
  const calculator = { name: 'Air', currency: 'USD', rate: 88, lines: [] };
  const costed = { title: 'Costed', priceMinor: 9_000, quantityAvailable: 2, sourcing: 'in_hand', category: 'Figures', deliveryEta: { minDays: 3, maxDays: 5 }, costSheet: { templateId: null, templateName: null, steps: steps(5_000) } };
  await pro();
  await ok(to(PF.saveProfitTemplateRoute, seller, {}, calculator));
  assert.equal((await ok(to(C.createListingRoute, seller, {}, costed))).listing.costSheet.steps.length, 1);
  await changeUser(seller.id, { pro: null });
  await refused(to(PF.saveProfitTemplateRoute, seller, {}, calculator), 'pro_required');
  const plain = (await ok(to(C.createListingRoute, seller, {}, costed))).listing;
  assert.equal((await item(plain.id)).costSheet ?? null, null);
});

console.log('\nscan 14: all passed');
process.exit(0);
