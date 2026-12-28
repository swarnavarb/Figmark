/**
 * Money and places left with somebody who has gone, and shops that are held:
 * refunds nobody can receive any more, credit and commission a closing shop
 * still owes, waitlist places, a suspended shop's sale, sale settings nobody
 * meant, doors a block did not cover, and pages that said too much or the
 * wrong thing.
 */
import assert from 'node:assert/strict';
import {
  O, C, fns, dist, repository, ctx, req, call, good, check, seller, newBuyer, signIn, order, changeOrder, changeUser, listing, cart,
  cancel, paidOrder, extra, now, passed,
} from './race-kit.mjs';

const load = (file) => import(new URL(file, fns));
const [A, B, D, PN, PO, PS, PW, SH, SW, PT, AF] = await Promise.all([
  'auth-routes.js', 'billing-routes.js', 'dispute-routes.js', 'pro-routes.js', 'preorder-routes.js', 'power-sale-routes.js', 'power-sale.js',
  'showcase-routes.js', 'service-work-routes.js', 'public-track-routes.js', 'affiliate-routes.js',
].map(load));
const { factsFor } = await load('quest-routes.js');
const { myItemsRoute } = await load('tracking-routes.js');
const { deletionBlockers } = await import(new URL('api/src/account-deletion.js', dist));
const { sweepRefundsToNobody } = await import(new URL('api/src/given-up.js', dist));
const { setSuspended } = await import(new URL('api/src/suspension.js', dist));
const { getPhotoStore } = await import(new URL('api/src/storage/index.js', dist));

const to = (route, who, params, body, query = {}) =>
  route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const anon = (route, params = {}) => route({ ...req({ method: 'GET', params }), query: new URLSearchParams(), headers: new Headers() }, ctx);
const codeOf = async (answer) => { const { status, jsonBody } = await answer; return status < 300 ? status : jsonBody.error; };
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const notes = async (who, words) => (await repository.listNotifications(who.id, 300)).filter((note) => `${note.title} ${note.body}`.includes(words));
/** Closes an account. Platform fees are paid first: these checks are about everything else that holds one. */
const erase = async (who, more = {}) => {
  await to(B.payFeesRoute, who, {}, {});
  return to(A.deleteMeRoute, who, {}, { password: 'longenough1', ...more });
};
const blockers = async (who) => (await deletionBlockers(who.id, repository)).blockers.join(' ');
const givesUp = async (who) => (await deletionBlockers(who.id, repository)).givesUp.join(' ');
const pro = { until: new Date(Date.now() + 9e9).toISOString(), grants: [], history: [] };
let shops = 0;
const newShop = async () => {
  const shop = await newBuyer();
  const from = (await repository.getUserById(seller.id)).sellerProfile;
  shops += 1;
  await changeUser(shop.id, {
    capabilities: ['buy', 'sell'], pro,
    sellerProfile: { ...from, storefrontName: `Closing ${shops}`, username: `closing${shops}`, handle: `closing${shops}`, managers: [], followerCount: 0 },
  });
  return shop;
};
const orderAt = async (shop, buyer, change = {}) => {
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { sellerId: shop.id, ...change });
  return id;
};
const cancelAt = (shop, id) => call(O.cancelOrderRoute, shop, id, { reason: 'Out of stock', restock: false });
const finished = () => ({ status: 'delivered', completedAt: now(), receivedAt: now() });

