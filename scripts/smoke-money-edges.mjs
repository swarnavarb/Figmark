/**
 * The odd corners of money: what an order, a request, an offer or a fee comes
 * to when two things happen to it, one after the other. Each of these once
 * left somebody owed the wrong amount, or an order nobody could move.
 */
import assert from 'node:assert/strict';
import { useFixtures } from './fixtures.mjs';
import { verifiedSignup } from './verified-signup.mjs';

process.env.FIGMARK_UNDO_WINDOW_MS = '0';
process.env.FIGMARK_RATE_LIMITS = 'off';
await useFixtures();

const dist = new URL('../api/dist/', import.meta.url);
const fns = new URL('api/src/functions/', dist);
const { loginRoute, signupRoute } = await import(new URL('auth-routes.js', fns));
const O = await import(new URL('order-routes.js', fns));
const C = await import(new URL('catalog-routes.js', fns));
const S = await import(new URL('seller-routes.js', fns));
const W = await import(new URL('service-work-routes.js', fns));
const { getRepository } = await import(new URL('api/src/data/index.js', dist));
const { getPhotoStore } = await import(new URL('api/src/storage/index.js', dist));
const { sendClosingReminders, settleDue } = await import(new URL('api/src/delivery.js', dist));
const { orderFeeLine } = await import(new URL('api/src/billing.js', dist));
const B = await import(new URL('shared/billing.js', dist));
const { actionsFor } = await import(new URL('shared/orders.js', dist));
const repository = await getRepository();
const photos = await getPhotoStore();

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
const PROOF = '/api/photos/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg';
const signIn = async (identifier) => {
  const { jsonBody } = await loginRoute(req({ body: { identifier, password: 'figmark123' } }), ctx);
  return { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
};
const seller = await signIn('demo@figmark.in');

let people = 0;
const newBuyer = async () => {
  people += 1;
  const { jsonBody } = await verifiedSignup(signupRoute)(req({ body: {
    acceptTerms: true, displayName: `Edge ${people}`, email: `edge${people}@figmark.example`,
    phone: `+91900007${1000 + people}`, password: 'longenough1',
  } }), ctx);
  const buyer = { id: jsonBody.user.id, headers: { authorization: `Bearer ${jsonBody.token}` } };
  await repository.updateUser({
    ...(await repository.getUserById(buyer.id)),
    reversalDetails: { method: 'UPI', identifier: `edge${people}@upi`, accountName: 'Edge', updatedAt: new Date().toISOString() },
  });
  return buyer;
};
const listing = async (extra = {}) => (await good(call(C.createListingRoute, seller, null, {
  title: 'Edge item', priceMinor: 100_000, quantityAvailable: 20, sourcing: 'in_hand', category: 'Figures',
  deliveryEta: { minDays: 20, maxDays: 25 }, ...extra,
}))).listing;
const cart = async (buyer, item) => (await good(call(C.createOrderRoute, buyer, null, { listingId: item.id, quantity: 1 }))).order;
const claim = async (buyer, id, body = {}) => {
  // The shop is not paused for the many cancellations these checks need.
  await repository.updateUser({ ...(await repository.getUserById(seller.id)), cancelFlag: null });
  return call(O.claimPaymentRoute, buyer, id, { reference: 'UTR1', screenshot: SHOT, ...body });
};
const settle = (id, body = { accept: true }) => call(O.settleClaimRoute, seller, id, body);
const cancel = (id, body = {}) => call(O.cancelOrderRoute, seller, id, { reason: 'Out of stock', restock: true, ...body });
const pay = async (buyer, id, body) => { await good(claim(buyer, id, body)); await good(settle(id)); };
const paidOrder = async (buyer, item, body) => {
  const { id } = await cart(buyer, item);
  await pay(buyer, id, body);
  return id;
};
const order = (id) => repository.getOrder(id);
const cancelledCredits = async (id) => ((await order(id)).credits ?? []).filter((credit) => credit.origin === 'cancelled');
const chatOf = async (person, text) => (await repository.listMessagesForHandles([(await repository.getUserById(person.id)).username])).filter((message) => message.body.includes(text));

/* ── The price while somebody is paying ────────────────────────────────── */
console.log('the price while somebody is paying');

const hold = (buyer, id) => call(O.holdForPaymentRoute, buyer, id, {});
const reprice = (item, priceMinor) => good(call(C.editListingRoute, seller, item.id, { priceMinor }));
/** Moves the end of this checkout's time to pay `minutes` into the past. */
const ranOut = async (id, minutes) => {
  const until = new Date(Date.now() - minutes * 60_000).toISOString();
  const saved = await order(id);
  await repository.updateOrder({ ...saved, priceHeldUntil: until, stockHold: saved.stockHold ? { until } : null });
};

for (const [name, extra] of [['a set number', {}], ['no fixed count', { quantityMode: 'multiple' }]]) {
  await check(`the shop raising the price does not change what a buyer was told to send (${name})`, async () => {
    const buyer = await newBuyer();
    const item = await listing(extra);
    const { id } = await cart(buyer, item);
    await good(hold(buyer, id));
    await reprice(item, 140_000);
    assert.equal((await good(call(O.checkoutRoute, buyer, id))).itemMinor, 100_000, 'the checkout still says the old price');
    await good(claim(buyer, id));
    const placed = await order(id);
    assert.equal(placed.unitPriceMinor, 100_000);
    assert.equal(placed.paymentClaim.amountMinor, 100_000);
    // The next buyer pays the new one.
    assert.equal((await cart(await newBuyer(), item)).unitPriceMinor, 140_000);
  });
}

await check('saying so just after the time ran out still counts at that price; much later it does not', async () => {
  const buyer = await newBuyer();
  const item = await listing();
  const { id } = await cart(buyer, item);
  await good(hold(buyer, id));
  await ranOut(id, 5);
  await reprice(item, 140_000);
  await good(claim(buyer, id));
  assert.equal((await order(id)).paymentClaim.amountMinor, 100_000);

  const late = await newBuyer();
  const other = await listing();
  const open = await cart(late, other);
  await good(hold(late, open.id));
  await ranOut(open.id, 120);
  await reprice(other, 140_000);
  const refused = await claim(late, open.id);
  assert.equal(refused.jsonBody.error, 'price_changed');
  assert.match(refused.jsonBody.message, /message the shop first/);
  assert.equal((await order(open.id)).placedAt, null);
});

await check('a price that moved before the buyer was told where to pay is shown first', async () => {
  const buyer = await newBuyer();
  const item = await listing();
  const { id } = await cart(buyer, item);
  await reprice(item, 140_000);
  const refused = await hold(buyer, id);
  assert.equal(refused.jsonBody.error, 'price_changed');
  await good(hold(buyer, id));
  assert.equal((await order(id)).unitPriceMinor, 140_000);
});

/* ── Settling, and the credit the shop keeps ───────────────────────────── */
console.log('settling, and the credit the shop keeps');

await check('a refund agreed out of kept credit leaves the rest of the credit alone', async () => {
  const { carryOutSettlement } = await import(new URL('api/src/settlement.js', dist));
  const { settlementOptions, settlementRest } = await import(new URL('shared/disputes.js', dist));
  const { keptCreditMinor } = await import(new URL('shared/payments.js', dist));
  for (const [kind, amountMinor, kept, sent] of [['refund', 30_000, 70_000, 30_000], ['store_credit', 30_000, 70_000, 0], ['refund', 100_000, 0, 100_000]]) {
    const buyer = await newBuyer();
    const id = await paidOrder(buyer, await listing());
    await good(cancel(id));
    const before = await order(id);
    await repository.updateOrder({ ...before, status: 'cancelled', credits: before.credits.map((credit) => ({ ...credit, status: 'held' })) });
    const offer = { kind, amountMinor, fromUserId: buyer.id };
    const said = settlementRest(offer, settlementOptions({ topic: 'general' }, await order(id)));
    assert.match(said, kept ? /₹700 stays theirs/ : /comes out of the ₹1,000/);
    await carryOutSettlement(repository, { id: `dsp_${id}`, orderId: id }, offer, false);
    const after = await order(id);
    assert.equal(keptCreditMinor(after), kept, `${kind}: what is still kept`);
    const open = after.credits.filter((credit) => credit.status === 'open').reduce((sum, credit) => sum + credit.amountMinor - credit.refundedMinor, 0);
    assert.equal(open, sent, `${kind}: what is owed`);
  }
});

await check('amounts with paise are not rounded', async () => {
  const { rupees } = await import(new URL('shared/money.js', dist));
  assert.deepEqual([rupees(150), rupees(120_000_00), rupees(0)], ['₹1.50', '₹1,20,000', '₹0']);
});

/* ── Calling an order off ──────────────────────────────────────────────── */
console.log('calling an order off');

await check('after a part refund, only the rest is owed', async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await good(call(O.startRefundRoute, seller, id, { amountMinor: 30_000, reason: 'Scratched box', screenshotUrl: PROOF }));
  await good(call(O.ackCreditRefundRoute, buyer, id, { received: true }));
  await good(cancel(id));
  assert.equal((await order(id)).reversal.amountMinor, 70_000);
  assert.deepEqual((await cancelledCredits(id)).map((credit) => credit.amountMinor), [70_000]);
});

