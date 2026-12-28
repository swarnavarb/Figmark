/**
 * What must not be left behind or slipped past: an account deleted while it
 * owes somebody, a finished order pulled into a lot, a buyer silenced by being
 * added to the shop's team, a block that some doors ignored, and what a
 * person's own data file says.
 */
import assert from 'node:assert/strict';
import {
  O, C, P, fns, dist, repository, ctx, req, call, good, check, seller, newBuyer, signIn, order, changeOrder, changeUser, listing, cart, claim, cancel,
  paidOrder, delivered, extra, TEXT, now, passed,
} from './race-kit.mjs';

const load = (file) => import(new URL(file, fns));
const [A, T, F, X, SR, W, CU, TR, ST, SW, AD, M, S, BI] = await Promise.all([
  'auth-routes.js', 'template-routes.js', 'fulfilment-routes.js', 'account-routes.js', 'seller-routes.js', 'want-routes.js', 'customer-routes.js',
  'tracking-routes.js', 'store-routes.js', 'service-work-routes.js', 'admin-routes.js', 'message-routes.js', 'social-routes.js', 'billing-routes.js',
].map(load));
const to = (route, who, params, body, query = {}) =>
  route({ ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query) }, ctx);
const codeOf = async (answer) => { const { status, jsonBody } = await answer; return status < 300 ? status : jsonBody.error; };
const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
const notes = async (who, words) => (await repository.listNotifications(who.id, 200)).filter((note) => `${note.title} ${note.body}`.includes(words));

/** Closes an account. Platform fees are paid first: these checks are about everything else that holds one. */
const erase = async (who, more = {}) => {
  await to(BI.payFeesRoute, who, {}, {});
  return to(A.deleteMeRoute, who, {}, { password: 'longenough1', ...more });
};
/** A new account with a shop of its own, and one thing on its shelf. */
const newShop = async () => {
  const shop = await newBuyer();
  const from = (await repository.getUserById(seller.id)).sellerProfile;
  await changeUser(shop.id, {
    capabilities: ['buy', 'sell'],
    sellerProfile: { ...from, storefrontName: `Shop ${shop.id.slice(-6)}`, handle: `shop_${shop.id.slice(-6).toLowerCase()}`, managers: [], followerCount: 0 },
  });
  return shop;
};
/** One of the demo shop's orders, moved to another shop as it stands. */
const orderAt = async (shop, buyer, change = {}) => {
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { sellerId: shop.id, ...change });
  return id;
};