console.log('A refund whose buyer has gone');
await check('closing the account gives it up, and the shop has nothing left to do', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const id = await orderAt(shop, buyer);
  await good(cancelAt(shop, id));
  assert.equal((await order(id)).status, 'payment_reversal_pending');
  assert.match(await blockers(shop), /money to return/);
  assert.equal(await codeOf(erase(buyer)), 'would_give_up');
  assert.equal(await codeOf(erase(buyer, { giveUp: true })), 200);
  const after = await order(id);
  assert.deepEqual([after.status, after.credits.at(-1).status, after.credits.at(-1).givenUpMinor, after.credits.at(-1).refundedMinor], ['cancelled', 'given_up', 100_000, 0]);
  assert.ok(after.reversal.givenUpAt && !after.reversal.reversedAt, 'given up, never written down as sent');
  assert.equal((await notes(shop, 'You no longer owe')).length, 1);
  assert.equal(await codeOf(erase(shop)), 200);
});
await check('a return already sent counts as sent; only the rest is given up', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const id = await orderAt(shop, buyer, finished());
  await changeOrder(id, { credits: [extra('part', 5_000, {
    status: 'refund_pending', pendingRefund: { amountMinor: 2_000, reference: 'UTR7', sentAt: now(), sentBy: shop.id },
  })] });
  assert.equal(await codeOf(erase(buyer, { giveUp: true })), 200);
  const { credits: [credit], payments, status } = await order(id);
  assert.deepEqual([credit.refundedMinor, credit.givenUpMinor, credit.status, status], [2_000, 3_000, 'given_up', 'delivered']);
  assert.equal(payments.at(-1).amountMinor, 2_000);
  assert.equal(await codeOf(erase(shop)), 200);
});
await check('money kept for their next order is named before it is lost, and then holds nobody', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const id = await orderAt(shop, buyer, finished());
  await changeOrder(id, { credits: [extra('kept', 7_000, { status: 'held' })] });
  assert.match(await givesUp(buyer), /₹70 of refund money/);
  assert.equal(await codeOf(erase(buyer, { giveUp: true })), 200);
  assert.equal(await codeOf(erase(shop)), 200);
});
await check('an order called off after its buyer left owes nobody', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const id = await orderAt(shop, buyer);
  assert.equal(await codeOf(erase(buyer, { giveUp: true })), 200);
  assert.match(await blockers(shop), /not finished/);
  await good(cancelAt(shop, id));
  assert.equal((await order(id)).status, 'cancelled');
  assert.equal(await codeOf(erase(shop)), 200);
});
await check('one left waiting from before is closed by the daily pass', 1, async () => {
  const [shop, buyer, waiting] = [await newShop(), await newBuyer(), await newBuyer()];
  const [id, live] = [await orderAt(shop, buyer), await orderAt(shop, waiting)];
  await good(cancelAt(shop, id));
  await good(cancelAt(shop, live));
  await repository.deleteUser(buyer.id);
  assert.match(await blockers(shop), /one order/, 'and only the buyer still here holds the shop meanwhile');
  assert.equal(await sweepRefundsToNobody(repository), 1);
  assert.deepEqual([(await order(id)).status, (await order(live)).status], ['cancelled', 'payment_reversal_pending']);
  assert.equal(await sweepRefundsToNobody(repository), 0);
});
await check('a studio is let go the same way, before or after it cancels', 1, async () => {
  const owner = (await repository.listServiceStoreOwners('artist'))[0];
  const artist = await signIn(owner.email);
  const photos = await getPhotoStore();
  const shot = async (by) => (await photos.upload(new Uint8Array(Buffer.from('PNG')), 'image/png', by.id)).url;
  const address = { name: 'Meera', phone: '+919876543210', line: '12 Test Road, Flat 3', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
  const buy = async (buyer, pieceId) => {
    const now_ = await repository.getUserById(owner.id);
    await changeUser(owner.id, { artistProfile: {
      ...now_.artistProfile, payment: now_.artistProfile.payment ?? { upiId: 'a@okaxis' },
      portfolio: [{ id: pieceId, url: '/api/photos/p.jpg', title: 'Painting', caption: '', availability: 'ready', priceMinor: 500_000, heldFor: null, soldAt: null }],
    } });
    const { request } = await good(to(SW.buyPieceRoute, buyer, { ownerId: owner.id, pieceId }, {}));
    const act = (who, body) => to(SW.requestActRoute, who, { kind: 'artist', ownerId: owner.id, id: request.id }, body);
    await good(act(buyer, { action: 'pay', address, screenshotUrl: await shot(buyer) }));
    await good(act(artist, { action: 'confirm_payment' }));
    return { act, doc: () => repository.getServiceWork(`artist:${owner.id}`, request.id) };
  };
  const off = { action: 'decline', note: 'It got damaged', restock: true };
  const [first, second] = [await newBuyer(), await newBuyer()];
  const before = await buy(first, 'pc_gone_1');
  await good(before.act(artist, off));
  assert.match(await blockers(owner), /owe a customer money back/);
  assert.equal(await codeOf(erase(first, { giveUp: true })), 200);
  assert.ok((await before.doc()).refund.givenUpAt);
  assert.doesNotMatch(await blockers(owner), /owe a customer/);
  assert.equal((await repository.listRequestsOwingRefund(owner.id)).length, 0, 'nor warned about it');
  const after = await buy(second, 'pc_gone_2');
  assert.equal(await codeOf(erase(second, { giveUp: true })), 200);
  await good(after.act(artist, off));
  assert.ok((await after.doc()).refund.givenUpAt);
  assert.equal((await after.act(artist, { action: 'send_refund', screenshotUrl: await shot(artist) })).status, 409);
  assert.doesNotMatch(await blockers(owner), /owe a customer/);
});

console.log('Credit and commission a closing shop owes');
await check('refund credit holds the shop until it is paid back or spent', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const give = (body) => to(B.giveRoute, shop, {}, { kind: 'shop', recipient: buyer.id, reason: 'Sorry about the box', ...body });
  await good(give({ amountMinor: 50_000, method: 'credit', refund: true }));
  await good(give({ amountMinor: 9_000, method: 'credit' }));
  assert.match(await blockers(shop), /₹500 of refund money/, 'the goodwill part is not a debt');
  assert.match(await givesUp(buyer), /₹500 of refund money/);
  assert.equal(await codeOf(erase(shop, { giveUp: true })), 'has_live_money');
  const view = await good(to(B.listGivenRoute, shop, {}, undefined, { kind: 'shop' }));
  assert.deepEqual(view.creditHolders.map((row) => [row.id, row.leftMinor]), [[buyer.id, 50_000]]);

  const back = { method: 'direct', reference: 'UTR9', fromCredit: true };
  assert.equal(await codeOf(give({ ...back, amountMinor: 50_001 })), 'not_enough');
  assert.equal(await codeOf(give({ ...back, amountMinor: 50_000, method: 'credit' })), 'bad_method');
  const { gift } = await good(give({ ...back, amountMinor: 50_000 }));
  assert.equal(await codeOf(give({ ...back, amountMinor: 1_00 })), 'not_enough', 'not twice');
  assert.equal(await codeOf(erase(shop)), 'has_live_money', 'they have not answered yet');
  const answer = (arrived) => to(B.answerGiftRoute, buyer, { id: gift.id }, { arrived });
  await good(answer(false));
  await good(answer(false));
  assert.match(await blockers(shop), /₹500 of refund money/, 'back on their credit, once');
  await good(answer(true));
  assert.equal(await blockers(shop), '');
  assert.equal(await givesUp(buyer), '');
  assert.equal(await codeOf(erase(shop)), 200);
});
await check('and paying it back cannot be claimed as received once it has been spent', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const give = (body) => to(B.giveRoute, shop, {}, { kind: 'shop', recipient: buyer.id, reason: 'x', ...body });
  await good(give({ amountMinor: 10_000, method: 'credit', refund: true }));
  const { gift } = await good(give({ amountMinor: 10_000, method: 'direct', reference: 'U', fromCredit: true }));
  await good(to(B.answerGiftRoute, buyer, { id: gift.id }, { arrived: false }));
  const me = await repository.getUserById(buyer.id);
  await changeUser(buyer.id, { storeCredits: me.storeCredits.map((credit) => ({ ...credit, spentMinor: credit.amountMinor, spends: [{ orderId: 'o', itemName: 'x', amountMinor: credit.amountMinor, at: now() }] })) });
  assert.equal(await codeOf(to(B.answerGiftRoute, buyer, { id: gift.id }, { arrived: true })), 'credit_spent');
});
await check('commission is owed until it is paid, or until its earner closes their account', 1, async () => {
  const [shop, buyer, sharer, second] = [await newShop(), await newBuyer(), await newBuyer(), await newBuyer()];
  const affiliate = (who) => ({ referrerId: who.id, referrerName: 'S', referrerHandle: null, amountMinor: 10_000, paidAt: null });
  const [one, two] = [await orderAt(shop, buyer, { ...finished(), affiliate: affiliate(sharer) }), await orderAt(shop, buyer, { ...finished(), affiliate: affiliate(second) })];
  await changeUser(sharer.id, { affiliateOrderIds: [one] });
  await changeUser(second.id, { affiliateOrderIds: [two] });
  assert.match(await blockers(shop), /₹200 in commission/);
  assert.match(await givesUp(sharer), /₹100 in commission/);
  assert.equal(await codeOf(erase(sharer)), 'would_give_up');
  assert.equal(await codeOf(erase(sharer, { giveUp: true })), 200);
  assert.match(await blockers(shop), /₹100 in commission/);
  assert.equal(await codeOf(to(AF.markAffiliatePaidRoute, shop, { id: one }, {})), 'not_earned');
  await good(to(AF.markAffiliatePaidRoute, shop, { id: two }, {}));
  assert.equal(await codeOf(erase(shop)), 200);
});