await check('a part refund still on its way is not asked for twice, and a full one leaves nothing to reverse', async () => {
  const buyer = await newBuyer();
  const part = await paidOrder(buyer, await listing());
  await good(call(O.startRefundRoute, seller, part, { amountMinor: 30_000, reason: 'Scratched box', screenshotUrl: PROOF }));
  await good(cancel(part));
  assert.equal((await order(part)).reversal.amountMinor, 70_000);

  const whole = await paidOrder(buyer, await listing());
  await good(call(O.startRefundRoute, seller, whole, { amountMinor: 100_000, reason: 'Changed my mind', screenshotUrl: PROOF }));
  await good(cancel(whole));
  const off = await order(whole);
  assert.equal(off.status, 'cancelled');
  assert.equal((await cancelledCredits(whole)).length, 0);
  assert.ok(actionsFor(off, buyer.id).includes('ack_credit_refund'), 'the refund already sent is still theirs to confirm');
});

await check('paid wholly with store credit: the credit goes back and no cash is owed', async () => {
  const buyer = await newBuyer();
  const item = await listing();
  await repository.updateUser({ ...(await repository.getUserById(buyer.id)), storeCredits: [{
    id: 'won1', storeId: seller.id, kind: 'manual', storeName: 'x', amountMinor: 150_000, spentMinor: 0, spends: [],
    createdAt: new Date().toISOString(), expiresAt: null,
  }] });
  const { id } = await cart(buyer, item);
  await good(claim(buyer, id));
  assert.equal((await repository.getUserById(buyer.id)).storeCredits[0].spentMinor, 100_000);
  await good(cancel(id));
  const off = await order(id);
  assert.equal((await repository.getUserById(buyer.id)).storeCredits[0].spentMinor, 0);
  assert.equal(off.status, 'cancelled');
  assert.equal(off.paymentStatus, 'unpaid');
  assert.equal((await cancelledCredits(id)).length, 0);
});

