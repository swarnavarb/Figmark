/**
 * A pre-order that goes ahead stays ahead, and a buyer may have as many spots
 * as they like. Then the money and words around finished orders: loyalty
 * rewards for every buyer, sales a buyer won back in a dispute, fees owed by a
 * closing shop, and pages that said too much, too little or the wrong thing.
 */
import assert from 'node:assert/strict';
import {
  O, C, fns, dist, repository, ctx, req, call, good, together, check, seller, newBuyer, order, changeOrder, changeUser, listing, cart,
  claim, settle, cancel, paidOrder, wallet, now, passed,
} from './race-kit.mjs';

const load = (file) => import(new URL(file, fns));
const [A, B, D, COL, IN, PO, PT, SH, W, Y] = await Promise.all([
  'auth-routes.js', 'billing-routes.js', 'dispute-routes.js', 'collection-routes.js', 'insight-routes.js', 'preorder-routes.js',
  'public-track-routes.js', 'showcase-routes.js', 'want-routes.js', 'loyalty-routes.js',
].map(load));
const { reconcilePreOrder } = await load('preorder.js');
const { affiliateStatus } = await import(new URL('shared/affiliate.js', dist));

const to = (route, who, params, body, query = {}) =>
  route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const anon = (route, params = {}) => route({ ...req({ method: 'GET', params }), query: new URLSearchParams(), headers: new Headers() }, ctx);
const codeOf = async (answer) => { const { status, jsonBody } = await answer; return status < 300 ? status : jsonBody.error; };
const days = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
const notes = async (who, words) => (await repository.listNotifications(who.id, 300)).filter((note) => `${note.title} ${note.body}`.includes(words));
const statuses = async (ids) => (await Promise.all(ids.map(order))).map((row) => row.status);

const pre = (preOrder = {}, more = {}) =>
  listing({ preOrder: { fillThreshold: 3, cutoffAt: days(20), ...preOrder }, quantityAvailable: 50, ...more });
const campaign = async (id) => (await repository.getListing(id)).preOrder;
const setPre = async (id, change) => {
  const item = await repository.getListing(id);
  return repository.updateListing({ ...item, preOrder: { ...item.preOrder, ...change } });
};
const bookingsClose = (id) => setPre(id, { cutoffAt: days(-0.01) });
const tick = async (id) => reconcilePreOrder(repository, await repository.getListing(id));
const decide = (id, body) => to(PO.preOrderDecideRoute, seller, { id }, body);
const edit = (id, body) => to(PO.preOrderEditRoute, seller, { id }, body);
const join = (who, id, units = 1) => to(PO.preOrderWaitlistRoute, who, { id }, { units });
const view = async (id) => (await good(anon(C.listingDetailRoute, { id }))).preOrder.preOrder;
const fill = async (item, count) => {
  const people = [];
  for (let n = 0; n < count; n += 1) {
    const buyer = await newBuyer();
    people.push({ ...buyer, order: await paidOrder(buyer, item) });
  }
  return people;
};

const pro = { until: days(100), grants: [], history: [] };
await changeUser(seller.id, { pro });
let shops = 0;
const newShop = async () => {
  const shop = await newBuyer();
  const from = (await repository.getUserById(seller.id)).sellerProfile;
  shops += 1;
  await changeUser(shop.id, {
    capabilities: ['buy', 'sell'], pro,
    sellerProfile: { ...from, storefrontName: `Ahead Shop ${shops}`, username: `aheadshop${shops}`, handle: `aheadshop${shops}`, managers: [], followerCount: 0 },
  });
  return shop;
};

