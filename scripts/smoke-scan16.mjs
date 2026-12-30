/**
 * Smoke test for the sixteenth scan's fixes: offers and rewards that go to
 * one order only, figures that leave out what offers took off, long fee books
 * and reward lists, ended hunts on a product's page, and addresses with a
 * stray `%`.
 * Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import {
  C, O, SHOT, fns, dist, repository, ctx, req, call, check, good, seller, newBuyer, order, changeOrder, changeUser, listing, cart, now,
} from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const [PR, CU, SR, LY, BD, DN, IN, AF, B] = await Promise.all([
  'pro-routes.js', 'customer-routes.js', 'seller-routes.js', 'loyalty-routes.js', 'board-routes.js', 'dna-routes.js',
  'insight-routes.js', 'affiliate-routes.js', 'billing-routes.js',
].map(at));
const api = (file) => import(new URL(`api/src/${file}`, dist));
const [billing, loyalty, chunked, suspension, { decoded }] = await Promise.all([
  api('billing.js'), api('loyalty.js'), api('chunked.js'), api('suspension.js'), at('http.js'),
]);

const { indiaMonth } = await import(new URL('shared/india-time.js', dist));

const to = (route, who, params, body, query = {}) => route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const ok = async (answer) => {
  const { status, jsonBody } = await answer;
  assert.ok(status < 300, `${status} ${JSON.stringify(jsonBody)}`);
  return jsonBody;
};
await changeUser(seller.id, { cancelFlag: null, pro: { until: new Date(Date.now() + 9e9).toISOString(), grants: [], history: [] } });
const pay = (buyer, id) => call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT });
const off = async (id) => (await order(id)).offerDiscountMinor ?? 0;
const quarter = { type: 'percent', value: 25 };
const firstOrder = [{ id: 'f', kind: 'first_order', discount: quarter }];
const earlyBird = (more) => [{ id: 'e', kind: 'early_bird', discount: quarter, ...more }];
const delivered = (id) => changeOrder(id, { status: 'delivered', completedAt: now(), receivedAt: now() });
/** Bought, paid for and here. */
const bought = async (buyer, item) => {
  const id = await cart(buyer, item);
  // The checkout shows what loyalty takes off, as it does before anybody pays.
  await ok(to(O.checkoutRoute, buyer, { id }));
  await good(pay(buyer, id));
  await good(call(O.settleClaimRoute, seller, id, { accept: true }));
  return id;
};
/** Everyone pays at once; whoever is told the price moved looks again and pays that. */
const everyonePays = async (pairs) => {
  const answers = await Promise.all(pairs.map(([buyer, id]) => pay(buyer, id)));
  for (const [n, { status, jsonBody }] of answers.entries()) {
    if (status < 300) continue;
    // Two checkouts of one buyer reprice each other: that one is asked to look again too.
    assert.ok(['price_changed', 'changed_meanwhile'].includes(jsonBody.error), JSON.stringify(jsonBody));
    const again = await pay(...pairs[n]);
    if (again.jsonBody?.error !== 'price_changed') { await good(again); continue; }
    await good(pay(...pairs[n]));
  }
  return Promise.all(pairs.map(([, id]) => off(id)));
};

/* ── One order only ─────────────────────────────────────────────────────── */

