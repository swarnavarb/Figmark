/**
 * Smoke test for the twelfth scan's fixes: staff who work a shop's lots, lots
 * that are finished or deleted, crew and forwarders told of their bookings,
 * removed reviews, taken-back messages, cancelled orders on their route,
 * blocked and banned people, and the dispute clock.
 * Run `npm run build:api && npm run build:fixtures` first.
 */
import assert from 'node:assert/strict';
import {
  O, fns, dist, repository, ctx, req, check, seller, newBuyer, order, changeUser, listing, cart, cancel, paidOrder, delivered, TEXT, now,
} from './race-kit.mjs';

const at = (file) => import(new URL(file, fns));
const [F, T, TR, ST, SW, AD, D, M, SH, PR, PRO] = await Promise.all([
  'fulfilment-routes.js', 'template-routes.js', 'tracking-routes.js', 'store-routes.js', 'service-work-routes.js', 'admin-routes.js',
  'dispute-routes.js', 'message-routes.js', 'shipping-routes.js', 'profile-routes.js', 'pro-routes.js',
].map(at));
const { takeDownReview } = await import(new URL('api/src/review-standing.js', dist));
const { config } = await import(new URL('api/src/config.js', dist));
const { getPhotoStore } = await import(new URL('api/src/storage/index.js', dist));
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
const photo = async (by) => (await (await getPhotoStore()).upload(new Uint8Array(Buffer.from('PNG')), 'image/png', by)).url;

const lotIn = async (who, name, query = {}, more = {}) => (await ok(to(F.createLotRoute, who, {}, {
  name, originCountry: 'China', destinationCountry: 'India', routeName: BUILT_IN_ROUTE.name, routeSteps: BUILT_IN_ROUTE.steps, ...more,
}, query))).lot;
const finish = async (id) => repository.updateLot({ ...(await repository.getLot(seller.id, id)), status: 'closed' });
const profile = (name, more) => ({
  companyName: name, directorySlug: name.toLowerCase(), status: 'approved', listed: true, listedInDirectory: true, team: [], trust: { score: 0, completedTransactions: 0, disputesLost: 0 },
  description: 'x', contactEmail: 'a@b.c', payment: { upiId: 'a@upi' }, ...more,
});
let studios = 0;
const studio = async () => {
  const artist = await newBuyer();
  studios += 1;
  await changeUser(artist.id, { artistProfile: profile(`Studio${studios}`, {
    acceptingWork: true, offerings: [{ id: 'o1', name: 'Paint', active: true, priceFromMinor: 1000 }],
    portfolio: [{ id: 'pic1', url: '/api/photos/x.png', title: 'Tiger', caption: '', availability: 'ready', priceMinor: 90_000, heldFor: null, soldAt: null }],
  }) });
  return artist;
};
const brief = 'Please paint this one for me';
const commission = (who, id, artist) => to(ST.commissionRoute, who, { id }, { artistId: artist.id, offeringId: 'o1', brief });

const staff = await newBuyer();
await changeUser(staff.id, { capabilities: ['buy', 'sell'] });
const shop = (await repository.getUserById(seller.id)).sellerProfile;
await changeUser(seller.id, { sellerProfile: { ...shop, managers: [...(shop.managers ?? []), { userId: staff.id, displayName: 'Lots', permissions: ['lots'], addedAt: now() }] } });
const inShop = { store: seller.id };

