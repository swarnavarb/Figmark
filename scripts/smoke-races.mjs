/**
 * The same button pressed twice, and two people answering at once.
 *
 * Each of these once paid somebody twice, took money that never arrived, or
 * kept five copies of one review. They only show when requests overlap, so the
 * store here is made to behave like the real one (see race-store.mjs).
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';
import { behaveLikeCosmos } from './race-store.mjs';
import { verifiedSignup } from './verified-signup.mjs';

process.env.FIGMARK_UNDO_WINDOW_MS = '0';
process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();

const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const { loginRoute, signupRoute } = await import(new URL('auth-routes.js', fns));
const O = await import(new URL('order-routes.js', fns));
const C = await import(new URL('catalog-routes.js', fns));
const P = await import(new URL('profile-routes.js', fns));
const R = await import(new URL('report-routes.js', fns));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { StaleWriteError } = await import(new URL('api/src/data/concurrency.js', dist));
const repository = await getRepository();
await behaveLikeCosmos(repository, dist);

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
/** All at once. No answer may be a crash. */
const together = async (...calls) => {
  const answers = await Promise.all(calls);
  for (const { status, jsonBody } of answers) assert.ok(status < 500, `${status} ${JSON.stringify(jsonBody)}`);
  return answers.map(({ status }) => status);
};
const wins = (statuses) => statuses.filter((status) => status < 300).length;
let passed = 0;
/** Several rounds: which of the two gets there first is not the same each time. */
const check = async (name, rounds, fn) => {
  for (let round = 0; round < rounds; round += 1) await fn(round);
  passed += 1;
  console.log(`  ok  ${name}`);
};
/** The store's own method: orders are read through a view (lot-view.ts), which would hand back a wrapper of whatever replaces it. */
const storesOwn = (name) => Object.getOwnPropertyDescriptor(repository, name).value;
const later = (ms, fn) => new Promise((resolve) => { setTimeout(resolve, ms); }).then(fn);

const SHOT = 'data:image/png;base64,iVBORw0KGgo=';
const PROOF = '/api/photos/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg';
const TEXT = 'Lovely figure, arrived safe and well packed.';
const now = () => new Date().toISOString();
const signIn = async (identifier) => {
  const { jsonBody } = await loginRoute(req({ body: { identifier, password: 'figmark123' } }), ctx);
  return { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
};
const seller = await signIn('demo@figmark.in');
let people = 0;
const newBuyer = async () => {
  people += 1;
  const { jsonBody } = await verifiedSignup(signupRoute)(req({ body: {
    acceptTerms: true, displayName: `Racer ${people}`, email: `racer${people}@figmark.example`,
    phone: `+91900008${1000 + people}`, password: 'longenough1',
  } }), ctx);
  const buyer = { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
  await changeUser(buyer.id, { reversalDetails: { method: 'UPI', identifier: `racer${people}@upi`, accountName: 'Racer', updatedAt: now() } });
  return buyer;
};
const order = (id) => repository.getOrder(id);
const changeOrder = async (id, change) => repository.updateOrder({ ...(await order(id)), ...change });
const changeUser = async (id, change) => repository.updateUser({ ...(await repository.getUserById(id)), ...change });
const wallet = async (buyer) => (await repository.getUserById(buyer.id)).storeCredits ?? [];
const listing = async (extra = {}) => (await good(call(C.createListingRoute, seller, null, {
  title: 'Race item', priceMinor: 100_000, quantityAvailable: 20, sourcing: 'in_hand', category: 'Figures',
  deliveryEta: { minDays: 20, maxDays: 25 }, ...extra,
}))).listing;
const cart = async (buyer, item) => (await good(call(C.createOrderRoute, buyer, null, { listingId: item.id, quantity: 1 }))).order.id;
const claim = async (buyer, id, body = {}) => {
  await changeUser(seller.id, { cancelFlag: null });
  return call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT, ...body });
};
const settle = (id, body = { accept: true }) => call(O.settleClaimRoute, seller, id, body);
const cancel = (id) => call(O.cancelOrderRoute, seller, id, { reason: 'Out of stock', restock: true });
const paidOrder = async (buyer, item, body) => {
  const id = await cart(buyer, item);
  await good(claim(buyer, id, body));
  await good(settle(id));
  return id;
};
const delivered = async (buyer) => {
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { status: 'delivered', completedAt: now(), receivedAt: now() });
  return id;
};
const won = (amountMinor) => ({
  id: 'won1', storeId: seller.id, kind: 'manual', storeName: 'Shop', amountMinor, spentMinor: 0, spends: [], createdAt: now(), expiresAt: null,
});
const extra = (id, amountMinor, more = {}) => ({
  id: `crd_${id}`, createdAt: now(), amountMinor, batchId: null, refundedMinor: 0, refundedAt: null, refundedBy: null,
  status: 'open', origin: 'overpaid', ...more,
});
const paidOn = async (id) => ((await order(id)).payments ?? []).reduce((sum, payment) => sum + payment.amountMinor, 0);
const owedBack = async (id) => ((await order(id)).credits ?? []).filter((credit) => credit.origin === 'cancelled').reduce((sum, credit) => sum + credit.amountMinor, 0);