console.log('A pre-order that goes ahead');
for (const whenShort of ['cancel', 'ask', 'proceed']) {
  await check(`one spot freed after bookings close touches nobody else (${whenShort})`, 1, async () => {
    const item = await pre({ whenShort });
    const people = await fill(item, 3);
    await bookingsClose(item.id);
    await tick(item.id);
    await changeOrder(people[1].order, { status: 'in_fulfilment' });
    await good(cancel(people[2].order));
    await tick(item.id);
    const after = await campaign(item.id);
    assert.ok(after.filledAt && !after.closedAt && !after.decisionDueAt);
    const [first, second] = await statuses([people[0].order, people[1].order]);
    assert.ok(!/cancel|revers/.test(first) && second === 'in_fulfilment', `${first} ${second}`);
    assert.equal((await notes(people[0], 'called off')).length, 0);
    const seen = await view(item.id);
    assert.equal(seen.state, 'going');
  });
}
await check('a spot freed while bookings are open is sold to the next buyer, and it still goes ahead', 1, async () => {
  const item = await pre({ whenShort: 'ask', whenFull: 'waitlist' });
  const people = await fill(item, 3);
  await good(cancel(people[2].order));
  const seen = await view(item.id);
  assert.equal(seen.state, 'going');
  assert.equal(seen.toGo, 1);
  const late = await newBuyer();
  assert.equal(await codeOf(join(late, item.id)), 'preorder_open');
  await paidOrder(late, await repository.getListing(item.id));
  assert.equal((await view(item.id)).committed, 3);
  assert.equal(await codeOf(join(await newBuyer(), item.id)), 200, 'full again, so the waitlist is open');
});
await check('one stopped at "the seller is deciding" after it had filled carries on by itself', 1, async () => {
  const item = await pre({ whenShort: 'ask' });
  const people = await fill(item, 3);
  await good(cancel(people[2].order));
  await setPre(item.id, { cutoffAt: days(-2), decisionDueAt: days(-0.5) });
  await tick(item.id);
  const after = await campaign(item.id);
  assert.ok(!after.closedAt && !after.decisionDueAt);
  assert.ok(!/cancel|revers/.test((await statuses([people[0].order]))[0]));
});
await check('one that never filled is still called off at the cutoff', 1, async () => {
  const item = await pre({ whenShort: 'cancel' });
  const [one] = await fill(item, 1);
  await bookingsClose(item.id);
  await tick(item.id);
  assert.ok((await campaign(item.id)).closedAt);
  assert.match((await statuses([one.order]))[0], /cancel|revers/);
});
await check('one with nobody left in it starts filling afresh', 1, async () => {
  const item = await pre({ fillThreshold: 2 });
  for (const person of await fill(item, 2)) await good(cancel(person.order));
  await tick(item.id);
  assert.equal((await view(item.id)).state, 'open');
  assert.equal((await campaign(item.id)).filledAt, null);
});
for (const [name, extend] of [['decision', (id, at) => decide(id, { action: 'extend', cutoffAt: at })], ['edit', (id, at) => edit(id, { cutoffAt: at })]]) {
  await check(`more time can be given once a spot is freed, and it goes ahead either way (${name})`, 1, async () => {
    const item = await pre({ whenShort: 'cancel' });
    const people = await fill(item, 3);
    await good(cancel(people[2].order));
    await bookingsClose(item.id);
    await tick(item.id);
    await good(extend(item.id, days(9)));
    assert.equal((await view(item.id)).state, 'going');
    await paidOrder(await newBuyer(), await repository.getListing(item.id));
    await good(cancel(people[1].order));
    await bookingsClose(item.id);
    await tick(item.id);
    assert.ok(!(await campaign(item.id)).closedAt);
    assert.ok(!/cancel|revers/.test((await statuses([people[0].order]))[0]));
  });
}

console.log('Spots and the waitlist');
await check('a buyer can have as many spots as they like, at once and again', 1, async () => {
  const item = await pre({ fillThreshold: 10, allowMultiple: false });
  const buyer = await newBuyer();
  const first = (await good(call(C.createOrderRoute, buyer, null, { listingId: item.id, quantity: 3 }))).order.id;
  await good(claim(buyer, first));
  await good(settle(first));
  await paidOrder(buyer, item);
  await paidOrder(buyer, item);
  assert.equal((await campaign(item.id)).filledCount, 5);
});
await check('somebody already in can take more spots off the waitlist', 1, async () => {
  const item = await pre({ fillThreshold: 2, whenFull: 'waitlist', allowMultiple: false });
  const [one] = await fill(item, 2);
  await good(join(one, item.id, 2));
});
await check('the waitlist opens only once every spot is paid for', 1, async () => {
  const item = await pre({ fillThreshold: 2, whenFull: 'waitlist' });
  const late = await newBuyer();
  await fill(item, 1);
  assert.equal(await codeOf(join(late, item.id)), 'preorder_open');
  await cart(await newBuyer(), item);
  assert.equal(await codeOf(join(late, item.id)), 'preorder_open', 'ordered and not paid is not filled');
  const other = await pre({ fillThreshold: 2, whenFull: 'waitlist' });
  await fill(other, 2);
  await good(join(late, other.id));
});
await check('a spot kept for somebody accepted counts as taken for the waitlist too', 1, async () => {
  const item = await pre({ fillThreshold: 2, whenFull: 'waitlist' });
  const people = await fill(item, 2);
  const next = await newBuyer();
  await good(join(next, item.id));
  await good(cancel(people[1].order));
  const entry = (await repository.listWaitlist(item.id))[0];
  if (entry.status !== 'admitted') await good(decide(item.id, { action: 'admit', entryId: entry.id }));
  await good(join(await newBuyer(), item.id));
});