await check('a sale that was called off, or lost to a dispute, earns no referral XP', 1, async () => {
  const [shop, buyer, sharer] = [await newShop(), await newBuyer(), await newBuyer()];
  const affiliate = { referrerId: sharer.id, referrerName: 'S', referrerHandle: null, amountMinor: 10_000, paidAt: null };
  const [kept, off, lost] = [await orderAt(shop, buyer, { ...finished(), affiliate }), await orderAt(shop, buyer, { affiliate }),
    await orderAt(shop, buyer, { ...finished(), affiliate, buyerWonDispute: true })];
  const counted = async () => (await factsFor(repository, await repository.getUserById(sharer.id))).referredSales;
  assert.equal(await counted(), 0);
  await changeUser(sharer.id, { affiliateOrderIds: [kept, off, lost] });
  assert.equal(await counted(), 2);
  await good(cancelAt(shop, off));
  assert.equal(await counted(), 1);
});
await check('an old purchase stays in sight while a refund on it waits', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const id = await orderAt(shop, buyer, finished());
  const seen = async () => { const { groups, olderCount } = await good(to(myItemsRoute, buyer, {})); return [groups.flatMap((group) => group.items).length, olderCount]; };
  const aged = async (credits) => repository.updateOrder({ ...await repository.getOrder(id), credits, updatedAt: daysAgo(120) });
  await aged([]);
  assert.deepEqual(await seen(), [0, 1]);
  for (const status of ['open', 'held', 'refund_pending']) {
    await aged([extra('old', 5_000, { status, ...(status === 'refund_pending' ? { pendingRefund: { amountMinor: 5_000, reference: 'U', sentAt: now(), sentBy: shop.id } } : {}) })]);
    assert.deepEqual(await seen(), [1, 0], status);
  }
  await aged([extra('old', 5_000, { status: 'refunded', refundedMinor: 5_000 })]);
  assert.deepEqual(await seen(), [0, 1]);
});