console.log('Money, two requests at once');

const offerRefund = async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { offerRefundDueMinor: 30_000, credits: [extra(id, 30_000, { status: 'choosing', origin: 'offer', choice: true, chosen: null, storeCreditOfferMinor: 35_000 })] });
  return { buyer, id };
};
await check('a refund and store credit chosen together pay only one of them', 6, async (round) => {
  const { buyer, id } = await offerRefund();
  const statuses = await together(
    call(O.chooseOfferRefundRoute, buyer, id, { choice: 'store_credit' }),
    later(round * 4, () => call(O.chooseOfferRefundRoute, buyer, id, { choice: 'refund' })),
  );
  assert.equal(wins(statuses), 1);
  const [credit] = (await order(id)).credits;
  assert.equal((await wallet(buyer)).length, credit.chosen === 'store_credit' ? 1 : 0, `chosen ${credit.chosen}`);
  assert.equal(credit.status, credit.chosen === 'store_credit' ? 'refunded' : 'open');
});

await check('store credit that cannot be added leaves the choice open, the money still owed', 1, async () => {
  const { buyer, id } = await offerRefund();
  const real = storesOwn('updateUser');
  repository.updateUser = async (user) => { if (user.id === buyer.id) throw new StaleWriteError(); return real(user); };
  const { status } = await call(O.chooseOfferRefundRoute, buyer, id, { choice: 'store_credit' });
  repository.updateUser = real;
  assert.equal(status, 409);
  const after = await order(id);
  assert.deepEqual([after.credits[0].status, after.credits[0].chosen, after.offerRefundDueMinor], ['choosing', null, 30_000]);
  assert.equal((await wallet(buyer)).length, 0);
  await good(call(O.chooseOfferRefundRoute, buyer, id, { choice: 'store_credit' }));
  assert.equal((await wallet(buyer)).length, 1);
});

await check('an order paid with store credit, cancelled twice, gives the credit back and owes no cash', 6, async (round) => {
  const buyer = await newBuyer();
  await changeUser(buyer.id, { storeCredits: [won(150_000)] });
  const id = await cart(buyer, await listing());
  await good(claim(buyer, id));
  assert.equal((await wallet(buyer))[0].spentMinor, 100_000);
  assert.equal(wins(await together(cancel(id), later(round * 6, () => cancel(id)))), 1);
  assert.equal((await wallet(buyer))[0].spentMinor, 0);
  assert.equal(await owedBack(id), 0);
});

await check('a cancel that loses to another change, pressed again, still owes no cash for the credit', 3, async () => {
  const buyer = await newBuyer();
  await changeUser(buyer.id, { storeCredits: [won(150_000)] });
  const id = await cart(buyer, await listing());
  await good(claim(buyer, id));
  const real = storesOwn('updateOrder');
  let refused = false;
  repository.updateOrder = async (saved) => {
    if (saved.id === id && !refused) { refused = true; throw new StaleWriteError(); }
    return real(saved);
  };
  const first = await cancel(id);
  repository.updateOrder = real;
  assert.equal(first.status, 409);
  assert.equal((await wallet(buyer))[0].spentMinor, 100_000, 'nothing returned for a cancel that did not happen');
  await good(cancel(id));
  assert.equal((await wallet(buyer))[0].spentMinor, 0);
  assert.equal(await owedBack(id), 0);
});

await check('two extra payments moved onto one order both arrive', 6, async () => {
  const buyer = await newBuyer();
  const item = await listing();
  const sources = [];
  for (let i = 0; i < 2; i += 1) {
    const id = await paidOrder(buyer, item);
    await changeOrder(id, { credits: [extra(id, 20_000)] });
    sources.push(id);
  }
  const target = await paidOrder(buyer, await listing({ advancePercent: 40 }), { plan: 'advance' });
  const before = await paidOn(target);
  await together(...sources.map((id) => call(O.applyCreditRoute, seller, id, { targetOrderId: target })));
  const taken = (await Promise.all(sources.map(order))).reduce((sum, source) => sum + (source.credits[0].appliedMinor ?? 0), 0);
  assert.equal(await paidOn(target) - before, taken);
  assert.equal(taken, 40_000);
});

