/**
 * What one person could once do to everybody else, or say about themselves:
 * use up every community manager, hide a bad review by disputing it, judge
 * their own employer, rate the shop they work for, keep taking orders while
 * suspended, and send the same news over and over.
 */
import assert from 'node:assert/strict';
import {
  C, O, P, fns, dist, repository, ctx, req, good, check, seller, newBuyer, signIn, changeUser,
  order, listing, cart, claim, paidOrder, delivered, storesOwn, now, TEXT, passed,
} from './race-kit.mjs';

process.env.ADMIN_EMAILS = 'ops@lotusfreight.example';
const A = await import(new URL('admin-routes.js', fns));
const D = await import(new URL('dispute-routes.js', fns));
const M = await import(new URL('message-routes.js', fns));
const S = await import(new URL('social-routes.js', fns));
const W = await import(new URL('service-work-routes.js', fns));
const T = await import(new URL('shop-tag-routes.js', fns));
const PO = await import(new URL('preorder-routes.js', fns));
const { config } = await import(new URL('api/src/config.js', dist));
const { settleSuspensions } = await import(new URL('api/src/suspension.js', dist));
const { StaleWriteError } = await import(new URL('api/src/data/concurrency.js', dist));
const community = await import(new URL('api/src/community.js', dist));
config.adminEmails = ['ops@lotusfreight.example'];

const to = (route, who, params, body, query = {}) => route({
  ...req({ headers: who?.headers ?? {}, params, body }), query: new URLSearchParams(query),
}, ctx);
const admin = await signIn('ops@lotusfreight.example');
const shopName = (await repository.getUserById(seller.id)).sellerProfile.username;
const withLimits = async (fn) => {
  process.env.FIGMARK_RATE_LIMITS = 'on';
  try { await fn(); } finally { process.env.FIGMARK_RATE_LIMITS = 'off'; }
};
const crew = async (who, permissions = ['listings']) => {
  const shop = await repository.getUserById(seller.id);
  await changeUser(seller.id, { sellerProfile: { ...shop.sellerProfile, managers: [
    ...(shop.sellerProfile.managers ?? []), { userId: who.id, permissions, addedAt: now(), displayName: 'Staff' },
  ] } });
};
const postBy = async (who, body) => { const made = await good(to(S.createPostRoute, who, {}, { body })); return made.post ?? made.card.post; };
const dispute = (who, type, id, parentId, reason = 'This uses my own photo without asking.') =>
  to(D.raiseSubjectDisputeRoute, who, {}, { subject: { type, id, parentId }, reason });
const about = async (id, kind) => (await repository.listNotifications(id, 200)).filter((note) => note.kind === kind);
const readable = async (post) => (await to(S.readPostRoute, null, { channel: post.channelId, id: post.id })).status;