console.log('Deleting an account');
await check('one that nobody is waiting on goes', 1, async () => {
  const buyer = await newBuyer();
  await cart(buyer, await listing());
  assert.equal(await codeOf(erase(buyer)), 200, 'a basket holds nobody up');
  assert.equal(await repository.getUserById(buyer.id), null);
});
await check('not while the shop has orders to finish', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const id = await orderAt(shop, buyer);
  assert.equal(await codeOf(erase(shop, { giveUp: true })), 'has_live_money', 'and saying so does not let it');
  await changeOrder(id, { status: 'delivered', completedAt: now(), receivedAt: now() });
  assert.equal(await codeOf(erase(shop)), 200);
});
await check('not while it owes a buyer money back, until they have had time to answer for it', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const reversal = { reasonForCancel: 'x', initiatedAt: now(), amountMinor: 100_000, buyerConfirmedDetailsAt: null, reference: null, screenshot: null,
    reversedAt: null, reversedBy: null, buyerResponse: null, buyerRespondedAt: null, disputeRaisedAt: null };
  const id = await orderAt(shop, buyer, { status: 'payment_reversal_pending', reversal });
  const refused = await erase(shop);
  assert.equal(refused.status, 409);
  assert.match(refused.jsonBody.message, /money to return/);
  await changeOrder(id, { status: 'cancelled_reversed', reversal: { ...reversal, reversedAt: now() } });
  assert.equal(await codeOf(erase(shop)), 'has_live_money', 'sent, not answered yet');
  await changeOrder(id, { reversal: { ...reversal, reversedAt: daysAgo(20) } });
  assert.equal(await codeOf(erase(shop)), 200);
});
await check('not while the shop keeps a buyer\'s money as credit', 1, async () => {
  const [shop, buyer] = [await newShop(), await newBuyer()];
  const id = await orderAt(shop, buyer, { status: 'delivered', completedAt: now(), receivedAt: now(), credits: [extra('kept', 5_000, { status: 'held' })] });
  assert.equal(await codeOf(erase(shop)), 'has_live_money');
  await changeOrder(id, { credits: [extra('kept', 5_000, { status: 'refunded', refundedMinor: 5_000 })] });
  assert.equal(await codeOf(erase(shop)), 200);
});
await check('a buyer is told what they would lose, and may choose to; an operator may not choose for them', 1, async () => {
  const buyer = await newBuyer();
  await paidOrder(buyer, await listing());
  const told = await erase(buyer);
  assert.deepEqual([told.status, told.jsonBody.error], [409, 'would_give_up']);
  assert.match(told.jsonBody.message, /not reached you yet/);
  const detail = (await to(AD.adminUserDetailRoute, seller, { id: buyer.id })).jsonBody;
  assert.ok(detail.blockers.length > 0);
  assert.equal(await codeOf(to(AD.adminDeleteUserRoute, seller, { id: buyer.id }, {})), 'has_live_money');
  assert.equal(await codeOf(erase(buyer, { giveUp: true })), 200);
});
await check('a buyer cannot leave with an item sent and not paid for', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { status: 'delivered', completedAt: now(), receivedAt: now(), paymentStatus: 'partially_paid', payments: [{ ...(await order(id)).payments[0], amountMinor: 10_000 }] });
  assert.equal(await codeOf(erase(buyer, { giveUp: true })), 'has_live_money');
});

const artistOwner = (await repository.listServiceStoreOwners('artist'))[0];
const artistKey = `artist:${artistOwner.id}`;
let pieces = 0;
const buyPiece = async (buyer) => {
  const piece = { id: `pc_loose_${pieces += 1}`, url: '/api/photos/p.jpg', title: 'Painting', caption: '', availability: 'ready', priceMinor: 500_000, heldFor: null, soldAt: null };
  const owner = await repository.getUserById(artistOwner.id);
  await changeUser(owner.id, { artistProfile: { ...owner.artistProfile, payment: owner.artistProfile.payment ?? { upiId: 'a@okaxis' }, portfolio: [piece, ...(owner.artistProfile.portfolio ?? [])] } });
  const { request } = await good(to(SW.buyPieceRoute, buyer, { ownerId: owner.id, pieceId: piece.id }, {}));
  return { id: request.id, piece: async () => (await repository.getUserById(owner.id)).artistProfile.portfolio.find((row) => row.id === piece.id) };
};
await check('unpaid studio orders are closed, the artist told, and the piece goes back on sale', 1, async () => {
  const buyer = await newBuyer();
  const bought = await buyPiece(buyer);
  assert.ok((await bought.piece()).heldFor, 'held for them');
  await good(erase(buyer));
  const doc = await repository.getServiceWork(artistKey, bought.id);
  assert.equal(doc.status, 'cancelled');
  assert.match(doc.history.at(-1).note, /closed their account/);
  assert.equal((await bought.piece()).heldFor, null);
  assert.ok((await notes(artistOwner, 'closed their account')).length > 0);
});
await check('an artist cannot leave with a customer\'s money', 1, async () => {
  const buyer = await newBuyer();
  const bought = await buyPiece(buyer);
  const doc = await repository.getServiceWork(artistKey, bought.id);
  await repository.saveServiceWork({ ...doc, status: 'paid', payment: { amountMinor: 500_000, at: now() } });
  const { deletionBlockers } = await import(new URL('api/src/account-deletion.js', dist));
  assert.match((await deletionBlockers(artistOwner.id, repository)).blockers.join(' '), /studio or forwarding store/);
  assert.match((await deletionBlockers(buyer.id, repository)).givesUp.join(' '), /not reached you/);
});