console.log('A pre-order opened again');
const reward = [{ kind: 'group_fill', reward: 'discount', discount: { type: 'percent', value: 10 } }];
await check('the reward for filling reaches the second run, and the first run keeps its own', 1, async () => {
  const item = await pre({ fillThreshold: 2 }, { offers: reward });
  const early = await fill(item, 2);
  await bookingsClose(item.id);
  await tick(item.id);
  await good(decide(item.id, { action: 'reopen', cutoffAt: days(10) }));
  const waiting = await paidOrder(await newBuyer(), await repository.getListing(item.id));
  // Something else about a first-run order moves: it is still a run that filled.
  const extra = await paidOrder(early[0], await repository.getListing(item.id));
  const off = async (id) => (await order(id)).offerDiscountMinor ?? 0;
  assert.ok(await off(early[1].order) > 0 && await off(early[0].order) > 0, 'first run');
  assert.ok(await off(waiting) > 0 && await off(extra) > 0, 'second run');
});
await check('buyers from the first run hear that the release moved, and their delivery date moves with it', 1, async () => {
  const item = await pre({ fillThreshold: 2, releaseAt: days(60), slipRefund: true });
  const [one] = await fill(item, 2);
  await bookingsClose(item.id);
  await tick(item.id);
  await good(decide(item.id, { action: 'reopen', cutoffAt: days(10) }));
  const before = (await order(one.order)).etaFromAt;
  await good(edit(item.id, { releaseAt: days(150) }));
  assert.ok((await order(one.order)).etaFromAt > before);
  assert.ok((await repository.listNotifications(one.id, 300)).some((note) => /release|deliver/i.test(`${note.title} ${note.body}`) && note.link?.includes(one.order)), 'told on their own order');
});

console.log('Loyalty cards');
let running = null;
const card = async (item, amountMinor) => {
  if (running) await good(to(Y.deleteCardRoute, seller, { id: running }));
  running = (await good(to(Y.saveCardRoute, seller, {}, {
    name: 'Card', listingIds: [item.id], rewards: [{ kind: 'cashback_flat', amountMinor }, ...Array(7).fill(null)],
  }))).card.id;
};
const cashback = async (buyer, amountMinor) => (await wallet(buyer)).filter((credit) => credit.amountMinor === amountMinor).length;
await check('every buyer gets their reward, not only the first', 1, async () => {
  const item = await listing();
  await card(item, 5100);
  for (let n = 0; n < 3; n += 1) {
    const buyer = await newBuyer();
    await changeOrder(await paidOrder(buyer, item), { status: 'delivered', completedAt: now(), receivedAt: now() });
    await together(...Array.from({ length: 3 }, () => to(Y.myLoyaltyRoute, buyer, {})));
    assert.equal(await cashback(buyer, 5100), 1, `buyer ${n + 1}`);
  }
  const ids = (await good(to(Y.shopRewardsRoute, seller, {}))).rewards.map((row) => row.id);
  assert.equal(new Set(ids).size, ids.length, 'the shop can tell them apart');
});
await check('a reward given before this is not given again', 1, async () => {
  const item = await listing();
  await card(item, 5200);
  const buyer = await newBuyer();
  await changeOrder(await paidOrder(buyer, item), { status: 'delivered', completedAt: now(), receivedAt: now() });
  await good(to(Y.myLoyaltyRoute, buyer, {}));
  // As rewards were kept before: the id did not say whose.
  const { changeIssued } = await import(new URL('api/src/loyalty.js', dist));
  await changeIssued(repository, seller.id, (rows) => rows.map((row) => ({ ...row, id: row.id.replace(`:${buyer.id}`, '') })));
  await good(to(Y.myLoyaltyRoute, buyer, {}));
  assert.equal(await cashback(buyer, 5200), 1);
});
await check('the cashback is there the moment the buyer says it arrived', 1, async () => {
  const item = await listing();
  await card(item, 5300);
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, item);
  await changeOrder(id, { status: 'shipped', shipment: { courier: 'X', awb: 'A1', at: now() }, checkpoints: { dispatched: now() } });
  await good(call(O.confirmRoute, buyer, id, {}));
  assert.equal(await cashback(buyer, 5300), 1);
});