console.log('Disputes');
await check('one person can only raise so many, and purchases always find a manager', 1, async () => {
  const [troll, author] = [await newBuyer(), await newBuyer()];
  const base = await postBy(author, 'Mine');
  const raise = async (who, n) => {
    const id = `pst_many_${who.id}_${n}`;
    await repository.createPost({ ...base, id });
    return dispute(who, 'post', id, base.channelId);
  };
  const open = [];
  for (let n = 0; n < 7; n += 1) open.push((await raise(troll, n)).jsonBody.error ?? 'open');
  assert.deepEqual(open, ['open', 'open', 'open', 'open', 'open', 'too_many_open', 'too_many_open']);
  await withLimits(async () => {
    const quick = await newBuyer();
    const seen = [];
    for (let n = 0; n < 6; n += 1) {
      const made = await raise(quick, n);
      seen.push(made.status);
      if (made.status === 201) await repository.updateDispute({ ...made.jsonBody.dispute, status: 'withdrawn' });
    }
    assert.deepEqual(seen, [201, 201, 201, 201, 201, 429], 'closing them does not buy more');
  });
  // Many accounts together still stop short of what is kept for purchases.
  let refused = null;
  for (let n = 0; n < 30 && !refused; n += 1) {
    const one = await newBuyer();
    for (let k = 0; k < 5 && !refused; k += 1) {
      const made = await raise(one, k);
      if (made.status !== 201) refused = made.jsonBody.error;
    }
  }
  assert.equal(refused, 'no_manager');
  const buyer = await newBuyer();
  const bought = await delivered(buyer);
  const flagged = await to(O.flagDisputeRoute, buyer, { id: bought }, { reason: 'It never arrived at my home.', reasonCode: 'not_received' });
  assert.ok(flagged.status < 300, JSON.stringify(flagged.jsonBody));
  for (const row of await repository.listDisputes()) if (row.subjectRef) await repository.updateDispute({ ...row, status: 'withdrawn' });
});
await check('a disputed review stays up, marked, until it is decided - and comes down only then', 1, async () => {
  const [writer, second] = [await newBuyer(), await newBuyer()];
  for (const [who, favour] of [[writer, 'respondent'], [second, 'raiser']]) {
    const { review } = await good(to(P.writePageReviewRoute, who, { id: seller.id }, { rating: 1, body: 'Slow to answer and the box was crushed.', side: 'store' }));
    const mine = async () => (await good(to(P.pageReviewsRoute, null, { id: seller.id }, undefined, { side: 'store' }))).reviews.find((row) => row.id === review.id);
    const raised = await good(dispute(seller, 'store_review', review.id, seller.id, 'They never bought anything from us.'));
    assert.equal(raised.dispute.subjectState, 'disputed');
    assert.equal((await mine())?.moderation.underDispute, true);
    const { id } = raised.dispute;
    const manager = await signIn('meera@figmark.in');
    const given = await repository.getDisputeById(id);
    given.rounds[0].managerId = manager.id;
    given.managerIds = [manager.id];
    await repository.updateDispute(given);
    await good(to(D.replyDisputeRoute, who, { id }, { body: 'It is what happened.' }));
    await good(to(D.decideDisputeRoute, manager, { id }, { favour, reasoning: 'Read both sides.' }));
    if (favour === 'raiser') {
      assert.ok(await mine(), 'a decision alone does not hide it');
      await good(to(D.takeDownDisputeRoute, manager, { id }));
      assert.equal(await mine(), undefined);
    }
    const row = await repository.getDisputeById(id);
    row.escalateBy = new Date(Date.now() - 60_000).toISOString();
    await repository.updateDispute(row);
    const final = (await good(to(D.readDisputeRoute, seller, { id }))).dispute;
    assert.equal(final.status, 'resolved');
    assert.equal(final.subjectState, favour === 'raiser' ? 'taken_down' : 'kept');
    const left = await mine();
    assert.equal(Boolean(left), favour !== 'raiser');
    if (left) {
      assert.equal(left.moderation.underDispute, false);
      assert.equal(left.createdAt, review.createdAt, 'it never went away, so it keeps its date');
    }
  }
});
await check('a verified review of a sale is not hidden by disputing it either', 1, async () => {
  const buyer = await newBuyer();
  const id = await delivered(buyer);
  const { review } = await good(to(O.reviewRoute, buyer, { id }, { rating: 1, body: TEXT }));
  await good(dispute(seller, 'review', review.id, seller.id, 'This is not fair on our shop at all.'));
  const seen = (await good(to(P.tradeReviewsRoute, null, { id: seller.id }))).reviews.find((row) => row.id === review.id);
  assert.equal(seen?.moderation.underDispute, true);
});
await check('nobody judges the shop they work for, or somebody who works for them', 1, async () => {
  const kaiju = await repository.getUserById('usr_kaiju');
  const [buyer, helper] = [await newBuyer(), await newBuyer()];
  const free = async (...ids) => (await community.availableManagers(repository, ids)).map((row) => row.user.id);
  await changeUser(helper.id, { managerRights: { grantedAt: now(), grantedBy: 'x', available: true } });
  assert.ok((await free(buyer.id, seller.id)).includes(helper.id));
  const bought = await delivered(buyer);
  const flagged = await good(to(O.flagDisputeRoute, buyer, { id: bought }, { reason: 'It never arrived at my home.', reasonCode: 'not_received' }));
  const found = (await repository.listDisputesForOrder(bought))[0];
  assert.ok(flagged && found);
  found.rounds[0].managerId = helper.id;
  await repository.updateDispute(found);
  await crew(helper);
  assert.ok(!(await free(buyer.id, seller.id)).includes(helper.id));
  assert.ok((await free(buyer.id, kaiju.id)).includes(helper.id), 'other cases are still theirs');
  const read = (await good(to(D.readDisputeRoute, buyer, { id: found.id }))).dispute;
  assert.notEqual(read.rounds[0].managerId, helper.id, 'joining later hands the round on');
  const forced = await to(A.adminReassignRoute, admin, { id: found.id }, { managerId: helper.id });
  assert.equal(forced.status, 400, JSON.stringify(forced.jsonBody));
  await changeUser(helper.id, { managerRights: null });
});
await check('with no way to pay, a dispute costs nothing and nothing is written down as paid', 1, async () => {
  const [buyer, author] = [await newBuyer(), await newBuyer()];
  const was = config.siteEnvironment;
  const before = (await community.loadLedger(repository)).length;
  config.siteEnvironment = 'production';
  try {
    const post = await postBy(author, 'Something');
    assert.equal((await good(to(D.communityManagersRoute, buyer, {}))).feeMinor, 0);
    const { payment } = await good(dispute(buyer, 'post', post.id, post.channelId));
    assert.equal(payment.amountMinor, 0);
    assert.equal(payment.gatewayRef, '');
    assert.equal((await community.loadLedger(repository)).length, before);
  } finally { config.siteEnvironment = was; }
});