const advanceThenClaim = async (buyer) => {
  const id = await paidOrder(buyer, await listing({ advancePercent: 40 }), { plan: 'advance' });
  await good(call(O.payMoreRoute, buyer, null, { orderIds: [id], amountMinor: 60_000, reference: 'UTR2', screenshot: SHOT }));
  await good(cancel(id));
  return id;
};

await check('a payment confirmed after the order was cancelled is owed back with the rest', async () => {
  const buyer = await newBuyer();
  const id = await advanceThenClaim(buyer);
  assert.equal((await order(id)).reversal.amountMinor, 40_000);
  // Reversing first would close the order with the buyer's ₹600 unanswered.
  assert.ok(!actionsFor(await order(id), seller.id).includes('submit_reversal'));
  assert.equal((await call(O.submitReversalRoute, seller, id, { screenshot: SHOT })).status, 409);
  await good(settle(id));
  assert.equal((await order(id)).reversal.amountMinor, 100_000);
  assert.deepEqual((await cancelledCredits(id)).map((credit) => credit.amountMinor), [100_000]);
  await good(call(O.submitReversalRoute, seller, id, { screenshot: SHOT }));
  assert.equal((await order(id)).payments.find((entry) => entry.kind === 'refund').amountMinor, 100_000);
});

await check('a payment denied after the order was cancelled adds nothing, and the buyer is not asked to pay on', async () => {
  const buyer = await newBuyer();
  const id = await advanceThenClaim(buyer);
  await good(settle(id, { accept: false, reason: 'Nothing arrived' }));
  const off = await order(id);
  assert.equal(off.reversal.amountMinor, 40_000);
  assert.ok(actionsFor(off, seller.id).includes('submit_reversal'));
  assert.ok(!actionsFor(off, buyer.id).includes('pay_more'));
});