console.log('Lots');
const { BUILT_IN_ROUTE } = await import(new URL('shared/routes.js', dist));
const ROUTED = { originCountry: 'China', destinationCountry: 'India', routeName: BUILT_IN_ROUTE.name, routeSteps: BUILT_IN_ROUTE.steps };
const lotOf = async () => (await good(to(F.createLotRoute, seller, {}, { name: 'October', ...ROUTED }))).lot;
await check('an order that is over, called off or not placed yet cannot be filed', 1, async () => {
  const [lot, buyer] = [await lotOf(), await newBuyer()];
  const file = (id) => codeOf(to(T.assignOrderToLotRoute, seller, { id }, { lotId: lot.id }));
  const id = await paidOrder(buyer, await listing({ sourcing: 'import' }));
  for (const [status, code] of [['delivered', 'order_delivered'], ['payment_reversal_pending', 'order_stopped'], ['cancelled_reversed', 'order_stopped'], ['rejected', 'order_stopped']]) {
    await changeOrder(id, { status });
    assert.equal(await file(id), code, status);
    assert.equal((await order(id)).status, status, 'left as it was');
  }
  assert.equal(await file(await cart(buyer, await listing({ sourcing: 'import' }))), 'not_found', 'a basket');
  await changeOrder(id, { status: 'confirmed' });
  assert.equal(await file(id), 200);
  assert.equal((await order(id)).status, 'in_fulfilment');
});
await check('nor offered for one, nor added by its id', 1, async () => {
  const [lot, buyer] = [await lotOf(), await newBuyer()];
  const id = await paidOrder(buyer, await listing({ sourcing: 'import' }));
  await changeOrder(id, { lotId: 'awaiting', status: 'payment_reversal_pending' });
  const seen = JSON.stringify((await to(TR.lotCandidatesRoute, seller, { id: lot.id })).jsonBody);
  assert.ok(!seen.includes(id));
  await to(TR.addItemsRoute, seller, { id: lot.id }, { orderIds: [id] });
  assert.equal((await order(id)).status, 'payment_reversal_pending');
});
await check('one waiting on a refund does not keep a lot from being deleted', 1, async () => {
  const [lot, buyer] = [await lotOf(), await newBuyer()];
  const id = await paidOrder(buyer, await listing({ sourcing: 'import' }));
  await good(to(T.assignOrderToLotRoute, seller, { id }, { lotId: lot.id }));
  await changeOrder(id, { status: 'payment_reversal_pending' });
  assert.equal(await codeOf(to(F.deleteLotRoute, seller, { id: lot.id }, {})), 200);
});
await check('leaves on a real date, or none', 1, async () => {
  const lot = await lotOf();
  const set = (estimatedDispatchAt) => codeOf(to(F.updateLotDetailsRoute, seller, { id: lot.id }, { estimatedDispatchAt }));
  for (const bad of ['not a date', 'x'.repeat(500), 12, {}, '9999-01-01']) assert.equal(await set(bad), 'invalid_lot', String(bad).slice(0, 20));
  assert.equal(await codeOf(to(F.createLotRoute, seller, {}, { name: 'N', ...ROUTED, estimatedDispatchAt: 'soon' })), 'invalid_lot');
  assert.equal(await set('2027-01-05'), 200);
  assert.equal((await repository.getLot(seller.id, lot.id)).estimatedDispatchAt, '2027-01-05T00:00:00.000Z');
  assert.equal(await set(null), 200);
});