console.log('Ratings');
await check('nobody rates the shop or studio they work for', 1, async () => {
  const staff = await newBuyer();
  // On the team first: a customer hired afterwards keeps their say (smoke-loose-ends).
  await crew(staff);
  const id = await delivered(staff);
  assert.equal((await to(P.writePageReviewRoute, staff, { id: seller.id }, { rating: 5, body: TEXT, side: 'store' })).jsonBody.error, 'own_store');
  assert.equal((await to(O.reviewRoute, staff, { id }, { rating: 5, body: TEXT })).jsonBody.error, 'own_store');
  assert.equal((await good(to(P.pageReviewsRoute, staff, { id: seller.id }, undefined, { side: 'store' }))).ownShop, true);
  assert.ok(!(await good(to(O.pendingReviewsRoute, staff, {}))).pending.some((row) => row.orderId === id), 'nor are they asked to');
  const stranger = await newBuyer();
  assert.ok((await to(P.writePageReviewRoute, stranger, { id: seller.id }, { rating: 4, body: TEXT, side: 'store' })).status < 300);
  const lotus = await repository.getUserById('usr_fwd_lotus');
  await changeUser(lotus.id, { forwarderProfile: { ...lotus.forwarderProfile, team: [...(lotus.forwarderProfile.team ?? []), { userId: staff.id, name: 'Staff', rights: ['voice'], addedAt: now() }] } });
  const booked = await to(W.submitRequestRoute, staff, { kind: 'forwarder', ownerId: lotus.id }, { subjectId: 'lane_gz_blr', answers: {} });
  assert.equal(booked.jsonBody.error, 'own_store');
});