await check('staff with the lots right work the shop’s lots, and open new ones in the shop', 1, async () => {
  const made = await lotIn(staff, 'By staff', inShop);
  assert.equal(made.sellerId, seller.id);
  assert.ok((await ok(to(TR.listRoutesRoute, staff, {}, undefined, inShop))).routes);
  const one = await lotIn(seller, 'One');
  const id = await paidOrder(await newBuyer(), await listing({ sourcing: 'import' }));
  await ok(to(T.assignOrderToLotRoute, staff, { id }, { lotId: one.id }));
  assert.equal((await order(id)).lotId, one.id);
  await ok(to(T.assignOrderToLotRoute, staff, { id }, { newLot: { name: 'Two', originCountry: 'China', destinationCountry: 'India', routeName: BUILT_IN_ROUTE.name, routeSteps: BUILT_IN_ROUTE.steps } }));
  const two = await repository.getLot(seller.id, (await order(id)).lotId);
  assert.equal(two.name, 'Two');
  await ok(to(F.updateLotDetailsRoute, staff, { id: two.id }, { description: 'Boxes from Yiwu' }));
  await ok(to(TR.noteOnLotRoute, staff, { id: two.id }, { note: 'Waiting on one box' }));
  await ok(to(TR.closeLotRoute, staff, { id: two.id }, { closed: true }));
  await ok(to(F.setCheckpointRoute, staff, { id }, { checkpoint: 'china_received', on: true }));
  await ok(to(TR.stepLotRoute, staff, { id: two.id }, {}));
  await ok(to(F.deleteLotRoute, staff, { id: one.id }, {}));
});

await check('without the right, or in another shop, a lot is still closed to them', 1, async () => {
  const other = await newBuyer();
  await changeUser(other.id, { capabilities: ['buy', 'sell'] });
  const lot = await lotIn(seller, 'Not theirs');
  assert.ok((await to(TR.noteOnLotRoute, other, { id: lot.id }, { note: 'hello' })).status >= 400);
  assert.equal((await to(F.createLotRoute, other, {}, { name: 'x', originCountry: 'China' }, inShop)).status, 403);
  assert.equal((await to(TR.listRoutesRoute, other, {}, undefined, inShop)).status, 403);
  const id = await paidOrder(await newBuyer(), await listing({ sourcing: 'import' }));
  assert.equal((await to(T.assignOrderToLotRoute, other, { id }, { lotId: lot.id })).status, 403);
});

await check('Buyer Protection on a commission is refused where online payment does not exist', 1, async () => {
  const manager = await newBuyer();
  await changeUser(manager.id, { managerRights: { grantedAt: now(), grantedBy: 'x', available: true } });
  const artist = await studio();
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await ok(commission(buyer, id, artist));
  await ok(to(ST.artistActRoute, artist, { ownerId: artist.id, orderId: id }, { action: 'quote', quoteMinor: 50_000, days: 3 }));
  await ok(to(ST.commissionActRoute, buyer, { id }, { action: 'accept' }));
  const was = config.siteEnvironment;
  config.siteEnvironment = 'production';
  try {
    await refused(to(ST.commissionActRoute, buyer, { id }, { action: 'pay', method: 'protected' }), 'payments_unavailable');
  } finally {
    config.siteEnvironment = was;
  }
  assert.equal((await order(id)).artistJob.status, 'accepted');
});

await check('a review Figmark removes stops counting, and cannot be written again', 1, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  const before = (await repository.getUserById(seller.id)).sellerTrust.score;
  const { review } = await ok(to(O.reviewRoute, buyer, { id }, { rating: 1, body: TEXT }));
  assert.notEqual((await repository.getUserById(seller.id)).sellerTrust.score, before);
  await takeDownReview(repository, seller.id, review.id);
  const left = (await repository.listReviewsAbout(seller.id)).filter((row) => row.direction === 'buyer_to_seller' && !row.heldFor);
  const mean = left.length ? Math.round(left.reduce((sum, row) => sum + row.rating, 0) / left.length * 20) : 0;
  assert.equal((await repository.getUserById(seller.id)).sellerTrust.score, mean);
  await refused(to(O.reviewRoute, buyer, { id }, { rating: 1, body: TEXT }), 'review_removed');
  const state = await ok(to(O.orderStateRoute, buyer, { id }));
  assert.equal(state.actions.includes('review'), false);
});