console.log('A place in line');
await check('goes with the account, and a spot held for it is free again', 1, async () => {
  const item = await listing({ preOrder: { fillThreshold: 2, cutoffAt: new Date(Date.now() + 20 * 864e5).toISOString(), whenFull: 'waitlist' }, quantityAvailable: 50 });
  await paidOrder(await newBuyer(), item);
  await paidOrder(await newBuyer(), item);
  const [gone, stays, accepted] = [await newBuyer(), await newBuyer(), await newBuyer()];
  for (const who of [gone, stays, accepted]) await good(to(PO.preOrderWaitlistRoute, who, { id: item.id }, { units: 1 }));
  const entry = (await repository.listWaitlist(item.id)).find((row) => row.userId === accepted.id);
  await repository.saveWaitlistEntry({ ...entry, admittedAt: now(), payBy: new Date(Date.now() + 864e5).toISOString() });
  for (const who of [gone, accepted]) assert.equal(await codeOf(erase(who)), 200);
  assert.deepEqual((await repository.listWaitlist(item.id)).filter((row) => !row.orderId).map((row) => row.userId), [stays.id]);
});

console.log('Channel sales');
const item = (more = {}) => ({ title: 'Drop', priceMinor: 1_000, listPriceMinor: 2_000, quantity: 1, category: 'Figures', condition: 'MISB', deliveryEta: { minDays: 3, maxDays: 9 }, photos: [], ...more });
const sale = (shop, body = {}, one = {}) => to(PS.powerSaleCreateRoute, shop, {}, { name: 'Sale', openingBody: 'Starting soon', items: [item(one)], ...body });
const shelf = async () => { const { status, jsonBody } = await anon(SH.dropsRoute); assert.equal(status, 200); return jsonBody.drops.map((drop) => drop.sellerId); };
await check('numbers nobody meant are refused, and the ones on the form are not', 1, async () => {
  const shop = await newShop();
  for (const body of [{ windowMinutes: 1e300 }, { windowMinutes: 10_081 }, { everyMinutes: 1e300 }, { everyMinutes: 1_441 }, { openingAt: '+200000-01-01T00:00:00Z' }]) {
    assert.equal(await codeOf(sale(shop, body)), 'invalid_sale', JSON.stringify(body));
  }
  assert.equal(await codeOf(sale(shop, {}, { listPriceMinor: 1e15 })), 'invalid_sale');
  assert.equal((await repository.listPowerSales(shop.id)).length, 0, 'and nothing is kept');
  assert.equal(await codeOf(sale(shop, { windowMinutes: 10_080, everyMinutes: 1_440 })), 201);
  assert.equal(await codeOf(sale(shop, {}, { listPriceMinor: undefined })), 201, 'the same price after is fine');
});
await check('one saved before that breaks neither the shelf nor its shop, and can be stopped', 1, async () => {
  const shop = await newShop();
  const { sale: made } = await good(sale(shop));
  await repository.mutatePowerSale(shop.id, made.id, (current) => ({ ...current, windowMinutes: 1e300, everyMinutes: 1e300 }));
  assert.ok((await shelf()).includes(shop.id));
  assert.equal((await to(PS.powerSalesRoute, shop, {})).status, 200);
  await good(to(PS.powerSaleStopRoute, shop, { id: made.id }, {}));
  assert.ok(!(await shelf()).includes(shop.id));
});
await check('a suspended shop\'s sale is called off: nothing drops and nobody is told', 1, async () => {
  const [shop, fan] = [await newShop(), await newBuyer()];
  const { sale: made } = await good(sale(shop));
  await good(to(SH.remindRoute, fan, { sellerId: shop.id, id: made.id }, { on: true }));
  await setSuspended(repository, shop.id, true, 'admin');
  assert.ok(!(await shelf()).includes(shop.id));
  await PW.tickPowerSales(repository, new Date(Date.now() + 40 * 60_000));
  assert.equal((await repository.getPowerSale(shop.id, made.id)).status, 'cancelled');
  assert.equal((await repository.listListings({ sellerId: shop.id, includeHidden: true })).length, 0);
  assert.equal((await notes(fan, 'dropping now')).length + (await notes(fan, 'starts in')).length, 0);
  await setSuspended(repository, shop.id, false, 'admin');
  await PW.tickPowerSales(repository, new Date(Date.now() + 50 * 60_000));
  assert.equal((await repository.listListings({ sellerId: shop.id, includeHidden: true })).length, 0, 'nor by itself once it is back');
});
await check('one suspended some other way is caught by the clock and kept off the shelf', 1, async () => {
  const [shop, fan] = [await newShop(), await newBuyer()];
  const { sale: made } = await good(sale(shop));
  await changeUser(shop.id, { suspended: true });
  assert.ok(!(await shelf()).includes(shop.id));
  assert.equal((await repository.getPowerSale(shop.id, made.id)).status, 'cancelled');
  assert.equal((await anon(SH.dropRoute, { sellerId: shop.id, id: made.id })).status, 404);
  assert.equal((await to(SH.remindRoute, fan, { sellerId: shop.id, id: made.id }, { on: true })).status, 404);
});