await check('refunded from Refunds while a claim waits: denying it finishes the reversal', async () => {
  const buyer = await newBuyer();
  const id = await advanceThenClaim(buyer);
  await good(call(O.refundCreditRoute, seller, id, { creditId: (await cancelledCredits(id))[0].id, amountMinor: 40_000, screenshotUrl: PROOF }));
  await good(call(O.ackCreditRefundRoute, buyer, id, { received: true }));
  assert.equal((await order(id)).status, 'payment_reversal_pending', 'the claim is still unanswered');
  await good(settle(id, { accept: false, reason: 'Nothing arrived' }));
  assert.equal((await order(id)).status, 'cancelled_reversed');
});

await check('a reversal is always the whole amount owed', async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await good(cancel(id));
  for (const amountMinor of [100, 99_999_900, -5_000, 0]) {
    const refused = await call(O.submitReversalRoute, seller, id, { amountMinor, screenshot: SHOT });
    assert.equal(refused.status, 400, `${amountMinor}`);
    assert.equal(refused.jsonBody.error, 'wrong_amount');
  }
  assert.equal((await order(id)).status, 'payment_reversal_pending');
  await good(call(O.submitReversalRoute, seller, id, { amountMinor: 100_000, screenshot: SHOT }));
  assert.equal((await order(id)).reversal.amountMinor, 100_000);
});

await check("the seller's own words reach the buyer when money is owed back", async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await good(cancel(id, { message: 'So sorry, the courier crushed it.' }));
  assert.equal((await chatOf(buyer, 'the courier crushed it')).length, 1);
  const plain = await paidOrder(buyer, await listing({ title: 'Quiet item' }));
  await good(cancel(plain));
  assert.equal((await chatOf(buyer, 'Quiet item is being cancelled')).length, 1, 'and a standard note when they type nothing');
});

/* ── Credit kept for the buyer ─────────────────────────────────────────── */
console.log('kept credit');