await check('the last review removed leaves a shop unrated, not badly rated', 1, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  const { review } = await ok(to(O.reviewRoute, seller, { id }, { rating: 1, body: TEXT }));
  assert.equal((await repository.getUserById(buyer.id)).buyerTrust.score, 20);
  await takeDownReview(repository, buyer.id, review.id);
  const { buyerTrust } = await repository.getUserById(buyer.id);
  assert.deepEqual([buyerTrust.score, buyerTrust.computedAt], [0, null]);
});

await check('a message taken back leaves the other person’s bell', 1, async () => {
  const [ann, ben] = [await newBuyer(), await newBuyer()];
  const handle = (await repository.getUserById(ben.id)).username;
  const send = async (body) => (await ok(to(M.sendMessageRoute, ann, { handle }, { body }))).message.id;
  const only = await send('SECRET one');
  await ok(to(M.deleteMessageRoute, ann, { handle }, { messageId: only }));
  assert.equal((await bell(ben, /SECRET/)).length, 0);
  await send('Hello there');
  await send('Second line');
  const third = await send('SECRET three');
  await ok(to(M.deleteMessageRoute, ann, { handle }, { messageId: third }));
  assert.equal((await bell(ben, /SECRET/)).length, 0);
  const [row] = (await bell(ben)).filter((entry) => entry.kind === 'message');
  assert.deepEqual([row.body, row.count], ['Second line', 2]);
});

await check('the shop hears when a paid order’s delivery address changes', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  const home = { label: 'Home', name: 'B B', phone: '9876543210', line1: '1 Some Road', line2: '', locality: 'Area', city: 'Pune', state: 'Maharashtra', pincode: '411001' };
  const a = (await ok(to(SH.addressesRoute, buyer, {}, home))).address.id;
  const b = (await ok(to(SH.addressesRoute, buyer, {}, { ...home, label: 'Work', pincode: '411002' }))).address.id;
  await ok(to(SH.orderShipToRoute, buyer, { id }, { addressId: a }));
  await ok(to(SH.orderShipToRoute, buyer, { id }, { addressId: b }));
  const rows = (await repository.listNotifications(seller.id, 300)).filter((row) => row.kind === 'address_check' && row.link.includes(id));
  assert.equal(rows.length, 1, 'one line per order');
  assert.match(rows[0].body, /411002/);
});

await check('a cancelled order goes no further along its route, and asks for no money', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing({ sourcing: 'import' }));
  await ok(cancel(id));
  for (const checkpoint of ['china_received', 'india_received', 'ready_to_dispatch']) {
    await refused(to(F.setCheckpointRoute, seller, { id }, { checkpoint, on: true }), 'order_stopped');
  }
  await refused(to(F.paymentReminderRoute, seller, {}, { orderIds: [id] }), 'nothing_due');
  const open = await cart(buyer, await listing());
  await refused(to(F.paymentReminderRoute, seller, {}, { orderIds: [open] }), 'nothing_due');
  await refused(to(PRO.nudgeRoute, seller, {}, { kind: 'payment', orderId: open }), 'nothing_due');
  const credit = await ok(to(PR.creditRoute, null, { id: buyer.id }));
  assert.equal(credit.asBuyer.bought, 0, 'a checkout left open and an order called off were never bought');
});

await check('refund details are asked for once, not over and over', 1, async () => {
  const buyer = await newBuyer();
  const id = await paidOrder(buyer, await listing());
  await ok(cancel(id));
  await ok(to(O.requestReversalDetailsRoute, seller, { id }, {}));
  await refused(to(O.requestReversalDetailsRoute, seller, { id }, {}), 'asked_already');
});