console.log('Suspended shops');
await check('suspending somebody closes their shop, and lifting it opens it again', 1, async () => {
  const buyer = await newBuyer();
  const [item, sold] = [await listing(), await listing()];
  const opened = await cart(buyer, item);
  const post = await postBy(seller, 'New stock tonight');
  const words = async () => {
    const shops = (await good(to(T.searchShopsRoute, null, {}, undefined, { q: shopName }))).shops;
    return {
      page: (await to(M.publicProfileRoute, null, { handle: shopName })).status,
      item: (await to(C.listingDetailRoute, buyer, { id: item.id })).status,
      post: await readable(post),
      found: shops.some((shop) => shop.id === seller.id),
      buy: (await to(C.createOrderRoute, buyer, null, { listingId: sold.id, quantity: 1 })).status < 300,
    };
  };
  const up = { page: 200, item: 200, post: 200, found: true, buy: true };
  assert.deepEqual(await words(), up);
  await good(to(A.adminSuspendRoute, admin, { id: seller.id }, { suspended: true }));
  assert.deepEqual(await words(), { page: 404, item: 404, post: 404, found: false, buy: false });
  assert.ok((await claim(buyer, opened)).status >= 400, 'nor through a checkout already open');
  assert.equal((await order(opened)).placedAt, null);
  await good(to(A.adminSuspendRoute, admin, { id: seller.id }, { suspended: false }));
  assert.deepEqual(await words(), up);
});
await check('somebody suspended before this is closed by the clock, and owed fees still hold the items', 1, async () => {
  const item = await listing();
  await changeUser(seller.id, { suspended: true });
  assert.equal(await settleSuspensions(repository), 1);
  assert.equal((await repository.getListing(item.id)).feeHold, true);
  assert.equal(await settleSuspensions(repository), 0);
  await changeUser(seller.id, { feeLock: { since: now(), overdueMinor: 100 } });
  await good(to(A.adminSuspendRoute, admin, { id: seller.id }, { suspended: false }));
  assert.equal((await repository.getListing(item.id)).feeHold, true, 'lifted, but not paid');
  await changeUser(seller.id, { suspended: true, feeLock: null });
  await good(to(A.adminSuspendRoute, admin, { id: seller.id }, { suspended: false }));
  assert.equal((await repository.getListing(item.id)).feeHold, false);
});