console.log('Blocks');
await check('stop gifts with a note and reminders, but not money that is owed', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const give = (body) => to(B.giveRoute, shop, {}, { kind: 'shop', recipient: buyer.id, reason: 'Read this', ...body });
  await good(give({ amountMinor: 5_000, method: 'credit', refund: true }));
  await changeUser(buyer.id, { messageBlocks: [shop.id] });
  for (const method of ['credit', 'direct']) assert.equal(await codeOf(give({ amountMinor: 100, method, reference: 'U1' })), 'blocked');
  const { gift } = await good(give({ amountMinor: 5_000, method: 'direct', reference: 'U2', fromCredit: true }));
  assert.ok(!gift.reason.includes('Read this'), 'and carries none of the shop\'s words');

  const waiting = await cart(buyer, await listing());
  await changeOrder(waiting, { sellerId: shop.id });
  assert.equal(await codeOf(to(PN.nudgeRoute, shop, {}, { kind: 'checkout', orderId: waiting })), 'blocked');
  assert.equal((await notes(buyer, 'waiting for you')).length, 0);
  const due = await orderAt(shop, buyer, { payments: [], paymentStatus: 'unpaid', status: 'confirmed' });
  assert.equal(await codeOf(to(PN.nudgeRoute, shop, {}, { kind: 'payment', orderId: due })), 200, 'a balance due is still said');
  await changeUser(buyer.id, { messageBlocks: [] });
  assert.equal(await codeOf(to(PN.nudgeRoute, shop, {}, { kind: 'checkout', orderId: waiting })), 200);
});