const withKeptCredit = async () => {
  const buyer = await newBuyer();
  const source = await paidOrder(buyer, await listing());
  await good(cancel(source));
  await good(call(O.holdCreditRoute, seller, source, {}));
  const item = await listing({ title: 'Dear one', priceMinor: 300_000, quantityAvailable: 1 });
  const { id } = await cart(buyer, item);
  await good(claim(buyer, id));
  assert.equal((await repository.getListing(item.id)).quantityAvailable, 0);
  return { buyer, source, item, id };
};
const released = async ({ source, item, id }) => {
  const off = await order(id);
  assert.equal(off.status, 'rejected');
  assert.equal(off.paymentStatus, 'unpaid');
  assert.ok(!off.sellerCancelledAt, 'not held against the seller');
  assert.equal((await repository.getListing(item.id)).quantityAvailable, 1, 'back on sale');
  const [kept] = await cancelledCredits(source);
  assert.equal(kept.status, 'held');
  assert.equal(kept.appliedMinor, 0, 'the credit is whole again');
};

await check('part paid with it and the rest never came: the item goes back on sale, the credit to the buyer', async () => {
  const made = await withKeptCredit();
  await good(settle(made.id, { accept: false, reason: 'Nothing arrived' }));
  await released(made);
});

await check('given another chance instead, the seller can still turn the order down later', async () => {
  const made = await withKeptCredit();
  await good(settle(made.id, { accept: false, reason: 'Nothing arrived', keepWaiting: true }));
  assert.equal((await order(made.id)).status, 'pending_payment');
  assert.ok(actionsFor(await order(made.id), made.buyer.id).includes('pay_more'));
  await good(call(O.rejectOrderRoute, seller, made.id, { reason: 'Waited long enough' }));
  await released(made);
});

await check('credit cannot be moved onto a cart item or an order being reversed', async () => {
  const buyer = await newBuyer();
  const source = await paidOrder(buyer, await listing());
  const reversing = await paidOrder(buyer, await listing({ advancePercent: 40 }), { plan: 'advance' });
  await good(cancel(source));
  await good(cancel(reversing));
  const item = await listing({ title: 'Still in the cart' });
  const waiting = await cart(buyer, item);
  for (const targetOrderId of [waiting.id, reversing]) {
    const refused = await call(O.applyCreditRoute, seller, source, { targetOrderId });
    assert.equal(refused.status, 409);
    assert.equal(refused.jsonBody.error, 'not_payable');
  }
  assert.equal((await order(waiting.id)).status, 'pending_payment');
  assert.equal((await cancelledCredits(source))[0].appliedMinor ?? 0, 0);
  // And the seller is not offered them to pick.
  const row = (await good(call(S.salesRoute, seller))).credits.find((entry) => entry.orderId === source);
  assert.deepEqual(row.targets, []);
});

/* ── A dispute on an order paid directly ───────────────────────────────── */
console.log('disputes');

await check('an open dispute keeps a direct order from closing on its own; once it is over, it closes', async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  const long = new Date(Date.now() - 40 * 86_400_000).toISOString();
  const sent = await order(id);
  await repository.updateOrder({ ...sent, placedAt: long, createdAt: long, status: 'shipped', checkpoints: { ...sent.checkpoints, dispatched: new Date(Date.now() - 4 * 86_400_000).toISOString() } });
  await good(call(O.flagDisputeRoute, buyer, id, { reasonCode: 'damaged', topic: 'general', reason: 'The left arm is chipped off.' }));
  await sendClosingReminders(repository);
  assert.ok(!(await order(id)).closeRemindedAt, 'nor is the buyer told it is about to');
  assert.equal((await good(call(O.orderStateRoute, buyer, id))).closesAt, null);

  const disputed = await order(id);
  await repository.updateOrder({ ...disputed, checkpoints: { ...disputed.checkpoints, dispatched: long } });
  await settleDue(await order(id), repository);
  assert.equal((await order(id)).status, 'shipped');

  const dispute = await repository.getDispute(id, (await order(id)).disputeLinks[0].id);
  await repository.updateDispute({ ...dispute, status: 'withdrawn' });
  await settleDue(await order(id), repository);
  const closed = await order(id);
  assert.equal(closed.status, 'delivered');
  assert.ok(!closed.stageHistory.some((event) => event.note?.includes('reported no problem')));
});