console.log('An order whose buyer won the dispute');
const manager = await newBuyer();
await changeUser(manager.id, { managerRights: { grantedAt: now(), grantedBy: 'x', available: true } });
for (const other of await repository.listManagers()) {
  if (other.id !== manager.id) await changeUser(other.id, { managerRights: { ...other.managerRights, available: false } });
}
const closedFor = async (favour, amountMinor) => {
  const item = await listing();
  await card(item, amountMinor);
  const [buyer, sharer] = [await newBuyer(), await newBuyer()];
  const id = await paidOrder(buyer, item);
  await changeOrder(id, {
    affiliate: { referrerId: sharer.id, referrerName: 'A', referrerHandle: null, amountMinor: 1000, buyerOffMinor: null, paidAt: null, paidReference: null },
    placedAt: days(-40), status: 'shipped', checkpoints: { dispatched: days(-30) },
  });
  await good(call(O.flagDisputeRoute, buyer, id, { reasonCode: 'not_received', topic: 'general', reason: 'It was never sent to me at all.' }));
  const [dispute] = await repository.listDisputesForOrder(id);
  await repository.updateDispute({ ...dispute, respondByAt: days(-1) });
  await good(to(D.decideDisputeRoute, manager, { id: dispute.id }, { favour, reasoning: 'The proof given settles it.' }));
  await good(to(D.closeOrderDisputeRoute, manager, { id: dispute.id }, {}));
  await good(to(Y.myLoyaltyRoute, buyer, {}));
  return {
    commission: affiliateStatus(await order(id)), stamped: await cashback(buyer, amountMinor),
    shelf: await codeOf(to(COL.collectionAddRoute, buyer, {}, { orderId: id })),
    offered: (await good(to(COL.myCollectionRoute, buyer, {}))).candidates.some((row) => row.orderId === id),
    order: id, dispute: dispute.id,
  };
};
await check('decided for the buyer, it pays no commission, stamps no card and joins no collection', 1, async () => {
  const { commission, stamped, shelf, offered } = await closedFor('raiser', 5400);
  assert.deepEqual({ commission, stamped, shelf, offered }, { commission: 'void', stamped: 0, shelf: 'not_delivered', offered: false });
});
await check('decided for the shop, it is a finished sale', 1, async () => {
  const { commission, stamped, shelf } = await closedFor('respondent', 5500);
  assert.deepEqual({ commission, stamped, shelf }, { commission: 'earned', stamped: 1, shelf: 201 });
});