await check('a commission needs a placed order, and an artist who has not blocked them', 1, async () => {
  const artist = await studio();
  const buyer = await newBuyer();
  await refused(commission(buyer, await cart(buyer, await listing()), artist), 'not_placed');
  await changeUser(artist.id, { messageBlocks: [buyer.id] });
  await refused(commission(buyer, await paidOrder(buyer, await listing()), artist), 'blocked');
  const params = { kind: 'artist', ownerId: artist.id };
  await refused(to(SW.channelPostRoute, buyer, params, { body: 'words' }), 'blocked');
  await refused(to(SW.buyPieceRoute, buyer, { ownerId: artist.id, pieceId: 'pic1' }, {}), 'blocked');
  await refused(to(SW.submitRequestRoute, buyer, params, { subjectId: 'o1', answers: {} }), 'blocked');
  await refused(to(ST.rateStoreRoute, buyer, params, { stars: 1, text: TEXT }), 'blocked');
  await refused(to(PR.writePageReviewRoute, buyer, { id: artist.id }, { rating: 1, body: TEXT }), 'blocked');
  assert.equal((await bell(artist)).length, 0);
});

await check('blocking a customer after the sale does not stop their review', 1, async () => {
  const buyer = await newBuyer();
  await delivered(buyer);
  const was = (await repository.getUserById(seller.id)).messageBlocks ?? [];
  await changeUser(seller.id, { messageBlocks: [...was, buyer.id] });
  try {
    await ok(to(PR.writePageReviewRoute, buyer, { id: seller.id }, { rating: 2, body: TEXT, side: 'store' }));
  } finally {
    await changeUser(seller.id, { messageBlocks: was });
  }
});

await check('an operator cannot delete a lot with live orders, nor a listing join a finished one', 1, async () => {
  const lot = await lotIn(seller, 'Parcel in');
  const id = await paidOrder(await newBuyer(), await listing({ sourcing: 'import' }));
  await ok(to(T.assignOrderToLotRoute, seller, { id }, { lotId: lot.id }));
  const operator = await newBuyer();
  const account = await repository.getUserById(operator.id);
  const admins = config.adminEmails;
  if (Array.isArray(admins)) admins.push(account.email); else admins.add(account.email);
  try {
    const answer = await to(AD.adminDeleteResourceRoute, operator, {}, { kind: 'lot', id: lot.id, ownerId: seller.id });
    assert.equal(answer.jsonBody.error, 'lot_not_empty', JSON.stringify(answer.jsonBody));
  } finally {
    if (Array.isArray(admins)) admins.splice(admins.indexOf(account.email), 1); else admins.delete(account.email);
  }
  assert.ok(await repository.getLot(seller.id, lot.id));
  const done = await lotIn(seller, 'Done');
  await finish(done.id);
  const item = await listing({ sourcing: 'import' });
  await refused(to(F.assignToLotRoute, seller, { id: done.id }, { listingIds: [item.id] }), 'lot_done');
});

await check('a forwarder answers a booking once, not on a finished lot, and hears when the lot goes', 1, async () => {
  const forwarder = await newBuyer();
  await changeUser(forwarder.id, { forwarderProfile: profile('Freight', { autoAccept: false, lanes: [], insurancePlans: [], routes: [] }) });
  const book = (lot) => ok(to(ST.bookForwarderRoute, seller, { id: lot.id }, { storeOwnerId: forwarder.id }));
  const answer = (lot, accept) => to(ST.respondLotRoute, forwarder, { ownerId: forwarder.id }, { sellerId: seller.id, lotId: lot.id, accept });
  const lot = await lotIn(seller, 'Booked');
  await book(lot);
  await ok(answer(lot, true));
  const said = (await bell(seller, /Booked/)).length;
  await ok(answer(lot, true));
  assert.equal((await bell(seller, /Booked/)).length, said, 'the same answer again is not news');
  await ok(answer(lot, false));
  await refused(answer(lot, true), 'already_declined');
  await book(lot);
  assert.equal((await repository.getLot(seller.id, lot.id)).forwarder.acceptance, 'pending', 'booked again, asked again');
  assert.equal((await bell(forwarder, /wants you on/)).length, 2);
  await ok(answer(lot, true));
  const gone = await lotIn(seller, 'Vanishing');
  await book(gone);
  await ok(to(F.deleteLotRoute, seller, { id: gone.id }, {}));
  assert.equal((await bell(forwarder, /took you off .*Vanishing/)).length, 1);
  await finish(lot.id);
  await refused(answer(lot, false), 'lot_finished');
});