/* ── Offers count what was bought ──────────────────────────────────────── */
console.log('offers');

await check('an unpaid cart item earns nothing, for a new order or one already paid', async () => {
  const deal = { shippingMinor: 8_000, offers: [{ kind: 'free_shipping', scope: 'shop', minItems: 2 }] };
  const [one, two] = [await listing({ title: 'Deal one', ...deal }), await listing({ title: 'Deal two', ...deal })];

  const early = await newBuyer();
  const first = await cart(early, one);
  await cart(early, two);
  assert.equal((await order(first.id)).shippingMinor, 8_000, 'the cart beside it does not count');
  await pay(early, first.id);
  assert.equal((await order(first.id)).payments[0].amountMinor, 100_000, 'and only the item is paid for at checkout');

  const late = await newBuyer();
  const paid = await paidOrder(late, one);
  const next = await cart(late, two);
  assert.equal((await order(paid)).shippingMinor, 8_000);
  assert.equal(((await order(paid)).credits ?? []).length, 0, 'nothing is owed back for an item not bought');
  // The one in the cart does see the order already placed: it would be the second.
  assert.equal((await order(next.id)).shippingMinor, 0);
  // Bought, the two earn the offer together - and with no shipping charged yet, nothing has to come back.
  await pay(late, next.id);
  assert.equal((await order(paid)).shippingMinor, 0);
  assert.equal(((await order(paid)).credits ?? []).length, 0);
  assert.equal((await chatOf(late, 'An offer lowered the price of "Deal one"')).length, 0, 'so they are not asked how they want it back');
});

/* ── A studio's requests ───────────────────────────────────────────────── */
console.log('service requests');