console.log('Fees, credit, hunts and pages');
await check('a shop that owes platform fees pays them before it can close', 1, async () => {
  const shop = await newShop();
  const { deletionBlockers } = await import(new URL('api/src/account-deletion.js', dist));
  assert.ok(!(await deletionBlockers(shop.id, repository)).blockers.join(' ').includes('platform fees'));
  const { statementFor } = await import(new URL('api/src/billing.js', dist));
  const buyer = await newBuyer();
  const item = await listing();
  const id = await paidOrder(buyer, item);
  await changeOrder(id, { sellerId: shop.id, status: 'delivered', completedAt: days(-60), receivedAt: days(-60), placedAt: days(-70) });
  const owed = (await statementFor(repository, await repository.getUserById(shop.id))).owedMinor;
  assert.ok(owed > 0, 'a finished sale owes a fee');
  assert.ok((await deletionBlockers(shop.id, repository)).blockers.join(' ').includes('platform fees'));
  process.env.WEBSITE_SITE_NAME = 'a-site-with-no-payments-yet';
  const stuck = (await deletionBlockers(shop.id, repository)).blockers.join(' ');
  delete process.env.WEBSITE_SITE_NAME;
  assert.ok(!stuck.includes('platform fees'), 'where they cannot be paid yet, they hold nobody');
  assert.notEqual((await to(A.deleteMeRoute, shop, {}, { password: 'longenough1' })).status, 200);
  await good(to(B.payFeesRoute, shop, {}, {}));
  assert.ok(!(await deletionBlockers(shop.id, repository)).blockers.join(' ').includes('platform fees'));
});
await check('saying a payment has not arrived is said once', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const { gift } = await good(to(B.giveRoute, shop, {}, { kind: 'shop', recipient: buyer.id, amountMinor: 5000, method: 'direct', reason: 'sorry', reference: 'U1' }));
  await together(...Array.from({ length: 5 }, () => to(B.answerGiftRoute, buyer, { id: gift.id }, { arrived: false })));
  await good(to(B.answerGiftRoute, buyer, { id: gift.id }, { arrived: false }));
  assert.equal((await notes(shop, 'has not arrived')).length, 1);
  await good(to(B.answerGiftRoute, buyer, { id: gift.id }, { arrived: true }));
});
const hunt = async (buyer) => (await good(to(W.wantPostRoute, buyer, {}, { title: `Rare Thing ${buyer.id.slice(-4)}`, category: 'Other', days: 7 }))).want;
await check('a hunt is answered only with something on sale, and shows nothing taken down since', 1, async () => {
  const [buyer, reader] = [await newBuyer(), await newBuyer()];
  const want = await hunt(buyer);
  const answer = (item) => to(W.wantOfferRoute, seller, { id: want.id }, { message: 'I have it', listingId: item.id, storeId: seller.id }, { buyer: buyer.id });
  assert.equal(await codeOf(answer(await repository.updateListing({ ...(await listing({ title: 'Secret draft' })), status: 'draft' }))), 'not_on_sale');
  const item = await listing({ title: 'Open item' });
  await good(answer(item));
  const shown = async () => (await good(to(W.wantReadRoute, reader, { id: want.id }, undefined, { buyer: buyer.id }))).offers[0].listing?.title ?? null;
  assert.equal(await shown(), 'Open item');
  await repository.updateListing({ ...(await repository.getListing(item.id)), status: 'archived' });
  assert.equal(await shown(), null);
});
await check('nobody joins a hunt that has run out', 1, async () => {
  const buyer = await newBuyer();
  const want = await hunt(buyer);
  await repository.mutateWant(want.id, buyer.id, (current) => ({ ...current, expiresAt: days(-1) }));
  assert.equal(await codeOf(to(W.wantAlsoMeRoute, await newBuyer(), { id: want.id }, {}, { buyer: buyer.id })), 'want_closed');
});
await check('what is awaiting payment is what is left to pay', 1, async () => {
  const read = async () => (await good(to(IN.insightsRoute, seller, {}))).headline.unpaidMinor;
  const id = await paidOrder(await newBuyer(), await listing());
  const placed = await order(id);
  const before = await read();
  await changeOrder(id, { status: 'in_fulfilment', accepted: true, paymentStatus: 'partially_paid', payments: [{ ...placed.payments[0], amountMinor: Math.round(placed.unitPriceMinor * 0.9) }] });
  assert.equal(await read() - before, placed.unitPriceMinor - Math.round(placed.unitPriceMinor * 0.9));
});
await check('a tracking link names the shop, never its owner', 1, async () => {
  const buyer = await newBuyer();
  const { token } = await good(to(PT.makeTrackLinkRoute, buyer, { id: await paidOrder(buyer, await listing()) }, {}));
  const owner = await repository.getUserById(seller.id);
  const { shop } = await good(anon(PT.publicTrackingRoute, { token }));
  assert.equal(shop.name, owner.sellerProfile.storefrontName);
  assert.notEqual(shop.name, owner.displayName);
  assert.notEqual(shop.handle, owner.username);
});
await check('nothing past its last day is on the "filling up" shelf', 1, async () => {
  const F = await load('fulfilment-routes.js');
  const { BUILT_IN_ROUTE } = await import(new URL('shared/routes.js', dist));
  const shop = await newShop();
  const { lot } = await good(to(F.createLotRoute, shop, {}, { name: 'Shelf box', originCountry: 'China', destinationCountry: 'India', routeName: BUILT_IN_ROUTE.name, routeSteps: BUILT_IN_ROUTE.steps }));
  const item = await listing({ sourcing: 'import' });
  await repository.updateListing({ ...(await repository.getListing(item.id)), sellerId: shop.id, lotId: lot.id });
  const shown = async () => (await good(anon(SH.fillingLotsRoute))).lots.some((row) => row.id === lot.id);
  assert.ok(await shown());
  await repository.updateListing({ ...(await repository.getListing(item.id)), expiresAt: days(-1) });
  assert.ok(!(await shown()));
});

console.log(`\n${passed} checks passed.`);
process.exit(0);