console.log('Teams');
const hire = (who, permissions = ['listings']) => to(SR.updateManagersRoute, seller, {}, { identifier: who.id, permissions });
await check('somebody added to a shop is told, keeps the review they were owed, and can leave', 1, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  await good(hire(buyer));
  const [told] = await notes(buyer, 'You were added to');
  assert.equal(told.link, `/services/manage/${seller.id}`);
  assert.equal(await codeOf(to(O.reviewRoute, buyer, { id }, { rating: 1, body: TEXT })), 201);
  const later = await delivered(buyer);
  assert.equal(await codeOf(to(O.reviewRoute, buyer, { id: later }, { rating: 5, body: TEXT })), 'own_store', 'bought since: still their own shop');

  const joined = (await repository.getUserById(seller.id)).sellerProfile.managers.find((row) => row.userId === buyer.id).addedAt;
  await good(hire(buyer, ['listings', 'posts']));
  assert.equal((await repository.getUserById(seller.id)).sellerProfile.managers.find((row) => row.userId === buyer.id).addedAt, joined, 'not joined again');
  assert.equal((await notes(buyer, 'You were added to')).length, 1, 'nor told again');

  assert.equal(await codeOf(to(SR.updateManagersRoute, buyer, {}, { storeId: seller.id, identifier: (await newBuyer()).id, remove: true })), 'forbidden');
  await good(to(SR.updateManagersRoute, buyer, {}, { storeId: seller.id, identifier: buyer.id, remove: true }));
  assert.ok(!(await repository.getUserById(seller.id)).sellerProfile.managers.some((row) => row.userId === buyer.id));
});
await check('a shop\'s page can still be rated by a customer it hired, not by its staff', 1, async () => {
  const [customer, staff] = [await newBuyer(), await newBuyer()];
  await delivered(customer);
  await good(hire(customer));
  await good(hire(staff));
  const rate = (who) => codeOf(to(P.writePageReviewRoute, who, { id: seller.id }, { rating: 2, body: TEXT, side: 'store' }));
  assert.ok([200, 201].includes(await rate(customer)));
  assert.equal(typeof await rate(staff), 'string', 'refused');
});
await check('somebody who blocked the shop cannot be added to it', 1, async () => {
  const buyer = await newBuyer();
  await changeUser(buyer.id, { messageBlocks: [seller.id] });
  assert.equal(await codeOf(hire(buyer)), 'blocked');
});
await check('a studio\'s member can leave without the right to manage people', 1, async () => {
  const [artist, member] = [await signIn(artistOwner.email), await newBuyer()];
  const team = (who, body) => to(ST.storeTeamRoute, who, { kind: 'artist', ownerId: artistOwner.id }, body);
  await good(team(artist, { identifier: (await repository.getUserById(member.id)).email, rights: ['work'] }));
  assert.equal(await codeOf(team(member, { remove: artistOwner.id })), 'forbidden');
  await good(team(member, { remove: member.id }));
  assert.ok(!(await repository.getUserById(artistOwner.id)).artistProfile.team.some((row) => row.userId === member.id));
});
await check('adding by email cannot be used to look people up', 1, async () => {
  const limits = process.env.FIGMARK_RATE_LIMITS;
  const shop = await newShop();
  process.env.FIGMARK_RATE_LIMITS = 'on';
  try {
    const seen = [];
    for (let i = 0; i < 12; i += 1) seen.push((await to(SR.updateManagersRoute, shop, {}, { identifier: `who${i}@example.com`, permissions: ['listings'] })).status);
    assert.deepEqual([seen[0], seen.at(-1)], [404, 429]);
  } finally {
    process.env.FIGMARK_RATE_LIMITS = limits;
  }
});

