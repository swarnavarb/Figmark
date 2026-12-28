/**
 * The same button pressed twice, and two people answering at once.
 *
 * Each of these once paid somebody twice, took money that never arrived, or
 * kept five copies of one review. They only show when requests overlap, so the
 * store here is made to behave like the real one (see race-store.mjs).
 */
import assert from 'node:assert/strict';
import {
  O, P, R, fns, dist, repository, StaleWriteError, ctx, req, call, good, together, wins, check, later, storesOwn, seller, newBuyer,
  order, changeOrder, changeUser, wallet, listing, cart, claim, settle, cancel, paidOrder, delivered, won, extra, paidOn, owedBack, PROOF, TEXT, now, passed,
} from './race-kit.mjs';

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

console.log('Where to send it');
const SH = await import(new URL('shipping-routes.js', fns));
const { threadIdFor } = await import(new URL('shared/handles.js', dist));
const chat = async (buyer) => {
  const handles = [(await repository.getUserById(seller.id)).sellerProfile.username, (await repository.getUserById(buyer.id)).username];
  return repository.listMessages(threadIdFor(...handles.map((handle) => handle.toLowerCase())));
};
const askAddress = (buyer) => SH.addressAskRoute(req({ headers: seller.headers, params: { buyerId: buyer.id }, body: {} }), ctx);
await check('a shop asks for an address once, however many times it is pressed at once', 3, async () => {
  const buyer = await newBuyer();
  const ids = [await paidOrder(buyer, await listing()), await paidOrder(buyer, await listing())];
  for (const id of ids) await changeOrder(id, { shipTo: null, addressCheck: null });
  const before = (await chat(buyer)).length;
  const statuses = await together(askAddress(buyer), askAddress(buyer), askAddress(buyer));
  assert.deepEqual(statuses.sort(), [200, 429, 429]);
  assert.equal((await chat(buyer)).length, before + 1);
  for (const id of ids) assert.ok((await order(id)).addressCheck.askedAt);
});
await check('a request for an address that cannot be sent leaves nothing asked', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { shipTo: null, addressCheck: null });
  const { username } = await repository.getUserById(buyer.id);
  await changeUser(buyer.id, { username: null });
  assert.equal((await askAddress(buyer)).status, 409);
  assert.equal((await order(id)).addressCheck, null);
  await changeUser(buyer.id, { username });
  assert.equal((await askAddress(buyer)).status, 200);
});
await check('a buyer asks for another address once, however many times it is pressed at once', 3, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  const at = now();
  await changeUser(buyer.id, { shippingAddresses: [{
    id: 'adr_race', label: 'Office', name: 'Racer', phone: '+919000071377', line1: '1 Road', line2: '', locality: 'Bellandur', city: 'Bengaluru',
    state: 'Karnataka', pincode: '560103', isDefault: true, createdAt: at, updatedAt: at,
  }] });
  const before = (await chat(buyer)).length;
  const ask = () => call(SH.shipToRequestRoute, buyer, id, { addressId: 'adr_race' });
  assert.deepEqual((await together(ask(), ask())).sort(), [200, 409]);
  assert.equal((await chat(buyer)).length, before + 1);
  const { addressChange } = await order(id);
  assert.deepEqual([addressChange.status, Boolean(addressChange.messageId)], ['pending', true]);
});

console.log(`\n${passed} race checks passed`);
process.exit(0);