await check('whoever is named to handle a lot is told, and told when they no longer are', 1, async () => {
  const [first, second] = [await newBuyer(), await newBuyer()];
  for (const person of [first, second]) await changeUser(person.id, { handlerProfile: { companyName: 'Desk', cities: ['Pune'], contactPhone: '', contactEmail: '' } });
  const lot = await lotIn(seller, 'Handled');
  const name = (person) => ok(to(F.setCrewRoute, seller, { id: lot.id }, { handlerUserId: person?.id ?? null, handlerName: person ? 'Desk' : '' }));
  await name(first);
  assert.equal((await repository.getLot(seller.id, lot.id)).handler.handlerUserId, first.id);
  assert.equal((await bell(first, /made you the handler/)).length, 1);
  await name(first);
  assert.equal((await bell(first, /made you the handler/)).length, 1, 'saved again is not news');
  await name(second);
  assert.equal((await bell(first, /took you off/)).length, 1);
  await ok(to(F.deleteLotRoute, seller, { id: lot.id }, {}));
  assert.equal((await bell(second, /took you off/)).length, 1);
});

await check('banned from commenting, they cannot post an unboxing; a private deal stays private', 1, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  const share = async () => to(O.unboxingRoute, buyer, { id }, { body: 'It is here', photoUrls: [await photo(buyer.id)] });
  await changeUser(seller.id, { shopBans: [{ userId: buyer.id, scopes: ['comment'], at: now() }] });
  await refused(share(), 'banned');
  await changeUser(seller.id, { shopBans: [] });
  const item = await repository.getListing((await order(id)).listingId);
  await repository.updateListing({ ...item, privateFor: buyer.id });
  assert.equal((await ok(share())).post.listingId, null);
});

await check('a dispute dropped is told once, and one broken record does not stop the clock', 1, async () => {
  for (let i = 0; i < 2; i += 1) await changeUser((await newBuyer()).id, { managerRights: { grantedAt: now(), grantedBy: 'x', available: true } });
  const open = async () => {
    const buyer = await newBuyer();
    const id = await delivered(buyer);
    await ok(to(O.flagDisputeRoute, buyer, { id }, { reasonCode: 'item_damaged', reason: TEXT, detail: TEXT }));
    return { buyer, dispute: (await repository.listDisputesForOrder(id))[0] };
  };
  const dropped = await open();
  await ok(to(D.withdrawDisputeRoute, dropped.buyer, { id: dropped.dispute.id }, {}));
  const told = (await repository.listNotifications(seller.id, 300)).filter((row) => row.kind === 'dispute_settled' && row.link.endsWith(dropped.dispute.id));
  assert.equal(told.length, 1);

  const all = [await open(), await open(), await open()].map(({ dispute }) => dispute.id);
  const list = repository.listDisputes.bind(repository);
  const reached = [];
  repository.listDisputes = async (status) => {
    const rows = (await list(status)).filter((row) => all.includes(row.id));
    rows.forEach((row, index) => {
      const { rounds } = row;
      Object.defineProperty(row, 'rounds', { configurable: true, enumerable: true, get() {
        if (index === 0) throw new Error('broken record');
        if (!reached.includes(row.id)) reached.push(row.id);
        return rounds;
      } });
    });
    return rows;
  };
  const logged = [];
  try {
    await D.disputeClock({}, { error: (...said) => logged.push(said[0]), log() {} });
  } finally {
    repository.listDisputes = list;
  }
  assert.equal(reached.length, 2, 'the two after the broken one were still looked at');
  assert.ok(logged.length >= 1);
});

console.log('scan 12 checks passed');
process.exit(0);