await check('a first-order offer goes to one of two items already in the cart, one after the other', 1, async () => {
  const [a, b] = [await listing({ offers: firstOrder }), await listing({ offers: firstOrder })];
  const buyer = await newBuyer();
  const [x, y] = [await cart(buyer, a), await cart(buyer, b)];
  assert.deepEqual([await off(x), await off(y)], [25_000, 25_000], 'either could be the first');
  await good(pay(buyer, x));
  await good(pay(buyer, y));
  assert.deepEqual([await off(x), await off(y)], [25_000, 0]);
});
await check('and to one of two paid for at the same moment', 6, async () => {
  const [a, b] = [await listing({ offers: firstOrder }), await listing({ offers: firstOrder })];
  const buyer = await newBuyer();
  const offs = await everyonePays([[buyer, await cart(buyer, a)], [buyer, await cart(buyer, b)]]);
  assert.deepEqual(offs.sort((m, n) => m - n), [0, 25_000]);
});
await check('early-bird spots go to as many orders as there are, however many pay at once', 3, async () => {
  const item = await listing({ offers: earlyBird({ limit: 2 }) });
  const pairs = [];
  for (let n = 0; n < 5; n += 1) { const buyer = await newBuyer(); pairs.push([buyer, await cart(buyer, item)]); }
  const offs = await everyonePays(pairs);
  assert.equal(offs.filter(Boolean).length, 2, String(offs));
});
await check('a cart opened in time loses the early-bird price once the spots or the date have gone', 1, async () => {
  const item = await listing({ offers: earlyBird({ limit: 1 }) });
  const [quick, slow] = [await newBuyer(), await newBuyer()];
  const [x, y] = [await cart(quick, item), await cart(slow, item)];
  await good(pay(quick, x));
  await ok(to(O.checkoutRoute, slow, { id: y }));
  assert.equal(await off(y), 0);
  const dated = await listing({ offers: earlyBird({ until: new Date(Date.now() + 400).toISOString() }) });
  const z = await cart(slow, dated);
  assert.equal(await off(z), 25_000);
  await new Promise((done) => { setTimeout(done, 500); });
  assert.equal((await pay(slow, z)).jsonBody.error, 'price_changed');
  assert.equal(await off(z), 0);
});
await check('a spot is kept for whoever has been told what to send, and freed when they give up', 1, async () => {
  const item = await listing({ offers: earlyBird({ limit: 1 }) });
  const [holder, other] = [await newBuyer(), await newBuyer()];
  const [x, y] = [await cart(holder, item), await cart(other, item)];
  await good(call(O.holdForPaymentRoute, holder, x, {}));
  assert.equal((await pay(other, y)).jsonBody.error, 'price_changed');
  await good(pay(holder, x));
  assert.deepEqual([await off(x), await off(y)], [25_000, 0]);

  const again = await listing({ offers: earlyBird({ limit: 1 }) });
  const [p, q] = [await cart(holder, again), await cart(other, again)];
  await good(call(O.holdForPaymentRoute, holder, p, {}));
  await changeOrder(p, { stockHold: null, priceHeldUntil: null });
  await repository.mutateSiteContent(`offer-claims-item:${again.id}`, (row) => ({
    ...row, data: { rows: row.data.rows.map((entry) => ({ ...entry, at: new Date(Date.now() - 120_000).toISOString() })) },
  }));
  await good(pay(other, q));
  assert.equal(await off(q), 25_000);
});
await check('a placed early-bird order keeps its price when somebody else cancels or orders', 1, async () => {
  const item = await listing({ offers: earlyBird({ limit: 1 }) });
  const [a, b] = [await newBuyer(), await newBuyer()];
  const x = await bought(a, item);
  await bought(b, item);
  await bought(a, await listing());
  assert.equal(await off(x), 25_000);
});
await good(to(LY.saveCardRoute, seller, {}, { name: 'Scan 16', rewards: [null, { kind: 'percent_off', bp: 2500 }] }));
await check('one loyalty reward comes off one of two orders placed at the same moment', 5, async () => {
  const buyer = await newBuyer();
  const item = await listing();
  await delivered(await bought(buyer, item));
  // The second stamp's reward: both could bring it.
  const [x, y] = [await cart(buyer, await listing()), await cart(buyer, await listing())];
  for (const id of [x, y]) await ok(to(O.checkoutRoute, buyer, { id }));
  assert.deepEqual([await order(x), await order(y)].map((row) => row.loyaltyOffMinor ?? 0), [25_000, 25_000]);
  await everyonePays([[buyer, x], [buyer, y]]);
  assert.deepEqual([await order(x), await order(y)].map((row) => row.loyaltyOffMinor ?? 0).sort((a, b) => a - b), [0, 25_000]);
});

/* ── What was sold ──────────────────────────────────────────────────────── */