console.log('Blocks');
await changeUser(seller.id, { pro: { until: new Date(Date.now() + 9e9).toISOString(), grants: [], history: [] } });
const want = async (buyer, more = {}) => good(to(W.wantPostRoute, buyer, {}, { title: 'Rare Gunpla kit', details: 'Any condition', category: 'Figures', ...more }));
await check('a group message skips whoever blocked the shop', 1, async () => {
  const [blocked, open] = [await newBuyer(), await newBuyer()];
  await delivered(blocked);
  await delivered(open);
  await changeUser(blocked.id, { messageBlocks: [seller.id] });
  const words = 'New stock tonight at eight';
  const sent = await good(to(CU.messageGroupRoute, seller, {}, { buyerIds: [blocked.id, open.id], text: words }));
  assert.deepEqual([sent.sent, sent.optedOut], [1, 1], JSON.stringify(sent));
});
await check('a want is not answered by somebody its poster blocked, nor with part of a paisa', 1, async () => {
  const buyer = await newBuyer();
  const { want: posted } = await want(buyer);
  const answer = (body) => codeOf(to(W.wantOfferRoute, seller, { id: posted.id }, { message: 'I have one of these', ...body }));
  assert.notEqual(await answer({ priceMinor: 10.5 }), 201);
  assert.notEqual(await answer({ priceMinor: 1e300 }), 201);
  assert.ok([200, 201].includes(await answer({ priceMinor: 1_000 })));
  await changeUser(buyer.id, { messageBlocks: [seller.id] });
  assert.equal(await answer({ priceMinor: 2_000 }), 'blocked');
  assert.equal((await to(W.wantPostRoute, buyer, {}, { title: 'Another kit', details: 'Any', category: 'Figures', budgetMinor: 0.5 })).status, 400);
});
await check('a suspended person\'s want is in nobody\'s feed', 1, async () => {
  const buyer = await newBuyer();
  const { want: posted } = await want(buyer, { title: 'Suspended hunt kit' });
  const feed = async () => JSON.stringify((await to(S.discoverRoute, seller, {}, undefined)).jsonBody) + JSON.stringify((await to(S.homeNewRoute, seller, {}, undefined)).jsonBody);
  assert.ok((await feed()).includes(posted.id), 'shown to begin with');
  await good(to(AD.adminSuspendRoute, seller, { id: buyer.id }, { suspended: true }));
  assert.ok(!(await feed()).includes(posted.id));
});

console.log('What each side may read');
const photos = [
  { id: 'ph1', url: '/api/photos/buyer-sees.jpg', at: now(), by: seller.id, showTo: ['buyer'], step: null, caption: null },
  { id: 'ph2', url: '/api/photos/supplier-only.jpg', at: now(), by: seller.id, showTo: ['supplier'], step: null, caption: null },
];
await check('a buyer never receives a photo kept for the supplier', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await changeOrder(id, { photos });
  const buyers = JSON.stringify((await to(O.orderStateRoute, buyer, { id })).jsonBody);
  assert.ok(buyers.includes('buyer-sees') && !buyers.includes('supplier-only'));
  assert.ok(JSON.stringify((await to(O.orderStateRoute, seller, { id })).jsonBody).includes('supplier-only'), 'the shop does');
  await changeOrder(id, { status: 'shipped' });
  const answered = JSON.stringify((await to(O.confirmRoute, buyer, { id }, {})).jsonBody);
  assert.ok(!answered.includes('supplier-only'), 'nor in an answer');
});
await check('the data file has the studio work and reviews, not baskets or shop-only photos', 1, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  await changeOrder(id, { photos });
  await good(to(O.reviewRoute, buyer, { id }, { rating: 4, body: TEXT }));
  const bought = await buyPiece(buyer);
  const file = (await to(X.exportMineRoute, buyer, {})).jsonBody;
  assert.ok(file.serviceRequests.some((row) => row.id === bought.id));
  assert.equal(file.reviewsYouWrote.length, 1);
  assert.ok(!JSON.stringify(file).includes('supplier-only'));
  const basket = await cart(buyer, await listing());
  const shops = (await to(X.exportMineRoute, seller, {})).jsonBody;
  const sales = shops.sales ?? shops.orders?.sales;
  assert.ok(sales.length > 0 && !sales.some((row) => row.id === basket));
});

console.log('Settings');
await check('"ships from" is a place name, not an essay', 1, async () => {
  const shop = (await repository.getUserById(seller.id)).sellerProfile;
  await good(to(SR.updateStorefrontRoute, seller, {}, { ...shop, dispatchRegion: 'x'.repeat(20_000) }));
  assert.equal((await repository.getUserById(seller.id)).sellerProfile.dispatchRegion.length, 80);
});

console.log(`\n${passed} checks passed.`);