console.log('Work left half done');
await check('a cancelled piece goes back on sale however busy the studio\'s account is', 3, async (round) => {
  const buyer = await newBuyer();
  const owner = await repository.getUserById('usr_artist_velvet') ?? (await repository.listServiceStoreOwners('artist'))[0];
  const piece = { id: `pc_${round}`, url: '/api/photos/p.jpg', title: 'Painting', caption: '', availability: 'ready', priceMinor: 500_000, heldFor: null, soldAt: null };
  await changeUser(owner.id, { artistProfile: { ...owner.artistProfile, portfolio: [...(owner.artistProfile.portfolio ?? []), piece] } });
  const delivery = { name: 'Asha', phone: '9876543210', line: '12 MG Road', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' };
  const { request } = await good(to(W.buyPieceRoute, buyer, { kind: 'artist', ownerId: owner.id, pieceId: piece.id }, { address: delivery, delivery }));
  const save = storesOwn('updateUser');
  let clashes = 3;
  repository.updateUser = async (user) => {
    if (user.id === owner.id && clashes > 0) { clashes -= 1; throw new StaleWriteError('user'); }
    return save.call(repository, user);
  };
  try {
    const done = await to(W.requestActRoute, await signIn(owner.email), { kind: 'artist', ownerId: owner.id, id: request.id }, { action: 'decline', note: 'Buyer changed their mind', restock: true });
    assert.equal(done.status, 200, JSON.stringify(done.jsonBody));
  } finally { repository.updateUser = save; }
  const after = (await repository.getUserById(owner.id)).artistProfile.portfolio.find((row) => row.id === piece.id);
  assert.equal(after.heldFor ?? null, null);
});

console.log('Cancelling with an artist');
await check('only the artist cancels a piece somebody bought, and says whether it goes back on sale', 1, async () => {
  const owner = (await repository.listServiceStoreOwners('artist'))[0];
  const artist = await signIn(owner.email);
  for (const restock of [true, false]) {
    const buyer = await newBuyer();
    const piece = { id: `pc_ask_${restock}`, url: '/api/photos/p.jpg', title: 'Painting', caption: '', availability: 'ready', priceMinor: 500_000, heldFor: null, soldAt: null };
    const fresh = await repository.getUserById(owner.id);
    await changeUser(owner.id, { artistProfile: { ...fresh.artistProfile, portfolio: [piece, ...(fresh.artistProfile.portfolio ?? [])] } });
    const { request, actions } = await good(to(W.buyPieceRoute, buyer, { ownerId: owner.id, pieceId: piece.id }, {}));
    assert.ok(!actions.includes('cancel'), 'no button for the buyer');
    const act = (who, body) => to(W.requestActRoute, who, { kind: 'artist', ownerId: owner.id, id: request.id }, body);
    const now = async () => (await repository.getUserById(owner.id)).artistProfile.portfolio.find((row) => row.id === piece.id);
    assert.equal((await act(buyer, { action: 'cancel' })).status, 409);
    assert.equal((await act(buyer, { action: 'decline', note: 'I changed my mind', restock })).status, 409, 'nor by the artist\'s own move');
    assert.equal((await act(artist, { action: 'decline', restock })).jsonBody.error, 'no_reason');
    assert.equal((await act(artist, { action: 'decline', note: 'Damaged' })).jsonBody.error, 'choose_stock');
    assert.equal((await now()).heldFor, request.id, 'still theirs until it is answered');
    const done = await good(act(artist, { action: 'decline', note: 'It got damaged', restock }));
    assert.equal(done.request.status, 'cancelled');
    const after = await now();
    assert.equal(after.heldFor, null);
    assert.equal(after.availability, restock ? 'ready' : 'unavailable');
    const again = await to(W.buyPieceRoute, await newBuyer(), { ownerId: owner.id, pieceId: piece.id }, {});
    assert.equal(again.status, restock ? 201 : 409);
    assert.ok((await about(buyer.id, 'service_store')).some((note) => /cancelled/.test(note.title) && /damaged/.test(note.body)));
  }
});

console.log('The same news twice');
await check('leaving and joining a waitlist again tells the shop once', 1, async () => {
  const item = await listing({ preOrder: { fillThreshold: 2, cutoffAt: new Date(Date.now() + 7 * 86_400_000).toISOString(), whenFull: 'waitlist' } });
  for (let n = 0; n < 2; n += 1) await paidOrder(await newBuyer(), item);
  const buyer = await newBuyer();
  const before = (await about(seller.id, 'preorder_waitlist')).length;
  await withLimits(async () => {
    const seen = [];
    for (let n = 0; n < 24; n += 1) seen.push((await to(PO.preOrderWaitlistRoute, buyer, { id: item.id }, {})).status);
    assert.equal(seen[0], 200);
    assert.ok(seen.includes(429), seen.join());
  });
  assert.equal((await about(seller.id, 'preorder_waitlist')).length - before, 1);
});
await check('a price put up and taken down again is not a price drop', 1, async () => {
  const item = await listing();
  const fan = await newBuyer();
  await good(to(C.toggleLikeRoute, fan, { id: item.id }, {}));
  const price = async (priceMinor) => good(to(C.editListingRoute, seller, { id: item.id }, { priceMinor }));
  const told = async () => (await about(fan.id, 'price_drop')).length;
  for (let n = 0; n < 4; n += 1) { await price(130_000 + n); await price(100_000); }
  assert.equal(await told(), 0);
  await price(90_000);
  assert.equal(await told(), 1, 'a real one still is');
  await withLimits(async () => { for (let n = 1; n < 8; n += 1) await price(90_000 - n * 100); });
  assert.equal(await told(), 3, 'and at most twice a day');
});
await check('a forum that is not there says so', 1, async () => {
  const gone = await to(S.channelThreadRoute, await newBuyer(), { id: 'frm_gone' });
  assert.equal(gone.status, 404);
  assert.match(gone.jsonBody.message, /no forum or channel/);
});

console.log(`\n${passed} fair play checks passed`);
process.exit(0);