const meera = await signIn('meera@figmark.in');
await repository.updateUser({
  ...(await repository.getUserById(seller.id)),
  artistProfile: {
    status: 'approved', companyName: 'Edge Studio', directorySlug: 'edge-studio', username: 'edgestudio', handle: 'edgestudio',
    listed: true, acceptingWork: true, payment: { upiId: 'a@upi' }, team: [], services: [], offerings: [],
    portfolio: [{ id: 'p1', url: '/api/photos/p1.jpg', title: 'Painting', caption: '', availability: 'ready', priceMinor: 500_000, heldFor: null, soldAt: null }],
  },
});
const address = { name: 'Meera', phone: '9876543210', line: '1 MG Road, Camp', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
const act = (who, id, body) => W.requestActRoute(req({ headers: who.headers, params: { kind: 'artist', ownerId: seller.id, id }, body }), ctx);

await check('cancelled before the studio confirmed it: store credit spent on it goes back', async () => {
  const me = await repository.getUserById(meera.id);
  await repository.updateUser({ ...me, storeCredits: [{
    id: 'c1', storeId: B.creditStoreId('artist', seller.id), kind: 'artist', storeName: 'x', amountMinor: 50_000, spentMinor: 0, spends: [],
    createdAt: new Date().toISOString(), expiresAt: null,
  }] });
  const { request: { id } } = await good(W.paymentLinkRoute(req({
    headers: seller.headers, params: { kind: 'artist', ownerId: seller.id }, body: { title: 'Commission', amountMinor: 40_000, customer: me.username },
  }), ctx));
  await good(act(meera, id, { action: 'accept', address }));
  await good(act(meera, id, { action: 'pay', address }));
  const spent = async () => (await repository.getUserById(meera.id)).storeCredits[0].spentMinor;
  assert.equal(await spent(), 40_000);
  assert.equal((await act(meera, id, { action: 'cancel' })).status, 409, 'only the artist cancels what was agreed');
  await good(act(seller, id, { action: 'decline', note: 'No time this month' }));
  assert.equal(await spent(), 0);
});

await check('money said to be sent has to be answered before the artist can cancel', async () => {
  const { request: { id } } = await good(W.buyPieceRoute(req({ headers: meera.headers, params: { ownerId: seller.id, pieceId: 'p1' }, body: {} }), ctx));
  const { url } = await photos.upload(new Uint8Array(Buffer.from('PNG')), 'image/png', meera.id);
  await good(act(meera, id, { action: 'pay', address, useCredit: false, screenshotUrl: url }));
  assert.equal((await act(seller, id, { action: 'decline', note: 'Sold at a fair', restock: false })).status, 409);
  const [held] = (await repository.getUserById(seller.id)).artistProfile.portfolio;
  assert.equal(held.heldFor, id, 'the piece stays theirs');
  await good(act(seller, id, { action: 'reject_payment' }));
  assert.equal((await act(meera, id, { action: 'cancel' })).status, 409);
  await good(act(seller, id, { action: 'decline', note: 'Not paid for', restock: true }));
});

/* ── Figmark's fee ─────────────────────────────────────────────────────── */
console.log('fees');

const feeLine = { id: 'o:1', kind: 'shop', label: 'x', link: '', at: '2026-09-10T10:00:00Z', basisMinor: 100_000, kg: null, feeMinor: 3_000, gstMinor: 0, totalMinor: 3_000, via: 'direct' };
const readBook = (book, live, day) => {
  const now = Date.parse(`${day}T06:00:00Z`);
  const read = B.reconcileFeeBook(live, book, now);
  assert.equal(B.reconcileFeeBook(live, read.book, now).changed, false, `${day}: read again, nothing moves`);
  return { book: read.book, owed: B.buildStatement(read.lines, [], 7, now).owedMinor };
};

await check('a sale that comes back is charged its fee once, however many months pass, and not at all once it goes again', () => {
  let book = {};
  for (const [day, live, owed] of [
    ['2026-09-15', true, 3_000], ['2026-10-10', false, 0], ['2026-11-10', true, 3_000], ['2026-12-10', true, 3_000],
    ['2027-01-10', true, 3_000], ['2027-01-20', false, 0], ['2027-02-20', false, 0], ['2027-03-05', true, 3_000], ['2027-03-06', false, 0],
  ]) {
    const read = readBook(book, live ? [feeLine] : [], day);
    assert.equal(read.owed, owed, day);
    book = read.book;
  }
});

await check('an account already charged again and again is put right', () => {
  const entry = (month) => ({ month, line: { ...feeLine, id: `o:1#${month}`, at: `${month}-10T06:00:00Z` } });
  const read = readBook({
    'o:1': { line: feeLine, month: '2026-09', reversedIn: '2026-10', reversedAt: '2026-10-10T06:00:00Z' },
    'o:1#2026-11': entry('2026-11'), 'o:1#2026-12': entry('2026-12'), 'o:1#2027-01': entry('2027-01'),
  }, [feeLine], '2027-01-15');
  assert.equal(read.owed, 3_000);
});

await check('a reversal the buyer disputes does not bring the fee back', () => {
  const sale = {
    id: 'x', placedAt: '2026-09-01', createdAt: '2026-09-01', quantity: 1, unitPriceMinor: 100_000, itemName: 'i', paymentMethod: 'direct', paymentStatus: 'refunded',
    payments: [{ kind: 'full', amountMinor: 100_000, at: '2026-09-02' }, { kind: 'refund', amountMinor: 100_000, at: '2026-10-02' }],
    feeTerms: { kind: 'shop', feeBands: [{ upToMinor: null, mode: 'percent', value: 300 }], discountBp: 0, gst: null },
  };
  assert.ok(orderFeeLine({ ...sale, status: 'delivered' }).totalMinor > 0);
  assert.equal(orderFeeLine({ ...sale, status: 'cancelled_reversed' }), null);
  assert.equal(orderFeeLine({ ...sale, status: 'dispute_raised' }), null);
});

console.log(`\n${passed} checks passed.`);
process.exit(0);