await check('every figure of a sale is what the buyer paid for it', 1, async () => {
  const shop = await newBuyer();
  const from = (await repository.getUserById(seller.id)).sellerProfile;
  await changeUser(shop.id, {
    capabilities: ['buy', 'sell'], pro: { until: new Date(Date.now() + 9e9).toISOString(), grants: [], history: [] },
    sellerProfile: { ...from, storefrontName: 'Quarter Off', username: 'quarteroff', handle: 'quarteroff', managers: [], followerCount: 0 },
  });
  const item = (await good(call(C.createListingRoute, shop, null, {
    title: 'Quarter off', priceMinor: 100_000, quantityAvailable: 5, sourcing: 'in_hand', category: 'Figures',
    deliveryEta: { minDays: 5, maxDays: 9 }, offers: firstOrder,
  }))).listing;
  await ok(to(PR.saveCostSheetRoute, shop, { id: item.id }, { sheet: { steps: [{ label: 'Item', amountMinor: 80_000 }] } }));
  const buyer = await newBuyer();
  const id = await cart(buyer, item);
  await good(pay(buyer, id));
  await good(call(O.settleClaimRoute, shop, id, { accept: true }));

  const [book] = (await ok(to(PR.costsRoute, shop, {}))).rows;
  assert.deepEqual([book.unitPriceMinor, book.orderUnitPriceMinor, book.quantity], [75_000, 75_000, 1], 'a ₹50 loss, not a ₹200 profit');
  const report = await ok(to(PR.salesReportRoute, shop, {}));
  assert.equal(report.totals.revenueMinor, 75_000);
  assert.equal((await ok(to(SR.sellDashboardRoute, shop, {}))).money.revenue30Minor, 75_000);
  assert.match(JSON.stringify(await ok(to(CU.customersRoute, shop, {}))), /"spentMinor":75000/);
  const insights = JSON.stringify(await ok(to(IN.interestRoute, shop, {})));
  assert.ok(!insights.includes('100000') || insights.includes('75000'), insights.slice(0, 400));
  // The platform fee stays on the shop's own price.
  assert.equal((await ok(to(B.myFeesRoute, shop, {}))).statement.lines[0].basisMinor, 100_000);
});

/* ── Lists with no end ──────────────────────────────────────────────────── */

/** The database's own limit on one document. */
const withLimit = async (fn) => {
  const real = repository.mutateSiteContent;
  let largest = 0;
  repository.mutateSiteContent = (id, change) => real.call(repository, id, (current) => {
    const next = change(current);
    largest = Math.max(largest, Buffer.byteLength(JSON.stringify(next)));
    assert.ok(largest <= 2 * 1048576, `${id} is too large`);
    return next;
  });
  try { await fn(); } finally { repository.mutateSiteContent = real; }
  return largest;
};
const feeLine = (n, at_ = now()) => ({
  id: `o:ord_${n}`, kind: 'shop', label: 'Good Smile Company 1/7 scale figure', link: `/order/ord_${n}`, at: at_,
  basisMinor: 100_000, kg: null, feeMinor: 3_000, gstMinor: 0, totalMinor: 3_000, beforeDiscountMinor: 3_000, via: 'direct',
});
await check('a shop with nine thousand sales still gets its fees page, and every sale is in it once', 1, async () => {
  const shop = await newBuyer();
  // The month it is in India, which is what the book goes by.
  const month = indiaMonth(now());
  // As it was kept before: one document, nearly full.
  await repository.mutateSiteContent(`fee-book-${shop.id}`, () => ({
    id: `fee-book-${shop.id}`, updatedBy: 'system', createdAt: now(), updatedAt: now(),
    data: { entries: Object.fromEntries(Array.from({ length: 5_000 }, (_, n) => [`o:ord_${n}`, { line: feeLine(n), month }])) },
  }));
  const template = await order(await bought(await newBuyer(), await listing()));
  const sales = Array.from({ length: 9_000 }, (_, n) => ({ ...template, id: `ord_${n}` }));
  const real = Object.getOwnPropertyDescriptor(repository, 'listOrdersForSeller').value;
  let shown = sales;
  repository.listOrdersForSeller = async (id) => (id === shop.id ? structuredClone(shown) : real(id));
  try {
    const owner = () => repository.getUserById(shop.id);
    await withLimit(async () => {
      const both = await Promise.all([billing.statementFor(repository, await owner()), billing.statementFor(repository, await owner())]);
      for (const statement of both) assert.equal(statement.lines.length, 9_000);
    });
    const book = await billing.loadFeeBook(repository, shop.id);
    assert.equal(Object.keys(book).length, 9_000);
    let rows = 0;
    for (let n = 1; ; n += 1) {
      const row = await repository.getSiteContent(n === 1 ? `fee-book-${shop.id}` : `fee-book-${shop.id}.${n}`);
      if (!row) break;
      rows += Object.keys(row.data.entries).length;
    }
    assert.equal(rows, 9_000, 'each kept in one place');
    // One called off this month goes, whichever document it is in.
    shown = sales.filter((row) => row.id !== 'ord_3' && row.id !== 'ord_8999');
    await billing.statementFor(repository, await owner());
    assert.equal(Object.keys(await billing.loadFeeBook(repository, shop.id)).length, 8_998);
  } finally { repository.listOrdersForSeller = real; }
});
await check('rewards carry on past one document, once each, and are used once', 1, async () => {
  const shopId = seller.id;
  const [buyer] = [await newBuyer()];
  const reward = (n) => ({
    id: `lc_x:${n}:1:${buyer.id}`, cardId: 'lc_x', cardName: 'Long', ownerId: shopId, shopName: 'S', buyerId: buyer.id, buyerName: 'R', round: n, stamp: 1,
    reward: { kind: 'free_gift', text: 'A sticker' }, orderId: 'o', itemName: 'Good Smile Company 1/7 scale figure', at: now(), valueMinor: 0, status: 'ready', usedAt: null,
  });
  const list = {
    read: (data) => data?.rewards ?? [], write: (rewards) => ({ rewards }), same: (a, b) => a.id === b.id,
  };
  const had = (await loyalty.loadIssued(repository, shopId)).length;
  const all = Array.from({ length: 6_000 }, (_, n) => reward(n));
  const largest = await withLimit(async () => {
    // Two adding the same ones, and the join of two documents between them.
    const [a, b] = await Promise.all([
      chunked.addChunked(repository, `loyalty-issued-${shopId}`, list, all),
      chunked.addChunked(repository, `loyalty-issued-${shopId}`, list, all.slice(0, 3_000)),
    ]);
    assert.equal(a.length + b.length, 6_000, 'each added by one of them');
  });
  assert.ok(largest < 700_000, String(largest));
  const rows = await loyalty.loadIssued(repository, shopId);
  assert.equal(rows.length, had + 6_000);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
  const bell = async () => (await repository.listNotifications(buyer.id, 50)).filter((row) => /gave you your reward/.test(row.title)).length;
  const id = encodeURIComponent(reward(10).id);
  const answers = await Promise.all([to(LY.useRewardRoute, seller, { id }, {}), to(LY.useRewardRoute, seller, { id }, {})]);
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 404]);
  assert.equal(await bell(), 1);
});