console.log('What a page says');
await check('a dispute shows its buyer no more than their order does', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  const placed = await order(id);
  await changeOrder(id, {
    status: 'shipped', placedAt: daysAgo(40), acceptedAt: daysAgo(40), shipment: { courier: 'X', awb: 'TRK9', at: now() },
    checkpoints: { ...(placed.checkpoints ?? {}), dispatched: now() },
    photos: [{ id: 'ph1', url: '/api/photos/SUPPLIERONLY.jpg', showTo: ['supplier'], addedBy: seller.id, at: now(), addedAs: 'seller' }],
    stageHistory: [...placed.stageHistory, { stage: 'dispatched', enteredAt: now(), recordedBy: seller.id, note: null,
      undoUntil: new Date(Date.now() + 3e5).toISOString(), undoBefore: { status: 'confirmed', dispatchedAt: null, shipment: null } }],
  });
  const { dispute } = await good(to(O.flagDisputeRoute, buyer, { id }, { reasonCode: 'other', reason: 'Something went wrong with this order please help' }));
  const mine = (await good(to(D.readDisputeRoute, buyer, { id: dispute.id }))).order;
  assert.equal(mine.status, 'confirmed');
  assert.ok(!JSON.stringify([mine.photos, mine.shipment]).match(/SUPPLIERONLY|TRK9/));
  const theirs = (await good(to(D.readDisputeRoute, seller, { id: dispute.id }))).order;
  assert.equal(theirs.shipment.awb, 'TRK9', 'the shop sees its own');
  const dropped = (await good(to(D.withdrawDisputeRoute, buyer, { id: dispute.id }, {}))).order;
  assert.ok(!JSON.stringify([dropped.photos, dropped.shipment]).match(/SUPPLIERONLY|TRK9/));
});
await check('a tracking link says a called-off order is cancelled, whatever its refund is doing', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  const { token } = await good(to(PT.makeTrackLinkRoute, buyer, { id }, {}));
  assert.equal((await good(anon(PT.publicTrackingRoute, { token }))).status, 'moving');
  await good(cancel(id));
  for (const status of ['payment_reversal_pending', 'cancelled_reversed', 'dispute_raised', 'refunded']) {
    await changeOrder(id, { status });
    assert.equal((await good(anon(PT.publicTrackingRoute, { token }))).status, 'cancelled', status);
  }
});

console.log(`\n${passed} checks passed.`);
process.exit(0);