await check('an extra payment the other order can no longer take goes back whole', 1, async () => {
  const buyer = await newBuyer();
  const source = await paidOrder(buyer, await listing());
  await changeOrder(source, { credits: [extra(source, 20_000)] });
  const target = await paidOrder(buyer, await listing({ advancePercent: 40 }), { plan: 'advance' });
  const real = storesOwn('updateOrder');
  const before = await order(source);
  repository.updateOrder = async (saved) => { if (saved.id === target) throw new StaleWriteError(); return real(saved); };
  const { status } = await call(O.applyCreditRoute, seller, source, { targetOrderId: target });
  repository.updateOrder = real;
  assert.equal(status, 409);
  const after = await order(source);
  assert.deepEqual([after.credits[0].status, after.credits[0].appliedMinor ?? 0, after.credits[0].applications ?? []], ['open', 0, []]);
  assert.deepEqual([after.status, after.paymentStatus], [before.status, before.paymentStatus]);
  await good(call(O.applyCreditRoute, seller, source, { targetOrderId: target }));
});

await check('one store credit on two orders at once is spent once', 5, async () => {
  const buyer = await newBuyer();
  await changeUser(buyer.id, { storeCredits: [won(100_000)] });
  const ids = [await cart(buyer, await listing()), await cart(buyer, await listing())];
  await together(...ids.map((id) => claim(buyer, id)));
  const credited = (await Promise.all(ids.map(order))).flatMap((entry) => entry.payments ?? [])
    .filter((payment) => payment.kind === 'credit').reduce((sum, payment) => sum + payment.amountMinor, 0);
  const [credit] = await wallet(buyer);
  assert.equal(credited, credit.spentMinor);
  assert.ok(credited <= 100_000);
});

await check('kept credit comes back once when the seller turns the order down twice', 4, async () => {
  const buyer = await newBuyer();
  const item = await listing();
  const source = await paidOrder(buyer, item);
  await changeOrder(source, { status: 'cancelled', credits: [extra(source, 60_000, { status: 'held', origin: 'cancelled' })] });
  const id = await cart(buyer, await listing());
  await good(claim(buyer, id));
  assert.equal((await order(source)).credits[0].appliedMinor, 60_000);
  assert.equal(wins(await together(settle(id, { accept: false, reason: 'Not received' }), settle(id, { accept: false, reason: 'Not received' }))), 1);
  const [credit] = (await order(source)).credits;
  assert.deepEqual([credit.status, credit.appliedMinor], ['held', 0]);
  assert.equal(((await order(id)).payments ?? []).filter((payment) => payment.kind === 'credit').length, 0);
});

await check('a payment accepted and refused at once is answered once', 5, async () => {
  const buyer = await newBuyer();
  const id = await cart(buyer, await listing());
  await good(claim(buyer, id));
  assert.equal(wins(await together(settle(id), settle(id, { accept: false, reason: 'Not received' }))), 1);
});

console.log('Reviews, posts and reports, sent several times at once');
const SIX = [1, 2, 3, 4, 5, 6];

await check('one review an order', 3, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  assert.equal(wins(await together(...SIX.map(() => call(O.reviewRoute, buyer, id, { rating: 1, body: TEXT })))), 1);
  assert.equal((await repository.listReviewsForOrder(id)).length, 1);
});
await check('one review of a page a person', 3, async () => {
  const buyer = await newBuyer();
  await together(...SIX.map(() => call(P.writePageReviewRoute, buyer, seller.id, { rating: 1, body: TEXT, side: 'store' })));
  assert.equal((await repository.listStoreReviews(seller.id)).filter((review) => review.authorId === buyer.id).length, 1);
});
await check('one unboxing post an order', 3, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  const before = repository.posts.size;
  assert.equal(wins(await together(...SIX.map(() => call(O.unboxingRoute, buyer, id, { body: TEXT, photoUrls: [PROOF] })))), 1);
  assert.equal(repository.posts.size - before, 1);
  assert.ok(repository.posts.has((await order(id)).unboxingPostId));
});
await check('an unboxing post that fails can be sent again', 1, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  const real = storesOwn('createPost');
  repository.createPost = async () => { throw new StaleWriteError(); };
  const { status } = await call(O.unboxingRoute, buyer, id, { body: TEXT, photoUrls: [PROOF] });
  repository.createPost = real;
  assert.equal(status, 409);
  await good(call(O.unboxingRoute, buyer, id, { body: TEXT, photoUrls: [PROOF] }));
});
await check('every report filed at the same moment is kept', 2, async () => {
  const reviews = [...repository.reviews.values()].slice(0, 6);
  assert.ok(reviews.length >= 4);
  const filed = await Promise.all(reviews.map(async (review) => ({ review, by: await newBuyer() })));
  const statuses = await together(...filed.map(({ review, by }) => R.reportCreateRoute(req({
    headers: by.headers, body: { targetType: 'review', targetId: review.id, parentId: review.subjectId, reason: 'This review is about another shop.' },
  }), ctx)));
  assert.deepEqual(statuses, reviews.map(() => 201));
  const kept = [...repository.siteContent.values()].flatMap((entry) => entry.data?.reports ?? []).map((report) => report.reporterId);
  for (const { by } of filed) assert.ok(kept.includes(by.id), 'a report was dropped');
});

console.log(`\n${passed} race checks passed`);
process.exit(0);
