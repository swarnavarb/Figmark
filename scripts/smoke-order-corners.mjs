/**
 * Corners of an order, a parcel, a commission and a pre-order that once left
 * somebody owed the wrong amount, stuck with no button to press, told the same
 * thing five times, or shown an error because two pages were open at once.
 *
 * Uses the store that behaves like the real one (race-store.mjs). Run
 * `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import {
  O, C, fns, dist, repository, ctx, req, call, good, together, check, signIn, seller, newBuyer, order, changeOrder, changeUser,
  listing, cart, claim, settle, cancel, paidOrder, delivered, SHOT, TEXT, passed,
} from './race-kit.mjs';

const at = (path) => import(new URL(path, dist));
const W = await import(new URL('service-work-routes.js', fns));
const ST = await import(new URL('store-routes.js', fns));
const F = await import(new URL('fulfilment-routes.js', fns));
const I = await import(new URL('insight-routes.js', fns));
const { getPhotoStore } = await at('api/src/storage/index.js');
const { recordReferral } = await at('api/src/affiliate.js');
const { orderMoney } = await at('shared/payments.js');
const { actionsFor } = await at('shared/orders.js');
const { affiliateCommissionMinor } = await at('shared/affiliate.js');
const { jobActionsFor } = await at('shared/service-stores.js');
const { requestActions, coverToReturnMinor } = await at('shared/service-work.js');
const { insightsOf } = await at('shared/service-insights.js');
const { indiaDay, indiaDate } = await at('shared/india-time.js');

const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
const PLAIN = { shippingMinor: 8_000 };
const refused = async (answer, status = 409) => assert.equal((await answer).status, status);

console.log('Offers and refunds');
await check('an order already finished does not earn an offer for a new one', 1, async () => {
  const buyer = await newBuyer();
  const item = await listing({ ...PLAIN, offers: [
    { kind: 'free_shipping', scope: 'shop', minItems: 2 },
    { kind: 'discount', scope: 'shop', minItems: 2, discount: { type: 'percent', value: 10 } },
  ] });
  const old = await paidOrder(buyer, item);
  await changeOrder(old, { status: 'delivered', placedAt: ago(300), createdAt: ago(300), completedAt: ago(290), receivedAt: ago(290), checkpoints: { dispatched: ago(295), delivered: ago(290) } });
  const fresh = await paidOrder(buyer, item);
  for (const id of [old, fresh]) {
    const row = await order(id);
    assert.equal(row.shippingMinor, 8_000, 'still pays shipping');
    assert.equal(row.offerDiscountMinor ?? 0, 0);
    assert.equal((row.credits ?? []).length, 0, 'nothing is owed back');
  }
  // Two bought at the same time still earn it.
  const second = await paidOrder(buyer, item);
  assert.equal((await order(second)).shippingMinor, 0);
});
await check('money given back for an offer is owed again when the offer ends, and only once', 1, async () => {
  const buyer = await newBuyer();
  const item = await listing({ offers: [{ kind: 'discount', scope: 'shop', minItems: 2, discount: { type: 'percent', value: 10 } }] });
  const kept = await paidOrder(buyer, item);
  const gone = await paidOrder(buyer, item);
  await good(call(O.chooseOfferRefundRoute, buyer, kept, { choice: 'store_credit' }));
  await good(cancel(gone));
  assert.equal(orderMoney(await order(kept)).outstandingMinor, 10_000);
  assert.ok(actionsFor(await order(kept), buyer.id).includes('pay_more'));
  await good(call(O.payMoreRoute, buyer, null, { orderIds: [kept], amountMinor: 10_000, screenshot: SHOT }));
  await good(settle(kept));
  const row = await order(kept);
  assert.equal(row.paymentStatus, 'paid');
  assert.equal(orderMoney(row).outstandingMinor, 0);
  assert.equal(row.offerBalanceDueMinor ?? 0, 0, 'the order stops asking for it');
});
await check('an order is not closed while a payment waits, and "not received" never reads as paid', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing({ advancePercent: 50 }), { plan: 'advance' });
  await changeOrder(id, { status: 'delivered', completedAt: ago(0) });
  await good(call(O.payMoreRoute, buyer, null, { orderIds: [id], amountMinor: 50_000, screenshot: SHOT }));
  await refused(call(O.closeOrderRoute, seller, id, { reason: 'never paid' }));
  // Closed before this was refused: the answer must still be the truth.
  await changeOrder(id, { closure: { at: ago(0), by: seller.id, reason: 'never paid' } });
  await good(settle(id, { accept: false, reason: 'not in my bank' }));
  assert.equal((await order(id)).paymentStatus, 'partially_paid');
});
await check('pieces picked from one photo count as items for offers and pay commission each', 1, async () => {
  const item = await listing({ quantityAvailable: 3 });
  const row = await repository.getListing(item.id);
  await repository.updateListing({
    ...row, affiliate: { amountMinor: 5_000 },
    pieces: [1, 2, 3].map((n) => ({ id: `p${n}`, title: `P${n}`, priceMinor: 100_000 * n, boxes: [], sold: false })),
    offers: [{ id: 'free', kind: 'buy_x_get_y', minItems: 2, freeQty: 1 }],
  });
  const buyer = await newBuyer();
  const friend = await newBuyer();
  await recordReferral(repository, await repository.getUserById(buyer.id), await repository.getListing(item.id), friend.id);
  const { order: made } = await good(call(C.createOrderRoute, buyer, null, { listingId: item.id, pieceIds: ['p1', 'p2', 'p3'] }));
  assert.equal(made.offerDiscountMinor, 100_000, 'the cheapest of the three is free');
  await good(claim(buyer, made.id));
  await good(settle(made.id));
  assert.equal(affiliateCommissionMinor(await order(made.id)), 15_000);
});

console.log('Undoing and studio work');
await check('taking back "dispatched" or "delivered" leaves an unpaid order payable', 1, async () => {
  const buyer = await newBuyer();
  const id = await cart(buyer, await listing());
  await good(claim(buyer, id));
  await good(settle(id, { accept: false, reason: 'not there', keepWaiting: true }));
  for (const tick of [{ checkpoint: 'dispatched', awb: 'A1', courier: 'DTDC' }, { checkpoint: 'delivered' }]) {
    await good(call(F.setCheckpointRoute, seller, id, { ...tick, on: true }));
    await good(call(F.setCheckpointRoute, seller, id, { ...tick, on: false }));
    const row = await order(id);
    assert.equal(row.status, 'pending_payment');
    assert.ok(actionsFor(row, buyer.id).includes('pay'));
  }
  // A paid one goes back to confirmed, as before.
  const paid = await paidOrder(buyer, await listing());
  await good(call(F.setCheckpointRoute, seller, paid, { checkpoint: 'dispatched', awb: 'A2', courier: 'DTDC', on: true }));
  await good(call(F.setCheckpointRoute, seller, paid, { checkpoint: 'dispatched', on: false }));
  assert.equal((await order(paid)).status, 'confirmed');
});
await check('a studio can say a payment never arrived, and the buyer pays again or cancels', 1, async () => {
  const artist = [...repository.users.values()].find((user) => user.artistProfile?.status === 'approved' || user.artistProfile);
  await changeUser(artist.id, { artistProfile: { ...artist.artistProfile, payment: { upiId: 'a@okaxis' } } });
  const team = await signIn(artist.email);
  const act = (body) => ST.artistActRoute(req({ headers: team.headers, params: { ownerId: artist.id, orderId: id, kind: 'artist' }, body }), ctx);
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { artistJob: {
    id: 'job_1', artistId: artist.id, artistName: 'A', offeringName: 'Paint', brief: 'x', refUrls: [], status: 'accepted', quoteMinor: 200_000,
    payments: [], heldMinor: 0, method: null, history: [], photos: [], protectionFeeMinor: 0,
  } });
  const pay = () => call(ST.commissionActRoute, buyer, id, { action: 'pay', method: 'direct', reference: 'X' });
  await good(pay());
  assert.deepEqual(jobActionsFor((await order(id)).artistJob, 'buyer'), []);
  await good(act({ action: 'reject_payment', note: 'nothing came' }));
  const { artistJob } = await order(id);
  assert.equal(artistJob.payments.length, 0);
  assert.deepEqual(jobActionsFor(artistJob, 'buyer'), ['pay'], 'agreed, so no longer the buyer\'s to cancel');
  assert.deepEqual(jobActionsFor(artistJob, 'artist'), ['decline'], 'but still the artist\'s');
  await refused(call(ST.commissionActRoute, buyer, id, { action: 'cancel' }));
  await refused(act({ action: 'decline' }), 400);
  await good(pay());
  await good(act({ action: 'confirm_payment' }));
  assert.equal((await order(id)).artistJob.status, 'paid');
  const paidJob = (await order(id)).artistJob;
  assert.ok(jobActionsFor(paidJob, 'artist').includes('decline'), 'paid direct, the artist may still cancel and owes it back');
  assert.ok(!jobActionsFor({ ...paidJob, method: 'protected' }, 'artist').includes('decline'), 'held by Figmark, it is not theirs to send back');
  await changeOrder(id, { artistJob: { ...artistJob, status: 'accepted', payments: [] } });
  await good(act({ action: 'decline', note: 'fully booked' }));
  assert.equal((await order(id)).artistJob.status, 'cancelled');
});

console.log('Transit cover and parcels');
const lotus = await repository.getUserById('usr_fwd_lotus');
const PLAN = 'plan_lotus_std';
await check('cover taken off after paying for it is owed back, and put back on is owed again', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  const [lot] = await repository.listLots({ sellerId: seller.id });
  await repository.updateLot({ ...lot, currentStep: 0, stage: 'ordering', status: 'open', forwarder: { forwarderUserId: lotus.id, name: 'Lotus', acceptance: 'accepted', insurancePlanIds: [PLAN] } });
  await changeOrder(id, { lotId: lot.id, stage: 'ordering' });
  const cover = (planId) => good(call(ST.setInsuranceRoute, buyer, id, { planId }));
  await cover(PLAN);
  const premium = orderMoney(await order(id)).outstandingMinor;
  assert.ok(premium > 0);
  await good(call(O.payMoreRoute, buyer, null, { orderIds: [id], amountMinor: premium, screenshot: SHOT }));
  await good(settle(id));
  await cover(null);
  let row = await order(id);
  assert.deepEqual(row.credits.map((credit) => [credit.status, credit.amountMinor]), [['choosing', premium]]);
  assert.equal(row.paymentStatus, 'paid');
  // Changed their mind before choosing: nothing is owed either way.
  await cover(PLAN);
  row = await order(id);
  assert.equal(row.credits.length, 0);
  assert.equal(orderMoney(row).outstandingMinor, 0);
  await cover(null);
  await good(call(O.chooseOfferRefundRoute, buyer, id, { choice: 'refund' }));
  await cover(PLAN);
  assert.equal(orderMoney(await order(id)).outstandingMinor, premium, 'given back, so owed again');
});

await changeUser(lotus.id, { forwarderProfile: { ...lotus.forwarderProfile, coverPayment: 'upfront' } });
const team = await signIn('ops@lotusfreight.example');
const P = { kind: 'forwarder', ownerId: lotus.id };
const { store: page } = await good(ST.storePageRoute(req({ params: { kind: 'forwarder', slug: 'lotus-freight' } }), ctx));
const ADDRESS = { name: 'R', phone: '9876543210', line: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
const act = (who, id, body) => W.requestActRoute(req({ headers: who.headers, params: { ...P, id }, body }), ctx);
const parcel = (id) => repository.getServiceWork(`forwarder:${lotus.id}`, id);
const proof = async () => (await (await getPhotoStore()).upload(new Uint8Array(Buffer.from('PNG')), 'image/png')).url;
let sent = 0;
const book = async (buyer, planId) => {
  sent += 1;
  const given = { awb: `SF${sent}`, weight: 6, items: [{ name: 'Resin', qty: 1, valueMinor: 900_000 }], battery: 'No battery', dimensions: { l: 50, w: 40, h: 30 }, delivery: ADDRESS };
  const answers = Object.fromEntries(page.form.filter((field) => field.key in given).map((field) => [field.id, given[field.key]]));
  const { request } = await good(W.submitRequestRoute(req({ headers: buyer.headers, params: P, body: { subjectId: 'lane_gz_blr', ...(planId ? { planId } : {}), answers } }), ctx));
  return request.id;
};
const land = async (buyer, id) => {
  await good(act(buyer, id, { action: 'send_in', courier: 'SF' }));
  for (const action of ['receive', 'start', 'land']) await good(act(team, id, { action }));
};
const bill = (id, more = {}) => good(act(team, id, { action: 'bill', weightKg: 7, photoUrls: ['/api/photos/scale.jpg'], ...more }));
const payCover = async (buyer, id) => good(act(buyer, id, { action: 'pay_cover', reference: 'X', screenshotUrl: await proof() }));
const payBill = async (buyer, id) => good(act(buyer, id, { action: 'pay', reference: 'X', screenshotUrl: await proof() }));

await check('cover paid on a parcel then called off is sent back, and both sides are told', 1, async () => {
  const buyer = await newBuyer();
  for (const [who, action] of [[buyer, 'cancel'], [team, 'decline']]) {
    const id = await book(buyer, PLAN);
    await payCover(buyer, id);
    await good(act(team, id, { action: 'confirm_cover' }));
    await good(act(who, id, { action, note: 'changed plans' }));
    assert.ok(coverToReturnMinor(await parcel(id)) > 0);
    await good(act(team, id, { action: 'return_cover', reference: 'BACK1' }));
    assert.equal(coverToReturnMinor(await parcel(id)), 0);
    await refused(act(team, id, { action: 'return_cover' }));
  }
  const told = (await repository.listNotifications(buyer.id, 50)).filter((note) => /sent back/.test(note.title));
  assert.equal(told.length, 2);
  // Called off before the store answered: it still can, either way.
  const open = await book(buyer, PLAN);
  await payCover(buyer, open);
  await good(act(buyer, open, { action: 'cancel' }));
  assert.deepEqual(requestActions(await parcel(open), 'store'), ['confirm_cover', 'reject_cover']);
  await good(act(team, open, { action: 'confirm_cover' }));
  assert.ok(coverToReturnMinor(await parcel(open)) > 0);
});
await check('cover that never arrived goes on the bill, before or after the bill is paid', 1, async () => {
  const buyer = await newBuyer();
  for (const late of [false, true]) {
    const id = await book(buyer, PLAN);
    await payCover(buyer, id);
    await land(buyer, id);
    await bill(id);
    const before = await parcel(id);
    if (late) {
      await payBill(buyer, id);
      await good(act(team, id, { action: 'confirm_payment' }));
      await refused(act(team, id, { action: 'ship', courier: 'D', awb: '1' }), 409);
    }
    await good(act(team, id, { action: 'reject_cover', note: 'not in bank' }));
    const after = await parcel(id);
    assert.equal(after.status, 'billed');
    assert.equal(after.bill.totalMinor, before.bill.totalMinor + before.plan.premiumMinor);
    await payBill(buyer, id);
    await good(act(team, id, { action: 'confirm_payment' }));
    await good(act(team, id, { action: 'ship', courier: 'D', awb: '1' }));
    const done = await parcel(id);
    const paid = [...(done.paidParts ?? []), done.payment].reduce((sum, row) => sum + row.amountMinor, 0);
    assert.equal(paid, done.bill.totalMinor, 'paid once, all of it');
  }
});
await check('a bill that comes to nothing does not trap the parcel', 1, async () => {
  const buyer = await newBuyer();
  const id = await book(buyer);
  await land(buyer, id);
  await bill(id, { added: [{ label: 'Waived', minor: -99_999_999 }] });
  assert.equal((await parcel(id)).status, 'paid');
  await good(act(team, id, { action: 'ship', courier: 'D', awb: '1' }));
});
await check('a parcel already landed, billed or sent out cannot join a lot', 1, async () => {
  const buyer = await newBuyer();
  const lots = (params, body) => W.parcelLotsChangeRoute(req({ headers: team.headers, params: { ...P, ...params }, body }), ctx);
  const id = await book(buyer);
  await land(buyer, id);
  await refused(lots({}, { name: 'L', add: [id] }));
  await bill(id);
  await refused(lots({}, { name: 'L', add: [id] }));
  await payBill(buyer, id);
  await good(act(team, id, { action: 'confirm_payment' }));
  await refused(lots({}, { name: 'L', add: [id] }));
  await good(act(team, id, { action: 'ship', courier: 'D', awb: '1' }));
  await refused(lots({}, { name: 'L', add: [id] }));
  const early = await book(buyer);
  await good(lots({}, { name: 'M', add: [early] }));
});

console.log('Several pages open at once');
await check('an order closing by itself is counted once and no page is refused', 6, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { status: 'delivered', completedAt: ago(40), checkpoints: { dispatched: ago(40), delivered: ago(40) } });
  const counted = async () => [(await repository.getUserById(buyer.id)).buyerTrust.completedTransactions, (await repository.getUserById(seller.id)).sellerTrust.completedTransactions];
  const [bought, sold] = await counted();
  const open = (who) => call(O.orderStateRoute, who, id);
  assert.deepEqual(await together(open(buyer), open(seller), open(buyer), open(seller)), [200, 200, 200, 200]);
  assert.deepEqual(await counted(), [bought + 1, sold + 1]);
});
await check('reviews written at the same moment are all taken, and all count', 4, async () => {
  const buyers = [await newBuyer(), await newBuyer(), await newBuyer()];
  const ids = [];
  for (const buyer of buyers) ids.push(await delivered(buyer));
  assert.deepEqual(await together(...buyers.map((buyer, at) => call(O.reviewRoute, buyer, ids[at], { rating: at + 3, body: TEXT }))), [201, 201, 201]);
  const ratings = (await repository.listReviewsAbout(seller.id)).filter((review) => review.direction === 'buyer_to_seller' && !review.heldFor).map((review) => review.rating);
  assert.equal((await repository.getUserById(seller.id)).sellerTrust.score, Math.round((ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) * 20));
});
for (const whenShort of ['cancel', 'proceed', 'ask']) {
  await check(`a pre-order that ends short (${whenShort}) is settled once, whoever is looking`, 2, async (round) => {
    const title = `Corner ${whenShort} ${round}`;
    const buyers = [await newBuyer(), await newBuyer(), await newBuyer()];
    const { id } = await listing({ title, sourcing: 'pre_order', preOrder: { fillThreshold: 8, cutoffAt: new Date(Date.now() + 7 * DAY).toISOString(), whenShort, whenFull: 'waitlist' } });
    const orders = [];
    for (const buyer of buyers) orders.push(await paidOrder(buyer, { id }));
    const row = await repository.getListing(id);
    await repository.updateListing({ ...row, preOrder: { ...row.preOrder, cutoffAt: ago(0) } });
    const statuses = await together(...[seller, ...buyers, seller].map((who) => C.listingDetailRoute(req({ headers: who.headers, params: { id } }), ctx)));
    assert.deepEqual(statuses, [200, 200, 200, 200, 200]);
    const { preOrder } = await repository.getListing(id);
    assert.equal(Boolean(preOrder.closedAt), whenShort === 'cancel');
    assert.equal(preOrder.closing ?? null, null);
    for (const one of orders) {
      const read = await order(one);
      assert.equal(read.status, whenShort === 'cancel' ? 'payment_reversal_pending' : 'confirmed');
      assert.equal((read.credits ?? []).length, whenShort === 'cancel' ? 1 : 0);
    }
    for (const who of [seller, ...buyers]) {
      const kinds = (await repository.listNotifications(who.id, 200)).filter((note) => /preorder|reversal/.test(note.kind) && `${note.title} ${note.body}`.includes(title)).map((note) => note.kind);
      assert.equal(new Set(kinds).size, kinds.length, `told twice: ${kinds.join()}`);
    }
  });
}
await check('a closing that died half way is finished by the next one to look', 1, async () => {
  const buyer = await newBuyer();
  const { id } = await listing({ title: 'Half closed', sourcing: 'pre_order', preOrder: { fillThreshold: 8, cutoffAt: new Date(Date.now() + 7 * DAY).toISOString(), whenShort: 'cancel', whenFull: 'waitlist' } });
  const booked = await paidOrder(buyer, { id });
  const look = () => good(C.listingDetailRoute(req({ headers: buyer.headers, params: { id } }), ctx));
  const row = await repository.getListing(id);
  await repository.updateListing({ ...row, preOrder: { ...row.preOrder, cutoffAt: ago(0), closing: { by: 'gone', until: new Date(Date.now() + 30_000).toISOString() } } });
  await look();
  assert.equal((await order(booked)).status, 'confirmed', 'left to whoever has it');
  const held = await repository.getListing(id);
  await repository.updateListing({ ...held, preOrder: { ...held.preOrder, closing: { by: 'gone', until: ago(0.001) } } });
  await look();
  assert.equal((await order(booked)).status, 'payment_reversal_pending');
  assert.ok((await repository.getListing(id)).preOrder.closedAt);
});

console.log('Numbers and dates');
await check('a refunded order is not money to collect or work in progress', 1, async () => {
  const headline = async () => (await good(I.insightsRoute(req({ headers: seller.headers }), ctx))).headline;
  const before = await headline();
  const id = await paidOrder(await newBuyer(), await listing());
  assert.equal((await headline()).ordersInFlight, before.ordersInFlight + 1);
  for (const status of ['payment_reversal_pending', 'cancelled_reversed', 'refunded', 'dispute_raised']) {
    await changeOrder(id, { status, paymentStatus: 'refunded' });
    const now = await headline();
    for (const key of ['ordersInFlight', 'valueInFlightMinor', 'customers']) assert.equal(now[key], before[key], `${status} ${key}`);
  }
});
await check('days and months are India\'s', 1, () => {
  assert.equal(indiaDay('2026-11-30T20:00:00.000Z'), '2026-12-01');
  assert.equal(indiaDate('2026-11-30T20:00:00.000Z', true), '1 Dec 2026');
  const paid = '2026-11-30T20:00:00.000Z';
  const { money, weeks } = insightsOf([{
    id: 'x', status: 'paid', kind: 'forwarder', createdAt: paid, updatedAt: paid, history: [], payment: { amountMinor: 500_000, confirmedAt: paid },
    bill: { totalMinor: 500_000, at: paid, weightKg: 1 }, billing: 'arrival', estimateMinor: 500_000, customerId: 'c', customerName: 'C', addons: [], fields: [], answers: {},
  }], Date.parse('2026-12-10T06:00:00Z'));
  assert.equal(money.thisMonthMinor, 500_000);
  assert.equal(money.lastMonthMinor, 0);
  assert.equal(weeks.at(-1).start, '2026-12-07', 'weeks start on Monday');
  assert.equal(weeks.find((week) => week.minor > 0).start, '2026-11-30');
});

console.log(`\n${passed} checks passed`);
process.exit(0);