/* ── Pages ──────────────────────────────────────────────────────────────── */

await check('a hunt that ended, or whose hunter is suspended, is off the product page', 1, async () => {
  const reader = await newBuyer();
  const product = (await ok(to(DN.dnaTrendingRoute, reader, {}))).products.find((row) => row.sellers > 0);
  const view = async () => ok(to(DN.dnaViewRoute, reader, { id: product.id }));
  const before = (await view()).demand.hunting;
  const hunt = async () => {
    const buyer = await newBuyer();
    const { want } = await ok(to(DN.dnaWantRoute, buyer, { id: product.id }, { days: 30 }));
    const page = await view();
    assert.ok(page.hunts.some((row) => row.id === want.id));
    assert.equal(page.demand.hunting, before + 1);
    return { buyer, want };
  };
  const gone = async (id) => {
    const page = await view();
    assert.ok(!page.hunts.some((row) => row.id === id));
    assert.equal(page.demand.hunting, before);
  };
  const ended = await hunt();
  await repository.mutateWant(ended.want.id, ended.buyer.id, (want) => ({ ...want, expiresAt: new Date(Date.now() - 1_000).toISOString() }));
  await gone(ended.want.id);
  const out = await hunt();
  await suspension.setSuspended(repository, out.buyer.id, true, 'test');
  await gone(out.want.id);
});
await check('a stray % in an address is nothing found, not a crash', 1, async () => {
  assert.equal(decoded('%zz'), '%zz');
  assert.equal(decoded('a%20b'), 'a b');
  assert.equal(decoded(undefined), '');
  for (const id of ['%', '%zz', '%E0%A4']) {
    assert.equal((await to(BD.boardReadRoute, seller, { id })).status, 404, id);
    assert.equal((await to(LY.useRewardRoute, seller, { id }, {})).status, 404, id);
  }
});

console.log('\nscan 16: all passed');
process.exit(0);
